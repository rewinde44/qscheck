import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import * as pdfLib from "pdf-lib";
import {
  advance, createSample, evidenceList, featureStatistics, fileBase, gate1Checks, gate2Checks, migrateLegacyDraft, nextSampleNumber,
  normalizeSample, resampleFrom, summarize,
} from "../public/assets/sample-data.mjs";
import { characteristicRows } from "../public/assets/inspection-data.mjs";
import { excelControlPlan, excelEvidenceList, excelSupplierSheet, readMeasurements } from "../public/assets/inspection-export.mjs";
import { coverSheet, evidenceRequest, inspectionReport, orderDocument } from "../public/assets/sample-report.mjs";
import { packSample, unpackSample } from "../public/assets/sample-share.mjs";

const now = new Date("2026-12-23T10:00:00Z");
const feature = (number, dimension, readings = "", extra = {}) => ({ number, page: 1, x: 100, y: 100, type: "dimension", label: "", dimension, readings,
  specification: "", standard: "", category: "", grade: "", context: "", ...extra });

function completeOrder() {
  const sample = createSample([], {
    meta: { part: "4711", description: "Halter", drawing: "Z-4711", revision: "B" },
    info: { quantity: "3", supplier: "Muster GmbH", customer: "Kunde AG", sampleDue: "2027-01-10", standard: "vda", level: "2" },
    drawing: { hash: "abc", name: "z.pdf" },
  }, now);
  sample.features = [feature(1, "30±0,2"), feature(2, "12+0,1", "", { special: "SC", gauge: "Messschieber" })];
  return sample;
}

test("Bemusterungsnummern laufen je Jahr hoch", () => {
  assert.equal(nextSampleNumber([], now), "EMP-2026-001");
  assert.equal(nextSampleNumber([{ number: "EMP-2026-007" }, { number: "EMP-2025-020" }], now), "EMP-2026-008");
});

test("Nachweisanforderung folgt Verfahren und Stufe und lässt sich je Vorgang überschreiben", () => {
  const sample = createSample([], {}, now);
  const req = key => evidenceList(sample, now).find(item => item.key === key).req;
  assert.equal(sample.info.standard, "vda");
  assert.equal(sample.info.level, "2");
  assert.equal(req("dimensions"), "V");
  assert.equal(req("pfmea"), "H");
  sample.info = { ...sample.info, standard: "ppap", level: "1" };
  assert.equal(req("psw"), "V");
  assert.equal(req("appearance"), "V");
  assert.equal(req("dimensions"), "H");
  sample.info.level = "3";
  assert.equal(req("pfmea"), "V");
  assert.equal(req("marking"), "-");
  sample.evidence.pfmea = { req: "H" };
  const item = evidenceList(sample, now).find(entry => entry.key === "pfmea");
  assert.equal(item.req, "H");
  assert.equal(item.changed, true);
});

test("Ablauf mit beiden Prüfpunkten, Nachforderung, Ablehnung und Serienfreigabe", () => {
  const sample = completeOrder();
  const stage = () => summarize(sample, now).stage.key;
  assert.equal(stage(), "request");
  assert.equal(summarize(sample, now).status.label, "Details klären · Technik");
  assert.ok(gate1Checks(sample, summarize(sample, now)).every(item => item.ok));

  advance(sample, "request", {}, now);
  assert.equal(stage(), "gate1");
  assert.throws(() => advance(sample, "gate1-fail", {}, now), /fehlt/);
  advance(sample, "gate1-fail", { note: "Index fehlt" }, now);
  assert.equal(stage(), "request");
  advance(sample, "request", {}, now);
  advance(sample, "gate1-pass", { by: "QS" }, now);
  assert.equal(stage(), "order");
  assert.throws(() => advance(sample, "delivery", {}, now), /nicht möglich/);
  advance(sample, "order", { number: "B-1" }, now);
  advance(sample, "delivery", { quantity: 2 }, now);
  assert.equal(stage(), "gate2");
  const checks = gate2Checks(sample, summarize(sample, now));
  assert.equal(checks[0].ok, false);
  assert.ok(checks.some(item => !item.ok && /Werkstoff/.test(item.text)));
  advance(sample, "gate2-fail", { note: "Werkstoffzeugnis fehlt", due: "2027-01-20" }, now);
  assert.equal(stage(), "delivery");
  assert.equal(sample.info.sampleDue, "2027-01-20");
  advance(sample, "delivery", { quantity: 3 }, now);
  for (const item of summarize(sample, now).required) sample.evidence[item.key] = { received: "yes", result: "ok", babtec: true };
  advance(sample, "gate2-pass", {}, now);
  assert.equal(stage(), "inspection");
  assert.throws(() => advance(sample, "submit", {}, now), /Rückmeldetermin/);
  advance(sample, "submit", { to: "Kunde AG", responseDue: "2026-12-01" }, now);
  assert.equal(stage(), "decision");
  assert.equal(summarize(sample, now).overdueText, "Rückmeldung überfällig");
  assert.throws(() => advance(sample, "decide", { result: "rejected" }, now), /Begründung/);
  advance(sample, "decide", { result: "rejected", note: "Maß 2 außerhalb" }, now);
  assert.equal(stage(), "inspection");
  assert.equal(summarize(sample, now).status.tone, "danger");
  advance(sample, "submit", { responseDue: "2027-01-31" }, now);
  advance(sample, "decide", { result: "approved" }, now);
  assert.equal(stage(), "release");
  advance(sample, "release", { by: "QS", planInBabtec: true }, now);
  const summary = summarize(sample, now);
  assert.equal(summary.closed, true);
  assert.equal(summary.progress, 100);
  assert.equal(sample.flow.submissions.length, 2);
  assert.ok(sample.flow.events.length >= 12);

  advance(sample, "back", {}, now);
  assert.equal(stage(), "release");
  advance(sample, "back", {}, now);
  assert.equal(stage(), "decision");
});

test("Prüfpunkt 1 nennt Lücken im Auftrag", () => {
  const sample = createSample([], { info: { quantity: "2" } }, now);
  sample.features = [feature(1, "10±0,1", "", { special: "CC" })];
  sample.findings = [{ id: "a", title: "Toleranz?", status: "open" }];
  const missing = gate1Checks(sample, summarize(sample, now)).filter(item => !item.ok).map(item => item.text).join(" | ");
  assert.match(missing, /Teilenummer/);
  assert.match(missing, /Zeichnung als PDF/);
  assert.match(missing, /besondere\(s\) Merkmal\(e\) ohne Prüfmittel/);
  assert.match(missing, /Lieferant/);
  assert.match(missing, /Klärungspunkt/);
});

test("Daten früherer Versionen werden übernommen", () => {
  const released = normalizeSample({ id: "x1", number: "EMP-2026-004", decision: { result: "released", approver: "B. Leitung", closedAt: "2026-11-02" },
    checks: { material: { status: "ok", note: "3.1" }, packaging: { status: "na" } } });
  assert.equal(released.flow.release.date, "2026-11-02");
  assert.equal(summarize(released, now).stage.key, "done");
  assert.deepEqual([released.evidence.material.received, released.evidence.material.result, released.evidence.material.note], ["yes", "ok", "3.1"]);
  assert.equal(released.evidence.packaging.req, "-");
  assert.equal(released.checks, undefined);
  const handed = normalizeSample({ id: "x2", handover: { closedAt: "2026-12-01", by: "A" }, info: { receivedDate: "2026-11-20" } });
  assert.equal(handed.flow.release.date, "2026-12-01");
  assert.equal(handed.info.sampleDue, "2026-11-20");
  const draft = migrateLegacyDraft("inspection:abc123", { meta: { part: "P-1" }, features: [feature(3, "5±0,1")] }, [], now);
  assert.deepEqual(draft.drawing, { hash: "abc123", name: "", missing: true });
});

test("Statistik berechnet Mittelwert, Streuung und Cpk", () => {
  const [row] = characteristicRows([feature(1, "10±0,3", "10,0\n10,1\n9,9\n10,0\n10,0")]);
  const stats = featureStatistics(row);
  assert.equal(stats.n, 5);
  assert.ok(Math.abs(stats.s - 0.0707107) < 1e-6);
  assert.ok(Math.abs(stats.cpk - 0.3 / (3 * stats.s)) < 1e-9);
});

test("Nachbemusterung übernimmt Merkmale und Anforderungen ohne Ergebnisse und Ablauf", () => {
  const sample = completeOrder();
  sample.features[0].readings = "31";
  sample.evidence.pfmea = { req: "V", received: "yes", result: "nok", owner: "Lieferant" };
  advance(sample, "request", {}, now);
  const next = resampleFrom(sample, [sample], now);
  assert.equal(next.info.reason, "resample");
  assert.equal(next.features[0].readings, "");
  assert.deepEqual(next.evidence.pfmea, { req: "V", owner: "Lieferant" });
  assert.equal(next.flow.requested, "");
  assert.equal(next.previousNumber, sample.number);
});

test("Merkmalliste für den Lieferanten lässt sich ausgefüllt wieder einlesen", async () => {
  const sample = completeOrder();
  const rows = characteristicRows(sample.features);
  const buffer = await excelSupplierSheet(sample, rows, 3, ExcelJS);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.getWorksheet("Messwerte");
  assert.equal(sheet.getCell("A7").value, "Nr.");
  assert.equal(sheet.getCell("I7").value, "P1");
  sheet.getCell("I8").value = 30.05;
  sheet.getCell("J8").value = "30,1";
  sheet.getCell("I9").value = 12.02;
  const values = await readMeasurements(await workbook.xlsx.writeBuffer(), ExcelJS);
  assert.deepEqual(values.get(1), ["30,05", "30,1", ""]);
  assert.deepEqual(values.get(2), ["12,02", "", ""]);
  await assert.rejects(readMeasurements(await new ExcelJS.Workbook().xlsx.writeBuffer(), ExcelJS), /Nr\./);
});

test("Nachweisliste und Prüfplan als Excel", async () => {
  const sample = completeOrder();
  const summary = summarize(sample, now);
  const list = new ExcelJS.Workbook();
  await list.xlsx.load(await excelEvidenceList(sample, summary.evidence, ExcelJS));
  assert.equal(list.getWorksheet("Nachweisliste").getCell("B8").value, summary.evidence[0].label);
  const plan = new ExcelJS.Workbook();
  await plan.xlsx.load(await excelControlPlan(sample, summary.rows, ExcelJS));
  const sheet = plan.getWorksheet("Prüfplan Serie");
  assert.equal(sheet.getCell("G9").value, "BM / SC");
  assert.equal(sheet.getCell("H9").value, "Messschieber");
});

test("Austauschdatei transportiert die Bemusterung und weist Fremdes ab", () => {
  const sample = createSample([], { meta: { part: "4711" } }, now);
  const files = [
    { key: `sample:${sample.id}:drawing`, name: "z.pdf", type: "application/pdf", base64: "JVBERg==" },
    { key: "sample:other:drawing", name: "fremd.pdf", type: "application/pdf", base64: "AAAA" },
  ];
  const packed = JSON.stringify(packSample(sample, files, now));
  const { sample: opened, files: restored } = unpackSample(packed);
  assert.equal(opened.id, sample.id);
  assert.deepEqual(restored.map(file => file.key), [`sample:${sample.id}:drawing`]);
  const tampered = JSON.parse(packed);
  tampered.files[0].ref = "../ui:theme";
  assert.throws(() => unpackSample(JSON.stringify(tampered)), /beschädigte/);
  assert.throws(() => unpackSample("kein json"), /keine gültige/);
  assert.equal(fileBase({ ...sample, info: { ...sample.info, babtecNo: "BM-1" } }), "BM-1_4711");
});

test("PDF-Dokumente: Auftrag, Nachweisliste, Nachforderung, Prüfbericht und Vorlagedeckblatt", async () => {
  const drawing = await pdfLib.PDFDocument.create();
  drawing.addPage([842, 595]);
  const drawingBytes = await drawing.save();
  const sample = completeOrder();
  sample.info.babtecNo = "BM-1";
  sample.features[0].readings = "30,0\n30,5\n30,1";
  sample.findings = [{ id: "a", title: "Toleranz Merkmal 1", description: "Passt ±0,2?", action: "Ja", status: "done" }];
  const summary = summarize(sample, now);
  const check = async (bytes, title, pages) => {
    const loaded = await pdfLib.PDFDocument.load(bytes);
    assert.equal(loaded.getTitle(), `${title} BM-1`);
    if (pages) assert.ok(loaded.getPageCount() >= pages, `${title}: ${loaded.getPageCount()} Seiten`);
  };
  await check(await orderDocument(sample, summary, { drawingBytes, library: pdfLib, now }), "Bemusterungsauftrag", 3);
  await check(await evidenceRequest(sample, summary, { library: pdfLib, now }), "Nachweisliste zur Musterbestellung");
  await check(await evidenceRequest(sample, summary, { reminder: true, due: "2027-01-20", library: pdfLib, now }), "Nachforderung zur Erstbemusterung");
  await check(await inspectionReport(sample, summary, { drawingBytes, library: pdfLib, now }), "Prüfbericht Erstbemusterung", 3);
  await check(await coverSheet(sample, summary, { submission: { date: "2026-12-23", responseDue: "2027-01-06", decision: "conditional", conditions: "100 % Prüfung" }, library: pdfLib, now }), "Vorlage zur Freigabe", 1);
});

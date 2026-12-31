import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import * as pdfLib from "pdf-lib";
import {
  capabilityStudy, createSample, elementList, featureStatistics, fileBase, markCreated, migrateLegacyDraft, msaType1, nextSampleNumber,
  normalizeSample, parseSeries, resampleFrom, selectedTools, summarize, tools,
} from "../public/assets/sample-data.mjs";
import { characteristicRows, qdasSeries } from "../public/assets/inspection-data.mjs";
import {
  excelCapability, excelControlPlan, excelMsa, excelOverview, excelSupplierSheet, excelTesting, readMeasurements,
} from "../public/assets/inspection-export.mjs";
import {
  appearanceReport, capabilityReport, colorDifference, controlPlan, controlPlanRows, coverDocument, dimensionReport, elementStatus, flowDiagram,
  mergePdfs, msaReport, requirementsReport, resultLines, sampleLabels, sampleSheet, testingReport,
} from "../public/assets/sample-report.mjs";
import { packSample, unpackSample } from "../public/assets/sample-share.mjs";

const now = new Date("2026-12-30T10:00:00Z");
const feature = (number, dimension, readings = "", extra = {}) => ({ number, page: 1, x: 100, y: 100, type: "dimension", label: "", dimension, readings,
  specification: "", standard: "", category: "", grade: "", context: "", ...extra });
const series = (center, spread, count) => Array.from({ length: count }, (_, index) => (center + spread * Math.sin(index * 1.7)).toFixed(3)).join(" ");

function fullSample() {
  const sample = createSample([], {
    meta: { part: "4711", description: "Halter", drawing: "Z-4711", revision: "B" },
    info: { quantity: "3", supplier: "Muster GmbH", customer: "Kunde AG", babtecNo: "BM-1", material: "DC04", standard: "ppap", level: "3" },
  }, now);
  sample.features = [feature(1, "30±0,2", "30,0\n30,5\n30,1"), feature(2, "12±0,1", "12,02\n12,0\n11,98", { special: "SC", gauge: "Messschieber" })];
  sample.testing.tests = [{ id: "t1", kind: "material", name: "Zugfestigkeit Rm", requirement: "270–350 MPa", result: "301 MPa", rating: "ok" },
    { id: "t2", kind: "environment", name: "Salzsprühnebel", requirement: "480 h", result: "Rotrost nach 300 h", rating: "nok" }];
  sample.appearance.items = [{ id: "a1", attribute: "Farbe", requirement: "RAL 9005", finding: "wie Referenz", rating: "ok" }];
  sample.appearance.colors = [{ id: "c1", position: "Deckel", dl: "0,3", da: "-0,4", db: "0", limit: "1" }];
  sample.capability.series = { 2: series(12, 0.01, 30) };
  sample.msa.gauges = [{ id: "g1", number: "PM-17", name: "Messschieber", calibratedUntil: "2026-01-01", features: "2" }];
  sample.msa.studies = [{ id: "s1", gauge: "g1", feature: "2", reference: "12,000", values: series(12.0005, 0.001, 25), resolution: "0,01" }];
  sample.process.steps = [{ id: "p1", number: "10", name: "Stanzen", machine: "Presse 4", kind: "make" }, { id: "p2", number: "20", name: "Prüfung", kind: "check" }];
  sample.features[1].step = "p1";
  sample.features[1].frequency = "je Schicht";
  sample.requirements.changes = [{ id: "r1", number: "ÄM-12", date: "2026-11-02", description: "Bohrung geändert" }];
  sample.requirements.csr = [{ id: "r2", requirement: "Kennzeichnung mit DMC", evidence: "Muster gelasert", rating: "ok" }];
  sample.cover.selfAssessment = { 0: "yes", 1: "yes", 2: "no" };
  return sample;
}

test("Bemusterungsnummern laufen je Jahr hoch", () => {
  assert.equal(nextSampleNumber([], now), "EMP-2026-001");
  assert.equal(nextSampleNumber([{ number: "EMP-2026-007" }, { number: "EMP-2025-020" }], now), "EMP-2026-008");
});

test("Jedes PPAP-Element ist einem Werkzeug oder einem anderen System zugeordnet", () => {
  const sample = createSample([], { info: { standard: "ppap", level: "3" } }, now);
  const elements = elementList(sample.info);
  const ppap = elements.filter(item => item.ppapNo);
  assert.deepEqual([...new Set(ppap.map(item => item.ppapNo))].sort((a, b) => a - b), Array.from({ length: 18 }, (_, index) => index + 1));
  assert.deepEqual(ppap.filter(item => !item.tool).map(item => item.key).sort(), ["dfmea", "pfmea"]);
  for (const item of elements.filter(entry => entry.tool)) assert.ok(tools.some(tool => tool.key === item.tool), item.key);
});

test("Auswahl der Nachweise: Vorgabe nach Stufe, danach frei wählbar", () => {
  const sample = createSample([], {}, now);
  assert.deepEqual(selectedTools(sample).map(tool => tool.key), ["cover", "dimensions", "testing", "appearance", "samples"]);
  sample.info.level = "1";
  assert.deepEqual(selectedTools(sample).map(tool => tool.key), ["cover"]);
  sample.info = { ...sample.info, standard: "ppap", level: "3" };
  assert.ok(selectedTools(sample).some(tool => tool.key === "controlplan"));
  sample.toolSelection = ["msa", "dimensions"];
  assert.deepEqual(selectedTools(sample).map(tool => tool.key), ["dimensions", "msa"]);
  let summary = summarize(sample);
  assert.equal(summary.status.label, "0 von 2 Nachweisen erstellt");
  markCreated(sample, "msa", now);
  markCreated(sample, "dimensions", now);
  summary = summarize(sample);
  assert.equal(summary.closed, true);
  assert.equal(summary.progress, 100);
  assert.deepEqual(elementStatus(sample, elementList(sample.info).find(item => item.key === "msa")), { text: "erstellt 30.12.2026", tone: "ok" });
});

test("Daten früherer Versionen werden übernommen", () => {
  const old = normalizeSample({ id: "x1", number: "EMP-2026-004", flow: { release: { date: "2026-11-02" } }, info: { sampleDue: "2026-10-01" },
    evidence: { pfmea: { received: "yes", note: "Babtec 4711" }, imds: { req: "-" }, dimensions: { received: "yes" } },
    checks: { packaging: { status: "ok", note: "VP-1" } }, findings: [{ id: "f" }] });
  assert.deepEqual(old.external.pfmea, { status: "available", ref: "Babtec 4711" });
  assert.equal(old.external.imds.status, "na");
  assert.equal(old.external.packaging.status, "available");
  assert.equal(old.external.dimensions, undefined);
  for (const key of ["flow", "evidence", "checks", "findings"]) assert.equal(old[key], undefined);
  assert.equal(old.info.sampleDue, undefined);
  const draft = migrateLegacyDraft("inspection:abc123", { meta: { part: "P-1" }, features: [feature(3, "5±0,1")] }, [], now);
  assert.deepEqual(draft.drawing, { hash: "abc123", name: "", missing: true });
});

test("Statistik der Maßprüfung", () => {
  const [row] = characteristicRows([feature(1, "10±0,3", "10,0\n10,1\n9,9\n10,0\n10,0")]);
  const stats = featureStatistics(row);
  assert.equal(stats.n, 5);
  assert.ok(Math.abs(stats.s - 0.0707107) < 1e-6);
});

test("Prozessfähigkeit: Pp/Ppk aus Gesamtstreuung, Cp/Cpk aus Streuung innerhalb", () => {
  const values = "10,0 10,1 9,9 10,0 10,05 9,95";
  const study = capabilityStudy(feature(1, "10±0,3"), values);
  assert.equal(study.n, 6);
  assert.ok(Math.abs(study.ppk - 0.3 / (3 * study.s)) < 1e-9);
  const ranges = [0.1, 0.2, 0.1, 0.05, 0.1];
  const within = ranges.reduce((a, b) => a + b) / ranges.length / 1.128;
  assert.ok(Math.abs(study.cpk - 0.3 / (3 * within)) < 1e-9);
  assert.equal(study.verdict, "conditional");
  assert.match(study.note, /25 Werte/);
  const grouped = capabilityStudy(feature(1, "10±0,3"), "10 10,02 9,98 10,01 9,99 10", { subgroup: 3 });
  assert.ok(Math.abs(grouped.sigmaWithin - 0.03 / 1.693) < 1e-9);
  assert.deepEqual(parseSeries("1,5; 2.5 x 3").invalid, [3]);
});

test("MSA Verfahren 1: Cg und Cgk", () => {
  const values = "10,001 10,002 9,999 10,000 10,001";
  const result = msaType1({ reference: "10", values, resolution: "0,001" }, feature(1, "10±0,3"));
  assert.ok(Math.abs(result.tolerance - 0.6) < 1e-9);
  assert.ok(Math.abs(result.cg - 0.12 / (6 * result.s)) < 1e-9);
  assert.ok(Math.abs(result.cgk - (0.06 - Math.abs(result.mean - 10)) / (3 * result.s)) < 1e-9);
  assert.equal(result.verdict, "ok");
  assert.equal(result.resolutionOk, true);
  assert.equal(msaType1({ values }, null).error, "Toleranz fehlt");
  assert.equal(msaType1({ values, tolerance: "0,6" }, null).error, "Referenzwert fehlt");
});

test("Nachbemusterung übernimmt Teil, Merkmale, Prozess und Prüfmittel ohne Ergebnisse", () => {
  const sample = fullSample();
  markCreated(sample, "cover", now);
  const next = resampleFrom(sample, [sample], now);
  assert.equal(next.info.reason, "resample");
  assert.equal(next.features[0].readings, "");
  assert.equal(next.process.steps.length, 2);
  assert.equal(next.msa.gauges.length, 1);
  assert.equal(next.msa.studies.length, 0);
  assert.deepEqual(next.created, {});
  assert.deepEqual(next.testing.tests, []);
});

test("Merkmalliste für den Lieferanten lässt sich ausgefüllt wieder einlesen", async () => {
  const sample = fullSample();
  const rows = characteristicRows(sample.features.map(item => ({ ...item, readings: "" })));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await excelSupplierSheet(sample, rows, 3, ExcelJS));
  const sheet = workbook.getWorksheet("Messwerte");
  assert.equal(sheet.getCell("A7").value, "Nr.");
  sheet.getCell("I8").value = 30.05;
  sheet.getCell("J8").value = "30,1";
  const values = await readMeasurements(await workbook.xlsx.writeBuffer(), ExcelJS);
  assert.deepEqual(values.get(1), ["30,05", "30,1", ""]);
});

test("Excel-Nachweise: Übersicht, Prüfergebnisse, Fähigkeit, MSA und Lenkungsplan", async () => {
  const sample = fullSample();
  const summary = summarize(sample);
  const load = async buffer => { const book = new ExcelJS.Workbook(); await book.xlsx.load(buffer); return book; };
  const overview = await load(await excelOverview(sample, [{ ppapNo: 9, label: "Maßprüfung", req: "V", toolTitle: "Maßprüfung", status: "erstellt" }], ExcelJS));
  assert.equal(overview.getWorksheet("Nachweisübersicht").getCell("B8").value, "Maßprüfung");
  const testing = await load(await excelTesting(sample, [["material", "Werkstoff"], ["environment", "Umwelt"]], ExcelJS));
  assert.equal(testing.getWorksheet("Prüfergebnisse").getCell("G9").value, "n.i.O.");
  const capability = await load(await excelCapability(sample, summary.capability, ExcelJS));
  assert.equal(capability.getWorksheet("Messwerte").getCell("B1").value, "Merkmal 2");
  assert.equal(capability.getWorksheet("Messwerte").rowCount, 31);
  const msa = await load(await excelMsa(sample, summary.msa, ExcelJS));
  assert.equal(msa.getWorksheet("Prüfmittel").getCell("A8").value, "PM-17");
  assert.ok(msa.getWorksheet("Verfahren 1").getCell("I2").value > 1.33);
  const plan = await load(await excelControlPlan(sample, controlPlanRows(sample, summary.rows), { phase: "Serie", library: ExcelJS }));
  const sheet = plan.getWorksheet("Produktionslenkungsplan");
  assert.equal(sheet.getCell("B8").value, "Stanzen");
  assert.equal(sheet.getCell("D8").value, 2);
  assert.equal(sheet.getCell("M8").value, "je Schicht");
  assert.equal(sheet.getCell("B9").value, "nicht zugeordnet");
});

test("Q-DAS-Messreihen für die Fähigkeitsuntersuchung", () => {
  const sample = fullSample();
  const rows = characteristicRows(sample.features);
  const text = qdasSeries(sample.meta, [{ row: rows[1], values: [12.01, 11.99] }, { row: rows[0], values: [30] }]);
  assert.match(text, /K0100 2/);
  assert.match(text, /K2001\/1 2/);
  assert.match(text, /K2110\/1 11\.9/);
  assert.match(text, /K0001\/1 11\.99\r\nK0001\/2 30/);
  assert.throws(() => qdasSeries(sample.meta, []), /Messreihen/);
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
  assert.throws(() => unpackSample("kein json"), /keine gültige/);
  assert.equal(fileBase({ ...sample, info: { ...sample.info, babtecNo: "BM-1" } }), "BM-1_4711");
});

test("PDF-Nachweise und Bemusterungsbericht", async () => {
  const drawing = await pdfLib.PDFDocument.create();
  drawing.addPage([842, 595]);
  const drawingBytes = await drawing.save();
  const sample = fullSample();
  const summary = summarize(sample);
  assert.equal(colorDifference(sample.appearance.colors[0]), 0.5);
  assert.deepEqual(resultLines(sample, summary).map(line => [line[0], line[2]]), [
    ["Maßprüfung", "nok"], ["Werkstoff / Funktion", "nok"], ["Aussehen", "ok"], ["Prozessfähigkeit", summary.capability[0].study.verdict], ["Messsystemanalyse", "ok"]]);
  const options = { library: pdfLib, now };
  const documents = {
    "Teilevorlagebestätigung (PSW)": await coverDocument(sample, summary, options),
    "Maßprüfbericht": await dimensionReport(sample, summary, { ...options, drawingBytes }),
    "Prüfbericht Werkstoff und Funktion": await testingReport(sample, summary, options),
    "Aussehensbericht": await appearanceReport(sample, summary, options),
    "Nachweis Prozessfähigkeit": await capabilityReport(sample, summary, options),
    "Prüfmittel und Messsystemanalyse": await msaReport(sample, summary, options),
    "Prozessablaufdiagramm": await flowDiagram(sample, summary, options),
    "Produktionslenkungsplan": await controlPlan(sample, summary, options),
    "Musterbegleitschein": await sampleSheet(sample, summary, options),
    "Änderungen und Kundenanforderungen": await requirementsReport(sample, summary, options),
  };
  for (const [title, bytes] of Object.entries(documents)) {
    const loaded = await pdfLib.PDFDocument.load(bytes);
    assert.equal(loaded.getTitle(), `${title} BM-1`);
  }
  assert.equal((await pdfLib.PDFDocument.load(documents["Maßprüfbericht"])).getPageCount(), 3);
  sample.labels.masterCount = "2";
  const labels = await pdfLib.PDFDocument.load(await sampleLabels(sample, summary, options));
  assert.equal(labels.getPageCount(), 1);
  sample.info.standard = "vda";
  assert.equal((await pdfLib.PDFDocument.load(await coverDocument(sample, summary, options))).getTitle(), "Deckblatt PPF-Bericht BM-1");
  const merged = await pdfLib.PDFDocument.load(await mergePdfs(Object.values(documents), "Bemusterungsbericht BM-1", pdfLib));
  const pages = await Promise.all(Object.values(documents).map(async bytes => (await pdfLib.PDFDocument.load(bytes)).getPageCount()));
  assert.equal(merged.getPageCount(), pages.reduce((a, b) => a + b));
});

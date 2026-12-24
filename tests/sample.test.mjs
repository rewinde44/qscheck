import assert from "node:assert/strict";
import { test } from "node:test";
import * as pdfLib from "pdf-lib";
import {
  createSample, featureStatistics, fileBase, handoverIndex, migrateLegacyDraft, nextSampleNumber, normalizeSample, readiness, resampleFrom, summarize,
} from "../public/assets/sample-data.mjs";
import { packSample, unpackSample } from "../public/assets/sample-share.mjs";
import { characteristicRows } from "../public/assets/inspection-data.mjs";
import { sampleReport } from "../public/assets/sample-report.mjs";

const now = new Date("2026-12-23T10:00:00Z");
const feature = (number, dimension, readings) => ({ number, page: 1, x: 100, y: 100, type: "dimension", label: "", dimension, readings,
  specification: "", standard: "", category: "", grade: "", context: "" });

test("Bemusterungsnummern laufen je Jahr hoch", () => {
  assert.equal(nextSampleNumber([], now), "EMP-2026-001");
  assert.equal(nextSampleNumber([{ number: "EMP-2026-007" }, { number: "EMP-2025-020" }], now), "EMP-2026-008");
});

test("Status und Fortschritt folgen Messwerten, Nachweisen, Klärungen und Übergabe", () => {
  const sample = createSample([], { info: { quantity: "3", level: "1", dueDate: "2026-12-01" }, meta: { part: "4711" } }, now);
  let summary = summarize(sample, now);
  assert.equal(summary.status.key, "planning");
  sample.features = [feature(1, "30±0,2", "30,0\n30,1\n29,9"), feature(2, "12+0,1", "12,05\n12,2")];
  summary = summarize(sample, now);
  assert.equal(summary.status.key, "preparation");
  assert.equal(summary.overdue, true);
  assert.equal(summary.passed.length, 1);
  assert.equal(summary.failed.length, 1);
  assert.equal(summary.checks.find(item => item.key === "dimensions").status, "nok");
  assert.equal(summary.checks.find(item => item.key === "material").owner, "Lieferant");
  assert.equal(summary.checks.find(item => item.key === "function").status, "na");

  sample.features[1].readings = "12,05\n12,02\n12,08";
  sample.checks.material = { status: "ok", owner: "Labor" };
  sample.findings = [{ id: "k1", title: "Toleranz Pos. 2", status: "open" }];
  summary = summarize(sample, now);
  assert.equal(summary.ready, false);
  sample.findings[0].status = "done";
  summary = summarize(sample, now);
  assert.equal(summary.ready, true);
  assert.equal(summary.status.key, "ready");
  assert.equal(summary.checks.find(item => item.key === "material").owner, "Labor");
  assert.equal(summary.progress, 100);

  sample.handover = { ...sample.handover, closedAt: "2026-12-23", by: "A. Prüfer" };
  summary = summarize(sample, now);
  assert.equal(summary.closed, true);
  assert.equal(summary.overdue, false);
  assert.equal(summary.status.label, "An Babtec übergeben");
});

test("n.i.O. blockiert die Übergabe nicht – bewertet wird in Babtec", () => {
  const sample = createSample([], { info: { quantity: "1", level: "1" }, meta: { part: "1" } }, now);
  sample.features = [feature(1, "10±0,1", "10,3")];
  sample.checks.material = { status: "ok" };
  const summary = summarize(sample, now);
  assert.equal(summary.ready, true);
  const issues = readiness(sample, summary);
  assert.ok(issues.some(item => item.kind === "info" && /Babtec/.test(item.text)));
});

test("Ehemals freigegebene Bemusterungen gelten als übergeben", () => {
  const sample = normalizeSample({ id: "x1", number: "EMP-2026-004", decision: { result: "released", approver: "B. Leitung", closedAt: "2026-11-02" } });
  assert.equal(sample.handover.closedAt, "2026-11-02");
  assert.equal(sample.handover.by, "B. Leitung");
  assert.equal(sample.decision, undefined);
  assert.equal(summarize(sample, now).status.key, "handed");
});

test("Prüfstand nennt fehlende Angaben, offene Nachweise und besondere Merkmale ohne Prüfmittel", () => {
  const sample = createSample([], { info: { quantity: "2", level: "1" } }, now);
  sample.features = [{ ...feature(1, "10±0,1", "10,3\n10,0"), special: "CC" }];
  const issues = readiness(sample, summarize(sample, now)).map(item => item.text).join(" | ");
  assert.match(issues, /Teilenummer fehlt/);
  assert.match(issues, /Babtec-Vorgangsnummer fehlt/);
  assert.match(issues, /Keine Zeichnung/);
  assert.match(issues, /besondere\(s\) Merkmal\(e\) ohne Prüfmittel/);
  assert.match(issues, /Nachweis\(e\) noch offen/);
});

test("Inhaltsverzeichnis des Babtec-Pakets nennt Vorgang und Dateien", () => {
  const sample = createSample([], { meta: { part: "4711", description: "Halter" }, info: { babtecNo: "BM-26-0815", engineer: "T. Technik" } }, now);
  assert.equal(fileBase(sample), "BM-26-0815_4711");
  const text = handoverIndex(sample, summarize(sample, now), [{ path: "BM-26-0815_4711_Pruefbericht.pdf", use: "Prüfbericht" }], now);
  assert.match(text, /Babtec-Vorgang\s+BM-26-0815/);
  assert.match(text, /T\. Technik/);
  assert.match(text, /BM-26-0815_4711_Pruefbericht\.pdf\n    Prüfbericht/);
});

test("Austauschdatei transportiert Bemusterung und Anhänge und weist Fremdes ab", () => {
  const sample = createSample([], { meta: { part: "4711" } }, now);
  const files = [
    { key: `sample:${sample.id}:drawing`, name: "z.pdf", type: "application/pdf", base64: "JVBERg==" },
    { key: `sample:${sample.id}:att:abc123`, name: "3.1.pdf", type: "application/pdf", base64: "AAAA" },
    { key: "sample:other:drawing", name: "fremd.pdf", type: "application/pdf", base64: "AAAA" },
  ];
  const packed = JSON.stringify(packSample(sample, files, now));
  const { sample: opened, files: restored } = unpackSample(packed);
  assert.equal(opened.id, sample.id);
  assert.deepEqual(restored.map(file => file.key), [`sample:${sample.id}:drawing`, `sample:${sample.id}:att:abc123`]);
  const tampered = JSON.parse(packed);
  tampered.files[0].ref = "../ui:theme";
  assert.throws(() => unpackSample(JSON.stringify(tampered)), /beschädigte/);
  assert.throws(() => unpackSample(JSON.stringify({ format: "qs-check-backup", version: 2 })), /Sicherung/);
  assert.throws(() => unpackSample("kein json"), /keine gültige/);
});

test("Statistik berechnet Mittelwert, Streuung und Cpk", () => {
  const [row] = characteristicRows([feature(1, "10±0,3", "10,0\n10,1\n9,9\n10,0\n10,0")]);
  const stats = featureStatistics(row);
  assert.equal(stats.n, 5);
  assert.ok(Math.abs(stats.mean - 10) < 1e-9);
  assert.ok(Math.abs(stats.s - 0.0707107) < 1e-6);
  assert.ok(Math.abs(stats.cpk - 0.3 / (3 * stats.s)) < 1e-9);
});

test("Nachbemusterung übernimmt Merkmale ohne Messwerte", () => {
  const sample = createSample([], { meta: { part: "4711" } }, now);
  sample.features = [feature(1, "30±0,2", "31")];
  const next = resampleFrom(sample, [sample], now);
  assert.equal(next.number, "EMP-2026-002");
  assert.equal(next.info.reason, "resample");
  assert.equal(next.features[0].readings, "");
  assert.equal(next.previousNumber, sample.number);
  assert.equal(sample.features[0].readings, "31");
});

test("Frühere Zeichnungsentwürfe werden zu Bemusterungen", () => {
  const sample = migrateLegacyDraft("inspection:abc123", { meta: { part: "P-1" }, features: [feature(3, "5±0,1", "")] }, [], now);
  assert.equal(sample.meta.part, "P-1");
  assert.equal(sample.features.length, 1);
  assert.deepEqual(sample.drawing, { hash: "abc123", name: "", missing: true });
});

test("Prüfbericht und Bemusterungsplan enthalten Deckblatt, Merkmalliste und gestempelte Zeichnung", async () => {
  const drawing = await pdfLib.PDFDocument.create();
  drawing.addPage([842, 595]);
  const bytes = await drawing.save();
  const sample = createSample([], { meta: { part: "4711", description: "Halter" }, info: { quantity: "2", level: "1", babtecNo: "BM-1" } }, now);
  sample.features = [{ ...feature(1, "30±0,2", "30,0\n30,5"), special: "SC", gauge: "Messschieber" }];
  sample.findings = [{ id: "a", title: "Merkmal 1 Toleranz", description: "Passt die Toleranz zur Funktion?", action: "Ja, ±0,2 bleibt", owner: "Technik", due: "2027-01-10", status: "done" }];
  for (const mode of ["report", "plan"]) {
    const report = await sampleReport(sample, summarize(sample, now), { drawingBytes: bytes, library: pdfLib, now, mode });
    const loaded = await pdfLib.PDFDocument.load(report);
    assert.equal(loaded.getPageCount(), 3);
    assert.equal(loaded.getTitle(), `${mode === "plan" ? "Bemusterungsplan" : "Prüfbericht Erstbemusterung"} BM-1`);
  }
});

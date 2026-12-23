import assert from "node:assert/strict";
import { test } from "node:test";
import * as pdfLib from "pdf-lib";
import {
  createSample, featureStatistics, migrateLegacyDraft, nextSampleNumber, readiness, resampleFrom, summarize,
} from "../public/assets/sample-data.mjs";
import { characteristicRows } from "../public/assets/inspection-data.mjs";
import { sampleReport } from "../public/assets/sample-report.mjs";

const now = new Date("2026-12-23T10:00:00Z");
const feature = (number, dimension, readings) => ({ number, page: 1, x: 100, y: 100, type: "dimension", label: "", dimension, readings,
  specification: "", standard: "", category: "", grade: "", context: "" });

test("Bemusterungsnummern laufen je Jahr hoch", () => {
  assert.equal(nextSampleNumber([], now), "EMP-2026-001");
  assert.equal(nextSampleNumber([{ number: "EMP-2026-007" }, { number: "EMP-2025-020" }], now), "EMP-2026-008");
});

test("Status und Fortschritt folgen Messwerten, Prüfumfang und Entscheidung", () => {
  const sample = createSample([], { info: { quantity: "3", level: "1", dueDate: "2026-12-01" }, meta: { part: "4711" } }, now);
  sample.features = [feature(1, "30±0,2", "30,0\n30,1\n29,9"), feature(2, "12+0,1", "12,05\n12,2")];
  let summary = summarize(sample, now);
  assert.equal(summary.status.key, "progress");
  assert.equal(summary.overdue, true);
  assert.equal(summary.passed.length, 1);
  assert.equal(summary.failed.length, 1);
  assert.equal(summary.checks.find(item => item.key === "dimensions").status, "nok");
  assert.equal(summary.checks.find(item => item.key === "function").status, "na");

  sample.features[1].readings = "12,05\n12,02\n12,08";
  sample.checks.material = { status: "ok" };
  summary = summarize(sample, now);
  assert.equal(summary.ready, true);
  assert.equal(summary.suggestion, "released");
  assert.equal(summary.status.key, "review");
  assert.equal(summary.progress, 100);

  sample.decision = { ...sample.decision, result: "released", closedAt: "2026-12-23" };
  summary = summarize(sample, now);
  assert.equal(summary.closed, true);
  assert.equal(summary.overdue, false);
  assert.equal(summary.status.label, "Freigegeben");
});

test("Prüfstand nennt fehlende Angaben und n.i.O.-Merkmale ohne Abweichung", () => {
  const sample = createSample([], { info: { quantity: "2", level: "1" } }, now);
  sample.features = [feature(1, "10±0,1", "10,3\n10,0")];
  const issues = readiness(sample, summarize(sample, now)).map(item => item.text).join(" | ");
  assert.match(issues, /Teilenummer fehlt/);
  assert.match(issues, /Keine Zeichnung/);
  assert.match(issues, /ohne erfasste Abweichung/);
  assert.match(issues, /Prüfung\(en\) im Prüfumfang offen/);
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

test("Der Erstmusterprüfbericht enthält Deckblatt, Merkmalliste und gestempelte Zeichnung", async () => {
  const drawing = await pdfLib.PDFDocument.create();
  drawing.addPage([842, 595]);
  const bytes = await drawing.save();
  const sample = createSample([], { meta: { part: "4711", description: "Halter" }, info: { quantity: "2", level: "1" } }, now);
  sample.features = [feature(1, "30±0,2", "30,0\n30,5")];
  sample.findings = [{ id: "a", title: "Merkmal 1 zu groß", description: "", action: "Werkzeug korrigieren", owner: "QS", due: "2027-01-10", status: "open" }];
  sample.decision = { ...sample.decision, result: "rejected", approver: "M. Muster", date: "2026-12-23" };
  const report = await sampleReport(sample, summarize(sample, now), { drawingBytes: bytes, library: pdfLib, now });
  const loaded = await pdfLib.PDFDocument.load(report);
  assert.equal(loaded.getPageCount(), 3);
  assert.equal(loaded.getTitle(), `Erstmusterprüfbericht ${sample.number}`);
});

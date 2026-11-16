import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { PDFArray, PDFDocument, StandardFonts, degrees } from "pdf-lib";
import {
  characteristicRows, drawingSuggestions, evaluateCharacteristic, measurementSeries, nextStampNumber, parseDrawingDimension, qdasPlan,
} from "../public/assets/inspection-data.mjs";
import { excelPlan } from "../public/assets/inspection-export.mjs";
import { stampedPdf } from "../public/assets/inspection-pdf.mjs";

const base = { standard: "", category: "", grade: "", context: "", label: "Breite", number: 3, page: 1 };
const meta = { part: "P-1", description: "Prüfteil", drawing: "Z-22", revision: "A" };

test("Zeichnungsmaße behalten das Vorzeichen und exakte Grenzwerte", () => {
  const cases = [
    ["30+-0,7", 29.3, 30.7], ["30+/-0,7", 29.3, 30.7], ["30+0,7", 30, 30.7],
    ["30−0,7", 29.3, 30], ["⌀30+0,2/−0,1", 29.9, 30.2], ["30+0,2/+0,1", 30.1, 30.2],
  ];
  for (const [dimension, min, max] of cases) {
    const result = evaluateCharacteristic({ ...base, dimension });
    assert.equal(result.minimum / 1e6, min);
    assert.equal(result.maximum / 1e6, max);
  }
  assert.match(parseDrawingDimension("30+/0,7").error, /eingeben/);
  assert.match(evaluateCharacteristic({ ...base, dimension: "0,3±0,4" }).error, /unter null/);
});

test("Merkmale mit nicht verfügbaren Vorgaben verwenden ausdrücklich eingegebene Abmaße", () => {
  const feature = { ...base, standard: "unavailable" };
  assert.match(evaluateCharacteristic({ ...feature, dimension: "30" }).error, /Abmaße/);
  const result = evaluateCharacteristic({ ...feature, dimension: "30±0,7" });
  assert.equal(result.minimum, 29_300_000);
  assert.equal(result.maximum, 30_700_000);
});

test("Freie Stempelnummern werden wiederverwendet", () => {
  assert.equal(nextStampNumber([{ number: 1 }, { number: 3 }, { number: 5 }, { number: 2 }]), 4);
  assert.equal(nextStampNumber([]), 1);
});

test("Eingefügte Messreihen erkennen Gradzeichen, Dezimalkommas, Tabulatoren und Lücken", () => {
  const angular = { ...base, type: "angle", dimension: "90°+0,2°/−0,1°", readings: "89,9°\t90,200001\r\n\r\n90,0;falsch" };
  const result = evaluateCharacteristic(angular);
  assert.equal(result.unit, "°");
  assert.equal(result.minimum, 89_900_000);
  assert.equal(result.maximum, 90_200_000);
  assert.deepEqual(measurementSeries(angular).map(value => [value.sample, value.status]),
    [[1, "pass"], [2, "fail"], [3, "missing"], [4, "pass"], [5, "invalid"]]);
});

test("PDF-Textvorschläge erkennen getrennte Maßteile, aber keine Datumsangaben", () => {
  const item = (str, x, y, width) => ({ str, transform: [8, 0, 0, 8, x, y], width, height: 8 });
  const viewport = {
    width: 600, height: 400,
    convertToViewportPoint: (x, y) => [x, 400 - y],
    convertToPdfPoint: (x, y) => [x, 400 - y],
  };
  const candidates = drawingSuggestions([
    item("30±0,7", 60, 200, 42), item("2026-11-10", 90, 50, 70),
    item("25", 90, 140, 12), item("+0,2", 105, 143, 22), item("-0,1", 105, 137, 22),
  ], viewport);
  assert.deepEqual(candidates.map(row => row.dimension), ["30±0,7", "25+0,2/-0,1"]);
  assert.equal(candidates[0].x, 45);
});

test("DFD und XLSX enthalten dieselben Stempelnummern und numerischen Grenzen", async () => {
  const rows = characteristicRows([{ ...base, dimension: "30±0,7" }, { ...base, number: 6, page: 2, dimension: "20+0,2" }]);
  const dfd = qdasPlan(meta, rows);
  assert.match(dfd, /^\uFEFFK0100 2\r\nK1001 P-1\r\nK1002 Prüfteil\r\n/);
  assert.match(dfd, /K2001\/2 6\r\n/);
  assert.match(dfd, /K2110\/1 29\.3\r\nK2111\/1 30\.7\r\n/);
  assert.doesNotMatch(dfd, /K0001/);
  assert.throws(() => qdasPlan(meta, characteristicRows([{ ...base, dimension: "30" }])), /gültiges Maß/);
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(await excelPlan(meta, rows, ExcelJS));
  const sheet = reopened.getWorksheet("Merkmalliste");
  assert.equal(sheet.getCell("A7").value, 6);
  assert.equal(sheet.getCell("B7").value, 2);
  assert.equal(sheet.getCell("F6").value, 29.3);
  assert.equal(sheet.getCell("G6").value, 30.7);
  assert.equal(sheet.getCell("E2").value, "Prüfteil");
});

test("DFQ gruppiert variable und attributive Ergebnisse je Prüfling und sperrt Lücken", async () => {
  const distance = { ...base, number: 4, label: "", type: "distance", dimension: "30±0,7", readings: "29,325\n31" };
  const material = { ...base, number: 7, label: "", type: "material", dimension: "", specification: "PA 66", readings: "i.O.\tn.i.O." };
  const rows = characteristicRows([material, distance]);
  const dfq = qdasPlan(meta, rows, { includeMeasurements: true });
  assert.match(dfq, /K2001\/1 4\r\nK2002\/1 Abstand\r\nK2004\/1 0\r\nK2009\/1 200\r\nK2022\/1 3/);
  assert.match(dfq, /K2001\/2 7\r\nK2002\/2 Materialangabe\r\nK2004\/2 1\r\nK2900\/2 PA 66/);
  assert.match(dfq, /K0001\/1 29\.325\r\nK0020\/2 1000\r\nK0021\/2 0\r\nK0002\/0 0\r\nK0001\/1 31\r\nK0020\/2 1000\r\nK0021\/2 1\r\nK0002\/0 0\r\n$/);
  for (const readings of ["i.O.", "i.O.\n\nn.i.O."]) {
    const incomplete = characteristicRows([distance, { ...material, readings }]);
    assert.throws(() => qdasPlan(meta, incomplete, { includeMeasurements: true }), /Stempel 7.*Prüfling 2/);
  }
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(await excelPlan(meta, rows, ExcelJS));
  const sheet = reopened.getWorksheet("Messwerte");
  assert.deepEqual(sheet.getRow(2).values.slice(1), [1, 4, "Abstand", 29.325, "mm", "i.O.", "29,325"]);
  assert.equal(sheet.getCell("D5").value, null);
  assert.deepEqual(sheet.getRow(5).values.slice(5), ["", "n.i.O.", "n.i.O."]);
});

test("PDF-Stempel werden als Seiteninhalt geschrieben und erhalten Seitenrotation und Ausschnitt", async () => {
  const lib = await import("pdf-lib");
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.addPage([600, 400]).drawText("Seite 1", { font });
  const rotated = document.addPage([480, 650]);
  rotated.setRotation(degrees(90));
  rotated.setCropBox(15, 20, 435, 600);
  rotated.drawText("Seite 2", { font });
  const original = await document.save();
  const saved = await stampedPdf(original, [{ number: 2, page: 2, x: 90, y: 180 }], lib);
  const reopened = await PDFDocument.load(saved);
  assert.equal(reopened.getPageCount(), 2);
  const page = reopened.getPage(1);
  assert.equal(page.getRotation().angle, 90);
  assert.deepEqual(page.getCropBox(), { x: 15, y: 20, width: 435, height: 600 });
  assert.ok(page.node.Contents() instanceof PDFArray);
  assert.ok(page.node.Contents().size() > document.getPage(1).node.Contents().size());
});

test("PDF hängt die Messwerte paginiert hinter die ursprüngliche Zeichnung", async () => {
  const lib = await import("pdf-lib");
  const drawing = await PDFDocument.create();
  drawing.addPage([600, 400]);
  const features = characteristicRows([{
    ...base, label: "Prüfmaß", dimension: "20±0,2", x: 100, y: 150,
    readings: Array.from({ length: 24 }, () => "20,1").join("\n"),
  }]);
  const reopened = await PDFDocument.load(await stampedPdf(await drawing.save(), features, lib, meta));
  assert.equal(reopened.getPageCount(), 3);
  assert.equal(reopened.getPage(0).getWidth(), 600);
  assert.equal(reopened.getPage(2).getWidth(), 842);
});

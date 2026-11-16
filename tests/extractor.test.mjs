import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { spreadsheet } from "../public/assets/extractor-module.mjs";
import { placeholderRange } from "../public/assets/extractor-word.mjs";

test("Word-Platzhalter ersetzen nur den vorgesehenen Bereich", () => {
  const sentence = "Werkstoff: {{Material}}. Freigabe offen.";
  assert.equal(sentence.slice(...placeholderRange(sentence, 0, false)), "{{Material}}");
  const two = "{{Material}} / [[Norm]]";
  assert.equal(two.slice(...placeholderRange(two, 18, false)), "[[Norm]]");
  assert.equal(placeholderRange(two, 13, false), undefined);
  assert.deepEqual(placeholderRange("Hier eingeben", 4, true), [0, 13]);
});

test("Der Excel-Extrakt erhält Tabellenstruktur, Originaltext und Absatzumbrüche", async () => {
  const bytes = await spreadsheet([
    { kind: "table", title: "Prüfung", headers: ["Kennung", "Originalwert"], rows: [["0012", "=42"], ["0013", "70 Shore A"]] },
    { kind: "text", title: "Notizen", text: "Erster Absatz\n\nZweiter Absatz" },
  ], ExcelJS);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const [table, text] = workbook.worksheets;
  assert.equal(table.getCell("A1").value, "Kennung");
  assert.equal(table.getCell("A2").value, "0012");
  assert.equal(table.getCell("B2").value, "=42");
  assert.equal(table.getCell("B3").value, "70 Shore A");
  assert.equal(text.getCell("A2").value, "Erster Absatz");
  assert.equal(text.getCell("A4").value, "Zweiter Absatz");
});

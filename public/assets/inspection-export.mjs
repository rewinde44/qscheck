import { scale } from "./tolerance.mjs";
import { standards } from "./tolerance-standards.mjs";
import { featureName, featureType, measurementLabels } from "./inspection-data.mjs";

let excelPromise;

export function loadExcel() {
  excelPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("../vendor/exceljs.js", import.meta.url).href;
    script.onload = () => resolve(globalThis.ExcelJS);
    script.onerror = () => {
      excelPromise = null;
      script.remove();
      reject(new Error("Die Excel-Bibliothek konnte nicht geladen werden."));
    };
    document.head.append(script);
  });
  return excelPromise;
}

let zipPromise;

export function loadZip() {
  if (globalThis.JSZip) return Promise.resolve(globalThis.JSZip);
  zipPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("../vendor/jszip.js", import.meta.url).href;
    script.onload = () => resolve(globalThis.JSZip);
    script.onerror = () => {
      zipPromise = null;
      script.remove();
      reject(new Error("Die ZIP-Bibliothek konnte nicht geladen werden."));
    };
    document.head.append(script);
  });
  return zipPromise;
}

const specialLabels = { SC: "BM / SC", CC: "CC" };

function numeric(value) {
  return value === undefined ? null : value / scale;
}

function styleHeader(sheet, index, values) {
  const row = sheet.getRow(index);
  row.values = values;
  row.height = 24;
  row.eachCell(cell => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF205A4D" } };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle" };
  });
}

export async function excelPlan(meta, rows, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Merkmalliste", { views: [{ state: "frozen", ySplit: 5 }] });
  sheet.columns = [16, 10, 32, 30, 14, 15, 15, 12, 48, 12, 46, 27, 13, 28, 18].map(width => ({ width }));
  sheet.mergeCells("A1:O1");
  sheet.getCell("A1").value = "Erstbemusterung · Merkmalliste";
  sheet.getCell("A1").font = { bold: true, size: 17, color: { argb: "FF173C33" } };
  sheet.getRow(1).height = 28;
  sheet.mergeCells("B2:C2");
  sheet.mergeCells("E2:H2");
  sheet.mergeCells("B3:C3");
  sheet.mergeCells("E3:H3");
  for (const [address, value] of Object.entries({
    A2: "Teilenummer", B2: meta.part, D2: "Teilebezeichnung", E2: meta.description,
    A3: "Zeichnung", B3: meta.drawing, D3: "Revision", E3: meta.revision,
  })) sheet.getCell(address).value = value;
  styleHeader(sheet, 5, ["Stempel", "Seite", "Merkmal", "Zeichnungsmaß / Prüfvorgabe", "Nennmaß", "Untergrenze", "Obergrenze",
    "Einheit", "Norm / Kategorie", "Klasse", "Prüfhinweis", "Merkmalsart", "Prüflinge", "Prüfmittel", "Besonderes Merkmal"]);
  rows.forEach((row, index) => {
    const standard = row.attributive ? undefined : standards[row.standard];
    const category = standard?.variants[row.category]?.label;
    const source = standard ? [standard.edition ?? standard.label.split(" · ")[0], category].filter(Boolean).join(" / ") : "Zeichnung";
    const record = sheet.addRow([
      row.number, row.page, featureName(row), row.attributive ? row.specification : row.dimension, numeric(row.nominal),
      row.error ? null : numeric(row.minimum), row.error ? null : numeric(row.maximum),
      row.unit ?? "", row.attributive ? "" : source, row.attributive ? "" : row.grade, row.error ?? "",
      featureType(row).label, row.measurements?.length ?? 0, row.gauge ?? "", specialLabels[row.special] ?? "",
    ]);
    record.eachCell({ includeEmpty: true }, cell => {
      if (index % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F7F4" } };
      cell.alignment = { vertical: "middle" };
    });
  });
  for (const column of [5, 6, 7]) sheet.getColumn(column).numFmt = "0.######";
  sheet.autoFilter = { from: "A5", to: `O${5 + rows.length}` };
  if (rows.some(row => row.measurements?.length)) {
    const readings = workbook.addWorksheet("Messwerte", { views: [{ state: "frozen", ySplit: 1 }] });
    readings.columns = [14, 12, 36, 16, 13, 15, 32].map(width => ({ width }));
    styleHeader(readings, 1, ["Prüfling", "Stempel", "Merkmal", "Messwert", "Einheit", "Bewertung", "Originaleingabe"]);
    for (const row of rows) {
      for (const item of row.measurements ?? []) {
        readings.addRow([item.sample, row.number, featureName(row), numeric(item.units),
          row.attributive ? "" : featureType(row).unit, measurementLabels[item.status], item.raw]);
      }
    }
    readings.getColumn(4).numFmt = "0.######";
    readings.autoFilter = { from: "A1", to: `G${readings.rowCount}` };
  }
  return workbook.xlsx.writeBuffer();
}

export function downloadExport(data, name, mime) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

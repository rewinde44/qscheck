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

function title(sheet, text, columns) {
  sheet.mergeCells(1, 1, 1, columns);
  sheet.getCell("A1").value = text;
  sheet.getCell("A1").font = { bold: true, size: 16, color: { argb: "FF173C33" } };
  sheet.getRow(1).height = 26;
}

function heading(sheet, start, pairs) {
  pairs.forEach(([label, value], index) => {
    const row = sheet.getRow(start + Math.floor(index / 2));
    const column = (index % 2) * 3 + 1;
    row.getCell(column).value = label;
    row.getCell(column).font = { color: { argb: "FF5B6577" } };
    row.getCell(column + 1).value = value || "";
    row.getCell(column + 1).font = { bold: true };
  });
}

function zebra(row, index) {
  row.eachCell({ includeEmpty: true }, cell => {
    if (index % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F7F4" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
}

function sampleHeader(sample) {
  return [
    ["Teilenummer", sample.meta.part], ["Bezeichnung", sample.meta.description],
    ["Zeichnung / Index", [sample.meta.drawing, sample.meta.revision].filter(Boolean).join(" / ")], ["Lieferant", sample.info.supplier],
    ["Vorgang", sample.info.babtecNo || sample.number], ["Kunde", sample.info.customer],
  ];
}

const measureHeader = "Nr.";

/** Merkmalliste zum Ausfüllen durch den Lieferanten; die Spalten P1 … Pn lassen sich mit readMeasurements wieder einlesen. */
export async function excelSupplierSheet(sample, rows, quantity, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const columns = 9 + quantity;
  const sheet = workbook.addWorksheet("Messwerte", { views: [{ state: "frozen", ySplit: 7, xSplit: 2 }] });
  sheet.columns = [7, 28, 22, 12, 12, 9, 10, 22, ...Array(quantity).fill(11), 30].map(width => ({ width }));
  title(sheet, "Erstbemusterung · Merkmalliste zum Ausfüllen", columns);
  heading(sheet, 2, sampleHeader(sample));
  sheet.getCell("A5").value = `Bitte je Prüfling einen Messwert bzw. i.O./n.i.O. eintragen (${quantity} Prüflinge). Spalten und Zeilen nicht verschieben.`;
  sheet.getCell("A5").font = { italic: true, color: { argb: "FF5B6577" } };
  styleHeader(sheet, 7, [measureHeader, "Merkmal", "Sollwert / Vorgabe", "Untergrenze", "Obergrenze", "Einheit", "BM", "Prüfmittel",
    ...Array.from({ length: quantity }, (_, index) => `P${index + 1}`), "Bemerkung"]);
  rows.forEach((row, index) => {
    const record = sheet.addRow([
      row.number, featureName(row), row.attributive ? row.specification || "i.O./n.i.O." : row.dimension,
      row.attributive || row.error ? null : numeric(row.minimum), row.attributive || row.error ? null : numeric(row.maximum),
      row.attributive ? "" : featureType(row).unit, specialLabels[row.special] ?? "", row.gauge ?? "",
      ...Array.from({ length: quantity }, (_, column) => row.measurements?.[column]?.raw || null), "",
    ]);
    zebra(record, index);
    for (let column = 9; column < 9 + quantity; column++) {
      record.getCell(column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFBE6" } };
      record.getCell(column).protection = { locked: false };
    }
  });
  for (const column of [4, 5]) sheet.getColumn(column).numFmt = "0.######";
  return workbook.xlsx.writeBuffer();
}

/** Liest Messwerte aus einer ausgefüllten Merkmalliste: Map Stempelnummer → Werte je Prüfling (als Text). */
export async function readMeasurements(buffer, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  await workbook.xlsx.load(buffer);
  for (const sheet of workbook.worksheets) {
    let headerRow = 0;
    sheet.eachRow((row, index) => {
      if (!headerRow && String(row.getCell(1).value ?? "").trim() === measureHeader) headerRow = index;
    });
    if (!headerRow) continue;
    const columns = [];
    sheet.getRow(headerRow).eachCell((cell, column) => {
      const match = /^P(\d+)$/.exec(String(cell.value ?? "").trim());
      if (match) columns.push([Number(match[1]) - 1, column]);
    });
    const result = new Map();
    for (let index = headerRow + 1; index <= sheet.rowCount; index++) {
      const row = sheet.getRow(index);
      const number = Number(row.getCell(1).value);
      if (!Number.isInteger(number) || number < 1) continue;
      const values = [];
      for (const [position, column] of columns) {
        let value = row.getCell(column).value;
        if (value && typeof value === "object") value = value.result ?? value.text ?? "";
        values[position] = value === null || value === undefined ? "" : typeof value === "number" ? String(value).replace(".", ",") : String(value).trim();
      }
      result.set(number, values);
    }
    return result;
  }
  throw new Error("In der Datei wurde keine Merkmalliste mit der Spalte „Nr.“ gefunden.");
}

/** Nachweisübersicht: alle Elemente mit Anforderung nach Verfahren/Stufe und Stand. items: [{ ppapNo, label, req, tool, status }] */
export async function excelOverview(sample, items, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Nachweisübersicht", { views: [{ state: "frozen", ySplit: 7 }] });
  sheet.columns = [9, 42, 14, 38, 40].map(width => ({ width }));
  title(sheet, "Erstbemusterung · Nachweisübersicht", 5);
  heading(sheet, 2, sampleHeader(sample));
  sheet.getCell("A5").value = "V = vorlegen · H = beim Lieferanten hinterlegen · - = entfällt";
  sheet.getCell("A5").font = { italic: true, color: { argb: "FF5B6577" } };
  styleHeader(sheet, 7, ["PPAP-Nr.", "Nachweis", "Anforderung", "Erstellt mit", "Stand"]);
  items.forEach((item, index) => zebra(sheet.addRow([item.ppapNo ?? "", item.label, item.req, item.toolTitle, item.status]), index));
  return workbook.xlsx.writeBuffer();
}

/** Produktionslenkungsplan; entries: [{ step, row }] in Prozessreihenfolge. */
export async function excelControlPlan(sample, entries, { phase = "", library } = {}) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Produktionslenkungsplan", { views: [{ state: "frozen", ySplit: 7 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  sheet.columns = [8, 24, 20, 7, 24, 18, 12, 12, 8, 9, 22, 14, 16, 20, 26].map(width => ({ width }));
  title(sheet, `Produktionslenkungsplan${phase ? ` · ${phase}` : ""}`, 15);
  heading(sheet, 2, sampleHeader(sample));
  styleHeader(sheet, 7, ["Prozess-Nr.", "Prozessschritt", "Maschine / Vorrichtung", "Merkmal", "Produktmerkmal", "Spezifikation", "Untergrenze", "Obergrenze",
    "Einheit", "BM", "Prüfmethode / Prüfmittel", "Stichprobe", "Häufigkeit", "Lenkungsmethode", "Reaktionsplan"]);
  entries.forEach(({ step, row }, index) => {
    const record = sheet.addRow([step?.number ?? "", step?.name ?? "nicht zugeordnet", step?.machine ?? "", row.number, featureName(row),
      row.attributive ? row.specification || "attributiv" : row.dimension,
      row.attributive || row.error ? null : numeric(row.minimum), row.attributive || row.error ? null : numeric(row.maximum),
      row.attributive ? "" : featureType(row).unit, specialLabels[row.special] ?? "", row.gauge ?? "", row.sampleSize ?? "", row.frequency ?? "",
      row.control ?? "", row.reaction ?? ""]);
    zebra(record, index);
  });
  for (const column of [7, 8]) sheet.getColumn(column).numFmt = "0.######";
  return workbook.xlsx.writeBuffer();
}

const ratingText = value => ({ ok: "i.O.", nok: "n.i.O.", conditional: "mit Auflage" })[value] ?? "";

/** Werkstoff-, Funktions- und Zuverlässigkeitsprüfungen. */
export async function excelTesting(sample, kinds, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Prüfergebnisse", { views: [{ state: "frozen", ySplit: 7 }] });
  sheet.columns = [22, 30, 22, 30, 30, 8, 12].map(width => ({ width }));
  title(sheet, "Erstbemusterung · Werkstoff- und Funktionsprüfung", 7);
  heading(sheet, 2, [...sampleHeader(sample).slice(0, 4), ["Labor", sample.testing.lab], ["Zeugnis-Nr.", sample.testing.certificateNo]]);
  styleHeader(sheet, 7, ["Art", "Prüfung", "Norm / Methode", "Anforderung", "Ergebnis", "Anzahl", "Bewertung"]);
  sample.testing.tests.forEach((item, index) => zebra(sheet.addRow([kinds.find(([key]) => key === item.kind)?.[1] ?? "", item.name, item.standard,
    item.requirement, item.result, item.samples, ratingText(item.rating)]), index));
  return workbook.xlsx.writeBuffer();
}

/** Messreihen der Fähigkeitsuntersuchung: ein Blatt Übersicht, Werte spaltenweise je Merkmal. */
export async function excelCapability(sample, items, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Übersicht", { views: [{ state: "frozen", ySplit: 7 }] });
  sheet.columns = [7, 30, 12, 12, 8, 12, 12, 9, 9, 9, 9, 14].map(width => ({ width }));
  title(sheet, "Erstbemusterung · Prozessfähigkeit", 12);
  heading(sheet, 2, [...sampleHeader(sample).slice(0, 4), ["Maschine", sample.capability.machine], ["Mindest-Ppk", sample.capability.target]]);
  styleHeader(sheet, 7, ["Nr.", "Merkmal", "Untergrenze", "Obergrenze", "n", "Mittelwert", "Std.-Abw.", "Pp", "Ppk", "Cp", "Cpk", "Bewertung"]);
  const round = (value, digits) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
  items.forEach(({ number, feature, study }, index) => zebra(sheet.addRow([number, `${featureName(feature)} ${feature.dimension ?? ""}`.trim(),
    study.limits?.lower ?? null, study.limits?.upper ?? null, study.n, round(study.mean, 6), round(study.s, 6), round(study.pp, 3), round(study.ppk, 3),
    round(study.cp, 3), round(study.cpk, 3), ({ ok: "fähig", conditional: "bedingt fähig", nok: "nicht fähig" })[study.verdict] ?? "offen"]), index));
  const values = workbook.addWorksheet("Messwerte", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  values.getColumn(1).width = 8;
  styleHeader(values, 1, ["Wert", ...items.map(item => `Merkmal ${item.number}`)]);
  const longest = Math.max(0, ...items.map(item => item.study.values.length));
  for (let index = 0; index < longest; index++) values.addRow([index + 1, ...items.map(item => item.study.values[index] ?? null)]);
  items.forEach((_, index) => { values.getColumn(index + 2).width = 14; });
  return workbook.xlsx.writeBuffer();
}

/** Prüfmittelliste und Messsystemanalyse Verfahren 1. */
export async function excelMsa(sample, studies, library) {
  const { Workbook } = library ?? await loadExcel();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Prüfmittel", { views: [{ state: "frozen", ySplit: 7 }] });
  sheet.columns = [16, 30, 20, 14, 18, 14, 14].map(width => ({ width }));
  title(sheet, "Erstbemusterung · Prüfmittelliste", 7);
  heading(sheet, 2, sampleHeader(sample).slice(0, 4));
  styleHeader(sheet, 7, ["Prüfmittel-Nr.", "Bezeichnung", "Messbereich", "Auflösung", "Merkmale", "Kalibriert bis", "teilespezifisch"]);
  sample.msa.gauges.forEach((gauge, index) => zebra(sheet.addRow([gauge.number, gauge.name, gauge.range, gauge.resolution, gauge.features,
    gauge.calibratedUntil ? gauge.calibratedUntil.split("-").reverse().join(".") : "", gauge.special ? "ja" : "nein"]), index));
  const msa = workbook.addWorksheet("Verfahren 1", { views: [{ state: "frozen", ySplit: 1 }] });
  msa.columns = [16, 10, 14, 12, 8, 14, 14, 10, 10, 12].map(width => ({ width }));
  styleHeader(msa, 1, ["Prüfmittel", "Merkmal", "Referenzwert", "Toleranz", "n", "Mittelwert", "Std.-Abw.", "Cg", "Cgk", "Ergebnis"]);
  const round = (value, digits) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
  studies.forEach(({ study, result }, index) => {
    const gauge = sample.msa.gauges.find(item => item.id === study.gauge);
    zebra(msa.addRow([gauge?.number ?? "", study.feature ?? "", round(result.reference, 6), round(result.tolerance, 6), result.n, round(result.mean, 6),
      round(result.s, 6), round(result.cg, 3), round(result.cgk, 3), result.verdict === "ok" ? "fähig" : result.verdict === "nok" ? "nicht fähig" : "offen"]), index);
  });
  const values = workbook.addWorksheet("Messwerte");
  styleHeader(values, 1, ["Messung", ...studies.map(({ study }, index) => `Untersuchung ${index + 1}${study.feature ? ` (M ${study.feature})` : ""}`)]);
  const longest = Math.max(0, ...studies.map(item => item.result.values.length));
  for (let index = 0; index < longest; index++) values.addRow([index + 1, ...studies.map(item => item.result.values[index] ?? null)]);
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

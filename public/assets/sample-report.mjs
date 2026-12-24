// PDF-Unterlagen einer Bemusterung für die Ablage in Babtec:
// - "plan": Bemusterungsplan zur Abstimmung mit der Technik (Merkmale, Prüfmittel, Nachweise mit Verantwortlichen, Klärungspunkte)
// - "report": Prüfbericht mit Messwerten und Nachweisstatus. Bewertung und Freigabe erfolgen in Babtec.
import { featureName, measurementLabels } from "./inspection-data.mjs";
import { pdfText, stampedPdf } from "./inspection-pdf.mjs";
import { checkStates, formatDate, formatNumber, levels, reasons } from "./sample-data.mjs";
import { formatMillimeters } from "./tolerance.mjs";

const vendor = new URL("../vendor/", import.meta.url);
const label = (list, key) => list.find(([value]) => value === key)?.[1] ?? "–";
const stateLabel = key => label(checkStates, key);
const mm = value => value === undefined ? "–" : formatMillimeters(value);

export const reportTitles = { plan: "Bemusterungsplan", report: "Prüfbericht Erstbemusterung" };

export async function sampleReport(sample, summary, { drawingBytes, library, now = new Date(), mode = "report" } = {}) {
  const plan = mode === "plan";
  const lib = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  const reference = sample.info.babtecNo?.trim() || sample.number;
  pdf.setTitle(`${reportTitles[plan ? "plan" : "report"]} ${reference}`);
  pdf.setCreator("QS-Check");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const color = {
    ink: rgb(0.09, 0.13, 0.2), muted: rgb(0.36, 0.4, 0.48), line: rgb(0.84, 0.87, 0.91), head: rgb(0.18, 0.44, 0.93),
    soft: rgb(0.95, 0.96, 0.98), ok: rgb(0.05, 0.5, 0.34), warn: rgb(0.66, 0.39, 0), danger: rgb(0.79, 0.23, 0.16), white: rgb(1, 1, 1),
  };
  const reportPages = [];
  const title = `${reportTitles[plan ? "plan" : "report"]} ${reference}`;
  const subtitle = [sample.meta.part, sample.meta.description].filter(Boolean).join(" · ");

  function text(page, value, x, y, { size = 9, font = regular, fill = color.ink, width = 500 } = {}) {
    page.drawText(pdfText(value, font, size, width), { x, y, size, font, color: fill });
  }

  /** Splits text into at most maxLines lines that fit the width; the last line is shortened if needed. */
  function wrap(value, font, size, width, maxLines = 4) {
    const words = String(value ?? "").replace(/\s+/g, " ").trim().split(" ");
    const lines = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (!line || font.widthOfTextAtSize(pdfText(next, font, size, 1e6), size) <= width) line = next;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      lines[maxLines - 1] += " …";
    }
    return lines.length ? lines : [""];
  }

  function newPage(size, heading) {
    const page = pdf.addPage(size);
    reportPages.push(page);
    const [width, height] = size;
    page.drawRectangle({ x: 0, y: height - 6, width, height: 6, color: color.head });
    text(page, title, 36, height - 40, { size: 15, font: bold, width: width - 72 });
    text(page, subtitle, 36, height - 56, { size: 9, fill: color.muted, width: width - 72 });
    if (heading) text(page, heading, 36, height - 84, { size: 12, font: bold, width: width - 72 });
    return { page, width, height, y: height - (heading ? 104 : 80) };
  }

  /** Draws a table and continues on new pages; columns: [{ title, width, value(row), align }]. */
  function table(state, size, heading, columns, rows, { rowHeight = 16, tone } = {}) {
    let current = state;
    const drawHead = () => {
      let x = 36;
      current.page.drawRectangle({ x: 36, y: current.y - 5, width: current.width - 72, height: rowHeight + 1, color: color.ink });
      for (const column of columns) {
        text(current.page, column.title, x + 4, current.y, { size: 8, font: bold, fill: color.white, width: column.width - 8 });
        x += column.width;
      }
      current.y -= rowHeight + 1;
    };
    drawHead();
    rows.forEach((row, index) => {
      const cells = columns.map(column => {
        const fill = tone?.(row, column) ?? color.ink;
        const font = fill === color.ink ? regular : bold;
        const lines = column.wrap ? wrap(column.value(row), font, 8, column.width - 8) : [column.value(row)];
        return { fill, font, lines };
      });
      const height = rowHeight + (Math.max(...cells.map(cell => cell.lines.length)) - 1) * 10;
      if (current.y - height < 40) {
        current = newPage(size, `${heading} (Fortsetzung)`);
        drawHead();
      }
      if (index % 2 === 0) current.page.drawRectangle({ x: 36, y: current.y - height + rowHeight - 5, width: current.width - 72, height, color: color.soft });
      let x = 36;
      columns.forEach((column, columnIndex) => {
        const { fill, font, lines } = cells[columnIndex];
        lines.forEach((line, lineIndex) => {
          text(current.page, line, x + 4, current.y - lineIndex * 10, { size: 8, font, fill, width: column.width - 8 });
        });
        x += column.width;
      });
      current.y -= height;
    });
    current.y -= 12;
    return current;
  }

  // ---------- Deckblatt ----------
  const portrait = [595.28, 841.89];
  let state = newPage(portrait);
  const field = (page, name, value, x, y, width) => {
    text(page, name, x, y, { size: 7.5, fill: color.muted, width });
    text(page, value || "–", x, y - 12, { size: 10, font: bold, width });
  };
  const info = sample.info;
  const blocks = [
    ["Teil", [["Teilenummer", sample.meta.part], ["Teilebezeichnung", sample.meta.description], ["Zeichnungsnummer", sample.meta.drawing],
      ["Index / Revision", sample.meta.revision], ["Werkstoff", info.material], ["Zeichnungsdatei", sample.drawing?.name]]],
    ["Bemusterung", [["Babtec-Vorgang", info.babtecNo], ["Interne Nummer", sample.number], ["Anlass", label(reasons, info.reason)],
      ["Vorlagestufe", label(levels, info.level)], ["Prüflinge je Merkmal", String(summary.quantity)], ["Lieferant", info.supplier],
      ["Muster erwartet", formatDate(info.receivedDate)], ["Übergabe an Babtec bis", formatDate(info.dueDate)], ["", ""],
      ["Qualitätssicherung", info.inspector], ["Technik", info.engineer]]],
  ];
  let { page, y } = state;
  const section = heading => {
    text(page, heading, 36, y, { size: 11, font: bold });
    y -= 8;
    page.drawLine({ start: { x: 36, y }, end: { x: 559, y }, thickness: 0.6, color: color.line });
    y -= 16;
  };
  for (const [heading, fields] of blocks) {
    section(heading);
    fields.forEach(([name, value], index) => {
      const column = index % 3;
      if (name) field(page, name, value, 36 + column * 176, y, 168);
      if (column === 2 || index === fields.length - 1) y -= 32;
    });
    y -= 10;
  }
  if (info.notes) {
    for (const line of wrap(info.notes, regular, 8.5, 523, 3)) {
      text(page, line, 36, y + 6, { size: 8.5, fill: color.muted, width: 523 });
      y -= 11;
    }
    y -= 10;
  }

  if (!plan) {
    section("Ergebnis der Prüfung");
    y -= 6;
    const kpis = [
      ["Merkmale", summary.features.length], ["i.O.", summary.passed.length], ["n.i.O.", summary.failed.length],
      ["nicht gemessen", summary.features.length - summary.passed.length - summary.failed.length], ["Nachweise offen", summary.openChecks.length],
    ];
    kpis.forEach(([name, value], index) => {
      const x = 36 + index * 105;
      page.drawRectangle({ x, y: y - 14, width: 97, height: 36, color: color.soft });
      text(page, String(value), x + 8, y + 4, { size: 14, font: bold, fill: name === "n.i.O." && value ? color.danger : color.ink });
      text(page, name, x + 8, y - 8, { size: 7.5, fill: color.muted });
    });
    y -= 44;
  }

  // Nachweise
  section(plan ? "Geplante Nachweise" : "Nachweise");
  const checkColumns = [["Nachweis", 36, 200], ["Verantwortlich", 240, 80], ["Termin", 322, 56], ["Status", 380, 60], ["Hinweis", 442, 117]];
  for (const [name, x, width] of checkColumns) text(page, name, x, y, { size: 7.5, fill: color.muted, width });
  y -= 13;
  const checks = summary.checks.filter(item => item.status !== "na");
  for (const item of checks) {
    if (y < 120) break;
    const tone = item.status === "ok" ? color.ok : item.status === "nok" ? color.danger : item.late ? color.danger : color.warn;
    const files = item.files?.length ? `${item.files.length} Datei${item.files.length === 1 ? "" : "en"}${item.note ? " · " : ""}` : "";
    text(page, `${item.label}${item.required ? " *" : ""}`, 36, y, { size: 9, width: 200 });
    text(page, item.owner, 240, y, { size: 8.5, width: 80 });
    text(page, formatDate(item.due), 322, y, { size: 8.5, fill: item.late ? color.danger : color.ink, width: 56 });
    text(page, stateLabel(item.status), 380, y, { size: 9, font: bold, fill: tone, width: 60 });
    text(page, `${files}${item.note}`, 442, y, { size: 8, fill: color.muted, width: 117 });
    y -= 14;
  }
  text(page, "* Pflicht laut Vorlagestufe", 36, y - 2, { size: 7.5, fill: color.muted });
  y -= 22;

  if (!plan) {
    text(page, `Bewertung, Freigabe und Maßnahmen werden in Babtec geführt${info.babtecNo ? ` (Vorgang ${info.babtecNo})` : ""}.`, 36, y, { size: 9, font: bold, fill: color.head, width: 523 });
    y -= 20;
  }
  y = Math.min(y - 20, 110);
  const signatures = plan ? ["Qualitätssicherung (Datum, Name)", "Technik (Datum, Name)"] : ["Prüfer/in QS (Datum, Unterschrift)", "Technik (Datum, Unterschrift)"];
  for (const [index, name] of signatures.entries()) {
    const x = 36 + index * 270;
    page.drawLine({ start: { x, y }, end: { x: x + 250, y }, thickness: 0.6, color: color.muted });
    text(page, name, x, y - 11, { size: 7.5, fill: color.muted });
  }

  // ---------- Merkmalliste ----------
  const landscape = [841.89, 595.28];
  const special = item => ({ SC: "BM/SC", CC: "CC" })[item.row.special] ?? "";
  const shown = plan ? 0 : Math.min(summary.quantity, 5);
  const sampleColumns = Array.from({ length: shown }, (_, index) => ({
    title: `P${index + 1}`, width: 48,
    value: item => {
      const value = item.row.measurements[index];
      if (!value) return "";
      return value.units === undefined ? (value.status === "missing" ? "" : measurementLabels[value.status] ?? value.raw) : formatMillimeters(value.units);
    },
  }));
  const columns = plan ? [
    { title: "Nr.", width: 30, value: item => item.row.number },
    { title: "Merkmal", width: 150, value: item => featureName(item.row), wrap: true },
    { title: "Sollwert / Vorgabe", width: 130, value: item => item.row.attributive ? item.row.specification || "attributiv" : item.row.dimension, wrap: true },
    { title: "USG", width: 60, value: item => item.row.attributive ? "" : mm(item.row.minimum) },
    { title: "OSG", width: 60, value: item => item.row.attributive ? "" : mm(item.row.maximum) },
    { title: "Bes. Merkmal", width: 70, value: special },
    { title: "Prüfmittel", width: 150, value: item => item.row.gauge ?? "", wrap: true },
    { title: "Hinweis", width: 0, value: item => item.row.error && !item.row.attributive ? item.row.error : "", wrap: true },
  ] : [
    { title: "Nr.", width: 30, value: item => item.row.number },
    { title: "Merkmal", width: 108, value: item => featureName(item.row), wrap: true },
    { title: "Sollwert / Vorgabe", width: 90, value: item => item.row.attributive ? item.row.specification || "attributiv" : item.row.dimension },
    { title: "USG", width: 46, value: item => item.row.attributive ? "" : mm(item.row.minimum) },
    { title: "OSG", width: 46, value: item => item.row.attributive ? "" : mm(item.row.maximum) },
    { title: "BM", width: 34, value: special },
    { title: "Prüfmittel", width: 64, value: item => item.row.gauge ?? "" },
    ...sampleColumns,
    { title: "Min", width: 44, value: item => formatNumber(item.stats.min, 4) },
    { title: "Max", width: 44, value: item => formatNumber(item.stats.max, 4) },
    { title: "Cpk", width: 32, value: item => formatNumber(item.stats.cpk, 2) },
    { title: "Ergebnis", width: 0, value: item => item.result === "pass" ? "i.O." : item.result === "fail" ? "n.i.O." : "offen" },
  ];
  const used = columns.reduce((sum, column) => sum + column.width, 0);
  columns.at(-1).width = landscape[0] - 72 - used;
  const tone = (item, column) => {
    if (column.value === special && item.row.special) return color.danger;
    if (column.title === "Ergebnis") return item.result === "pass" ? color.ok : item.result === "fail" ? color.danger : color.warn;
    if (/^P\d+$/.test(column.title)) return item.row.measurements[Number(column.title.slice(1)) - 1]?.status === "fail" ? color.danger : undefined;
    return undefined;
  };
  const listHeading = plan
    ? `Merkmalliste (${summary.features.length} Merkmale, davon ${summary.specialFeatures.length} besondere)`
    : `Merkmalliste (${summary.features.length} Merkmale, ${summary.quantity} Prüflinge${summary.quantity > shown ? `, P1–P${shown} dargestellt` : ""})`;
  state = newPage(landscape, listHeading);
  state = table(state, landscape, "Merkmalliste", columns, summary.features, { tone });
  if (!plan && summary.quantity > shown && summary.features.length) {
    text(state.page, `Alle Einzelwerte enthalten Excel- und Q-DAS-Export. Min, Max und Cpk berücksichtigen alle ${summary.quantity} Prüflinge.`, 36, state.y, { size: 8, fill: color.muted, width: 770 });
    state.y -= 18;
  }

  // ---------- Klärungspunkte ----------
  if (sample.findings.length) {
    const heading = "Klärungspunkte mit der Technik";
    if (state.y < 140) state = newPage(landscape, heading);
    else { text(state.page, heading, 36, state.y, { size: 12, font: bold }); state.y -= 22; }
    state = table(state, landscape, heading, [
      { title: "Thema", width: 180, value: item => item.title, wrap: true },
      { title: "Sachverhalt / Frage", width: 200, value: item => item.description, wrap: true },
      { title: "Ergebnis / Festlegung", width: 190, value: item => item.action, wrap: true },
      { title: "Verantwortlich", width: 80, value: item => item.owner },
      { title: "Termin", width: 60, value: item => formatDate(item.due) },
      { title: "Status", width: 60, value: item => item.status === "done" ? "geklärt" : "offen" },
    ], sample.findings, { tone: (item, column) => column.title === "Status" ? (item.status === "done" ? color.ok : color.warn) : undefined });
  }

  // ---------- Gestempelte Zeichnung ----------
  let drawingNote = "";
  if (drawingBytes && sample.features.length) {
    try {
      const stamped = await stampedPdf(drawingBytes, summary.rows.map(row => ({ ...row, measurements: [] })), lib, sample.meta);
      const source = await PDFDocument.load(stamped);
      const pages = await pdf.copyPages(source, source.getPageIndices());
      pages.forEach(item => pdf.addPage(item));
    } catch {
      drawingNote = "Die gestempelte Zeichnung konnte nicht angehängt werden.";
    }
  }

  const total = pdf.getPageCount();
  reportPages.forEach((item, index) => {
    const { width } = item.getSize();
    const footer = `${reference} · erstellt ${formatDate(now.toISOString())} mit QS-Check · Seite ${index + 1} von ${total}`;
    item.drawText(pdfText(footer, regular, 7.5, 500), { x: 36, y: 20, size: 7.5, font: regular, color: color.muted });
    if (index === 0 && drawingNote) item.drawText(drawingNote, { x: 300, y: 20, size: 7.5, font: regular, color: color.danger });
  });
  return pdf.save();
}

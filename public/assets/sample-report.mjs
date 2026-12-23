// Erstmusterprüfbericht (EMPB) als PDF: Deckblatt, Merkmalliste, Prüfumfang, Abweichungen und gestempelte Zeichnung.
import { featureName, measurementLabels } from "./inspection-data.mjs";
import { pdfText, stampedPdf } from "./inspection-pdf.mjs";
import { checkStates, decisions, formatDate, formatNumber, levels, reasons, unitOf } from "./sample-data.mjs";
import { formatMillimeters } from "./tolerance.mjs";

const vendor = new URL("../vendor/", import.meta.url);
const label = (list, key) => list.find(([value]) => value === key)?.[1] ?? "–";
const stateLabel = key => label(checkStates, key);
const mm = value => value === undefined ? "–" : formatMillimeters(value);

export async function sampleReport(sample, summary, { drawingBytes, library, now = new Date() } = {}) {
  const lib = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Erstmusterprüfbericht ${sample.number}`);
  pdf.setCreator("QS-Check");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const color = {
    ink: rgb(0.09, 0.13, 0.2), muted: rgb(0.36, 0.4, 0.48), line: rgb(0.84, 0.87, 0.91), head: rgb(0.18, 0.44, 0.93),
    soft: rgb(0.95, 0.96, 0.98), ok: rgb(0.05, 0.5, 0.34), warn: rgb(0.66, 0.39, 0), danger: rgb(0.79, 0.23, 0.16), white: rgb(1, 1, 1),
  };
  const reportPages = [];
  const title = `Erstmusterprüfbericht ${sample.number}`;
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
    ["Bemusterung", [["Anlass", label(reasons, info.reason)], ["Vorlagestufe", label(levels, info.level)],
      ["Prüflinge je Merkmal", String(summary.quantity)], ["Eingang der Muster", formatDate(info.receivedDate)],
      ["Fällig bis", formatDate(info.dueDate)], ["Prüfer/in", info.inspector]]],
    ["Lieferung", [["Lieferant / Hersteller", info.supplier], ["Lieferantennummer", info.supplierNumber], ["Kunde / Abnehmer", info.customer],
      ["Bestellnummer", info.orderNo], ["Lieferschein", info.deliveryNote], ["Charge / Los", info.batch]]],
  ];
  let { page, y } = state;
  for (const [heading, fields] of blocks) {
    text(page, heading, 36, y, { size: 11, font: bold });
    y -= 8;
    page.drawLine({ start: { x: 36, y }, end: { x: 559, y }, thickness: 0.6, color: color.line });
    y -= 16;
    fields.forEach(([name, value], index) => {
      const column = index % 3;
      field(page, name, value, 36 + column * 176, y, 168);
      if (column === 2) y -= 32;
    });
    y -= 10;
  }

  // Ergebnisübersicht
  text(page, "Ergebnis", 36, y, { size: 11, font: bold });
  y -= 8;
  page.drawLine({ start: { x: 36, y }, end: { x: 559, y }, thickness: 0.6, color: color.line });
  y -= 22;
  const kpis = [
    ["Merkmale", summary.features.length], ["i.O.", summary.passed.length], ["n.i.O.", summary.failed.length],
    ["offen", summary.features.length - summary.passed.length - summary.failed.length], ["Abweichungen", sample.findings.length],
  ];
  kpis.forEach(([name, value], index) => {
    const x = 36 + index * 105;
    page.drawRectangle({ x, y: y - 14, width: 97, height: 36, color: color.soft });
    text(page, String(value), x + 8, y + 4, { size: 14, font: bold, fill: name === "n.i.O." && value ? color.danger : color.ink });
    text(page, name, x + 8, y - 8, { size: 7.5, fill: color.muted });
  });
  y -= 40;
  const checks = summary.checks.filter(item => item.status !== "na");
  for (const item of checks) {
    const tone = item.status === "ok" ? color.ok : item.status === "nok" ? color.danger : color.warn;
    text(page, item.label, 36, y, { size: 9, width: 330 });
    text(page, stateLabel(item.status), 380, y, { size: 9, font: bold, fill: tone, width: 70 });
    const files = item.files?.length ? ` (${item.files.length} Nachweis${item.files.length === 1 ? "" : "e"})` : "";
    text(page, `${item.note}${files}`, 450, y, { size: 8, fill: color.muted, width: 110 });
    y -= 14;
    if (y < 220) break;
  }

  // Entscheidung
  y -= 10;
  const decision = decisions[sample.decision.result];
  const decisionTone = decision ? color[decision.tone] : color.muted;
  page.drawRectangle({ x: 36, y: y - 62, width: 523, height: 76, borderColor: decisionTone, borderWidth: 1.4, color: color.white });
  text(page, "Entscheidung", 48, y - 2, { size: 8, fill: color.muted });
  text(page, decision?.label ?? "Noch nicht entschieden", 48, y - 20, { size: 14, font: bold, fill: decisionTone, width: 500 });
  const conditions = sample.decision.result === "conditional" && sample.decision.conditions ? `Auflagen: ${sample.decision.conditions}` : sample.decision.comment;
  text(page, conditions, 48, y - 36, { size: 8.5, width: 500 });
  text(page, `Freigabe durch: ${sample.decision.approver || "–"} · Datum: ${formatDate(sample.decision.date)}`, 48, y - 52, { size: 8.5, fill: color.muted, width: 500 });
  y -= 110;
  for (const [index, name] of ["Prüfer/in (Datum, Unterschrift)", "Freigabe QS (Datum, Unterschrift)"].entries()) {
    const x = 36 + index * 270;
    page.drawLine({ start: { x, y }, end: { x: x + 250, y }, thickness: 0.6, color: color.muted });
    text(page, name, x, y - 11, { size: 7.5, fill: color.muted });
  }
  if (info.notes) text(page, `Bemerkung: ${info.notes}`, 36, Math.max(50, y - 34), { size: 8.5, fill: color.muted, width: 523 });

  // ---------- Merkmalliste ----------
  const landscape = [841.89, 595.28];
  const shown = Math.min(summary.quantity, 5);
  const sampleColumns = Array.from({ length: shown }, (_, index) => ({
    title: `P${index + 1}`, width: 48,
    value: item => {
      const value = item.row.measurements[index];
      if (!value) return "";
      return value.units === undefined ? (value.status === "missing" ? "" : measurementLabels[value.status] ?? value.raw) : formatMillimeters(value.units);
    },
  }));
  const columns = [
    { title: "Nr.", width: 30, value: item => item.row.number },
    { title: "Merkmal", width: 118, value: item => featureName(item.row), wrap: true },
    { title: "Sollwert / Vorgabe", width: 98, value: item => item.row.attributive ? item.row.specification || "attributiv" : item.row.dimension },
    { title: "USG", width: 48, value: item => item.row.attributive ? "" : mm(item.row.minimum) },
    { title: "OSG", width: 48, value: item => item.row.attributive ? "" : mm(item.row.maximum) },
    { title: "Prüfmittel", width: 70, value: item => item.row.gauge ?? "" },
    ...sampleColumns,
    { title: "Min", width: 44, value: item => formatNumber(item.stats.min, 4) },
    { title: "Max", width: 44, value: item => formatNumber(item.stats.max, 4) },
    { title: "Cpk", width: 34, value: item => formatNumber(item.stats.cpk, 2) },
    { title: "Ergebnis", width: 0, value: item => item.result === "pass" ? "i.O." : item.result === "fail" ? "n.i.O." : "offen" },
  ];
  const used = columns.reduce((sum, column) => sum + column.width, 0);
  columns.at(-1).width = landscape[0] - 72 - used;
  const tone = (item, column) => column.title !== "Ergebnis" && !column.title.startsWith("P") ? undefined
    : column.title === "Ergebnis" ? (item.result === "pass" ? color.ok : item.result === "fail" ? color.danger : color.warn)
      : item.row.measurements[Number(column.title.slice(1)) - 1]?.status === "fail" ? color.danger : undefined;
  state = newPage(landscape, `Merkmalliste (${summary.features.length} Merkmale, ${summary.quantity} Prüflinge${summary.quantity > shown ? `, P1–P${shown} dargestellt` : ""})`);
  state = table(state, landscape, "Merkmalliste", columns, summary.features, { tone });
  if (summary.quantity > shown && summary.features.length) {
    text(state.page, `Alle Einzelwerte enthält der Excel-Export. Min, Max und Cpk berücksichtigen alle ${summary.quantity} Prüflinge.`, 36, state.y, { size: 8, fill: color.muted, width: 770 });
    state.y -= 18;
  }

  // ---------- Abweichungen ----------
  if (sample.findings.length) {
    if (state.y < 140) state = newPage(landscape, "Abweichungen und Maßnahmen");
    else { text(state.page, "Abweichungen und Maßnahmen", 36, state.y, { size: 12, font: bold }); state.y -= 22; }
    state = table(state, landscape, "Abweichungen und Maßnahmen", [
      { title: "Abweichung", width: 190, value: item => item.title, wrap: true },
      { title: "Beschreibung", width: 190, value: item => item.description, wrap: true },
      { title: "Maßnahme", width: 170, value: item => item.action, wrap: true },
      { title: "Verantwortlich", width: 90, value: item => item.owner },
      { title: "Termin", width: 60, value: item => formatDate(item.due) },
      { title: "Status", width: 70, value: item => item.status === "done" ? "erledigt" : "offen" },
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
    const footer = `${sample.number} · erstellt ${formatDate(now.toISOString())} mit QS-Check · Seite ${index + 1} von ${total}`;
    item.drawText(pdfText(footer, regular, 7.5, 500), { x: 36, y: 20, size: 7.5, font: regular, color: color.muted });
    if (index === 0 && drawingNote) item.drawText(drawingNote, { x: 300, y: 20, size: 7.5, font: regular, color: color.danger });
  });
  return pdf.save();
}

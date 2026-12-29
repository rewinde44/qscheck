// PDF-Dokumente der Erstbemusterung. Babtec bleibt führend: Die Dokumente werden dort als Nachweise angelegt.
import { featureName, measurementLabels } from "./inspection-data.mjs";
import { pdfText, stampedPdf } from "./inspection-pdf.mjs";
import { decisions, formatDate, formatNumber, procedureLabel, procedures, reasons } from "./sample-data.mjs";
import { formatMillimeters } from "./tolerance.mjs";

const vendor = new URL("../vendor/", import.meta.url);
const label = (list, key) => list.find(([value]) => value === key)?.[1] ?? "–";
const mm = value => value === undefined ? "–" : formatMillimeters(value);
const portrait = [595.28, 841.89];
const landscape = [841.89, 595.28];
const reqLabel = { V: "vorlegen", H: "hinterlegen", "-": "entfällt" };
const special = row => ({ SC: "BM/SC", CC: "CC" })[row.special] ?? "";

export const documentTitles = {
  order: "Bemusterungsauftrag",
  request: "Nachweisliste zur Musterbestellung",
  reminder: "Nachforderung zur Erstbemusterung",
  report: "Prüfbericht Erstbemusterung",
  cover: "Vorlage zur Freigabe",
};

/** Gemeinsame Bausteine: Seiten mit Kopf und Fußzeile, Text, Umbruch, Felder und Tabellen. */
async function createDocument(sample, kind, library, now) {
  const lib = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  const reference = sample.info.babtecNo?.trim() || sample.number;
  const title = `${documentTitles[kind]} ${reference}`;
  pdf.setTitle(title);
  pdf.setCreator("QS-Check");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const color = {
    ink: rgb(0.09, 0.13, 0.2), muted: rgb(0.36, 0.4, 0.48), line: rgb(0.84, 0.87, 0.91), head: rgb(0.18, 0.44, 0.93),
    soft: rgb(0.95, 0.96, 0.98), ok: rgb(0.05, 0.5, 0.34), warn: rgb(0.66, 0.39, 0), danger: rgb(0.79, 0.23, 0.16), white: rgb(1, 1, 1),
  };
  const pages = [];
  const subtitle = [sample.meta.part, sample.meta.description, sample.info.supplier].filter(Boolean).join(" · ");

  const text = (page, value, x, y, { size = 9, font = regular, fill = color.ink, width = 500 } = {}) => {
    page.drawText(pdfText(value, font, size, width), { x, y, size, font, color: fill });
  };

  /** Splits text into at most maxLines lines that fit the width; the last line is shortened if needed. */
  const wrap = (value, font, size, width, maxLines = 4) => {
    const lines = [];
    for (const paragraph of String(value ?? "").split(/\n/)) {
      let line = "";
      for (const word of paragraph.replace(/\s+/g, " ").trim().split(" ")) {
        const next = line ? `${line} ${word}` : word;
        if (!line || font.widthOfTextAtSize(pdfText(next, font, size, 1e6), size) <= width) line = next;
        else { lines.push(line); line = word; }
      }
      lines.push(line);
    }
    if (lines.length > maxLines) {
      lines.length = maxLines;
      lines[maxLines - 1] += " …";
    }
    return lines.length ? lines : [""];
  };

  const newPage = (size, heading) => {
    const page = pdf.addPage(size);
    pages.push(page);
    const [width, height] = size;
    page.drawRectangle({ x: 0, y: height - 6, width, height: 6, color: color.head });
    text(page, title, 36, height - 40, { size: 15, font: bold, width: width - 72 });
    text(page, subtitle, 36, height - 56, { size: 9, fill: color.muted, width: width - 72 });
    if (heading) text(page, heading, 36, height - 84, { size: 12, font: bold, width: width - 72 });
    return { page, width, height, y: height - (heading ? 104 : 80) };
  };

  const ensure = (state, space, size = portrait, heading) => (state.y - space < 50 ? newPage(size, heading) : state);

  const section = (state, heading) => {
    const current = ensure(state, 60);
    text(current.page, heading, 36, current.y, { size: 11, font: bold });
    current.y -= 8;
    current.page.drawLine({ start: { x: 36, y: current.y }, end: { x: current.width - 36, y: current.y }, thickness: 0.6, color: color.line });
    current.y -= 16;
    return current;
  };

  /** Felder in drei Spalten: [[Bezeichnung, Wert], …] */
  const fields = (state, items) => {
    const column = (state.width - 72) / 3;
    items.forEach(([name, value], index) => {
      if (index % 3 === 0 && state.y < 70) Object.assign(state, newPage([state.width, state.height]));
      const x = 36 + (index % 3) * column;
      if (name) {
        text(state.page, name, x, state.y, { size: 7.5, fill: color.muted, width: column - 8 });
        text(state.page, value || "–", x, state.y - 12, { size: 10, font: bold, width: column - 8 });
      }
      if (index % 3 === 2 || index === items.length - 1) state.y -= 30;
    });
    state.y -= 6;
    return state;
  };

  const paragraph = (state, value, { size = 9, fill = color.ink, font = regular, maxLines = 12 } = {}) => {
    for (const line of wrap(value, font, size, state.width - 72, maxLines)) {
      if (state.y < 50) Object.assign(state, newPage([state.width, state.height]));
      text(state.page, line, 36, state.y, { size, fill, font, width: state.width - 72 });
      state.y -= size + 4;
    }
    state.y -= 6;
    return state;
  };

  /** Tabelle mit Seitenumbruch; columns: [{ title, width, value(row), wrap }], letzte Spalte füllt die Breite. */
  const table = (state, heading, columns, rows, { rowHeight = 16, tone } = {}) => {
    let current = state;
    const size = [current.width, current.height];
    const used = columns.slice(0, -1).reduce((sum, column) => sum + column.width, 0);
    columns.at(-1).width = current.width - 72 - used;
    const drawHead = () => {
      let x = 36;
      current.page.drawRectangle({ x: 36, y: current.y - 5, width: current.width - 72, height: rowHeight + 1, color: color.ink });
      for (const column of columns) {
        text(current.page, column.title, x + 4, current.y, { size: 8, font: bold, fill: color.white, width: column.width - 8 });
        x += column.width;
      }
      current.y -= rowHeight + 1;
    };
    if (current.y < 90) current = newPage(size, `${heading} (Fortsetzung)`);
    drawHead();
    rows.forEach((row, index) => {
      const cells = columns.map(column => {
        const fill = tone?.(row, column) ?? color.ink;
        const font = fill === color.ink ? regular : bold;
        const lines = column.wrap ? wrap(column.value(row), font, 8, column.width - 8) : [String(column.value(row) ?? "")];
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
        lines.forEach((line, lineIndex) => text(current.page, line, x + 4, current.y - lineIndex * 10, { size: 8, font, fill, width: column.width - 8 }));
        x += column.width;
      });
      current.y -= height;
    });
    current.y -= 14;
    return current;
  };

  const signatures = (state, names) => {
    const current = ensure(state, 70);
    current.y = Math.min(current.y - 30, 120);
    const width = (current.width - 72 - 20 * (names.length - 1)) / names.length;
    names.forEach((name, index) => {
      const x = 36 + index * (width + 20);
      current.page.drawLine({ start: { x, y: current.y }, end: { x: x + width, y: current.y }, thickness: 0.6, color: color.muted });
      text(current.page, name, x, current.y - 11, { size: 7.5, fill: color.muted, width });
    });
    current.y -= 30;
    return current;
  };

  const appendDrawing = async (drawingBytes, rows) => {
    if (!drawingBytes || !rows.length) return "";
    try {
      const stamped = await stampedPdf(drawingBytes, rows.map(row => ({ ...row, measurements: [] })), lib, sample.meta);
      const source = await PDFDocument.load(stamped);
      for (const page of await pdf.copyPages(source, source.getPageIndices())) pdf.addPage(page);
      return "";
    } catch {
      return "Die gestempelte Zeichnung konnte nicht angehängt werden.";
    }
  };

  const finish = async (note = "") => {
    const total = pdf.getPageCount();
    pages.forEach((page, index) => {
      const footer = `${reference} · erstellt ${formatDate(now.toISOString())} mit QS-Check · Seite ${index + 1} von ${total} · Nachweis in Babtec ablegen`;
      page.drawText(pdfText(footer, regular, 7.5, 520), { x: 36, y: 20, size: 7.5, font: regular, color: color.muted });
      if (index === 0 && note) page.drawText(note, { x: 36, y: 30, size: 7.5, font: regular, color: color.danger });
    });
    return pdf.save();
  };

  return { pdf, color, regular, bold, text, wrap, newPage, ensure, section, fields, paragraph, table, signatures, appendDrawing, finish };
}

function partFields(sample) {
  return [
    ["Teilenummer", sample.meta.part], ["Teilebezeichnung", sample.meta.description], ["Zeichnung / Index", [sample.meta.drawing, sample.meta.revision].filter(Boolean).join(" / ")],
    ["Werkstoff", sample.info.material], ["Lieferant", sample.info.supplier], ["Kunde / Freigabestelle", sample.info.customer],
  ];
}

function orderFields(sample, summary) {
  return [
    ["Verfahren", procedures[sample.info.standard].label], ["Vorlagestufe", procedureLabel(sample.info).split(" · ")[1]], ["Anlass", label(reasons, sample.info.reason)],
    ["Prüflinge je Merkmal", String(summary.quantity)], ["Muster bis", formatDate(sample.info.sampleDue)], ["Freigabe bis", formatDate(sample.info.dueDate)],
    ["Technik", sample.info.engineer], ["Qualitätssicherung", sample.info.inspector], ["Babtec-Vorgang", sample.info.babtecNo],
  ];
}

const evidenceColumns = (doc, { status = false } = {}) => status ? [
  { title: "PPAP", width: 30, value: item => item.ppapNo ?? "" },
  { title: "Nachweis", width: 160, value: item => item.label, wrap: true },
  { title: "Verantwortlich", width: 66, value: item => item.owner },
  { title: "Eingang", width: 60, value: item => item.received === "yes" ? "eingegangen" : item.received === "no" ? "fehlt" : "offen" },
  { title: "Bewertung", width: 52, value: item => item.result === "ok" ? "i.O." : item.result === "nok" ? "n.i.O." : "–" },
  { title: "Babtec", width: 40, value: item => item.babtec ? "ja" : "–" },
  { title: "Bemerkung", width: 0, value: item => item.note, wrap: true },
] : [
  { title: "PPAP", width: 34, value: item => item.ppapNo ?? "" },
  { title: "Nachweis", width: 190, value: item => item.label, wrap: true },
  { title: "Anforderung", width: 66, value: item => reqLabel[item.req] },
  { title: "Verantwortlich", width: 72, value: item => item.owner },
  { title: "Termin", width: 56, value: item => formatDate(item.due) },
  { title: "Hinweis", width: 0, value: item => [item.hint, item.note].filter(Boolean).join(" – "), wrap: true },
];

const planColumns = () => [
  { title: "Nr.", width: 30, value: item => item.row.number },
  { title: "Merkmal", width: 150, value: item => featureName(item.row), wrap: true },
  { title: "Sollwert / Vorgabe", width: 130, value: item => item.row.attributive ? item.row.specification || "attributiv" : item.row.dimension, wrap: true },
  { title: "USG", width: 60, value: item => item.row.attributive ? "" : mm(item.row.minimum) },
  { title: "OSG", width: 60, value: item => item.row.attributive ? "" : mm(item.row.maximum) },
  { title: "BM", width: 50, value: item => special(item.row) },
  { title: "Prüfmittel", width: 150, value: item => item.row.gauge ?? "", wrap: true },
  { title: "Hinweis", width: 0, value: item => item.row.error && !item.row.attributive ? item.row.error : "", wrap: true },
];

function findingsTable(doc, state, sample) {
  if (!sample.findings.length) return state;
  return doc.table(doc.section(state, "Klärungspunkte"), "Klärungspunkte", [
    { title: "Thema", width: 140, value: item => item.title, wrap: true },
    { title: "Sachverhalt / Frage", width: 150, value: item => item.description, wrap: true },
    { title: "Ergebnis / Festlegung", width: 130, value: item => item.action, wrap: true },
    { title: "Status", width: 0, value: item => item.status === "done" ? "geklärt" : "offen" },
  ], sample.findings);
}

/** Bemusterungsauftrag der Technik mit Prüfpunkt 1, Merkmalliste, Nachweisanforderung und gestempelter Zeichnung. */
export async function orderDocument(sample, summary, { drawingBytes, library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "order", library, now);
  let state = doc.newPage(portrait);
  state = doc.fields(doc.section(state, "Teil"), partFields(sample));
  state = doc.fields(doc.section(state, "Bemusterung"), orderFields(sample, summary));
  if (sample.info.notes) state = doc.paragraph(doc.section(state, "Ziel und Besonderheiten"), sample.info.notes);
  state = doc.section(state, "Prüfpunkt 1 – Auftrag vollständig?");
  const gate = sample.flow.gate1;
  state = doc.paragraph(state, gate.date ? `Ja – bestätigt am ${formatDate(gate.date)}${gate.by ? ` durch ${gate.by}` : ""}.${gate.note ? ` ${gate.note}` : ""}` : "Noch nicht geprüft.",
    { font: doc.bold, fill: gate.date ? doc.color.ok : doc.color.warn });
  state = findingsTable(doc, state, sample);
  doc.signatures(state, ["Technik (Datum, Name)", "Qualitätssicherung (Datum, Name)"]);
  state = doc.newPage(landscape, `Nachweisanforderung (${procedureLabel(sample.info)})`);
  state = doc.table(state, "Nachweisanforderung", evidenceColumns(doc), summary.evidence.filter(item => item.req !== "-"));
  state = doc.section(state, `Merkmalliste (${summary.features.length} Merkmale, davon ${summary.specialFeatures.length} besondere)`);
  doc.table(state, "Merkmalliste", planColumns(), summary.features, { tone: (item, column) => column.title === "BM" && item.row.special ? doc.color.danger : undefined });
  return doc.finish(await doc.appendDrawing(drawingBytes, summary.rows));
}

/** Nachweisliste zur Musterbestellung bzw. Nachforderung fehlender Nachweise an den Lieferanten. */
export async function evidenceRequest(sample, summary, { reminder = false, due = "", note = "", library, now = new Date() } = {}) {
  const doc = await createDocument(sample, reminder ? "reminder" : "request", library, now);
  let state = doc.newPage(portrait);
  state = doc.fields(doc.section(state, "Teil und Bestellung"), [
    ...partFields(sample).slice(0, 5), ["Bestellung", sample.flow.order.number],
    ["Anzahl Muster", `${summary.quantity} Stück`], ["Muster bis", formatDate(due || sample.info.sampleDue)], ["Ansprechpartner QS", sample.info.inspector],
  ]);
  const procedure = procedures[sample.info.standard];
  if (reminder) {
    state = doc.paragraph(doc.section(state, "Lieferung unvollständig"),
      `Die Lieferung vom ${formatDate(sample.flow.events.filter(event => event.stage === "delivery").at(-1)?.at)} ist für die Erstbemusterung nicht vollständig. `
      + `Bitte liefern Sie die folgenden Punkte bis ${formatDate(due || sample.info.sampleDue)} nach. Erst danach kann die Bemusterung geprüft und zur Freigabe vorgelegt werden.`);
    // Die vorausgefüllten Spiegelstriche stehen bereits in der Tabelle; nur eigene Bemerkungen drucken.
    const remark = note.split("\n").filter(line => !line.trim().startsWith("–")).join("\n").trim();
    if (remark) state = doc.paragraph(state, remark, { font: doc.bold });
    const missing = summary.missing;
    const delivered = Number.parseInt(sample.flow.delivery.quantity, 10) || 0;
    const items = [...(delivered < summary.quantity && !missing.some(item => item.key === "samples")
      ? [{ ...summary.evidence.find(item => item.key === "samples"), note: `${delivered} von ${summary.quantity} Stück geliefert` }] : []), ...missing];
    state = doc.table(state, "Fehlende Nachweise", evidenceColumns(doc), items);
  } else {
    state = doc.paragraph(doc.section(state, "Anforderung"),
      `Bitte liefern Sie ${summary.quantity} Muster je Merkmal aus serienmäßigen Bedingungen zusammen mit den unten als „vorlegen“ gekennzeichneten Nachweisen `
      + `(${procedure.label}, ${procedureLabel(sample.info).split(" · ")[1]}). Als „hinterlegen“ gekennzeichnete Nachweise bewahren Sie auf und legen sie auf Anforderung vor. `
      + "Bitte verwenden Sie für die Maßprüfung die beigefügte Merkmalliste und die gestempelte Zeichnung.");
    state = doc.table(state, "Nachweisliste", evidenceColumns(doc), summary.evidence.filter(item => item.req === "V"));
    const held = summary.evidence.filter(item => item.req === "H");
    if (held.length) state = doc.table(doc.section(state, "Beim Lieferanten zu hinterlegen"), "Hinterlegen", evidenceColumns(doc), held);
  }
  doc.signatures(state, ["Qualitätssicherung (Datum, Name)", "Technik / Einkauf (Datum, Name)"]);
  return doc.finish();
}

/** Prüfbericht mit Messwerten, Nachweisbewertung, Klärungspunkten und gestempelter Zeichnung. */
export async function inspectionReport(sample, summary, { drawingBytes, library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "report", library, now);
  let state = doc.newPage(portrait);
  state = doc.fields(doc.section(state, "Teil"), partFields(sample));
  state = doc.fields(doc.section(state, "Bemusterung"), orderFields(sample, summary));
  state = doc.section(state, "Ergebnis der Prüfung");
  const kpis = [["Merkmale", summary.features.length], ["i.O.", summary.passed.length], ["n.i.O.", summary.failed.length],
    ["nicht gemessen", summary.features.length - summary.passed.length - summary.failed.length], ["Nachweise n.i.O.", summary.failedEvidence.length]];
  kpis.forEach(([name, value], index) => {
    const x = 36 + index * 105;
    state.page.drawRectangle({ x, y: state.y - 14, width: 97, height: 36, color: doc.color.soft });
    doc.text(state.page, String(value), x + 8, state.y + 4, { size: 14, font: doc.bold, fill: name.includes("n.i.O.") && value ? doc.color.danger : doc.color.ink });
    doc.text(state.page, name, x + 8, state.y - 8, { size: 7.5, fill: doc.color.muted });
  });
  state.y -= 44;
  const tone = (item, column) => column.title === "Bewertung" ? (item.result === "ok" ? doc.color.ok : item.result === "nok" ? doc.color.danger : undefined) : undefined;
  state = doc.table(doc.section(state, "Vorgelegte Nachweise"), "Nachweise", evidenceColumns(doc, { status: true }), summary.required, { tone });
  doc.signatures(state, ["Prüfer/in QS (Datum, Unterschrift)", "Technik (Datum, Unterschrift)"]);

  const shown = Math.min(summary.quantity, 5);
  const columns = [
    { title: "Nr.", width: 30, value: item => item.row.number },
    { title: "Merkmal", width: 108, value: item => featureName(item.row), wrap: true },
    { title: "Sollwert / Vorgabe", width: 90, value: item => item.row.attributive ? item.row.specification || "attributiv" : item.row.dimension },
    { title: "USG", width: 46, value: item => item.row.attributive ? "" : mm(item.row.minimum) },
    { title: "OSG", width: 46, value: item => item.row.attributive ? "" : mm(item.row.maximum) },
    { title: "BM", width: 34, value: item => special(item.row) },
    { title: "Prüfmittel", width: 64, value: item => item.row.gauge ?? "" },
    ...Array.from({ length: shown }, (_, index) => ({
      title: `P${index + 1}`, width: 48,
      value: item => {
        const value = item.row.measurements[index];
        if (!value) return "";
        return value.units === undefined ? (value.status === "missing" ? "" : measurementLabels[value.status] ?? value.raw) : formatMillimeters(value.units);
      },
    })),
    { title: "Min", width: 44, value: item => formatNumber(item.stats.min, 4) },
    { title: "Max", width: 44, value: item => formatNumber(item.stats.max, 4) },
    { title: "Cpk", width: 32, value: item => formatNumber(item.stats.cpk, 2) },
    { title: "Ergebnis", width: 0, value: item => item.result === "pass" ? "i.O." : item.result === "fail" ? "n.i.O." : "offen" },
  ];
  const measureTone = (item, column) => {
    if (column.title === "BM" && item.row.special) return doc.color.danger;
    if (column.title === "Ergebnis") return item.result === "pass" ? doc.color.ok : item.result === "fail" ? doc.color.danger : doc.color.warn;
    if (/^P\d+$/.test(column.title)) return item.row.measurements[Number(column.title.slice(1)) - 1]?.status === "fail" ? doc.color.danger : undefined;
    return undefined;
  };
  state = doc.newPage(landscape, `Messergebnisse (${summary.features.length} Merkmale, ${summary.quantity} Prüflinge${summary.quantity > shown ? `, P1–P${shown} dargestellt` : ""})`);
  state = doc.table(state, "Messergebnisse", columns, summary.features, { tone: measureTone });
  if (summary.quantity > shown && summary.features.length) state = doc.paragraph(state, `Alle Einzelwerte enthält die Merkmalliste (Excel). Min, Max und Cpk berücksichtigen alle ${summary.quantity} Prüflinge.`, { size: 8, fill: doc.color.muted });
  findingsTable(doc, state, sample);
  return doc.finish(await doc.appendDrawing(drawingBytes, summary.rows));
}

/**
 * Vorlage beim Kunden mit Rückmeldetermin und Feld für die Freigabeentscheidung.
 * Inhaltlich angelehnt an Deckblatt PPF-Bericht (VDA 2) bzw. Part Submission Warrant (PPAP), eigenes Layout.
 */
export async function coverSheet(sample, summary, { submission = {}, library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "cover", library, now);
  const procedure = procedures[sample.info.standard];
  let state = doc.newPage(portrait);
  state = doc.paragraph(state, `Inhaltlich angelehnt an ${procedure.cover} (${procedure.label}).`, { size: 8, fill: doc.color.muted });
  state = doc.fields(doc.section(state, "Teil"), partFields(sample));
  state = doc.fields(doc.section(state, "Vorlage"), [
    ["Grund der Vorlage", label(reasons, sample.info.reason)], ["Verfahren / Stufe", procedureLabel(sample.info)], ["Vorlage Nr.", String(sample.flow.submissions.length || 1)],
    ["Vorgelegt am", formatDate(submission.date)], ["Vorgelegt bei", submission.to || sample.info.customer], ["Rückmeldung bis", formatDate(submission.responseDue)],
  ]);
  state = doc.section(state, "Ergebnisse");
  const rows = [
    ["Maßprüfung", `${summary.features.length} Merkmale: ${summary.passed.length} i.O., ${summary.failed.length} n.i.O., ${summary.features.length - summary.passed.length - summary.failed.length} offen`,
      summary.failed.length ? "n.i.O." : summary.passed.length === summary.features.length && summary.features.length ? "i.O." : "offen"],
    ...summary.required.filter(item => item.key !== "dimensions" && item.key !== "psw").map(item => [item.label, item.note || (item.received === "yes" ? "liegt vor" : "fehlt"),
      item.result === "ok" ? "i.O." : item.result === "nok" ? "n.i.O." : item.received === "yes" ? "nicht bewertet" : "fehlt"]),
  ];
  state = doc.table(state, "Ergebnisse", [
    { title: "Prüfung / Nachweis", width: 200, value: row => row[0], wrap: true },
    { title: "Befund", width: 210, value: row => row[1], wrap: true },
    { title: "Bewertung", width: 0, value: row => row[2] },
  ], rows, { tone: (row, column) => column.title === "Bewertung" ? (row[2] === "i.O." ? doc.color.ok : row[2] === "n.i.O." || row[2] === "fehlt" ? doc.color.danger : doc.color.warn) : undefined });
  if (submission.note) state = doc.paragraph(doc.section(state, "Bemerkung der QS"), submission.note);
  state = doc.paragraph(state, "Die Muster wurden unter serienmäßigen Bedingungen gefertigt und gemäß den Anforderungen geprüft. Die Ergebnisse und Nachweise sind im CAQ-System (Babtec) abgelegt.",
    { size: 8.5, fill: doc.color.muted });

  // Freigabeentscheidung, vom Kunden auszufüllen
  state = doc.ensure(state, 170);
  const top = state.y;
  state.page.drawRectangle({ x: 36, y: top - 140, width: state.width - 72, height: 150, borderColor: doc.color.head, borderWidth: 1.2, color: doc.color.white });
  doc.text(state.page, "Freigabeentscheidung (vom Kunden auszufüllen)", 48, top - 8, { size: 11, font: doc.bold });
  Object.entries(decisions).forEach(([key, item], index) => {
    const x = 48 + index * 170;
    const chosen = submission.decision === key;
    state.page.drawRectangle({ x, y: top - 38, width: 10, height: 10, borderColor: doc.color.ink, borderWidth: 0.8, color: chosen ? doc.color.ink : doc.color.white });
    doc.text(state.page, item.label, x + 16, top - 37, { size: 9, width: 150 });
  });
  doc.text(state.page, "Auflagen / Begründung:", 48, top - 62, { size: 8, fill: doc.color.muted });
  if (submission.conditions) doc.text(state.page, submission.conditions, 150, top - 62, { size: 8.5, width: 380 });
  for (const y of [top - 78, top - 94]) state.page.drawLine({ start: { x: 48, y }, end: { x: state.width - 48, y }, thickness: 0.4, color: doc.color.line });
  for (const [index, name] of ["Datum", "Name", "Unterschrift"].entries()) {
    const x = 48 + index * 170;
    state.page.drawLine({ start: { x, y: top - 122 }, end: { x: x + 150, y: top - 122 }, thickness: 0.6, color: doc.color.muted });
    doc.text(state.page, name, x, top - 132, { size: 7.5, fill: doc.color.muted });
  }
  return doc.finish();
}

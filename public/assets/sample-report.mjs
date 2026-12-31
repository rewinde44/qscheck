// PDF-Nachweise der Erstbemusterung (PPAP / VDA 2). Sie werden in Babtec hochgeladen und dort dokumentiert.
import { featureName, measurementLabels } from "./inspection-data.mjs";
import { pdfText, stampedPdf } from "./inspection-pdf.mjs";
import {
  certificateTypes, defaultRequirement, evidenceCatalog, externalStates, formatDate, formatNumber, planTypes, procedureLabel,
  procedures, processKinds, ratings, reasons, testKinds, toolMap,
} from "./sample-data.mjs";
import { formatMillimeters } from "./tolerance.mjs";

const vendor = new URL("../vendor/", import.meta.url);
const label = (list, key) => list.find(([value]) => value === key)?.[1] ?? "–";
const mm = value => value === undefined ? "–" : formatMillimeters(value);
const portrait = [595.28, 841.89];
const landscape = [841.89, 595.28];
const reqLabel = { V: "vorlegen", H: "hinterlegen", "-": "entfällt" };
const special = row => ({ SC: "BM/SC", CC: "CC" })[row.special] ?? "";
const rating = value => value ? label(ratings, value) : "–";

export const selfAssessmentQuestions = [
  "Alle Merkmale der Zeichnung und Spezifikation sind geprüft und dokumentiert.",
  "Die Muster stammen aus serienmäßigen Bedingungen (Werkzeuge, Anlagen, Personal, Material).",
  "Besondere Merkmale sind fähig oder werden bis zum Fähigkeitsnachweis 100 % geprüft.",
  "Werkstoffe entsprechen der Spezifikation; Materialdaten (IMDS) sind eingereicht.",
  "Abweichungen sind dokumentiert und mit dem Kunden abgestimmt.",
];

async function createDocument(sample, title, library, now, { size = portrait } = {}) {
  const lib = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  const reference = sample.info.babtecNo?.trim() || sample.number;
  const fullTitle = `${title} ${reference}`;
  pdf.setTitle(fullTitle);
  pdf.setCreator("QS-Check");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const color = {
    ink: rgb(0.09, 0.13, 0.2), muted: rgb(0.36, 0.4, 0.48), line: rgb(0.84, 0.87, 0.91), head: rgb(0.18, 0.44, 0.93),
    soft: rgb(0.95, 0.96, 0.98), ok: rgb(0.05, 0.5, 0.34), warn: rgb(0.66, 0.39, 0), danger: rgb(0.79, 0.23, 0.16), white: rgb(1, 1, 1),
    band: rgb(0.88, 0.94, 0.9), bandWarn: rgb(0.99, 0.95, 0.86),
  };
  const pages = [];
  const subtitle = [sample.meta.part, sample.meta.description, sample.info.supplier].filter(Boolean).join(" · ");
  const toneOf = value => ({ ok: color.ok, nok: color.danger, conditional: color.warn })[value];

  const text = (page, value, x, y, { size: fontSize = 9, font = regular, fill = color.ink, width = 500 } = {}) => {
    page.drawText(pdfText(value, font, fontSize, width), { x, y, size: fontSize, font, color: fill });
  };

  const wrap = (value, font, fontSize, width, maxLines = 4) => {
    const lines = [];
    for (const paragraph of String(value ?? "").split(/\n/)) {
      let line = "";
      for (const word of paragraph.replace(/\s+/g, " ").trim().split(" ")) {
        const next = line ? `${line} ${word}` : word;
        if (!line || font.widthOfTextAtSize(pdfText(next, font, fontSize, 1e6), fontSize) <= width) line = next;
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

  const newPage = (pageSize = size, heading) => {
    const page = pdf.addPage(pageSize);
    pages.push(page);
    const [width, height] = pageSize;
    page.drawRectangle({ x: 0, y: height - 6, width, height: 6, color: color.head });
    text(page, fullTitle, 36, height - 40, { size: 15, font: bold, width: width - 72 });
    text(page, subtitle, 36, height - 56, { size: 9, fill: color.muted, width: width - 72 });
    if (heading) text(page, heading, 36, height - 84, { size: 12, font: bold, width: width - 72 });
    return { page, width, height, y: height - (heading ? 104 : 80) };
  };

  const ensure = (state, space) => (state.y - space < 50 ? newPage([state.width, state.height]) : state);

  const section = (state, heading) => {
    const current = ensure(state, 60);
    text(current.page, heading, 36, current.y, { size: 11, font: bold });
    current.y -= 8;
    current.page.drawLine({ start: { x: 36, y: current.y }, end: { x: current.width - 36, y: current.y }, thickness: 0.6, color: color.line });
    current.y -= 16;
    return current;
  };

  /** Felder in Spalten (Standard 3): [[Bezeichnung, Wert], …] */
  const fields = (state, items, columns = 3) => {
    const column = (state.width - 72) / columns;
    let current = state;
    items.forEach(([name, value], index) => {
      if (index % columns === 0 && current.y < 70) current = newPage([current.width, current.height]);
      const x = 36 + (index % columns) * column;
      if (name) {
        text(current.page, name, x, current.y, { size: 7.5, fill: color.muted, width: column - 8 });
        text(current.page, value || "–", x, current.y - 12, { size: 10, font: bold, width: column - 8 });
      }
      if (index % columns === columns - 1 || index === items.length - 1) current.y -= 30;
    });
    current.y -= 6;
    return current;
  };

  const paragraph = (state, value, { size: fontSize = 9, fill = color.ink, font = regular, maxLines = 14 } = {}) => {
    let current = state;
    for (const line of wrap(value, font, fontSize, current.width - 72, maxLines)) {
      if (current.y < 50) current = newPage([current.width, current.height]);
      text(current.page, line, 36, current.y, { size: fontSize, fill, font, width: current.width - 72 });
      current.y -= fontSize + 4;
    }
    current.y -= 6;
    return current;
  };

  /** Ergebniskacheln: [[Bezeichnung, Wert, tone?], …] */
  const tiles = (state, items) => {
    const current = ensure(state, 50);
    const gap = 8;
    const width = (current.width - 72 - gap * (items.length - 1)) / items.length;
    items.forEach(([name, value, tone], index) => {
      const x = 36 + index * (width + gap);
      current.page.drawRectangle({ x, y: current.y - 16, width, height: 38, color: color.soft });
      text(current.page, String(value), x + 8, current.y + 4, { size: 14, font: bold, fill: toneOf(tone) ?? color.ink, width: width - 16 });
      text(current.page, name, x + 8, current.y - 9, { size: 7.5, fill: color.muted, width: width - 16 });
    });
    current.y -= 46;
    return current;
  };

  /** Tabelle mit Seitenumbruch; columns: [{ title, width, value(row), wrap }], letzte Spalte füllt die Breite. */
  const table = (state, heading, columns, rows, { rowHeight = 16, tone } = {}) => {
    let current = state;
    const pageSize = [current.width, current.height];
    const used = columns.slice(0, -1).reduce((sum, column) => sum + column.width, 0);
    columns.at(-1).width = Math.max(40, current.width - 72 - used);
    const drawHead = () => {
      let x = 36;
      current.page.drawRectangle({ x: 36, y: current.y - 5, width: current.width - 72, height: rowHeight + 1, color: color.ink });
      for (const column of columns) {
        text(current.page, column.title, x + 4, current.y, { size: 8, font: bold, fill: color.white, width: column.width - 8 });
        x += column.width;
      }
      current.y -= rowHeight + 1;
    };
    if (current.y < 90) current = newPage(pageSize, `${heading} (Fortsetzung)`);
    drawHead();
    if (!rows.length) {
      text(current.page, "Keine Einträge.", 40, current.y, { size: 8, fill: color.muted });
      current.y -= rowHeight;
    }
    rows.forEach((row, index) => {
      const cells = columns.map(column => {
        const fill = tone?.(row, column) ?? color.ink;
        const font = fill === color.ink ? regular : bold;
        const lines = column.wrap ? wrap(column.value(row), font, 8, column.width - 8) : [String(column.value(row) ?? "")];
        return { fill, font, lines };
      });
      const height = rowHeight + (Math.max(...cells.map(cell => cell.lines.length)) - 1) * 10;
      if (current.y - height < 40) {
        current = newPage(pageSize, `${heading} (Fortsetzung)`);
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
    const current = ensure(state, 60);
    current.y -= 28;
    const width = (current.width - 72 - 20 * (names.length - 1)) / names.length;
    names.forEach((name, index) => {
      const x = 36 + index * (width + 20);
      current.page.drawLine({ start: { x, y: current.y }, end: { x: x + width, y: current.y }, thickness: 0.6, color: color.muted });
      text(current.page, name, x, current.y - 11, { size: 7.5, fill: color.muted, width });
    });
    current.y -= 30;
    return current;
  };

  /** Verlaufs- und Häufigkeitsdiagramm mit Grenzwerten. */
  const charts = (state, values, { lower, upper, center, title = "" }) => {
    const current = ensure(state, 150);
    const top = current.y;
    const height = 110;
    const gap = 20;
    const width = (current.width - 72 - gap) / 2;
    const span = [Math.min(lower ?? Infinity, ...values), Math.max(upper ?? -Infinity, ...values)];
    const pad = (span[1] - span[0]) * 0.08 || 1;
    const [low, high] = [span[0] - pad, span[1] + pad];
    const yOf = value => top - height + (value - low) / (high - low) * height;
    const frame = x => current.page.drawRectangle({ x, y: top - height, width, height, borderColor: color.line, borderWidth: 0.6 });
    // Verlauf
    frame(36);
    text(current.page, `Verlauf${title ? ` – ${title}` : ""}`, 36, top + 6, { size: 8, font: bold, width });
    const limit = (value, fill, x, w) => {
      if (value === undefined) return;
      current.page.drawLine({ start: { x, y: yOf(value) }, end: { x: x + w, y: yOf(value) }, thickness: 0.8, color: fill, dashArray: [3, 2] });
    };
    limit(lower, color.danger, 36, width);
    limit(upper, color.danger, 36, width);
    if (center !== undefined) limit(center, color.ok, 36, width);
    const step = values.length > 1 ? (width - 16) / (values.length - 1) : 0;
    values.forEach((value, index) => {
      const x = 44 + index * step;
      if (index) current.page.drawLine({ start: { x: x - step, y: yOf(values[index - 1]) }, end: { x, y: yOf(value) }, thickness: 0.7, color: color.head });
      const outside = (lower !== undefined && value < lower) || (upper !== undefined && value > upper);
      current.page.drawCircle({ x, y: yOf(value), size: 1.6, color: outside ? color.danger : color.head });
    });
    // Häufigkeit
    const x0 = 36 + width + gap;
    frame(x0);
    text(current.page, "Häufigkeitsverteilung", x0, top + 6, { size: 8, font: bold, width });
    const classes = Math.max(5, Math.min(15, Math.round(Math.sqrt(values.length))));
    const counts = Array(classes).fill(0);
    values.forEach(value => { counts[Math.min(classes - 1, Math.max(0, Math.floor((value - low) / (high - low) * classes)))]++; });
    const most = Math.max(1, ...counts);
    const barWidth = width / classes;
    counts.forEach((count, index) => {
      if (!count) return;
      current.page.drawRectangle({ x: x0 + index * barWidth + 1, y: top - height, width: barWidth - 2, height: count / most * (height - 10), color: color.head, opacity: 0.75 });
    });
    const xOf = value => x0 + (value - low) / (high - low) * width;
    for (const [value, fill] of [[lower, color.danger], [upper, color.danger], [center, color.ok]]) {
      if (value === undefined) continue;
      current.page.drawLine({ start: { x: xOf(value), y: top - height }, end: { x: xOf(value), y: top }, thickness: 0.8, color: fill, dashArray: [3, 2] });
    }
    text(current.page, formatNumber(low, 4), x0, top - height - 10, { size: 7, fill: color.muted });
    const highText = formatNumber(high, 4);
    text(current.page, highText, x0 + width - regular.widthOfTextAtSize(highText, 7), top - height - 10, { size: 7, fill: color.muted });
    current.y = top - height - 24;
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
      const footer = `${reference} · ${title} · erstellt ${formatDate(now.toISOString())} mit QS-Check · Seite ${index + 1} von ${total}`;
      page.drawText(pdfText(footer, regular, 7.5, 760), { x: 36, y: 20, size: 7.5, font: regular, color: color.muted });
      if (index === 0 && note) page.drawText(note, { x: 36, y: 30, size: 7.5, font: regular, color: color.danger });
    });
    return pdf.save();
  };

  return { lib, pdf, color, regular, bold, toneOf, text, wrap, newPage, ensure, section, fields, paragraph, tiles, table, signatures, charts, appendDrawing, finish };
}

function partFields(sample) {
  return [
    ["Teilenummer", sample.meta.part], ["Teilebezeichnung", sample.meta.description], ["Zeichnung / Index", [sample.meta.drawing, sample.meta.revision].filter(Boolean).join(" / ")],
    ["Lieferant", sample.info.supplier], ["Kunde", sample.info.customer], ["Babtec-Vorgang", sample.info.babtecNo],
  ];
}

const header = (doc, sample, extra = []) => {
  let state = doc.newPage();
  state = doc.fields(doc.section(state, "Teil"), [...partFields(sample), ...extra]);
  return state;
};

/* ---------- Deckblatt (PSW / Deckblatt PPF-Bericht) ---------- */

/** Status eines Nachweiselements für die Übersicht. */
export function elementStatus(sample, item) {
  if (item.tool) {
    const created = sample.created[item.tool];
    return created ? { text: `erstellt ${formatDate(created)}`, tone: "ok" } : { text: "nicht erstellt", tone: "" };
  }
  const entry = sample.external[item.key] ?? {};
  const state = label(externalStates, entry.status ?? "");
  return { text: [state, entry.ref].filter(Boolean).join(" – "), tone: entry.status === "available" ? "ok" : "" };
}

export function resultLines(sample, summary) {
  const min = (items, key) => {
    const values = items.map(item => item[key]).filter(Number.isFinite);
    return values.length ? Math.min(...values) : undefined;
  };
  const studies = summary.capability.map(item => item.study).filter(Boolean);
  const msa = summary.msa.map(item => item.result);
  const open = summary.features.length - summary.passed.length - summary.failed.length;
  const lines = [];
  if (summary.features.length) lines.push(["Maßprüfung", `${summary.features.length} Merkmale: ${summary.passed.length} i.O., ${summary.failed.length} n.i.O.${open ? `, ${open} offen` : ""}`,
    summary.failed.length ? "nok" : open ? "" : "ok"]);
  if (summary.tests.length) {
    const failed = summary.tests.filter(item => item.rating === "nok").length;
    const unrated = summary.tests.filter(item => !item.rating).length;
    lines.push(["Werkstoff / Funktion", `${summary.tests.length} Prüfungen, ${failed} n.i.O.${unrated ? `, ${unrated} nicht bewertet` : ""}`, failed ? "nok" : unrated ? "" : "ok"]);
  }
  if (sample.appearance.items.length) {
    const failed = sample.appearance.items.filter(item => item.rating === "nok").length;
    lines.push(["Aussehen", `${sample.appearance.items.length} Kriterien, ${failed} n.i.O.`, failed ? "nok" : sample.appearance.items.every(item => item.rating) ? "ok" : ""]);
  }
  if (studies.length) {
    const ppk = min(studies, "ppk");
    const verdicts = studies.map(item => item.verdict);
    lines.push(["Prozessfähigkeit", `${studies.length} Merkmale, kleinster Ppk ${formatNumber(ppk, 2)}`, verdicts.includes("nok") ? "nok" : verdicts.includes("conditional") ? "conditional" : verdicts.includes("open") ? "" : "ok"]);
  }
  if (msa.length) {
    const cgk = min(msa, "cgk");
    lines.push(["Messsystemanalyse", `${msa.length} Untersuchungen (Verfahren 1), kleinster Cgk ${formatNumber(cgk, 2)}`, msa.some(item => item.verdict === "nok") ? "nok" : msa.every(item => item.verdict === "ok") ? "ok" : ""]);
  }
  return lines;
}

export async function coverDocument(sample, summary, { library, now = new Date() } = {}) {
  const procedure = procedures[sample.info.standard];
  const doc = await createDocument(sample, sample.info.standard === "ppap" ? "Teilevorlagebestätigung (PSW)" : "Deckblatt PPF-Bericht", library, now);
  let state = doc.newPage();
  state = doc.paragraph(state, `Inhaltlich angelehnt an ${procedure.cover} (${procedure.label}); eigenes Layout.`, { size: 8, fill: doc.color.muted });
  state = doc.fields(doc.section(state, "Teil"), [
    ["Teilenummer", sample.meta.part], ["Teilebezeichnung", sample.meta.description], ["Zeichnung / Änderungsstand", [sample.meta.drawing, sample.meta.revision].filter(Boolean).join(" / ")],
    ["Werkstoff", sample.info.material], ["Teilegewicht (kg)", sample.info.weight], ["IMDS-ID", sample.info.imds],
  ]);
  state = doc.fields(doc.section(state, "Lieferant und Kunde"), [
    ["Lieferant", sample.info.supplier], ["Lieferantennummer", sample.info.supplierCode], ["Fertigungsstandort", sample.info.site],
    ["Kunde", sample.info.customer], ["Bestellnummer", sample.info.orderNo], ["Babtec-Vorgang", sample.info.babtecNo],
  ]);
  state = doc.fields(doc.section(state, "Vorlage"), [
    ["Grund der Vorlage", label(reasons, sample.info.reason)], ["Verfahren / Stufe", procedureLabel(sample.info)], ["Vorlagedatum", formatDate(sample.cover.date)],
  ]);
  const results = resultLines(sample, summary);
  if (results.length) {
    state = doc.table(doc.section(state, "Ergebnisse"), "Ergebnisse", [
      { title: "Prüfung", width: 130, value: row => row[0] },
      { title: "Befund", width: 290, value: row => row[1], wrap: true },
      { title: "Bewertung", width: 0, value: row => rating(row[2]) },
    ], results, { tone: (row, column) => column.title === "Bewertung" ? doc.toneOf(row[2]) : undefined });
  }
  const answers = sample.cover.selfAssessment ?? {};
  state = doc.table(doc.section(state, "Selbstbeurteilung des Lieferanten"), "Selbstbeurteilung", [
    { title: "Aussage", width: 440, value: row => row[0], wrap: true },
    { title: "Erfüllt", width: 0, value: row => ({ yes: "ja", no: "nein" })[row[1]] ?? "–" },
  ], selfAssessmentQuestions.map((question, index) => [question, answers[index]]),
  { tone: (row, column) => column.title === "Erfüllt" ? ({ yes: doc.color.ok, no: doc.color.danger })[row[1]] : undefined });
  if (sample.cover.comment) state = doc.paragraph(doc.section(state, "Bemerkung"), sample.cover.comment);
  state = doc.section(state, "Erklärung");
  state = doc.paragraph(state, sample.cover.declaration
    ? "Hiermit bestätigen wir, dass die Muster unter serienmäßigen Bedingungen gefertigt und gemäß den Anforderungen der Zeichnung und Spezifikation geprüft wurden. Die Ergebnisse sind in den beigefügten bzw. hinterlegten Nachweisen dokumentiert. Abweichungen sind oben angegeben."
    : "Die Muster entsprechen nicht in allen Punkten den Anforderungen; Abweichungen siehe Bemerkung.", { size: 8.5 });
  state = doc.fields(state, [["Name", sample.cover.signer], ["Funktion", sample.cover.role], ["Datum", formatDate(sample.cover.date)]]);
  state = doc.signatures(state, ["Unterschrift Lieferant"]);

  // Entscheidung des Kunden
  state = doc.ensure(state, 120);
  const top = state.y;
  state.page.drawRectangle({ x: 36, y: top - 90, width: state.width - 72, height: 100, borderColor: doc.color.head, borderWidth: 1.2, color: doc.color.white });
  doc.text(state.page, "Entscheidung des Kunden", 48, top - 8, { size: 10, font: doc.bold });
  ["Freigabe erteilt", "Freigabe mit Auflagen", "Freigabe nicht erteilt"].forEach((name, index) => {
    const x = 48 + index * 170;
    state.page.drawRectangle({ x, y: top - 34, width: 10, height: 10, borderColor: doc.color.ink, borderWidth: 0.8 });
    doc.text(state.page, name, x + 16, top - 33, { size: 9, width: 150 });
  });
  for (const [index, name] of ["Datum", "Name", "Unterschrift"].entries()) {
    const x = 48 + index * 170;
    state.page.drawLine({ start: { x, y: top - 68 }, end: { x: x + 150, y: top - 68 }, thickness: 0.6, color: doc.color.muted });
    doc.text(state.page, name, x, top - 78, { size: 7.5, fill: doc.color.muted });
  }
  state.y = top - 110;

  state = doc.newPage(portrait, `Nachweisübersicht (${procedureLabel(sample.info)})`);
  const items = evidenceCatalog.map(item => ({ ...item, req: defaultRequirement(item, sample.info), status: elementStatus(sample, item) }))
    .filter(item => item.req !== "-");
  doc.table(state, "Nachweisübersicht", [
    { title: "PPAP", width: 32, value: item => item.ppapNo ?? "" },
    { title: "Nachweis", width: 180, value: item => item.label, wrap: true },
    { title: "Anforderung", width: 64, value: item => reqLabel[item.req] },
    { title: "Erstellt mit", width: 120, value: item => item.tool ? toolMap[item.tool].title : "anderes System", wrap: true },
    { title: "Status", width: 0, value: item => item.status.text, wrap: true },
  ], items, { tone: (item, column) => column.title === "Status" && item.status.tone === "ok" ? doc.color.ok : undefined });
  return doc.finish();
}

/* ---------- Maßprüfung ---------- */

export async function dimensionReport(sample, summary, { drawingBytes, library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Maßprüfbericht", library, now);
  let state = header(doc, sample, [["Prüflinge je Merkmal", String(summary.quantity)], ["Prüfer/in", sample.info.inspector], ["Grund", label(reasons, sample.info.reason)]]);
  const open = summary.features.length - summary.passed.length - summary.failed.length;
  state = doc.tiles(doc.section(state, "Ergebnis"), [["Merkmale", summary.features.length], ["i.O.", summary.passed.length, "ok"],
    ["n.i.O.", summary.failed.length, summary.failed.length ? "nok" : ""], ["offen", open], ["besondere Merkmale", summary.specialFeatures.length]]);
  if (summary.failed.length) {
    state = doc.paragraph(state, `Merkmale außerhalb der Toleranz: ${summary.failed.map(item => `${item.row.number} (${featureName(item.row)})`).join(", ")}.`, { font: doc.bold, fill: doc.color.danger });
  }
  doc.signatures(state, ["Prüfer/in (Datum, Unterschrift)"]);
  const shown = Math.min(summary.quantity, 5);
  const columns = [
    { title: "Nr.", width: 30, value: item => item.row.number },
    { title: "Merkmal", width: 108, value: item => featureName(item.row), wrap: true },
    { title: "Sollwert / Vorgabe", width: 90, value: item => item.row.attributive ? item.row.specification || "attributiv" : item.row.dimension, wrap: true },
    { title: "USG", width: 46, value: item => item.row.attributive ? "" : mm(item.row.minimum) },
    { title: "OSG", width: 46, value: item => item.row.attributive ? "" : mm(item.row.maximum) },
    { title: "BM", width: 34, value: item => special(item.row) },
    { title: "Prüfmittel", width: 64, value: item => item.row.gauge ?? "", wrap: true },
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
  const tone = (item, column) => {
    if (column.title === "BM" && item.row.special) return doc.color.danger;
    if (column.title === "Ergebnis") return item.result === "pass" ? doc.color.ok : item.result === "fail" ? doc.color.danger : doc.color.warn;
    if (/^P\d+$/.test(column.title)) return item.row.measurements[Number(column.title.slice(1)) - 1]?.status === "fail" ? doc.color.danger : undefined;
    return undefined;
  };
  state = doc.newPage(landscape, `Messergebnisse (${summary.features.length} Merkmale, ${summary.quantity} Prüflinge${summary.quantity > shown ? `, P1–P${shown} dargestellt` : ""})`);
  state = doc.table(state, "Messergebnisse", columns, summary.features, { tone });
  if (summary.quantity > shown && summary.features.length) doc.paragraph(state, `Alle Einzelwerte enthalten Excel- und Q-DAS-Export. Min, Max und Cpk berücksichtigen alle ${summary.quantity} Prüflinge.`, { size: 8, fill: doc.color.muted });
  return doc.finish(await doc.appendDrawing(drawingBytes, summary.rows));
}

/* ---------- Werkstoff und Funktion ---------- */

const testHeadings = {
  material: "Werkstoffprüfungen", function: "Funktionsprüfungen", reliability: "Zuverlässigkeits- und Lebensdauerprüfungen",
  environment: "Umwelt- und Klimaprüfungen", other: "Sonstige Prüfungen",
};

export async function testingReport(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Prüfbericht Werkstoff und Funktion", library, now);
  const info = sample.testing;
  let state = header(doc, sample, [["Werkstoff", sample.info.material], ["Zeugnis", label(certificateTypes, info.certificate)], ["Zeugnis-Nr.", info.certificateNo]]);
  state = doc.fields(doc.section(state, "Prüflabor"), [["Labor", info.lab], ["Akkreditiert (ISO/IEC 17025)", ({ yes: "ja", no: "nein" })[info.accredited] ?? "–"],
    ["Akkreditierungs-Nr. / Umfang", info.accreditation], ["Prüfdatum", formatDate(info.date)]]);
  const tests = info.tests;
  state = doc.tiles(state, [["Prüfungen", tests.length], ["i.O.", tests.filter(item => item.rating === "ok").length, "ok"],
    ["n.i.O.", tests.filter(item => item.rating === "nok").length, tests.some(item => item.rating === "nok") ? "nok" : ""],
    ["nicht bewertet", tests.filter(item => !item.rating).length]]);
  for (const [kind, name] of testKinds) {
    const rows = tests.filter(item => (item.kind || "other") === kind);
    if (!rows.length) continue;
    state = doc.table(doc.section(state, testHeadings[kind]), name, [
      { title: "Prüfung", width: 110, value: item => item.name, wrap: true },
      { title: "Norm / Methode", width: 80, value: item => item.standard, wrap: true },
      { title: "Anforderung", width: 100, value: item => item.requirement, wrap: true },
      { title: "Ergebnis", width: 100, value: item => item.result, wrap: true },
      { title: "Anz.", width: 30, value: item => item.samples },
      { title: "Bewertung", width: 0, value: item => rating(item.rating) },
    ], rows, { tone: (item, column) => column.title === "Bewertung" ? doc.toneOf(item.rating) : undefined });
  }
  doc.signatures(state, ["Prüfer/in Labor (Datum, Unterschrift)", "Qualitätssicherung (Datum, Unterschrift)"]);
  return doc.finish();
}

/* ---------- Aussehen ---------- */

export function colorDifference(item) {
  const parts = ["dl", "da", "db"].map(key => Number(String(item[key] ?? "").replace(",", ".")));
  if (String(item.de ?? "").trim()) return Number(String(item.de).replace(",", "."));
  return parts.every(Number.isFinite) && ["dl", "da", "db"].some(key => String(item[key] ?? "").trim()) ? Math.hypot(...parts) : undefined;
}

export async function appearanceReport(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Aussehensbericht", library, now);
  const info = sample.appearance;
  let state = header(doc, sample, [["Referenz / Grenzmuster", info.reference], ["Lichtart", info.light], ["Beurteilt durch / am", [info.evaluator, formatDate(info.date)].filter(item => item && item !== "–").join(", ")]]);
  state = doc.table(doc.section(state, "Beurteilung"), "Beurteilung", [
    { title: "Bereich / Position", width: 100, value: item => item.area, wrap: true },
    { title: "Kriterium", width: 80, value: item => item.attribute },
    { title: "Anforderung", width: 120, value: item => item.requirement, wrap: true },
    { title: "Befund", width: 130, value: item => item.finding, wrap: true },
    { title: "Bewertung", width: 0, value: item => rating(item.rating) },
  ], info.items, { tone: (item, column) => column.title === "Bewertung" ? doc.toneOf(item.rating) : undefined });
  if (info.colors.length) {
    state = doc.table(doc.section(state, "Farbmessung (CIELAB)"), "Farbmessung", [
      { title: "Position / Farbe", width: 120, value: item => item.position, wrap: true },
      { title: "ΔL*", width: 50, value: item => item.dl },
      { title: "Δa*", width: 50, value: item => item.da },
      { title: "Δb*", width: 50, value: item => item.db },
      { title: "ΔE*", width: 50, value: item => formatNumber(colorDifference(item), 2) },
      { title: "Grenze ΔE", width: 55, value: item => item.limit },
      { title: "Glanz", width: 50, value: item => item.gloss },
      { title: "Bewertung", width: 0, value: item => rating(item.rating) },
    ], info.colors, { tone: (item, column) => column.title === "Bewertung" ? doc.toneOf(item.rating) : undefined });
  }
  doc.signatures(state, ["Beurteiler/in (Datum, Unterschrift)", "Kunde (Datum, Unterschrift)"]);
  return doc.finish();
}

/* ---------- Prozessfähigkeit ---------- */

export async function capabilityReport(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Nachweis Prozessfähigkeit", library, now);
  const info = sample.capability;
  let state = header(doc, sample, [["Maschine / Anlage", info.machine], ["Zeitraum der Fertigung", info.period], ["Mindestanforderung Ppk", info.target]]);
  state = doc.paragraph(state, `Vorläufige Prozessfähigkeit: Pp/Ppk aus der Gesamtstreuung, Cp/Cpk aus der Streuung innerhalb der Stichproben (Stichprobenumfang ${info.subgroup || 1}${Number(info.subgroup) > 1 ? ", Spannweitenmethode" : ", gleitende Spannweite"}). Bewertung nach Ppk: ≥ ${info.target} fähig, 1,33 bis ${info.target} bedingt fähig, < 1,33 nicht fähig.`, { size: 8, fill: doc.color.muted });
  const items = summary.capability.filter(item => item.study);
  state = doc.table(doc.section(state, "Übersicht"), "Übersicht", [
    { title: "Nr.", width: 28, value: item => item.number },
    { title: "Merkmal", width: 110, value: item => `${featureName(item.feature)} ${item.feature.dimension ?? ""}`, wrap: true },
    { title: "BM", width: 34, value: item => special(item.feature) },
    { title: "n", width: 30, value: item => item.study.n },
    { title: "x̄", width: 50, value: item => formatNumber(item.study.mean, 4) },
    { title: "s", width: 46, value: item => formatNumber(item.study.s, 4) },
    { title: "Pp", width: 36, value: item => formatNumber(item.study.pp, 2) },
    { title: "Ppk", width: 36, value: item => formatNumber(item.study.ppk, 2) },
    { title: "Cpk", width: 36, value: item => formatNumber(item.study.cpk, 2) },
    { title: "Bewertung", width: 0, value: item => item.study.verdict === "ok" ? "fähig" : item.study.verdict === "conditional" ? "bedingt fähig" : item.study.verdict === "nok" ? "nicht fähig" : "offen" },
  ], items, { tone: (item, column) => column.title === "Bewertung" ? doc.toneOf(item.study.verdict) : undefined });
  for (const item of items) {
    const study = item.study;
    state = doc.section(state, `Merkmal ${item.number}: ${featureName(item.feature)} ${item.feature.dimension ?? ""}`);
    state = doc.fields(state, [
      ["USG / OSG", study.limits ? `${formatNumber(study.limits.lower, 4)} / ${formatNumber(study.limits.upper, 4)}` : "–"], ["n / außerhalb", `${study.n} / ${study.outside ?? 0}`],
      ["x̄ / s", `${formatNumber(study.mean, 4)} / ${formatNumber(study.s, 4)}`],
      ["Pp / Ppk", `${formatNumber(study.pp, 2)} / ${formatNumber(study.ppk, 2)}`], ["Cp / Cpk", `${formatNumber(study.cp, 2)} / ${formatNumber(study.cpk, 2)}`],
      ["Min / Max", `${formatNumber(study.min, 4)} / ${formatNumber(study.max, 4)}`],
    ]);
    if (study.values.length >= 2 && study.limits) state = doc.charts(state, study.values, { lower: study.limits.lower, upper: study.limits.upper, center: study.limits.nominal });
    if (study.note) state = doc.paragraph(state, study.note, { size: 8, fill: doc.color.warn });
  }
  doc.signatures(state, ["Erstellt (Datum, Unterschrift)"]);
  return doc.finish();
}

/* ---------- Prüfmittel und MSA ---------- */

export async function msaReport(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Prüfmittel und Messsystemanalyse", library, now);
  let state = header(doc, sample);
  const gauges = sample.msa.gauges;
  state = doc.table(doc.section(state, "Prüfmittelliste"), "Prüfmittel", [
    { title: "Prüfmittel-Nr.", width: 70, value: item => item.number },
    { title: "Bezeichnung", width: 120, value: item => item.name, wrap: true },
    { title: "Messbereich / Auflösung", width: 90, value: item => [item.range, item.resolution].filter(Boolean).join(" / "), wrap: true },
    { title: "Merkmale", width: 70, value: item => item.features, wrap: true },
    { title: "Kalibriert bis", width: 66, value: item => formatDate(item.calibratedUntil) },
    { title: "Art", width: 0, value: item => item.special ? "teilespezifisch" : "universell" },
  ], gauges, { tone: (item, column) => column.title === "Kalibriert bis" && item.calibratedUntil && item.calibratedUntil < now.toISOString().slice(0, 10) ? doc.color.danger : undefined });
  const target = sample.msa.target;
  state = doc.section(state, "Messsystemanalyse Verfahren 1");
  state = doc.paragraph(state, `Cg = 0,2·T / (6·s), Cgk = (0,1·T − |x̄ − xm|) / (3·s); Anforderung Cg und Cgk ≥ ${target}. Empfohlen sind 50, mindestens 25 Wiederholmessungen an einem Referenzteil.`, { size: 8, fill: doc.color.muted });
  for (const { study, result } of summary.msa) {
    const gauge = gauges.find(item => item.id === study.gauge);
    state = doc.ensure(state, 230);
    doc.text(state.page, `${gauge ? `${gauge.number} ${gauge.name}` : "Prüfmittel"}${study.feature ? ` · Merkmal ${study.feature}` : ""}`, 36, state.y, { size: 10, font: doc.bold });
    state.y -= 18;
    state = doc.fields(state, [
      ["Referenzwert xm", study.reference], ["Toleranz T", formatNumber(result.tolerance, 4)], ["n", String(result.n)],
      ["x̄ / s", `${formatNumber(result.mean, 5)} / ${formatNumber(result.s, 5)}`], ["Cg / Cgk", `${formatNumber(result.cg, 2)} / ${formatNumber(result.cgk, 2)}`],
      ["Ergebnis", result.error ?? (result.verdict === "ok" ? "fähig" : result.verdict === "nok" ? "nicht fähig" : "offen")],
    ]);
    if (result.values.length >= 2 && Number.isFinite(result.reference) && Number.isFinite(result.tolerance)) {
      state = doc.charts(state, result.values, { lower: result.reference - 0.1 * result.tolerance, upper: result.reference + 0.1 * result.tolerance, center: result.reference, title: "Grenzen xm ± 0,1·T" });
    }
    if (result.resolutionOk === false) state = doc.paragraph(state, "Auflösung größer als 5 % der Toleranz.", { size: 8, fill: doc.color.danger });
  }
  if (!summary.msa.length) state = doc.paragraph(state, "Keine Untersuchung erfasst.", { fill: doc.color.muted });
  doc.signatures(state, ["Erstellt (Datum, Unterschrift)"]);
  return doc.finish();
}

/* ---------- Prozessablauf und Produktionslenkungsplan ---------- */

const stepFeatures = (sample, step) => sample.features.filter(feature => feature.step === step.id).sort((a, b) => a.number - b.number);

export async function flowDiagram(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Prozessablaufdiagramm", library, now);
  let state = header(doc, sample, [["Phase", label(planTypes, sample.process.type)], ["Ansprechpartner", sample.process.contact], ["Stand", formatDate(now.toISOString())]]);
  state = doc.section(state, "Ablauf");
  doc.text(state.page, "Symbole: Kreis = Fertigung, Raute = Prüfung, Pfeil = Transport, Dreieck = Lagerung", 36, state.y, { size: 7.5, fill: doc.color.muted });
  state.y -= 22;
  const shape = (page, kind, x, y) => {
    const fill = kind === "check" ? doc.color.warn : kind === "move" ? doc.color.muted : kind === "store" ? doc.color.ok : doc.color.head;
    if (kind === "make") page.drawCircle({ x, y, size: 9, borderColor: fill, borderWidth: 1.4, color: doc.color.white });
    else if (kind === "check") page.drawSvgPath("M 0 -10 L 10 0 L 0 10 L -10 0 Z", { x, y, borderColor: fill, borderWidth: 1.4, color: doc.color.white });
    else if (kind === "store") page.drawSvgPath("M -10 -8 L 10 -8 L 0 9 Z", { x, y, borderColor: fill, borderWidth: 1.4, color: doc.color.white });
    else page.drawSvgPath("M -10 -4 L 3 -4 L 3 -9 L 11 0 L 3 9 L 3 4 L -10 4 Z", { x, y, borderColor: fill, borderWidth: 1.2, color: doc.color.white });
  };
  const steps = sample.process.steps;
  steps.forEach((step, index) => {
    const features = stepFeatures(sample, step);
    const detail = features.length ? `Merkmale: ${features.map(feature => `${feature.number}${feature.special ? ` (${feature.special === "CC" ? "CC" : "BM"})` : ""}`).join(", ")}` : "";
    const lines = doc.wrap(detail, doc.regular, 8, state.width - 300, 3);
    const height = Math.max(34, 22 + lines.length * 10);
    if (state.y - height < 50) {
      state = doc.newPage(portrait, "Ablauf (Fortsetzung)");
    }
    const y = state.y;
    if (index) state.page.drawLine({ start: { x: 96, y: y + 14 }, end: { x: 96, y: y - 2 }, thickness: 1, color: doc.color.line });
    doc.text(state.page, step.number || String((index + 1) * 10), 40, y - 13, { size: 10, font: doc.bold });
    shape(state.page, step.kind || "make", 96, y - 10);
    doc.text(state.page, step.name, 118, y - 6, { size: 10, font: doc.bold, width: 190 });
    doc.text(state.page, label(processKinds, step.kind || "make"), 118, y - 18, { size: 7.5, fill: doc.color.muted, width: 190 });
    doc.text(state.page, step.machine, 316, y - 6, { size: 9, width: state.width - 352 });
    lines.forEach((line, lineIndex) => doc.text(state.page, line, 316, y - 18 - lineIndex * 10, { size: 8, fill: doc.color.muted, width: state.width - 352 }));
    state.y -= height;
    if (index < steps.length - 1) state.page.drawLine({ start: { x: 96, y: y - 20 }, end: { x: 96, y: state.y + 2 }, thickness: 1, color: doc.color.line });
  });
  if (!steps.length) state = doc.paragraph(state, "Keine Prozessschritte erfasst.", { fill: doc.color.muted });
  const unassigned = summary.rows.filter(row => !steps.some(step => step.id === row.step));
  if (unassigned.length && steps.length) {
    state.y -= 10;
    state = doc.paragraph(state, `Keinem Prozessschritt zugeordnet: Merkmal ${unassigned.map(row => row.number).join(", ")}.`, { size: 8, fill: doc.color.warn });
  }
  return doc.finish();
}

export function controlPlanRows(sample, rows) {
  const steps = sample.process.steps;
  const ordered = [];
  for (const step of steps) for (const row of rows.filter(item => item.step === step.id)) ordered.push({ step, row });
  for (const row of rows.filter(item => !steps.some(step => step.id === item.step))) ordered.push({ step: null, row });
  return ordered;
}

export async function controlPlan(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Produktionslenkungsplan", library, now, { size: landscape });
  let state = doc.newPage(landscape);
  state = doc.fields(state, [
    ["Phase", label(planTypes, sample.process.type)], ["Teilenummer / Index", [sample.meta.part, sample.meta.revision].filter(Boolean).join(" / ")], ["Teilebezeichnung", sample.meta.description],
    ["Lieferant", sample.info.supplier], ["Ansprechpartner", sample.process.contact], ["Stand", formatDate(now.toISOString())],
  ]);
  doc.table(state, "Produktionslenkungsplan", [
    { title: "Nr.", width: 30, value: item => item.step?.number ?? "" },
    { title: "Prozessschritt", width: 80, value: item => item.step?.name ?? "nicht zugeordnet", wrap: true },
    { title: "Maschine", width: 70, value: item => item.step?.machine ?? "", wrap: true },
    { title: "Mkl.", width: 28, value: item => item.row.number },
    { title: "Produktmerkmal", width: 74, value: item => featureName(item.row), wrap: true },
    { title: "BM", width: 38, value: item => special(item.row) },
    { title: "Spezifikation", width: 84, value: item => item.row.attributive ? item.row.specification || "attributiv" : `${item.row.dimension ?? ""}${item.row.minimum !== undefined ? ` (${mm(item.row.minimum)}–${mm(item.row.maximum)})` : ""}`, wrap: true },
    { title: "Prüfmittel", width: 74, value: item => item.row.gauge ?? "", wrap: true },
    { title: "Stichprobe", width: 54, value: item => item.row.sampleSize ?? "", wrap: true },
    { title: "Häufigkeit", width: 54, value: item => item.row.frequency ?? "", wrap: true },
    { title: "Lenkung", width: 62, value: item => item.row.control ?? "", wrap: true },
    { title: "Reaktionsplan", width: 0, value: item => item.row.reaction ?? "", wrap: true },
  ], controlPlanRows(sample, summary.rows), { tone: (item, column) => column.title === "BM" && item.row.special ? doc.color.danger : undefined });
  return doc.finish();
}

/* ---------- Muster ---------- */

export async function sampleSheet(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Musterbegleitschein", library, now);
  const info = sample.labels;
  let state = header(doc, sample, [["Bestellnummer", sample.info.orderNo], ["Fertigungsstandort", sample.info.site], ["Grund", label(reasons, sample.info.reason)]]);
  state = doc.fields(doc.section(state, "Muster"), [
    ["Anzahl Muster", info.count || String(summary.quantity)], ["Werkzeug / Form", info.tool], ["Kavitäten / Nester", info.cavities],
    ["Fertigungsdatum", formatDate(info.productionDate)], ["Charge / Los", info.batch], ["Kennzeichnung am Teil", info.location],
  ]);
  state = doc.fields(doc.section(state, "Referenz- / Rückstellmuster"), [
    ["Anzahl", info.masterCount], ["Lagerort", info.masterLocation], ["Aufbewahrung bis", formatDate(info.masterUntil)],
  ]);
  state = doc.paragraph(state, "Die Muster sind einzeln mit Prüflingsnummer gekennzeichnet (Etiketten aus QS-Check). Prüflingsnummer und Messwerte im Maßprüfbericht stimmen überein.", { size: 8.5, fill: doc.color.muted });
  doc.signatures(state, ["Versand (Datum, Unterschrift)", "Wareneingang (Datum, Unterschrift)"]);
  return doc.finish();
}

/** Etiketten 3 × 8 auf A4 (70 × 37 mm) für Prüflinge und Referenzmuster. */
export async function sampleLabels(sample, summary, { library } = {}) {
  const lib = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Musteretiketten ${sample.info.babtecNo || sample.number}`);
  pdf.setCreator("QS-Check");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const count = Math.min(200, Number.parseInt(sample.labels.count, 10) || summary.quantity);
  const masters = Math.min(50, Number.parseInt(sample.labels.masterCount, 10) || 0);
  const items = [
    ...Array.from({ length: count }, (_, index) => ({ title: "ERSTMUSTER", sub: `Prüfling ${index + 1} von ${count}`, accent: rgb(0.18, 0.44, 0.93) })),
    ...Array.from({ length: masters }, (_, index) => ({ title: "REFERENZMUSTER", sub: `${index + 1} von ${masters}${sample.labels.masterUntil ? ` · aufbewahren bis ${formatDate(sample.labels.masterUntil)}` : ""}`, accent: rgb(0.05, 0.5, 0.34) })),
  ];
  const cell = [595.28 / 3, 841.89 / 8];
  let page;
  items.forEach((item, index) => {
    if (index % 24 === 0) page = pdf.addPage([595.28, 841.89]);
    const column = index % 3;
    const row = Math.floor(index % 24 / 3);
    const x = column * cell[0] + 10;
    const top = 841.89 - row * cell[1] - 12;
    const width = cell[0] - 20;
    page.drawRectangle({ x: x - 2, y: top - 4, width: 4, height: -cell[1] + 18, color: item.accent });
    page.drawText(item.title, { x: x + 6, y: top - 12, size: 10, font: bold, color: item.accent });
    page.drawText(pdfText(item.sub, bold, 8, width), { x: x + 6, y: top - 24, size: 8, font: bold, color: rgb(0.09, 0.13, 0.2) });
    const next = (value, y, size = 7.5) => { if (value) page.drawText(pdfText(value, regular, size, width - 8), { x: x + 6, y, size, font: regular, color: rgb(0.09, 0.13, 0.2) }); };
    next(`${sample.meta.part} · ${sample.meta.description}`, top - 36);
    next(`Zeichnung ${[sample.meta.drawing, sample.meta.revision].filter(Boolean).join(" / ")}`, top - 46);
    next([sample.info.supplier, sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : ""].filter(Boolean).join(" · "), top - 56);
    next([sample.labels.productionDate ? `gefertigt ${formatDate(sample.labels.productionDate)}` : "", sample.labels.batch ? `Charge ${sample.labels.batch}` : "", sample.labels.cavities ? `Nest ${sample.labels.cavities}` : ""].filter(Boolean).join(" · "), top - 66);
  });
  if (!items.length) pdf.addPage([595.28, 841.89]);
  return pdf.save();
}

/* ---------- Änderungen und Kundenanforderungen ---------- */

export async function requirementsReport(sample, summary, { library, now = new Date() } = {}) {
  const doc = await createDocument(sample, "Änderungen und Kundenanforderungen", library, now);
  const info = sample.requirements;
  let state = header(doc, sample);
  state = doc.table(doc.section(state, "Änderungsstand"), "Änderungen", [
    { title: "Änderungs-Nr.", width: 80, value: item => item.number },
    { title: "Datum", width: 60, value: item => formatDate(item.date) },
    { title: "Beschreibung", width: 220, value: item => item.description, wrap: true },
    { title: "Umgesetzt / Status", width: 0, value: item => item.status, wrap: true },
  ], info.changes);
  state = doc.fields(doc.section(state, "Technische Freigabe des Kunden"), [["Freigabe-Nr.", info.approvalNo], ["Datum", formatDate(info.approvalDate)], ["Freigegeben durch", info.approvedBy]]);
  state = doc.table(doc.section(state, "Kundenspezifische Anforderungen"), "Kundenanforderungen", [
    { title: "Anforderung", width: 150, value: item => item.requirement, wrap: true },
    { title: "Quelle / Dokument", width: 100, value: item => item.source, wrap: true },
    { title: "Erfüllungsnachweis", width: 170, value: item => item.evidence, wrap: true },
    { title: "Bewertung", width: 0, value: item => rating(item.rating) },
  ], info.csr, { tone: (item, column) => column.title === "Bewertung" ? doc.toneOf(item.rating) : undefined });
  doc.signatures(state, ["Erstellt (Datum, Unterschrift)"]);
  return doc.finish();
}

/** Mehrere PDF-Nachweise zu einem Bemusterungsbericht zusammenfassen (Reihenfolge wie übergeben). */
export async function mergePdfs(parts, title, library) {
  const lib = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const merged = await lib.PDFDocument.create();
  merged.setTitle(title);
  merged.setCreator("QS-Check");
  for (const bytes of parts) {
    const source = await lib.PDFDocument.load(bytes);
    for (const page of await merged.copyPages(source, source.getPageIndices())) merged.addPage(page);
  }
  return merged.save();
}


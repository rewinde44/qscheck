// Erstbemusterung als Vorgang zur Vorbereitung in QS-Check: Planung mit der Technik, Merkmale, Nachweise,
// Messwerte und Übergabe an das CAQ-System (Babtec). Bewertung, Freigabe und Maßnahmen werden dort geführt.
import { characteristicRows, featureName, featureType } from "./inspection-data.mjs";
import { scale } from "./tolerance.mjs";

export const samplePrefix = "sample:";

export const reasons = [
  ["new", "Neuteil"],
  ["product-change", "Änderung Produkt / Zeichnung"],
  ["process-change", "Änderung Fertigungsprozess"],
  ["tool", "Neues oder geändertes Werkzeug"],
  ["relocation", "Standortverlagerung"],
  ["supplier", "Lieferantenwechsel / Unterlieferant"],
  ["pause", "Fertigungsunterbrechung"],
  ["resample", "Nachbemusterung"],
  ["other", "Sonstiger Anlass"],
];

export const levels = [
  ["1", "Stufe 1 – Maße und Werkstoff"],
  ["2", "Stufe 2 – mit Funktion, Optik und Materialdaten"],
  ["3", "Stufe 3 – vollständig mit Prozessnachweisen"],
];

export const checkItems = [
  { key: "dimensions", owner: "QS", label: "Maßprüfung / Messprotokoll", hint: "Ergebnis aus den Messwerten der Merkmalliste.", levels: [1, 2, 3], auto: true },
  { key: "material", owner: "Lieferant", label: "Werkstoffprüfung / Werkstoffzeugnis", hint: "z. B. Abnahmeprüfzeugnis 3.1 nach EN 10204.", levels: [1, 2, 3] },
  { key: "function", owner: "Technik", label: "Funktionsprüfung", hint: "Einbau-, Montage- oder Funktionsversuch.", levels: [2, 3] },
  { key: "appearance", owner: "QS", label: "Optik, Haptik und Oberfläche", hint: "Grenzmuster, Farbe, Gratfreiheit, Beschädigungen.", levels: [2, 3] },
  { key: "marking", owner: "QS", label: "Kennzeichnung und Rückverfolgbarkeit", hint: "Teilekennzeichnung, Etikett, Charge.", levels: [2, 3] },
  { key: "compliance", owner: "Lieferant", label: "Materialdaten (IMDS, REACH, RoHS)", hint: "Datenblatt, Konformitätserklärung.", levels: [2, 3] },
  { key: "packaging", owner: "Logistik", label: "Verpackung und Ladungsträger", hint: "Verpackungsvorschrift eingehalten.", levels: [3] },
  { key: "capability", owner: "Lieferant", label: "Prozessfähigkeitsnachweis", hint: "Cpk / Ppk der besonderen Merkmale.", levels: [3] },
  { key: "msa", owner: "QS", label: "Prüfmittelfähigkeit", hint: "Messsystemanalyse für die eingesetzten Prüfmittel.", levels: [3] },
  { key: "fmea", owner: "Technik", label: "Prozess-FMEA", hint: "Aktueller Stand liegt vor.", levels: [3] },
  { key: "controlplan", owner: "Lieferant", label: "Produktionslenkungsplan", hint: "Prüfplan der Serie liegt vor.", levels: [3] },
  { key: "retain", owner: "QS", label: "Rückstellmuster eingelagert", hint: "Lagerort im Hinweis notieren.", levels: [3] },
];

export const checkStates = [["open", "Offen"], ["ok", "i.O."], ["nok", "n.i.O."], ["na", "Entfällt"]];

export const owners = ["QS", "Technik", "Lieferant", "Labor", "Einkauf", "Logistik"];

export const specials = [
  ["", "Kein besonderes Merkmal"],
  ["SC", "Besonderes Merkmal (BM / SC)"],
  ["CC", "Sicherheits- / Zulassungsmerkmal (CC)"],
];

export const statuses = {
  planning: { label: "In Planung", tone: "muted" },
  preparation: { label: "In Vorbereitung", tone: "info" },
  ready: { label: "Bereit für Babtec", tone: "accent" },
  handed: { label: "An Babtec übergeben", tone: "ok" },
};

export function newId() {
  const random = globalThis.crypto?.getRandomValues
    ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), byte => byte.toString(16).padStart(2, "0")).join("")
    : Math.random().toString(16).slice(2, 14);
  return `${Date.now().toString(36)}${random}`;
}

export function today(now = new Date()) {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function nextSampleNumber(samples, now = new Date()) {
  const year = now.getFullYear();
  const used = samples.map(sample => /^EMP-(\d{4})-(\d+)$/.exec(sample.number ?? ""))
    .filter(match => match && Number(match[1]) === year).map(match => Number(match[2]));
  return `EMP-${year}-${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
}

export function createSample(samples = [], overrides = {}, now = new Date()) {
  const stamp = now.toISOString();
  return normalizeSample({
    id: newId(),
    number: nextSampleNumber(samples, now),
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  });
}

export function normalizeSample(raw) {
  const sample = { ...raw };
  sample.meta = { part: "", description: "", drawing: "", revision: "", ...raw.meta };
  sample.info = {
    reason: "new", level: "2", quantity: "5", babtecNo: "", supplier: "", material: "", inspector: "", engineer: "",
    receivedDate: "", dueDate: "", notes: "", ...raw.info,
  };
  sample.features = Array.isArray(raw.features) ? raw.features : [];
  sample.checks = raw.checks && typeof raw.checks === "object" ? raw.checks : {};
  sample.findings = Array.isArray(raw.findings) ? raw.findings : [];
  // Former versions closed a sample with a release decision; that now lives in Babtec and counts as handed over.
  const legacy = raw.decision?.closedAt ? { closedAt: raw.decision.closedAt, by: raw.decision.approver ?? "", note: "" } : {};
  sample.handover = { closedAt: "", by: "", note: "", ...legacy, ...raw.handover };
  delete sample.decision;
  sample.page = Number.isInteger(raw.page) && raw.page > 0 ? raw.page : 1;
  return sample;
}

/** Converts a draft of the former per-drawing workflow into a sample record. */
export function migrateLegacyDraft(key, draft, samples, now = new Date()) {
  return createSample(samples, {
    meta: draft?.meta ?? {},
    features: Array.isArray(draft?.features) ? draft.features : [],
    page: draft?.page,
    selected: draft?.selected,
    drawing: { hash: key.slice("inspection:".length), name: "", missing: true },
  }, now);
}

export function targetQuantity(sample) {
  const value = Number.parseInt(sample.info?.quantity, 10);
  return Number.isFinite(value) && value > 0 ? Math.min(value, 200) : 1;
}

/** Statistics of a variable characteristic in scaled units (1 mm = 1 000 000). */
export function featureStatistics(row) {
  const values = (row.measurements ?? []).filter(item => item.units !== undefined).map(item => item.units / scale);
  if (row.attributive || !values.length) return { n: values.length };
  const n = values.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const result = { n, mean, min, max };
  if (n >= 2) {
    const s = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1));
    result.s = s;
    // Capability indices need a meaningful sample; below five values they would mislead.
    if (n >= 5 && s > 0 && row.minimum !== undefined && row.maximum !== undefined && !row.error) {
      const lower = row.minimum / scale;
      const upper = row.maximum / scale;
      result.cp = (upper - lower) / (6 * s);
      result.cpk = Math.min(upper - mean, mean - lower) / (3 * s);
    }
  }
  return result;
}

/** pass | fail | open, with counts, for one evaluated characteristic row. */
export function featureResult(row, quantity) {
  const counts = { pass: 0, fail: 0, missing: 0, invalid: 0, pending: 0 };
  for (const item of row.measurements ?? []) counts[item.status]++;
  const measured = counts.pass + counts.fail;
  if (counts.fail) return { result: "fail", counts, measured };
  if (!row.error && measured >= quantity && !counts.missing && !counts.invalid && !counts.pending) return { result: "pass", counts, measured };
  return { result: "open", counts, measured };
}

export function checkRequired(item, sample) {
  return item.levels.includes(Number(sample.info.level));
}

export function checkStatus(item, sample, dimensionResult) {
  if (item.auto) return dimensionResult;
  const stored = sample.checks[item.key]?.status;
  if (checkStates.some(([key]) => key === stored)) return stored;
  return checkRequired(item, sample) ? "open" : "na";
}

export function summarize(sample, now = new Date()) {
  const quantity = targetQuantity(sample);
  const rows = characteristicRows(sample.features);
  const features = rows.map(row => ({ row, ...featureResult(row, quantity), stats: featureStatistics(row) }));
  const failed = features.filter(item => item.result === "fail");
  const passed = features.filter(item => item.result === "pass");
  const specialFeatures = features.filter(item => item.row.special);
  const dimensionResult = !features.length ? "open" : failed.length ? "nok" : passed.length === features.length ? "ok" : "open";
  const date = today(now);
  const checks = checkItems.map(item => {
    const entry = sample.checks[item.key] ?? {};
    const status = checkStatus(item, sample, dimensionResult);
    return {
      ...item, required: checkRequired(item, sample), status, note: entry.note ?? "", files: entry.files ?? [],
      owner: entry.owner ?? item.owner, due: entry.due ?? "", late: status === "open" && Boolean(entry.due) && entry.due < date,
    };
  });
  const relevant = checks.filter(item => item.status !== "na");
  const openChecks = relevant.filter(item => item.status === "open");
  const failedChecks = relevant.filter(item => item.status === "nok");
  const openFindings = sample.findings.filter(item => item.status !== "done");
  const measured = passed.length + failed.length;
  const total = features.length + relevant.length + sample.findings.length;
  const done = measured + relevant.length - openChecks.length + sample.findings.length - openFindings.length;
  const ready = features.length > 0 && measured === features.length && !openChecks.length && !openFindings.length;
  const closed = Boolean(sample.handover?.closedAt);
  const overdue = !closed && Boolean(sample.info.dueDate) && sample.info.dueDate < date;
  const started = sample.features.length > 0 || Object.values(sample.checks).some(entry => entry?.status && entry.status !== "open");
  const key = closed ? "handed" : ready ? "ready" : started ? "preparation" : "planning";
  return {
    quantity, rows, features, failed, passed, specialFeatures, checks, openChecks, failedChecks, openFindings, ready, closed, overdue,
    status: { key, ...statuses[key] }, progress: closed ? 100 : total ? Math.round(done / total * 100) : 0,
  };
}

/**
 * What is still missing before the documents go to Babtec, in reading order.
 * kind "todo" blocks the handover suggestion, kind "info" is a note for the inspector.
 */
export function readiness(sample, summary) {
  const issues = [];
  const todo = (tab, text) => issues.push({ tab, text, kind: "todo" });
  if (!sample.meta.part.trim()) todo("planung", "Teilenummer fehlt.");
  if (!sample.info.babtecNo?.trim()) todo("uebergabe", "Babtec-Vorgangsnummer fehlt (für Dateinamen und Zuordnung).");
  if (!sample.drawing?.hash) todo("zeichnung", "Keine Zeichnung hinterlegt.");
  if (!summary.features.length) todo("zeichnung", "Noch keine Merkmale gestempelt.");
  const invalid = summary.features.filter(item => item.row.error && !item.row.attributive);
  if (invalid.length) todo("zeichnung", `${invalid.length} Merkmal(e) ohne gültige Toleranz.`);
  const noGauge = summary.specialFeatures.filter(item => !item.row.gauge?.trim());
  if (noGauge.length) todo("zeichnung", `${noGauge.length} besondere(s) Merkmal(e) ohne Prüfmittel.`);
  const open = summary.features.filter(item => item.result === "open");
  if (open.length) todo("messwerte", `${open.length} Merkmal(e) nicht vollständig gemessen (Soll: ${summary.quantity} Prüflinge).`);
  if (summary.openChecks.length) todo("nachweise", `${summary.openChecks.length} Nachweis(e) noch offen.`);
  if (summary.openFindings.length) todo("abstimmung", `${summary.openFindings.length} Klärungspunkt(e) mit der Technik offen.`);
  if (summary.failed.length) issues.push({ tab: "messwerte", kind: "info", text: `${summary.failed.length} Merkmal(e) n.i.O. – Bewertung und Freigabe erfolgen in Babtec.` });
  const failedEvidence = summary.failedChecks.filter(item => !item.auto);
  if (failedEvidence.length) issues.push({ tab: "nachweise", kind: "info", text: `${failedEvidence.length} Nachweis(e) n.i.O. – Bewertung in Babtec.` });
  return issues;
}

export function newFinding(overrides = {}) {
  return { id: newId(), title: "", feature: null, check: "", description: "", action: "", owner: "Technik", due: "", status: "open", ...overrides };
}

export function featureFindingTitle(row) {
  return `Merkmal ${row.number}: ${featureName(row)} ${row.attributive ? "" : row.dimension ?? ""}`.trim();
}

/** Copy for a follow-up sampling: master data and characteristics without results. */
export function resampleFrom(sample, samples, now = new Date()) {
  return createSample(samples, {
    meta: { ...sample.meta },
    info: { ...sample.info, reason: "resample", babtecNo: "", receivedDate: "", dueDate: "", notes: "" },
    features: sample.features.map(feature => ({ ...feature, readings: "" })),
    checks: Object.fromEntries(Object.entries(sample.checks).map(([key, entry]) => [key, { owner: entry.owner, note: "", files: [] }])),
    drawing: sample.drawing ? { ...sample.drawing } : undefined,
    previous: sample.id,
    previousNumber: sample.number,
  }, now);
}

export function unitOf(row) {
  return row.attributive ? "" : featureType(row).unit;
}

export function formatNumber(value, digits = 3) {
  if (value === undefined || value === null || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function formatDate(value) {
  if (!value) return "–";
  const [year, month, day] = value.slice(0, 10).split("-");
  return day && month && year ? `${day}.${month}.${year}` : value;
}

export function fileBase(sample) {
  return [sample.info.babtecNo?.trim() || sample.number, sample.meta.part?.trim()].filter(Boolean).join("_");
}

/** Plain-text table of contents for the Babtec upload package. entries: [{ path, use }] */
export function handoverIndex(sample, summary, entries, now = new Date()) {
  const line = (label, value) => `${label.padEnd(22)}${value || "–"}`;
  return [
    "Erstbemusterung – Unterlagen für Babtec",
    "=======================================",
    "",
    line("Babtec-Vorgang", sample.info.babtecNo),
    line("Interne Nummer", sample.number),
    line("Teil", [sample.meta.part, sample.meta.description].filter(Boolean).join(" – ")),
    line("Zeichnung / Index", [sample.meta.drawing, sample.meta.revision].filter(Boolean).join(" / ")),
    line("Lieferant", sample.info.supplier),
    line("QS / Technik", [sample.info.inspector, sample.info.engineer].filter(Boolean).join(" / ")),
    line("Merkmale", `${summary.features.length} (i.O. ${summary.passed.length}, n.i.O. ${summary.failed.length}, offen ${summary.features.length - summary.passed.length - summary.failed.length})`),
    line("Erstellt", `${formatDate(today(now))} mit QS-Check`),
    "",
    "Dateien",
    "-------",
    ...entries.map(entry => `${entry.path}\n    ${entry.use}`),
    "",
    "Bewertung, Freigabe und Maßnahmen werden in Babtec geführt.",
    "",
  ].join("\n");
}

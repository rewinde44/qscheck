// Erstbemusterung als Vorgang: Stammdaten, Merkmale, Prüfumfang, Abweichungen und Entscheidung.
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
  { key: "dimensions", label: "Maßprüfung", hint: "Ergebnis aus den Messwerten der Merkmalliste.", levels: [1, 2, 3], auto: true },
  { key: "material", label: "Werkstoffprüfung / Werkstoffzeugnis", hint: "z. B. Abnahmeprüfzeugnis 3.1 nach EN 10204.", levels: [1, 2, 3] },
  { key: "function", label: "Funktionsprüfung", hint: "Einbau-, Montage- oder Funktionsversuch.", levels: [2, 3] },
  { key: "appearance", label: "Optik, Haptik und Oberfläche", hint: "Grenzmuster, Farbe, Gratfreiheit, Beschädigungen.", levels: [2, 3] },
  { key: "marking", label: "Kennzeichnung und Rückverfolgbarkeit", hint: "Teilekennzeichnung, Etikett, Charge.", levels: [2, 3] },
  { key: "compliance", label: "Materialdaten (IMDS, REACH, RoHS)", hint: "Datenblatt, Konformitätserklärung.", levels: [2, 3] },
  { key: "packaging", label: "Verpackung und Ladungsträger", hint: "Verpackungsvorschrift eingehalten.", levels: [3] },
  { key: "capability", label: "Prozessfähigkeitsnachweis", hint: "Cpk / Ppk der besonderen Merkmale.", levels: [3] },
  { key: "msa", label: "Prüfmittelfähigkeit", hint: "Messsystemanalyse für die eingesetzten Prüfmittel.", levels: [3] },
  { key: "fmea", label: "Prozess-FMEA", hint: "Aktueller Stand liegt vor.", levels: [3] },
  { key: "controlplan", label: "Produktionslenkungsplan", hint: "Prüfplan der Serie liegt vor.", levels: [3] },
  { key: "retain", label: "Rückstellmuster eingelagert", hint: "Lagerort im Hinweis notieren.", levels: [3] },
];

export const checkStates = [["open", "Offen"], ["ok", "i.O."], ["nok", "n.i.O."], ["na", "Entfällt"]];

export const decisions = {
  released: { label: "Freigegeben", short: "Freigegeben", tone: "ok" },
  conditional: { label: "Freigegeben mit Auflagen", short: "Mit Auflagen", tone: "warn" },
  rejected: { label: "Abgelehnt – Nachbemusterung erforderlich", short: "Abgelehnt", tone: "danger" },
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
    reason: "new", level: "2", quantity: "5", supplier: "", supplierNumber: "", customer: "", orderNo: "",
    deliveryNote: "", batch: "", material: "", inspector: "", receivedDate: "", dueDate: "", notes: "", ...raw.info,
  };
  sample.features = Array.isArray(raw.features) ? raw.features : [];
  sample.checks = raw.checks && typeof raw.checks === "object" ? raw.checks : {};
  sample.findings = Array.isArray(raw.findings) ? raw.findings : [];
  sample.decision = { result: "", conditions: "", approver: "", date: "", comment: "", closedAt: "", ...raw.decision };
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
  const dimensionResult = !features.length ? "open" : failed.length ? "nok" : passed.length === features.length ? "ok" : "open";
  const checks = checkItems.map(item => ({
    ...item, required: checkRequired(item, sample), status: checkStatus(item, sample, dimensionResult),
    note: sample.checks[item.key]?.note ?? "", files: sample.checks[item.key]?.files ?? [],
  }));
  const relevant = checks.filter(item => item.status !== "na");
  const openChecks = relevant.filter(item => item.status === "open");
  const failedChecks = relevant.filter(item => item.status === "nok");
  const openFindings = sample.findings.filter(item => item.status !== "done");
  const total = features.length + relevant.length;
  const done = passed.length + failed.length + relevant.length - openChecks.length;
  const ready = features.length > 0 && failed.length + passed.length === features.length && !openChecks.length;
  const closed = Boolean(sample.decision.closedAt && decisions[sample.decision.result]);
  const overdue = !closed && Boolean(sample.info.dueDate) && sample.info.dueDate < today(now);
  const suggestion = !ready ? "" : failed.length || failedChecks.length ? (openFindings.length ? "rejected" : "conditional") : "released";
  let status;
  if (closed) status = { key: sample.decision.result, label: decisions[sample.decision.result].short, tone: decisions[sample.decision.result].tone };
  else if (ready) status = { key: "review", label: "Entscheidung offen", tone: "accent" };
  else if (done > 0 || sample.features.length) status = { key: "progress", label: "In Prüfung", tone: "info" };
  else status = { key: "draft", label: "Angelegt", tone: "muted" };
  return {
    quantity, rows, features, failed, passed, checks, openChecks, failedChecks, openFindings, ready, closed, overdue, suggestion, status,
    progress: total ? Math.round(done / total * 100) : 0,
  };
}

/** Issues the inspector still needs to look at before deciding, in reading order. */
export function readiness(sample, summary) {
  const issues = [];
  if (!sample.meta.part.trim()) issues.push({ tab: "stammdaten", text: "Teilenummer fehlt." });
  if (!sample.drawing?.hash) issues.push({ tab: "zeichnung", text: "Keine Zeichnung hinterlegt." });
  if (!summary.features.length) issues.push({ tab: "zeichnung", text: "Noch keine Merkmale gestempelt." });
  const invalid = summary.features.filter(item => item.row.error && !item.row.attributive);
  if (invalid.length) issues.push({ tab: "zeichnung", text: `${invalid.length} Merkmal(e) ohne gültige Toleranz.` });
  const open = summary.features.filter(item => item.result === "open");
  if (open.length) issues.push({ tab: "messwerte", text: `${open.length} Merkmal(e) nicht vollständig gemessen (Soll: ${summary.quantity} Prüflinge).` });
  if (summary.openChecks.length) issues.push({ tab: "pruefumfang", text: `${summary.openChecks.length} Prüfung(en) im Prüfumfang offen.` });
  const untracked = summary.failed.filter(item => !sample.findings.some(finding => finding.feature === item.row.number));
  if (untracked.length) issues.push({ tab: "abweichungen", text: `${untracked.length} n.i.O.-Merkmal(e) ohne erfasste Abweichung.` });
  if (summary.openFindings.length) issues.push({ tab: "abweichungen", text: `${summary.openFindings.length} Maßnahme(n) offen.` });
  return issues;
}

export function newFinding(overrides = {}) {
  return { id: newId(), title: "", feature: null, check: "", description: "", action: "", owner: "", due: "", status: "open", ...overrides };
}

export function featureFindingTitle(row) {
  return `Merkmal ${row.number}: ${featureName(row)} ${row.attributive ? "" : row.dimension ?? ""}`.trim();
}

/** Copy for a follow-up sampling: master data and characteristics without results. */
export function resampleFrom(sample, samples, now = new Date()) {
  return createSample(samples, {
    meta: { ...sample.meta },
    info: { ...sample.info, reason: "resample", receivedDate: "", dueDate: "", deliveryNote: "", batch: "", notes: "" },
    features: sample.features.map(feature => ({ ...feature, readings: "" })),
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

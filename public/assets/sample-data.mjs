// Nachweis-Toolbox für die Erstbemusterung nach PPAP (AIAG) und VDA Band 2 (PPF).
// Den Prozess steuert Babtec; QS-Check erstellt nur die Nachweise (PDF, Excel, Q-DAS) zum Hochladen dort.
import { characteristicRows, evaluateCharacteristic, featureType } from "./inspection-data.mjs";
import { scale } from "./tolerance.mjs";

export const samplePrefix = "sample:";

export const reasons = [
  ["new", "Neuteil"],
  ["product-change", "Änderung Produkt / Zeichnung"],
  ["process-change", "Änderung Fertigungsprozess oder -verfahren"],
  ["tool", "Neues, geändertes oder ersetztes Werkzeug"],
  ["relocation", "Verlagerung der Fertigung"],
  ["supplier", "Lieferantenwechsel / neuer Unterlieferant"],
  ["material", "Änderung Werkstoff oder Rohmaterial"],
  ["pause", "Fertigungsunterbrechung (> 12 Monate)"],
  ["correction", "Korrektur nach Abweichung"],
  ["resample", "Nachbemusterung"],
  ["other", "Sonstiger Anlass"],
];

export const procedures = {
  vda: {
    label: "VDA Band 2 (PPF)", short: "VDA 2", defaultLevel: "2", cover: "Deckblatt PPF-Bericht",
    levels: [["1", "Stufe 1 – nur Deckblatt"], ["2", "Stufe 2 – Deckblatt, Muster und teilebezogene Nachweise"], ["3", "Stufe 3 – vollständige Vorlage"]],
  },
  ppap: {
    label: "PPAP (AIAG)", short: "PPAP", defaultLevel: "3", cover: "Part Submission Warrant (PSW)",
    levels: [["1", "Level 1 – nur PSW"], ["2", "Level 2 – PSW, Muster und ausgewählte Unterlagen"], ["3", "Level 3 – PSW, Muster und vollständige Unterlagen"],
      ["4", "Level 4 – PSW und Unterlagen nach Kundenvorgabe"], ["5", "Level 5 – vollständige Unterlagen, Bewertung beim Lieferanten"]],
  },
};

export const requirements = [["V", "vorlegen"], ["H", "hinterlegen"], ["-", "entfällt"]];

/**
 * Nachweiselemente. ppap: Anforderung je Level 1–5, vda: je Stufe 1–3 (V = vorlegen, H = beim Lieferanten hinterlegen, - = entfällt).
 * Die Vorgaben orientieren sich an PPAP 4. Ausgabe und VDA Band 2; Kunden- und Hausvorgaben können sie je Vorgang überschreiben.
 */
export const evidenceCatalog = [
  { key: "psw", tool: "cover", label: "Deckblatt / Vorlagebestätigung", hint: "PSW bzw. Deckblatt PPF-Bericht", ppapNo: 18, ppap: "VVVVH", vda: "VVV", owner: "Lieferant" },
  { key: "samples", tool: "samples", label: "Muster / Prüflinge", hint: "Anzahl laut Auftrag, gekennzeichnet", ppapNo: 14, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "dimensions", tool: "dimensions", label: "Maßprüfung / Erstmusterprüfbericht", hint: "Alle Merkmale der gestempelten Zeichnung", ppapNo: 9, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "material", tool: "testing", label: "Werkstoffprüfung / Werkstoffzeugnis", hint: "z. B. Abnahmeprüfzeugnis 3.1 nach EN 10204", ppapNo: 10, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "performance", tool: "testing", label: "Funktions- und Zuverlässigkeitsprüfung", hint: "Funktions-, Lebensdauer-, Umweltprüfungen", ppapNo: 10, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "appearance", tool: "appearance", label: "Aussehen, Haptik, Oberfläche", hint: "Appearance Approval Report, Grenzmuster", ppapNo: 13, ppap: "VVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "imds", tool: null, label: "Materialdaten (IMDS), REACH, RoHS", hint: "IMDS-ID, Konformitätserklärung", ppapNo: null, ppap: "HHHHH", vda: "HVV", owner: "Lieferant" },
  { key: "marking", tool: "samples", label: "Kennzeichnung und Rückverfolgbarkeit", hint: "Teilekennzeichnung, Etikett, Charge", ppapNo: null, ppap: "-----", vda: "HVV", owner: "Lieferant" },
  { key: "drawing", tool: "dimensions", label: "Zeichnung / technische Spezifikation", hint: "Gültiger Index mit Merkmalsnummern", ppapNo: 1, ppap: "HVVVH", vda: "HVV", owner: "Technik" },
  { key: "changes", tool: "requirements", label: "Technische Änderungsdokumente", hint: "Änderungsmitteilung, Abweichgenehmigung", ppapNo: 2, ppap: "HVVVH", vda: "HHV", owner: "Technik" },
  { key: "customerApproval", tool: "requirements", label: "Technische Freigabe des Kunden", hint: "Falls vom Kunden gefordert", ppapNo: 3, ppap: "HHVVH", vda: "---", owner: "Technik" },
  { key: "dfmea", tool: null, label: "Design-FMEA", hint: "Bei Entwicklungsverantwortung des Lieferanten", ppapNo: 4, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "flow", tool: "controlplan", label: "Prozessablaufdiagramm", hint: "", ppapNo: 5, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "pfmea", tool: null, label: "Prozess-FMEA", hint: "", ppapNo: 6, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "controlplan", tool: "controlplan", label: "Produktionslenkungsplan", hint: "Control Plan für die Serie", ppapNo: 7, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "msa", tool: "msa", label: "Prüfmittelfähigkeit (MSA)", hint: "Für die eingesetzten Prüfmittel", ppapNo: 8, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "capability", tool: "capability", label: "Prozessfähigkeitsuntersuchung", hint: "Cpk/Ppk der besonderen Merkmale", ppapNo: 11, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "lab", tool: "testing", label: "Nachweis qualifiziertes Labor", hint: "Akkreditierung bzw. Laborumfang", ppapNo: 12, ppap: "HVVVH", vda: "HHV", owner: "Lieferant" },
  { key: "master", tool: "samples", label: "Referenz- / Rückstellmuster", hint: "Lagerort im Hinweis notieren", ppapNo: 15, ppap: "HHHVH", vda: "HHH", owner: "Lieferant" },
  { key: "gauges", tool: "msa", label: "Prüfmittel und Lehren", hint: "Teilespezifische Prüfmittel", ppapNo: 16, ppap: "HHHVH", vda: "HHV", owner: "Lieferant" },
  { key: "csr", tool: "requirements", label: "Kundenspezifische Anforderungen", hint: "Erfüllungsnachweis", ppapNo: 17, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "packaging", tool: null, label: "Verpackung und Ladungsträger", hint: "Verpackungsvorschrift", ppapNo: null, ppap: "-----", vda: "HHV", owner: "Lieferant" },
  { key: "capacity", tool: null, label: "Kapazitätsnachweis / Run@Rate", hint: "Produktionsprozess unter Serienbedingungen", ppapNo: null, ppap: "-----", vda: "HHV", owner: "Lieferant" },
  { key: "selfAssessment", tool: "cover", label: "Selbstbeurteilung des Lieferanten", hint: "Bewertung der eigenen Vorlage", ppapNo: null, ppap: "-----", vda: "HHV", owner: "Lieferant" },
];


/**
 * Werkzeuge der Toolbox. Jedes erstellt die Nachweise für ein oder mehrere Elemente; zusammengehörige Elemente
 * (z. B. Prozessablauf und Produktionslenkungsplan) sind zusammengefasst. Q-DAS gibt es, wo Babtec Messwerte importieren kann.
 */
export const tools = [
  { key: "cover", tab: "Deckblatt", title: "Deckblatt & Nachweisübersicht", icon: "stamp",
    text: "PSW bzw. Deckblatt PPF-Bericht mit Teiledaten, Ergebnissen, Erklärung des Lieferanten, Selbstbeurteilung und Übersicht aller Teilnachweise.",
    outputs: [["cover-pdf", "Deckblatt (PDF)"], ["overview-xlsx", "Nachweisübersicht (Excel)"]] },
  { key: "dimensions", tab: "Maßprüfung", title: "Maßprüfung & gestempelte Zeichnung", icon: "caliper", needsFeatures: true,
    text: "Erstmusterprüfbericht aller Merkmale der gestempelten Zeichnung, Einzelwerte je Prüfling, Merkmalliste für den Lieferanten.",
    outputs: [["dimensions-pdf", "Maßprüfbericht (PDF)"], ["drawing-pdf", "Gestempelte Zeichnung (PDF)"], ["dimensions-xlsx", "Merkmalliste mit Messwerten (Excel)"],
      ["dimensions-dfq", "Messwerte (Q-DAS .dfq)"], ["supplier-xlsx", "Merkmalliste zum Ausfüllen (Excel)"]] },
  { key: "testing", tab: "Werkstoff & Funktion", title: "Werkstoff- & Funktionsprüfung", icon: "shield",
    text: "Werkstoff-, Funktions-, Zuverlässigkeits- und Umweltprüfungen mit Vorgabe, Ergebnis und Bewertung, Angaben zu Zeugnis und Prüflabor.",
    outputs: [["testing-pdf", "Prüfbericht Werkstoff/Funktion (PDF)"], ["testing-xlsx", "Prüfergebnisse (Excel)"]] },
  { key: "appearance", tab: "Aussehen", title: "Aussehen & Haptik (AAR)", icon: "info",
    text: "Aussehensbericht: Farbe, Glanz, Narbung, Oberfläche, Haptik, Geruch, Akustik und Farbmesswerte gegen Referenz.",
    outputs: [["appearance-pdf", "Aussehensbericht (PDF)"]] },
  { key: "capability", tab: "Prozessfähigkeit", title: "Prozessfähigkeit", icon: "chart", needsFeatures: true,
    text: "Vorläufige Prozessfähigkeit (Pp/Ppk, Cp/Cpk) der besonderen Merkmale mit Verlaufs- und Häufigkeitsdiagramm.",
    outputs: [["capability-pdf", "Fähigkeitsnachweis (PDF)"], ["capability-xlsx", "Messreihen (Excel)"], ["capability-dfq", "Messreihen (Q-DAS .dfq)"]] },
  { key: "msa", tab: "Prüfmittel & MSA", title: "Prüfmittel & Messsystemanalyse", icon: "extract",
    text: "Prüfmittelliste mit Kalibrierstatus und Messsystemanalyse Verfahren 1 (Cg/Cgk) je Prüfmittel und Merkmal.",
    outputs: [["msa-pdf", "Prüfmittel & MSA (PDF)"], ["msa-xlsx", "Prüfmittel & MSA (Excel)"]] },
  { key: "controlplan", tab: "Lenkungsplan", title: "Prozessablauf & Produktionslenkungsplan", icon: "document", needsFeatures: true,
    text: "Prozessschritte mit Maschinen und zugeordneten Merkmalen; daraus Prozessablaufdiagramm und Control Plan.",
    outputs: [["flow-pdf", "Prozessablaufdiagramm (PDF)"], ["controlplan-pdf", "Produktionslenkungsplan (PDF)"], ["controlplan-xlsx", "Produktionslenkungsplan (Excel)"]] },
  { key: "samples", tab: "Muster", title: "Musterkennzeichnung & Referenzmuster", icon: "plus",
    text: "Etiketten für Prüflinge und Referenzmuster, Musterbegleitschein mit Fertigungsdaten, Rückverfolgbarkeit und Lagerort.",
    outputs: [["labels-pdf", "Musteretiketten (PDF)"], ["samples-pdf", "Musterbegleitschein (PDF)"]] },
  { key: "requirements", tab: "Anforderungen", title: "Änderungen & Kundenanforderungen", icon: "search",
    text: "Änderungsstand, technische Freigabe des Kunden und Erfüllungsnachweis der kundenspezifischen Anforderungen.",
    outputs: [["requirements-pdf", "Änderungen & Anforderungen (PDF)"]] },
];
export const toolMap = Object.fromEntries(tools.map(tool => [tool.key, tool]));

export const ratings = [["", "nicht bewertet"], ["ok", "i.O."], ["nok", "n.i.O."], ["conditional", "mit Auflage"]];
export const externalStates = [["", "offen"], ["available", "liegt vor"], ["na", "entfällt"]];
export const testKinds = [["material", "Werkstoff"], ["function", "Funktion"], ["reliability", "Zuverlässigkeit / Lebensdauer"], ["environment", "Umwelt / Klima"], ["other", "Sonstige"]];
export const certificateTypes = [["", "–"], ["2.1", "Werksbescheinigung 2.1"], ["2.2", "Werkszeugnis 2.2"], ["3.1", "Abnahmeprüfzeugnis 3.1"], ["3.2", "Abnahmeprüfzeugnis 3.2"]];
export const appearanceAttributes = ["Farbe", "Glanz", "Narbung / Struktur", "Oberfläche", "Haptik", "Geruch", "Akustik", "Kanten / Grat", "Sauberkeit"];
export const processKinds = [["make", "Fertigung"], ["check", "Prüfung"], ["move", "Transport"], ["store", "Lagerung"]];
export const planTypes = [["prototype", "Prototyp"], ["prelaunch", "Vorserie"], ["production", "Serie"]];
export const specials = [
  ["", "Kein besonderes Merkmal"],
  ["SC", "Besonderes Merkmal (BM / SC)"],
  ["CC", "Sicherheits- / Zulassungsmerkmal (CC)"],
];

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
  return normalizeSample({ id: newId(), number: nextSampleNumber(samples, now), createdAt: stamp, updatedAt: stamp, ...overrides });
}

// Nachweiselemente der Vorversion (Prüfumfang) → externe Nachweise
const formerChecks = { compliance: "imds", packaging: "packaging", fmea: "pfmea" };
const text = value => typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
const list = value => Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];

export function normalizeSample(raw) {
  const sample = { ...raw };
  sample.meta = { part: "", description: "", drawing: "", revision: "", ...raw.meta };
  sample.info = {
    reason: "new", standard: "vda", level: "", quantity: "5", babtecNo: "", supplier: "", supplierCode: "", site: "", customer: "",
    orderNo: "", material: "", weight: "", imds: "", inspector: "", engineer: "", notes: "", ...raw.info,
  };
  for (const key of ["sampleDue", "dueDate", "receivedDate"]) delete sample.info[key];
  if (!procedures[sample.info.standard]) sample.info.standard = "vda";
  const procedure = procedures[sample.info.standard];
  if (!procedure.levels.some(([key]) => key === sample.info.level)) sample.info.level = procedure.defaultLevel;
  sample.features = list(raw.features);
  sample.toolSelection = Array.isArray(raw.toolSelection) ? raw.toolSelection.filter(key => toolMap[key]) : null;
  sample.created = raw.created && typeof raw.created === "object" ? { ...raw.created } : {};
  sample.external = raw.external && typeof raw.external === "object" ? { ...raw.external } : {};
  // Nachweisstand der Vorversionen: Elemente ohne Werkzeug werden als externe Nachweise übernommen.
  for (const [key, entry] of Object.entries(raw.evidence ?? {})) {
    if (sample.external[key] || !entry || evidenceCatalog.find(item => item.key === key)?.tool) continue;
    sample.external[key] = { status: entry.req === "-" ? "na" : entry.received === "yes" ? "available" : "", ref: text(entry.note) };
  }
  for (const [former, entry] of Object.entries(raw.checks ?? {})) {
    const key = formerChecks[former];
    if (key && entry && !sample.external[key]) sample.external[key] = { status: entry.status === "na" ? "na" : entry.status === "ok" ? "available" : "", ref: text(entry.note) };
  }
  const cover = raw.cover ?? {};
  sample.cover = { date: "", submission: "", declaration: true, signer: "", role: "", selfAssessment: {}, comment: "", ...cover };
  const testing = raw.testing ?? {};
  sample.testing = { certificate: "", certificateNo: "", lab: "", accredited: "", accreditation: "", date: "", ...testing, tests: list(testing.tests) };
  const appearance = raw.appearance ?? {};
  sample.appearance = { reference: "", light: "D65", evaluator: "", date: "", ...appearance, items: list(appearance.items), colors: list(appearance.colors) };
  const capability = raw.capability ?? {};
  sample.capability = { target: "1.67", subgroup: "1", machine: "", period: "", ...capability,
    series: capability.series && typeof capability.series === "object" ? { ...capability.series } : {} };
  const msa = raw.msa ?? {};
  sample.msa = { target: "1.33", ...msa, gauges: list(msa.gauges), studies: list(msa.studies) };
  const process = raw.process ?? {};
  sample.process = { type: "production", contact: "", ...process, steps: list(process.steps) };
  const labels = raw.labels ?? {};
  sample.labels = { count: "", tool: "", cavities: "", productionDate: "", batch: "", location: "", masterCount: "", masterLocation: "", masterUntil: "", ...labels };
  const requirementsData = raw.requirements ?? {};
  sample.requirements = { approvalNo: "", approvalDate: "", approvedBy: "", ...requirementsData, changes: list(requirementsData.changes), csr: list(requirementsData.csr) };
  for (const key of ["flow", "checks", "handover", "decision", "evidence", "findings"]) delete sample[key];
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
  const result = { n, mean, min: Math.min(...values), max: Math.max(...values) };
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

/** Default requirement of an element for the chosen procedure and level. */
export function defaultRequirement(item, info) {
  const pattern = info.standard === "ppap" ? item.ppap : item.vda;
  return pattern[Number(info.level) - 1] ?? "-";
}

/** Elements with requirement for the current procedure and level, grouped by tool. */
export function elementList(info) {
  return evidenceCatalog.map(item => ({ ...item, req: defaultRequirement(item, info) }));
}

/** Tools the user wants to create; by default those that cover an element to be submitted. */
export function selectedTools(sample) {
  if (sample.toolSelection) return tools.filter(tool => sample.toolSelection.includes(tool.key));
  const elements = elementList(sample.info);
  return tools.filter(tool => elements.some(item => item.tool === tool.key && item.req === "V"));
}

export function rowId() {
  return newId().slice(-10);
}

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const deviation = (values, average = mean(values)) => values.length < 2 ? 0
  : Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
// d2-Faktoren für die Schätzung der Streuung innerhalb der Stichproben (Spannweite, Stichprobenumfang 2–10)
const d2 = [0, 0, 1.128, 1.693, 2.059, 2.326, 2.534, 2.704, 2.847, 2.970, 3.078];

/** Parses a series of numbers from text with comma or point decimals; invalid entries are reported. */
export function parseSeries(value) {
  const values = [];
  const invalid = [];
  String(value ?? "").split(/[\s;]+/).filter(Boolean).forEach((cell, index) => {
    const number = Number(cell.replace(",", "."));
    if (Number.isFinite(number) && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?$/i.test(cell)) values.push(number);
    else invalid.push(index + 1);
  });
  return { values, invalid };
}

function limitsOf(feature) {
  const evaluation = evaluateCharacteristic(feature);
  if (evaluation.attributive || evaluation.error || evaluation.minimum === undefined || evaluation.maximum === undefined) return null;
  return { lower: evaluation.minimum / scale, upper: evaluation.maximum / scale, nominal: evaluation.nominal / scale, unit: evaluation.unit };
}

/**
 * Vorläufige Prozessfähigkeit: Pp/Ppk aus der Gesamtstreuung, Cp/Cpk aus der Streuung innerhalb der Stichproben
 * (Spannweite bei Stichprobenumfang 2–10, gleitende Spannweite bei Einzelwerten).
 */
export function capabilityStudy(feature, text, { subgroup = 1, target = 1.67 } = {}) {
  const limits = limitsOf(feature);
  const { values, invalid } = parseSeries(text);
  const result = { n: values.length, values, invalid, limits, target };
  if (!limits) return { ...result, error: "Merkmal ohne gültige Toleranz" };
  if (values.length < 2) return result;
  const average = mean(values);
  const s = deviation(values, average);
  Object.assign(result, { mean: average, s, min: Math.min(...values), max: Math.max(...values) });
  const size = Math.min(10, Math.max(1, Number.parseInt(subgroup, 10) || 1));
  let within;
  if (size === 1) {
    const ranges = values.slice(1).map((value, index) => Math.abs(value - values[index]));
    within = mean(ranges) / d2[2];
  } else {
    const groups = [];
    for (let index = 0; index + size <= values.length; index += size) groups.push(values.slice(index, index + size));
    if (groups.length) within = mean(groups.map(group => Math.max(...group) - Math.min(...group))) / d2[size];
  }
  const width = limits.upper - limits.lower;
  if (s > 0) {
    result.pp = width / (6 * s);
    result.ppk = Math.min(limits.upper - average, average - limits.lower) / (3 * s);
  }
  if (within > 0) {
    result.sigmaWithin = within;
    result.cp = width / (6 * within);
    result.cpk = Math.min(limits.upper - average, average - limits.lower) / (3 * within);
  }
  result.outside = values.filter(value => value < limits.lower || value > limits.upper).length;
  result.verdict = result.ppk === undefined ? "open" : result.ppk >= target ? "ok" : result.ppk >= 1.33 ? "conditional" : "nok";
  if (values.length < 25 && result.verdict !== "open") result.note = "Weniger als 25 Werte – Aussage nur eingeschränkt.";
  return result;
}

/** Messsystemanalyse Verfahren 1: Cg = 0,2·T / 6s, Cgk = (0,1·T − |x̄ − xm|) / 3s. */
export function msaType1(study, feature, target = 1.33) {
  const limits = feature ? limitsOf(feature) : null;
  const tolerance = Number(String(study.tolerance ?? "").replace(",", ".")) || (limits ? limits.upper - limits.lower : NaN);
  const reference = Number(String(study.reference ?? "").replace(",", ".")) ;
  const { values, invalid } = parseSeries(study.values);
  const result = { n: values.length, values, invalid, tolerance, reference, target };
  if (!Number.isFinite(tolerance) || tolerance <= 0) return { ...result, error: "Toleranz fehlt" };
  if (!Number.isFinite(reference) || String(study.reference ?? "").trim() === "") return { ...result, error: "Referenzwert fehlt" };
  if (values.length < 2) return result;
  const average = mean(values);
  const s = deviation(values, average);
  Object.assign(result, { mean: average, s, bias: average - reference, min: Math.min(...values), max: Math.max(...values) });
  if (s > 0) {
    result.cg = 0.2 * tolerance / (6 * s);
    result.cgk = (0.1 * tolerance - Math.abs(average - reference)) / (3 * s);
    result.verdict = result.cg >= target && result.cgk >= target ? "ok" : "nok";
  }
  const resolution = Number(String(study.resolution ?? "").replace(",", "."));
  if (Number.isFinite(resolution) && resolution > 0) result.resolutionOk = resolution <= 0.05 * tolerance;
  if (values.length < 25 && result.verdict) result.note = "Mindestens 25, besser 50 Messungen empfohlen.";
  return result;
}

/** Overview of the sample's data for list, header and cover sheet. */
export function summarize(sample) {
  const rows = characteristicRows(sample.features);
  const quantity = targetQuantity(sample);
  const features = rows.map(row => ({ row, stats: featureStatistics(row), ...featureResult(row, quantity) }));
  const selected = selectedTools(sample);
  const done = selected.filter(tool => sample.created[tool.key]);
  const findFeature = number => sample.features.find(feature => feature.number === Number(number));
  const capability = Object.entries(sample.capability.series).filter(([, value]) => String(value).trim())
    .map(([number, value]) => ({ number: Number(number), feature: findFeature(number), study: findFeature(number)
      ? capabilityStudy(findFeature(number), value, { subgroup: sample.capability.subgroup, target: Number(String(sample.capability.target).replace(",", ".")) || 1.67 }) : null }))
    .filter(item => item.feature);
  const msaTarget = Number(String(sample.msa.target).replace(",", ".")) || 1.33;
  const msa = sample.msa.studies.map(study => ({ study, result: msaType1(study, study.feature ? findFeature(study.feature) : null, msaTarget) }));
  const tests = sample.testing.tests;
  const status = !selected.length ? { label: "Keine Nachweise ausgewählt", tone: "muted" }
    : done.length === selected.length ? { label: "Alle Nachweise erstellt", tone: "ok" }
    : { label: `${done.length} von ${selected.length} Nachweisen erstellt`, tone: done.length ? "accent" : "muted" };
  return {
    quantity, rows, features,
    failed: features.filter(item => item.result === "fail"),
    passed: features.filter(item => item.result === "pass"),
    specialFeatures: features.filter(item => item.row.special),
    selected, done, status, closed: selected.length > 0 && done.length === selected.length,
    progress: selected.length ? Math.round(done.length / selected.length * 100) : 0,
    capability, msa, tests,
    failedTests: tests.filter(item => item.rating === "nok"),
    appearanceFailed: sample.appearance.items.filter(item => item.rating === "nok").length,
  };
}

/** Copy for a follow-up sampling: part data, characteristics and evidence settings without results. */
export function resampleFrom(sample, samples, now = new Date()) {
  return createSample(samples, {
    meta: { ...sample.meta },
    info: { ...sample.info, reason: "resample", babtecNo: "", notes: "" },
    features: sample.features.map(feature => ({ ...feature, readings: "" })),
    toolSelection: sample.toolSelection,
    process: structuredClone(sample.process),
    msa: { ...structuredClone(sample.msa), studies: [] },
    requirements: structuredClone(sample.requirements),
    drawing: sample.drawing ? { ...sample.drawing } : undefined,
    previous: sample.id,
    previousNumber: sample.number,
  }, now);
}

/** Marks an output as created, so the overview shows what is ready for Babtec. */
export function markCreated(sample, tool, now = new Date()) {
  sample.created[tool] = now.toISOString();
}

export function unitOf(row) {
  return row.attributive ? "" : featureType(row).unit;
}

export function formatNumber(value, digits = 3) {
  if (value === undefined || value === null || !Number.isFinite(value)) return "–";
  const rounded = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;
  return rounded.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function formatDate(value) {
  if (!value) return "–";
  const [year, month, day] = value.slice(0, 10).split("-");
  return day && month && year ? `${day}.${month}.${year}` : value;
}

export function fileBase(sample) {
  return [sample.info.babtecNo?.trim() || sample.number, sample.meta.part?.trim()].filter(Boolean).join("_");
}

export function procedureLabel(info) {
  const procedure = procedures[info.standard] ?? procedures.vda;
  return `${procedure.short} · ${procedure.levels.find(([key]) => key === info.level)?.[1] ?? ""}`;
}


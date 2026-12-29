// Erstbemusterung als Prozess mit zwei Prüfpunkten (Auftrag vollständig? / Lieferung vollständig?),
// Nachweisanforderung nach PPAP (AIAG) oder VDA Band 2 (PPF) und Freigabeentscheidung des Kunden.
// Babtec bleibt das führende CAQ-System: Nachweise werden dort angelegt; QS-Check erstellt nur PDF und Excel.
import { characteristicRows, featureName, featureType } from "./inspection-data.mjs";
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
  { key: "psw", label: "Deckblatt / Vorlagebestätigung", hint: "PSW bzw. Deckblatt PPF-Bericht", ppapNo: 18, ppap: "VVVVH", vda: "VVV", owner: "Lieferant" },
  { key: "samples", label: "Muster / Prüflinge", hint: "Anzahl laut Auftrag, gekennzeichnet", ppapNo: 14, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "dimensions", label: "Maßprüfung / Erstmusterprüfbericht", hint: "Alle Merkmale der gestempelten Zeichnung", ppapNo: 9, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "material", label: "Werkstoffprüfung / Werkstoffzeugnis", hint: "z. B. Abnahmeprüfzeugnis 3.1 nach EN 10204", ppapNo: 10, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "performance", label: "Funktions- und Zuverlässigkeitsprüfung", hint: "Funktions-, Lebensdauer-, Umweltprüfungen", ppapNo: 10, ppap: "HVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "appearance", label: "Aussehen, Haptik, Oberfläche", hint: "Appearance Approval Report, Grenzmuster", ppapNo: 13, ppap: "VVVVH", vda: "HVV", owner: "Lieferant" },
  { key: "imds", label: "Materialdaten (IMDS), REACH, RoHS", hint: "IMDS-ID, Konformitätserklärung", ppapNo: null, ppap: "HHHHH", vda: "HVV", owner: "Lieferant" },
  { key: "marking", label: "Kennzeichnung und Rückverfolgbarkeit", hint: "Teilekennzeichnung, Etikett, Charge", ppapNo: null, ppap: "-----", vda: "HVV", owner: "Lieferant" },
  { key: "drawing", label: "Zeichnung / technische Spezifikation", hint: "Gültiger Index mit Merkmalsnummern", ppapNo: 1, ppap: "HVVVH", vda: "HVV", owner: "Technik" },
  { key: "changes", label: "Technische Änderungsdokumente", hint: "Änderungsmitteilung, Abweichgenehmigung", ppapNo: 2, ppap: "HVVVH", vda: "HHV", owner: "Technik" },
  { key: "customerApproval", label: "Technische Freigabe des Kunden", hint: "Falls vom Kunden gefordert", ppapNo: 3, ppap: "HHVVH", vda: "---", owner: "Technik" },
  { key: "dfmea", label: "Design-FMEA", hint: "Bei Entwicklungsverantwortung des Lieferanten", ppapNo: 4, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "flow", label: "Prozessablaufdiagramm", hint: "", ppapNo: 5, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "pfmea", label: "Prozess-FMEA", hint: "", ppapNo: 6, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "controlplan", label: "Produktionslenkungsplan", hint: "Control Plan für die Serie", ppapNo: 7, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "msa", label: "Prüfmittelfähigkeit (MSA)", hint: "Für die eingesetzten Prüfmittel", ppapNo: 8, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "capability", label: "Prozessfähigkeitsuntersuchung", hint: "Cpk/Ppk der besonderen Merkmale", ppapNo: 11, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "lab", label: "Nachweis qualifiziertes Labor", hint: "Akkreditierung bzw. Laborumfang", ppapNo: 12, ppap: "HVVVH", vda: "HHV", owner: "Lieferant" },
  { key: "master", label: "Referenz- / Rückstellmuster", hint: "Lagerort im Hinweis notieren", ppapNo: 15, ppap: "HHHVH", vda: "HHH", owner: "Lieferant" },
  { key: "gauges", label: "Prüfmittel und Lehren", hint: "Teilespezifische Prüfmittel", ppapNo: 16, ppap: "HHHVH", vda: "HHV", owner: "Lieferant" },
  { key: "csr", label: "Kundenspezifische Anforderungen", hint: "Erfüllungsnachweis", ppapNo: 17, ppap: "HHVVH", vda: "HHV", owner: "Lieferant" },
  { key: "packaging", label: "Verpackung und Ladungsträger", hint: "Verpackungsvorschrift", ppapNo: null, ppap: "-----", vda: "HHV", owner: "Lieferant" },
  { key: "capacity", label: "Kapazitätsnachweis / Run@Rate", hint: "Produktionsprozess unter Serienbedingungen", ppapNo: null, ppap: "-----", vda: "HHV", owner: "Lieferant" },
  { key: "selfAssessment", label: "Selbstbeurteilung des Lieferanten", hint: "Bewertung der eigenen Vorlage", ppapNo: null, ppap: "-----", vda: "HHV", owner: "Lieferant" },
];

export const receivedStates = [["", "offen"], ["yes", "eingegangen"], ["no", "fehlt"]];
export const resultStates = [["", "nicht bewertet"], ["ok", "i.O."], ["nok", "n.i.O."]];
export const owners = ["Lieferant", "Technik", "QS", "Labor", "Einkauf", "Logistik"];

export const specials = [
  ["", "Kein besonderes Merkmal"],
  ["SC", "Besonderes Merkmal (BM / SC)"],
  ["CC", "Sicherheits- / Zulassungsmerkmal (CC)"],
];

export const lanes = {
  Kunde: { tone: "warn" },
  Technik: { tone: "violet" },
  QS: { tone: "accent" },
  Lieferant: { tone: "teal" },
};

/** Schritte des Ablaufs, wie im Prozessbild: zwei Prüfpunkte fangen Lücken ab, bevor sie die Vorlage aufhalten. */
export const stages = [
  { key: "request", lane: "Technik", title: "Details klären", sub: "Auftrag ausfüllen" },
  { key: "gate1", lane: "QS", title: "Prüfpunkt 1", sub: "Auftrag vollständig?", gate: true },
  { key: "order", lane: "Technik", title: "Muster bestellen", sub: "mit Nachweisliste" },
  { key: "delivery", lane: "Lieferant", title: "Muster liefern", sub: "mit allen Nachweisen" },
  { key: "gate2", lane: "QS", title: "Prüfpunkt 2", sub: "Lieferung vollständig?", gate: true },
  { key: "inspection", lane: "QS", title: "Prüfen, vorlegen", sub: "Rückmeldetermin nennen" },
  { key: "decision", lane: "Kunde", title: "Entscheiden", sub: "über die Freigabe" },
  { key: "release", lane: "QS", title: "Serie freigeben", sub: "Prüfplan anlegen" },
];

export const decisions = {
  approved: { label: "Freigabe erteilt", tone: "ok" },
  conditional: { label: "Freigabe mit Auflagen erteilt", tone: "warn" },
  rejected: { label: "Freigabe nicht erteilt", tone: "danger" },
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
  return normalizeSample({ id: newId(), number: nextSampleNumber(samples, now), createdAt: stamp, updatedAt: stamp, ...overrides });
}

// Prüfumfang der Vorversionen → Nachweiselemente
const formerChecks = {
  dimensions: "dimensions", material: "material", function: "performance", appearance: "appearance", marking: "marking",
  compliance: "imds", packaging: "packaging", capability: "capability", msa: "msa", fmea: "pfmea", controlplan: "controlplan", retain: "master",
};

function emptyFlow() {
  return {
    requested: "", gate1: { date: "", by: "", note: "" }, order: { date: "", number: "", note: "" },
    delivery: { date: "", note: "", quantity: "" }, gate2: { date: "", by: "", note: "" }, submissions: [],
    release: { date: "", by: "", planInBabtec: false }, events: [],
  };
}

export function normalizeSample(raw) {
  const sample = { ...raw };
  sample.meta = { part: "", description: "", drawing: "", revision: "", ...raw.meta };
  sample.info = {
    reason: "new", standard: "vda", level: "", quantity: "5", babtecNo: "", supplier: "", customer: "", material: "",
    inspector: "", engineer: "", sampleDue: raw.info?.receivedDate ?? "", dueDate: "", notes: "", ...raw.info,
  };
  if (!procedures[sample.info.standard]) sample.info.standard = "vda";
  const procedure = procedures[sample.info.standard];
  if (!procedure.levels.some(([key]) => key === sample.info.level)) sample.info.level = procedure.defaultLevel;
  sample.features = Array.isArray(raw.features) ? raw.features : [];
  sample.findings = Array.isArray(raw.findings) ? raw.findings : [];
  sample.evidence = raw.evidence && typeof raw.evidence === "object" ? { ...raw.evidence } : {};
  if (!raw.evidence && raw.checks && typeof raw.checks === "object") {
    for (const [former, entry] of Object.entries(raw.checks)) {
      const key = formerChecks[former];
      if (!key || !entry) continue;
      sample.evidence[key] = {
        ...(entry.status === "na" ? { req: "-" } : {}),
        received: entry.status === "ok" || entry.status === "nok" ? "yes" : "",
        result: entry.status === "ok" || entry.status === "nok" ? entry.status : "",
        owner: entry.owner, due: entry.due ?? "", note: entry.note ?? "", files: entry.files ?? [],
      };
    }
  }
  const flow = raw.flow && typeof raw.flow === "object" ? raw.flow : {};
  const base = emptyFlow();
  sample.flow = {
    ...base, ...flow,
    gate1: { ...base.gate1, ...flow.gate1 }, order: { ...base.order, ...flow.order }, delivery: { ...base.delivery, ...flow.delivery },
    gate2: { ...base.gate2, ...flow.gate2 }, release: { ...base.release, ...flow.release },
    submissions: Array.isArray(flow.submissions) ? flow.submissions : [], events: Array.isArray(flow.events) ? flow.events : [],
  };
  // Abgeschlossene Vorgänge früherer Versionen (Freigabe bzw. Übergabe an Babtec) gelten als freigegeben.
  const closed = raw.handover?.closedAt || raw.decision?.closedAt;
  if (!raw.flow && closed) sample.flow.release = { date: closed, by: raw.handover?.by || raw.decision?.approver || "", planInBabtec: false };
  delete sample.checks;
  delete sample.handover;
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

export function evidenceList(sample, now = new Date()) {
  const date = today(now);
  return evidenceCatalog.map(item => {
    const entry = sample.evidence[item.key] ?? {};
    const preset = defaultRequirement(item, sample.info);
    const req = requirements.some(([key]) => key === entry.req) ? entry.req : preset;
    const received = entry.received ?? "";
    return {
      ...item, req, preset, changed: req !== preset, owner: entry.owner || item.owner, due: entry.due ?? "", received,
      result: entry.result ?? "", babtec: Boolean(entry.babtec), note: entry.note ?? "", files: entry.files ?? [],
      late: req === "V" && received !== "yes" && Boolean(entry.due) && entry.due < date,
    };
  });
}

function check(ok, text, tab) {
  return { ok: Boolean(ok), text, tab };
}

/** Prüfpunkt 1: Ist der Auftrag der Technik vollständig? */
export function gate1Checks(sample, summary) {
  const invalid = summary.features.filter(item => item.row.error && !item.row.attributive).length;
  const noGauge = summary.specialFeatures.filter(item => !item.row.gauge?.trim()).length;
  return [
    check(sample.meta.part.trim() && sample.meta.description.trim(), "Teilenummer und Bezeichnung", "auftrag"),
    check(sample.meta.drawing.trim() && sample.meta.revision.trim(), "Zeichnungsnummer und Index", "auftrag"),
    check(sample.drawing?.hash, "Zeichnung als PDF hinterlegt", "zeichnung"),
    check(summary.features.length, `Merkmale auf der Zeichnung gestempelt (${summary.features.length})`, "zeichnung"),
    check(summary.features.length && !invalid, invalid ? `${invalid} Merkmal(e) ohne gültige Toleranz` : "Alle Merkmale mit gültiger Toleranz", "zeichnung"),
    check(!noGauge, noGauge ? `${noGauge} besondere(s) Merkmal(e) ohne Prüfmittel` : "Besondere Merkmale mit Prüfmittel", "zeichnung"),
    check(sample.info.supplier.trim(), "Lieferant angegeben", "auftrag"),
    check(sample.info.customer.trim(), "Kunde / Freigabestelle angegeben", "auftrag"),
    check(summary.required.length, `Nachweisanforderung festgelegt (${summary.required.length} vorzulegen)`, "nachweise"),
    check(sample.info.sampleDue, "Liefertermin der Muster", "auftrag"),
    check(!summary.openFindings.length, summary.openFindings.length ? `${summary.openFindings.length} Klärungspunkt(e) offen` : "Klärungspunkte erledigt", "auftrag"),
  ];
}

/** Prüfpunkt 2: Ist die Lieferung vollständig? */
export function gate2Checks(sample, summary) {
  const delivered = Number.parseInt(sample.flow.delivery.quantity, 10) || 0;
  return [
    check(delivered >= summary.quantity, `Muster geliefert (${delivered} von ${summary.quantity})`, "ablauf"),
    ...summary.required.filter(item => item.key !== "samples").map(item => check(item.received === "yes", item.label, "nachweise")),
  ];
}

/** Vor der Vorlage beim Kunden: geprüft, bewertet, in Babtec angelegt. */
export function inspectionChecks(sample, summary) {
  const open = summary.features.filter(item => item.result === "open").length;
  const unrated = summary.required.filter(item => item.received === "yes" && !item.result).length;
  const notInBabtec = summary.required.filter(item => item.received === "yes" && !item.babtec).length;
  return [
    check(summary.features.length && !open, open ? `${open} Merkmal(e) nicht vollständig gemessen` : "Alle Merkmale gemessen", "messwerte"),
    check(!unrated, unrated ? `${unrated} Nachweis(e) noch nicht bewertet` : "Alle vorgelegten Nachweise bewertet", "nachweise"),
    check(!notInBabtec, notInBabtec ? `${notInBabtec} Nachweis(e) noch nicht in Babtec angelegt` : "Nachweise in Babtec angelegt", "nachweise"),
  ];
}

function stageOf(sample) {
  const flow = sample.flow;
  const last = flow.submissions.at(-1);
  if (flow.release.date) return "done";
  if (last && (last.decision === "approved" || last.decision === "conditional")) return "release";
  if (last && !last.decision) return "decision";
  if (flow.gate2.date) return "inspection";
  if (flow.delivery.date) return "gate2";
  if (flow.order.date) return "delivery";
  if (flow.gate1.date) return "order";
  if (flow.requested) return "gate1";
  return "request";
}

export function summarize(sample, now = new Date()) {
  const date = today(now);
  const quantity = targetQuantity(sample);
  const rows = characteristicRows(sample.features);
  const features = rows.map(row => ({ row, ...featureResult(row, quantity), stats: featureStatistics(row) }));
  const failed = features.filter(item => item.result === "fail");
  const passed = features.filter(item => item.result === "pass");
  const specialFeatures = features.filter(item => item.row.special);
  const evidence = evidenceList(sample, now);
  const required = evidence.filter(item => item.req === "V");
  const missing = required.filter(item => item.received !== "yes");
  const failedEvidence = evidence.filter(item => item.result === "nok");
  const openFindings = sample.findings.filter(item => item.status !== "done");
  const stageKey = stageOf(sample);
  const stageIndex = stageKey === "done" ? stages.length : stages.findIndex(item => item.key === stageKey);
  const stage = stages[stageIndex] ?? { key: "done", lane: "QS", title: "Serie freigegeben", sub: "" };
  const last = sample.flow.submissions.at(-1);
  const closed = stageKey === "done";
  let overdue = "";
  if (!closed) {
    if (stageKey === "delivery" && sample.info.sampleDue && sample.info.sampleDue < date) overdue = "Muster überfällig";
    else if (stageKey === "decision" && last?.responseDue && last.responseDue < date) overdue = "Rückmeldung überfällig";
    else if (sample.info.dueDate && sample.info.dueDate < date) overdue = "Freigabetermin überschritten";
  }
  let status;
  if (closed) status = { key: "done", label: "Serie freigegeben", tone: "ok" };
  else if (stageKey === "inspection" && last?.decision === "rejected") status = { key: stageKey, label: "Nicht erteilt – erneut vorlegen", tone: "danger" };
  else status = { key: stageKey, label: `${stage.title} · ${stage.lane}`, tone: lanes[stage.lane].tone };
  const summary = {
    quantity, rows, features, failed, passed, specialFeatures, evidence, required, missing, failedEvidence, openFindings,
    stage: { ...stage, key: stageKey }, stageIndex, lastSubmission: last, closed, overdue: Boolean(overdue), overdueText: overdue, status,
    progress: Math.round(stageIndex / stages.length * 100),
  };
  return summary;
}

export function newFinding(overrides = {}) {
  return { id: newId(), title: "", feature: null, description: "", action: "", owner: "Technik", due: "", status: "open", ...overrides };
}

export function featureFindingTitle(row) {
  return `Merkmal ${row.number}: ${featureName(row)} ${row.attributive ? "" : row.dimension ?? ""}`.trim();
}

/** Copy for a follow-up sampling: order data, characteristics and requirements without results. */
export function resampleFrom(sample, samples, now = new Date()) {
  return createSample(samples, {
    meta: { ...sample.meta },
    info: { ...sample.info, reason: "resample", babtecNo: "", sampleDue: "", dueDate: "", notes: "" },
    features: sample.features.map(feature => ({ ...feature, readings: "" })),
    evidence: Object.fromEntries(Object.entries(sample.evidence).map(([key, entry]) => [key, { req: entry.req, owner: entry.owner }])),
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

export function procedureLabel(info) {
  const procedure = procedures[info.standard] ?? procedures.vda;
  return `${procedure.short} · ${procedure.levels.find(([key]) => key === info.level)?.[1] ?? ""}`;
}

function log(sample, stage, text, by = "", now = new Date()) {
  sample.flow.events.push({ at: now.toISOString(), stage, text, by });
}

/**
 * Führt einen Schritt im Ablauf aus und protokolliert ihn. Wirft einen Fehler, wenn die Aktion im aktuellen Schritt nicht passt.
 * payload: Felder der jeweiligen Aktion (Datum, Name, Bemerkung …).
 */
export function advance(sample, action, payload = {}, now = new Date()) {
  const flow = sample.flow;
  const stage = summarize(sample, now).stage.key;
  const date = payload.date || today(now);
  const by = payload.by ?? "";
  const note = payload.note?.trim() ?? "";
  const expect = key => {
    if (stage !== key) throw new Error("Dieser Schritt ist im aktuellen Stand nicht möglich.");
  };
  switch (action) {
    case "request":
      expect("request");
      flow.requested = date;
      log(sample, "request", "Auftrag zur Prüfung an QS übergeben.", by, now);
      break;
    case "gate1-pass":
      expect("gate1");
      flow.gate1 = { date, by, note };
      log(sample, "gate1", `Prüfpunkt 1: Auftrag vollständig.${note ? ` ${note}` : ""}`, by, now);
      break;
    case "gate1-fail":
      expect("gate1");
      if (!note) throw new Error("Bitte angeben, was im Auftrag fehlt.");
      flow.requested = "";
      log(sample, "gate1", `Prüfpunkt 1: Auftrag unvollständig, zurück an Technik. ${note}`, by, now);
      break;
    case "order":
      expect("order");
      flow.order = { date, number: payload.number?.trim() ?? "", note };
      log(sample, "order", `Muster bestellt${flow.order.number ? ` (${flow.order.number})` : ""}.`, by, now);
      break;
    case "delivery":
      expect("delivery");
      flow.delivery = { date, quantity: String(payload.quantity ?? ""), note };
      log(sample, "delivery", `Muster eingegangen (${flow.delivery.quantity || 0} Stück).${note ? ` ${note}` : ""}`, by, now);
      break;
    case "gate2-pass":
      expect("gate2");
      flow.gate2 = { date, by, note };
      log(sample, "gate2", `Prüfpunkt 2: Lieferung vollständig.${note ? ` ${note}` : ""}`, by, now);
      break;
    case "gate2-fail":
      expect("gate2");
      if (!note) throw new Error("Bitte angeben, was nachgefordert wird.");
      flow.delivery = { ...flow.delivery, date: "" };
      if (payload.due) sample.info.sampleDue = payload.due;
      log(sample, "gate2", `Prüfpunkt 2: Lieferung unvollständig, Nachforderung an Lieferant${payload.due ? ` bis ${formatDate(payload.due)}` : ""}. ${note}`, by, now);
      break;
    case "submit":
      expect("inspection");
      if (!payload.responseDue) throw new Error("Bitte einen Rückmeldetermin nennen.");
      flow.submissions.push({ date, to: payload.to?.trim() ?? "", responseDue: payload.responseDue, by, note, decision: "", decisionDate: "", decidedBy: "", conditions: "" });
      log(sample, "inspection", `Zur Freigabe vorgelegt${payload.to ? ` bei ${payload.to}` : ""}, Rückmeldung bis ${formatDate(payload.responseDue)}.`, by, now);
      break;
    case "decide": {
      expect("decision");
      if (!decisions[payload.result]) throw new Error("Bitte die Entscheidung auswählen.");
      if (payload.result !== "approved" && !note) throw new Error("Bitte Auflagen bzw. Begründung angeben.");
      const last = flow.submissions.at(-1);
      Object.assign(last, { decision: payload.result, decisionDate: date, decidedBy: by, conditions: note });
      log(sample, "decision", `${decisions[payload.result].label}${by ? ` (${by})` : ""}.${note ? ` ${note}` : ""}`, by, now);
      break;
    }
    case "release":
      expect("release");
      flow.release = { date, by, planInBabtec: Boolean(payload.planInBabtec) };
      log(sample, "release", "Serie freigegeben.", by, now);
      break;
    case "back":
      stepBack(sample, stage);
      log(sample, stage === "done" ? "release" : stage, "Schritt zurückgenommen.", by, now);
      break;
    default:
      throw new Error(`Unbekannte Aktion: ${action}`);
  }
  return sample;
}

function stepBack(sample, stage) {
  const flow = sample.flow;
  const last = flow.submissions.at(-1);
  const undo = {
    gate1: () => { flow.requested = ""; },
    order: () => { flow.gate1 = { date: "", by: "", note: "" }; },
    delivery: () => { flow.order = { ...flow.order, date: "" }; },
    gate2: () => { flow.delivery = { ...flow.delivery, date: "" }; },
    inspection: () => {
      if (last?.decision === "rejected") Object.assign(last, { decision: "", decisionDate: "", decidedBy: "", conditions: "" });
      else flow.gate2 = { date: "", by: "", note: "" };
    },
    decision: () => { flow.submissions.pop(); },
    release: () => { Object.assign(last, { decision: "", decisionDate: "", decidedBy: "", conditions: "" }); },
    done: () => { flow.release = { ...flow.release, date: "" }; },
  }[stage];
  if (!undo) throw new Error("Hier gibt es keinen vorherigen Schritt.");
  undo();
}

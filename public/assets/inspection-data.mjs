import { parseValue, scale } from "./tolerance.mjs";
import { compareClasses, standards } from "./tolerance-standards.mjs";

const number = String.raw`(?:\d+(?:[.,]\d{1,6})?|[.,]\d{1,6})`;
const prefix = String.raw`([⌀Øø∅R]?)\s*`;
const signed = String.raw`([+-])\s*(${number})`;
const plusMinus = String.raw`(?:±|\+\s*(?:/\s*)?[-−–])`;
const degree = String.raw`\s*°?`;
const dimensionPattern = new RegExp(
  `^${prefix}(${number})(?:\\s*${plusMinus}\\s*(${number})|\\s*${signed}(?:\\s*/?\\s*${signed})?)?\\s*(mm|°)?$`, "i",
);
const detectionPattern = new RegExp(
  `(?<![\\p{L}\\d.,+−-])(?:[⌀Øø∅R]\\s*)?${number}${degree}\\s*(?:${plusMinus}\\s*${number}${degree}|[+−-]\\s*${number}${degree}(?:\\s*/?\\s*[+−-]\\s*${number}${degree})?)(?:\\s*mm)?(?![\\p{L}\\d.,°])`, "giu",
);

export const featureTypes = {
  dimension: { label: "Maß", unit: "mm" },
  distance: { label: "Abstand", unit: "mm", quantity: 200 },
  diameter: { label: "Durchmesser", unit: "mm", quantity: 202 },
  angle: { label: "Winkel", unit: "°", quantity: 203 },
  radius: { label: "Radius", unit: "mm", quantity: 201 },
  attribute: { label: "Merkmal (attributiv)", name: "Merkmal", attributive: true },
  material: { label: "Materialangabe (attributiv)", name: "Materialangabe", attributive: true },
};
export const maxStampNumber = 9999;

export function inferFeatureType(dimension = "") {
  if (/^\s*[⌀Øø∅]/.test(dimension)) return "diameter";
  if (/^\s*R/i.test(dimension)) return "radius";
  if (dimension.includes("°")) return "angle";
  return "dimension";
}

export function featureType(feature) {
  return Object.hasOwn(featureTypes, feature.type) ? featureTypes[feature.type] : featureTypes[inferFeatureType(feature.dimension)];
}

export function featureName(feature) {
  const type = featureType(feature);
  return feature.label?.trim() || type.name || type.label;
}

export function nextStampNumber(features) {
  const used = new Set(features.map(feature => feature.number));
  for (let number = 1; number <= maxStampNumber; number++) {
    if (!used.has(number)) return number;
  }
  return null;
}

export function parseDrawingDimension(text = "", defaultUnit = "mm") {
  let clean = text.trim().replace(/[−–]/g, "-");
  if (!clean) return { error: "Zeichnungsmaß fehlt." };
  const angle = clean.includes("°");
  if (angle) clean = clean.replace(/(?<=\d)\s*°(?=\s*(?:[+\-/±]|$))/g, "");
  const match = dimensionPattern.exec(clean);
  if (!match) return { error: "Maß z. B. als 30±0,7, 30+0,7, 30−0,7 oder 30+0,2/−0,1 eingeben." };
  const [, symbol, base, symmetric, sign1, value1, sign2, value2, explicitUnit] = match;
  if (angle && explicitUnit) return { error: "Nur eine Maßeinheit verwenden." };
  const unit = angle ? "°" : explicitUnit?.toLowerCase() ?? defaultUnit;
  const nominal = parseValue(base).units;
  if (nominal === undefined) return { error: "Das Nennmaß ist zu groß." };
  if (!symmetric && !value1) return { nominal, symbol, unit: unit.toLowerCase() };
  const allowances = symmetric ? [`-${symmetric}`, symmetric] : [sign1 + value1, value2 ? sign2 + value2 : "0"];
  const values = allowances.map(value => parseValue(value).units);
  if (values.includes(undefined)) return { error: "Der Toleranzbetrag ist zu groß." };
  return {
    nominal, symbol, unit: unit.toLowerCase(),
    minimum: nominal + Math.min(...values), maximum: nominal + Math.max(...values),
  };
}

export function evaluateCharacteristic(feature) {
  const type = featureType(feature);
  if (type.attributive) return { attributive: true };
  const parsed = parseDrawingDimension(feature.dimension, type.unit);
  if (parsed.error) return parsed;
  if (type.unit !== parsed.unit) return { ...parsed, error: "Die Einheit passt nicht zur Merkmalsart." };
  const standard = Object.hasOwn(standards, feature.standard) ? standards[feature.standard] : undefined;
  if (!feature.standard || !standard) {
    if (parsed.minimum === undefined) {
      const manualOnly = Object.keys(standards).length === 0;
      return { ...parsed, error: manualOnly ? "Abmaße aus der Zeichnung ergänzen." : "Abmaße ergänzen oder eine Norm und Klasse wählen." };
    }
    if (parsed.minimum < 0) return { ...parsed, error: "Die Untergrenze liegt unter null." };
    return parsed;
  }
  if (parsed.minimum !== undefined) return { ...parsed, error: "Für die Normauswahl nur das Nennmaß eingeben." };
  if (parsed.unit !== "mm" || feature.type === "radius" || /^r$/i.test(parsed.symbol)) {
    return { ...parsed, error: "Diese Normtabellen gelten für lineare Maße ohne Radien und Winkel." };
  }
  if (!Object.hasOwn(standard.variants, feature.category)) {
    return { ...parsed, error: "Maßkategorie auswählen." };
  }
  const result = compareClasses(feature.standard, feature.category, String(parsed.nominal / scale), feature.context);
  if (result.error) return { ...parsed, error: result.error };
  if (!result.rows) return { ...parsed, error: "Die Norm benötigt ein positives Nennmaß." };
  const row = result.rows.find(item => item.label === feature.grade);
  if (!row) return { ...parsed, error: "Toleranzklasse auswählen." };
  if (row.minimum === undefined) return { ...parsed, error: "Für diese Klasse gibt es in diesem Maßbereich keinen Tabellenwert." };
  if (row.minimum < 0) return { ...parsed, error: "Die berechnete Untergrenze liegt unter null." };
  return { ...parsed, minimum: row.minimum, maximum: row.maximum };
}

export function characteristicRows(features) {
  return [...features].sort((left, right) => left.number - right.number).map(feature => {
    const evaluation = evaluateCharacteristic(feature);
    const measurements = measurementSeries(feature, evaluation);
    return { ...feature, ...evaluation, measurements };
  });
}

export function measurementSeries(feature, evaluation = evaluateCharacteristic(feature)) {
  const cells = (feature.readings ?? "").split(/\r\n?|\n|[;\t]/);
  while (cells.length && cells.at(-1).trim() === "") cells.pop();
  const type = featureType(feature);
  return cells.map((cell, index) => {
    const raw = cell.trim();
    const sample = index + 1;
    if (!raw) return { sample, raw, status: "missing" };
    if (type.attributive) {
      const word = raw.toLowerCase().replace(/[.\s]/g, "");
      if (["io", "ok", "0"].includes(word)) return { sample, raw, status: "pass" };
      if (["nio", "nok", "1"].includes(word)) return { sample, raw, status: "fail" };
      return { sample, raw, status: "invalid" };
    }
    const unit = type.unit;
    const value = raw.replace(unit === "°" ? /\s*°$/ : /\s*mm$/i, "").replace(/^–/, "-");
    const units = parseValue(value).units;
    if (units === undefined) return { sample, raw, status: "invalid" };
    const status = evaluation.error ? "pending"
      : units >= evaluation.minimum && units <= evaluation.maximum ? "pass" : "fail";
    return { sample, raw, units, status };
  });
}

export const measurementLabels = {
  pass: "i.O.", fail: "n.i.O.", invalid: "Ungültig", missing: "Fehlt", pending: "Offen",
};

export function exportBaseName(name) {
  return name.replace(/\.pdf$/i, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 110) || "Pruefplan";
}

function qText(value, length) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f¤¶]/g, " ").trim().slice(0, length);
}

function decimalPlaces(values) {
  return values.reduce((max, value) => Math.max(max, String(value / scale).split(".")[1]?.length ?? 0), 0);
}

function validateQdasRows(rows, includeMeasurements) {
  if (!rows.length || rows.some(row => row.error || (!row.attributive && (row.minimum === undefined || row.maximum === undefined)))) {
    throw new Error("Für Q-DAS benötigen alle variablen Merkmale ein gültiges Maß mit Unter- und Obergrenze.");
  }
  if (!includeMeasurements) return 0;
  const sampleCount = Math.max(...rows.map(row => row.measurements.length));
  if (!sampleCount) throw new Error("Für DFQ zuerst Messwerte eingeben.");
  for (const row of rows) {
    const invalid = row.measurements.find(value => value.status === "invalid" || value.status === "missing");
    if (invalid) throw new Error(`Stempel ${row.number}, Prüfling ${invalid.sample}: Ergebnis ergänzen oder korrigieren.`);
  }
  const shorter = rows.find(row => row.measurements.length !== sampleCount);
  if (shorter) {
    throw new Error(`Stempel ${shorter.number}: Für DFQ fehlen Ergebnisse ab Prüfling ${shorter.measurements.length + 1}.`);
  }
  return sampleCount;
}

export function qdasPlan(meta, rows, { includeMeasurements = false } = {}) {
  const part = qText(meta.part, 40);
  const description = qText(meta.description, 80);
  if (!part || !description) throw new Error("Für Q-DAS sind Teilenummer und Teilebezeichnung erforderlich.");
  const sampleCount = validateQdasRows(rows, includeMeasurements);
  const lines = [`K0100 ${rows.length}`, `K1001 ${part}`, `K1002 ${description}`];
  const optional = [["K1041", meta.drawing, 30], ["K1042", meta.revision, 20]];
  for (const [key, value, length] of optional) {
    const safe = qText(value, length);
    if (safe) lines.push(`${key} ${safe}`);
  }
  rows.forEach((row, index) => {
    const suffix = index + 1;
    const type = featureType(row);
    lines.push(
      `K2001/${suffix} ${row.number}`,
      `K2002/${suffix} ${qText(featureName(row), 80)}`,
      `K2004/${suffix} ${row.attributive ? 1 : 0}`,
    );
    if (row.attributive) {
      const specification = qText(row.specification, 255);
      if (specification) lines.push(`K2900/${suffix} ${specification}`);
      lines.push(`K8500/${suffix} 1`, `K8501/${suffix} 0`, `K8503/${suffix} 2`);
      return;
    }
    const measures = includeMeasurements ? row.measurements.map(value => value.units) : [];
    if (type.quantity) lines.push(`K2009/${suffix} ${type.quantity}`);
    lines.push(
      `K2022/${suffix} ${decimalPlaces([row.nominal, row.minimum, row.maximum, ...measures])}`,
      `K2101/${suffix} ${row.nominal / scale}`,
      `K2110/${suffix} ${row.minimum / scale}`,
      `K2111/${suffix} ${row.maximum / scale}`,
      `K2142/${suffix} ${row.unit}`,
    );
  });
  for (let sample = 0; sample < sampleCount; sample++) {
    rows.forEach((row, index) => {
      const suffix = index + 1;
      const result = row.measurements[sample];
      if (row.attributive) lines.push(`K0020/${suffix} 1000`, `K0021/${suffix} ${result.status === "fail" ? 1 : 0}`);
      else lines.push(`K0001/${suffix} ${result.units / scale}`);
    });
    lines.push("K0002/0 0");
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * Q-DAS-Datei (.dfq) mit Messreihen je Merkmal, z. B. für die Fähigkeitsuntersuchung.
 * series: [{ row, values: number[] }] – Werte in der Einheit des Merkmals; die Reihen dürfen unterschiedlich lang sein.
 */
export function qdasSeries(meta, series) {
  const part = qText(meta.part, 40);
  const description = qText(meta.description, 80);
  if (!part || !description) throw new Error("Für Q-DAS sind Teilenummer und Teilebezeichnung erforderlich.");
  if (!series.length) throw new Error("Für Q-DAS zuerst Messreihen erfassen.");
  const invalid = series.find(({ row }) => row.attributive || row.error || row.minimum === undefined || row.maximum === undefined);
  if (invalid) throw new Error(`Merkmal ${invalid.row.number}: Für Q-DAS ist ein gültiges Maß mit Unter- und Obergrenze nötig.`);
  const lines = [`K0100 ${series.length}`, `K1001 ${part}`, `K1002 ${description}`];
  for (const [key, value, length] of [["K1041", meta.drawing, 30], ["K1042", meta.revision, 20]]) {
    const safe = qText(value, length);
    if (safe) lines.push(`${key} ${safe}`);
  }
  series.forEach(({ row, values }, index) => {
    const suffix = index + 1;
    const type = featureType(row);
    const digits = Math.max(decimalPlaces([row.nominal, row.minimum, row.maximum]),
      ...values.map(value => String(value).split(".")[1]?.length ?? 0));
    lines.push(`K2001/${suffix} ${row.number}`, `K2002/${suffix} ${qText(featureName(row), 80)}`, `K2004/${suffix} 0`);
    if (type.quantity) lines.push(`K2009/${suffix} ${type.quantity}`);
    lines.push(`K2022/${suffix} ${Math.min(digits, 8)}`, `K2101/${suffix} ${row.nominal / scale}`, `K2110/${suffix} ${row.minimum / scale}`,
      `K2111/${suffix} ${row.maximum / scale}`, `K2142/${suffix} ${row.unit}`);
  });
  series.forEach(({ values }, index) => {
    for (const value of values) lines.push(`K0001/${index + 1} ${value}`);
  });
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function candidateAt(item, text, offset, view) {
  const [a, b, , , x, y] = item.transform;
  const angle = Math.atan2(b, a);
  const distance = item.width * offset / Math.max(1, item.str.length);
  const textX = x + distance * Math.cos(angle);
  const textY = y + distance * Math.sin(angle);
  const [left, top] = view.convertToViewportPoint(textX, textY);
  const stampX = Math.min(view.width - 1, Math.max(1, left - 15));
  const stampY = Math.min(view.height - 1, Math.max(1, top - 9));
  const [pdfX, pdfY] = view.convertToPdfPoint(stampX, stampY);
  return { dimension: text.trim(), x: pdfX, y: pdfY };
}

export function drawingSuggestions(items, view) {
  const candidates = [];
  const tokens = items.filter(item => item.str?.trim() && item.transform);
  for (let index = 0; index < tokens.length; index++) {
    const item = tokens[index];
    for (const match of item.str.matchAll(detectionPattern)) {
      // Exclude dates, standard numbers and article IDs made up of hyphenated integers.
      if (/^\d+(?:\s*[-−]\s*\d+){1,2}$/.test(match[0])) continue;
      const parsed = parseDrawingDimension(match[0]);
      if (!parsed.error && parsed.minimum !== undefined && parsed.minimum >= 0) {
        candidates.push(candidateAt(item, match[0], match.index, view));
      }
    }
    // CAD exports often write the nominal value and the deviations as separate text runs.
    const nominal = parseDrawingDimension(item.str);
    if (nominal.error || nominal.minimum !== undefined) continue;
    const [a, b, , , x, y] = item.transform;
    const angle = Math.atan2(b, a);
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const height = item.height || Math.hypot(a, b);
    const nearby = tokens.slice(index + 1, index + 5).filter(next => {
      const dx = next.transform[4] - x;
      const dy = next.transform[5] - y;
      const along = dx * cosine + dy * sine;
      const across = dy * cosine - dx * sine;
      return along >= item.width - height * 0.3 && along <= item.width + height * 1.5 && Math.abs(across) <= height
        && /^[+±−-]/.test(next.str.trim());
    });
    if (!nearby.length) continue;
    const first = nearby[0].str.trim();
    const second = /^[+−-]\s*[\d.,]+$/.test(first) && /^[+−-]\s*[\d.,]+$/.test(nearby[1]?.str.trim() ?? "")
      ? nearby[1].str.trim() : "";
    const text = `${item.str.trim()}${first}${second ? `/${second}` : ""}`;
    const parsed = parseDrawingDimension(text);
    if (!parsed.error && parsed.minimum !== undefined && parsed.minimum >= 0) candidates.push(candidateAt(item, text, 0, view));
  }
  return candidates.filter((item, index) => candidates.findIndex(other =>
    other.dimension === item.dimension && Math.hypot(other.x - item.x, other.y - item.y) < 3,
  ) === index).slice(0, 250);
}

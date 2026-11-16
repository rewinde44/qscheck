export const scale = 1_000_000;
const format = new Intl.NumberFormat("de-DE", {
  maximumFractionDigits: 6,
  useGrouping: false,
});

export function formatMillimeters(units) {
  return format.format(units / scale);
}

export const modes = {
  symmetric: { label: "Symmetrisch (±)", fields: ["nominal", "tolerance"] },
  deviations: { label: "Unteres und oberes Abmaß", fields: ["nominal", "lower", "upper"] },
  limits: { label: "Grenzmaße direkt eingeben", fields: ["minimum", "maximum"] },
};

export const fields = {
  nominal: { label: "Nennmaß", example: "20,00" },
  tolerance: { label: "Toleranzbetrag ±", example: "0,20" },
  lower: { label: "Unteres Abmaß", example: "−0,10" },
  upper: { label: "Oberes Abmaß", example: "+0,20" },
  minimum: { label: "Unteres Grenzmaß", example: "19,90" },
  maximum: { label: "Oberes Grenzmaß", example: "20,20" },
  measured: { label: "Messwert (optional)", example: "20,05" },
};

export function parseValue(value = "") {
  const input = value.trim().replace(/^−/, "-");
  if (input === "") return { missing: true };
  if (!/^[+-]?(?:\d+(?:[.,]\d{1,6})?|[.,]\d{1,6})$/.test(input)) {
    return { error: "Gib eine Zahl mit bis zu sechs Nachkommastellen ein, ohne Tausendertrennzeichen." };
  }
  const [whole, fraction = ""] = input.replace(/^[+-]/, "").split(/[.,]/);
  const units = Number(whole) * scale + Number(fraction.padEnd(6, "0"));
  if (units > 1_000_000 * scale) return { error: "Der eingegebene Betrag darf höchstens 1 000 000 mm sein." };
  return { units: input.startsWith("-") ? -units : units };
}

function parseField(key, values) {
  const parsed = parseValue(values[key]);
  if (parsed.error || parsed.missing) return parsed;
  if (key === "nominal" && parsed.units <= 0) return { error: "Das Nennmaß muss größer als null sein." };
  if (key !== "lower" && key !== "upper" && parsed.units < 0) {
    return { error: "Dieser Wert muss null oder größer sein." };
  }
  return parsed;
}

export function calculateTolerance(mode, values) {
  const numbers = {};
  const errors = {};
  const required = modes[mode].fields;
  for (const key of [...required, "measured"]) {
    const parsed = parseField(key, values);
    if (parsed.error) errors[key] = parsed.error;
    if (!parsed.missing && !parsed.error) numbers[key] = parsed.units;
  }
  if (required.some(key => numbers[key] === undefined)) return { errors };

  let { minimum, maximum } = numbers;
  if (mode === "symmetric") {
    minimum = numbers.nominal - numbers.tolerance;
    maximum = numbers.nominal + numbers.tolerance;
  } else if (mode === "deviations") {
    minimum = numbers.nominal + numbers.lower;
    maximum = numbers.nominal + numbers.upper;
  }
  if (minimum < 0) {
    errors[mode === "symmetric" ? "tolerance" : "lower"] = "Das untere Grenzmaß darf nicht negativ sein.";
  }
  if (minimum > maximum) {
    const key = mode === "limits" ? "maximum" : "upper";
    errors[key] = "Die obere Grenze muss mindestens so groß wie die untere Grenze sein.";
  }
  if (required.some(key => errors[key])) return { errors };

  const { measured } = numbers;
  let position = null;
  if (measured !== undefined) {
    if (measured < minimum) position = "below";
    else if (measured > maximum) position = "above";
    else position = "within";
  }
  return { errors, result: { minimum, maximum, width: maximum - minimum, measured, position } };
}

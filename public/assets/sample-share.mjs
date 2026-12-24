// Austauschdatei für eine einzelne Bemusterung: QS und Technik geben den Stand samt Zeichnung und
// Nachweisen per Datei weiter (z. B. per E-Mail oder Netzlaufwerk), da jede Person nur im eigenen Browser speichert.
import { normalizeSample, samplePrefix } from "./sample-data.mjs";

export const shareFormat = "qs-check-bemusterung";
const base64 = /^[A-Za-z0-9+/]*={0,2}$/;
const fileSuffix = /^(drawing|att:[A-Za-z0-9]{1,40})$/;

/** files: [{ key, name, type, base64 }] with keys of this sample in the local file store. */
export function packSample(sample, files = [], now = new Date()) {
  const prefix = `${samplePrefix}${sample.id}:`;
  return {
    format: shareFormat,
    version: 1,
    exportedAt: now.toISOString(),
    sample,
    files: files.filter(file => file.key.startsWith(prefix))
      .map(file => ({ ref: file.key.slice(prefix.length), name: file.name, type: file.type, base64: file.base64 })),
  };
}

/** Validates a shared file and returns the sample with file keys for this browser. */
export function unpackSample(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Die Datei ist keine gültige QS-Check-Bemusterung.");
  }
  if (parsed?.format !== shareFormat || parsed.version !== 1) {
    throw new Error(parsed?.format === "qs-check-backup"
      ? "Das ist eine vollständige Sicherung. Bitte unter „Daten & Datenschutz“ importieren."
      : "Die Datei ist keine QS-Check-Bemusterung.");
  }
  const raw = parsed.sample;
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !/^[A-Za-z0-9]{6,40}$/.test(raw.id)) {
    throw new Error("Die Bemusterung in der Datei ist unvollständig.");
  }
  const files = Array.isArray(parsed.files) ? parsed.files : [];
  if (!files.every(file => file && fileSuffix.test(file.ref ?? "") && typeof file.base64 === "string" && base64.test(file.base64))) {
    throw new Error("Die Datei enthält beschädigte Anhänge.");
  }
  const sample = normalizeSample(raw);
  return {
    sample,
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : null,
    files: files.map(file => ({ key: `${samplePrefix}${sample.id}:${file.ref}`, name: String(file.name ?? ""), type: String(file.type ?? ""), base64: file.base64 })),
  };
}

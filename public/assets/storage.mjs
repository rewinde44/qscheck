const prefix = "qs-check:v1:";
export const backupFormat = "qs-check-backup";

// Separate records let modules share context without overwriting each other's drafts.
export function createStore(getStorage = () => globalThis.localStorage) {
  const cache = new Map();
  let available = false;
  try {
    available = Boolean(getStorage());
  } catch {
    // The same session can still calculate with an in-memory draft.
  }

  function ownKeys(storage) {
    const keys = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys;
  }

  return {
    get available() { return available; },
    read(key) {
      if (cache.has(key)) return cache.get(key);
      try {
        const raw = getStorage().getItem(prefix + key);
        return raw === null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    write(key, value) {
      try {
        getStorage().setItem(prefix + key, JSON.stringify(value));
        cache.delete(key);
        available = true;
      } catch {
        cache.set(key, value);
        available = false;
      }
      return available;
    },
    remove(key) {
      cache.delete(key);
      try {
        getStorage().removeItem(prefix + key);
      } catch {
        // Nothing stored to remove.
      }
    },
    /** All records whose key starts with the given text, as [key, value] pairs. */
    list(start) {
      return Object.entries(this.snapshot()).filter(([key]) => key.startsWith(start));
    },
    /** Number of records and their approximate size in bytes (UTF-16). */
    usage() {
      try {
        const storage = getStorage();
        const keys = ownKeys(storage);
        const bytes = keys.reduce((sum, key) => sum + 2 * (key.length + (storage.getItem(key)?.length ?? 0)), 0);
        return { records: keys.length, bytes };
      } catch {
        return { records: cache.size, bytes: 0 };
      }
    },
    /** All QS-Check records as plain JSON values, keyed without the storage prefix. */
    snapshot() {
      const data = {};
      try {
        const storage = getStorage();
        for (const key of ownKeys(storage).sort()) {
          try {
            data[key.slice(prefix.length)] = JSON.parse(storage.getItem(key));
          } catch {
            // Damaged records are left out of the backup.
          }
        }
      } catch {
        // Fall through to the in-memory drafts.
      }
      for (const [key, value] of cache) data[key] = value;
      return data;
    },
    /** Replaces all QS-Check records with the given snapshot. Returns false if storage failed. */
    restore(data) {
      if (!this.clear()) return false;
      let ok = true;
      for (const [key, value] of Object.entries(data)) ok = this.write(key, value) && ok;
      return ok;
    },
    clear() {
      cache.clear();
      try {
        const storage = getStorage();
        for (const key of ownKeys(storage)) storage.removeItem(key);
        available = true;
      } catch {
        available = false;
      }
      return available;
    },
  };
}

/** files: [{ key, name, type, base64 }] from the local file store (drawings, certificates). */
export function createBackup(store, now = new Date(), files = []) {
  return { format: backupFormat, version: 2, exportedAt: now.toISOString(), data: store.snapshot(), files };
}

/** Validates an uploaded backup file and returns its records, or throws a German error message. */
export function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Die Datei ist keine gültige JSON-Datei.");
  }
  if (parsed?.format !== backupFormat || ![1, 2].includes(parsed.version)) {
    throw new Error("Die Datei ist keine QS-Check-Sicherung.");
  }
  const { data } = parsed;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Die Sicherung enthält keine Daten.");
  const valid = Object.keys(data).every(key => key.length > 0 && key.length <= 2000 && !/[\u0000-\u001f]/.test(key));
  if (!valid) throw new Error("Die Sicherung enthält ungültige Schlüssel.");
  const files = Array.isArray(parsed.files) ? parsed.files : [];
  const filesValid = files.every(file => file && typeof file.key === "string" && typeof file.base64 === "string"
    && /^[A-Za-z0-9+/]*={0,2}$/.test(file.base64));
  if (!filesValid) throw new Error("Die Sicherung enthält beschädigte Dateien.");
  return { data, files, exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : null };
}

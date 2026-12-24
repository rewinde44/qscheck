// Binary files (drawings, certificates) live in IndexedDB of this browser profile; nothing leaves the device.
const dbName = "qs-check-files";
const storeName = "files";
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error("Dieser Browser kann keine Dateien lokal speichern."));
      return;
    }
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(new Error("Der lokale Dateispeicher ist nicht verfügbar (z. B. private Sitzung)."));
    };
  });
  return opening;
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = action(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error?.name === "QuotaExceededError"
      ? new Error("Der Browser-Speicher ist voll. Entferne nicht mehr benötigte Dateien oder Bemusterungen.")
      : new Error("Die Datei konnte nicht lokal gespeichert werden."));
    transaction.onabort = transaction.onerror;
  });
}

export async function putFile(key, { name, type, data }) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  await run("readwrite", store => store.put({ name, type: type || blob.type, size: blob.size, savedAt: new Date().toISOString(), data: blob }, key));
  return { name, type: type || blob.type, size: blob.size };
}

export function getFile(key) {
  return run("readonly", store => store.get(key));
}

export function deleteFile(key) {
  return run("readwrite", store => store.delete(key));
}

export function deleteFiles(prefix) {
  return run("readwrite", store => store.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`)));
}

export async function listFiles() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const result = [];
    const transaction = db.transaction(storeName, "readonly");
    const cursor = transaction.objectStore(storeName).openCursor();
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current) return;
      result.push({ key: current.key, ...current.value });
      current.continue();
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
  });
}

export function clearFiles() {
  return run("readwrite", store => store.clear());
}

export async function fileUsage() {
  try {
    const files = await listFiles();
    return { files: files.length, bytes: files.reduce((sum, file) => sum + (file.size ?? 0), 0) };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

export async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

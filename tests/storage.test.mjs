import assert from "node:assert/strict";
import { test } from "node:test";
import { createBackup, createStore, parseBackup } from "../public/assets/storage.mjs";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    map,
  };
}

test("Sicherung enthält nur QS-Check-Einträge und lässt sich wiederherstellen", () => {
  const storage = memoryStorage({ "andere-app": "1" });
  const store = createStore(() => storage);
  store.write("extractor:draft", [{ kind: "text", title: "Notiz", text: "A" }]);
  store.write("inspection:abc", { features: [{ number: 1 }], meta: {} });
  const backup = createBackup(store, new Date("2026-12-18T10:00:00Z"));
  assert.equal(backup.exportedAt, "2026-12-18T10:00:00.000Z");
  assert.deepEqual(Object.keys(backup.data), ["extractor:draft", "inspection:abc"]);

  const { data } = parseBackup(JSON.stringify(backup));
  const target = memoryStorage({ "qs-check:v1:alt": "true", "andere-app": "2" });
  const restored = createStore(() => target);
  assert.equal(restored.restore(data), true);
  assert.equal(target.getItem("qs-check:v1:alt"), null);
  assert.equal(target.getItem("andere-app"), "2");
  assert.deepEqual(restored.read("inspection:abc"), { features: [{ number: 1 }], meta: {} });
  assert.equal(restored.usage().records, 2);
});

test("Ungültige Sicherungsdateien werden abgelehnt", () => {
  assert.throws(() => parseBackup("kein json"), /JSON/);
  assert.throws(() => parseBackup(JSON.stringify({ format: "anders", version: 1, data: {} })), /QS-Check-Sicherung/);
  assert.throws(() => parseBackup(JSON.stringify({ format: "qs-check-backup", version: 1, data: [] })), /keine Daten/);
  assert.throws(() => parseBackup(JSON.stringify({ format: "qs-check-backup", version: 1, data: { "": 1 } })), /ungültige/);
});

test("Ohne Browser-Speicher bleiben Entwürfe im Arbeitsspeicher", () => {
  const store = createStore(() => { throw new Error("gesperrt"); });
  assert.equal(store.write("tolerance:comparison", { nominal: "25" }), false);
  assert.deepEqual(store.read("tolerance:comparison"), { nominal: "25" });
  assert.deepEqual(store.snapshot(), { "tolerance:comparison": { nominal: "25" } });
});

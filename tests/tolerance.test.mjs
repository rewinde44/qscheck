import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateTolerance, formatMillimeters } from "../public/assets/tolerance.mjs";
import { createStore } from "../public/assets/storage.mjs";

test("symmetrische Grenzmaße und exakter Grenzvergleich mit Komma und Punkt", () => {
  const values = { nominal: "0,3", tolerance: "0.1" };
  const { result } = calculateTolerance("symmetric", { ...values, measured: "0,4" });
  assert.equal(formatMillimeters(result.minimum), "0,2");
  assert.equal(formatMillimeters(result.maximum), "0,4");
  assert.equal(formatMillimeters(result.width), "0,2");
  assert.equal(result.position, "within");
  assert.equal(calculateTolerance("symmetric", { ...values, measured: "0,2" }).result.position, "within");
  assert.equal(calculateTolerance("symmetric", { ...values, measured: "0,400001" }).result.position, "above");
  assert.equal(calculateTolerance("symmetric", { ...values, measured: "0,199999" }).result.position, "below");
});

test("vorzeichenbehaftete Abmaße einschließlich einseitiger Toleranzen", () => {
  const { result } = calculateTolerance("deviations", {
    nominal: "20", lower: "−0,10", upper: "+0,20", measured: "20,20",
  });
  assert.equal(formatMillimeters(result.minimum), "19,9");
  assert.equal(formatMillimeters(result.maximum), "20,2");
  assert.equal(result.position, "within");
  const sameSign = calculateTolerance("deviations", { nominal: "5", lower: "-2", upper: "-1" });
  assert.equal(formatMillimeters(sameSign.result.maximum), "4");
});

test("direkte und identische Grenzmaße", () => {
  const { result } = calculateTolerance("limits", { minimum: "1,2", maximum: "1,2", measured: "1,2" });
  assert.equal(result.width, 0);
  assert.equal(result.position, "within");
});

test("unvollständige, negative und vertauschte Maßvorgaben blockieren die Berechnung", () => {
  const cases = [
    ["symmetric", { nominal: "20" }, null],
    ["symmetric", { nominal: "0", tolerance: "0,1" }, "nominal"],
    ["symmetric", { nominal: "1", tolerance: "-0,1" }, "tolerance"],
    ["symmetric", { nominal: "1", tolerance: "2" }, "tolerance"],
    ["deviations", { nominal: "20", lower: "+0,2", upper: "−0,1" }, "upper"],
    ["limits", { minimum: "12", maximum: "10" }, "maximum"],
    ["limits", { minimum: "1.234,56", maximum: "1235" }, "minimum"],
    ["limits", { minimum: "0,1234567", maximum: "1" }, "minimum"],
  ];
  for (const [mode, input, error] of cases) {
    const evaluation = calculateTolerance(mode, input);
    assert.equal(evaluation.result, undefined);
    if (error) assert.ok(evaluation.errors[error]);
  }
});

test("optionaler oder ungültiger Messwert lässt gültige Grenzmaße sichtbar", () => {
  const values = { minimum: "0", maximum: "1" };
  assert.equal(calculateTolerance("limits", values).result.position, null);
  const invalid = calculateTolerance("limits", { ...values, measured: "1e-1" });
  assert.ok(invalid.errors.measured);
  assert.equal(invalid.result.position, null);
});

test("Daten sind lokal nach Modul getrennt und Löschung betrifft nur QS-Check", () => {
  const data = new Map([["andere-app", "bleibt"]]);
  const storage = {
    get length() { return data.size; },
    key: index => [...data.keys()][index],
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const store = createStore(() => storage);
  store.write("workspace:article", { article: "ABC" });
  store.write("tolerance:test", { nominal: "12,4" });
  const reopened = createStore(() => storage);
  assert.deepEqual(reopened.read("workspace:article"), { article: "ABC" });
  assert.deepEqual(reopened.read("tolerance:test"), { nominal: "12,4" });
  assert.equal(reopened.clear(), true);
  assert.deepEqual([...data], [["andere-app", "bleibt"]]);
});

test("gesperrter Browserspeicher erlaubt Berechnungen mit einem Sitzungsentwurf", () => {
  const store = createStore(() => { throw new Error("Storage disabled"); });
  assert.equal(store.available, false);
  assert.equal(store.write("tolerance:test", { nominal: "12" }), false);
  assert.deepEqual(store.read("tolerance:test"), { nominal: "12" });
  store.clear();
  assert.equal(store.read("tolerance:test"), null);
});

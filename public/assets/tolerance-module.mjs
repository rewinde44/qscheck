import { calculateTolerance, fields, formatMillimeters, modes, parseValue, scale } from "./tolerance.mjs";
import { compareClasses, standards } from "./tolerance-standards.mjs";

const storeKey = "tolerance:comparison";
const decimalInput = 'type="text" inputmode="decimal" maxlength="24" spellcheck="false"';
const manualFields = ["tolerance", "lower", "upper", "minimum", "maximum"];

const template = `
  <section class="inner-page calculator" aria-labelledby="tolerance-title">
    <h1 id="tolerance-title">Toleranzrechner</h1>
    <form class="surface calculator-inputs" autocomplete="off">
      <div class="calculator-fields">
        <div class="field">
          <label for="nominal">Nennmaß <span class="field-hint">in mm</span></label>
          <input id="nominal" ${decimalInput} placeholder="z. B. 25" aria-describedby="calc-message">
        </div>
        <div class="field" id="standard-field">
          <label for="standard">Norm oder Vorgabe</label>
          <select id="standard"></select>
        </div>
        <div class="field" id="category-field">
          <label for="category" id="category-label">Maßkategorie</label>
          <select id="category"></select>
        </div>
        <div class="field" id="context-field" hidden>
          <label for="context" id="context-label"></label>
          <input id="context" ${decimalInput} aria-describedby="context-help calc-message">
        </div>
        ${manualFields.map(key => `
          <div class="field" id="${key}-field" hidden>
            <label for="${key}">${fields[key].label} <span class="field-hint">in mm</span></label>
            <input id="${key}" ${decimalInput} placeholder="${fields[key].example}" aria-describedby="calc-message">
          </div>`).join("")}
      </div>
      <p class="field-hint calculator-hint" id="context-help" hidden></p>
    </form>
    <section class="surface comparison" aria-labelledby="comparison-title">
      <div class="comparison-heading">
        <h2 id="comparison-title">Grenzmaße nach Klasse</h2>
        <span id="nominal-summary" class="nominal-summary" hidden></span>
      </div>
      <p id="calc-message" class="calc-message" role="status"></p>
      <table class="comparison-table" id="comparison-table" hidden>
        <thead><tr>
          <th scope="col">Klasse</th>
          <th scope="col">Untergrenze<br><span>mm</span></th>
          <th scope="col" class="chart-column">Toleranzband<span class="chart-caption">Gestrichelt: Nennmaß</span></th>
          <th scope="col">Obergrenze<br><span>mm</span></th>
        </tr></thead>
        <tbody></tbody>
      </table>
      <p class="calculator-source" id="calculator-source"></p>
    </section>
  </section>`;

function optionList(select, entries) {
  select.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
}

function valueOf(record, key) {
  return typeof record?.[key] === "string" ? record[key] : "";
}

function svgElement(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function makeBand(row, origin, radius) {
  const plot = svgElement("svg", { viewBox: "0 0 300 30", preserveAspectRatio: "none", "aria-hidden": "true" });
  const x = units => 150 + 143 * (units - origin) / radius;
  plot.append(svgElement("path", { d: "M7 15H293", class: "band-rail" }));
  if (row.minimum !== undefined) {
    const left = x(row.minimum);
    const right = x(row.maximum);
    plot.append(svgElement("path", { d: `M${left} 15H${right}`, class: "band-range" }));
    plot.append(svgElement("path", { d: `M${left} 8v14 M${right} 8v14`, class: "band-ends" }));
  }
  plot.append(svgElement("path", { d: "M150 2v26", class: "band-nominal" }));
  return plot;
}

function renderRows(body, { nominal, rows }) {
  const available = rows.filter(row => row.minimum !== undefined);
  const origin = nominal ?? (available[0].minimum + available[0].maximum) / 2;
  const radius = Math.max(1, ...available.flatMap(row => [Math.abs(row.minimum - origin), Math.abs(row.maximum - origin)]));
  body.replaceChildren(...rows.map(row => {
    const tr = document.createElement("tr");
    const label = document.createElement("th");
    label.scope = "row";
    label.textContent = row.label;
    const hint = document.createElement("span");
    hint.textContent = row.deviation === undefined && row.minimum === undefined ? "Kein Tabellenwert"
      : row.deviation === undefined ? "" : `±${formatMillimeters(row.deviation)} mm`;
    if (row.name) label.title = row.name;
    label.append(hint);
    tr.append(label);
    const left = tr.insertCell();
    left.textContent = row.minimum === undefined ? "–" : formatMillimeters(row.minimum);
    const chart = tr.insertCell();
    chart.className = "chart-column";
    chart.append(makeBand(row, origin, radius));
    const right = tr.insertCell();
    right.textContent = row.maximum === undefined ? "–" : formatMillimeters(row.maximum);
    return tr;
  }));
}

function mount(root, store) {
  root.innerHTML = template;
  const byId = id => root.querySelector(`#${id}`);
  const form = root.querySelector("form");
  const nominal = byId("nominal");
  const standard = byId("standard");
  const category = byId("category");
  const context = byId("context");
  const message = byId("calc-message");
  const table = byId("comparison-table");
  const summary = byId("nominal-summary");
  const source = byId("calculator-source");
  const saved = store.read(storeKey);
  const savedCategories = { ...saved?.categories };
  const contexts = { ...saved?.contexts };
  const selection = store.read("tolerance:selection");
  const article = valueOf(store.read("workspace:article"), "article");
  const previous = selection && store.read(`tolerance:${JSON.stringify([article, selection.product, selection.feature])}`);
  const manual = { ...previous, ...saved?.manual };
  const contextKey = () => `${standard.value}:${category.value}`;

  optionList(standard, [
    ...Object.entries(standards).map(([key, item]) => [key, item.label]),
    ["manual", "Zeichnung · Eigene Toleranz"],
  ]);
  byId("standard-field").hidden = standard.options.length === 1;
  if (saved?.standard === "manual" || Object.hasOwn(standards, saved?.standard)) standard.value = saved.standard;
  if (!savedCategories.manual && Object.hasOwn(modes, manual.mode)) savedCategories.manual = manual.mode;
  for (const key of manualFields) byId(key).value = valueOf(manual, key);
  nominal.value = standard.value === "manual" ? valueOf(manual, "nominal") : valueOf(saved, "nominal");
  let normNominal = valueOf(saved, "nominal");
  updateCategories();
  render();

  function updateCategories() {
    const isManual = standard.value === "manual";
    const choices = Object.entries(isManual ? modes : standards[standard.value].variants);
    byId("category-label").textContent = isManual ? "Angabe in der Zeichnung" : "Maßkategorie";
    byId("category-field").hidden = choices.length === 1;
    optionList(category, choices.map(([key, value]) => [key, value.label ?? key]));
    const selected = savedCategories[standard.value];
    if (choices.some(([key]) => key === selected)) category.value = selected;
    context.value = valueOf(contexts, contextKey());
  }

  function evaluateManual() {
    const mode = category.value;
    const { errors, result } = calculateTolerance(mode, { ...manual, nominal: nominal.value, measured: "" });
    const invalid = Object.keys(errors)[0];
    if (invalid) return { error: errors[invalid], field: invalid };
    if (!result) return {};
    const symmetric = mode === "symmetric";
    return {
      nominal: mode === "limits" ? undefined : parseValue(nominal.value).units,
      rows: [{ label: "Zeichnung", ...result, deviation: symmetric ? result.width / 2 : undefined }],
    };
  }

  function render() {
    const isManual = standard.value === "manual";
    const mode = category.value;
    const closure = standard.value === "rubber" && mode === "closure";
    const size = parseValue(nominal.value).units;
    const ringDiameter = standard.value === "ring" && mode === "section" && size > 8.4 * scale && size <= 14 * scale;
    byId("context-field").hidden = !closure && !ringDiameter;
    byId("context-help").hidden = byId("context-field").hidden;
    byId("context-label").textContent = closure ? "Größtes Formschlussmaß in mm" : "Innendurchmesser d₁ in mm";
    byId("context-help").textContent = closure
      ? "Für die C-Klassen bestimmt das größte Formschlussmaß am Teil den Toleranzbetrag."
      : "Bei Schnurstärken über 8,4 mm gilt die Tabelle nur bis 660 mm Innendurchmesser.";
    byId("comparison-title").textContent = isManual ? "Grenzmaße" : "Grenzmaße nach Klasse";
    nominal.closest(".field").hidden = isManual && mode === "limits";
    for (const key of manualFields) byId(`${key}-field`).hidden = !isManual || !modes[mode].fields.includes(key);
    const result = isManual ? evaluateManual() : compareClasses(standard.value, mode, nominal.value, context.value);
    const hasRows = Boolean(result.rows);
    table.hidden = !hasRows;
    summary.hidden = !hasRows || result.nominal === undefined;
    summary.textContent = summary.hidden ? "" : `Nennmaß ${formatMillimeters(result.nominal)} mm`;
    message.hidden = hasRows;
    message.textContent = result.error ?? (isManual ? "Maßvorgaben eingeben." : "Nennmaß eingeben.");
    message.toggleAttribute("data-error", Boolean(result.field));
    for (const input of form.querySelectorAll("input")) {
      if (result.field === input.id) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
    table.querySelector(".chart-caption").textContent = result.nominal === undefined ? "Gestrichelt: Bandmitte" : "Gestrichelt: Nennmaß";
    if (hasRows) renderRows(table.tBodies[0], result);
    showSource(isManual);
  }

  function showSource(isManual) {
    source.replaceChildren();
    if (isManual) return;
    const item = standards[standard.value];
    const link = document.createElement("a");
    link.href = item.source;
    link.rel = "noreferrer";
    link.target = "_blank";
    link.textContent = item.edition ?? item.label.split(" · ")[0];
    const reference = item.variants[category.value].table ?? "Tabelle 2";
    source.append(link, ` · ${reference}`);
    if (item.note) {
      const note = document.createElement("span");
      note.textContent = item.note;
      source.append(note);
    }
  }

  form.addEventListener("submit", event => event.preventDefault());
  form.addEventListener("input", ({ target, isComposing }) => {
    if (isComposing) return;
    if (target === standard) {
      nominal.value = standard.value === "manual" ? valueOf(manual, "nominal") : normNominal;
      updateCategories();
    } else if (target === category) {
      savedCategories[standard.value] = category.value;
      context.value = valueOf(contexts, contextKey());
    } else if (target === context) {
      contexts[contextKey()] = context.value;
    } else if (target === nominal && standard.value !== "manual") {
      normNominal = nominal.value;
    } else {
      manual[target.id] = target.value;
    }
    store.write(storeKey, { standard: standard.value, nominal: normNominal, categories: savedCategories, contexts, manual });
    render();
  });
}

export const toleranceModule = {
  id: "toleranz",
  title: "Toleranzrechner",
  description: Object.keys(standards).length ? "Grenzmaße berechnen und Toleranzklassen vergleichen." : "Grenzmaße aus Nennmaß und Abmaßen berechnen.",
  icon: "caliper",
  mount,
};

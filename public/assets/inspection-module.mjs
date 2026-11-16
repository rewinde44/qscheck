import {
  characteristicRows, drawingSuggestions, evaluateCharacteristic, exportBaseName, featureName, featureType, featureTypes,
  inferFeatureType, maxStampNumber, measurementSeries, nextStampNumber, parseDrawingDimension, qdasPlan,
} from "./inspection-data.mjs";
import { downloadExport, excelPlan } from "./inspection-export.mjs";
import { openDrawing, stampedPdf, stampPosition, stampRadius } from "./inspection-pdf.mjs";
import { positionDivider, preparePdfCanvas } from "./pdf-workbench.mjs";
import { formatMillimeters, scale } from "./tolerance.mjs";
import { standards } from "./tolerance-standards.mjs";

const svgNS = "http://www.w3.org/2000/svg";

const template = `
  <section class="inspection" aria-labelledby="inspection-title">
    <div class="inspection-heading">
      <h1 id="inspection-title">Erstbemusterung</h1>
      <div class="inspection-actions" aria-label="Export">
        <button class="button button-secondary" data-export="pdf" type="button">Gestempelte PDF</button>
        <button class="button button-secondary" data-export="qdas" type="button">Q-DAS (.dfd)</button>
        <button class="button button-secondary" data-export="excel" type="button">Excel (.xlsx)</button>
      </div>
    </div>
    <p id="inspection-status" class="inspection-status" role="status" hidden></p>
    <div class="inspection-workbench" id="inspection-workbench">
      <section class="inspection-panel" aria-labelledby="drawing-title">
        <div class="inspection-panel-header">
          <div class="inspection-panel-title">
            <h2 id="drawing-title">Zeichnung</h2>
            <span id="drawing-name" class="drawing-name"></span>
          </div>
          <label class="button button-secondary file-button">PDF öffnen<input id="drawing-file" type="file" accept="application/pdf,.pdf"></label>
        </div>
        <div class="drawing-toolbar" id="drawing-toolbar" hidden>
          <div class="drawing-controls">
            <button type="button" class="tool-button" id="page-back" aria-label="Vorherige Seite">‹</button>
            <label class="visually-hidden" for="drawing-page">Zeichnungsseite</label>
            <select id="drawing-page"></select>
            <button type="button" class="tool-button" id="page-next" aria-label="Nächste Seite">›</button>
          </div>
          <div class="drawing-controls">
            <button type="button" class="tool-button" id="zoom-out" aria-label="Verkleinern">−</button>
            <button type="button" class="tool-button" id="zoom-fit">Einpassen</button>
            <button type="button" class="tool-button" id="zoom-in" aria-label="Vergrößern">+</button>
          </div>
          <button type="button" class="tool-button" id="detect-dimensions">Maße erkennen</button>
          <button type="button" class="tool-button primary-tool" id="place-stamp" aria-pressed="false">Stempel setzen</button>
        </div>
        <div class="drawing-scroll" id="drawing-scroll">
          <div class="drawing-empty" id="drawing-empty">
            <strong>PDF-Zeichnung öffnen</strong>
            <span>Über „PDF öffnen“ auswählen oder hierher ziehen.</span>
          </div>
          <div class="drawing-stage" id="drawing-stage" hidden tabindex="0" aria-label="Zeichnung. Im Stempelmodus setzt Enter den Stempel in die Seitenmitte.">
            <canvas id="drawing-canvas" aria-hidden="true"></canvas>
            <svg id="drawing-overlay" aria-label="Stempel auf der Zeichnung"></svg>
          </div>
        </div>
        <p id="drawing-hint" class="drawing-hint" role="status" hidden></p>
      </section>
      <div class="inspection-divider" id="inspection-divider" role="separator" tabindex="0" aria-label="Breite der Zeichnungsansicht" aria-orientation="vertical" aria-valuemin="30" aria-valuemax="70" aria-valuenow="54"></div>
      <section class="inspection-panel inspection-list-panel" aria-labelledby="feature-title">
        <div class="inspection-panel-header">
          <h2 id="feature-title">Merkmalliste</h2><span id="feature-count" class="inspection-count">0 Merkmale</span>
        </div>
        <nav class="feature-overview" id="feature-overview" aria-label="Stempelübersicht" hidden></nav>
        <div class="inspection-list-scroll" id="inspection-list-scroll">
          <details class="inspection-meta" id="inspection-meta">
            <summary>Teiledaten</summary>
            <div class="inspection-meta-grid">
              <label>Teilenummer <input data-meta="part" maxlength="40" autocomplete="off"></label>
              <label>Teilebezeichnung <input data-meta="description" maxlength="80" autocomplete="off"></label>
              <label>Zeichnungsnummer <input data-meta="drawing" maxlength="30" autocomplete="off"></label>
              <label>Revision <input data-meta="revision" maxlength="20" autocomplete="off"></label>
            </div>
          </details>
          <section id="drawing-suggestions" class="drawing-suggestions" hidden aria-label="Erkannte Maße">
            <div><strong>Erkannte Maße</strong><button type="button" class="text-button" id="hide-suggestions">Schließen</button></div>
            <p>Maß mit der Zeichnung vergleichen, dann übernehmen.</p>
            <ul></ul>
          </section>
          <p class="feature-empty" id="feature-empty">Auf der Zeichnung einen Stempel setzen oder ein erkanntes Maß übernehmen.</p>
          <ol class="feature-list" id="feature-list"></ol>
        </div>
      </section>
    </div>
  </section>
  <template id="inspection-feature-template">
    <li class="feature-card">
      <div class="feature-card-head">
        <label class="feature-number">Stempel-Nr. <input data-field="number" inputmode="numeric" maxlength="4" autocomplete="off"></label>
        <div class="feature-actions">
          <button class="feature-reference" type="button" data-action="locate"></button>
          <button type="button" class="text-button" data-action="move">Versetzen</button>
          <button type="button" class="text-button" data-action="delete">Entfernen</button>
        </div>
      </div>
      <p class="feature-message" data-number-message role="status" hidden></p>
      <div class="feature-fields">
        <label>Merkmalsart <select data-field="type"></select></label>
        <label>Bezeichnung (optional) <input data-field="label" maxlength="80" autocomplete="off"></label>
        <label data-variable>Zeichnungsmaß <input data-field="dimension" maxlength="64" placeholder="z. B. 30±0,7" autocomplete="off"></label>
        <label data-variable data-standard>Toleranzvorgabe <select data-field="standard"></select></label>
        <label class="feature-source" data-attribute hidden>Prüfvorgabe (optional) <input data-field="specification" maxlength="255" placeholder="z. B. Werkstoff laut Zeichnung" autocomplete="off"></label>
        <label data-norm hidden>Maßkategorie <select data-field="category"></select></label>
        <label data-norm hidden>Toleranzklasse <select data-field="grade"></select></label>
        <label data-context hidden><span></span><input data-field="context" inputmode="decimal" maxlength="24" autocomplete="off"></label>
      </div>
      <div class="feature-limits" data-limits></div>
      <div class="feature-measurements">
        <label><span data-reading-label>Messwerte</span>
          <textarea data-field="readings" rows="2" autocomplete="off" spellcheck="false"></textarea>
        </label>
        <div class="reading-actions" data-attribute hidden>
          <button type="button" class="tool-button" data-action="pass">+ i.O.</button>
          <button type="button" class="tool-button" data-action="fail">+ n.i.O.</button>
        </div>
        <p class="reading-help">Ein Wert pro Prüfling. Listen direkt einfügen (Zeilen, Tabulatoren oder Semikolon).</p>
        <p class="reading-summary" data-reading-summary role="status"></p>
      </div>
    </li>
  </template>`;

const standardOptions = [["", "Abmaße aus Zeichnung"], ...Object.entries(standards).map(([key, value]) => [key, value.label])];
const typeOptions = Object.entries(featureTypes).map(([key, type]) => [key, type.label]);
const emptyMeta = () => ({ part: "", description: "", drawing: "", revision: "" });
const format = value => value === undefined ? "–" : formatMillimeters(value);

function options(control, entries, selected) {
  control.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
  if (entries.some(([key]) => key === selected)) control.value = selected;
}

function svg(tag, attributes = {}) {
  const result = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) result.setAttribute(name, value);
  return result;
}

function mount(root, store) {
  root.innerHTML = template;
  const byId = id => root.querySelector(`#${id}`);
  const status = byId("inspection-status");
  const hint = byId("drawing-hint");
  const area = byId("drawing-scroll");
  const stage = byId("drawing-stage");
  const canvas = byId("drawing-canvas");
  const overlay = byId("drawing-overlay");
  const pageSelect = byId("drawing-page");
  const list = byId("feature-list");
  const overview = byId("feature-overview");
  const suggestionsPanel = byId("drawing-suggestions");
  const picker = byId("drawing-file");
  const placement = byId("place-stamp");
  const detect = byId("detect-dimensions");
  const qdasButton = root.querySelector("[data-export=qdas]");
  const cards = new Map();
  let pdf, bytes, filename, draftKey, openingTask, activeRender, view, selected, interaction, resizeTimer, revealNumber;
  let openVersion = 0, renderVersion = 0, page = 1, zoom = 1;
  let loading = false, disposed = false, exporting = false, recognizing = false;
  let features = [], suggestions = [], meta = emptyMeta();

  positionDivider(byId("inspection-workbench"), byId("inspection-divider"));
  const observer = new ResizeObserver(entries => {
    if (!pdf || !entries.length) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderPage, 90);
  });
  observer.observe(area);
  updateToolbar();

  function report(text = "", error = false) {
    status.textContent = text;
    status.hidden = !text;
    status.toggleAttribute("data-error", error);
  }

  function reportDrawing(text = "") {
    hint.textContent = text;
    hint.hidden = !text;
  }

  function save() {
    if (draftKey) store.write(draftKey, { features, meta, page, selected });
  }

  function hasReadings() {
    return features.some(feature => feature.readings?.trim());
  }

  function updateToolbar() {
    const ready = Boolean(pdf && view && !loading);
    picker.disabled = loading || exporting;
    byId("drawing-toolbar").hidden = !pdf;
    pageSelect.disabled = !pdf || loading;
    byId("page-back").disabled = !pdf || page <= 1 || loading;
    byId("page-next").disabled = !pdf || page >= pdf.numPages || loading;
    detect.disabled = !ready || recognizing;
    placement.disabled = !ready;
    placement.setAttribute("aria-pressed", String(interaction?.type === "add"));
    stage.classList.toggle("is-placing", Boolean(interaction));
    qdasButton.textContent = hasReadings() ? "Q-DAS (.dfq)" : "Q-DAS (.dfd)";
    root.querySelectorAll("[data-export]").forEach(button => {
      button.disabled = !features.length || loading || exporting;
    });
  }

  async function load(file) {
    if (!file || loading || exporting) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      report("Bitte eine PDF-Datei auswählen.", true);
      return;
    }
    const version = ++openVersion;
    loading = true;
    report("PDF wird geöffnet …");
    updateToolbar();
    try {
      const content = new Uint8Array(await file.arrayBuffer());
      const hash = await crypto.subtle.digest("SHA-256", content);
      const key = `inspection:${Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("")}`;
      if (disposed || version !== openVersion) return;
      const document = await openDrawing(content, task => {
        if (disposed || version !== openVersion) return false;
        openingTask = task;
      });
      if (!document || disposed || version !== openVersion) return;
      activeRender?.cancel();
      pdf?.destroy().catch(() => {});
      pdf = document;
      openingTask = null;
      view = null;
      bytes = content;
      filename = file.name;
      draftKey = key;
      const saved = store.read(key);
      features = Array.isArray(saved?.features) ? saved.features.filter(item => item.page >= 1 && item.page <= pdf.numPages)
        .map(item => item.type ? item : {
          ...item, type: inferFeatureType(item.dimension), label: item.label === `Merkmal ${item.number}` ? "" : item.label,
        }) : [];
      meta = { ...emptyMeta(), ...saved?.meta };
      page = Math.min(pdf.numPages, Math.max(1, saved?.page ?? 1));
      zoom = 1;
      selected = features.find(feature => feature.number === saved?.selected)?.number
        ?? [...features].sort((left, right) => left.number - right.number).find(feature => feature.page === page)?.number
        ?? (features.length ? Math.min(...features.map(feature => feature.number)) : null);
      revealNumber = null;
      interaction = null;
      clearSuggestions();
      byId("drawing-name").textContent = filename;
      options(pageSelect, Array.from({ length: pdf.numPages }, (_, index) => [String(index + 1), `${index + 1} / ${pdf.numPages}`]), String(page));
      root.querySelectorAll("[data-meta]").forEach(input => { input.value = meta[input.dataset.meta]; });
      renderList();
      area.scrollTo(0, 0);
      report(features.length ? "Entwurf zur Zeichnung geöffnet." : "");
      reportDrawing();
      await renderPage();
    } catch (error) {
      if (disposed || version !== openVersion) return;
      openingTask?.destroy().catch(() => {});
      openingTask = null;
      const text = error.name === "PasswordException"
        ? "Diese PDF ist passwortgeschützt. Bitte eine entsperrte Kopie öffnen."
        : "Die PDF konnte nicht geöffnet werden. Prüfe die Datei und versuche es erneut.";
      report(text, true);
    } finally {
      if (disposed || version !== openVersion) return;
      picker.value = "";
      loading = false;
      updateToolbar();
    }
  }

  async function renderPage() {
    if (!pdf || disposed) return;
    const version = ++renderVersion;
    const previous = activeRender;
    if (previous) {
      previous.cancel();
      await previous.promise.catch(() => {});
    }
    if (disposed || version !== renderVersion) return;
    try {
      const drawing = await pdf.getPage(page);
      if (disposed || version !== renderVersion) return;
      const { base, viewport, transform } = preparePdfCanvas(drawing, area, stage, canvas, zoom);
      overlay.setAttribute("viewBox", `0 0 ${base.width} ${base.height}`);
      const task = drawing.render({
        canvas, viewport, transform,
      });
      activeRender = task;
      await task.promise;
      if (disposed || version !== renderVersion) return;
      activeRender = null;
      view = base;
      stage.hidden = false;
      byId("drawing-empty").hidden = true;
      drawOverlay();
      if (revealNumber) {
        revealStamp(revealNumber);
        revealNumber = null;
      }
      updateToolbar();
    } catch (error) {
      if (disposed || version !== renderVersion || error.name === "RenderingCancelledException") return;
      activeRender = null;
      view = null;
      stage.hidden = true;
      byId("drawing-empty").hidden = false;
      report("Die gewählte Seite konnte nicht dargestellt werden.", true);
      updateToolbar();
    }
  }

  function changePage(value) {
    if (!pdf || value < 1 || value > pdf.numPages || page === value) return;
    page = value;
    view = null;
    stage.hidden = true;
    pageSelect.value = String(page);
    clearSuggestions();
    area.scrollTo(0, 0);
    save();
    updateToolbar();
    renderPage();
  }

  function drawOverlay() {
    if (!view) return;
    overlay.replaceChildren();
    const radius = stampRadius(view.width, view.height, view.userUnit);
    for (const feature of features.filter(item => item.page === page)) {
      const [x, y] = view.convertToViewportPoint(feature.x, feature.y);
      const marker = svg("g", { transform: `translate(${x} ${y})`, class: "drawing-marker", role: "button", "data-stamp": feature.number,
        tabindex: "0", "aria-pressed": String(selected === feature.number) });
      marker.append(svg("circle", { r: radius, "stroke-width": radius * 0.13 }));
      const label = svg("text", { "font-size": radius * Math.min(1.15, 2.4 / String(feature.number).length) });
      label.textContent = feature.number;
      const alert = svg("g", { class: "drawing-marker-alert", "aria-hidden": "true",
        transform: `translate(${radius * 0.83} ${-radius * 0.83})` });
      alert.append(svg("circle", { r: radius * 0.51, "stroke-width": radius * 0.1 }));
      const alertText = svg("text", { "font-size": radius * 0.83 });
      alertText.textContent = "!";
      alert.append(alertText);
      marker.append(label, alert);
      markDrawingStatus(marker, Number(overviewButton(feature.number)?.dataset.failCount ?? 0));
      const activate = event => {
        if (interaction?.type === "move") return;
        event.stopPropagation();
        if (interaction) changeInteraction(null);
        selectFeature(feature.number, true);
      };
      marker.addEventListener("click", activate);
      marker.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        activate(event);
      });
      overlay.append(marker);
    }
    suggestions.forEach((candidate, index) => {
      const [x, y] = view.convertToViewportPoint(candidate.x, candidate.y);
      const marker = svg("g", { transform: `translate(${x} ${y})`, class: "drawing-candidate", role: "button",
        tabindex: "0", "aria-label": `Vorschlag ${candidate.dimension}` });
      const title = svg("title");
      title.textContent = candidate.dimension;
      const label = svg("text", { "font-size": radius });
      label.textContent = "?";
      marker.append(title, svg("circle", { r: radius * 0.8 }), label);
      const locate = event => {
        if (interaction) return;
        event.stopPropagation();
        const button = suggestionsPanel.querySelectorAll("button[data-candidate]")[index];
        button?.focus();
      };
      marker.addEventListener("click", locate);
      marker.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          locate(event);
        }
      });
      overlay.append(marker);
    });
  }

  function changeInteraction(value) {
    interaction = value;
    reportDrawing(value?.type === "add" ? "Position für den nächsten Stempel in der Zeichnung anklicken. Escape beendet den Modus."
      : value?.type === "move" ? `Neue Position für Stempel ${value.number} anklicken.` : "");
    updateToolbar();
  }

  function addFeature(position, candidate) {
    const number = nextStampNumber(features);
    if (number === null) {
      report("Alle Stempelnummern von 1 bis 9999 sind vergeben.", true);
      return;
    }
    features.push({
      number, page, ...position, type: inferFeatureType(candidate?.dimension), label: "", dimension: candidate?.dimension ?? "",
      specification: "", readings: "",
      standard: "", category: "", grade: "", context: "", candidate: candidate?.key,
    });
    selected = number;
    changeInteraction(null);
    renderList();
    save();
    drawOverlay();
    updateToolbar();
    const card = cards.get(number);
    card.scrollIntoView({ block: "nearest" });
    card.querySelector(candidate ? "[data-field=readings]" : "[data-field=type]").focus({ preventScroll: true });
  }

  function handlePosition(x, y) {
    if (!view || !interaction || loading) return;
    const position = stampPosition(view, x, y);
    if (interaction.type === "add") addFeature(position);
    else {
      const feature = features.find(item => item.number === interaction.number);
      Object.assign(feature, position, { page });
      changeInteraction(null);
      updateCard(feature);
      save();
      drawOverlay();
    }
  }

  function selectFeature(number, scrollToCard = false) {
    const changed = selected !== number;
    selected = number;
    for (const [key, card] of cards) {
      card.hidden = key !== number;
      card.classList.toggle("is-selected", key === number);
    }
    for (const button of overview.children) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.featureNumber) === number));
    }
    overlay.querySelectorAll(".drawing-marker").forEach(marker => {
      marker.setAttribute("aria-pressed", String(Number(marker.dataset.stamp) === number));
    });
    if (changed) save();
    if (scrollToCard) cards.get(number)?.scrollIntoView({ block: "nearest" });
  }

  function locateFeature(feature) {
    if (page === feature.page && view) revealStamp(feature.number);
    else {
      revealNumber = feature.number;
      changePage(feature.page);
    }
  }

  function revealStamp(number) {
    const marker = overlay.querySelector(`.drawing-marker[data-stamp="${number}"]`);
    if (!marker) return;
    const stamp = marker.getBoundingClientRect();
    const viewport = area.getBoundingClientRect();
    if (stamp.left < viewport.left || stamp.right > viewport.right || stamp.top < viewport.top || stamp.bottom > viewport.bottom) {
      area.scrollBy((stamp.left + stamp.right - viewport.left - viewport.right) / 2,
        (stamp.top + stamp.bottom - viewport.top - viewport.bottom) / 2);
    }
  }

  function renderList() {
    cards.clear();
    list.replaceChildren();
    overview.replaceChildren();
    overview.hidden = !features.length;
    byId("feature-empty").hidden = Boolean(features.length);
    byId("feature-count").textContent = features.length === 1 ? "1 Merkmal" : `${features.length} Merkmale`;
    for (const feature of [...features].sort((left, right) => left.number - right.number)) {
      const button = document.createElement("button");
      button.className = "feature-chip";
      button.type = "button";
      button.dataset.featureNumber = feature.number;
      button.setAttribute("aria-pressed", String(feature.number === selected));
      const name = document.createElement("span");
      const flag = document.createElement("span");
      flag.className = "feature-chip-flag";
      button.append(name, flag);
      overview.append(button);
      const card = byId("inspection-feature-template").content.firstElementChild.cloneNode(true);
      card.dataset.number = feature.number;
      card.hidden = feature.number !== selected;
      cards.set(feature.number, card);
      for (const key of ["number", "label", "dimension", "specification", "context", "readings"]) {
        card.querySelector(`[data-field=${key}]`).value = feature[key] ?? "";
      }
      options(card.querySelector("[data-field=type]"), typeOptions, feature.type);
      options(card.querySelector("[data-field=standard]"), standardOptions, feature.standard);
      updateNormControls(feature);
      updateCard(feature);
      list.append(card);
    }
  }

  function overviewButton(number) {
    return overview.querySelector(`[data-feature-number="${number}"]`);
  }

  function markDrawingStatus(marker, count) {
    marker.setAttribute("aria-label", `Stempel ${marker.dataset.stamp}${count ? `, ${count} n.i.O.` : ""}`);
    marker.querySelector(".drawing-marker-alert").toggleAttribute("hidden", !count);
  }

  function updateFeatureStatus(feature, failCount) {
    const button = overviewButton(feature.number);
    button.dataset.failCount = failCount;
    const label = `#${feature.number} ${featureName(feature)}`;
    const name = button.firstElementChild;
    const flag = button.lastElementChild;
    name.textContent = label;
    flag.textContent = failCount ? `${failCount} n.i.O.` : "";
    flag.hidden = !failCount;
    button.title = `${label} · Seite ${feature.page}${failCount ? ` · ${failCount} n.i.O.` : ""}`;
    const marker = overlay.querySelector(`.drawing-marker[data-stamp="${feature.number}"]`);
    if (marker) markDrawingStatus(marker, failCount);
  }

  function updateNormControls(feature) {
    const card = cards.get(feature.number);
    const type = featureType(feature);
    const normAllowed = !type.attributive && feature.type !== "angle" && feature.type !== "radius";
    const standard = normAllowed ? standards[feature.standard] : undefined;
    card.querySelector("[data-variable]").hidden = Boolean(type.attributive);
    card.querySelector("[data-standard]").hidden = !normAllowed || standardOptions.length === 1;
    card.querySelectorAll("[data-attribute]").forEach(node => { node.hidden = !type.attributive; });
    const variants = standard ? Object.entries(standard.variants) : [];
    const category = card.querySelector("[data-field=category]");
    options(category, variants.map(([key, value]) => [key, value.label ?? "Längenmaß"]), feature.category);
    if (standard) feature.category = category.value;
    const variant = standard?.variants[feature.category];
    const labels = variant?.classes ?? [];
    options(card.querySelector("[data-field=grade]"), [["", "Klasse auswählen"], ...labels.map(label => [label, label])], feature.grade);
    card.querySelectorAll("[data-norm]").forEach(node => { node.hidden = !standard; });
    category.closest("label").hidden = variants.length <= 1;
    updateContextControl(feature);
  }

  function updateContextControl(feature) {
    const card = cards.get(feature.number);
    const field = card.querySelector("[data-context]");
    if (!Object.hasOwn(standards, feature.standard) || featureType(feature).attributive || feature.type === "angle" || feature.type === "radius") {
      field.hidden = true;
      return;
    }
    const isClosure = feature.standard === "rubber" && feature.category === "closure";
    const nominal = parseDrawingDimension(feature.dimension).nominal;
    const isRing = feature.standard === "ring" && feature.category === "section" && nominal > 8.4 * scale && nominal <= 14 * scale;
    field.hidden = !isClosure && !isRing;
    field.querySelector("span").textContent = isClosure ? "Größtes Formschlussmaß (mm)" : "Innendurchmesser d₁ (mm)";
  }

  function updateCard(feature) {
    const card = cards.get(feature.number);
    card.classList.toggle("is-selected", feature.number === selected);
    const type = featureType(feature);
    card.querySelector("[data-action=locate]").textContent = `Seite ${feature.page}`;
    card.querySelector("[data-action=locate]").setAttribute("aria-label", `Stempel ${feature.number} auf Seite ${feature.page} anzeigen`);
    card.querySelector("[data-field=label]").placeholder = type.name ?? type.label;
    card.querySelector("[data-field=dimension]").placeholder = type.unit === "°" ? "z. B. 90°±0,5°" : "z. B. 30±0,7";
    const evaluated = evaluateCharacteristic(feature);
    const limits = card.querySelector("[data-limits]");
    limits.hidden = Boolean(type.attributive);
    limits.toggleAttribute("data-error", Boolean(evaluated.error && feature.dimension?.trim()));
    limits.textContent = evaluated.error
      ? evaluated.error
      : `Nennmaß ${format(evaluated.nominal)} · Untergrenze ${format(evaluated.minimum)} · Obergrenze ${format(evaluated.maximum)} ${evaluated.unit}`;
    updateMeasurements(card, feature, evaluated);
  }

  function updateMeasurements(card, feature, evaluated) {
    const type = featureType(feature);
    card.querySelector("[data-reading-label]").textContent = type.attributive ? "Prüfergebnisse" : `Messwerte (${type.unit})`;
    card.querySelector("[data-field=readings]").placeholder = type.attributive ? "i.O.\nn.i.O." : type.unit === "°" ? "89,9\n90,2" : "29,9\n30,1";
    const series = measurementSeries(feature, evaluated);
    const summary = card.querySelector("[data-reading-summary]");
    const counts = { pass: 0, fail: 0, missing: 0, invalid: 0, pending: 0 };
    for (const value of series) counts[value.status]++;
    const issue = series.find(value => value.status === "invalid" || value.status === "missing");
    const failures = series.filter(value => value.status === "fail");
    const displayed = failures.slice(0, 8).map(value => value.sample).join(", ");
    const subject = failures.length === 1 ? "Prüfling" : "Prüflinge";
    const extra = failures.length > 8 ? ` +${failures.length - 8} weitere` : "";
    const details = [
      counts.pass ? `${counts.pass} i.O.` : "",
      counts.fail ? `${counts.fail} n.i.O. (${subject} ${displayed}${extra})` : "",
      counts.pending ? `${counts.pending} ohne Grenzprüfung` : "",
      issue ? `Prüfling ${issue.sample}: ${issue.status === "missing" ? "Wert fehlt" : "ungültige Eingabe"}` : "",
    ].filter(Boolean);
    summary.textContent = series.length ? `${series.length} Prüflinge · ${details.join(" · ")}` : "";
    summary.toggleAttribute("data-error", Boolean(issue || counts.fail));
    updateFeatureStatus(feature, counts.fail);
  }

  function commitNumber(input, feature) {
    const entered = input.value.trim();
    const number = Number(entered);
    const message = cards.get(feature.number).querySelector("[data-number-message]");
    if (!/^\d{1,4}$/.test(entered) || number < 1 || features.some(item => item !== feature && item.number === number)) {
      const cause = /^\d{1,4}$/.test(entered) && number >= 1 ? `Stempel ${number} ist bereits vergeben.` : "Eine Stempelnummer von 1 bis 9999 eingeben.";
      message.textContent = `${cause} Nummer ${feature.number} bleibt bestehen.`;
      message.hidden = false;
      input.value = feature.number;
      return;
    }
    message.hidden = true;
    input.value = number;
    if (number === feature.number) return;
    const previous = feature.number;
    const card = cards.get(previous);
    cards.delete(previous);
    cards.set(number, card);
    card.dataset.number = number;
    const button = overviewButton(previous);
    button.dataset.featureNumber = number;
    const following = [...overview.children].find(item => Number(item.dataset.featureNumber) > number);
    overview.insertBefore(button, following ?? null);
    feature.number = number;
    if (selected === previous) selected = number;
    if (interaction?.number === previous) changeInteraction({ ...interaction, number });
    if (revealNumber === previous) revealNumber = number;
    updateCard(feature);
    save();
    drawOverlay();
  }

  function clearSuggestions() {
    suggestions = [];
    renderSuggestions();
  }

  function renderSuggestions() {
    suggestionsPanel.hidden = !suggestions.length;
    const elements = suggestions.map((candidate, index) => {
      const item = document.createElement("li");
      const measure = document.createElement("span");
      const button = document.createElement("button");
      measure.textContent = candidate.dimension;
      button.textContent = "Übernehmen";
      button.setAttribute("aria-label", `${candidate.dimension} übernehmen`);
      button.dataset.candidate = index;
      button.className = "text-button";
      button.type = "button";
      item.append(measure, button);
      return item;
    });
    suggestionsPanel.querySelector("ul").replaceChildren(...elements);
  }

  async function recognize() {
    if (!pdf || !view || recognizing) return;
    const drawing = pdf;
    const startPage = page;
    recognizing = true;
    changeInteraction(null);
    reportDrawing("Maßangaben werden gesucht …");
    try {
      const current = await drawing.getPage(startPage);
      const { items } = await current.getTextContent();
      if (disposed || drawing !== pdf || startPage !== page) return;
      const candidates = drawingSuggestions(items, current.getViewport({ scale: 1 }));
      suggestions = candidates.map(item => ({ ...item, key: `${page}:${item.x.toFixed(2)}:${item.y.toFixed(2)}:${item.dimension}` }))
        .filter(candidate => !features.some(feature => feature.candidate === candidate.key));
      renderSuggestions();
      drawOverlay();
      const hasText = items.some(item => item.str?.trim());
      reportDrawing(suggestions.length ? `${suggestions.length} Vorschläge auf Seite ${page}.`
        : hasText ? "Keine neuen Maße mit lesbaren Abmaßen gefunden."
          : "Diese Seite enthält keinen auslesbaren Text. Stempel können manuell gesetzt werden.");
    } catch {
      if (!disposed && drawing === pdf && startPage === page) reportDrawing("Maßangaben konnten auf dieser Seite nicht gelesen werden.");
    } finally {
      recognizing = false;
      if (!disposed) updateToolbar();
    }
  }

  async function exportFile(kind) {
    if (exporting || !features.length || !bytes) return;
    exporting = true;
    report("Export wird erstellt …");
    updateToolbar();
    try {
      const rows = characteristicRows(features);
      const base = exportBaseName(filename);
      if (kind === "qdas") {
        if (!meta.part.trim() || !meta.description.trim()) {
          byId("inspection-meta").open = true;
          root.querySelector(`[data-meta=${meta.part.trim() ? "description" : "part"}]`).focus();
        } else if (rows.some(row => row.error)) {
          const row = rows.find(item => item.error);
          selectFeature(row.number, true);
          cards.get(row.number)?.querySelector("[data-field=dimension]").focus({ preventScroll: true });
        }
        const includeMeasurements = hasReadings();
        const extension = includeMeasurements ? "dfq" : "dfd";
        downloadExport(qdasPlan(meta, rows, { includeMeasurements }), `${base}-Pruefplan.${extension}`, "text/plain;charset=utf-8");
      } else if (kind === "excel") {
        const workbook = await excelPlan(meta, rows);
        if (disposed) return;
        downloadExport(workbook, `${base}-Merkmalliste.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      } else {
        const document = await stampedPdf(bytes, rows, undefined, meta);
        if (disposed) return;
        downloadExport(document, `${base}-gestempelt.pdf`, "application/pdf");
      }
      report("Export erstellt.");
    } catch (error) {
      const message = kind === "qdas" ? error.message : kind === "pdf"
        ? "Die gestempelte PDF konnte nicht geschrieben werden. Prüfe, ob die Zeichnung geschützt oder beschädigt ist."
        : "Die Excel-Datei konnte nicht erstellt werden.";
      report(message, true);
    } finally {
      exporting = false;
      if (!disposed) updateToolbar();
    }
  }

  picker.addEventListener("change", () => load(picker.files[0]));
  area.addEventListener("dragover", event => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    area.classList.add("is-drop-target");
  });
  area.addEventListener("dragleave", event => {
    if (!area.contains(event.relatedTarget)) area.classList.remove("is-drop-target");
  });
  area.addEventListener("drop", event => {
    event.preventDefault();
    area.classList.remove("is-drop-target");
    load(event.dataTransfer.files[0]);
  });
  pageSelect.addEventListener("change", () => changePage(Number(pageSelect.value)));
  byId("page-back").addEventListener("click", () => changePage(page - 1));
  byId("page-next").addEventListener("click", () => changePage(page + 1));
  for (const [id, change] of Object.entries({ "zoom-out": () => zoom / 1.3, "zoom-in": () => zoom * 1.3, "zoom-fit": () => 1 })) {
    byId(id).addEventListener("click", () => {
      zoom = Math.max(0.55, Math.min(3.7, change()));
      renderPage();
    });
  }
  placement.addEventListener("click", () => changeInteraction(interaction?.type === "add" ? null : { type: "add" }));
  detect.addEventListener("click", recognize);
  stage.addEventListener("click", event => {
    if (!view) return;
    const bounds = stage.getBoundingClientRect();
    handlePosition((event.clientX - bounds.left) / bounds.width * view.width, (event.clientY - bounds.top) / bounds.height * view.height);
  });
  root.addEventListener("keydown", onKey);
  function onKey(event) {
    if (event.key === "Escape" && interaction) changeInteraction(null);
    if (event.key === "Enter" && event.target.dataset.field === "number") {
      event.preventDefault();
      event.target.blur();
    }
    if (event.key === "Enter" && event.target === stage && view && interaction) {
      event.preventDefault();
      handlePosition(view.width / 2, view.height / 2);
    }
  }
  byId("hide-suggestions").addEventListener("click", () => {
    clearSuggestions();
    drawOverlay();
  });
  suggestionsPanel.addEventListener("click", event => {
    const button = event.target.closest("[data-candidate]");
    if (!button || !view) return;
    const [candidate] = suggestions.splice(Number(button.dataset.candidate), 1);
    const [x, y] = view.convertToViewportPoint(candidate.x, candidate.y);
    addFeature(stampPosition(view, x, y), candidate);
    renderSuggestions();
  });
  byId("inspection-meta").addEventListener("input", ({ target }) => {
    if (!target.dataset.meta) return;
    meta[target.dataset.meta] = target.value;
    save();
  });
  list.addEventListener("input", ({ target }) => {
    const field = target.dataset.field;
    const feature = features.find(item => item.number === Number(target.closest(".feature-card")?.dataset.number));
    if (!field || field === "number" || !feature) return;
    feature[field] = target.value;
    if (field === "type") {
      const type = featureType(feature);
      if (type.attributive || feature.type === "angle" || feature.type === "radius") {
        feature.standard = "";
        feature.category = "";
        feature.grade = "";
        feature.context = "";
      }
      const card = cards.get(feature.number);
      card.querySelector("[data-field=standard]").value = feature.standard;
      card.querySelector("[data-field=context]").value = feature.context;
      updateNormControls(feature);
    } else if (field === "standard" || field === "category") {
      feature.grade = "";
      feature.context = "";
      cards.get(feature.number).querySelector("[data-field=context]").value = "";
      updateNormControls(feature);
    }
    if (field === "dimension") updateContextControl(feature);
    updateCard(feature);
    if (field === "readings") updateToolbar();
    save();
  });
  list.addEventListener("focusout", ({ target }) => {
    if (target.dataset.field !== "number") return;
    const feature = features.find(item => item.number === Number(target.closest(".feature-card")?.dataset.number));
    if (feature) commitNumber(target, feature);
  });
  overview.addEventListener("click", event => {
    const button = event.target.closest("[data-feature-number]");
    const feature = features.find(item => item.number === Number(button?.dataset.featureNumber));
    if (!feature) return;
    changeInteraction(null);
    selectFeature(feature.number, true);
    locateFeature(feature);
  });
  list.addEventListener("click", event => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    const feature = features.find(item => item.number === Number(event.target.closest(".feature-card")?.dataset.number));
    if (!action || !feature) return;
    if (action === "pass" || action === "fail") {
      const input = cards.get(feature.number).querySelector("[data-field=readings]");
      const current = input.value.trimEnd();
      const next = `${current ? `${current}\n` : ""}${action === "pass" ? "i.O." : "n.i.O."}`;
      feature.readings = next;
      input.value = next;
      input.scrollTop = input.scrollHeight;
      updateCard(feature);
      updateToolbar();
      save();
      return;
    }
    if (action === "delete") {
      if (interaction?.number === feature.number) changeInteraction(null);
      features = features.filter(item => item !== feature);
      const remaining = [...features].sort((left, right) => left.number - right.number);
      const onPage = remaining.filter(item => item.page === page);
      const choices = onPage.length ? onPage : remaining;
      const next = choices.find(item => item.number > feature.number) ?? choices.at(-1);
      selected = next?.number ?? null;
      renderList();
      drawOverlay();
      if (next) locateFeature(next);
      updateToolbar();
      save();
      return;
    }
    selectFeature(feature.number);
    locateFeature(feature);
    if (action === "move") changeInteraction({ type: "move", number: feature.number });
    else changeInteraction(null);
  });
  root.querySelectorAll("[data-export]").forEach(button => button.addEventListener("click", () => exportFile(button.dataset.export)));

  return () => {
    disposed = true;
    observer.disconnect();
    clearTimeout(resizeTimer);
    activeRender?.cancel();
    openingTask?.destroy().catch(() => {});
    pdf?.destroy().catch(() => {});
    root.removeEventListener("keydown", onKey);
  };
}

export const inspectionModule = {
  id: "erstbemusterung",
  title: "Erstbemusterung",
  description: "PDF-Zeichnung stempeln und Merkmale als Q-DAS-Prüfplan oder Excel-Liste exportieren.",
  icon: "target",
  mount,
};

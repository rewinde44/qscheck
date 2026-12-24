import {
  characteristicRows, drawingSuggestions, evaluateCharacteristic, exportBaseName, featureName, featureType, featureTypes,
  inferFeatureType, measurementSeries, nextStampNumber, parseDrawingDimension, qdasPlan,
} from "./inspection-data.mjs";
import { downloadExport, excelPlan, loadZip } from "./inspection-export.mjs";
import { openDrawing, stampedPdf, stampPosition, stampRadius } from "./inspection-pdf.mjs";
import { positionDivider, preparePdfCanvas } from "./pdf-workbench.mjs";
import { formatMillimeters, scale } from "./tolerance.mjs";
import { standards } from "./tolerance-standards.mjs";
import { deleteFile, deleteFiles, fromBase64, getFile, listFiles, putFile, toBase64 } from "./files.mjs";
import {
  checkItems, checkStates, createSample, featureFindingTitle, fileBase, formatDate, formatNumber, handoverIndex, levels, migrateLegacyDraft,
  newFinding, newId, normalizeSample, owners, readiness, reasons, resampleFrom, samplePrefix, specials, summarize, today, unitOf,
} from "./sample-data.mjs";
import { packSample, unpackSample } from "./sample-share.mjs";
import { sampleReport } from "./sample-report.mjs";

const svgNS = "http://www.w3.org/2000/svg";

const workbenchTemplate = `
  <div class="inspection">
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
  </div>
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
        <label>Prüfmittel <input data-field="gauge" maxlength="60" placeholder="z. B. Messschieber" autocomplete="off"></label>
        <label>Besonderes Merkmal <select data-field="special"></select></label>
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

function createWorkbench(root, ctx) {
  const { sample } = ctx;
  root.innerHTML = workbenchTemplate;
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
  const cards = new Map();
  let pdf, openingTask, activeRender, view, interaction, resizeTimer, revealNumber;
  let openVersion = 0, renderVersion = 0, zoom = 1;
  let loading = false, disposed = false, recognizing = false, locked = false;
  let features = sample.features, suggestions = [];
  let page = sample.page ?? 1;
  let selected = features.find(feature => feature.number === sample.selected)?.number
    ?? (features.length ? Math.min(...features.map(feature => feature.number)) : null);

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
    sample.features = features;
    sample.page = page;
    sample.selected = selected;
    ctx.save();
  }

  function updateToolbar() {
    const ready = Boolean(pdf && view && !loading);
    picker.disabled = loading || locked;
    byId("drawing-toolbar").hidden = !pdf;
    pageSelect.disabled = !pdf || loading;
    byId("page-back").disabled = !pdf || page <= 1 || loading;
    byId("page-next").disabled = !pdf || page >= pdf.numPages || loading;
    detect.disabled = !ready || recognizing;
    placement.disabled = !ready || locked;
    placement.setAttribute("aria-pressed", String(interaction?.type === "add"));
    stage.classList.toggle("is-placing", Boolean(interaction));
  }

  function showMissing() {
    const empty = byId("drawing-empty");
    const missing = sample.drawing?.hash && !pdf;
    empty.querySelector("strong").textContent = missing ? "Zeichnung erneut öffnen" : "PDF-Zeichnung öffnen";
    empty.querySelector("span").textContent = missing
      ? `${sample.drawing.name ? `„${sample.drawing.name}“` : "Die Zeichnung"} ist in diesem Browser nicht gespeichert. Dieselbe PDF über „PDF öffnen“ auswählen – die Stempel bleiben erhalten.`
      : "Über „PDF öffnen“ auswählen oder hierher ziehen. Die Zeichnung wird lokal in diesem Browser gespeichert.";
  }

  async function load(file) {
    if (!file || loading || locked) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      report("Bitte eine PDF-Datei auswählen.", true);
      return;
    }
    await openBytes(new Uint8Array(await file.arrayBuffer()), file.name, false);
  }

  async function openStored() {
    if (!sample.drawing?.hash || sample.drawing.missing) return showMissing();
    try {
      const record = await ctx.readDrawing();
      if (disposed) return;
      if (!record) {
        sample.drawing.missing = true;
        showMissing();
        return;
      }
      await openBytes(new Uint8Array(await record.data.arrayBuffer()), record.name, true);
    } catch (error) {
      report(error.message, true);
      showMissing();
    }
  }

  async function openBytes(content, name, stored) {
    const version = ++openVersion;
    loading = true;
    report("PDF wird geöffnet …");
    updateToolbar();
    try {
      const digest = await crypto.subtle.digest("SHA-256", content);
      const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
      if (disposed || version !== openVersion) return;
      if (!stored && sample.drawing?.hash && hash !== sample.drawing.hash && features.length
        && !window.confirm("Diese PDF unterscheidet sich von der bisherigen Zeichnung. Trotzdem verwenden?\n\nDie vorhandenen Stempel bleiben an ihren Positionen und sollten geprüft werden.")) {
        report("");
        return;
      }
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
      let message = "";
      if (!stored) {
        let saved = true;
        try {
          await ctx.storeDrawing(content, name);
        } catch (error) {
          saved = false;
          message = `${error.message} Die Zeichnung ist nur bis zum Schließen verfügbar.`;
        }
        sample.drawing = { name, hash, size: content.byteLength, pages: pdf.numPages, missing: !saved };
      }
      for (const feature of features) feature.page = Math.min(Math.max(1, feature.page), pdf.numPages);
      page = Math.min(pdf.numPages, Math.max(1, page));
      zoom = 1;
      revealNumber = null;
      interaction = null;
      clearSuggestions();
      byId("drawing-name").textContent = name;
      options(pageSelect, Array.from({ length: pdf.numPages }, (_, index) => [String(index + 1), `${index + 1} / ${pdf.numPages}`]), String(page));
      renderList();
      area.scrollTo(0, 0);
      report(message, Boolean(message));
      reportDrawing();
      if (!stored) save();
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
      if (!disposed && version === openVersion) {
        picker.value = "";
        loading = false;
        updateToolbar();
      }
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
      specification: "", readings: "", gauge: "",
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
      for (const key of ["number", "label", "dimension", "specification", "context", "readings", "gauge"]) {
        card.querySelector(`[data-field=${key}]`).value = feature[key] ?? "";
      }
      options(card.querySelector("[data-field=type]"), typeOptions, feature.type);
      options(card.querySelector("[data-field=standard]"), standardOptions, feature.standard);
      options(card.querySelector("[data-field=special]"), specials, feature.special ?? "");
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
    const label = `#${feature.number} ${featureName(feature)}${feature.special ? ` · ${feature.special === "CC" ? "CC" : "BM"}` : ""}`;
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
    if (field === "special" || field === "label") updateFeatureStatus(feature, Number(overviewButton(feature.number)?.dataset.failCount) || 0);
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
  renderList();
  showMissing();
  openStored();

  return {
    refresh() {
      features = sample.features;
      renderList();
      drawOverlay();
      updateToolbar();
    },
    resize() {
      if (pdf) renderPage();
    },
    setLocked(value) {
      locked = value;
      root.querySelector(".inspection-list-panel").inert = value;
      if (value) changeInteraction(null);
      updateToolbar();
    },
    dispose() {
    disposed = true;
    observer.disconnect();
    clearTimeout(resizeTimer);
    activeRender?.cancel();
    openingTask?.destroy().catch(() => {});
    pdf?.destroy().catch(() => {});
    root.removeEventListener("keydown", onKey);
    },
  };
}


/* ======================================================================
   Vorgänge: Liste, Detail mit Prozessschritten, Exporte
   ====================================================================== */

const tabs = [
  ["planung", "Planung"],
  ["zeichnung", "Zeichnung & Merkmale"],
  ["nachweise", "Nachweise"],
  ["abstimmung", "Abstimmung"],
  ["messwerte", "Messwerte"],
  ["uebergabe", "Übergabe Babtec"],
];
// Routes of the former release workflow lead to the matching step.
const formerTabs = { stammdaten: "planung", pruefumfang: "nachweise", abweichungen: "abstimmung", entscheidung: "uebergabe" };
const icons = "./assets/icons.svg";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="${icons}#${name}"></use></svg>`;
}

function optionTags(entries, selected) {
  return entries.map(([key, label]) => `<option value="${esc(key)}"${key === selected ? " selected" : ""}>${esc(label)}</option>`).join("");
}

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("de-DE", { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

const sampleKey = id => `${samplePrefix}${id}`;
const drawingKey = id => `${samplePrefix}${id}:drawing`;
const attachmentKey = (id, file) => `${samplePrefix}${id}:att:${file}`;
const ownerList = `<datalist id="owner-list">${owners.map(owner => `<option value="${owner}"></option>`).join("")}</datalist>`;

/** All samples, newest first. Former per-drawing drafts are converted once. */
export function loadSamples(store) {
  const samples = store.list(samplePrefix).map(([, value]) => normalizeSample(value)).filter(sample => sample.id);
  for (const [key, draft] of store.list("inspection:")) {
    const sample = migrateLegacyDraft(key, draft, samples);
    if (store.write(sampleKey(sample.id), sample)) {
      store.remove(key);
      samples.push(sample);
    }
  }
  return samples.sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? ""));
}

function sampleTitle(sample) {
  return [sample.meta.part, sample.meta.description].filter(item => item?.trim()).join(" · ") || "Neue Bemusterung";
}

function formatStamp(value) {
  if (!value) return "unbekannt";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
}

/** Folder names without umlauts, so that every unpacking tool shows them correctly. */
function asciiName(text) {
  return text.replace(/[äöüÄÖÜß]/g, character => ({ ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" })[character]).replace(/\s*\/\s*/g, " - ");
}

function safeFileName(name) {
  return String(name || "Datei").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 120) || "Datei";
}

async function downloadStored(key, fallbackName) {
  const record = await getFile(key);
  if (!record) throw new Error("Die Datei ist in diesem Browser nicht mehr vorhanden.");
  downloadExport(record.data, record.name || fallbackName, record.type || "application/octet-stream");
}

/* ---------- Austausch mit der Technik ---------- */

async function shareSample(sample, ctx) {
  const prefix = `${sampleKey(sample.id)}:`;
  let files = [];
  try {
    const records = (await listFiles()).filter(file => file.key.startsWith(prefix));
    files = await Promise.all(records.map(async file => ({ key: file.key, name: file.name, type: file.type, base64: await toBase64(file.data) })));
  } catch {
    ctx.toast("Zeichnung und Nachweise konnten nicht gelesen werden – die Datei enthält nur die Eingaben.", "error");
  }
  downloadExport(JSON.stringify(packSample(sample, files)), `${exportBaseName(fileBase(sample))}.qscheck.json`, "application/json");
  ctx.toast(`Austauschdatei erstellt${files.length ? ` (mit ${files.length} Datei${files.length === 1 ? "" : "en"})` : ""}. Per E-Mail oder Laufwerk weitergeben.`, "ok");
}

/** Opens an exchange file; returns the stored sample or null if the user kept the local version. */
async function importSample(file, store) {
  if (file.size > 300 * 1024 * 1024) throw new Error("Die Datei ist größer als 300 MB.");
  const { sample, files } = unpackSample(await file.text());
  const existing = store.read(sampleKey(sample.id));
  if (existing) {
    const local = normalizeSample(existing);
    const older = (sample.updatedAt ?? "") < (local.updatedAt ?? "");
    if (!window.confirm(`${sample.number} ist in diesem Browser schon vorhanden (Stand ${formatStamp(local.updatedAt)}).\n`
      + `Die Datei hat den Stand ${formatStamp(sample.updatedAt)}${older ? " und ist damit ÄLTER" : ""}.\n\n`
      + "Die Fassung in diesem Browser durch die Datei ersetzen?")) return null;
    await deleteFiles(`${sampleKey(sample.id)}:`).catch(() => {});
  }
  for (const item of files) await putFile(item.key, { name: item.name, type: item.type, data: fromBase64(item.base64) });
  if (!store.write(sampleKey(sample.id), sample)) throw new Error("Der Browser-Speicher ist voll oder nicht verfügbar.");
  return sample;
}

/* ---------- Liste ---------- */

function mountList(root, store, ctx) {
  const samples = loadSamples(store);
  const summaries = new Map(samples.map(sample => [sample.id, summarize(sample)]));
  let filter = ["open", "closed", "all"].includes(store.read("ui:samples-filter")) ? store.read("ui:samples-filter") : "open";
  ctx.setCrumbs([{ label: "Erstbemusterung" }]);
  const open = samples.filter(sample => !summaries.get(sample.id).closed);
  const kpis = [
    ["In Vorbereitung", open.length, ""],
    ["Überfällig", open.filter(sample => summaries.get(sample.id).overdue).length, "danger"],
    ["Bereit für Babtec", open.filter(sample => summaries.get(sample.id).ready).length, "accent"],
    ["An Babtec übergeben", samples.length - open.length, "ok"],
  ];
  root.innerHTML = `
    <section class="page samples" aria-labelledby="samples-title">
      <div class="hero">
        <div>
          <p class="eyebrow">Erstbemusterung</p>
          <h1 id="samples-title">Bemusterungen vorbereiten</h1>
          <p class="page-intro">Gemeinsam mit der Technik planen, Merkmale und Nachweise vorbereiten, messen und die Unterlagen gesammelt in Babtec hochladen. Bewertung und Freigabe erfolgen in Babtec.</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary large" type="button" data-new>${icon("plus")}Neue Bemusterung</button>
          <label class="btn large file-btn" title="Austauschdatei (.qscheck.json) von Kolleg:innen öffnen">${icon("upload")}Datei öffnen<input type="file" accept=".json,application/json" data-import></label>
        </div>
      </div>
      <dl class="kpi-row">${kpis.map(([label, value, tone]) => `<div class="kpi ${tone}"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
      <div class="list-toolbar">
        <div class="seg" role="radiogroup" aria-label="Filter">
          ${[["open", "Offen"], ["closed", "Übergeben"], ["all", "Alle"]].map(([key, label]) =>
            `<button type="button" role="radio" data-filter="${key}" aria-checked="${key === filter}">${label}</button>`).join("")}
        </div>
        <label class="search-field">${icon("search")}<span class="sr-only">Suchen</span>
          <input type="search" id="sample-search" placeholder="Teil, Babtec-Nr., Lieferant, Technik …" autocomplete="off"></label>
      </div>
      <div class="sample-list" id="sample-list"></div>
    </section>`;
  const list = root.querySelector("#sample-list");
  const search = root.querySelector("#sample-search");

  function render() {
    const query = search.value.trim().toLocaleLowerCase("de-DE");
    const visible = samples.filter(sample => {
      const summary = summaries.get(sample.id);
      if (filter === "open" && summary.closed) return false;
      if (filter === "closed" && !summary.closed) return false;
      if (!query) return true;
      return [sample.number, sample.info.babtecNo, sample.meta.part, sample.meta.description, sample.meta.drawing, sample.info.supplier,
        sample.info.engineer, sample.info.inspector].some(value => value?.toLocaleLowerCase("de-DE").includes(query));
    }).sort((left, right) => {
      if (filter !== "open") return 0;
      return (left.info.dueDate || "9999").localeCompare(right.info.dueDate || "9999");
    });
    if (!visible.length) {
      list.innerHTML = `<div class="empty-state">${icon("stamp")}<strong>${samples.length ? "Keine passenden Bemusterungen" : "Noch keine Bemusterung angelegt"}</strong>
        <span>${samples.length ? "Filter oder Suche anpassen." : "Lege eine Bemusterung an und plane sie mit der Technik – oder öffne eine Austauschdatei, die dir jemand geschickt hat."}</span>
        ${samples.length ? "" : `<button class="btn primary" type="button" data-new>${icon("plus")}Neue Bemusterung</button>`}</div>`;
      return;
    }
    list.innerHTML = visible.map(sample => {
      const summary = summaries.get(sample.id);
      const counts = summary.failed.length ? `<b class="danger-text">${summary.failed.length} n.i.O.</b>`
        : summary.openChecks.length ? `${summary.openChecks.length} Nachweise offen` : `${summary.passed.length} i.O.`;
      return `<a class="sample-row" href="#erstbemusterung/${esc(sample.id)}">
        <span class="sample-row-main">
          <span class="sample-row-number">${esc(sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : sample.number)}<span class="badge ${summary.status.tone}">${esc(summary.status.label)}</span></span>
          <span class="sample-row-title">${esc(sampleTitle(sample))}</span>
          <span class="sample-row-meta">${esc([sample.info.supplier, reasons.find(([key]) => key === sample.info.reason)?.[1],
            sample.info.engineer ? `Technik: ${sample.info.engineer}` : ""].filter(Boolean).join(" · "))}</span>
        </span>
        <span class="sample-row-side">
          <span class="sample-row-due${summary.overdue ? " overdue" : ""}">${summary.closed ? `Übergeben ${formatDate(sample.handover.closedAt)}` : sample.info.dueDate ? `Übergabe bis ${formatDate(sample.info.dueDate)}` : "Ohne Termin"}</span>
          <span class="progress" title="${summary.progress} % erledigt"><span style-width="${summary.progress}"></span></span>
          <span class="sample-row-count">${summary.features.length} Merkmale · ${counts}</span>
        </span>
        ${icon("chevron")}
      </a>`;
    }).join("");
    list.querySelectorAll("[style-width]").forEach(bar => { bar.style.width = `${bar.getAttribute("style-width")}%`; });
  }

  root.addEventListener("click", event => {
    const choice = event.target.closest("[data-filter]");
    if (choice) {
      filter = choice.dataset.filter;
      store.write("ui:samples-filter", filter);
      root.querySelectorAll("[data-filter]").forEach(button => button.setAttribute("aria-checked", String(button === choice)));
      render();
    }
    if (event.target.closest("[data-new]")) location.hash = newSampleRoute(store);
  });
  root.querySelector("[data-import]").addEventListener("change", async ({ target }) => {
    const [file] = target.files;
    target.value = "";
    if (!file) return;
    try {
      const sample = await importSample(file, store);
      if (!sample) return;
      ctx.toast(`${sample.number} geöffnet (Stand ${formatStamp(sample.updatedAt)}).`, "ok");
      location.hash = `#erstbemusterung/${sample.id}/planung`;
    } catch (error) {
      ctx.toast(error.message, "error");
    }
  });
  search.addEventListener("input", render);
  render();
}

/* ---------- Detail ---------- */

function mountDetail(root, store, ctx, id, initialTab) {
  const stored = store.read(sampleKey(id));
  if (!stored) {
    root.innerHTML = `<section class="page"><div class="empty-state">${icon("info")}<strong>Bemusterung nicht gefunden</strong>
      <span>Sie wurde gelöscht oder liegt in einem anderen Browser. Lass dir die Austauschdatei schicken und öffne sie in der Übersicht.</span><a class="btn" href="#erstbemusterung">Zur Übersicht</a></div></section>`;
    ctx.setCrumbs([{ label: "Erstbemusterung", href: "#erstbemusterung" }, { label: "Nicht gefunden" }]);
    return undefined;
  }
  const sample = normalizeSample(stored);
  const requested = formerTabs[initialTab] ?? initialTab;
  let tab = tabs.some(([key]) => key === requested) ? requested : "planung";
  let workbench, headerFrame, disposed = false;
  const panels = new Map();

  root.innerHTML = `
    <section class="sample-detail" aria-labelledby="sample-title">
      <header class="sample-head">
        <div class="sample-head-main">
          <a class="back-link" href="#erstbemusterung">${icon("back")}Alle Bemusterungen</a>
          <h1 id="sample-title"><span class="sample-number"></span><span class="sample-name"></span></h1>
          <p class="sample-sub muted"></p>
        </div>
        <div class="sample-head-side">
          <span class="badge" id="sample-status"></span>
          <span class="progress large"><span id="sample-progress"></span></span>
          <span class="small muted" id="sample-progress-text"></span>
          <button class="btn small" type="button" data-share title="Austauschdatei mit Zeichnung und Nachweisen für die Technik erstellen">${icon("download")}Weitergeben</button>
        </div>
      </header>
      <nav class="steps" role="tablist" aria-label="Prozessschritte">
        ${tabs.map(([key, label], index) => `<button type="button" role="tab" class="step" id="tab-${key}" data-tab="${key}" aria-controls="panel-${key}">
          <span class="step-index">${index + 1}</span><span class="step-label">${label}</span><span class="step-count" data-count="${key}"></span></button>`).join("")}
      </nav>
      <p class="sample-banner" id="sample-banner" hidden></p>
      ${tabs.map(([key]) => `<div class="step-panel" role="tabpanel" id="panel-${key}" aria-labelledby="tab-${key}" hidden></div>`).join("")}
    </section>`;
  tabs.forEach(([key]) => panels.set(key, root.querySelector(`#panel-${key}`)));

  function persist() {
    sample.updatedAt = new Date().toISOString();
    store.write(sampleKey(sample.id), sample);
    cancelAnimationFrame(headerFrame);
    headerFrame = requestAnimationFrame(updateHeader);
  }

  function locked() {
    return Boolean(sample.handover.closedAt);
  }

  function updateHeader() {
    if (disposed) return;
    const summary = summarize(sample);
    root.querySelector(".sample-number").textContent = sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : sample.number;
    root.querySelector(".sample-name").textContent = sampleTitle(sample);
    root.querySelector(".sample-sub").textContent = [sample.info.supplier, reasons.find(([key]) => key === sample.info.reason)?.[1],
      sample.info.engineer ? `Technik: ${sample.info.engineer}` : "", sample.info.dueDate ? `Übergabe bis ${formatDate(sample.info.dueDate)}` : ""]
      .filter(Boolean).join(" · ");
    const badge = root.querySelector("#sample-status");
    badge.className = `badge ${summary.overdue ? "danger" : summary.status.tone}`;
    badge.textContent = summary.overdue ? `${summary.status.label} · überfällig` : summary.status.label;
    root.querySelector("#sample-progress").style.width = `${summary.progress}%`;
    root.querySelector("#sample-progress-text").textContent = `${summary.progress} % erledigt`;
    const counts = {
      zeichnung: summary.features.length || "",
      nachweise: summary.openChecks.length ? `${summary.openChecks.length} offen` : "",
      abstimmung: summary.openFindings.length ? `${summary.openFindings.length} offen` : "",
      messwerte: summary.failed.length ? `${summary.failed.length} n.i.O.` : summary.features.length ? `${summary.passed.length}/${summary.features.length}` : "",
    };
    root.querySelectorAll("[data-count]").forEach(node => {
      const value = counts[node.dataset.count] ?? "";
      node.textContent = value;
      node.hidden = value === "";
      node.classList.toggle("alert", node.dataset.count === "messwerte" && summary.failed.length > 0);
    });
    const banner = root.querySelector("#sample-banner");
    banner.hidden = !locked();
    if (locked()) {
      banner.className = "sample-banner ok";
      banner.textContent = `Am ${formatDate(sample.handover.closedAt)}${sample.handover.by ? ` von ${sample.handover.by}` : ""} an Babtec übergeben – maßgeblich ist jetzt Babtec. Zum Bearbeiten unter „Übergabe Babtec“ wieder öffnen.`;
    }
    for (const [key, panel] of panels) if (key !== "uebergabe" && key !== "zeichnung") panel.inert = locked();
    workbench?.setLocked(locked());
    ctx.setCrumbs([{ label: "Erstbemusterung", href: "#erstbemusterung" },
      { label: `${sample.info.babtecNo || sample.number}${sample.meta.part ? ` · ${sample.meta.part}` : ""}` }]);
  }

  function show(key, { focus = false } = {}) {
    tab = key;
    history.replaceState(null, "", `#erstbemusterung/${sample.id}/${key}`);
    root.querySelectorAll("[data-tab]").forEach(button => {
      const active = button.dataset.tab === key;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    });
    for (const [name, panel] of panels) panel.hidden = name !== key;
    const panel = panels.get(key);
    if (key === "zeichnung") {
      if (!workbench) {
        workbench = createWorkbench(panel, {
          sample,
          save: persist,
          readDrawing: () => getFile(drawingKey(sample.id)),
          storeDrawing: (bytes, name) => putFile(drawingKey(sample.id), { name, type: "application/pdf", data: bytes }),
        });
        workbench.setLocked(locked());
      } else {
        workbench.refresh();
        workbench.resize();
      }
    } else {
      renderers[key](panel);
    }
    root.querySelector(`[data-tab="${key}"]`).scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus) root.querySelector(`[data-tab="${key}"]`).focus();
    updateHeader();
  }

  /* ----- 1 Planung ----- */
  function renderPlanning(panel) {
    const info = sample.info;
    const input = (path, label, attributes = "") => {
      const [group, key] = path.split(".");
      return `<label class="field"><span>${label}</span><input data-path="${path}" value="${esc(sample[group][key])}" autocomplete="off" ${attributes}></label>`;
    };
    panel.innerHTML = `
      <form class="form-sections" autocomplete="off">
        <p class="note">${icon("info")}<span>QS-Check dient der Vorbereitung. Lieferdaten, Bewertung, Freigabe und Maßnahmen führst du in Babtec – hier steht nur, was zum Planen und Erstellen der Nachweise nötig ist.</span></p>
        <section class="card form-card">
          <h2>${icon("caliper")}Teil</h2>
          <div class="form-grid">
            ${input("meta.part", "Teilenummer *", 'maxlength="40" required')}
            ${input("meta.description", "Teilebezeichnung *", 'maxlength="80"')}
            ${input("meta.drawing", "Zeichnungsnummer", 'maxlength="30"')}
            ${input("meta.revision", "Index / Revision", 'maxlength="20"')}
            ${input("info.material", "Werkstoff", 'maxlength="80"')}
          </div>
        </section>
        <section class="card form-card">
          <h2>${icon("stamp")}Bemusterung</h2>
          <div class="form-grid">
            ${input("info.babtecNo", "Babtec-Vorgangsnummer", 'maxlength="40" placeholder="falls schon angelegt"')}
            <label class="field"><span>Interne Nummer</span><input value="${esc(sample.number)}" readonly></label>
            <label class="field"><span>Anlass</span><select data-path="info.reason">${optionTags(reasons, info.reason)}</select></label>
            <label class="field"><span>Vorlagestufe / Prüfumfang</span><select data-path="info.level">${optionTags(levels, info.level)}</select></label>
            ${input("info.quantity", "Prüflinge je Merkmal", 'type="number" min="1" max="200" inputmode="numeric"')}
            ${input("info.receivedDate", "Muster erwartet am", 'type="date"')}
            ${input("info.dueDate", "Übergabe an Babtec bis", 'type="date"')}
          </div>
          ${sample.previousNumber ? `<p class="note">${icon("info")}<span>Nachbemusterung zu <a href="#erstbemusterung/${esc(sample.previous)}">${esc(sample.previousNumber)}</a>.</span></p>` : ""}
        </section>
        <section class="card form-card">
          <h2>${icon("document")}Beteiligte</h2>
          <div class="form-grid">
            ${input("info.inspector", "Qualitätssicherung", 'maxlength="60"')}
            ${input("info.engineer", "Technik / Entwicklung", 'maxlength="60"')}
            ${input("info.supplier", "Lieferant / Fertigung", 'maxlength="80"')}
          </div>
          <label class="field"><span>Ziel und Besonderheiten der Bemusterung</span><textarea data-path="info.notes" rows="3" maxlength="2000" placeholder="z. B. geänderte Bohrung Pos. 4, Funktionsprüfung im Prüfstand der Technik">${esc(info.notes)}</textarea></label>
        </section>
        <div class="form-footer">
          <button class="btn primary" type="button" data-goto="zeichnung">Weiter zu Zeichnung & Merkmale ${icon("arrow")}</button>
          <button class="btn" type="button" data-export="plan">${icon("document")}Bemusterungsplan (PDF)</button>
          <span class="spacer"></span>
          <button class="btn" type="button" data-copy>${icon("document")}Als neue Bemusterung kopieren</button>
          <button class="btn danger-outline" type="button" data-delete>${icon("trash")}Löschen</button>
        </div>
      </form>`;
    const form = panel.querySelector("form");
    form.addEventListener("submit", event => event.preventDefault());
    form.addEventListener("input", ({ target }) => {
      if (!target.dataset.path) return;
      const [group, key] = target.dataset.path.split(".");
      sample[group][key] = target.value;
      if (target.dataset.path === "info.inspector") store.write("ui:inspector", target.value);
      persist();
    });
  }

  /* ----- 5 Messwerte ----- */
  function renderMeasurements(panel) {
    const summary = summarize(sample);
    if (!summary.features.length) {
      panel.innerHTML = `<div class="empty-state">${icon("caliper")}<strong>Noch keine Merkmale</strong>
        <span>Stemple zuerst die Merkmale auf der Zeichnung. Danach erfasst du hier die Messwerte aller Prüflinge.</span>
        <button class="btn primary" type="button" data-goto="zeichnung">Zur Zeichnung</button></div>`;
      return;
    }
    const columns = Math.max(summary.quantity, ...summary.rows.map(row => row.measurements.length));
    panel.innerHTML = `
      <div class="measure-toolbar card">
        <label class="inline-field">Prüflinge je Merkmal <input type="number" min="1" max="200" inputmode="numeric" id="measure-quantity" value="${summary.quantity}"></label>
        <span class="legend"><i class="dot ok"></i>i.O. <i class="dot danger"></i>n.i.O. <i class="dot muted"></i>offen</span>
        <span class="hint">Enter springt zum nächsten Merkmal desselben Prüflings. Werte lassen sich spaltenweise aus Excel einfügen.</span>
      </div>
      <div class="measure-scroll card">
        <table class="measure-table">
          <thead><tr><th scope="col" class="sticky">Merkmal</th>
            ${Array.from({ length: columns }, (_, index) => `<th scope="col" class="${index >= summary.quantity ? "extra" : ""}">P${index + 1}</th>`).join("")}
            <th scope="col">Ergebnis</th><th scope="col">x̄</th><th scope="col">s</th><th scope="col" title="Prozessfähigkeit ab 5 Werten berechnet, aussagekräftig ab etwa 25 Werten">Cpk</th></tr></thead>
          <tbody>${summary.features.map((item, rowIndex) => {
            const { row } = item;
            const limits = row.attributive ? (row.specification || "attributiv") : row.error ? row.error
              : `${formatMillimeters(row.minimum)} – ${formatMillimeters(row.maximum)} ${unitOf(row)}`;
            const cells = Array.from({ length: columns }, (_, index) => {
              const value = row.measurements[index];
              const state = value?.status ?? "missing";
              if (row.attributive) {
                const current = state === "pass" ? "i.O." : state === "fail" ? "n.i.O." : "";
                return `<td class="cell ${state}"><select data-row="${rowIndex}" data-col="${index}" aria-label="Merkmal ${row.number}, Prüfling ${index + 1}">
                  ${optionTags([["", "–"], ["i.O.", "i.O."], ["n.i.O.", "n.i.O."]], current)}</select></td>`;
              }
              return `<td class="cell ${state}"><input data-row="${rowIndex}" data-col="${index}" inputmode="decimal" autocomplete="off" spellcheck="false"
                value="${esc(value?.raw ?? "")}" aria-label="Merkmal ${row.number}, Prüfling ${index + 1}"></td>`;
            }).join("");
            return `<tr data-number="${row.number}">
              <th scope="row" class="sticky"><span class="measure-name"><b>${row.number}</b> ${esc(featureName(row))}${row.special ? `<span class="badge danger">${row.special === "CC" ? "CC" : "BM"}</span>` : ""}</span>
                <span class="measure-spec${row.error && !row.attributive ? " danger-text" : ""}">${esc(row.attributive ? "" : row.dimension)} ${esc(limits)}</span></th>
              ${cells}
              <td class="result" data-result></td><td class="num" data-mean></td><td class="num" data-s></td><td class="num" data-cpk></td></tr>`;
          }).join("")}</tbody>
        </table>
      </div>`;
    const table = panel.querySelector(".measure-table");
    const rows = summary.features.map(item => item.row);
    summary.features.forEach((_, index) => updateRow(index));

    function featureOf(index) {
      return sample.features.find(feature => feature.number === rows[index].number);
    }

    function updateRow(index) {
      const feature = featureOf(index);
      const [row] = characteristicRows([feature]);
      const result = summarize({ ...sample, features: [feature] }).features[0];
      const tr = table.tBodies[0].rows[index];
      tr.querySelectorAll("[data-col]").forEach(control => {
        const state = row.measurements[Number(control.dataset.col)]?.status ?? "missing";
        control.closest("td").className = `cell ${state}`;
      });
      const cell = tr.querySelector("[data-result]");
      cell.textContent = result.result === "pass" ? "i.O." : result.result === "fail" ? `n.i.O. (${result.counts.fail})` : `${result.measured}/${summary.quantity}`;
      cell.className = `result ${result.result}`;
      tr.querySelector("[data-mean]").textContent = formatNumber(result.stats.mean, 4);
      tr.querySelector("[data-s]").textContent = formatNumber(result.stats.s, 4);
      const cpk = tr.querySelector("[data-cpk]");
      cpk.textContent = formatNumber(result.stats.cpk, 2);
      cpk.className = `num ${result.stats.cpk === undefined ? "" : result.stats.cpk >= 1.33 ? "ok" : result.stats.cpk >= 1 ? "warn" : "danger"}`;
    }

    function setValue(index, column, value) {
      const feature = featureOf(index);
      const cells = (feature.readings ?? "").split(/\r\n?|\n|[;\t]/);
      while (cells.length <= column) cells.push("");
      cells[column] = value.trim();
      while (cells.length && cells.at(-1).trim() === "") cells.pop();
      feature.readings = cells.join("\n");
    }

    table.addEventListener("input", ({ target }) => {
      if (!target.dataset.row) return;
      setValue(Number(target.dataset.row), Number(target.dataset.col), target.value);
      updateRow(Number(target.dataset.row));
      persist();
    });
    table.addEventListener("paste", event => {
      const target = event.target.closest("input[data-row]");
      const text = event.clipboardData?.getData("text") ?? "";
      if (!target || !/[\n\t;]/.test(text.trim())) return;
      event.preventDefault();
      const lines = text.replace(/\r/g, "").split("\n").filter((line, index, all) => line !== "" || index < all.length - 1);
      const startRow = Number(target.dataset.row);
      const startColumn = Number(target.dataset.col);
      lines.forEach((line, lineIndex) => {
        line.split(/[\t;]/).forEach((value, columnIndex) => {
          const rowIndex = startRow + lineIndex;
          if (rowIndex >= rows.length) return;
          setValue(rowIndex, startColumn + columnIndex, value);
        });
      });
      persist();
      renderMeasurements(panel);
      ctx.toast("Werte eingefügt.", "ok");
    });
    table.addEventListener("keydown", event => {
      const target = event.target;
      if (event.key !== "Enter" || !target.dataset?.row) return;
      event.preventDefault();
      let rowIndex = Number(target.dataset.row) + (event.shiftKey ? -1 : 1);
      let column = Number(target.dataset.col);
      if (rowIndex >= rows.length) { rowIndex = 0; column += 1; }
      if (rowIndex < 0) { rowIndex = rows.length - 1; column -= 1; }
      table.querySelector(`[data-row="${rowIndex}"][data-col="${column}"]`)?.focus();
    });
    panel.querySelector("#measure-quantity").addEventListener("change", ({ target }) => {
      const value = Math.min(200, Math.max(1, Number.parseInt(target.value, 10) || 1));
      sample.info.quantity = String(value);
      persist();
      renderMeasurements(panel);
    });
  }


  /* ----- 3 Nachweise ----- */
  function renderChecks(panel) {
    const summary = summarize(sample);
    const level = levels.find(([key]) => key === sample.info.level)?.[1] ?? "";
    const wasOpen = Boolean(panel.querySelector(".check-more[open]"));
    const active = item => item.required || item.status !== "na" || item.note || item.files.length;
    const card = (item, compact) => `
        <article class="card check-card ${item.status}" data-check="${item.key}">
          <div class="check-head">
            <div><h3>${esc(item.label)} ${item.required ? '<span class="badge accent">Pflicht</span>' : ""}${item.late ? ' <span class="badge danger">Termin überschritten</span>' : ""}</h3>
              <p class="hint">${esc(item.hint)}</p></div>
            ${item.auto
              ? `<div class="check-auto"><span class="badge ${item.status === "ok" ? "ok" : item.status === "nok" ? "danger" : "muted"}">${checkStates.find(([key]) => key === item.status)[1]}</span>
                 <button class="btn small" type="button" data-goto="messwerte">Messwerte</button></div>`
              : `<div class="seg check-state" role="radiogroup" aria-label="Status ${esc(item.label)}">${checkStates.map(([key, label]) =>
                  `<button type="button" role="radio" data-state="${key}" aria-checked="${item.status === key}">${label}</button>`).join("")}</div>`}
          </div>
          ${compact ? "" : `
          <div class="check-fields">
            <label class="field"><span>Verantwortlich</span><input data-entry="owner" list="owner-list" value="${esc(item.owner)}" maxlength="60"></label>
            <label class="field"><span>Termin</span><input type="date" data-entry="due" value="${esc(item.due)}"></label>
            ${item.auto ? "" : `<label class="field check-note"><span>Hinweis</span><input data-entry="note" value="${esc(item.note)}" maxlength="500" placeholder="Nachweis-Nr., Prüfbericht, Absprache …"></label>`}
          </div>
          ${item.auto ? "" : `<div class="attachments">
            ${item.files.map(file => `<span class="attachment" data-file="${esc(file.id)}">${icon("document")}
              <button type="button" class="link-btn" data-open>${esc(file.name)}</button><span class="muted small">${formatBytes(file.size)}</span>
              <button type="button" class="icon-btn small" data-remove aria-label="${esc(file.name)} entfernen">${icon("close")}</button></span>`).join("")}
            <label class="btn small file-btn">${icon("upload")}Nachweis anhängen<input type="file" multiple data-attach></label>
          </div>`}`}
        </article>`;
    const optional = summary.checks.filter(item => !active(item));
    panel.innerHTML = `${ownerList}
      <p class="note">${icon("info")}<span>Vorlagestufe <b>${esc(level)}</b> (änderbar unter „Planung“). Lege mit der Technik fest, wer welchen Nachweis bis wann liefert. Angehängte Dateien kommen später ins Babtec-Paket.</span></p>
      <div class="check-list">${summary.checks.filter(active).map(item => card(item, false)).join("")}</div>
      ${optional.length ? `<details class="check-more"${wasOpen ? " open" : ""}><summary>Weitere Nachweise hinzunehmen (${optional.length})</summary>
        <div class="check-list">${optional.map(item => card(item, true)).join("")}</div></details>` : ""}`;

    const entry = key => (sample.checks[key] ??= { status: "", note: "", files: [], owner: checkItems.find(item => item.key === key).owner });
    panel.onclick = async event => {
      const cardNode = event.target.closest("[data-check]");
      if (!cardNode) return;
      const key = cardNode.dataset.check;
      const state = event.target.closest("[data-state]");
      if (state) {
        entry(key).status = state.dataset.state;
        persist();
        renderChecks(panel);
        panel.querySelector(`[data-check="${key}"] [data-state="${state.dataset.state}"]`)?.focus();
        return;
      }
      const file = event.target.closest("[data-file]");
      if (!file) return;
      const record = entry(key).files.find(item => item.id === file.dataset.file);
      if (event.target.closest("[data-open]")) {
        downloadStored(attachmentKey(sample.id, record.id), record.name).catch(error => ctx.toast(error.message, "error"));
      } else if (event.target.closest("[data-remove]") && window.confirm(`Nachweis „${record.name}“ entfernen?`)) {
        entry(key).files = entry(key).files.filter(item => item !== record);
        await deleteFile(attachmentKey(sample.id, record.id)).catch(() => {});
        persist();
        renderChecks(panel);
      }
    };
    panel.oninput = ({ target }) => {
      const cardNode = target.closest("[data-check]");
      if (!cardNode || !target.dataset.entry) return;
      entry(cardNode.dataset.check)[target.dataset.entry] = target.value;
      persist();
    };
    panel.onchange = async ({ target }) => {
      if (target.dataset.entry === "due") return renderChecks(panel);
      if (!target.matches("[data-attach]")) return;
      const key = target.closest("[data-check]").dataset.check;
      for (const file of target.files) {
        if (file.size > 50 * 1024 * 1024) {
          ctx.toast(`„${file.name}“ ist größer als 50 MB.`, "error");
          continue;
        }
        const fileId = newId();
        try {
          const saved = await putFile(attachmentKey(sample.id, fileId), { name: file.name, type: file.type, data: file });
          entry(key).files.push({ id: fileId, name: file.name, size: saved.size, type: saved.type });
          persist();
        } catch (error) {
          ctx.toast(error.message, "error");
        }
      }
      if (!disposed) renderChecks(panel);
    };
  }

  /* ----- 4 Abstimmung mit der Technik ----- */
  function renderClarifications(panel) {
    const summary = summarize(sample);
    const known = new Set(sample.findings.map(item => item.source).filter(Boolean));
    const suggestions = [
      ...summary.features.filter(item => item.row.error && !item.row.attributive).map(item => ({
        source: `tol:${item.row.number}`, feature: item.row.number, title: `Merkmal ${item.row.number}: Toleranz klären`,
        description: `${featureName(item.row)} ${item.row.dimension ?? ""}: ${item.row.error}`.trim() })),
      ...summary.specialFeatures.filter(item => !item.row.gauge?.trim()).map(item => ({
        source: `gauge:${item.row.number}`, feature: item.row.number, title: `Merkmal ${item.row.number}: Prüfmittel und Prüfmethode festlegen`,
        description: `${item.row.special === "CC" ? "Sicherheits-/Zulassungsmerkmal" : "Besonderes Merkmal"} – Prüfmittel, Prüfmethode und ggf. Fähigkeitsnachweis abstimmen.` })),
      ...summary.failed.map(item => ({
        source: `nok:${item.row.number}`, feature: item.row.number, title: `${featureFindingTitle(item.row)} – n.i.O.`,
        description: `${item.counts.fail} von ${item.measured} Prüflingen außerhalb der Toleranz${item.row.attributive ? "" : ` (${formatMillimeters(item.row.minimum)} – ${formatMillimeters(item.row.maximum)} ${unitOf(item.row)}; gemessen ${formatNumber(item.stats.min, 4)} – ${formatNumber(item.stats.max, 4)})`}. Funktion beeinträchtigt? Zeichnungsänderung oder Sonderfreigabe denkbar? Entscheidung in Babtec.` })),
    ].filter(item => !known.has(item.source));
    panel.innerHTML = `${ownerList}
      <p class="note">${icon("info")}<span>Offene Fragen zu Zeichnung, Toleranzen, Prüfmitteln und Nachweisen mit der Technik klären. Über „Weitergeben“ erstellst du eine Austauschdatei; die Technik öffnet sie in QS-Check, ergänzt Antworten und schickt sie zurück.</span></p>
      ${suggestions.length ? `<section class="card suggest-card">
        <h2>${icon("info")}Vorschläge</h2>
        <p class="hint">Aus unklaren Toleranzen, besonderen Merkmalen ohne Prüfmittel und n.i.O.-Ergebnissen.</p>
        <ul class="suggest-list">${suggestions.map((item, index) => `<li><span>${esc(item.title)}</span>
          <button class="btn small" type="button" data-suggest="${index}">${icon("plus")}Aufnehmen</button></li>`).join("")}</ul>
        ${suggestions.length > 1 ? `<button class="btn small" type="button" data-suggest-all>Alle aufnehmen</button>` : ""}
      </section>` : ""}
      <div class="findings">${sample.findings.length ? sample.findings.map(finding => `
        <article class="card finding ${finding.status === "done" ? "done" : ""}" data-finding="${esc(finding.id)}">
          <div class="finding-head">
            <input class="finding-title" data-field="title" value="${esc(finding.title)}" placeholder="Thema (kurz)" maxlength="120" aria-label="Thema">
            <select data-field="status" aria-label="Status">${optionTags([["open", "Offen"], ["done", "Geklärt"]], finding.status)}</select>
            <button class="icon-btn" type="button" data-remove aria-label="Klärungspunkt entfernen">${icon("trash")}</button>
          </div>
          <div class="form-grid">
            <label class="field span-2"><span>Sachverhalt / Frage</span><textarea data-field="description" rows="2" maxlength="2000">${esc(finding.description)}</textarea></label>
            <label class="field span-2"><span>Ergebnis / Festlegung</span><textarea data-field="action" rows="2" maxlength="2000" placeholder="z. B. Toleranz ±0,2 gilt, Prüfung mit Lehrdorn Ø8 H7">${esc(finding.action)}</textarea></label>
            <label class="field"><span>Verantwortlich</span><input data-field="owner" list="owner-list" value="${esc(finding.owner)}" maxlength="60"></label>
            <label class="field"><span>Termin</span><input type="date" data-field="due" value="${esc(finding.due)}"></label>
          </div>
        </article>`).join("") : `<div class="empty-state small">${icon("shield")}<strong>Keine Klärungspunkte</strong><span>Halte hier fest, was mit der Technik abzustimmen ist.</span></div>`}</div>
      <div class="form-footer"><button class="btn" type="button" data-add>${icon("plus")}Klärungspunkt hinzufügen</button>
        <button class="btn" type="button" data-share>${icon("download")}An Technik weitergeben</button></div>`;

    panel.onclick = event => {
      const suggestion = event.target.closest("[data-suggest]");
      if (suggestion) {
        sample.findings.push(newFinding(suggestions[Number(suggestion.dataset.suggest)]));
      } else if (event.target.closest("[data-suggest-all]")) {
        suggestions.forEach(item => sample.findings.push(newFinding(item)));
      } else if (event.target.closest("[data-add]")) {
        sample.findings.push(newFinding());
      } else if (event.target.closest("[data-remove]")) {
        const findingId = event.target.closest("[data-finding]").dataset.finding;
        if (!window.confirm("Diesen Klärungspunkt entfernen?")) return;
        sample.findings = sample.findings.filter(item => item.id !== findingId);
      } else return;
      persist();
      renderClarifications(panel);
      if (event.target.closest("[data-add]")) panel.querySelector(".finding:last-of-type .finding-title")?.focus();
    };
    panel.oninput = ({ target }) => {
      const cardNode = target.closest("[data-finding]");
      if (!cardNode || !target.dataset.field) return;
      const finding = sample.findings.find(item => item.id === cardNode.dataset.finding);
      finding[target.dataset.field] = target.value;
      if (target.dataset.field === "status") cardNode.classList.toggle("done", target.value === "done");
      persist();
    };
  }

  /* ----- 6 Übergabe an Babtec ----- */
  function renderHandover(panel) {
    const summary = summarize(sample);
    const issues = readiness(sample, summary);
    const todos = issues.filter(item => item.kind === "todo");
    const notes = issues.filter(item => item.kind === "info");
    const handover = sample.handover;
    const closed = locked();
    const kpis = [
      ["Merkmale", summary.features.length, ""], ["i.O.", summary.passed.length, "ok"], ["n.i.O.", summary.failed.length, summary.failed.length ? "danger" : ""],
      ["Nachweise offen", summary.openChecks.length, summary.openChecks.length ? "warn" : ""], ["Klärungen offen", summary.openFindings.length, summary.openFindings.length ? "warn" : ""],
    ];
    const files = summary.checks.reduce((sum, item) => sum + (item.auto ? 0 : item.files.length), 0);
    panel.innerHTML = `
      <div class="decision-layout">
        <div class="decision-main">
          <dl class="kpi-row">${kpis.map(([label, value, tone]) => `<div class="kpi ${tone}"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
          <section class="card">
            <h2>${icon("shield")}Vorbereitungsstand</h2>
            ${todos.length ? `<ul class="issue-list">${todos.map(issue => `<li>${icon("info")}<span>${esc(issue.text)}</span>
              <button class="btn small" type="button" data-goto="${issue.tab}">Öffnen</button></li>`).join("")}</ul>`
              : `<p class="note ok">${icon("shield")}<span>Alles vorbereitet: Merkmale gemessen, Nachweise vollständig, Klärungen abgeschlossen.</span></p>`}
            ${notes.map(issue => `<p class="note">${icon("info")}<span>${esc(issue.text)}</span></p>`).join("")}
          </section>
          <section class="card">
            <h2>${icon("upload")}Übergabe</h2>
            <ol class="handover-steps">
              <li>Babtec-Paket herunterladen (rechts) und entpacken.</li>
              <li>In Babtec den Bemusterungsvorgang öffnen bzw. anlegen und die Dateien hochladen – <code>Inhalt.txt</code> sagt, wofür jede Datei gedacht ist.</li>
              <li>Bewertung und Freigabe in Babtec durchführen, dann hier als übergeben markieren.</li>
            </ol>
            <fieldset class="form-grid" ${closed ? "disabled" : ""}>
              <label class="field"><span>Babtec-Vorgangsnummer</span><input data-info="babtecNo" value="${esc(sample.info.babtecNo)}" maxlength="40"></label>
              <label class="field"><span>Übergeben durch</span><input data-handover="by" value="${esc(handover.by || sample.info.inspector)}" maxlength="60"></label>
              <label class="field span-2"><span>Bemerkung</span><input data-handover="note" value="${esc(handover.note)}" maxlength="500" placeholder="z. B. Werkstoffzeugnis wird vom Lieferanten direkt in Babtec ergänzt"></label>
            </fieldset>
            <div class="button-row">
              ${closed
                ? `<button class="btn" type="button" data-reopen>${icon("back")}Wieder öffnen</button>
                   <button class="btn" type="button" data-resample>${icon("plus")}Nachbemusterung anlegen</button>
                   <button class="btn danger-outline" type="button" data-delete>${icon("trash")}Lokal löschen</button>`
                : `<button class="btn primary" type="button" data-close>${icon("shield")}Als an Babtec übergeben markieren</button>`}
            </div>
            ${closed ? `<p class="hint">Nach der Übergabe kannst du die Bemusterung hier löschen – die Unterlagen liegen in Babtec.</p>` : ""}
          </section>
        </div>
        <aside class="card decision-side">
          <h2>${icon("download")}Unterlagen</h2>
          <p class="hint">Das Paket enthält alle Dokumente mit einheitlichen Dateinamen${files ? ` und ${files} Nachweis-Datei${files === 1 ? "" : "en"}` : ""} sowie ein Inhaltsverzeichnis.</p>
          <div class="stack">
            <button class="btn primary full" type="button" data-export="package">${icon("download")}Babtec-Paket (ZIP)</button>
            <button class="btn full" type="button" data-export="report">${icon("document")}Prüfbericht (PDF)</button>
            <button class="btn full" type="button" data-export="pdf">${icon("stamp")}Gestempelte Zeichnung (PDF)</button>
            <button class="btn full" type="button" data-export="excel">${icon("extract")}Merkmalliste (Excel)</button>
            <button class="btn full" type="button" data-export="qdas">${icon("database")}Q-DAS (${sample.features.some(feature => feature.readings?.trim()) ? ".dfq" : ".dfd"})</button>
            <button class="btn full" type="button" data-export="plan">${icon("document")}Bemusterungsplan (PDF)</button>
          </div>
          <p class="hint" id="export-status" role="status"></p>
        </aside>
      </div>`;

    panel.oninput = ({ target }) => {
      if (target.dataset.info) sample.info[target.dataset.info] = target.value;
      else if (target.dataset.handover) handover[target.dataset.handover] = target.value;
      else return;
      persist();
    };
    panel.onchange = ({ target }) => {
      if (target.dataset.info) renderHandover(panel);
    };
    panel.onclick = event => {
      if (event.target.closest("[data-close]")) {
        if (todos.length && !window.confirm(`Es sind noch ${todos.length} Punkte offen:\n\n• ${todos.map(item => item.text).join("\n• ")}\n\nTrotzdem als übergeben markieren?`)) return;
        handover.by ||= sample.info.inspector;
        handover.closedAt = today();
        persist();
        renderHandover(panel);
        ctx.toast(`${sample.info.babtecNo || sample.number} als an Babtec übergeben markiert.`, "ok");
      } else if (event.target.closest("[data-reopen]")) {
        handover.closedAt = "";
        persist();
        renderHandover(panel);
      } else if (event.target.closest("[data-resample]")) {
        const next = resampleFrom(sample, loadSamples(store));
        store.write(sampleKey(next.id), next);
        copyDrawing(sample.id, next.id).finally(() => { location.hash = `#erstbemusterung/${next.id}/planung`; });
      }
    };
  }

  async function documents(kinds) {
    const summary = summarize(sample);
    const base = exportBaseName(fileBase(sample));
    const drawing = sample.drawing?.hash ? await getFile(drawingKey(sample.id)).catch(() => null) : null;
    const bytes = drawing ? new Uint8Array(await drawing.data.arrayBuffer()) : null;
    const includeMeasurements = sample.features.some(feature => feature.readings?.trim());
    const result = [];
    for (const kind of kinds) {
      if (kind === "report") {
        result.push({ kind, name: `${base}_Pruefbericht.pdf`, type: "application/pdf", data: await sampleReport(sample, summary, { drawingBytes: bytes }),
          use: "Prüfbericht mit Messwerten, Nachweisstatus, Klärungspunkten und gestempelter Zeichnung – als Dokument zum Bemusterungsvorgang." });
      } else if (kind === "plan") {
        result.push({ kind, name: `${base}_Bemusterungsplan.pdf`, type: "application/pdf", data: await sampleReport(sample, summary, { drawingBytes: bytes, mode: "plan" }),
          use: "Bemusterungsplan: mit der Technik abgestimmte Merkmale, Prüfmittel und Nachweise – als Dokument." });
      } else if (!summary.features.length) {
        if (kinds.length === 1) throw new Error("Zuerst Merkmale auf der Zeichnung stempeln.");
      } else if (kind === "pdf") {
        if (!bytes) {
          if (kinds.length === 1) throw new Error("Die Zeichnung ist in diesem Browser nicht gespeichert. Bitte unter „Zeichnung & Merkmale“ erneut öffnen.");
          continue;
        }
        result.push({ kind, name: `${base}_Zeichnung_gestempelt.pdf`, type: "application/pdf", data: await stampedPdf(bytes, summary.rows, undefined, sample.meta),
          use: "Gestempelte Zeichnung (Ballon-Zeichnung) mit Merkmalsnummern – als Dokument." });
      } else if (kind === "excel") {
        result.push({ kind, name: `${base}_Merkmalliste.xlsx`, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          data: await excelPlan(sample.meta, summary.rows),
          use: "Merkmalliste mit Grenzwerten, Prüfmitteln und allen Einzelwerten – für den Merkmals-/Messwertimport oder als Dokument." });
      } else if (kind === "qdas") {
        result.push({ kind, name: `${base}_${includeMeasurements ? "Messwerte.dfq" : "Pruefplan.dfd"}`, type: "text/plain;charset=utf-8",
          data: qdasPlan(sample.meta, summary.rows, { includeMeasurements }),
          use: "Q-DAS-Datei mit Merkmalen und Messwerten – für den Messwertimport, sofern in Babtec eingerichtet." });
      }
    }
    return { summary, base, list: result };
  }

  async function exportFile(kind, button) {
    const status = root.querySelector("#export-status");
    button.disabled = true;
    if (status) status.textContent = "Wird erstellt …";
    try {
      if (kind === "package") {
        await exportPackage();
      } else {
        const [item] = (await documents([kind])).list;
        downloadExport(item.data, item.name, item.type);
        ctx.toast("Export erstellt.", "ok");
      }
    } catch (error) {
      ctx.toast(error.message || "Der Export ist fehlgeschlagen.", "error");
    } finally {
      if (status) status.textContent = "";
      button.disabled = false;
    }
  }

  async function exportPackage() {
    const [Zip, { summary, base, list }] = await Promise.all([loadZip(), documents(["report", "pdf", "excel", "qdas", "plan"])]);
    const zip = new Zip();
    const used = new Set();
    const entries = [];
    const add = (path, data, use) => {
      let unique = path;
      for (let index = 2; used.has(unique.toLowerCase()); index++) unique = path.replace(/(\.[^./]+)?$/, ext => `_${index}${ext}`);
      used.add(unique.toLowerCase());
      zip.file(unique, data);
      entries.push({ path: unique, use });
    };
    list.forEach(item => add(item.name, item.data, item.use));
    let missing = 0;
    for (const check of summary.checks) {
      if (check.auto) continue;
      for (const file of check.files) {
        const record = await getFile(attachmentKey(sample.id, file.id)).catch(() => null);
        if (!record) { missing++; continue; }
        add(`Nachweise/${safeFileName(asciiName(check.label))}/${safeFileName(file.name)}`, record.data, `Nachweis „${check.label}“ (${stateLabel(check.status)}) – als Dokument.`);
      }
    }
    zip.file("Inhalt.txt", handoverIndex(sample, summary, entries));
    downloadExport(await zip.generateAsync({ type: "uint8array" }), `${base}_Babtec.zip`, "application/zip");
    ctx.toast(missing ? `Paket erstellt – ${missing} Nachweis-Datei(en) fehlen in diesem Browser.` : "Babtec-Paket erstellt. Nach dem Hochladen hier als übergeben markieren.", missing ? "error" : "ok");
  }

  async function copyDrawing(from, to) {
    try {
      const record = await getFile(drawingKey(from));
      if (record) await putFile(drawingKey(to), record);
    } catch {
      // The follow-up sampling asks for the drawing again.
    }
  }

  const renderers = {
    planung: renderPlanning, nachweise: renderChecks, abstimmung: renderClarifications, messwerte: renderMeasurements, uebergabe: renderHandover,
  };

  root.addEventListener("click", event => {
    const tabButton = event.target.closest("[data-tab]");
    if (tabButton) return show(tabButton.dataset.tab);
    const goto = event.target.closest("[data-goto]");
    if (goto) {
      show(goto.dataset.goto, { focus: true });
      window.scrollTo(0, 0);
      return;
    }
    const exporter = event.target.closest("[data-export]");
    if (exporter) return exportFile(exporter.dataset.export, exporter);
    if (event.target.closest("[data-share]")) return shareSample(sample, ctx);
    if (event.target.closest("[data-copy]")) {
      const next = resampleFrom(sample, loadSamples(store));
      next.info.reason = sample.info.reason;
      delete next.previous;
      delete next.previousNumber;
      store.write(sampleKey(next.id), next);
      copyDrawing(sample.id, next.id).finally(() => { location.hash = `#erstbemusterung/${next.id}/planung`; });
    }
    if (event.target.closest("[data-delete]")) {
      if (!window.confirm(`${sample.info.babtecNo || sample.number} mit Zeichnung, Messwerten und Nachweisen in diesem Browser endgültig löschen?`)) return;
      store.remove(sampleKey(sample.id));
      deleteFiles(`${sampleKey(sample.id)}:`).catch(() => {});
      ctx.toast(`${sample.number} gelöscht.`, "ok");
      location.hash = "#erstbemusterung";
    }
  });
  root.querySelector(".steps").addEventListener("keydown", event => {
    const index = tabs.findIndex(([key]) => key === tab);
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : -2;
    if (next === -2 || !tabs[next]) return;
    event.preventDefault();
    show(tabs[next][0], { focus: true });
  });

  show(tab);
  return () => {
    disposed = true;
    cancelAnimationFrame(headerFrame);
    workbench?.dispose();
  };
}

const stateLabel = key => checkStates.find(([value]) => value === key)?.[1] ?? key;

function mount(root, store, ctx) {
  const [id, tab] = ctx.params ?? [];
  return id ? mountDetail(root, store, ctx, id, tab) : mountList(root, store, ctx);
}

export const inspectionModule = {
  id: "erstbemusterung",
  title: "Erstbemusterung",
  description: "Bemusterungen mit der Technik planen, Merkmale und Nachweise vorbereiten und die Unterlagen gesammelt nach Babtec übergeben.",
  icon: "stamp",
  mount,
};

/** Creates an empty sample and returns its route. */
export function newSampleRoute(store) {
  const sample = createSample(loadSamples(store), { info: { inspector: store.read("ui:inspector") ?? "" } });
  store.write(sampleKey(sample.id), sample);
  return `#erstbemusterung/${sample.id}/planung`;
}

import {
  characteristicRows, drawingSuggestions, evaluateCharacteristic, exportBaseName, featureName, featureType, featureTypes,
  inferFeatureType, measurementSeries, nextStampNumber, parseDrawingDimension, qdasPlan,
} from "./inspection-data.mjs";
import {
  downloadExport, excelControlPlan, excelEvidenceList, excelPlan, excelSupplierSheet, readMeasurements,
} from "./inspection-export.mjs";
import { openDrawing, stampedPdf, stampPosition, stampRadius } from "./inspection-pdf.mjs";
import { positionDivider, preparePdfCanvas } from "./pdf-workbench.mjs";
import { formatMillimeters, scale } from "./tolerance.mjs";
import { standards } from "./tolerance-standards.mjs";
import { deleteFiles, fromBase64, getFile, listFiles, putFile, toBase64 } from "./files.mjs";
import {
  advance, createSample, decisions, featureFindingTitle, fileBase, formatDate, formatNumber, gate1Checks, gate2Checks, inspectionChecks, lanes,
  migrateLegacyDraft, newFinding, normalizeSample, owners, procedureLabel, procedures, reasons, receivedStates, requirements, resampleFrom,
  resultStates, samplePrefix, specials, stages, summarize, today, unitOf,
} from "./sample-data.mjs";
import { packSample, unpackSample } from "./sample-share.mjs";
import { coverSheet, evidenceRequest, inspectionReport, orderDocument } from "./sample-report.mjs";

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
  ["ablauf", "Ablauf"],
  ["auftrag", "Auftrag"],
  ["zeichnung", "Zeichnung & Merkmale"],
  ["nachweise", "Nachweise"],
  ["messwerte", "Messwerte"],
  ["dokumente", "Dokumente"],
];
// Bereiche früherer Versionen führen zum passenden Reiter.
const formerTabs = {
  stammdaten: "auftrag", planung: "auftrag", abstimmung: "auftrag", abweichungen: "auftrag",
  pruefumfang: "nachweise", entscheidung: "ablauf", uebergabe: "ablauf",
};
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
const laneOrder = ["Kunde", "Technik", "QS", "Lieferant"];
const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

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

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return today(date);
}

/** Nächster Termin, der für den aktuellen Schritt zählt. */
export function nextDeadline(sample, summary) {
  if (summary.closed) return `Freigegeben ${formatDate(sample.flow.release.date)}`;
  if (summary.overdueText) return summary.overdueText;
  if (["request", "gate1", "order", "delivery", "gate2"].includes(summary.stage.key) && sample.info.sampleDue) return `Muster bis ${formatDate(sample.info.sampleDue)}`;
  if (summary.stage.key === "decision" && summary.lastSubmission?.responseDue) return `Rückmeldung bis ${formatDate(summary.lastSubmission.responseDue)}`;
  return sample.info.dueDate ? `Freigabe bis ${formatDate(sample.info.dueDate)}` : "Ohne Termin";
}

async function downloadStored(key, fallbackName) {
  const record = await getFile(key);
  if (!record) throw new Error("Die Datei ist in diesem Browser nicht mehr vorhanden.");
  downloadExport(record.data, record.name || fallbackName, record.type || "application/octet-stream");
}

/* ---------- Austausch zwischen Technik und QS ---------- */

async function shareSample(sample, ctx) {
  const prefix = `${sampleKey(sample.id)}:`;
  let files = [];
  try {
    const records = (await listFiles()).filter(file => file.key.startsWith(prefix));
    files = await Promise.all(records.map(async file => ({ key: file.key, name: file.name, type: file.type, base64: await toBase64(file.data) })));
  } catch {
    ctx.toast("Die Zeichnung konnte nicht gelesen werden – die Datei enthält nur die Eingaben.", "error");
  }
  downloadExport(JSON.stringify(packSample(sample, files)), `${exportBaseName(fileBase(sample))}.qscheck.json`, "application/json");
  ctx.toast("Austauschdatei erstellt. Per E-Mail oder Laufwerk an Technik bzw. QS weitergeben.", "ok");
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
  const atLane = lane => open.filter(sample => summaries.get(sample.id).stage.lane === lane).length;
  const kpis = [
    ["Bei Technik", atLane("Technik"), "violet"], ["Bei QS", atLane("QS"), "accent"], ["Beim Lieferanten", atLane("Lieferant"), "teal"],
    ["Beim Kunden", atLane("Kunde"), "warn"], ["Überfällig", open.filter(sample => summaries.get(sample.id).overdue).length, "danger"],
  ];
  root.innerHTML = `
    <section class="page samples" aria-labelledby="samples-title">
      <div class="hero">
        <div>
          <p class="eyebrow">Erstbemusterung · PPAP / VDA 2</p>
          <h1 id="samples-title">Bemusterungen</h1>
          <p class="page-intro">Vom Auftrag der Technik über zwei Prüfpunkte, Lieferung und Prüfung bis zur Freigabe durch den Kunden und zur Serienfreigabe. Nachweise legst du weiterhin in Babtec an – QS-Check erstellt die PDF- und Excel-Dokumente dafür.</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary large" type="button" data-new>${icon("plus")}Neue Bemusterung</button>
          <label class="btn large file-btn" title="Austauschdatei (.qscheck.json) öffnen">${icon("upload")}Datei öffnen<input type="file" accept=".json,application/json" data-import></label>
        </div>
      </div>
      <dl class="kpi-row">${kpis.map(([label, value, tone]) => `<div class="kpi ${tone}"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
      <div class="list-toolbar">
        <div class="seg" role="radiogroup" aria-label="Filter">
          ${[["open", "Offen"], ["closed", "Freigegeben"], ["all", "Alle"]].map(([key, label]) =>
            `<button type="button" role="radio" data-filter="${key}" aria-checked="${key === filter}">${label}</button>`).join("")}
        </div>
        <label class="search-field">${icon("search")}<span class="sr-only">Suchen</span>
          <input type="search" id="sample-search" placeholder="Teil, Babtec-Nr., Lieferant, Kunde …" autocomplete="off"></label>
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
        sample.info.customer, sample.info.engineer, sample.info.inspector].some(value => value?.toLocaleLowerCase("de-DE").includes(query));
    }).sort((left, right) => {
      if (filter !== "open") return 0;
      return summaries.get(right.id).overdue - summaries.get(left.id).overdue || (left.info.dueDate || "9999").localeCompare(right.info.dueDate || "9999");
    });
    if (!visible.length) {
      list.innerHTML = `<div class="empty-state">${icon("stamp")}<strong>${samples.length ? "Keine passenden Bemusterungen" : "Noch keine Bemusterung angelegt"}</strong>
        <span>${samples.length ? "Filter oder Suche anpassen." : "Die Technik legt den Bemusterungsauftrag an und übergibt ihn an die QS – oder öffne eine Austauschdatei, die dir jemand geschickt hat."}</span>
        ${samples.length ? "" : `<button class="btn primary" type="button" data-new>${icon("plus")}Neue Bemusterung</button>`}</div>`;
      return;
    }
    list.innerHTML = visible.map(sample => {
      const summary = summaries.get(sample.id);
      return `<a class="sample-row" href="#erstbemusterung/${esc(sample.id)}">
        <span class="sample-row-main">
          <span class="sample-row-number">${esc(sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : sample.number)}<span class="badge ${summary.status.tone}">${esc(summary.status.label)}</span></span>
          <span class="sample-row-title">${esc(sampleTitle(sample))}</span>
          <span class="sample-row-meta">${esc([sample.info.supplier, procedures[sample.info.standard].short, sample.info.customer ? `Kunde: ${sample.info.customer}` : ""].filter(Boolean).join(" · "))}</span>
        </span>
        <span class="sample-row-side">
          <span class="sample-row-due${summary.overdue ? " overdue" : ""}">${esc(nextDeadline(sample, summary))}</span>
          <span class="progress" title="Schritt ${Math.min(summary.stageIndex + 1, stages.length)} von ${stages.length}"><span style-width="${summary.progress}"></span></span>
          <span class="sample-row-count">${summary.features.length} Merkmale · ${summary.missing.length ? `${summary.missing.length} Nachweise offen` : "Nachweise vollständig"}${summary.failed.length ? ` · <b class="danger-text">${summary.failed.length} n.i.O.</b>` : ""}</span>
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
      location.hash = `#erstbemusterung/${sample.id}/ablauf`;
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
  let tab = tabs.some(([key]) => key === requested) ? requested : "ablauf";
  let workbench, headerFrame, disposed = false;
  let evidenceFilter = store.read("ui:evidence-filter") === "all" ? "all" : "required";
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
          <button class="btn small" type="button" data-share title="Austauschdatei mit Zeichnung für Technik bzw. QS erstellen">${icon("download")}Weitergeben</button>
        </div>
      </header>
      <nav class="steps" role="tablist" aria-label="Bereiche">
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
    return Boolean(sample.flow.release.date);
  }

  function updateHeader() {
    if (disposed) return;
    const summary = summarize(sample);
    root.querySelector(".sample-number").textContent = sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : sample.number;
    root.querySelector(".sample-name").textContent = sampleTitle(sample);
    root.querySelector(".sample-sub").textContent = [sample.info.supplier, procedureLabel(sample.info), nextDeadline(sample, summary)].filter(Boolean).join(" · ");
    const badge = root.querySelector("#sample-status");
    badge.className = `badge ${summary.overdue ? "danger" : summary.status.tone}`;
    badge.textContent = summary.overdue ? `${summary.status.label} · ${summary.overdueText}` : summary.status.label;
    root.querySelector("#sample-progress").style.width = `${summary.progress}%`;
    root.querySelector("#sample-progress-text").textContent = summary.closed ? "Abgeschlossen" : `Schritt ${summary.stageIndex + 1} von ${stages.length}`;
    const counts = {
      ablauf: summary.closed ? "" : summary.stage.lane,
      zeichnung: summary.features.length || "",
      nachweise: summary.missing.length ? `${summary.missing.length} offen` : "",
      auftrag: summary.openFindings.length ? `${summary.openFindings.length} Klärung` : "",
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
      banner.textContent = `Serie am ${formatDate(sample.flow.release.date)}${sample.flow.release.by ? ` von ${sample.flow.release.by}` : ""} freigegeben. Zum Bearbeiten unter „Ablauf“ wieder öffnen.`;
    }
    for (const [key, panel] of panels) if (key !== "ablauf" && key !== "zeichnung" && key !== "dokumente") panel.inert = locked();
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

  const checklist = items => `<ul class="checklist">${items.map(item => `<li class="${item.ok ? "ok" : "missing"}">
      <span class="check-mark" aria-hidden="true">${item.ok ? "✓" : "!"}</span><span>${esc(item.text)}</span>
      ${item.ok || !item.tab ? "" : `<button class="btn small" type="button" data-goto="${item.tab}">Öffnen</button>`}</li>`).join("")}</ul>`;
  const docButton = (kind, text, primary = false) => `<button class="btn${primary ? " primary" : ""}" type="button" data-export="${kind}">${icon(kind.endsWith("xlsx") ? "extract" : "document")}${text}</button>`;
  const field = (name, text, value = "", attributes = "") => `<label class="field"><span>${text}</span><input data-flow="${name}" value="${esc(value)}" autocomplete="off" ${attributes}></label>`;

  /* ----- 1 Ablauf ----- */
  function renderFlow(panel) {
    const summary = summarize(sample);
    const flow = sample.flow;
    const last = summary.lastSubmission;
    const returns = key => flow.events.filter(event => event.stage === key && /zurück an Technik|Nachforderung/.test(event.text)).length;
    const meta = {
      request: flow.requested ? `übergeben ${formatDate(flow.requested)}` : "",
      gate1: flow.gate1.date ? `ja · ${formatDate(flow.gate1.date)}${flow.gate1.by ? ` · ${flow.gate1.by}` : ""}` : returns("gate1") ? `${returns("gate1")}× zurück an Technik` : "",
      order: flow.order.date ? `bestellt ${formatDate(flow.order.date)}${flow.order.number ? ` · ${flow.order.number}` : ""}` : "",
      delivery: flow.delivery.date ? `eingegangen ${formatDate(flow.delivery.date)}` : sample.info.sampleDue ? `bis ${formatDate(sample.info.sampleDue)}` : "",
      gate2: flow.gate2.date ? `ja · ${formatDate(flow.gate2.date)}` : returns("gate2") ? `${returns("gate2")}× nachgefordert` : "",
      inspection: last ? `${flow.submissions.length}. Vorlage ${formatDate(last.date)}` : "",
      decision: last?.decision ? `${decisions[last.decision].label} · ${formatDate(last.decisionDate)}` : last ? `Rückmeldung bis ${formatDate(last.responseDue)}` : "",
      release: flow.release.date ? `freigegeben ${formatDate(flow.release.date)}` : "",
    };
    panel.innerHTML = `${ownerList}
      <section class="card flow-board" aria-label="Ablauf der Erstbemusterung">
        <div class="flow-lanes" aria-hidden="true">${laneOrder.map(lane => `<span class="lane-${lane}">${lane}</span>`).join("")}</div>
        <ol class="flow-steps">${stages.map((stage, index) => {
          const state = index < summary.stageIndex ? "done" : index === summary.stageIndex ? "current" : "todo";
          return `<li class="flow-step lane-${stage.lane} ${state}${stage.gate ? " gate" : ""}" data-lane="${laneOrder.indexOf(stage.lane) + 1}" data-row="${index + 1}">
            <span class="lane-tag">${stage.lane}</span>
            <strong>${esc(stage.title)}</strong><span class="flow-sub">${esc(stage.sub)}</span>
            <span class="flow-meta">${esc(meta[stage.key])}</span></li>`;
        }).join("")}</ol>
      </section>
      <section class="card flow-action" id="flow-action">${actionCard(summary)}</section>
      <section class="card">
        <h2>${icon("info")}Verlauf</h2>
        ${flow.events.length ? `<ol class="event-list">${[...flow.events].reverse().map(event => `<li><time>${esc(formatStamp(event.at))}</time>
          <span class="badge ${lanes[stages.find(item => item.key === event.stage)?.lane ?? "QS"].tone}">${esc(stages.find(item => item.key === event.stage)?.title ?? "")}</span>
          <span>${esc(event.text)}${event.by ? ` <span class="muted">– ${esc(event.by)}</span>` : ""}</span></li>`).join("")}</ol>`
          : `<p class="hint">Noch keine Schritte erledigt.</p>`}
      </section>`;
    panel.querySelectorAll(".flow-step").forEach(step => {
      step.style.gridColumn = step.dataset.lane;
      step.style.gridRow = step.dataset.row;
    });
    panel.onclick = event => {
      const button = event.target.closest("[data-advance]");
      if (button) return runAction(panel, button.dataset.advance);
      if (event.target.closest("[data-resample]")) {
        const next = resampleFrom(sample, loadSamples(store));
        store.write(sampleKey(next.id), next);
        copyDrawing(sample.id, next.id).finally(() => { location.hash = `#erstbemusterung/${next.id}/auftrag`; });
      }
    };
    panel.oninput = ({ target }) => {
      if (target.dataset.info) {
        sample.info[target.dataset.info] = target.value;
        persist();
      }
    };
  }

  function actionCard(summary) {
    const flow = sample.flow;
    const stage = summary.stage;
    const last = summary.lastSubmission;
    const qs = sample.info.inspector;
    const back = `<button class="btn small subtle" type="button" data-advance="back">${icon("back")}Schritt zurück</button>`;
    const head = (text, hint) => `<div class="flow-action-head"><span class="badge ${lanes[stage.lane]?.tone ?? "ok"}">${stage.lane}</span>
      <h2>${esc(text)}</h2></div>${hint ? `<p class="hint">${hint}</p>` : ""}`;
    const babtec = text => `<p class="note babtec">${icon("database")}<span><b>Babtec:</b> ${text}</span></p>`;
    switch (stage.key) {
      case "request": {
        const checks = gate1Checks(sample, summary);
        return `${head("Details klären – Auftrag ausfüllen", "Die Technik füllt den Bemusterungsauftrag aus: Teil und Zeichnung, gestempelte Merkmale, Nachweisanforderung, Termine. Offene Fragen gehören in die Klärungspunkte.")}
          ${checklist(checks)}
          <div class="form-grid">${field("by", "Übergeben durch (Technik)", sample.info.engineer, 'maxlength="60"')}</div>
          <div class="button-row">
            <button class="btn primary" type="button" data-advance="request">${icon("arrow")}An QS übergeben (Prüfpunkt 1)</button>
            ${docButton("order", "Bemusterungsauftrag (PDF)")}
            <button class="btn" type="button" data-share>${icon("download")}Austauschdatei für QS</button>
          </div>
          ${checks.some(item => !item.ok) ? `<p class="hint">${checks.filter(item => !item.ok).length} Punkt(e) fehlen noch – QS wird den Auftrag sonst zurückgeben.</p>` : ""}`;
      }
      case "gate1": {
        const checks = gate1Checks(sample, summary);
        const missing = checks.filter(item => !item.ok).map(item => `– ${item.text}`).join("\n");
        return `${head("Prüfpunkt 1 – Auftrag vollständig?", "QS prüft den Auftrag, bevor Muster bestellt werden. Fehlt etwas, geht er mit Begründung zurück an die Technik.")}
          ${checklist(checks)}
          <div class="form-grid">
            ${field("by", "Geprüft durch (QS)", qs, 'maxlength="60"')}
            <label class="field span-2"><span>Bemerkung / was fehlt</span><textarea data-flow="note" rows="3" maxlength="2000">${esc(missing)}</textarea></label>
          </div>
          <div class="button-row">
            <button class="btn primary" type="button" data-advance="gate1-pass">${icon("shield")}Ja – Auftrag vollständig</button>
            <button class="btn danger-outline" type="button" data-advance="gate1-fail">${icon("back")}Nein – zurück an Technik</button>
            ${docButton("order", "Bemusterungsauftrag (PDF)")} ${back}
          </div>`;
      }
      case "order":
        return `${head("Muster bestellen – mit Nachweisliste", "Die Technik bestellt die Muster und schickt dem Lieferanten Nachweisliste, gestempelte Zeichnung und Merkmalliste zum Ausfüllen.")}
          <div class="doc-row">${docButton("request-pdf", "Nachweisliste (PDF)", true)}${docButton("request-xlsx", "Nachweisliste (Excel)")}
            ${docButton("drawing", "Gestempelte Zeichnung (PDF)")}${docButton("supplier-xlsx", "Merkmalliste zum Ausfüllen (Excel)")}</div>
          <div class="form-grid">
            ${field("date", "Bestellt am", today(), 'type="date"')}
            ${field("number", "Bestell- / Abrufnummer", flow.order.number, 'maxlength="40"')}
            <label class="field"><span>Muster bis</span><input type="date" data-info="sampleDue" value="${esc(sample.info.sampleDue)}"></label>
            ${field("by", "Bestellt durch", sample.info.engineer, 'maxlength="60"')}
          </div>
          <div class="button-row"><button class="btn primary" type="button" data-advance="order">${icon("arrow")}Muster bestellt</button> ${back}</div>`;
      case "delivery":
        return `${head("Muster liefern – mit allen Nachweisen", `Der Lieferant liefert ${summary.quantity} Muster mit den geforderten Nachweisen${sample.info.sampleDue ? ` bis ${formatDate(sample.info.sampleDue)}` : ""}.`)}
          ${summary.overdueText ? `<p class="note warn">${icon("info")}<span>${esc(summary.overdueText)}</span></p>` : ""}
          <div class="form-grid">
            ${field("date", "Eingegangen am", today(), 'type="date"')}
            ${field("quantity", "Gelieferte Muster (Stück)", String(summary.quantity), 'type="number" min="0" inputmode="numeric"')}
            <label class="field span-2"><span>Lieferschein / Bemerkung</span><input data-flow="note" maxlength="500"></label>
          </div>
          <p class="hint">Eingegangene Nachweise unter „Nachweise“ abhaken. Messwerte des Lieferanten lassen sich unter „Messwerte“ aus der ausgefüllten Excel-Liste übernehmen.</p>
          <div class="button-row"><button class="btn primary" type="button" data-advance="delivery">${icon("arrow")}Muster eingegangen</button>
            <button class="btn" type="button" data-goto="nachweise">Nachweise abhaken</button> ${back}</div>`;
      case "gate2": {
        const checks = gate2Checks(sample, summary);
        const missing = checks.filter(item => !item.ok).map(item => `– ${item.text}`).join("\n");
        return `${head("Prüfpunkt 2 – Lieferung vollständig?", "QS prüft, ob Muster und alle vorzulegenden Nachweise da sind. Fehlt etwas, geht eine Nachforderung an den Lieferanten.")}
          ${checklist(checks)}
          ${babtec("Eingegangene Nachweise in Babtec zum Bemusterungsvorgang anlegen und unter „Nachweise“ als „in Babtec“ abhaken.")}
          <div class="form-grid">
            ${field("by", "Geprüft durch (QS)", qs, 'maxlength="60"')}
            ${field("due", "Frist für Nachforderung", addDays(7), 'type="date"')}
            <label class="field span-2"><span>Bemerkung / Nachforderung</span><textarea data-flow="note" rows="3" maxlength="2000">${esc(missing)}</textarea></label>
          </div>
          <div class="button-row">
            <button class="btn primary" type="button" data-advance="gate2-pass">${icon("shield")}Ja – Lieferung vollständig</button>
            <button class="btn danger-outline" type="button" data-advance="gate2-fail">${icon("back")}Nein – Nachforderung an Lieferant</button>
            ${docButton("reminder", "Nachforderung (PDF)")} ${back}
          </div>`;
      }
      case "inspection": {
        const checks = inspectionChecks(sample, summary);
        const rejected = last?.decision === "rejected";
        return `${head(rejected ? "Erneut prüfen und vorlegen" : "Prüfen, vorlegen – Rückmeldetermin nennen", "QS prüft Muster und Nachweise, legt die Ergebnisse dem Kunden vor und nennt einen Termin für die Rückmeldung.")}
          ${rejected ? `<p class="note danger">${icon("info")}<span><b>Freigabe nicht erteilt</b> am ${formatDate(last.decisionDate)}${last.decidedBy ? ` durch ${esc(last.decidedBy)}` : ""}: ${esc(last.conditions)}</span></p>` : ""}
          ${checklist(checks)}
          <dl class="kpi-row compact">
            <div class="kpi"><dt>Merkmale</dt><dd>${summary.features.length}</dd></div><div class="kpi ok"><dt>i.O.</dt><dd>${summary.passed.length}</dd></div>
            <div class="kpi ${summary.failed.length ? "danger" : ""}"><dt>n.i.O.</dt><dd>${summary.failed.length}</dd></div>
            <div class="kpi ${summary.failedEvidence.length ? "danger" : ""}"><dt>Nachweise n.i.O.</dt><dd>${summary.failedEvidence.length}</dd></div>
          </dl>
          <div class="doc-row">${docButton("report", "Prüfbericht (PDF)")}${docButton("measure-xlsx", "Merkmalliste mit Messwerten (Excel)")}${docButton("cover", "Vorlagedeckblatt (PDF)", true)}</div>
          <div class="form-grid">
            ${field("to", "Vorgelegt bei (Kunde)", sample.info.customer, 'maxlength="80"')}
            ${field("date", "Vorgelegt am", today(), 'type="date"')}
            ${field("responseDue", "Rückmeldung bis *", addDays(14), 'type="date" required')}
            ${field("by", "Vorgelegt durch (QS)", qs, 'maxlength="60"')}
            <label class="field span-2"><span>Bemerkung zur Vorlage</span><textarea data-flow="note" rows="2" maxlength="2000" placeholder="z. B. Merkmal 4 n.i.O., Abweichgenehmigung beantragt"></textarea></label>
          </div>
          ${babtec("Prüfbericht und Vorlagedeckblatt als Nachweise im Bemusterungsvorgang anlegen.")}
          <div class="button-row"><button class="btn primary" type="button" data-advance="submit">${icon("arrow")}Zur Freigabe vorgelegt</button> ${back}</div>`;
      }
      case "decision":
        return `${head("Kunde entscheidet über die Freigabe", `Vorgelegt am ${formatDate(last.date)}${last.to ? ` bei ${esc(last.to)}` : ""} · Rückmeldung bis ${formatDate(last.responseDue)}.`)}
          ${summary.overdueText ? `<p class="note warn">${icon("info")}<span>${esc(summary.overdueText)} – beim Kunden nachfragen.</span></p>` : ""}
          <fieldset class="decision-options">
            <legend class="sr-only">Entscheidung des Kunden</legend>
            ${Object.entries(decisions).map(([key, item]) => `<label class="decision-option ${item.tone}"><input type="radio" name="decision" value="${key}"><span>${item.label}</span></label>`).join("")}
          </fieldset>
          <div class="form-grid">
            ${field("date", "Entschieden am", today(), 'type="date"')}
            ${field("by", "Entschieden durch", last.to || sample.info.customer, 'maxlength="60"')}
            <label class="field span-2"><span>Auflagen / Begründung</span><textarea data-flow="note" rows="2" maxlength="2000"></textarea></label>
          </div>
          ${babtec("Entscheidung des Kunden im Bemusterungsvorgang dokumentieren.")}
          <div class="button-row"><button class="btn primary" type="button" data-advance="decide">${icon("shield")}Entscheidung erfassen</button>
            ${docButton("cover", "Vorlagedeckblatt (PDF)")} ${back}</div>`;
      case "release":
        return `${head("Serie freigeben – Prüfplan anlegen", `${decisions[last.decision].label} am ${formatDate(last.decisionDate)}${last.conditions ? `: ${esc(last.conditions)}` : "."}`)}
          <div class="doc-row">${docButton("plan-xlsx", "Prüfplan Serie (Excel)", true)}</div>
          ${babtec("Prüfplan für die Serie in Babtec anlegen; die Excel-Datei enthält Merkmale, Grenzwerte, Prüfmittel und besondere Merkmale als Vorlage.")}
          <div class="form-grid">
            ${field("date", "Serie freigegeben am", today(), 'type="date"')}
            ${field("by", "Freigegeben durch (QS)", qs, 'maxlength="60"')}
            <label class="field check-field"><input type="checkbox" data-flow="planInBabtec"><span>Prüfplan in Babtec angelegt</span></label>
          </div>
          <div class="button-row"><button class="btn primary" type="button" data-advance="release">${icon("shield")}Serie freigeben</button> ${back}</div>`;
      default:
        return `<div class="flow-action-head"><span class="badge ok">QS</span><h2>Serie freigegeben</h2></div>
          <p class="hint">Am ${formatDate(flow.release.date)}${flow.release.by ? ` durch ${esc(flow.release.by)}` : ""}${flow.release.planInBabtec ? " · Prüfplan in Babtec angelegt" : ""}. Maßgeblich ist jetzt Babtec; der Vorgang kann hier gelöscht werden.</p>
          <div class="button-row">
            <button class="btn" type="button" data-advance="back">${icon("back")}Wieder öffnen</button>
            <button class="btn" type="button" data-resample>${icon("plus")}Nachbemusterung anlegen</button>
            <button class="btn danger-outline" type="button" data-delete>${icon("trash")}Lokal löschen</button>
          </div>`;
    }
  }

  function formValues(panel) {
    const values = {};
    panel.querySelectorAll("#flow-action [data-flow]").forEach(input => {
      values[input.dataset.flow] = input.type === "checkbox" ? input.checked : input.value;
    });
    const choice = panel.querySelector("#flow-action input[name=decision]:checked");
    if (choice) values.result = choice.value;
    return values;
  }

  async function runAction(panel, action) {
    const values = formValues(panel);
    if (action === "back" && !window.confirm("Den letzten Schritt zurücknehmen?")) return;
    try {
      if (action === "gate2-fail") {
        const before = summarize(sample);
        await exportFile("reminder", null, { due: values.due, note: values.note, summary: before }).catch(() => {});
      }
      advance(sample, action, values);
    } catch (error) {
      ctx.toast(error.message, "error");
      return;
    }
    persist();
    renderFlow(panel);
    const summary = summarize(sample);
    ctx.toast(action === "back" ? "Schritt zurückgenommen." : summary.closed ? "Serie freigegeben." : `Weiter: ${summary.stage.title} (${summary.stage.lane}).`, "ok");
    panel.querySelector("#flow-action")?.scrollIntoView({ block: "nearest" });
  }

  /* ----- 2 Auftrag ----- */
  function renderOrder(panel) {
    const info = sample.info;
    const procedure = procedures[info.standard];
    const input = (path, label, attributes = "") => {
      const [group, key] = path.split(".");
      return `<label class="field"><span>${label}</span><input data-path="${path}" value="${esc(sample[group][key])}" autocomplete="off" ${attributes}></label>`;
    };
    panel.innerHTML = `${ownerList}
      <form class="form-sections" autocomplete="off">
        <section class="card form-card">
          <h2>${icon("caliper")}Teil</h2>
          <div class="form-grid">
            ${input("meta.part", "Teilenummer *", 'maxlength="40" required')}
            ${input("meta.description", "Teilebezeichnung *", 'maxlength="80"')}
            ${input("meta.drawing", "Zeichnungsnummer *", 'maxlength="30"')}
            ${input("meta.revision", "Index / Revision *", 'maxlength="20"')}
            ${input("info.material", "Werkstoff", 'maxlength="80"')}
          </div>
        </section>
        <section class="card form-card">
          <h2>${icon("stamp")}Bemusterung</h2>
          <div class="form-grid">
            <label class="field"><span>Verfahren</span><select data-path="info.standard">${optionTags(Object.entries(procedures).map(([key, item]) => [key, item.label]), info.standard)}</select></label>
            <label class="field"><span>Vorlagestufe</span><select data-path="info.level">${optionTags(procedure.levels, info.level)}</select></label>
            <label class="field"><span>Anlass</span><select data-path="info.reason">${optionTags(reasons, info.reason)}</select></label>
            ${input("info.quantity", "Prüflinge je Merkmal", 'type="number" min="1" max="200" inputmode="numeric"')}
            ${input("info.sampleDue", "Muster bis *", 'type="date"')}
            ${input("info.dueDate", "Freigabe bis", 'type="date"')}
            ${input("info.babtecNo", "Babtec-Vorgangsnummer", 'maxlength="40" placeholder="sobald in Babtec angelegt"')}
            <label class="field"><span>Interne Nummer</span><input value="${esc(sample.number)}" readonly></label>
          </div>
          ${sample.previousNumber ? `<p class="note">${icon("info")}<span>Nachbemusterung zu <a href="#erstbemusterung/${esc(sample.previous)}">${esc(sample.previousNumber)}</a>.</span></p>` : ""}
        </section>
        <section class="card form-card">
          <h2>${icon("document")}Beteiligte</h2>
          <div class="form-grid">
            ${input("info.engineer", "Technik", 'maxlength="60"')}
            ${input("info.inspector", "Qualitätssicherung", 'maxlength="60"')}
            ${input("info.supplier", "Lieferant *", 'maxlength="80"')}
            ${input("info.customer", "Kunde / Freigabestelle *", 'maxlength="80"')}
          </div>
          <label class="field"><span>Ziel und Besonderheiten der Bemusterung</span><textarea data-path="info.notes" rows="3" maxlength="2000" placeholder="z. B. geänderte Bohrung Pos. 4, Funktionsprüfung im Prüfstand der Technik">${esc(info.notes)}</textarea></label>
        </section>
      </form>
      <section class="card" id="clarifications"></section>
      <div class="form-footer">
        <button class="btn primary" type="button" data-goto="zeichnung">Weiter zu Zeichnung & Merkmale ${icon("arrow")}</button>
        ${docButton("order", "Bemusterungsauftrag (PDF)")}
        <span class="spacer"></span>
        <button class="btn" type="button" data-copy>${icon("document")}Als neue Bemusterung kopieren</button>
        <button class="btn danger-outline" type="button" data-delete>${icon("trash")}Löschen</button>
      </div>`;
    const form = panel.querySelector("form");
    form.addEventListener("submit", event => event.preventDefault());
    form.addEventListener("input", ({ target }) => {
      if (!target.dataset.path) return;
      const [group, key] = target.dataset.path.split(".");
      sample[group][key] = target.value;
      if (target.dataset.path === "info.inspector") store.write("ui:inspector", target.value);
      if (target.dataset.path === "info.standard") {
        sample.info.level = procedures[target.value].defaultLevel;
        persist();
        return renderOrder(panel);
      }
      persist();
    });
    renderClarifications(panel.querySelector("#clarifications"));
  }

  function renderClarifications(section) {
    const summary = summarize(sample);
    const known = new Set(sample.findings.map(item => item.source).filter(Boolean));
    const suggestions = [
      ...summary.features.filter(item => item.row.error && !item.row.attributive).map(item => ({
        source: `tol:${item.row.number}`, feature: item.row.number, title: `Merkmal ${item.row.number}: Toleranz klären`,
        description: `${featureName(item.row)} ${item.row.dimension ?? ""}: ${item.row.error}`.trim() })),
      ...summary.specialFeatures.filter(item => !item.row.gauge?.trim()).map(item => ({
        source: `gauge:${item.row.number}`, feature: item.row.number, title: `Merkmal ${item.row.number}: Prüfmittel und Prüfmethode festlegen`,
        description: `${item.row.special === "CC" ? "Sicherheits-/Zulassungsmerkmal" : "Besonderes Merkmal"} – Prüfmittel, Prüfmethode und Fähigkeitsnachweis abstimmen.` })),
      ...summary.failed.map(item => ({
        source: `nok:${item.row.number}`, feature: item.row.number, title: `${featureFindingTitle(item.row)} – n.i.O.`,
        description: `${item.counts.fail} von ${item.measured} Prüflingen außerhalb der Toleranz${item.row.attributive ? "" : ` (${formatMillimeters(item.row.minimum)} – ${formatMillimeters(item.row.maximum)} ${unitOf(item.row)}; gemessen ${formatNumber(item.stats.min, 4)} – ${formatNumber(item.stats.max, 4)})`}. Funktion beeinträchtigt? Zeichnungsänderung oder Abweichgenehmigung?` })),
    ].filter(item => !known.has(item.source));
    section.innerHTML = `
      <h2>${icon("info")}Klärungspunkte mit der Technik</h2>
      <p class="hint">Offene Fragen zu Zeichnung, Toleranzen, Prüfmitteln und Nachweisen. Vor Prüfpunkt 1 sollten alle geklärt sein.</p>
      ${suggestions.length ? `<ul class="suggest-list">${suggestions.map((item, index) => `<li><span>${esc(item.title)}</span>
          <button class="btn small" type="button" data-suggest="${index}">${icon("plus")}Aufnehmen</button></li>`).join("")}</ul>` : ""}
      <div class="findings">${sample.findings.map(finding => `
        <article class="finding ${finding.status === "done" ? "done" : ""}" data-finding="${esc(finding.id)}">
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
        </article>`).join("")}</div>
      <div class="button-row"><button class="btn" type="button" data-add>${icon("plus")}Klärungspunkt hinzufügen</button></div>`;
    section.onclick = event => {
      const suggestion = event.target.closest("[data-suggest]");
      if (suggestion) sample.findings.push(newFinding(suggestions[Number(suggestion.dataset.suggest)]));
      else if (event.target.closest("[data-add]")) sample.findings.push(newFinding());
      else if (event.target.closest("[data-remove]")) {
        const findingId = event.target.closest("[data-finding]").dataset.finding;
        if (!window.confirm("Diesen Klärungspunkt entfernen?")) return;
        sample.findings = sample.findings.filter(item => item.id !== findingId);
      } else return;
      persist();
      renderClarifications(section);
      if (event.target.closest("[data-add]")) section.querySelector(".finding:last-of-type .finding-title")?.focus();
    };
    section.oninput = ({ target }) => {
      const card = target.closest("[data-finding]");
      if (!card || !target.dataset.field) return;
      sample.findings.find(item => item.id === card.dataset.finding)[target.dataset.field] = target.value;
      if (target.dataset.field === "status") card.classList.toggle("done", target.value === "done");
      persist();
    };
  }

  /* ----- 4 Nachweise ----- */
  function renderEvidence(panel) {
    const summary = summarize(sample);
    const procedure = procedures[sample.info.standard];
    const visible = summary.evidence.filter(item => evidenceFilter === "all" || item.req !== "-");
    const changed = summary.evidence.filter(item => item.changed).length;
    panel.innerHTML = `${ownerList}
      <p class="note">${icon("info")}<span><b>${esc(procedureLabel(sample.info))}</b> (änderbar unter „Auftrag“). <b>V</b> = mit den Mustern vorlegen, <b>H</b> = beim Lieferanten hinterlegen.
        Die Vorgaben orientieren sich an ${esc(procedure.label)}; passe sie an Kunden- und Hausvorgaben an. Die Nachweise selbst legst du in Babtec an – hier wird nur der Stand verfolgt.</span></p>
      <div class="list-toolbar">
        <div class="seg" role="radiogroup" aria-label="Anzeige">
          ${[["required", "Gefordert"], ["all", "Alle Elemente"]].map(([key, label]) => `<button type="button" role="radio" data-evidence-filter="${key}" aria-checked="${key === evidenceFilter}">${label}</button>`).join("")}
        </div>
        <span class="hint">${summary.required.length} vorzulegen · ${summary.missing.length} offen · ${summary.required.filter(item => item.babtec).length} in Babtec</span>
        ${changed ? `<button class="btn small" type="button" data-reset>Vorgaben wiederherstellen (${changed} geändert)</button>` : ""}
      </div>
      <div class="evidence-list">${visible.map(item => `
        <article class="card evidence-card req-${item.req === "-" ? "none" : item.req} ${item.result || ""} ${item.received === "yes" ? "received" : ""}" data-evidence="${item.key}">
          <div class="evidence-head">
            <div><h3>${item.ppapNo ? `<span class="badge muted" title="PPAP-Element">${item.ppapNo}</span> ` : ""}${esc(item.label)}${item.changed ? ' <span class="badge warn" title="Abweichend von der Vorgabe">geändert</span>' : ""}${item.late ? ' <span class="badge danger">Termin überschritten</span>' : ""}</h3>
              <p class="hint">${esc(item.hint)}</p></div>
            <div class="seg" role="radiogroup" aria-label="Anforderung ${esc(item.label)}">${requirements.map(([key, label]) =>
              `<button type="button" role="radio" data-req="${key}" aria-checked="${item.req === key}" title="${label}">${key === "-" ? "–" : key}</button>`).join("")}</div>
          </div>
          ${item.req === "-" ? "" : `<div class="evidence-fields">
            <label class="field"><span>Verantwortlich</span><input data-entry="owner" list="owner-list" value="${esc(item.owner)}" maxlength="60"></label>
            <label class="field"><span>Termin</span><input type="date" data-entry="due" value="${esc(item.due)}"></label>
            <label class="field"><span>Eingang</span><select data-entry="received">${optionTags(receivedStates, item.received)}</select></label>
            <label class="field"><span>Bewertung</span><select data-entry="result">${optionTags(resultStates, item.result)}</select></label>
            <label class="field check-field"><input type="checkbox" data-entry="babtec" ${item.babtec ? "checked" : ""}><span>in Babtec angelegt</span></label>
            <label class="field evidence-note"><span>Hinweis</span><input data-entry="note" value="${esc(item.note)}" maxlength="500" placeholder="Nachweis-Nr., Babtec-Dokument, Absprache …"></label>
          </div>`}
          ${item.files.length ? `<div class="attachments">${item.files.map(file => `<span class="attachment" data-file="${esc(file.id)}">${icon("document")}
            <button type="button" class="link-btn" data-open>${esc(file.name)}</button><span class="muted small">frühere Anlage – bitte in Babtec ablegen</span></span>`).join("")}</div>` : ""}
        </article>`).join("")}</div>`;

    const entry = key => (sample.evidence[key] ??= {});
    panel.onclick = event => {
      const filterButton = event.target.closest("[data-evidence-filter]");
      if (filterButton) {
        evidenceFilter = filterButton.dataset.evidenceFilter;
        store.write("ui:evidence-filter", evidenceFilter);
        return renderEvidence(panel);
      }
      if (event.target.closest("[data-reset]")) {
        if (!window.confirm("Anforderungen aller Elemente auf die Vorgabe der Vorlagestufe zurücksetzen?")) return;
        for (const value of Object.values(sample.evidence)) delete value.req;
        persist();
        return renderEvidence(panel);
      }
      const card = event.target.closest("[data-evidence]");
      if (!card) return;
      const req = event.target.closest("[data-req]");
      if (req) {
        const item = summary.evidence.find(element => element.key === card.dataset.evidence);
        if (req.dataset.req === item.preset) delete entry(item.key).req;
        else entry(item.key).req = req.dataset.req;
        persist();
        renderEvidence(panel);
        panel.querySelector(`[data-evidence="${item.key}"] [data-req="${req.dataset.req}"]`)?.focus();
        return;
      }
      const file = event.target.closest("[data-file]");
      if (file && event.target.closest("[data-open]")) {
        const record = summary.evidence.find(element => element.key === card.dataset.evidence).files.find(item => item.id === file.dataset.file);
        downloadStored(attachmentKey(sample.id, record.id), record.name).catch(error => ctx.toast(error.message, "error"));
      }
    };
    panel.oninput = ({ target }) => {
      const card = target.closest("[data-evidence]");
      if (!card || !target.dataset.entry || target.type === "checkbox" || target.tagName === "SELECT") return;
      entry(card.dataset.evidence)[target.dataset.entry] = target.value;
      persist();
    };
    panel.onchange = ({ target }) => {
      const card = target.closest("[data-evidence]");
      if (!card || !target.dataset.entry) return;
      const value = target.type === "checkbox" ? target.checked : target.value;
      const current = entry(card.dataset.evidence);
      current[target.dataset.entry] = value;
      if (target.dataset.entry === "received" && value !== "yes") current.result = "";
      if (target.dataset.entry === "result" && value) current.received = "yes";
      persist();
      if (target.tagName === "SELECT" || target.type === "checkbox" || target.type === "date") {
        const focus = target.dataset.entry;
        renderEvidence(panel);
        panel.querySelector(`[data-evidence="${card.dataset.evidence}"] [data-entry="${focus}"]`)?.focus();
      }
    };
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
        <span class="measure-actions">
          <button class="btn small" type="button" data-export="supplier-xlsx">${icon("download")}Vorlage für Lieferant</button>
          <label class="btn small file-btn">${icon("upload")}Werte aus Excel übernehmen<input type="file" accept=".xlsx" data-measure-import></label>
        </span>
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
    panel.querySelector("[data-measure-import]").addEventListener("change", async ({ target }) => {
      const [file] = target.files;
      target.value = "";
      if (!file) return;
      try {
        const values = await readMeasurements(await file.arrayBuffer());
        let updated = 0;
        const unknown = [];
        for (const [number, readings] of values) {
          const feature = sample.features.find(item => item.number === number);
          if (!feature) { unknown.push(number); continue; }
          const cells = Array.from(readings, value => value ?? "");
          while (cells.length && !cells.at(-1)) cells.pop();
          if (!cells.length) continue;
          if (feature.readings?.trim() && feature.readings !== cells.join("\n") && updated === 0
            && !window.confirm("Vorhandene Messwerte durch die Werte aus der Datei ersetzen?")) return;
          feature.readings = cells.join("\n");
          updated++;
        }
        persist();
        renderMeasurements(panel);
        ctx.toast(`Messwerte für ${updated} Merkmal(e) übernommen${unknown.length ? `; unbekannte Nummern: ${unknown.join(", ")}` : ""}.`, updated ? "ok" : "error");
      } catch (error) {
        ctx.toast(error.message || "Die Datei konnte nicht gelesen werden.", "error");
      }
    });
    panel.querySelector("#measure-quantity").addEventListener("change", ({ target }) => {
      const value = Math.min(200, Math.max(1, Number.parseInt(target.value, 10) || 1));
      sample.info.quantity = String(value);
      persist();
      renderMeasurements(panel);
    });
  }


  /* ----- 6 Dokumente ----- */
  function renderDocuments(panel) {
    const summary = summarize(sample);
    const groups = [
      ["Technik", "Auftrag", [["order", "Bemusterungsauftrag (PDF)", "Teil, Termine, Nachweisanforderung, Merkmalliste, Klärungspunkte, Prüfpunkt 1 und gestempelte Zeichnung."]]],
      ["Technik", "Musterbestellung", [
        ["request-pdf", "Nachweisliste (PDF)", "Für den Lieferanten: was vorzulegen und was zu hinterlegen ist."],
        ["request-xlsx", "Nachweisliste (Excel)", "Gleicher Inhalt zum Weiterbearbeiten."],
        ["drawing", "Gestempelte Zeichnung (PDF)", "Zeichnung mit Merkmalsnummern."],
        ["supplier-xlsx", "Merkmalliste zum Ausfüllen (Excel)", "Der Lieferant trägt seine Messwerte ein; QS-Check liest sie wieder ein."]]],
      ["QS", "Prüfpunkt 2", [["reminder", "Nachforderung (PDF)", `Fehlende Muster und Nachweise (${summary.missing.length}) mit Frist.`]]],
      ["QS", "Prüfung und Vorlage", [
        ["report", "Prüfbericht (PDF)", "Messergebnisse, Nachweisbewertung, Klärungspunkte und gestempelte Zeichnung."],
        ["measure-xlsx", "Merkmalliste mit Messwerten (Excel)", "Alle Einzelwerte je Prüfling."],
        ["cover", "Vorlagedeckblatt (PDF)", `Angelehnt an ${procedures[sample.info.standard].cover}, mit Feld für die Freigabeentscheidung.`]]],
      ["QS", "Serienfreigabe", [["plan-xlsx", "Prüfplan Serie (Excel)", "Vorlage zum Anlegen des Prüfplans in Babtec."]]],
    ];
    panel.innerHTML = `
      <p class="note babtec">${icon("database")}<span>QS-Check erstellt ausschließlich <b>PDF- und Excel-Dokumente</b>. Lege sie in Babtec als Nachweise zum Bemusterungsvorgang an – Babtec bleibt das führende CAQ-System. Dateinamen beginnen mit der Babtec-Vorgangsnummer${sample.info.babtecNo ? ` (${esc(sample.info.babtecNo)})` : ", sobald sie unter „Auftrag“ eingetragen ist"}.</span></p>
      <div class="doc-groups">${groups.map(([lane, title, items]) => `
        <section class="card doc-group">
          <h2><span class="badge ${lanes[lane].tone}">${lane}</span>${title}</h2>
          <ul>${items.map(([kind, label, hint]) => `<li><div><strong>${label}</strong><span class="hint">${hint}</span></div>
            <button class="btn small" type="button" data-export="${kind}">${icon("download")}Erstellen</button></li>`).join("")}</ul>
        </section>`).join("")}</div>`;
  }

  async function exportFile(kind, button, options = {}) {
    if (button) button.disabled = true;
    try {
      const summary = options.summary ?? summarize(sample);
      const base = exportBaseName(fileBase(sample));
      const needsDrawing = ["order", "report", "drawing"].includes(kind);
      const drawing = needsDrawing && sample.drawing?.hash ? await getFile(drawingKey(sample.id)).catch(() => null) : null;
      const drawingBytes = drawing ? new Uint8Array(await drawing.data.arrayBuffer()) : null;
      const needFeatures = () => { if (!summary.features.length) throw new Error("Zuerst Merkmale auf der Zeichnung stempeln."); };
      let data, name, type = "application/pdf";
      if (kind === "order") [data, name] = [await orderDocument(sample, summary, { drawingBytes }), `${base}_Bemusterungsauftrag.pdf`];
      else if (kind === "request-pdf") [data, name] = [await evidenceRequest(sample, summary), `${base}_Nachweisliste.pdf`];
      else if (kind === "request-xlsx") [data, name, type] = [await excelEvidenceList(sample, summary.evidence), `${base}_Nachweisliste.xlsx`, xlsx];
      else if (kind === "reminder") {
        const form = root.querySelector("#flow-action");
        const due = options.due ?? form?.querySelector('[data-flow="due"]')?.value ?? "";
        const note = options.note ?? form?.querySelector('[data-flow="note"]')?.value ?? "";
        [data, name] = [await evidenceRequest(sample, summary, { reminder: true, due, note }), `${base}_Nachforderung.pdf`];
      } else if (kind === "report") [data, name] = [await inspectionReport(sample, summary, { drawingBytes }), `${base}_Pruefbericht.pdf`];
      else if (kind === "cover") {
        const form = root.querySelector("#flow-action");
        const value = key => form?.querySelector(`[data-flow="${key}"]`)?.value;
        const submission = summary.stage.key === "inspection"
          ? { date: value("date"), to: value("to"), responseDue: value("responseDue"), note: value("note") }
          : summary.lastSubmission ?? {};
        [data, name] = [await coverSheet(sample, summary, { submission }), `${base}_Vorlagedeckblatt.pdf`];
      } else if (kind === "drawing") {
        needFeatures();
        if (!drawingBytes) throw new Error("Die Zeichnung ist in diesem Browser nicht gespeichert. Bitte unter „Zeichnung & Merkmale“ öffnen.");
        [data, name] = [await stampedPdf(drawingBytes, summary.rows, undefined, sample.meta), `${base}_Zeichnung_gestempelt.pdf`];
      } else if (kind === "supplier-xlsx") {
        needFeatures();
        [data, name, type] = [await excelSupplierSheet(sample, summary.rows, summary.quantity), `${base}_Merkmalliste_Lieferant.xlsx`, xlsx];
      } else if (kind === "measure-xlsx") {
        needFeatures();
        [data, name, type] = [await excelPlan(sample.meta, summary.rows), `${base}_Merkmalliste.xlsx`, xlsx];
      } else if (kind === "plan-xlsx") {
        needFeatures();
        [data, name, type] = [await excelControlPlan(sample, summary.rows), `${base}_Pruefplan_Serie.xlsx`, xlsx];
      } else throw new Error("Unbekanntes Dokument.");
      downloadExport(data, name, type);
      if (button) ctx.toast(`${name} erstellt – in Babtec ablegen.`, "ok");
    } catch (error) {
      ctx.toast(error.message || "Das Dokument konnte nicht erstellt werden.", "error");
      throw error;
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function copyDrawing(from, to) {
    try {
      const record = await getFile(drawingKey(from));
      if (record) await putFile(drawingKey(to), record);
    } catch {
      // The follow-up sampling asks for the drawing again.
    }
  }

  const renderers = { ablauf: renderFlow, auftrag: renderOrder, nachweise: renderEvidence, messwerte: renderMeasurements, dokumente: renderDocuments };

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
    if (exporter) return exportFile(exporter.dataset.export, exporter).catch(() => {});
    if (event.target.closest("[data-share]")) return shareSample(sample, ctx);
    if (event.target.closest("[data-copy]")) {
      const next = resampleFrom(sample, loadSamples(store));
      next.info.reason = sample.info.reason;
      delete next.previous;
      delete next.previousNumber;
      store.write(sampleKey(next.id), next);
      copyDrawing(sample.id, next.id).finally(() => { location.hash = `#erstbemusterung/${next.id}/auftrag`; });
    }
    if (event.target.closest("[data-delete]")) {
      if (!window.confirm(`${sample.info.babtecNo || sample.number} mit Zeichnung und Messwerten in diesem Browser endgültig löschen?`)) return;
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

function mount(root, store, ctx) {
  const [id, tab] = ctx.params ?? [];
  return id ? mountDetail(root, store, ctx, id, tab) : mountList(root, store, ctx);
}

export const inspectionModule = {
  id: "erstbemusterung",
  title: "Erstbemusterung",
  description: "Erstbemusterung nach PPAP oder VDA 2: Auftrag, zwei Prüfpunkte, Lieferung, Prüfung, Freigabe durch den Kunden und Serienfreigabe.",
  icon: "stamp",
  mount,
};

/** Creates an empty sample and returns its route. */
export function newSampleRoute(store) {
  const sample = createSample(loadSamples(store), { info: { inspector: store.read("ui:inspector") ?? "" } });
  store.write(sampleKey(sample.id), sample);
  return `#erstbemusterung/${sample.id}/auftrag`;
}

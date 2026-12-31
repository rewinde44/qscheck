import {
  characteristicRows, drawingSuggestions, evaluateCharacteristic, exportBaseName, featureName, featureType, featureTypes,
  inferFeatureType, measurementSeries, nextStampNumber, parseDrawingDimension, qdasPlan, qdasSeries,
} from "./inspection-data.mjs";
import {
  downloadExport, excelCapability, excelControlPlan, excelMsa, excelOverview, excelPlan, excelSupplierSheet, excelTesting, readMeasurements,
} from "./inspection-export.mjs";
import { openDrawing, stampedPdf, stampPosition, stampRadius } from "./inspection-pdf.mjs";
import { positionDivider, preparePdfCanvas } from "./pdf-workbench.mjs";
import { formatMillimeters, scale } from "./tolerance.mjs";
import { standards } from "./tolerance-standards.mjs";
import { deleteFiles, fromBase64, getFile, listFiles, putFile, toBase64 } from "./files.mjs";
import {
  appearanceAttributes, capabilityStudy, certificateTypes, createSample, elementList, externalStates, fileBase, formatNumber, markCreated,
  migrateLegacyDraft, msaType1, normalizeSample, planTypes, procedureLabel, procedures, processKinds, ratings, reasons, resampleFrom, rowId,
  samplePrefix, selectedTools, specials, summarize, targetQuantity, testKinds, toolMap, tools, unitOf,
} from "./sample-data.mjs";
import { packSample, unpackSample } from "./sample-share.mjs";
import {
  appearanceReport, capabilityReport, colorDifference, controlPlan, controlPlanRows, coverDocument, dimensionReport, elementStatus, flowDiagram,
  mergePdfs, msaReport, requirementsReport, resultLines, sampleLabels, sampleSheet, selfAssessmentQuestions, testingReport,
} from "./sample-report.mjs";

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
   Bemusterungen: Liste, Übersicht mit Werkzeugauswahl, Nachweis-Werkzeuge
   ====================================================================== */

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

const sampleKey = id => `${samplePrefix}${id}`;
const drawingKey = id => `${samplePrefix}${id}:drawing`;
const attachmentKey = (id, file) => `${samplePrefix}${id}:att:${file}`;
const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const baseTabs = [["uebersicht", "Übersicht"], ["teil", "Teil"], ["zeichnung", "Zeichnung & Merkmale"]];
// Bereiche früherer Versionen führen zum passenden Reiter.
const formerTabs = {
  ablauf: "uebersicht", nachweise: "uebersicht", dokumente: "uebersicht", entscheidung: "uebersicht", uebergabe: "uebersicht", pruefumfang: "uebersicht",
  auftrag: "teil", planung: "teil", stammdaten: "teil", abstimmung: "teil", abweichungen: "teil", messwerte: "dimensions",
};
const outputTool = Object.fromEntries(tools.flatMap(tool => tool.outputs.map(([kind]) => [kind, tool.key])));
// Haupt-PDF je Werkzeug für den Bemusterungsbericht, in der Reihenfolge der Vorlage
const bundleOrder = [["cover", ["cover-pdf"]], ["requirements", ["requirements-pdf"]], ["dimensions", ["dimensions-pdf"]], ["testing", ["testing-pdf"]],
  ["appearance", ["appearance-pdf"]], ["capability", ["capability-pdf"]], ["msa", ["msa-pdf"]], ["controlplan", ["flow-pdf", "controlplan-pdf"]], ["samples", ["samples-pdf"]]];
const toolIcons = { cover: "stamp", dimensions: "caliper", testing: "shield", appearance: "sun", capability: "spark", msa: "target", controlplan: "document", samples: "extract", requirements: "search" };
const testTemplates = {
  material: ["Chemische Zusammensetzung", "Zugfestigkeit Rm", "Streckgrenze Rp0,2", "Bruchdehnung A", "Härte", "Gefüge", "Schichtdicke"],
  function: ["Funktionsprüfung", "Einbau-/Montageprüfung", "Dichtheitsprüfung", "Drehmoment / Kraft"],
  reliability: ["Dauerlaufprüfung", "Lebensdauer / Zyklen", "Schwingprüfung"],
  environment: ["Salzsprühnebelprüfung", "Klimawechseltest", "Temperaturbeständigkeit", "Medienbeständigkeit"],
};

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

/** Kurzinfo für Listen: Stand der Bearbeitung. */
export function sampleNote(sample) {
  return `Bearbeitet ${formatStamp(sample.updatedAt)}`;
}

function getPath(target, path) {
  return path.split(".").reduce((value, key) => value?.[key], target);
}

function setPath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  const parent = keys.reduce((value, key) => (value[key] ??= {}), target);
  parent[last] = value;
}

async function downloadStored(key, fallbackName) {
  const record = await getFile(key);
  if (!record) throw new Error("Die Datei ist in diesem Browser nicht mehr vorhanden.");
  downloadExport(record.data, record.name || fallbackName, record.type || "application/octet-stream");
}

/* ---------- Austausch ---------- */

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
  ctx.toast("Austauschdatei erstellt – z. B. an Technik, Labor oder Kollegen weitergeben.", "ok");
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
  let filter = ["open", "closed", "all"].includes(store.read("ui:samples-filter")) ? store.read("ui:samples-filter") : "all";
  ctx.setCrumbs([{ label: "Erstbemusterung" }]);
  const all = [...summaries.values()];
  const kpis = [
    ["Bemusterungen", samples.length, "accent"], ["In Arbeit", all.filter(item => !item.closed).length, "violet"],
    ["Vollständig erstellt", all.filter(item => item.closed).length, "teal"], ["Nachweise erstellt", all.reduce((sum, item) => sum + item.done.length, 0), "warn"],
  ];
  root.innerHTML = `
    <section class="page samples" aria-labelledby="samples-title">
      <div class="hero">
        <div>
          <p class="eyebrow">Nachweis-Toolbox · PPAP / VDA 2</p>
          <h1 id="samples-title">Bemusterungsnachweise</h1>
          <p class="page-intro">Wähle für ein Teil die Nachweise aus, die du brauchst, und erstelle sie einzeln als PDF, Excel oder Q-DAS – zum Hochladen und Dokumentieren in Babtec. Den Ablauf der Bemusterung steuert Babtec.</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary large" type="button" data-new>${icon("plus")}Neue Bemusterung</button>
          <label class="btn large file-btn" title="Austauschdatei (.qscheck.json) öffnen">${icon("upload")}Datei öffnen<input type="file" accept=".json,application/json" data-import></label>
        </div>
      </div>
      <dl class="kpi-row">${kpis.map(([label, value, tone]) => `<div class="kpi ${tone}"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
      <div class="list-toolbar">
        <div class="seg" role="radiogroup" aria-label="Filter">
          ${[["all", "Alle"], ["open", "In Arbeit"], ["closed", "Vollständig"]].map(([key, label]) =>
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
        sample.info.customer].some(value => value?.toLocaleLowerCase("de-DE").includes(query));
    });
    if (!visible.length) {
      list.innerHTML = `<div class="empty-state">${icon("stamp")}<strong>${samples.length ? "Keine passenden Bemusterungen" : "Noch keine Bemusterung angelegt"}</strong>
        <span>${samples.length ? "Filter oder Suche anpassen." : "Lege eine Bemusterung an, trage die Teiledaten ein und wähle die Nachweise, die du erstellen möchtest."}</span>
        ${samples.length ? "" : `<button class="btn primary" type="button" data-new>${icon("plus")}Neue Bemusterung</button>`}</div>`;
      return;
    }
    list.innerHTML = visible.map(sample => {
      const summary = summaries.get(sample.id);
      return `<a class="sample-row" href="#erstbemusterung/${esc(sample.id)}">
        <span class="sample-row-main">
          <span class="sample-row-number">${esc(sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : sample.number)}<span class="badge ${summary.status.tone}">${esc(summary.status.label)}</span></span>
          <span class="sample-row-title">${esc(sampleTitle(sample))}</span>
          <span class="sample-row-meta">${esc([sample.info.supplier, procedureLabel(sample.info).split(" – ")[0], sample.info.customer ? `Kunde: ${sample.info.customer}` : ""].filter(Boolean).join(" · "))}</span>
        </span>
        <span class="sample-row-side">
          <span class="sample-row-due">${esc(sampleNote(sample))}</span>
          <span class="progress" title="${summary.done.length} von ${summary.selected.length} Nachweisen erstellt"><span data-width="${summary.progress}"></span></span>
          <span class="sample-row-count">${summary.features.length} Merkmale${summary.failed.length ? ` · <b class="danger-text">${summary.failed.length} n.i.O.</b>` : ""}</span>
        </span>
        ${icon("chevron")}
      </a>`;
    }).join("");
    list.querySelectorAll("[data-width]").forEach(bar => { bar.style.width = `${bar.dataset.width}%`; });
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
      location.hash = `#erstbemusterung/${sample.id}/uebersicht`;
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
  const allTabs = [...baseTabs, ...tools.map(tool => [tool.key, tool.tab])];
  const requested = formerTabs[initialTab] ?? initialTab;
  let tab = allTabs.some(([key]) => key === requested) ? requested : "uebersicht";
  let workbench, headerFrame, disposed = false;
  const panels = new Map();
  const live = new Map();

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
          <button class="btn small" type="button" data-share title="Austauschdatei mit Zeichnung und allen Eingaben erstellen">${icon("download")}Weitergeben</button>
        </div>
      </header>
      <nav class="steps" role="tablist" aria-label="Bereiche"></nav>
      ${allTabs.map(([key]) => `<div class="step-panel" role="tabpanel" id="panel-${key}" aria-labelledby="tab-${key}" hidden></div>`).join("")}
    </section>`;
  allTabs.forEach(([key]) => panels.set(key, root.querySelector(`#panel-${key}`)));

  function persist() {
    sample.updatedAt = new Date().toISOString();
    store.write(sampleKey(sample.id), sample);
    cancelAnimationFrame(headerFrame);
    headerFrame = requestAnimationFrame(updateHeader);
  }

  function visibleTabs() {
    const selected = selectedTools(sample).map(tool => tool.key);
    return allTabs.filter(([key]) => baseTabs.some(([base]) => base === key) || selected.includes(key) || key === tab);
  }

  function renderNav() {
    const nav = root.querySelector(".steps");
    nav.innerHTML = visibleTabs().map(([key, label], index) => `<button type="button" role="tab" class="step${index >= baseTabs.length ? " tool-step" : ""}" id="tab-${key}" data-tab="${key}" aria-controls="panel-${key}" aria-selected="${key === tab}" tabindex="${key === tab ? 0 : -1}">
      <span class="step-index">${index < baseTabs.length ? index + 1 : icon(toolIcons[key])}</span><span class="step-label">${esc(label)}</span><span class="step-count" data-count="${key}"></span></button>`).join("");
  }

  function updateHeader() {
    if (disposed) return;
    const summary = summarize(sample);
    root.querySelector(".sample-number").textContent = sample.info.babtecNo ? `Babtec ${sample.info.babtecNo}` : sample.number;
    root.querySelector(".sample-name").textContent = sampleTitle(sample);
    root.querySelector(".sample-sub").textContent = [sample.info.supplier, procedureLabel(sample.info)].filter(Boolean).join(" · ");
    const badge = root.querySelector("#sample-status");
    badge.className = `badge ${summary.status.tone}`;
    badge.textContent = summary.status.label;
    root.querySelector("#sample-progress").style.width = `${summary.progress}%`;
    const counts = { zeichnung: summary.features.length || "", dimensions: summary.failed.length ? `${summary.failed.length} n.i.O.` : "" };
    for (const tool of tools) if (sample.created[tool.key] && !counts[tool.key]) counts[tool.key] = "✓";
    root.querySelectorAll("[data-count]").forEach(node => {
      const value = counts[node.dataset.count] ?? "";
      node.textContent = value;
      node.hidden = value === "";
      node.classList.toggle("alert", node.dataset.count === "dimensions" && summary.failed.length > 0);
    });
    ctx.setCrumbs([{ label: "Erstbemusterung", href: "#erstbemusterung" },
      { label: `${sample.info.babtecNo || sample.number}${sample.meta.part ? ` · ${sample.meta.part}` : ""}` }]);
  }

  function show(key, { focus = false } = {}) {
    tab = key;
    history.replaceState(null, "", `#erstbemusterung/${sample.id}/${key}`);
    renderNav();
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
      } else {
        workbench.refresh();
        workbench.resize();
      }
    } else {
      live.delete(key);
      renderers[key](panel);
    }
    root.querySelector(`[data-tab="${key}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus) root.querySelector(`[data-tab="${key}"]`)?.focus();
    updateHeader();
  }

  /* ----- Bausteine ----- */
  const field = (label, path, { type = "text", options, attrs = "", span = false, placeholder = "", list } = {}) => {
    const value = getPath(sample, path) ?? "";
    const cls = `field${span ? " span-2" : ""}`;
    if (type === "select") return `<label class="${cls}"><span>${label}</span><select data-bind="${path}">${optionTags(options, value)}</select></label>`;
    if (type === "textarea") return `<label class="${cls}"><span>${label}</span><textarea data-bind="${path}" rows="${attrs || 2}" maxlength="4000" placeholder="${esc(placeholder)}">${esc(value)}</textarea></label>`;
    if (type === "checkbox") return `<label class="field check-field${span ? " span-2" : ""}"><input type="checkbox" data-bind="${path}" ${value ? "checked" : ""}><span>${label}</span></label>`;
    return `<label class="${cls}"><span>${label}</span><input type="${type}" data-bind="${path}" value="${esc(value)}" autocomplete="off" placeholder="${esc(placeholder)}" ${list ? `list="${list}"` : ""} ${attrs}></label>`;
  };
  const outputs = (toolKey, { compact = false } = {}) => {
    const tool = toolMap[toolKey];
    const created = sample.created[toolKey];
    return `<div class="output-bar${compact ? " compact" : ""}">
      ${compact ? "" : `<div class="output-head"><strong>Nachweise erstellen</strong><span class="hint">${created ? `Zuletzt erstellt ${esc(formatStamp(created))} – danach in Babtec hochladen.` : "Als Datei herunterladen und in Babtec hochladen."}</span></div>`}
      <div class="output-buttons">${tool.outputs.map(([kind, text], index) => `<button class="btn${index === 0 && !compact ? " primary" : ""}${compact ? " small" : ""}" type="button" data-export="${kind}">${icon(kind.endsWith("pdf") ? "document" : kind.endsWith("dfq") ? "database" : "extract")}${text}</button>`).join("")}</div>
    </div>`;
  };
  const rowHead = (title, path) => `<div class="row-card-head"><strong>${esc(title)}</strong><button class="icon-btn" type="button" data-remove="${path}" aria-label="${esc(title)} entfernen">${icon("trash")}</button></div>`;
  const ratingSelect = path => field("Bewertung", path, { type: "select", options: ratings });
  const needFeatures = `<div class="empty-state">${icon("caliper")}<strong>Noch keine Merkmale</strong>
    <span>Stemple zuerst die Merkmale auf der Zeichnung.</span><button class="btn primary" type="button" data-goto="zeichnung">Zur Zeichnung</button></div>`;
  const intro = (toolKey, extra = "") => {
    const tool = toolMap[toolKey];
    const elements = elementList(sample.info).filter(item => item.tool === toolKey);
    return `<section class="card tool-intro">
      <div><h2>${icon(toolIcons[toolKey])}${esc(tool.title)}</h2><p class="hint">${esc(tool.text)}</p>
      <p class="element-tags">${elements.map(item => `<span class="badge ${item.req === "V" ? "accent" : item.req === "H" ? "violet" : "muted"}" title="${esc(item.hint)}">${item.ppapNo ? `PPAP ${item.ppapNo} · ` : ""}${esc(item.label)} · ${({ V: "vorlegen", H: "hinterlegen", "-": "entfällt" })[item.req]}</span>`).join("")}</p>${extra}</div>
      ${outputs(toolKey)}
    </section>`;
  };

  /* ----- Übersicht ----- */
  function renderOverview(panel) {
    const summary = summarize(sample);
    const elements = elementList(sample.info);
    const selected = new Set(summary.selected.map(tool => tool.key));
    const external = elements.filter(item => !item.tool);
    panel.innerHTML = `
      <section class="card">
        <h2>${icon("stamp")}Verfahren und Vorlagestufe</h2>
        <div class="form-grid">
          ${field("Verfahren", "info.standard", { type: "select", options: Object.entries(procedures).map(([key, item]) => [key, item.label]) })}
          ${field("Vorlagestufe", "info.level", { type: "select", options: procedures[sample.info.standard].levels })}
        </div>
        <p class="hint">Die Stufe zeigt, welche Nachweise nach ${esc(procedures[sample.info.standard].label)} vorzulegen (V) oder beim Lieferanten zu hinterlegen (H) sind. Welche du hier erstellst, entscheidest du selbst – ausgewählte Nachweise erscheinen als eigene Reiter.</p>
        <div class="button-row">
          ${sample.toolSelection ? `<button class="btn small" type="button" data-reset-selection>Auswahl nach Vorlagestufe</button>` : ""}
          <button class="btn small" type="button" data-select-all>Alle auswählen</button>
        </div>
      </section>
      <div class="tool-grid">${tools.map(tool => {
        const covered = elements.filter(item => item.tool === tool.key);
        const created = sample.created[tool.key];
        return `<article class="card tool-card${selected.has(tool.key) ? " selected" : ""}" data-tool="${tool.key}">
          <div class="tool-card-head">
            <label class="tool-check"><input type="checkbox" data-select="${tool.key}" ${selected.has(tool.key) ? "checked" : ""}><span class="sr-only">${esc(tool.title)} auswählen</span></label>
            <span class="tool-icon">${icon(toolIcons[tool.key])}</span>
            <div><h3>${esc(tool.title)}</h3>
              <p class="element-tags">${covered.map(item => `<span class="badge ${item.req === "V" ? "accent" : item.req === "H" ? "violet" : "muted"}" title="${esc(item.label)}: ${({ V: "vorlegen", H: "hinterlegen", "-": "entfällt" })[item.req]}">${item.ppapNo ? `${item.ppapNo} ` : ""}${esc(item.label.replace(/ \/ .*$/, "").replace(/-$/, "muster"))} ${item.req === "-" ? "–" : item.req}</span>`).join("")}</p></div>
          </div>
          <p class="hint">${esc(tool.text)}</p>
          <div class="tool-card-foot">
            <span class="tool-state ${created ? "ok" : ""}">${created ? `✓ erstellt ${esc(formatStamp(created))}` : "noch nicht erstellt"}</span>
            <button class="btn small" type="button" data-goto="${tool.key}">Öffnen ${icon("arrow")}</button>
          </div>
        </article>`;
      }).join("")}</div>
      <section class="card bundle-card">
        <div><h2>${icon("document")}Bemusterungsbericht</h2>
          <p class="hint">Fasst die PDF-Nachweise aller ausgewählten Werkzeuge in einer Datei zusammen (${summary.selected.length ? summary.selected.map(tool => esc(tool.tab)).join(", ") : "keine Auswahl"}). Einzelne Nachweise erstellst du im jeweiligen Reiter.</p></div>
        <button class="btn primary" type="button" data-bundle ${summary.selected.length ? "" : "disabled"}>${icon("download")}Bemusterungsbericht (PDF)</button>
      </section>
      <section class="card">
        <h2>${icon("database")}Nachweise aus anderen Systemen</h2>
        <p class="hint">Diese Nachweise entstehen nicht in QS-Check (z. B. FMEA-Software, IMDS). Den Stand trägst du hier ein; er erscheint in der Nachweisübersicht des Deckblatts.</p>
        <div class="external-list">${external.map(item => `
          <div class="external-row${item.req === "-" ? " muted-row" : ""}">
            <div><strong>${esc(item.label)}</strong><span class="hint">${item.ppapNo ? `PPAP ${item.ppapNo} · ` : ""}${({ V: "vorlegen", H: "hinterlegen", "-": "entfällt" })[item.req]} · ${esc(item.hint)}</span></div>
            ${field("Stand", `external.${item.key}.status`, { type: "select", options: externalStates })}
            ${field("Dokument / Referenz", `external.${item.key}.ref`, { placeholder: "z. B. Babtec-Dokument, IMDS-ID" })}
          </div>`).join("")}</div>
      </section>`;
    live.set("uebersicht", path => {
      if (path === "info.standard") {
        sample.info.level = procedures[sample.info.standard].defaultLevel;
        persist();
      }
      if (path.startsWith("info.")) { renderOverview(panel); renderNav(); }
    });
  }

  /* ----- Teil ----- */
  function renderPart(panel) {
    panel.innerHTML = `
      <form class="form-sections" autocomplete="off">
        <section class="card form-card">
          <h2>${icon("caliper")}Teil</h2>
          <div class="form-grid">
            ${field("Teilenummer *", "meta.part", { attrs: 'maxlength="40" required' })}
            ${field("Teilebezeichnung *", "meta.description", { attrs: 'maxlength="80"' })}
            ${field("Zeichnungsnummer", "meta.drawing", { attrs: 'maxlength="30"' })}
            ${field("Index / Änderungsstand", "meta.revision", { attrs: 'maxlength="20"' })}
            ${field("Werkstoff", "info.material", { attrs: 'maxlength="80"' })}
            ${field("Teilegewicht (kg)", "info.weight", { attrs: 'maxlength="20" inputmode="decimal"' })}
            ${field("IMDS-ID", "info.imds", { attrs: 'maxlength="40"' })}
            ${field("Prüflinge je Merkmal", "info.quantity", { type: "number", attrs: 'min="1" max="200" inputmode="numeric"' })}
          </div>
        </section>
        <section class="card form-card">
          <h2>${icon("stamp")}Bemusterung</h2>
          <div class="form-grid">
            ${field("Babtec-Vorgangsnummer", "info.babtecNo", { attrs: 'maxlength="40"', placeholder: "für Dateinamen und Deckblatt" })}
            ${field("Grund der Vorlage", "info.reason", { type: "select", options: reasons })}
            ${field("Lieferant", "info.supplier", { attrs: 'maxlength="80"' })}
            ${field("Lieferantennummer", "info.supplierCode", { attrs: 'maxlength="30"' })}
            ${field("Fertigungsstandort", "info.site", { attrs: 'maxlength="80"' })}
            ${field("Kunde", "info.customer", { attrs: 'maxlength="80"' })}
            ${field("Bestellnummer", "info.orderNo", { attrs: 'maxlength="40"' })}
            ${field("Qualitätssicherung", "info.inspector", { attrs: 'maxlength="60"' })}
            ${field("Technik", "info.engineer", { attrs: 'maxlength="60"' })}
            <label class="field"><span>Interne Nummer</span><input value="${esc(sample.number)}" readonly></label>
          </div>
          ${field("Notizen", "info.notes", { type: "textarea", attrs: 3, span: true })}
          ${sample.previousNumber ? `<p class="note">${icon("info")}<span>Nachbemusterung zu <a href="#erstbemusterung/${esc(sample.previous)}">${esc(sample.previousNumber)}</a>.</span></p>` : ""}
        </section>
      </form>
      <div class="form-footer">
        <button class="btn primary" type="button" data-goto="zeichnung">Weiter zu Zeichnung & Merkmale ${icon("arrow")}</button>
        <span class="spacer"></span>
        <button class="btn" type="button" data-copy>${icon("document")}Nachbemusterung anlegen</button>
        <button class="btn danger-outline" type="button" data-delete>${icon("trash")}Löschen</button>
      </div>`;
    panel.querySelector("form").addEventListener("submit", event => event.preventDefault());
    live.set("teil", path => { if (path === "info.inspector") store.write("ui:inspector", sample.info.inspector); });
  }

  /* ----- Deckblatt ----- */
  function renderCover(panel) {
    const summary = summarize(sample);
    const results = resultLines(sample, summary);
    const answers = sample.cover.selfAssessment ?? {};
    panel.innerHTML = `${intro("cover", `<p class="hint">${esc(procedures[sample.info.standard].cover)} (angelehnt). Teiledaten pflegst du unter „Teil“.</p>`)}
      <section class="card">
        <h2>${icon("info")}Ergebnisse aus den Nachweisen</h2>
        ${results.length ? `<ul class="result-list">${results.map(([name, text, verdict]) => `<li><strong>${esc(name)}</strong><span>${esc(text)}</span><span class="badge ${verdict === "ok" ? "ok" : verdict === "nok" ? "danger" : verdict === "conditional" ? "warn" : "muted"}">${esc(ratings.find(([key]) => key === verdict)?.[1] ?? "offen")}</span></li>`).join("")}</ul>`
          : `<p class="hint">Noch keine Ergebnisse – sie kommen aus Maßprüfung, Werkstoff/Funktion, Aussehen, Prozessfähigkeit und MSA.</p>`}
      </section>
      <section class="card">
        <h2>${icon("shield")}Selbstbeurteilung des Lieferanten</h2>
        <ul class="assessment">${selfAssessmentQuestions.map((question, index) => `<li><span>${esc(question)}</span>
          <div class="seg" role="radiogroup" aria-label="${esc(question)}">${[["yes", "ja"], ["no", "nein"], ["", "–"]].map(([key, text]) =>
            `<button type="button" role="radio" data-assess="${index}" data-value="${key}" aria-checked="${(answers[index] ?? "") === key}">${text}</button>`).join("")}</div></li>`).join("")}</ul>
      </section>
      <section class="card form-card">
        <h2>${icon("stamp")}Erklärung und Unterschrift</h2>
        <div class="form-grid">
          ${field("Vorlagedatum", "cover.date", { type: "date" })}
          ${field("Name", "cover.signer", { attrs: 'maxlength="60"' })}
          ${field("Funktion", "cover.role", { attrs: 'maxlength="60"', placeholder: "z. B. Qualitätsleitung" })}
          ${field("Muster entsprechen allen Anforderungen", "cover.declaration", { type: "checkbox" })}
        </div>
        ${field("Bemerkung / Abweichungen", "cover.comment", { type: "textarea", attrs: 3, span: true })}
      </section>`;
    panel.onclick = event => {
      const answer = event.target.closest("[data-assess]");
      if (!answer) return;
      sample.cover.selfAssessment = { ...sample.cover.selfAssessment, [answer.dataset.assess]: answer.dataset.value };
      persist();
      answer.parentElement.querySelectorAll("button").forEach(button => button.setAttribute("aria-checked", String(button === answer)));
    };
  }

  /* ----- Maßprüfung ----- */
  function renderDimensions(panel) {
    panel.innerHTML = `${intro("dimensions")}<div id="measure-host"></div>`;
    renderMeasurements(panel.querySelector("#measure-host"));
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


  /* ----- Werkstoff und Funktion ----- */
  function renderTesting(panel) {
    const info = sample.testing;
    panel.innerHTML = `${intro("testing")}
      <section class="card form-card">
        <h2>${icon("shield")}Zeugnis und Prüflabor</h2>
        <div class="form-grid">
          <label class="field"><span>Werkstoff (unter „Teil“)</span><input value="${esc(sample.info.material)}" readonly></label>
          ${field("Zeugnisart (EN 10204)", "testing.certificate", { type: "select", options: certificateTypes })}
          ${field("Zeugnis-Nr.", "testing.certificateNo", { attrs: 'maxlength="60"' })}
          ${field("Prüfdatum", "testing.date", { type: "date" })}
          ${field("Prüflabor", "testing.lab", { attrs: 'maxlength="80"' })}
          ${field("Akkreditiert (ISO/IEC 17025)", "testing.accredited", { type: "select", options: [["", "–"], ["yes", "ja"], ["no", "nein"]] })}
          ${field("Akkreditierungs-Nr. / Umfang", "testing.accreditation", { attrs: 'maxlength="80"', span: true })}
        </div>
      </section>
      <section class="card">
        <h2>${icon("caliper")}Prüfungen</h2>
        <div class="row-cards">${info.tests.map((item, index) => `
          <article class="row-card ${item.rating || ""}">
            ${rowHead(item.name || `Prüfung ${index + 1}`, `testing.tests.${index}`)}
            <div class="form-grid">
              ${field("Art", `testing.tests.${index}.kind`, { type: "select", options: testKinds })}
              ${field("Prüfung", `testing.tests.${index}.name`, { attrs: 'maxlength="80"' })}
              ${field("Norm / Methode", `testing.tests.${index}.standard`, { attrs: 'maxlength="80"', placeholder: "z. B. DIN EN ISO 6892-1" })}
              ${field("Anzahl Prüflinge", `testing.tests.${index}.samples`, { attrs: 'maxlength="10" inputmode="numeric"' })}
              ${field("Anforderung", `testing.tests.${index}.requirement`, { attrs: 'maxlength="200"', span: true })}
              ${field("Ergebnis", `testing.tests.${index}.result`, { attrs: 'maxlength="200"' })}
              ${ratingSelect(`testing.tests.${index}.rating`)}
            </div>
          </article>`).join("") || `<p class="hint">Noch keine Prüfungen. Übernimm typische Prüfungen oder lege eine eigene an.</p>`}</div>
        <div class="chip-row">${Object.entries(testTemplates).map(([kind, names]) => names.map(name =>
          `<button class="chip" type="button" data-add="testing.tests" data-template='${esc(JSON.stringify({ kind, name }))}'>${icon("plus")}${esc(name)}</button>`).join("")).join("")}</div>
        <div class="button-row"><button class="btn" type="button" data-add="testing.tests" data-template='{"kind":"material"}'>${icon("plus")}Eigene Prüfung</button></div>
      </section>`;
  }

  /* ----- Aussehen ----- */
  function renderAppearance(panel) {
    const info = sample.appearance;
    panel.innerHTML = `${intro("appearance")}
      <datalist id="appearance-attributes">${appearanceAttributes.map(item => `<option value="${esc(item)}"></option>`).join("")}</datalist>
      <section class="card form-card">
        <h2>${icon("info")}Beurteilung</h2>
        <div class="form-grid">
          ${field("Referenz / Grenzmuster", "appearance.reference", { attrs: 'maxlength="80"' })}
          ${field("Lichtart", "appearance.light", { attrs: 'maxlength="30"' })}
          ${field("Beurteilt durch", "appearance.evaluator", { attrs: 'maxlength="60"' })}
          ${field("Datum", "appearance.date", { type: "date" })}
        </div>
      </section>
      <section class="card">
        <h2>${icon("sun")}Kriterien</h2>
        <div class="row-cards">${info.items.map((item, index) => `
          <article class="row-card ${item.rating || ""}">
            ${rowHead(item.attribute || `Kriterium ${index + 1}`, `appearance.items.${index}`)}
            <div class="form-grid">
              ${field("Kriterium", `appearance.items.${index}.attribute`, { list: "appearance-attributes", attrs: 'maxlength="40"' })}
              ${field("Bereich / Position", `appearance.items.${index}.area`, { attrs: 'maxlength="80"' })}
              ${field("Anforderung", `appearance.items.${index}.requirement`, { attrs: 'maxlength="200"' })}
              ${field("Befund", `appearance.items.${index}.finding`, { attrs: 'maxlength="200"' })}
              ${ratingSelect(`appearance.items.${index}.rating`)}
            </div>
          </article>`).join("") || `<p class="hint">Noch keine Kriterien.</p>`}</div>
        <div class="chip-row">${appearanceAttributes.map(name => `<button class="chip" type="button" data-add="appearance.items" data-template='${esc(JSON.stringify({ attribute: name }))}'>${icon("plus")}${esc(name)}</button>`).join("")}</div>
      </section>
      <section class="card">
        <h2>${icon("spark")}Farbmessung (CIELAB)</h2>
        <div class="row-cards">${info.colors.map((item, index) => {
          const delta = colorDifference(item);
          return `<article class="row-card ${item.rating || ""}">
            ${rowHead(item.position || `Messstelle ${index + 1}`, `appearance.colors.${index}`)}
            <div class="form-grid four">
              ${field("Position / Farbe", `appearance.colors.${index}.position`, { attrs: 'maxlength="60"', span: true })}
              ${["dl", "da", "db"].map(key => field(`Δ${key.slice(1).toUpperCase()}*`, `appearance.colors.${index}.${key}`, { attrs: 'inputmode="decimal" maxlength="10"' })).join("")}
              ${field("ΔE* (leer = berechnet)", `appearance.colors.${index}.de`, { attrs: 'inputmode="decimal" maxlength="10"', placeholder: delta === undefined ? "" : formatNumber(delta, 2) })}
              ${field("Grenze ΔE*", `appearance.colors.${index}.limit`, { attrs: 'inputmode="decimal" maxlength="10"' })}
              ${field("Glanz (GE)", `appearance.colors.${index}.gloss`, { attrs: 'maxlength="10"' })}
              ${ratingSelect(`appearance.colors.${index}.rating`)}
            </div>
          </article>`;
        }).join("")}</div>
        <div class="button-row"><button class="btn" type="button" data-add="appearance.colors">${icon("plus")}Messstelle</button></div>
      </section>`;
  }

  /* ----- Prozessfähigkeit ----- */
  function capabilityNumbers() {
    const keys = new Set(Object.keys(sample.capability.series).map(Number));
    for (const feature of sample.features) if (feature.special) keys.add(feature.number);
    return [...keys].filter(number => sample.features.some(feature => feature.number === number)).sort((a, b) => a - b);
  }

  function studyLine(study) {
    if (study.error) return `<span class="badge danger">${esc(study.error)}</span>`;
    if (study.n < 2) return `<span class="hint">${study.n} Werte – mindestens 25 empfohlen.</span>`;
    const verdict = { ok: ["ok", "fähig"], conditional: ["warn", "bedingt fähig"], nok: ["danger", "nicht fähig"], open: ["muted", "offen"] }[study.verdict];
    return `<dl class="stat-row">
      <div><dt>n</dt><dd>${study.n}</dd></div><div><dt>x̄</dt><dd>${formatNumber(study.mean, 4)}</dd></div><div><dt>s</dt><dd>${formatNumber(study.s, 4)}</dd></div>
      <div><dt>Pp</dt><dd>${formatNumber(study.pp, 2)}</dd></div><div><dt>Ppk</dt><dd>${formatNumber(study.ppk, 2)}</dd></div>
      <div><dt>Cpk</dt><dd>${formatNumber(study.cpk, 2)}</dd></div><div><dt>außerhalb</dt><dd>${study.outside}</dd></div></dl>
      <span class="badge ${verdict[0]}">${verdict[1]}</span>${study.invalid.length ? ` <span class="badge danger">${study.invalid.length} ungültige Einträge</span>` : ""}
      ${study.note ? `<span class="hint">${esc(study.note)}</span>` : ""}${runChart(study.values, study.limits)}`;
  }

  function runChart(values, limits) {
    if (values.length < 2 || !limits) return "";
    const width = 320;
    const height = 70;
    const low = Math.min(limits.lower, ...values);
    const high = Math.max(limits.upper, ...values);
    const pad = (high - low) * 0.1 || 1;
    const y = value => (height - (value - low + pad) / (high - low + 2 * pad) * height).toFixed(1);
    const x = index => (4 + index * (width - 8) / (values.length - 1)).toFixed(1);
    const points = values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
    return `<svg class="run-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Verlauf der Messwerte">
      <line x1="0" x2="${width}" y1="${y(limits.upper)}" y2="${y(limits.upper)}" class="limit"></line>
      <line x1="0" x2="${width}" y1="${y(limits.lower)}" y2="${y(limits.lower)}" class="limit"></line>
      <polyline points="${points}" class="series"></polyline>
      ${values.map((value, index) => value < limits.lower || value > limits.upper ? `<circle cx="${x(index)}" cy="${y(value)}" r="3" class="outside"></circle>` : "").join("")}
    </svg>`;
  }

  function renderCapability(panel) {
    if (!sample.features.length) { panel.innerHTML = `${intro("capability")}${needFeatures}`; return; }
    const numbers = capabilityNumbers();
    const settings = { subgroup: sample.capability.subgroup, target: Number(String(sample.capability.target).replace(",", ".")) || 1.67 };
    const others = characteristicRows(sample.features).filter(row => !row.attributive && !numbers.includes(row.number));
    panel.innerHTML = `${intro("capability")}
      <section class="card form-card">
        <h2>${icon("spark")}Untersuchung</h2>
        <div class="form-grid">
          ${field("Maschine / Anlage", "capability.machine", { attrs: 'maxlength="80"' })}
          ${field("Zeitraum der Fertigung", "capability.period", { attrs: 'maxlength="60"', placeholder: "z. B. 12.01.–14.01., 1 Schicht" })}
          ${field("Mindest-Ppk", "capability.target", { type: "select", options: [["1.67", "1,67 (PPAP, VDA)"], ["1.33", "1,33"], ["2.0", "2,00"]] })}
          ${field("Stichprobenumfang (Werte je Stichprobe)", "capability.subgroup", { type: "number", attrs: 'min="1" max="10" inputmode="numeric"' })}
        </div>
        <p class="hint">Werte in Fertigungsreihenfolge eingeben (z. B. 125 Werte = 25 Stichproben à 5). Aus Excel einfügen geht spaltenweise. Besondere Merkmale sind automatisch aufgenommen.</p>
      </section>
      <div class="row-cards">${numbers.map(number => {
        const feature = sample.features.find(item => item.number === number);
        const study = capabilityStudy(feature, sample.capability.series[number] ?? "", settings);
        return `<article class="card study-card">
          <div class="row-card-head"><strong>Merkmal ${number}: ${esc(featureName(feature))} ${esc(feature.dimension ?? "")}${feature.special ? ` <span class="badge danger">${feature.special === "CC" ? "CC" : "BM"}</span>` : ""}</strong>
            ${feature.special ? "" : `<button class="icon-btn" type="button" data-remove-series="${number}" aria-label="Merkmal ${number} entfernen">${icon("trash")}</button>`}</div>
          <label class="field"><span>Messwerte (${study.limits ? `${formatNumber(study.limits.lower, 4)} – ${formatNumber(study.limits.upper, 4)} ${esc(study.limits.unit)}` : "ohne Toleranz"})</span>
            <textarea data-bind="capability.series.${number}" rows="3" inputmode="decimal" spellcheck="false" placeholder="10,02 10,01 9,98 …">${esc(sample.capability.series[number] ?? "")}</textarea></label>
          <div class="study-result" data-study="${number}">${studyLine(study)}</div>
        </article>`;
      }).join("")}</div>
      ${others.length ? `<div class="button-row"><label class="field inline"><span>Weiteres Merkmal</span><select data-add-series>
        <option value="">auswählen …</option>${others.map(row => `<option value="${row.number}">${row.number} · ${esc(featureName(row))} ${esc(row.dimension ?? "")}</option>`).join("")}</select></label></div>` : ""}`;
    live.set("capability", path => {
      if (path.startsWith("capability.series.")) {
        const number = Number(path.split(".")[2]);
        const feature = sample.features.find(item => item.number === number);
        panel.querySelector(`[data-study="${number}"]`).innerHTML = studyLine(capabilityStudy(feature, sample.capability.series[number], settings));
      } else if (path === "capability.subgroup" || path === "capability.target") renderCapability(panel);
    });
  }

  /* ----- Prüfmittel und MSA ----- */
  function renderMsa(panel) {
    const info = sample.msa;
    const rows = characteristicRows(sample.features).filter(row => !row.attributive);
    const target = Number(String(info.target).replace(",", ".")) || 1.33;
    const gaugesFromFeatures = [...new Set(sample.features.map(feature => feature.gauge?.trim()).filter(Boolean))]
      .filter(name => !info.gauges.some(gauge => gauge.name === name));
    const resultLine = study => {
      const feature = sample.features.find(item => item.number === Number(study.feature));
      const result = msaType1(study, feature, target);
      if (result.error) return `<span class="badge warn">${esc(result.error)}</span>`;
      if (result.n < 2) return `<span class="hint">${result.n} Messungen – 25 bis 50 empfohlen.</span>`;
      return `<dl class="stat-row"><div><dt>n</dt><dd>${result.n}</dd></div><div><dt>x̄</dt><dd>${formatNumber(result.mean, 5)}</dd></div>
        <div><dt>s</dt><dd>${formatNumber(result.s, 5)}</dd></div><div><dt>Bias</dt><dd>${formatNumber(result.bias, 5)}</dd></div>
        <div><dt>Cg</dt><dd>${formatNumber(result.cg, 2)}</dd></div><div><dt>Cgk</dt><dd>${formatNumber(result.cgk, 2)}</dd></div></dl>
        <span class="badge ${result.verdict === "ok" ? "ok" : "danger"}">${result.verdict === "ok" ? "fähig" : "nicht fähig"}</span>
        ${result.resolutionOk === false ? ' <span class="badge danger">Auflösung &gt; 5 % T</span>' : ""}${result.note ? ` <span class="hint">${esc(result.note)}</span>` : ""}`;
    };
    panel.innerHTML = `${intro("msa")}
      <section class="card">
        <h2>${icon("target")}Prüfmittelliste</h2>
        <div class="row-cards">${info.gauges.map((gauge, index) => `
          <article class="row-card">
            ${rowHead(gauge.name || gauge.number || `Prüfmittel ${index + 1}`, `msa.gauges.${index}`)}
            <div class="form-grid">
              ${field("Prüfmittel-Nr.", `msa.gauges.${index}.number`, { attrs: 'maxlength="30"' })}
              ${field("Bezeichnung", `msa.gauges.${index}.name`, { attrs: 'maxlength="80"' })}
              ${field("Messbereich", `msa.gauges.${index}.range`, { attrs: 'maxlength="30"' })}
              ${field("Auflösung", `msa.gauges.${index}.resolution`, { attrs: 'maxlength="15" inputmode="decimal"' })}
              ${field("Merkmale", `msa.gauges.${index}.features`, { attrs: 'maxlength="60"', placeholder: "z. B. 1, 4, 7" })}
              ${field("Kalibriert bis", `msa.gauges.${index}.calibratedUntil`, { type: "date" })}
              ${field("Teilespezifisch (Lehre, Vorrichtung)", `msa.gauges.${index}.special`, { type: "checkbox" })}
            </div>
          </article>`).join("") || `<p class="hint">Noch keine Prüfmittel.</p>`}</div>
        <div class="button-row">
          <button class="btn" type="button" data-add="msa.gauges">${icon("plus")}Prüfmittel</button>
          ${gaugesFromFeatures.length ? `<button class="btn" type="button" data-gauges-from-features>${icon("caliper")}Aus Merkmalen übernehmen (${gaugesFromFeatures.length})</button>` : ""}
        </div>
      </section>
      <section class="card">
        <h2>${icon("spark")}Messsystemanalyse Verfahren 1</h2>
        <p class="hint">Ein Referenzteil 25- bis 50-mal messen. Cg = 0,2·T / 6s, Cgk = (0,1·T − |x̄ − xm|) / 3s. Die Toleranz kommt aus dem Merkmal, wenn du keine eingibst.</p>
        <div class="form-grid">${field("Mindestwert Cg / Cgk", "msa.target", { type: "select", options: [["1.33", "1,33"], ["1.67", "1,67"]] })}</div>
        <div class="row-cards">${info.studies.map((study, index) => `
          <article class="row-card">
            ${rowHead(`Untersuchung ${index + 1}`, `msa.studies.${index}`)}
            <div class="form-grid">
              ${field("Prüfmittel", `msa.studies.${index}.gauge`, { type: "select", options: [["", "–"], ...info.gauges.map(gauge => [gauge.id, [gauge.number, gauge.name].filter(Boolean).join(" ") || "ohne Bezeichnung"])] })}
              ${field("Merkmal", `msa.studies.${index}.feature`, { type: "select", options: [["", "–"], ...rows.map(row => [String(row.number), `${row.number} · ${featureName(row)} ${row.dimension ?? ""}`])] })}
              ${field("Referenzwert xm", `msa.studies.${index}.reference`, { attrs: 'inputmode="decimal" maxlength="15"' })}
              ${field("Toleranz T", `msa.studies.${index}.tolerance`, { attrs: 'inputmode="decimal" maxlength="15"', placeholder: "aus Merkmal" })}
              ${field("Auflösung", `msa.studies.${index}.resolution`, { attrs: 'inputmode="decimal" maxlength="15"' })}
              ${field("Messungen", `msa.studies.${index}.values`, { type: "textarea", attrs: 3, span: true, placeholder: "10,001 10,002 9,999 …" })}
            </div>
            <div class="study-result" data-msa="${index}">${resultLine(study)}</div>
          </article>`).join("")}</div>
        <div class="button-row"><button class="btn" type="button" data-add="msa.studies">${icon("plus")}Untersuchung</button></div>
      </section>`;
    panel.querySelector("[data-gauges-from-features]")?.addEventListener("click", () => {
      for (const name of gaugesFromFeatures) {
        const numbers = sample.features.filter(feature => feature.gauge?.trim() === name).map(feature => feature.number).sort((a, b) => a - b);
        info.gauges.push({ id: rowId(), number: "", name, features: numbers.join(", ") });
      }
      persist();
      renderMsa(panel);
    });
    live.set("msa", path => {
      const match = /^msa\.studies\.(\d+)\./.exec(path);
      if (match) panel.querySelector(`[data-msa="${match[1]}"]`).innerHTML = resultLine(info.studies[Number(match[1])]);
      else if (path === "msa.target") renderMsa(panel);
    });
  }

  /* ----- Prozessablauf und Lenkungsplan ----- */
  function renderControlPlan(panel) {
    const info = sample.process;
    const rows = characteristicRows(sample.features);
    const indexOf = number => sample.features.findIndex(feature => feature.number === number);
    panel.innerHTML = `${intro("controlplan")}
      <section class="card form-card">
        <h2>${icon("document")}Plan</h2>
        <div class="form-grid">
          ${field("Phase", "process.type", { type: "select", options: planTypes })}
          ${field("Ansprechpartner", "process.contact", { attrs: 'maxlength="60"' })}
        </div>
      </section>
      <section class="card">
        <h2>${icon("arrow")}Prozessschritte</h2>
        <div class="row-cards compact">${info.steps.map((step, index) => `
          <article class="row-card step-card">
            ${rowHead(`${step.number || ""} ${step.name || "Prozessschritt"}`, `process.steps.${index}`)}
            <div class="form-grid four">
              ${field("Nr.", `process.steps.${index}.number`, { attrs: 'maxlength="8"' })}
              ${field("Prozessschritt", `process.steps.${index}.name`, { attrs: 'maxlength="80"' })}
              ${field("Maschine / Vorrichtung", `process.steps.${index}.machine`, { attrs: 'maxlength="80"' })}
              ${field("Art", `process.steps.${index}.kind`, { type: "select", options: processKinds })}
            </div>
            <div class="button-row tight">
              <button class="btn small subtle" type="button" data-move="${index}" data-dir="-1" ${index ? "" : "disabled"}>nach oben</button>
              <button class="btn small subtle" type="button" data-move="${index}" data-dir="1" ${index < info.steps.length - 1 ? "" : "disabled"}>nach unten</button>
            </div>
          </article>`).join("") || `<p class="hint">Noch keine Prozessschritte.</p>`}</div>
        <div class="chip-row">${[["Wareneingang", "check"], ["Zuschnitt", "make"], ["Stanzen / Umformen", "make"], ["Spritzgießen", "make"], ["Zerspanen", "make"],
          ["Wärmebehandlung", "make"], ["Oberflächenbehandlung", "make"], ["Montage", "make"], ["Prüfung", "check"], ["Transport", "move"], ["Verpackung", "make"], ["Lager / Versand", "store"]]
          .map(([name, kind]) => `<button class="chip" type="button" data-add="process.steps" data-template='${esc(JSON.stringify({ name, kind }))}'>${icon("plus")}${esc(name)}</button>`).join("")}</div>
      </section>
      <section class="card">
        <h2>${icon("caliper")}Merkmale im Lenkungsplan</h2>
        ${rows.length ? `<div class="row-cards">${rows.map(row => {
          const index = indexOf(row.number);
          return `<article class="row-card">
            <div class="row-card-head"><strong>${row.number} · ${esc(featureName(row))} ${esc(row.attributive ? row.specification ?? "" : row.dimension ?? "")}${row.special ? ` <span class="badge danger">${row.special === "CC" ? "CC" : "BM"}</span>` : ""}</strong></div>
            <div class="form-grid four">
              ${field("Prozessschritt", `features.${index}.step`, { type: "select", options: [["", "–"], ...info.steps.map(step => [step.id, `${step.number} ${step.name}`.trim()])] })}
              ${field("Prüfmethode / Prüfmittel", `features.${index}.gauge`, { attrs: 'maxlength="80"' })}
              ${field("Stichprobe", `features.${index}.sampleSize`, { attrs: 'maxlength="30"', placeholder: "z. B. 5 Teile" })}
              ${field("Häufigkeit", `features.${index}.frequency`, { attrs: 'maxlength="40"', placeholder: "z. B. je Schicht" })}
              ${field("Lenkungsmethode", `features.${index}.control`, { attrs: 'maxlength="60"', placeholder: "z. B. SPC-Regelkarte" })}
              ${field("Reaktionsplan", `features.${index}.reaction`, { attrs: 'maxlength="120"', placeholder: "z. B. Sperren, 100 % sortieren", span: true })}
            </div>
          </article>`;
        }).join("")}</div>` : needFeatures}
      </section>`;
    panel.querySelectorAll("[data-move]").forEach(button => button.addEventListener("click", () => {
      const index = Number(button.dataset.move);
      const target = index + Number(button.dataset.dir);
      [info.steps[index], info.steps[target]] = [info.steps[target], info.steps[index]];
      persist();
      renderControlPlan(panel);
    }));
  }

  /* ----- Muster ----- */
  function renderSamples(panel) {
    panel.innerHTML = `${intro("samples")}
      <section class="card form-card">
        <h2>${icon("extract")}Muster</h2>
        <div class="form-grid">
          ${field("Anzahl Muster", "labels.count", { type: "number", attrs: 'min="1" max="200" inputmode="numeric"', placeholder: String(targetQuantity(sample)) })}
          ${field("Werkzeug / Form", "labels.tool", { attrs: 'maxlength="40"' })}
          ${field("Kavitäten / Nester", "labels.cavities", { attrs: 'maxlength="40"' })}
          ${field("Fertigungsdatum", "labels.productionDate", { type: "date" })}
          ${field("Charge / Los", "labels.batch", { attrs: 'maxlength="40"' })}
          ${field("Kennzeichnung am Teil", "labels.location", { attrs: 'maxlength="80"', placeholder: "z. B. Etikett im Beutel, Lackstift" })}
        </div>
      </section>
      <section class="card form-card">
        <h2>${icon("lock")}Referenz- / Rückstellmuster</h2>
        <div class="form-grid">
          ${field("Anzahl", "labels.masterCount", { type: "number", attrs: 'min="0" max="50" inputmode="numeric"' })}
          ${field("Lagerort", "labels.masterLocation", { attrs: 'maxlength="80"' })}
          ${field("Aufbewahren bis", "labels.masterUntil", { type: "date" })}
        </div>
        <p class="hint">Etiketten: 3 × 8 je A4-Bogen (70 × 37 mm), zuerst Erstmuster, danach Referenzmuster.</p>
      </section>`;
  }

  /* ----- Änderungen und Kundenanforderungen ----- */
  function renderRequirements(panel) {
    const info = sample.requirements;
    panel.innerHTML = `${intro("requirements")}
      <section class="card">
        <h2>${icon("document")}Änderungsstand</h2>
        <div class="row-cards">${info.changes.map((item, index) => `
          <article class="row-card">
            ${rowHead(item.number || `Änderung ${index + 1}`, `requirements.changes.${index}`)}
            <div class="form-grid">
              ${field("Änderungs-Nr.", `requirements.changes.${index}.number`, { attrs: 'maxlength="40"' })}
              ${field("Datum", `requirements.changes.${index}.date`, { type: "date" })}
              ${field("Beschreibung", `requirements.changes.${index}.description`, { attrs: 'maxlength="200"', span: true })}
              ${field("Umgesetzt / Status", `requirements.changes.${index}.status`, { attrs: 'maxlength="120"', span: true })}
            </div>
          </article>`).join("") || `<p class="hint">Keine Änderungen erfasst.</p>`}</div>
        <div class="button-row"><button class="btn" type="button" data-add="requirements.changes">${icon("plus")}Änderung</button></div>
      </section>
      <section class="card form-card">
        <h2>${icon("shield")}Technische Freigabe des Kunden</h2>
        <div class="form-grid">
          ${field("Freigabe-Nr.", "requirements.approvalNo", { attrs: 'maxlength="40"' })}
          ${field("Datum", "requirements.approvalDate", { type: "date" })}
          ${field("Freigegeben durch", "requirements.approvedBy", { attrs: 'maxlength="60"' })}
        </div>
      </section>
      <section class="card">
        <h2>${icon("search")}Kundenspezifische Anforderungen</h2>
        <div class="row-cards">${info.csr.map((item, index) => `
          <article class="row-card ${item.rating || ""}">
            ${rowHead(item.requirement || `Anforderung ${index + 1}`, `requirements.csr.${index}`)}
            <div class="form-grid">
              ${field("Anforderung", `requirements.csr.${index}.requirement`, { attrs: 'maxlength="200"', span: true })}
              ${field("Quelle / Dokument", `requirements.csr.${index}.source`, { attrs: 'maxlength="80"' })}
              ${ratingSelect(`requirements.csr.${index}.rating`)}
              ${field("Erfüllungsnachweis", `requirements.csr.${index}.evidence`, { attrs: 'maxlength="200"', span: true })}
            </div>
          </article>`).join("") || `<p class="hint">Keine Anforderungen erfasst.</p>`}</div>
        <div class="button-row"><button class="btn" type="button" data-add="requirements.csr">${icon("plus")}Anforderung</button></div>
      </section>`;
  }

  /* ----- Exporte ----- */
  async function buildOutput(kind) {
    const summary = summarize(sample);
    const base = exportBaseName(fileBase(sample));
    const pdf = "application/pdf";
    const needFeatures = () => { if (!summary.features.length) throw new Error("Zuerst Merkmale auf der Zeichnung stempeln."); };
    const drawingBytes = async () => {
      if (!sample.drawing?.hash) return null;
      const drawing = await getFile(drawingKey(sample.id)).catch(() => null);
      return drawing ? new Uint8Array(await drawing.data.arrayBuffer()) : null;
    };
    switch (kind) {
      case "cover-pdf": return { data: await coverDocument(sample, summary), name: `${base}_${sample.info.standard === "ppap" ? "PSW" : "Deckblatt_PPF"}.pdf`, type: pdf };
      case "overview-xlsx": {
        const items = elementList(sample.info).map(item => ({ ...item, toolTitle: item.tool ? toolMap[item.tool].title : "anderes System", status: elementStatus(sample, item).text }));
        return { data: await excelOverview(sample, items), name: `${base}_Nachweisuebersicht.xlsx`, type: xlsx };
      }
      case "dimensions-pdf": needFeatures(); return { data: await dimensionReport(sample, summary, { drawingBytes: await drawingBytes() }), name: `${base}_Massbericht.pdf`, type: pdf };
      case "drawing-pdf": {
        needFeatures();
        const bytes = await drawingBytes();
        if (!bytes) throw new Error("Die Zeichnung ist in diesem Browser nicht gespeichert. Bitte unter „Zeichnung & Merkmale“ öffnen.");
        return { data: await stampedPdf(bytes, summary.rows, undefined, sample.meta), name: `${base}_Zeichnung_gestempelt.pdf`, type: pdf };
      }
      case "dimensions-xlsx": needFeatures(); return { data: await excelPlan(sample.meta, summary.rows), name: `${base}_Merkmalliste.xlsx`, type: xlsx };
      case "supplier-xlsx": needFeatures(); return { data: await excelSupplierSheet(sample, summary.rows, summary.quantity), name: `${base}_Merkmalliste_Lieferant.xlsx`, type: xlsx };
      case "dimensions-dfq": needFeatures(); return { data: qdasPlan(sample.meta, summary.rows, { includeMeasurements: true }), name: `${base}_Messwerte.dfq`, type: "text/plain;charset=utf-8" };
      case "testing-pdf": return { data: await testingReport(sample, summary), name: `${base}_Werkstoff_Funktion.pdf`, type: pdf };
      case "testing-xlsx": return { data: await excelTesting(sample, testKinds), name: `${base}_Werkstoff_Funktion.xlsx`, type: xlsx };
      case "appearance-pdf": return { data: await appearanceReport(sample, summary), name: `${base}_Aussehensbericht.pdf`, type: pdf };
      case "capability-pdf": case "capability-xlsx": case "capability-dfq": {
        needFeatures();
        const items = summary.capability.filter(item => item.study?.n >= 2);
        if (!items.length) throw new Error("Zuerst Messreihen eingeben (mindestens 2 Werte je Merkmal).");
        if (kind === "capability-pdf") return { data: await capabilityReport(sample, { ...summary, capability: items }), name: `${base}_Prozessfaehigkeit.pdf`, type: pdf };
        if (kind === "capability-xlsx") return { data: await excelCapability(sample, items), name: `${base}_Prozessfaehigkeit.xlsx`, type: xlsx };
        const rows = characteristicRows(items.map(item => item.feature));
        return { data: qdasSeries(sample.meta, rows.map(row => ({ row, values: items.find(item => item.number === row.number).study.values }))),
          name: `${base}_Prozessfaehigkeit.dfq`, type: "text/plain;charset=utf-8" };
      }
      case "msa-pdf": return { data: await msaReport(sample, summary), name: `${base}_Pruefmittel_MSA.pdf`, type: pdf };
      case "msa-xlsx": return { data: await excelMsa(sample, summary.msa), name: `${base}_Pruefmittel_MSA.xlsx`, type: xlsx };
      case "flow-pdf": return { data: await flowDiagram(sample, summary), name: `${base}_Prozessablauf.pdf`, type: pdf };
      case "controlplan-pdf": needFeatures(); return { data: await controlPlan(sample, summary), name: `${base}_Produktionslenkungsplan.pdf`, type: pdf };
      case "controlplan-xlsx": needFeatures(); return { data: await excelControlPlan(sample, controlPlanRows(sample, summary.rows), { phase: planTypes.find(([key]) => key === sample.process.type)?.[1] }), name: `${base}_Produktionslenkungsplan.xlsx`, type: xlsx };
      case "labels-pdf": return { data: await sampleLabels(sample, summary), name: `${base}_Musteretiketten.pdf`, type: pdf };
      case "samples-pdf": return { data: await sampleSheet(sample, summary), name: `${base}_Musterbegleitschein.pdf`, type: pdf };
      case "requirements-pdf": return { data: await requirementsReport(sample, summary), name: `${base}_Aenderungen_Anforderungen.pdf`, type: pdf };
      default: throw new Error("Unbekannter Nachweis.");
    }
  }

  function created(toolKey) {
    markCreated(sample, toolKey);
    persist();
    const state = panels.get("uebersicht").querySelector(`[data-tool="${toolKey}"] .tool-state`);
    if (state) { state.textContent = `✓ erstellt ${formatStamp(sample.created[toolKey])}`; state.classList.add("ok"); }
    const head = panels.get(toolKey)?.querySelector(".output-head .hint");
    if (head) head.textContent = `Zuletzt erstellt ${formatStamp(sample.created[toolKey])} – danach in Babtec hochladen.`;
  }

  async function exportFile(kind, button) {
    if (button) button.disabled = true;
    try {
      const { data, name, type } = await buildOutput(kind);
      downloadExport(data, name, type);
      if (kind !== "supplier-xlsx") created(outputTool[kind]);
      ctx.toast(`${name} erstellt – in Babtec hochladen.`, "ok");
    } catch (error) {
      ctx.toast(error.message || "Der Nachweis konnte nicht erstellt werden.", "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function exportBundle(button) {
    button.disabled = true;
    try {
      const selected = new Set(selectedTools(sample).map(tool => tool.key));
      const parts = [];
      const skipped = [];
      const included = [];
      for (const [toolKey, kinds] of bundleOrder) {
        if (!selected.has(toolKey)) continue;
        for (const kind of kinds) {
          try {
            parts.push((await buildOutput(kind)).data);
            if (!included.includes(toolKey)) included.push(toolKey);
          } catch (error) {
            skipped.push(`${toolMap[toolKey].tab}: ${error.message}`);
          }
        }
      }
      if (!parts.length) throw new Error(skipped.join(" ") || "Keine Nachweise ausgewählt.");
      const name = `${exportBaseName(fileBase(sample))}_Bemusterungsbericht.pdf`;
      downloadExport(await mergePdfs(parts, `Bemusterungsbericht ${sample.info.babtecNo || sample.number}`), name, "application/pdf");
      included.forEach(created);
      ctx.toast(skipped.length ? `${name} erstellt. Nicht enthalten – ${skipped.join("; ")}` : `${name} erstellt – in Babtec hochladen.`, skipped.length ? "error" : "ok");
    } catch (error) {
      ctx.toast(error.message, "error");
    } finally {
      button.disabled = false;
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

  const renderers = {
    uebersicht: renderOverview, teil: renderPart, cover: renderCover, dimensions: renderDimensions, testing: renderTesting, appearance: renderAppearance,
    capability: renderCapability, msa: renderMsa, controlplan: renderControlPlan, samples: renderSamples, requirements: renderRequirements,
  };

  // Generische Bindung: data-bind="pfad.zum.wert" schreibt in die Bemusterung; Listen über data-add / data-remove.
  function onBind({ target }) {
    const path = target.dataset?.bind;
    if (!path) return false;
    const value = target.type === "checkbox" ? target.checked : target.value;
    setPath(sample, path, value);
    persist();
    live.get(tab)?.(path);
    return true;
  }
  root.addEventListener("input", event => {
    if (event.target.type === "checkbox" || event.target.tagName === "SELECT") return;
    onBind(event);
  });
  root.addEventListener("change", event => {
    if (event.target.type === "checkbox" || event.target.tagName === "SELECT") {
      if (!onBind(event)) return;
      if (/\.(rating|kind)$/.test(event.target.dataset.bind)) event.target.closest(".row-card")?.classList.remove("ok", "nok", "conditional");
      if (event.target.dataset.bind.endsWith(".rating") && event.target.value) event.target.closest(".row-card")?.classList.add(event.target.value);
    }
    if (event.target.matches("[data-add-series]") && event.target.value) {
      sample.capability.series[event.target.value] = "";
      persist();
      renderCapability(panels.get("capability"));
    }
  });

  root.addEventListener("click", event => {
    const tabButton = event.target.closest("[data-tab]");
    if (tabButton) return show(tabButton.dataset.tab);
    const goto = event.target.closest("[data-goto]");
    if (goto) {
      show(goto.dataset.goto, { focus: true });
      window.scrollTo(0, 0);
      return;
    }
    const selection = event.target.closest("[data-select]");
    if (selection) {
      const keys = new Set(selectedTools(sample).map(tool => tool.key));
      if (selection.checked) keys.add(selection.dataset.select); else keys.delete(selection.dataset.select);
      sample.toolSelection = tools.map(tool => tool.key).filter(key => keys.has(key));
      persist();
      renderOverview(panels.get("uebersicht"));
      renderNav();
      return;
    }
    if (event.target.closest("[data-reset-selection]") || event.target.closest("[data-select-all]")) {
      sample.toolSelection = event.target.closest("[data-select-all]") ? tools.map(tool => tool.key) : null;
      persist();
      renderOverview(panels.get("uebersicht"));
      renderNav();
      return;
    }
    const add = event.target.closest("[data-add]");
    if (add) {
      const list = getPath(sample, add.dataset.add);
      const template = add.dataset.template ? JSON.parse(add.dataset.template) : {};
      if (add.dataset.add === "process.steps") template.number = String((list.length + 1) * 10);
      list.push({ id: rowId(), ...template });
      persist();
      renderers[tab](panels.get(tab));
      const cards = panels.get(tab).querySelectorAll(`[data-remove^="${add.dataset.add}."]`);
      cards[cards.length - 1]?.closest(".row-card")?.querySelector("input, select, textarea")?.focus();
      return;
    }
    const remove = event.target.closest("[data-remove]");
    if (remove) {
      const parts = remove.dataset.remove.split(".");
      const index = Number(parts.pop());
      if (!window.confirm("Diesen Eintrag entfernen?")) return;
      getPath(sample, parts.join(".")).splice(index, 1);
      persist();
      renderers[tab](panels.get(tab));
      return;
    }
    const series = event.target.closest("[data-remove-series]");
    if (series) {
      delete sample.capability.series[series.dataset.removeSeries];
      persist();
      renderCapability(panels.get("capability"));
      return;
    }
    const exporter = event.target.closest("[data-export]");
    if (exporter) return exportFile(exporter.dataset.export, exporter);
    const bundle = event.target.closest("[data-bundle]");
    if (bundle) return exportBundle(bundle);
    const attachment = event.target.closest("[data-attachment]");
    if (attachment) return downloadStored(attachmentKey(sample.id, attachment.dataset.attachment), attachment.textContent).catch(error => ctx.toast(error.message, "error"));
    if (event.target.closest("[data-share]")) return shareSample(sample, ctx);
    if (event.target.closest("[data-copy]")) {
      const next = resampleFrom(sample, loadSamples(store));
      store.write(sampleKey(next.id), next);
      copyDrawing(sample.id, next.id).finally(() => { location.hash = `#erstbemusterung/${next.id}/teil`; });
    }
    if (event.target.closest("[data-delete]")) {
      if (!window.confirm(`${sample.info.babtecNo || sample.number} mit Zeichnung und allen Eingaben in diesem Browser endgültig löschen?`)) return;
      store.remove(sampleKey(sample.id));
      deleteFiles(`${sampleKey(sample.id)}:`).catch(() => {});
      ctx.toast(`${sample.number} gelöscht.`, "ok");
      location.hash = "#erstbemusterung";
    }
  });
  root.querySelector(".steps").addEventListener("keydown", event => {
    const visible = visibleTabs();
    const index = visible.findIndex(([key]) => key === tab);
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : -2;
    if (next === -2 || !visible[next]) return;
    event.preventDefault();
    show(visible[next][0], { focus: true });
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
  description: "Nachweise für die Bemusterung nach PPAP und VDA 2 einzeln erstellen – als PDF, Excel oder Q-DAS zum Hochladen in Babtec.",
  icon: "stamp",
  mount,
};

/** Creates an empty sample and returns its route. */
export function newSampleRoute(store) {
  const sample = createSample(loadSamples(store), { info: { inspector: store.read("ui:inspector") ?? "" } });
  store.write(sampleKey(sample.id), sample);
  return `#erstbemusterung/${sample.id}/teil`;
}

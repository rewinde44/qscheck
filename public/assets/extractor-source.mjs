import { openDrawing } from "./inspection-pdf.mjs";
import { preparePdfCanvas } from "./pdf-workbench.mjs";

const vendor = new URL("../vendor/", import.meta.url);
let ocrLibrary;

function loadOcr() {
  ocrLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("tesseract.js", vendor).href;
    script.onload = () => resolve(globalThis.Tesseract);
    script.onerror = () => {
      ocrLibrary = undefined;
      script.remove();
      reject(new Error("Texterkennung konnte nicht geladen werden."));
    };
    document.head.append(script);
  });
  return ocrLibrary;
}

export const sourceTemplate = footer => `
  <section class="inspection-panel" aria-labelledby="extract-source-title">
    <div class="inspection-panel-header">
      <div class="inspection-panel-title">
        <h2 id="extract-source-title">Quelle</h2>
        <span id="extract-filename" class="drawing-name"></span>
      </div>
      <label class="button button-secondary file-button">PDF öffnen<input id="extract-file" type="file" accept=".pdf,application/pdf"></label>
    </div>
    <div id="extract-controls" class="drawing-toolbar" hidden>
      <div class="drawing-controls">
        <button id="extract-prev" type="button" class="tool-button" aria-label="Vorherige Seite">‹</button>
        <select id="extract-page" aria-label="PDF-Seite"></select>
        <button id="extract-next" type="button" class="tool-button" aria-label="Nächste Seite">›</button>
      </div>
      <div class="drawing-controls" aria-label="Ansicht">
        <button id="extract-layout" type="button" class="tool-button" aria-pressed="true">PDF</button>
        <button id="extract-text" type="button" class="tool-button" aria-pressed="false">Seitentext</button>
      </div>
      <div class="drawing-controls" id="extract-zoom">
        <button id="extract-out" type="button" class="tool-button" aria-label="Verkleinern">−</button>
        <button id="extract-fit" type="button" class="tool-button">Einpassen</button>
        <button id="extract-in" type="button" class="tool-button" aria-label="Vergrößern">+</button>
      </div>
      <button id="extract-ocr" type="button" class="tool-button">Texterkennung</button>
    </div>
    <p id="extract-source-status" class="drawing-hint extract-source-status" role="status" hidden></p>
    <div id="extract-source" class="drawing-scroll">
      <div id="extract-source-empty" class="drawing-empty">
        <strong>PDF öffnen oder hierher ziehen</strong>
        <span>Markiere den gewünschten Text auf der Seite.</span>
      </div>
      <div id="extract-stage" class="drawing-stage" hidden></div>
      <div id="extract-text-view" class="extract-text-view" hidden>
        <button id="extract-whole-page" type="button" class="tool-button">Ganze Seite auswählen</button>
        <pre id="extract-page-text" tabindex="0" aria-label="Kopierbarer Seitentext"></pre>
      </div>
    </div>
    ${footer}
  </section>`;

export function mountExtractorSource(root, selectExcerpt, clearExcerpt) {
  const byId = id => root.querySelector(`#extract-${id}`);
  const fileInput = byId("file");
  const area = byId("source");
  const stage = byId("stage");
  const textView = byId("text-view");
  const pageText = byId("page-text");
  const pagePicker = byId("page");
  const status = byId("source-status");
  const ocrButton = byId("ocr");
  let current;
  let canvasTask, textLayer, resizeTimer, disposed = false, paintVersion = 0;
  let pageNumber = 1, zoom = 1, textMode = false, shownText = "", painted = false;

  function report(message, error = false) {
    status.textContent = message;
    status.hidden = !message;
    status.toggleAttribute("data-error", error);
  }

  function updateControls() {
    const pdf = current?.pdf;
    const ocr = current?.pages.get(pageNumber);
    byId("controls").hidden = !pdf;
    byId("source-empty").hidden = Boolean(pdf);
    byId("prev").disabled = pageNumber === 1;
    byId("next").disabled = !pdf || pageNumber >= pdf.numPages;
    pagePicker.value = String(pageNumber);
    byId("layout").setAttribute("aria-pressed", String(!textMode));
    byId("text").setAttribute("aria-pressed", String(textMode));
    byId("zoom").hidden = textMode;
    byId("out").disabled = zoom <= .75;
    byId("in").disabled = zoom >= 3;
    byId("whole-page").disabled = !shownText.trim();
    ocrButton.disabled = !pdf || Boolean(current.ocrJob) || Boolean(ocr?.text.trim());
    ocrButton.textContent = ocr?.text.trim() ? "OCR erkannt" : "Texterkennung";
    stage.hidden = !pdf || textMode || !painted;
    textView.hidden = !pdf || !textMode;
  }

  function closeSource(source) {
    source?.loadTask?.destroy().catch(() => {});
    source?.worker?.terminate().catch(() => {});
    source?.ocrRender?.cancel();
  }

  async function open(file) {
    if (!file || disposed) return;
    const source = { pages: new Map(), autoTried: new Set() };
    paintVersion++;
    canvasTask?.cancel();
    textLayer?.cancel();
    closeSource(current);
    current = source;
    clearExcerpt();
    shownText = pageText.textContent = "";
    byId("filename").textContent = file.name;
    painted = false;
    updateControls();
    report("PDF wird geöffnet …");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (current !== source) return;
      source.pdf = await openDrawing(bytes, task => {
        if (current !== source) return false;
        source.loadTask = task;
      });
      if (current !== source) return;
      pagePicker.replaceChildren(...Array.from({ length: source.pdf.numPages }, (_, i) => new Option(`${i + 1} / ${source.pdf.numPages}`, i + 1)));
      pageNumber = 1;
      zoom = 1;
      textMode = false;
      area.scrollTo(0, 0);
      updateControls();
      void paint();
    } catch (error) {
      if (current !== source) return;
      report(error.name === "PasswordException" ? "Die PDF ist passwortgeschützt. Öffne eine entsperrte Kopie." : "Die PDF konnte nicht geöffnet werden. Prüfe, ob sich die Datei in einem PDF-Reader öffnen lässt.", true);
    }
  }

  async function paint() {
    const source = current;
    if (!source?.pdf) return;
    const version = ++paintVersion;
    const number = pageNumber;
    const stillCurrent = () => current === source && version === paintVersion;
    canvasTask?.cancel();
    textLayer?.cancel();
    const layer = document.createElement("div");
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", `PDF-Vorschau, Seite ${number}`);
    try {
      const page = await source.pdf.getPage(number);
      if (!stillCurrent()) return;
      const { viewport, transform } = preparePdfCanvas(page, area, stage, canvas, zoom);
      canvasTask = page.render({ canvas, viewport, transform });
      const contentPromise = page.getTextContent().catch(() => null);
      await canvasTask.promise;
      if (!stillCurrent()) return;
      const content = await contentPromise;
      if (!stillCurrent()) return;
      const nativeText = content?.items.map(item => item.str === undefined ? "" : item.str + (item.hasEOL ? "\n" : "")).join("").trim() ?? "";
      const hasNativeText = /[\p{L}\p{N}]/u.test(nativeText);
      const recognized = source.pages.get(number);
      const hasOcr = Boolean(recognized?.text.trim());
      shownText = hasOcr ? recognized.text.trim() : nativeText;
      pageText.textContent = shownText || "Auf dieser Seite ist noch kein Text verfügbar.";
      layer.className = hasOcr ? "extract-ocr-layer" : "textLayer";
      stage.style.setProperty("--total-scale-factor", viewport.scale * viewport.userUnit);
      stage.replaceChildren(canvas, layer);
      painted = true;
      updateControls();
      if (hasOcr) {
        drawOcrWords(layer, recognized, viewport);
        report("Text erkannt. Prüfe bei Scans besonders Zahlen und Sonderzeichen.");
      } else if (hasNativeText) {
        const { TextLayer } = await import(new URL("pdf.mjs", vendor).href);
        if (!stillCurrent()) return;
        textLayer = new TextLayer({ textContentSource: content, container: layer, viewport });
        await textLayer.render();
        if (stillCurrent() && source.ocrJob?.number !== number) report("");
      } else if (!source.autoTried.has(number) && !source.ocrJob) {
        source.autoTried.add(number);
        void recognize();
      } else if (source.ocrJob?.number !== number) {
        report("Kein Text auf dieser Seite gefunden. Die Texterkennung kann erneut gestartet werden.");
      }
    } catch (error) {
      if (!stillCurrent() || error.name === "RenderingCancelledException" || error.name === "AbortException") return;
      report(shownText ? "Seitentext ist verfügbar. Die Textmarkierung in der PDF-Ansicht konnte nicht geladen werden." : "Die Seite konnte nicht vollständig angezeigt werden.", true);
    }
  }

  async function recognize() {
    const source = current;
    if (!source?.pdf || source.ocrJob) return;
    const number = pageNumber;
    const job = { number };
    const showProgress = () => current === source && pageNumber === number;
    source.ocrJob = job;
    report("Texterkennung läuft …");
    updateControls();
    try {
      const { createWorker } = await loadOcr();
      if (current !== source) return;
      const page = await source.pdf.getPage(number);
      if (current !== source) return;
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3.4, 3600 / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const image = document.createElement("canvas");
      image.width = Math.ceil(viewport.width);
      image.height = Math.ceil(viewport.height);
      source.ocrRender = page.render({ canvas: image, viewport });
      await source.ocrRender.promise;
      source.ocrRender = undefined;
      if (current !== source) return;
      const options = {
        workerPath: new URL("ocr-worker.js", vendor).href,
        corePath: new URL("ocr-core/", vendor).href,
        langPath: new URL("ocr-lang", vendor).href,
        cacheMethod: "none",
        workerBlobURL: false,
        logger: message => {
          if (current === source && source.ocrJob?.number === pageNumber && message.status === "recognizing text") {
            report(`Texterkennung läuft … ${Math.round(message.progress * 100)} %`);
          }
        },
      };
      const worker = source.worker ?? await startWorker(createWorker, options);
      if (current !== source) {
        await worker.terminate();
        return;
      }
      source.worker = worker;
      const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
      if (current !== source) return;
      source.pages.set(number, { text: data.text ?? "", blocks: data.blocks, width: viewport.width, height: viewport.height });
      if (showProgress() && data.text?.trim()) void paint();
      else if (showProgress()) report("Die Texterkennung hat keinen lesbaren Text gefunden.", true);
    } catch (error) {
      if (source.worker) {
        void source.worker.terminate().catch(() => {});
        source.worker = undefined;
      }
      if (showProgress()) report("Texterkennung konnte nicht abgeschlossen werden. Starte sie bei Bedarf erneut.", true);
    } finally {
      if (current === source) {
        source.ocrJob = undefined;
        updateControls();
        if (pageNumber !== number && painted && !shownText && !source.autoTried.has(pageNumber)) void paint();
      }
    }
  }

  function captureSelection() {
    const selection = document.getSelection();
    if (!shownText || !selection?.anchorNode || selection.isCollapsed) return;
    const layer = textMode ? pageText : stage.querySelector(".textLayer, .extract-ocr-layer");
    if (!layer?.contains(selection.anchorNode) || !layer.contains(selection.focusNode)) return;
    const value = selection.toString().trim();
    if (value) selectExcerpt(value, pageNumber);
  }

  function changePage(number) {
    if (!current?.pdf || number < 1 || number > current.pdf.numPages || number === pageNumber) return;
    pageNumber = number;
    painted = false;
    shownText = pageText.textContent = "";
    area.scrollTo(0, 0);
    updateControls();
    report("Seite wird geladen …");
    void paint();
  }

  function setZoom(value) {
    zoom = Math.min(3, Math.max(.75, value));
    updateControls();
    void paint();
  }

  fileInput.addEventListener("change", () => { void open(fileInput.files[0]); fileInput.value = ""; });
  area.addEventListener("dragover", event => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    area.classList.add("is-drop-target");
  });
  area.addEventListener("dragleave", event => { if (!area.contains(event.relatedTarget)) area.classList.remove("is-drop-target"); });
  area.addEventListener("drop", event => {
    event.preventDefault();
    area.classList.remove("is-drop-target");
    void open(event.dataTransfer.files[0]);
  });
  document.addEventListener("selectionchange", captureSelection);
  area.addEventListener("pointerup", captureSelection);
  pagePicker.addEventListener("change", () => changePage(Number(pagePicker.value)));
  byId("prev").onclick = () => changePage(pageNumber - 1);
  byId("next").onclick = () => changePage(pageNumber + 1);
  byId("layout").onclick = () => { textMode = false; updateControls(); area.scrollTo(0, 0); };
  byId("text").onclick = () => { textMode = true; updateControls(); area.scrollTo(0, 0); };
  byId("fit").onclick = () => setZoom(1);
  byId("in").onclick = () => setZoom(zoom + .25);
  byId("out").onclick = () => setZoom(zoom - .25);
  function selectWholePage() {
    if (!shownText) return;
    pageText.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(pageText);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    selectExcerpt(shownText, pageNumber);
  }

  byId("whole-page").onclick = selectWholePage;
  pageText.addEventListener("keydown", event => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "a") return;
    event.preventDefault();
    selectWholePage();
  });
  ocrButton.onclick = () => { void recognize(); };
  let areaWidth = area.offsetWidth;
  const resize = new ResizeObserver(() => {
    if (areaWidth === area.offsetWidth) return;
    areaWidth = area.offsetWidth;
    if (!current?.pdf || textMode) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(paint, 100);
  });
  resize.observe(area);
  updateControls();

  return () => {
    disposed = true;
    document.removeEventListener("selectionchange", captureSelection);
    resize.disconnect();
    clearTimeout(resizeTimer);
    canvasTask?.cancel();
    textLayer?.cancel();
    closeSource(current);
    current = undefined;
  };
}

async function startWorker(createWorker, options) {
  let timer, expired = false;
  const initializing = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error("Zeitüberschreitung beim Laden der Texterkennung."));
    }, 60_000);
    createWorker(["deu", "eng"], 1, { ...options, errorHandler: reject }).then(worker => {
      if (expired) void worker.terminate();
      else resolve(worker);
    }, reject);
  });
  try {
    return await initializing;
  } finally {
    clearTimeout(timer);
  }
}

function drawOcrWords(layer, recognized, viewport) {
  const scaleX = viewport.width / recognized.width;
  const scaleY = viewport.height / recognized.height;
  const measure = document.createElement("canvas").getContext("2d");
  const fragments = document.createDocumentFragment();
  for (const block of recognized.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        for (const word of line.words) {
          const { x0, y0, x1, y1 } = word.bbox;
          const span = document.createElement("span");
          const height = (y1 - y0) * scaleY;
          const width = (x1 - x0) * scaleX;
          measure.font = `${height}px sans-serif`;
          const measured = measure.measureText(word.text).width;
          if (!width || !height || !measured) continue;
          span.textContent = `${word.text} `;
          Object.assign(span.style, {
            left: `${x0 * scaleX}px`, top: `${y0 * scaleY}px`, fontSize: `${height}px`,
            transform: `scaleX(${width / measured})`,
          });
          fragments.append(span);
        }
        fragments.append(document.createElement("br"));
      }
    }
  }
  layer.append(fragments);
}

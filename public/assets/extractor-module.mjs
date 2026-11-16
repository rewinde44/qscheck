import { sourceTemplate, mountExtractorSource } from "./extractor-source.mjs";
import { openWordDocument, placeholderRange, renderWordDocument, wordMime } from "./extractor-word.mjs";
import { downloadExport, loadExcel } from "./inspection-export.mjs";
import { positionDivider } from "./pdf-workbench.mjs";

const draftKey = "extractor:draft";
let wordSession;
let showWord = false;

function warnOfUnsavedWord(event) {
  if (!wordSession || wordSession.revision === wordSession.savedRevision) return;
  event.preventDefault();
  event.returnValue = true;
}

function updateWordWarning() {
  window.removeEventListener("beforeunload", warnOfUnsavedWord);
  if (wordSession && wordSession.revision !== wordSession.savedRevision) {
    window.addEventListener("beforeunload", warnOfUnsavedWord);
  }
}
const legacyColumns = [["Eigenschaft", "property"], ["Sollwert", "target"], ["Istwert", "actual"],
  ["Prüfnorm", "standard"], ["Einheit", "unit"], ["Prüfbedingungen", "conditions"]];

function initialBlocks(store) {
  const saved = store.read(draftKey);
  if (Array.isArray(saved)) return saved;
  const legacy = store.read("material:draft");
  if (!legacy) return [];
  const blocks = [];
  const text = [["Materialbezeichnung", "name"], ["Kennung", "code"], ["Revision", "revision"], ["Stand", "date"]]
    .filter(([, key]) => legacy[key]?.trim()).map(([label, key]) => `${label}: ${legacy[key]}`).join("\n");
  if (text) blocks.push({ kind: "text", title: "Materialangaben", text });
  const rows = (legacy.rows ?? []).map(row => legacyColumns.map(([, key]) => row[key] ?? ""))
    .filter(row => row.some(value => value.trim()));
  if (rows.length) blocks.push({ kind: "table", title: "Materialeigenschaften", headers: legacyColumns.map(([label]) => label), rows });
  return blocks;
}

const transferTemplate = `
  <div class="extract-selection" id="extract-selection" hidden>
    <div class="extract-selection-head">
      <label id="extract-selection-label" for="extract-selection-text">Ausgewählter Text</label>
      <button id="extract-discard" type="button" class="tool-button">Verwerfen</button>
    </div>
    <textarea id="extract-selection-text" rows="3" aria-describedby="extract-selection-message" hidden></textarea>
    <p id="extract-selection-message" role="status"></p>
    <button id="extract-undo" type="button" class="tool-button" hidden>Einfügen rückgängig</button>
  </div>`;

const template = `
  <section class="inspection extractor" aria-labelledby="extract-title">
    <div class="inspection-heading">
      <h1 id="extract-title">PDF-Extractor</h1>
      <div class="inspection-actions">
        <label class="button button-secondary file-button">Word öffnen<input id="extract-word-file" type="file" accept=".docx,${wordMime}"></label>
        <button id="extract-export-word" type="button" class="button extract-primary" hidden>Word herunterladen</button>
        <button id="extract-export-txt" type="button" class="button button-secondary">Text (.txt)</button>
        <button id="extract-export-xlsx" type="button" class="button extract-primary">Excel (.xlsx)</button>
      </div>
    </div>
    <p id="extract-export-status" class="inspection-status" role="status" hidden></p>
    <div class="inspection-workbench extract-workbench" id="extract-workbench">
      ${sourceTemplate(transferTemplate)}
      <div class="inspection-divider" id="extract-divider" role="separator" tabindex="0" aria-label="Breite der PDF-Ansicht"
        aria-orientation="vertical" aria-valuemin="30" aria-valuemax="70" aria-valuenow="50"></div>
      <section class="inspection-panel extract-editor-panel" aria-labelledby="extract-editor-title">
        <div class="inspection-panel-header extract-editor-header">
          <div class="inspection-panel-title">
            <h2 id="extract-editor-title">Editor</h2>
            <span id="extract-word-name" class="drawing-name" hidden></span>
          </div>
          <div class="drawing-controls extract-editor-actions">
            <button id="extract-toggle-word" type="button" class="tool-button" hidden>Freies Blatt</button>
            <button id="extract-add-table" type="button" class="tool-button">+ Tabelle</button>
            <button id="extract-add-text" type="button" class="tool-button">+ Textblock</button>
          </div>
        </div>
        <div class="inspection-list-scroll extract-editor-scroll">
          <div id="extract-blocks" class="extract-sheet" aria-label="Dokumentblatt"></div>
          <div id="extract-word-sheet" class="extract-sheet extract-word-sheet" aria-label="Word-Dokument" hidden></div>
        </div>
      </section>
    </div>
  </section>`;

function action(label, run, name = label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tool-button";
  button.textContent = label;
  if (name !== label) {
    button.title = name;
    button.setAttribute("aria-label", name);
  }
  if (run) button.addEventListener("click", run);
  return button;
}

function field(value, name, placeholder = "", multiline = true) {
  const control = document.createElement(multiline ? "textarea" : "input");
  control.value = value;
  control.setAttribute("aria-label", name);
  control.placeholder = placeholder;
  if (multiline) control.rows = 1;
  return control;
}

function hasContent(block) {
  return block.title.trim() || (block.kind === "text" ? block.text.trim()
    : block.headers.some(value => value.trim()) || block.rows.some(row => row.some(value => value.trim())));
}

function mount(root, store) {
  root.innerHTML = template;
  const byId = id => root.querySelector(`#extract-${id}`);
  const host = byId("blocks");
  const wordHost = byId("word-sheet");
  const editorScroll = host.parentElement;
  const selection = byId("selection");
  const selectionLabel = byId("selection-label");
  const message = byId("selection-message");
  const selectionText = byId("selection-text");
  const discard = byId("discard");
  const undo = byId("undo");
  const txt = byId("export-txt");
  const xlsx = byId("export-xlsx");
  const wordExport = byId("export-word");
  const wordFile = byId("word-file");
  const status = byId("export-status");
  const blocks = initialBlocks(store);
  let excerpt, lastTransfer, exporting = false, importing = false, disposed = false;
  let drag, dragFrame, dropPosition;
  const canTransfer = () => Boolean(excerpt?.text.trim());

  function syncExports() {
    txt.disabled = xlsx.disabled = exporting || !blocks.some(hasContent);
    wordExport.disabled = exporting || importing || !wordSession;
    wordFile.disabled = exporting || importing;
  }

  function save() {
    store.write(draftKey, blocks);
    syncExports();
  }

  function syncSelection(feedback = "") {
    selection.hidden = !excerpt && !lastTransfer && !feedback;
    host.classList.toggle("is-ready", canTransfer());
    wordHost.classList.toggle("is-ready", canTransfer());
    selectionText.hidden = selectionLabel.parentElement.hidden = !excerpt;
    undo.hidden = !lastTransfer || Boolean(excerpt);
    if (excerpt) selectionLabel.textContent = `Ausgewählter Text · Seite ${excerpt.page}`;
    const hint = excerpt ? "Text bearbeiten und ein Zielfeld anklicken oder mit Eingabe übernehmen." : feedback;
    if (message.textContent !== hint) message.textContent = hint;
    if (selectionText.value !== (excerpt?.text ?? "")) selectionText.value = excerpt?.text ?? "";
  }

  function clearExcerpt() {
    excerpt = undefined;
    syncSelection();
  }

  function clearSourceSelection() {
    const activeSelection = document.getSelection();
    if (byId("source").contains(activeSelection?.anchorNode)) activeSelection.removeAllRanges();
  }

  const disposeSource = mountExtractorSource(root, (text, page) => {
    if (!text.trim() || (excerpt?.original === text && excerpt.page === page)) return;
    excerpt = { original: text, text, page };
    syncSelection();
  }, clearExcerpt);
  positionDivider(byId("workbench"), byId("divider"));

  selectionText.addEventListener("input", () => {
    if (!excerpt) return;
    excerpt.text = selectionText.value;
    host.classList.toggle("is-ready", canTransfer());
    wordHost.classList.toggle("is-ready", canTransfer());
  });

  discard.onclick = () => {
    clearExcerpt();
    clearSourceSelection();
  };

  function attachTarget(control, update, wordTarget) {
    control.dataset.extractTarget = "";
    const saveTarget = wordTarget ? updateWordWarning : save;
    control.addEventListener("input", () => {
      update(control.value);
      if (lastTransfer && (wordTarget || lastTransfer.control === control)) {
        lastTransfer = undefined;
        syncSelection();
      }
      saveTarget();
    });
    function insert() {
      if (!canTransfer()) return;
      const previous = control.value;
      let start = control.selectionStart ?? previous.length;
      let end = control.selectionEnd ?? start;
      const wordPlaceholder = wordTarget?.placeholder();
      const replace = wordTarget && (wordPlaceholder || start === end) && placeholderRange(previous, start, wordPlaceholder);
      if (replace) [start, end] = replace;
      const plain = control.tagName === "INPUT" ? excerpt.text.replace(/\s+/g, " ") : excerpt.text;
      const left = start > 0 && /\S/u.test(previous[start - 1]) && !/^\s/u.test(plain) ? " " : "";
      const nextCharacter = wordTarget ? /[\p{L}\p{N}]/u : /\S/u;
      const right = end < previous.length && nextCharacter.test(previous[end]) && !/\s$/u.test(plain) ? " " : "";
      const restore = wordTarget?.snapshot();
      control.setRangeText(`${left}${plain}${right}`, start, end, "end");
      update(control.value);
      excerpt = undefined;
      clearSourceSelection();
      lastTransfer = { control, previous, start, end, update, restore };
      saveTarget();
      syncSelection("Auswahl eingefügt.");
    }
    control.addEventListener("click", insert);
    control.addEventListener("keydown", event => {
      if (event.key !== "Enter" || event.isComposing || !canTransfer()) return;
      event.preventDefault();
      insert();
    });
  }

  undo.onclick = () => {
    if (!lastTransfer) return;
    const { control, previous, start, end, update, restore } = lastTransfer;
    lastTransfer = undefined;
    if (restore) {
      restore();
      renderWord();
      updateWordWarning();
      syncSelection("Einfügen rückgängig gemacht.");
      return;
    }
    control.value = previous;
    control.focus();
    control.setSelectionRange(start, end);
    update(previous);
    save();
    syncSelection("Einfügen rückgängig gemacht.");
  };

  function mutate(change, focusBlock, selector) {
    change();
    save();
    renderBlocks();
    if (focusBlock !== undefined) host.querySelector(`[data-block-index="${focusBlock}"] ${selector}`)?.focus();
  }

  function renderBlocks() {
    lastTransfer = undefined;
    const contents = document.createDocumentFragment();
    blocks.forEach((block, index) => contents.append(renderInsertPosition(index), renderBlock(block, index)));
    contents.append(renderInsertPosition(blocks.length));
    host.replaceChildren(contents);
    syncSelection();
  }

  function renderWord() {
    wordHost.replaceChildren(renderWordDocument(wordSession, attachTarget));
    if (wordHost.querySelector("[data-extract-target]")) return;
    const hint = document.createElement("p");
    hint.className = "drawing-hint";
    hint.textContent = "Im Haupttext dieser Word-Datei wurden keine bearbeitbaren Textfelder gefunden.";
    wordHost.prepend(hint);
  }

  function renderMode() {
    host.hidden = showWord;
    wordHost.hidden = !showWord;
    txt.hidden = xlsx.hidden = showWord;
    wordExport.hidden = !showWord;
    byId("add-table").hidden = byId("add-text").hidden = showWord;
    const toggle = byId("toggle-word");
    toggle.hidden = !wordSession;
    toggle.textContent = showWord ? "Freies Blatt" : "Word-Dokument";
    const name = byId("word-name");
    name.hidden = !showWord;
    name.textContent = showWord ? wordSession.name : "";
    name.title = name.textContent;
    byId("editor-title").textContent = showWord ? "Word" : "Editor";
    lastTransfer = undefined;
    syncSelection();
    syncExports();
  }

  byId("toggle-word").onclick = () => {
    showWord = !showWord;
    status.hidden = true;
    renderMode();
    editorScroll.scrollTop = 0;
  };

  function report(message, error = false) {
    status.textContent = message;
    status.toggleAttribute("data-error", error);
    status.hidden = false;
  }

  wordFile.onchange = async () => {
    const file = wordFile.files[0];
    wordFile.value = "";
    if (!file || importing || exporting) return;
    if (wordSession && wordSession.revision !== wordSession.savedRevision
      && !window.confirm("Ungespeicherte Änderungen am Word-Dokument verwerfen und eine andere Datei öffnen?")) return;
    importing = true;
    syncExports();
    report("Word-Datei wird geöffnet …");
    try {
      const loaded = await openWordDocument(file);
      if (disposed) return;
      wordSession = loaded;
      showWord = true;
      renderWord();
      renderMode();
      updateWordWarning();
      editorScroll.scrollTop = 0;
      status.hidden = true;
    } catch (error) {
      if (!disposed) report(error.message || "Word-Datei konnte nicht geöffnet werden.", true);
    } finally {
      importing = false;
      if (!disposed) syncExports();
    }
  };

  wordExport.onclick = async () => {
    if (!wordSession || importing || exporting) return;
    const document = wordSession;
    const revision = document.revision;
    exporting = true;
    syncExports();
    report("Word-Datei wird erstellt …");
    try {
      const bytes = await document.export();
      if (disposed) return;
      downloadExport(bytes, document.name.replace(/\.docx$/i, "-ausgefüllt.docx"), wordMime);
      document.savedRevision = revision;
      updateWordWarning();
      report("Word-Datei heruntergeladen.");
    } catch (error) {
      if (!disposed) report(error.message || "Word-Datei konnte nicht erstellt werden.", true);
    } finally {
      exporting = false;
      if (!disposed) syncExports();
    }
  };

  function insertBlock(kind, position) {
    const block = kind === "table" ? { kind, title: "", headers: ["", ""], rows: [["", ""]] } : { kind, title: "", text: "" };
    mutate(() => blocks.splice(position, 0, block), position, kind === "table" ? "thead input" : ".extract-prose");
  }

  function renderInsertPosition(position) {
    const slot = document.createElement("div");
    slot.className = "extract-insert-position";
    slot.dataset.insertPosition = position;
    if (!blocks.length) slot.classList.add("is-empty");
    const place = position < blocks.length ? `vor Block ${position + 1}` : "am Ende des Blatts";
    slot.append(action("+ Tabelle", () => insertBlock("table", position), `Tabelle ${place} einfügen`),
      action("+ Textblock", () => insertBlock("text", position), `Textblock ${place} einfügen`));
    return slot;
  }

  function moveBlock(index, position) {
    const next = position > index ? position - 1 : position;
    if (next === index || next < 0 || next >= blocks.length) return;
    mutate(() => {
      const [block] = blocks.splice(index, 1);
      blocks.splice(next, 0, block);
    }, next, ".extract-grip");
  }

  function showDropPosition(position) {
    if (position === dropPosition) return;
    host.querySelector(".is-drop-target")?.classList.remove("is-drop-target");
    dropPosition = position;
    if (position !== undefined) host.querySelector(`[data-insert-position="${position}"]`)?.classList.add("is-drop-target");
  }

  function updateDropPosition() {
    const hit = document.elementFromPoint(drag.x, drag.y);
    if (!host.contains(hit)) return showDropPosition(undefined);
    const slot = hit.closest("[data-insert-position]");
    if (slot) return showDropPosition(Number(slot.dataset.insertPosition));
    const block = hit.closest("[data-block-index]");
    if (!block) return showDropPosition(blocks.length);
    const bounds = block.getBoundingClientRect();
    const after = drag.y >= bounds.top + bounds.height / 2;
    showDropPosition(Number(block.dataset.blockIndex) + Number(after));
  }

  function scrollWhileDragging() {
    const bounds = editorScroll.getBoundingClientRect();
    if (drag.x >= bounds.left && drag.x <= bounds.right && drag.y >= bounds.top && drag.y <= bounds.bottom) {
      const fromTop = drag.y - bounds.top;
      const fromBottom = bounds.bottom - drag.y;
      const previous = editorScroll.scrollTop;
      if (fromTop < 32) editorScroll.scrollTop -= Math.ceil((32 - fromTop) / 3);
      else if (fromBottom < 32) editorScroll.scrollTop += Math.ceil((32 - fromBottom) / 3);
      if (editorScroll.scrollTop !== previous) updateDropPosition();
    }
    dragFrame = requestAnimationFrame(scrollWhileDragging);
  }

  function clearDrag() {
    if (dragFrame !== undefined) cancelAnimationFrame(dragFrame);
    dragFrame = drag = undefined;
    host.classList.remove("is-dragging");
    showDropPosition(undefined);
  }

  function attachDrag(grip, index) {
    grip.addEventListener("pointerdown", event => {
      if (event.button !== 0 || drag) return;
      grip.setPointerCapture(event.pointerId);
      drag = { index, pointer: event.pointerId, startX: event.clientX, startY: event.clientY };
    });
    grip.addEventListener("pointermove", event => {
      if (drag?.pointer !== event.pointerId) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (!drag.active) {
        if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 5) return;
        drag.active = true;
        host.classList.add("is-dragging");
        dragFrame = requestAnimationFrame(scrollWhileDragging);
      }
      updateDropPosition();
    });
    grip.addEventListener("pointerup", event => {
      if (drag?.pointer !== event.pointerId) return;
      if (drag.active) {
        drag.x = event.clientX;
        drag.y = event.clientY;
        updateDropPosition();
      }
      const target = dropPosition;
      clearDrag();
      if (target !== undefined) moveBlock(index, target);
    });
    grip.addEventListener("lostpointercapture", event => {
      if (drag?.pointer === event.pointerId) clearDrag();
    });
  }

  function renderBlock(block, index) {
    const wrapper = document.createElement("section");
    wrapper.className = "extract-block";
    wrapper.dataset.blockIndex = index;
    const type = block.kind === "table" ? "Tabelle" : "Textblock";
    const titleBar = document.createElement("div");
    titleBar.className = "extract-block-header";
    const grip = action("⠿", null, `${type} ${index + 1} ziehen oder mit Pfeiltasten verschieben`);
    grip.classList.add("extract-grip", "extract-block-control");
    attachDrag(grip, index);
    grip.addEventListener("keydown", event => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      moveBlock(index, event.key === "ArrowUp" ? index - 1 : index + 2);
    });
    const up = action("↑", () => moveBlock(index, index - 1), `${type} ${index + 1} nach oben verschieben`);
    const down = action("↓", () => moveBlock(index, index + 2), `${type} ${index + 1} nach unten verschieben`);
    up.disabled = index === 0;
    down.disabled = index === blocks.length - 1;
    const title = field(block.title, `Titel für ${type} ${index + 1}`, `${type} benennen`, false);
    title.className = "extract-block-title";
    title.addEventListener("input", () => { block.title = title.value; save(); });
    const remove = action("×", () => {
      if (hasContent(block) && !window.confirm(`${type} mit Inhalt entfernen?`)) return;
      mutate(() => blocks.splice(index, 1), Math.max(0, index - 1), ".extract-block-title");
    }, `${type} ${index + 1} entfernen`);
    for (const control of [up, down, remove]) control.classList.add("extract-block-control");
    titleBar.append(grip, title, up, down, remove);
    wrapper.append(titleBar);
    if (block.kind === "table") wrapper.append(renderTable(block, index, wrapper));
    else {
      const body = field(block.text, `Inhalt für Textblock ${index + 1}`, "Text einfügen oder eingeben …");
      body.className = "extract-prose";
      body.rows = 4;
      attachTarget(body, value => { block.text = value; });
      wrapper.append(body);
    }
    return wrapper;
  }

  function renderTable(block, index, wrapper) {
    const fragment = document.createDocumentFragment();
    const tools = document.createElement("div");
    tools.className = "extract-table-tools drawing-controls";
    tools.append(action("+ Zeile", () => mutate(() => {
      block.rows.push(block.headers.map(() => ""));
    }, index, "tbody tr:last-child textarea")), action("+ Spalte", () => mutate(() => {
      block.headers.push("");
      for (const row of block.rows) row.push("");
    }, index, "thead th:last-child input")));
    const width = document.createElement("select");
    width.setAttribute("aria-label", "Tabellenbreite");
    width.append(new Option("Volle Breite", "100"), new Option("75 % Breite", "75"), new Option("50 % Breite", "50"));
    width.value = String(block.width ?? 100);
    const align = document.createElement("select");
    align.setAttribute("aria-label", "Tabellenausrichtung");
    align.append(new Option("Links", "left"), new Option("Mittig", "center"), new Option("Rechts", "right"));
    align.value = block.align ?? "left";
    tools.append(width, align);

    const region = document.createElement("div");
    region.className = "extract-table-scroll";
    function applyLayout() {
      region.style.setProperty("--extract-table-width", `${width.value}%`);
      wrapper.dataset.align = align.value;
    }
    width.addEventListener("change", () => {
      block.width = Number(width.value);
      applyLayout();
      save();
    });
    align.addEventListener("change", () => {
      block.align = align.value;
      applyLayout();
      save();
    });
    applyLayout();
    const table = document.createElement("table");
    table.setAttribute("aria-label", `Tabelle ${index + 1}`);
    const heading = table.createTHead().insertRow();
    const corner = document.createElement("th");
    corner.setAttribute("aria-label", "Zeile");
    heading.append(corner);
    block.headers.forEach((value, column) => {
      const th = document.createElement("th");
      th.scope = "col";
      const control = field(value, `Überschrift Spalte ${column + 1}`, `Spalte ${column + 1}`, false);
      attachTarget(control, text => { block.headers[column] = text; });
      const remove = action("×", () => {
        if ((block.headers[column].trim() || block.rows.some(row => row[column].trim()))
          && !window.confirm(`Spalte ${column + 1} mit Inhalt entfernen?`)) return;
        mutate(() => {
          block.headers.splice(column, 1);
          for (const row of block.rows) row.splice(column, 1);
        }, index, "thead input");
      }, `Spalte ${column + 1} entfernen`);
      remove.disabled = block.headers.length === 1;
      remove.classList.add("extract-block-control");
      const headerControls = document.createElement("div");
      headerControls.className = "extract-column-header";
      headerControls.append(control, remove);
      th.append(headerControls);
      heading.append(th);
    });
    const body = table.createTBody();
    block.rows.forEach((values, rowIndex) => {
      const row = body.insertRow();
      const number = row.insertCell();
      const remove = action("×", () => {
        if (values.some(value => value.trim()) && !window.confirm(`Zeile ${rowIndex + 1} mit Inhalt entfernen?`)) return;
        mutate(() => block.rows.splice(rowIndex, 1), index, "tbody textarea");
      }, `Zeile ${rowIndex + 1} entfernen`);
      remove.disabled = block.rows.length === 1;
      number.className = "extract-row-control extract-block-control";
      number.append(String(rowIndex + 1), remove);
      values.forEach((value, column) => {
        const control = field(value, `Zeile ${rowIndex + 1}, Spalte ${column + 1}`);
        attachTarget(control, text => { values[column] = text; });
        row.insertCell().append(control);
      });
    });
    region.append(table);
    fragment.append(tools, region);
    return fragment;
  }

  byId("add-table").onclick = () => insertBlock("table", blocks.length);
  byId("add-text").onclick = () => insertBlock("text", blocks.length);

  async function exportDraft(format) {
    exporting = true;
    syncExports();
    status.hidden = true;
    const snapshot = structuredClone(blocks.filter(hasContent));
    try {
      if (format === "xlsx") {
        const bytes = await spreadsheet(snapshot);
        if (disposed) return;
        downloadExport(bytes, "PDF-Extrakt.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      } else {
        downloadExport("\uFEFF" + plainText(snapshot), "PDF-Extrakt.txt", "text/plain;charset=utf-8");
      }
      status.textContent = "Extrakt exportiert.";
      status.removeAttribute("data-error");
      status.hidden = false;
    } catch (error) {
      if (disposed) return;
      status.textContent = error.message || "Export fehlgeschlagen.";
      status.setAttribute("data-error", "");
      status.hidden = false;
    } finally {
      exporting = false;
      if (!disposed) syncExports();
    }
  }
  txt.onclick = () => { void exportDraft("txt"); };
  xlsx.onclick = () => { void exportDraft("xlsx"); };
  renderBlocks();
  if (wordSession) renderWord();
  renderMode();
  return () => { disposed = true; clearDrag(); disposeSource(); };
}

function plainText(blocks) {
  const tsv = value => /[\t\r\n"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  return blocks.map(block => {
    const body = block.kind === "text" ? block.text : [block.headers, ...block.rows].map(row => row.map(tsv).join("\t")).join("\n");
    return [block.title.trim(), body].filter(Boolean).join("\n");
  }).join("\n\n");
}

export async function spreadsheet(blocks, library) {
  const { Workbook } = library ?? await loadExcel();
  const book = new Workbook();
  blocks.forEach((block, index) => {
    const prefix = `${index + 1} `;
    const title = block.title.replace(/[\\/*?:\[\]\x00-\x1F]/g, " ").replace(/'+$/g, "").trim();
    const name = (prefix + (title || (block.kind === "table" ? "Tabelle" : "Textblock"))).slice(0, 31).replace(/'+$/g, "");
    const sheet = book.addWorksheet(name);
    if (block.kind === "text") {
      sheet.getColumn(1).width = 90;
      if (block.title.trim()) sheet.addRow([block.title]).font = { bold: true };
      for (const line of block.text.split(/\r?\n/)) {
        for (let offset = 0; offset < Math.max(1, line.length); offset += 30000) {
          sheet.addRow([line.slice(offset, offset + 30000)]).alignment = { wrapText: true, vertical: "top" };
        }
      }
      return;
    }
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.columns = block.headers.map(() => ({ width: 25 }));
    for (const values of [block.headers, ...block.rows]) {
      if (values.some(value => value.length > 32767)) throw new Error("Eine Tabellenzelle ist für Excel zu lang. Teile den Inhalt auf oder exportiere als Text.");
      sheet.addRow(values).alignment = { wrapText: true, vertical: "top" };
    }
    sheet.getRow(1).font = { bold: true };
  });
  return book.xlsx.writeBuffer();
}

export const extractorModule = {
  id: "pdf-extractor",
  aliases: ["materialdatenblatt"],
  title: "PDF-Extractor",
  description: "Text aus PDFs markieren und direkt in eigene Tabellen und Textblöcke übernehmen.",
  icon: "document",
  mount,
};

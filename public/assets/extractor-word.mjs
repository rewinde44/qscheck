const wordNamespaces = new Set([
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
]);
const xmlNamespace = "http://www.w3.org/XML/1998/namespace";
export const wordMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
let zipLibrary;

function loadZip() {
  zipLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("../vendor/jszip.js", import.meta.url).href;
    script.onload = () => resolve(globalThis.JSZip);
    script.onerror = () => {
      zipLibrary = undefined;
      script.remove();
      reject(new Error("Die Word-Bibliothek konnte nicht geladen werden."));
    };
    document.head.append(script);
  });
  return zipLibrary;
}

function parseXml(text) {
  if (/<!DOCTYPE/i.test(text)) throw new Error("Die Word-Datei enthält ein nicht unterstütztes XML-Format.");
  const xml = new DOMParser().parseFromString(text, "application/xml");
  if (xml.getElementsByTagNameNS("*", "parsererror").length) throw new Error("Die Word-Datei enthält ungültiges XML.");
  return xml;
}

async function readPart(part) {
  const decoder = new TextDecoder();
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let xml = "";
    const stream = part.internalStream("uint8array");
    stream.on("data", chunk => {
      bytes += chunk.byteLength;
      if (bytes > 16 * 1024 * 1024) {
        stream.pause();
        reject(new Error("Der Textteil der Word-Datei ist zu groß."));
        return;
      }
      xml += decoder.decode(chunk, { stream: true });
    }).on("error", reject).on("end", () => resolve(xml + decoder.decode()));
    stream.resume();
  });
}

const isWord = (element, name) => wordNamespaces.has(element?.namespaceURI) && (!name || element.localName === name);
const child = (element, name) => Array.from(element?.children ?? []).find(item => isWord(item, name));
const valueOf = element => element?.getAttributeNS(element.namespaceURI, "val");
const enabled = element => element && !["0", "false", "off"].includes(valueOf(element));
const wordElements = (element, name) => Array.from(element.getElementsByTagNameNS(element.namespaceURI, name));

export async function openWordDocument(file) {
  if (!/\.docx$/i.test(file.name)) throw new Error("Öffne eine Word-Datei im Format .docx.");
  if (file.size > 40 * 1024 * 1024) throw new Error("Die Word-Datei darf bis zu 40 MB groß sein.");
  const Zip = await loadZip();
  const original = await file.arrayBuffer();
  let zip;
  try { zip = await Zip.loadAsync(original); }
  catch { throw new Error("Die Word-Datei konnte nicht geöffnet werden. Prüfe, ob sie beschädigt oder verschlüsselt ist."); }
  if (Object.keys(zip.files).some(path => /^_xmlsignatures\//i.test(path))) {
    throw new Error("Öffne zum Bearbeiten eine unsignierte Kopie der Word-Datei.");
  }
  const contentTypes = zip.file("[Content_Types].xml");
  if (!contentTypes) throw new Error("Die Datei enthält kein Word-Dokument.");
  const types = parseXml(await readPart(contentTypes));
  const override = Array.from(types.getElementsByTagNameNS("*", "Override")).find(item =>
    item.getAttribute("ContentType") === "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml");
  const mainPath = override?.getAttribute("PartName")?.replace(/^\//, "");
  const mainPart = mainPath && zip.file(mainPath);
  if (!mainPart) throw new Error("Die Datei enthält kein bearbeitbares .docx-Dokument.");
  const xml = parseXml(await readPart(mainPart));
  const body = child(xml.documentElement, "body");
  if (!body) throw new Error("Das Word-Dokument hat keinen lesbaren Haupttext.");
  const settingsEntry = Array.from(types.getElementsByTagNameNS("*", "Override")).find(item =>
    item.getAttribute("ContentType") === "application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml");
  const settingsPath = settingsEntry?.getAttribute("PartName")?.replace(/^\//, "");
  const settings = settingsPath && zip.file(settingsPath);
  if (settings) {
    const documentSettings = parseXml(await readPart(settings)).documentElement;
    const protection = child(documentSettings, "documentProtection");
    if (protection && ["1", "true", "on"].includes(protection.getAttributeNS(protection.namespaceURI, "enforcement"))) {
      throw new Error("Die Word-Datei ist schreibgeschützt. Öffne eine bearbeitbare Kopie.");
    }
  }
  return {
    name: file.name, body, revision: 0, savedRevision: 0,
    async export() {
      if (!this.revision) return original;
      zip.file(mainPath, new XMLSerializer().serializeToString(xml));
      return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
    },
  };
}

const textContainers = new Set(["r", "hyperlink", "smartTag", "customXml", "sdtContent", "ins", "moveTo"]);
const textValue = element => element.localName === "t" ? element.textContent : element.localName === "tab" ? "\t" : "\n";

function textTokens(elements) {
  return elements.flatMap(element => {
    if (!isWord(element)) return [];
    if (["t", "tab", "cr"].includes(element.localName)) return [element];
    if (isWord(element, "br")) {
      const kind = element.getAttributeNS(element.namespaceURI, "type");
      return !kind || kind === "textWrapping" ? [element] : [];
    }
    return textContainers.has(element.localName) ? textTokens(Array.from(element.children)) : [];
  });
}

function makeWordElement(reference, name) {
  return reference.ownerDocument.createElementNS(reference.namespaceURI, `${reference.prefix ? `${reference.prefix}:` : ""}${name}`);
}

function writeToken(token, value) {
  if (textValue(token) === value) return;
  if (token.localName === "t" && !/[\n\t]/.test(value)) {
    token.setAttributeNS(xmlNamespace, "xml:space", "preserve");
    token.textContent = value;
    return;
  }
  for (const text of value.split(/([\n\t])/)) {
    if (!text) continue;
    const item = makeWordElement(token, text === "\n" ? "br" : text === "\t" ? "tab" : "t");
    if (item.localName === "t") {
      item.setAttributeNS(xmlNamespace, "xml:space", "preserve");
      item.textContent = text;
    }
    token.before(item);
  }
  token.remove();
}

function replaceText(tokens, before, after) {
  const oldChars = Array.from(before);
  const newChars = Array.from(after);
  let prefix = 0;
  while (prefix < oldChars.length && oldChars[prefix] === newChars[prefix]) prefix++;
  let oldEnd = oldChars.length;
  let newEnd = newChars.length;
  while (oldEnd > prefix && newEnd > prefix && oldChars[oldEnd - 1] === newChars[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const start = oldChars.slice(0, prefix).join("").length;
  const end = oldChars.slice(0, oldEnd).join("").length;
  const addition = newChars.slice(prefix, newEnd).join("");
  let offset = 0;
  let applied = false;
  for (const [index, token] of tokens.entries()) {
    const current = textValue(token);
    const limit = offset + current.length;
    if (!applied && (limit > start || index === tokens.length - 1)) {
      writeToken(token, current.slice(0, Math.max(0, start - offset)) + addition + current.slice(Math.max(0, end - offset)));
      applied = true;
    } else if (applied && offset < end) {
      writeToken(token, current.slice(Math.max(0, end - offset)));
    }
    offset = limit;
  }
}

function isControlLocked(properties) {
  if (!properties) return false;
  return ["contentLocked", "sdtContentLocked"].includes(valueOf(child(properties, "lock")))
    || Array.from(properties.children).some(item => ["dataBinding", "checkbox", "date", "dropDownList", "comboBox", "picture", "citation", "docPartObj", "docPartList"].includes(item.localName));
}

function nestedControl(previous, next) {
  return isControlLocked(child(previous, "sdtPr")) ? previous : next;
}

function tableChildren(parent, name, control) {
  return Array.from(parent.children).flatMap(element => {
    if (isWord(element, name)) return [{ element, control }];
    const nested = isWord(element, "sdt") ? child(element, "sdtContent") : isWord(element, "customXml") ? element : null;
    return nested ? tableChildren(nested, name, nested === element ? control : nestedControl(control, element)) : [];
  });
}

function renderTable(source, renderContents, control) {
  const outer = document.createElement("div");
  outer.className = "extract-word-table-scroll";
  const table = document.createElement("table");
  outer.append(table);
  const body = table.createTBody();
  const active = new Map();
  for (const { element: row, control: rowControl } of tableChildren(source, "tr", control)) {
    const rendered = body.insertRow();
    const continuing = new Map();
    let column = Number(valueOf(child(child(row, "trPr"), "gridBefore"))) || 0;
    if (column > 0) rendered.insertCell().colSpan = column;
    for (const { element: cell, control: cellControl } of tableChildren(row, "tc", rowControl)) {
      const properties = child(cell, "tcPr");
      const span = Math.max(1, Math.min(500, Number(valueOf(child(properties, "gridSpan"))) || 1));
      const merge = child(properties, "vMerge");
      const above = active.get(column);
      if (merge && valueOf(merge) !== "restart" && above) {
        above.rowSpan++;
        continuing.set(column, above);
      } else {
        const td = rendered.insertCell();
        td.colSpan = span;
        td.append(renderContents(cell, cellControl));
        if (merge) continuing.set(column, td);
      }
      column += span;
    }
    active.clear();
    for (const [key, cell] of continuing) active.set(key, cell);
  }
  return outer;
}

export function renderWordDocument(session, attach) {
  let targetCount = 0;

  function paragraphView(paragraph, outerControl) {
    const view = document.createElement("div");
    view.className = "extract-word-paragraph";
    const style = valueOf(child(child(paragraph, "pPr"), "pStyle")) ?? "";
    if (/heading|überschrift|^title$|^titel$/i.test(style)) view.classList.add("is-heading");
    const align = valueOf(child(child(paragraph, "pPr"), "jc"));
    if (["right", "center", "left"].includes(align)) view.style.textAlign = align;
    const fixed = wordElements(paragraph, "fldChar").length || wordElements(paragraph, "instrText").length;
    let group = [];

    function region(elements, parent, control, anchor = null, readOnly = false) {
      const properties = child(control, "sdtPr");
      const label = valueOf(child(properties, "alias")) || valueOf(child(properties, "tag"));
      const tokens = () => textTokens(elements);
      const text = () => tokens().map(textValue).join("");
      if (readOnly || fixed || isControlLocked(properties) || isControlLocked(child(outerControl, "sdtPr"))) {
        if (text()) view.append(document.createTextNode(text()));
        return;
      }
      const input = document.createElement("textarea");
      input.rows = 1;
      input.value = text();
      input.className = "extract-word-target";
      input.setAttribute("aria-label", label || `Word-Textfeld ${++targetCount}`);
      input.placeholder = label || "Text einfügen";
      const placeholder = () => {
        const flag = child(properties, "showingPlcHdr");
        return enabled(flag) ? flag : undefined;
      };
      if (placeholder()) input.classList.add("is-placeholder");
      if (control) input.classList.add("is-word-control");
      const snapshotNode = outerControl ?? paragraph;
      attach(input, next => {
        const previous = text();
        const plainText = child(properties, "text");
        const singleLine = plainText && !["1", "true", "on"].includes(plainText.getAttributeNS(plainText.namespaceURI, "multiLine"));
        let clean = next.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
        if (singleLine) clean = clean.replace(/[\n\t]+/g, " ");
        if (clean !== next) input.value = clean;
        if (previous === clean) return;
        let leaves = tokens();
        if (!leaves.length) {
          const run = elements.find(item => isWord(item, "r")) ?? makeWordElement(parent, "r");
          if (!run.parentNode) {
            parent.insertBefore(run, anchor);
            elements.push(run);
          }
          const leaf = makeWordElement(run, "t");
          run.append(leaf);
          leaves = [leaf];
        }
        if (placeholder()) {
          placeholder().remove();
          input.classList.remove("is-placeholder");
          for (const leaf of leaves) {
            const runStyle = child(child(leaf.parentElement, "rPr"), "rStyle");
            if (valueOf(runStyle) === "PlaceholderText") runStyle.remove();
          }
        }
        replaceText(leaves, previous, clean);
        session.revision++;
      }, {
        placeholder: () => Boolean(placeholder()),
        snapshot: () => {
          const copy = snapshotNode.cloneNode(true);
          return () => { snapshotNode.replaceWith(copy); session.revision++; };
        },
      });
      view.append(input);
    }

    for (const item of paragraph.children) {
      if (isWord(item, "sdt")) {
        if (textTokens(group).length) region(group, paragraph, outerControl, item);
        group = [];
        const content = child(item, "sdtContent");
        if (content) region(Array.from(content.children), content, item);
      } else if (isWord(item, "fldSimple")) {
        if (textTokens(group).length) region(group, paragraph, outerControl, item);
        group = [];
        region(Array.from(item.children), item, undefined, null, true);
      } else if (isWord(item, "ins") || isWord(item, "moveTo")) {
        if (textTokens(group).length) region(group, paragraph, outerControl, item);
        group = [];
        region([item], paragraph, undefined, null, true);
      } else if (isWord(item) && textContainers.has(item.localName)) group.push(item);
    }
    if (textTokens(group).length || !view.childNodes.length) region(group, paragraph, outerControl);
    if (view.childNodes.length > 1) view.classList.add("has-inline-targets");
    return view;
  }

  function contents(container, control) {
    const result = document.createDocumentFragment();
    for (const item of container.children) {
      if (isWord(item, "p")) result.append(paragraphView(item, control));
      if (isWord(item, "tbl")) result.append(renderTable(item, contents, control));
      if (isWord(item, "sdt")) {
        const nested = child(item, "sdtContent");
        if (nested) result.append(contents(nested, nestedControl(control, item)));
      }
      if (isWord(item, "customXml")) result.append(contents(item, control));
    }
    return result;
  }

  return contents(session.body);
}

export function placeholderRange(text, cursor, isWordPlaceholder) {
  if (isWordPlaceholder) return [0, text.length];
  const placeholders = [...text.matchAll(/\{\{[^{}\n]+\}\}|\[\[[^\[\]\n]+\]\]|«[^«»\n]+»/g)];
  const match = placeholders.length === 1 ? placeholders[0] : placeholders.find(item =>
    cursor >= item.index && cursor <= item.index + item[0].length);
  return match && [match.index, match.index + match[0].length];
}

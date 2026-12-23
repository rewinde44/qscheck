import { createBackup, createStore, parseBackup } from "./storage.mjs";
import { toleranceModule } from "./tolerance-module.mjs";
import { inspectionModule, loadSamples, newSampleRoute } from "./inspection-module.mjs";
import { clearFiles, fileUsage, listFiles, putFile } from "./files.mjs";
import { formatDate, summarize } from "./sample-data.mjs";
import { extractorModule } from "./extractor-module.mjs";

const modules = [toleranceModule, inspectionModule, extractorModule];
const store = createStore();
const view = document.querySelector("#view");
const app = document.querySelector(".app");
const icons = "./assets/icons.svg";
const isMac = /Mac|iPhone|iPad/.test(navigator.platform ?? navigator.userAgent);
let currentRoute;
let disposeRoute;

/* ---------- Helpers ---------- */

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "class") node.className = value;
    else if (name === "text") node.textContent = value;
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `${icons}#${name}`);
  svg.append(use);
  return svg;
}

export function toast(message, kind = "info") {
  const box = document.querySelector("#toasts");
  const item = el("div", { class: `toast ${kind}` }, icon(kind === "error" ? "info" : kind === "ok" ? "shield" : "info"), el("span", { text: message }));
  box.append(item);
  setTimeout(() => item.classList.add("leaving"), 3800);
  setTimeout(() => item.remove(), 4200);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

function plural(count, one, many) {
  return `${count.toLocaleString("de-DE")} ${count === 1 ? one : many}`;
}

/* ---------- Save indicator ---------- */

const saveState = document.querySelector("#save-state");
let saveTimer;
const write = store.write.bind(store);
store.write = (key, value) => {
  const ok = write(key, value);
  if (!key.startsWith("ui:")) {
    saveState.dataset.state = ok ? "saved" : "error";
    saveState.textContent = ok ? "Lokal gespeichert" : "Nicht gespeichert";
    saveState.title = ok ? "Entwurf im Browser gespeichert" : "Der Browser-Speicher ist nicht verfügbar. Eingaben gehen beim Schließen verloren.";
    clearTimeout(saveTimer);
    if (ok) saveTimer = setTimeout(() => { saveState.textContent = ""; delete saveState.dataset.state; }, 2200);
  }
  return ok;
};

/* ---------- Theme ---------- */

const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)");

function themeChoice() {
  const value = store.read("ui:theme");
  return ["light", "dark", "system"].includes(value) ? value : "system";
}

function applyTheme(choice = themeChoice()) {
  const dark = choice === "dark" || (choice === "system" && systemDark?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0e131b" : "#f5f6fa";
  document.querySelector(".theme-icon").setAttribute("href", `${icons}#${dark ? "sun" : "moon"}`);
  document.querySelectorAll("[data-theme-choice]").forEach(button => {
    button.setAttribute("aria-checked", String(button.dataset.themeChoice === choice));
  });
}

function setTheme(choice) {
  store.write("ui:theme", choice);
  applyTheme(choice);
}

systemDark?.addEventListener("change", () => applyTheme());

/* ---------- Backup ---------- */

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function exportBackup() {
  let files = [];
  try {
    files = await Promise.all((await listFiles()).map(async file => ({ key: file.key, name: file.name, type: file.type, base64: await toBase64(file.data) })));
  } catch {
    toast("Zeichnungen und Nachweise konnten nicht gelesen werden – die Sicherung enthält nur die Eingaben.", "error");
  }
  const backup = createBackup(store, new Date(), files);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const link = el("a", { href: URL.createObjectURL(blob), download: `qs-check-sicherung-${backup.exportedAt.slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast(`Sicherung mit ${plural(Object.keys(backup.data).length, "Eintrag", "Einträgen")} und ${plural(files.length, "Datei", "Dateien")} exportiert.`, "ok");
}

const importInput = document.querySelector("#import-file");
importInput.addEventListener("change", async () => {
  const [file] = importInput.files;
  importInput.value = "";
  if (!file) return;
  try {
    if (file.size > 500 * 1024 * 1024) throw new Error("Die Datei ist zu groß für eine QS-Check-Sicherung.");
    const { data, files, exportedAt } = parseBackup(await file.text());
    const date = exportedAt ? new Date(exportedAt).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "unbekannt";
    const count = Object.keys(data).length;
    if (!window.confirm(`Sicherung vom ${date} mit ${plural(count, "Eintrag", "Einträgen")} und ${plural(files.length, "Datei", "Dateien")} importieren?\n\nDie aktuellen QS-Check-Daten in diesem Browser werden dabei ersetzt.`)) return;
    if (!store.restore(data)) throw new Error("Der Browser-Speicher ist voll oder nicht verfügbar.");
    await clearFiles().catch(() => {});
    for (const item of files) await putFile(item.key, { name: item.name, type: item.type, data: fromBase64(item.base64) });
    applyTheme();
    renderRoute({ force: true });
    toast("Sicherung importiert.", "ok");
  } catch (error) {
    toast(error.message, "error");
  }
});

/* ---------- Data summary ---------- */

function summary() {
  const data = store.snapshot();
  const samples = loadSamples(store).map(sample => ({ sample, summary: summarize(sample) }));
  const open = samples.filter(item => !item.summary.closed);
  const features = samples.reduce((sum, item) => sum + item.sample.features.length, 0);
  const blocks = Array.isArray(data["extractor:draft"]) ? data["extractor:draft"].length : 0;
  const nominal = typeof data["tolerance:comparison"]?.nominal === "string" ? data["tolerance:comparison"].nominal.trim() : "";
  return {
    samples, open, overdue: open.filter(item => item.summary.overdue).length, features, blocks, nominal, ...store.usage(),
  };
}

function moduleMeta(id, info) {
  if (id === "toleranz") return info.nominal ? `Zuletzt: ${info.nominal} mm` : "Kein Entwurf";
  if (id === "erstbemusterung") {
    if (!info.samples.length) return "Noch keine Bemusterung";
    return `${info.open.length} offen${info.overdue ? ` · ${info.overdue} überfällig` : ""} · ${info.samples.length - info.open.length} abgeschlossen`;
  }
  if (id === "pdf-extractor") return info.blocks ? `${plural(info.blocks, "Block", "Blöcke")} im Entwurf` : "Leeres Blatt";
  return "";
}

function renderStats(target) {
  const info = summary();
  const items = [
    ["Bemusterungen", info.samples.length],
    ["Merkmale", info.features],
    ["Dateien", "…"],
    ["Speicher", formatBytes(info.bytes)],
  ];
  const values = items.map(([, value]) => el("dd", { text: typeof value === "number" ? value.toLocaleString("de-DE") : value }));
  target.replaceChildren(...items.map(([label], index) => el("div", {}, el("dt", { text: label }), values[index])));
  fileUsage().then(files => {
    values[2].textContent = files.files.toLocaleString("de-DE");
    values[3].textContent = formatBytes(info.bytes + files.bytes);
  });
  if (!store.available) {
    target.after(el("p", { class: "note warn", text: "Der Browser-Speicher ist nicht verfügbar (z. B. private Sitzung oder gesperrte Website-Daten). Eingaben bleiben nur bis zum Schließen erhalten." }));
  }
}

/* ---------- Views ---------- */

function useTemplate(id) {
  view.replaceChildren(document.querySelector(id).content.cloneNode(true));
}

function renderHome() {
  useTemplate("#home-template");
  const info = summary();
  const grid = view.querySelector("#module-grid");
  modules.forEach((module, index) => {
    const tile = document.querySelector("#module-tile-template").content.firstElementChild.cloneNode(true);
    tile.href = `#${module.id}`;
    tile.dataset.tone = String(index + 1);
    tile.querySelector(".tile-icon use").setAttribute("href", `${icons}#${module.icon}`);
    tile.querySelector(".tile-title").textContent = module.title;
    tile.querySelector(".tile-text").textContent = module.description;
    tile.querySelector(".tile-meta").textContent = moduleMeta(module.id, info);
    grid.append(tile);
  });
  renderStats(view.querySelector("#stats"));
  const upcoming = view.querySelector("#upcoming");
  const items = [...info.open].sort((left, right) => (left.sample.info.dueDate || "9999").localeCompare(right.sample.info.dueDate || "9999")).slice(0, 5);
  if (!items.length) {
    upcoming.append(el("p", { class: "muted small empty-line", text: info.samples.length ? "Keine offenen Bemusterungen – alles abgeschlossen." : "Noch keine Bemusterung angelegt." }));
  }
  for (const { sample, summary: result } of items) {
    const bar = el("span");
    bar.style.width = `${result.progress}%`;
    const title = [sample.meta.part, sample.meta.description].filter(Boolean).join(" · ") || "Neue Bemusterung";
    upcoming.append(el("a", { class: "sample-row", href: `#erstbemusterung/${sample.id}` },
      el("span", { class: "sample-row-main" },
        el("span", { class: "sample-row-number" }, sample.number, el("span", { class: `badge ${result.status.tone}`, text: result.status.label })),
        el("span", { class: "sample-row-title", text: title }),
        el("span", { class: "sample-row-meta", text: sample.info.supplier })),
      el("span", { class: "sample-row-side" },
        el("span", { class: `sample-row-due${result.overdue ? " overdue" : ""}`, text: sample.info.dueDate ? `Fällig ${formatDate(sample.info.dueDate)}` : "Ohne Termin" }),
        el("span", { class: "progress" }, bar)),
      icon("chevron")));
  }
  if (info.open.length > items.length) upcoming.append(el("a", { class: "link-more", href: "#erstbemusterung", text: `Alle ${info.open.length} offenen Bemusterungen anzeigen` }));
}

function renderPrivacy() {
  useTemplate("#privacy-template");
  renderStats(view.querySelector("#stats"));
  view.querySelector("#clear-data").addEventListener("click", () => {
    if (!window.confirm("Alle lokalen QS-Check-Eingaben in diesem Browserprofil löschen?\n\nTipp: Exportiere vorher eine Sicherung.")) return;
    clearFiles().catch(() => {});
    if (store.clear()) {
      applyTheme();
      renderRoute({ force: true });
      toast("Die lokalen QS-Check-Eingaben wurden gelöscht.", "ok");
    } else {
      toast("Der Browser-Speicher konnte nicht gelöscht werden. Prüfe die Website-Daten in deinen Browser-Einstellungen.", "error");
    }
  });
}

function routeTitle(route, module) {
  return module?.title ?? (route === "datenschutz" ? "Daten & Datenschutz" : "Übersicht");
}

function setCrumbs(items) {
  const nav = document.querySelector("#crumbs");
  const parts = [{ label: "QS-Check", href: "#start" }, ...items];
  nav.replaceChildren();
  parts.forEach((item, index) => {
    if (index) nav.append(icon("chevron"));
    nav.append(item.href && index < parts.length - 1 ? el("a", { href: item.href, text: item.label }) : el("span", { text: item.label }));
  });
}

function renderRoute({ moveFocus = false, force = false } = {}) {
  const fragment = location.hash.slice(1);
  if (fragment === "inhalt" && currentRoute) return;
  const [head, ...rest] = fragment.split("/");
  const module = modules.find(item => item.id === head || item.aliases?.includes(head));
  const params = module ? rest.map(part => decodeURIComponent(part)).filter(Boolean) : [];
  const route = module?.id ?? (head === "datenschutz" ? head : "start");
  const routeKey = [route, params[0] ?? ""].join("/");
  if (routeKey === currentRoute && !force) return;
  disposeRoute?.();
  disposeRoute = undefined;
  currentRoute = routeKey;
  view.dataset.route = route;
  const title = routeTitle(route, module);
  setCrumbs(route === "start" ? [{ label: "Übersicht" }] : [{ label: title }]);
  disposeRoute = module?.mount(view, store, { params, setCrumbs, toast });
  if (route === "datenschutz") renderPrivacy();
  else if (!module) renderHome();

  document.title = `${route === "start" ? "Arbeitsplatz" : title} · QS-Check`;
  document.querySelectorAll("[data-nav]").forEach(link => {
    if (link.dataset.nav === route) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  closeMenu();
  if (moveFocus) {
    const heading = view.querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }
}

/* ---------- Mobile menu ---------- */

const menuButton = document.querySelector(".menu-btn");
const scrim = document.querySelector(".scrim");

function openMenu() {
  app.classList.add("menu-open");
  scrim.hidden = false;
  menuButton.setAttribute("aria-expanded", "true");
  document.querySelector(".sidebar .nav-item")?.focus();
}

function closeMenu() {
  if (!app.classList.contains("menu-open")) return;
  app.classList.remove("menu-open");
  scrim.hidden = true;
  menuButton.setAttribute("aria-expanded", "false");
}

/* ---------- Command palette ---------- */

const palette = document.querySelector("#palette");
const paletteInput = document.querySelector("#palette-input");
const paletteList = document.querySelector("#palette-list");
let paletteItems = [];
let activeIndex = 0;

function commands() {
  const go = hash => () => { location.hash = hash; };
  return [
    { group: "Navigation", label: "Übersicht", icon: "home", keywords: "start arbeitsplatz dashboard", run: go("#start") },
    ...modules.map((module, index) => ({
      group: "Navigation", label: module.title, icon: module.icon, hint: `Alt ${index + 1}`,
      keywords: `${module.description} ${module.aliases?.join(" ") ?? ""}`, run: go(`#${module.id}`),
    })),
    { group: "Erstbemusterung", label: "Neue Erstbemusterung", icon: "plus", hint: "Alt N", keywords: "anlegen neu bemusterung empb", run: () => { location.hash = newSampleRoute(store); } },
    ...loadSamples(store).slice(0, 40).map(sample => ({
      group: "Erstbemusterung", label: `${sample.number} · ${[sample.meta.part, sample.meta.description].filter(Boolean).join(" ") || "Neue Bemusterung"}`,
      icon: "stamp", keywords: `${sample.info.supplier} ${sample.meta.drawing} ${sample.info.orderNo}`, run: go(`#erstbemusterung/${sample.id}`),
    })),
    { group: "Navigation", label: "Daten & Datenschutz", icon: "shield", keywords: "privacy lokal löschen", run: go("#datenschutz") },
    { group: "Daten", label: "Sicherung exportieren", icon: "download", keywords: "backup json speichern download", run: exportBackup },
    { group: "Daten", label: "Sicherung importieren", icon: "upload", keywords: "backup json laden wiederherstellen restore", run: () => importInput.click() },
    { group: "Darstellung", label: "Helles Design", icon: "sun", keywords: "theme light hell", run: () => setTheme("light") },
    { group: "Darstellung", label: "Dunkles Design", icon: "moon", keywords: "theme dark dunkel nacht", run: () => setTheme("dark") },
    { group: "Darstellung", label: "Design wie System", icon: "monitor", keywords: "theme system automatisch", run: () => setTheme("system") },
  ];
}

function normalize(text) {
  return text.toLocaleLowerCase("de-DE").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function renderPalette() {
  const query = normalize(paletteInput.value.trim());
  const terms = query.split(/\s+/).filter(Boolean);
  paletteItems = commands().filter(item => {
    const haystack = normalize(`${item.label} ${item.group} ${item.keywords ?? ""}`);
    return terms.every(term => haystack.includes(term));
  });
  activeIndex = Math.min(activeIndex, Math.max(0, paletteItems.length - 1));
  let group;
  const rows = [];
  paletteItems.forEach((item, index) => {
    if (item.group !== group) {
      group = item.group;
      rows.push(el("li", { class: "palette-group", role: "presentation", text: group }));
    }
    const row = el("li", { id: `palette-option-${index}`, class: "palette-item", role: "option", "aria-selected": String(index === activeIndex) },
      icon(item.icon), el("span", { text: item.label }));
    if (item.hint) row.append(el("kbd", { text: item.hint }));
    row.addEventListener("click", () => runPalette(index));
    row.addEventListener("mousemove", () => { if (activeIndex !== index) { activeIndex = index; markActive(); } });
    rows.push(row);
  });
  if (!paletteItems.length) rows.push(el("li", { class: "palette-empty", text: "Keine Treffer" }));
  paletteList.replaceChildren(...rows);
  markActive();
}

function markActive() {
  paletteList.querySelectorAll(".palette-item").forEach(row => {
    row.setAttribute("aria-selected", String(row.id === `palette-option-${activeIndex}`));
  });
  const active = paletteList.querySelector(`#palette-option-${activeIndex}`);
  if (active) {
    paletteInput.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest" });
  } else paletteInput.removeAttribute("aria-activedescendant");
}

function openPalette() {
  if (palette.open) return;
  closeMenu();
  paletteInput.value = "";
  activeIndex = 0;
  renderPalette();
  palette.showModal();
  paletteInput.focus();
}

function runPalette(index) {
  const item = paletteItems[index];
  if (!item) return;
  palette.close();
  item.run();
}

paletteInput.addEventListener("input", () => { activeIndex = 0; renderPalette(); });
paletteInput.addEventListener("keydown", event => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    activeIndex = (activeIndex + step + paletteItems.length) % Math.max(1, paletteItems.length);
    markActive();
  } else if (event.key === "Enter") {
    event.preventDefault();
    runPalette(activeIndex);
  }
});
palette.addEventListener("click", event => { if (event.target === palette) palette.close(); });

/* ---------- Global events ---------- */

document.querySelectorAll("[data-shortcut]").forEach(node => { node.textContent = isMac ? "⌘ K" : "Strg K"; });

document.addEventListener("click", event => {
  const trigger = event.target.closest("[data-action], [data-theme-choice]");
  if (!trigger) return;
  if (trigger.dataset.themeChoice) return setTheme(trigger.dataset.themeChoice);
  const action = trigger.dataset.action;
  if (action === "palette") openPalette();
  else if (action === "open-menu") openMenu();
  else if (action === "close-menu") closeMenu();
  else if (action === "toggle-theme") setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  else if (action === "export-backup") exportBackup();
  else if (action === "import-backup") importInput.click();
  else if (action === "new-sample") location.hash = newSampleRoute(store);
});

document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (palette.open) palette.close();
    else openPalette();
    return;
  }
  if (event.key === "Escape" && app.classList.contains("menu-open")) {
    closeMenu();
    menuButton.focus();
    return;
  }
  const editable = event.target.closest?.("input, textarea, select, [contenteditable]");
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
  if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === "KeyN" && !editable) {
    event.preventDefault();
    location.hash = newSampleRoute(store);
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && digit && !editable && modules[digit - 1]) {
    event.preventDefault();
    location.hash = `#${modules[digit - 1].id}`;
  }
});

document.querySelector(".skip-link").addEventListener("click", event => {
  event.preventDefault();
  document.querySelector("main").focus();
});
window.addEventListener("hashchange", () => renderRoute({ moveFocus: true }));
window.addEventListener("storage", event => {
  if (event.key === "qs-check:v1:ui:theme" || event.key === null) applyTheme();
  if (event.newValue === null && (event.key === null || event.key.startsWith("qs-check:v1:"))) {
    // Avoid repopulating another tab's cleared draft on its next edit.
    renderRoute({ force: true });
  }
});

/* ---------- Start ---------- */

document.querySelector("#module-nav").append(...modules.map(module => {
  const link = el("a", { class: "nav-item", href: `#${module.id}` }, icon(module.icon), el("span", { text: module.title }));
  link.dataset.nav = module.id;
  return link;
}));
applyTheme();
renderRoute();

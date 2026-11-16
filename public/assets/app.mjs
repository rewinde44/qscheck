import { createStore } from "./storage.mjs";
import { toleranceModule } from "./tolerance-module.mjs";
import { inspectionModule } from "./inspection-module.mjs";
import { extractorModule } from "./extractor-module.mjs";

const modules = [toleranceModule, inspectionModule, extractorModule];
const store = createStore();
const view = document.querySelector("#view");
let currentRoute;
let disposeRoute;

function useTemplate(id) {
  view.replaceChildren(document.querySelector(id).content.cloneNode(true));
}

function renderHome() {
  useTemplate("#home-template");
  const grid = view.querySelector("#module-grid");
  modules.forEach(module => {
    const tile = document.querySelector("#module-tile-template").content.firstElementChild.cloneNode(true);
    tile.href = `#${module.id}`;
    tile.querySelector("use").setAttribute("href", `./assets/icons.svg#${module.icon}`);
    tile.querySelector("h2").textContent = module.title;
    tile.querySelector("p").textContent = module.description;
    grid.append(tile);
  });
}

function renderPrivacy() {
  useTemplate("#privacy-template");
  view.querySelector("#clear-data").addEventListener("click", () => {
    if (!window.confirm("Alle lokalen QS-Check-Eingaben in diesem Browserprofil löschen?")) return;
    view.querySelector("#clear-status").textContent = store.clear()
      ? "Die lokalen QS-Check-Eingaben wurden gelöscht."
      : "Der Browser-Speicher konnte nicht gelöscht werden. Prüfe die Website-Daten in deinen Browser-Einstellungen.";
  });
}

function renderRoute({ moveFocus = false, force = false } = {}) {
  const fragment = location.hash.slice(1);
  if (fragment === "inhalt" && currentRoute) return;
  const module = modules.find(item => item.id === fragment || item.aliases?.includes(fragment));
  const route = module?.id ?? (fragment === "datenschutz" ? fragment : "start");
  if (route === currentRoute && !force) return;
  disposeRoute?.();
  currentRoute = route;
  disposeRoute = module?.mount(view, store);
  if (route === "datenschutz") renderPrivacy();
  else if (!module) renderHome();

  document.title = `${module?.title ?? (route === "datenschutz" ? "Datenschutz" : "Arbeitsplatz")} · QS-Check`;
  document.querySelectorAll("[data-nav]").forEach(link => {
    if (link.dataset.nav === route) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (moveFocus) {
    const heading = view.querySelector("h1");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

document.querySelector(".skip-link").addEventListener("click", event => {
  event.preventDefault();
  document.querySelector("main").focus();
});
window.addEventListener("hashchange", () => renderRoute({ moveFocus: true }));
window.addEventListener("storage", event => {
  if (event.newValue === null && (event.key === null || event.key.startsWith("qs-check:v1:"))) {
    // Avoid repopulating another tab's cleared draft on its next edit.
    renderRoute({ force: true });
  }
});
renderRoute();

// Applied before first paint so the stored theme does not flash. Kept classic (non-module) on purpose.
(function () {
  var choice = "system";
  try {
    var raw = localStorage.getItem("qs-check:v1:ui:theme");
    if (raw) choice = JSON.parse(raw);
  } catch (error) { /* Speicher nicht verfügbar: Systemvorgabe verwenden */ }
  var dark = choice === "dark" || (choice !== "light" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();

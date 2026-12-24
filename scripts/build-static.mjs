import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { vendorDirectories, publicVendorFiles, vendorSource } from "./vendor-assets.mjs";

const files = [
  "_headers",
  "index.html",
  "third-party-notices.txt",
  "assets/app.mjs",
  "assets/extractor-module.mjs",
  "assets/extractor-source.mjs",
  "assets/extractor-word.mjs",
  "assets/extractor.css",
  "assets/files.mjs",
  "assets/icons.svg",
  "assets/inspection-data.mjs",
  "assets/inspection-export.mjs",
  "assets/inspection-module.mjs",
  "assets/inspection-pdf.mjs",
  "assets/inspection.css",
  "assets/mark.svg",
  "assets/pdf-workbench.mjs",
  "assets/sample-data.mjs",
  "assets/sample-report.mjs",
  "assets/sample-share.mjs",
  "assets/storage.mjs",
  "assets/styles.css",
  "assets/tolerance-module.mjs",
  "assets/tolerance-standards.mjs",
  "assets/tolerance.mjs",
  "assets/theme.js",
];
const source = new URL("../public/", import.meta.url);
const output = new URL("../dist/", import.meta.url);
const vendor = await publicVendorFiles();
const directories = new Set(["assets", "vendor", ...vendorDirectories.map(folder => `vendor/${folder}`)]);
for (const folder of directories) await mkdir(new URL(`${folder}/`, output), { recursive: true });
const allowed = new Set([...files, ...vendor, ...directories]);
for (const entry of await readdir(output, { recursive: true, withFileTypes: true })) {
  const path = relative(fileURLToPath(output), join(entry.parentPath, entry.name)).replaceAll("\\", "/");
  if (entry.isSymbolicLink() || !allowed.has(path) || entry.isDirectory() !== directories.has(path)) {
    throw new Error(`Unerwarteter Eintrag in dist/: ${path}. Verwende einen leeren Ausgabeordner.`);
  }
}
for (const file of files) await copyFile(new URL(file, source), new URL(file, output));
for (const file of vendor) await copyFile(vendorSource(file), new URL(file, output));
console.log(`${files.length + vendor.length} öffentliche Dateien für Cloudflare Pages in dist/ erstellt.`);

import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

export const vendorRoot = new URL("../node_modules/", import.meta.url);
export const vendorFiles = new Map([
  ["vendor/pdf.mjs", "pdfjs-dist/build/pdf.min.mjs"],
  ["vendor/pdf.worker.mjs", "pdfjs-dist/build/pdf.worker.min.mjs"],
  ["vendor/pdf-lib.mjs", "pdf-lib/dist/pdf-lib.esm.min.js"],
  ["vendor/exceljs.js", "exceljs/dist/exceljs.min.js"],
  ["vendor/pdfjs-LICENSE.txt", "pdfjs-dist/LICENSE"],
  ["vendor/pdf-lib-LICENSE.txt", "pdf-lib/LICENSE.md"],
  ["vendor/exceljs-LICENSE.txt", "exceljs/dist/LICENSE"],
  ["vendor/tesseract.js", "tesseract.js/dist/tesseract.min.js"],
  ["vendor/ocr-worker.js", "tesseract.js/dist/worker.min.js"],
  ["vendor/ocr-LICENSE.txt", "tesseract.js/LICENSE.md"],
  ["vendor/ocr-worker-LICENSE.txt", "tesseract.js/dist/worker.min.js.LICENSE.txt"],
  ["vendor/ocr-ui-LICENSE.txt", "tesseract.js/dist/tesseract.min.js.LICENSE.txt"],
  ["vendor/ocr-lang/deu.traineddata.gz", "@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz"],
  ["vendor/ocr-lang/eng.traineddata.gz", "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"],
]);

const require = createRequire(import.meta.url);
const excelRequire = createRequire(require.resolve("exceljs/package.json"));
const zipRoot = new URL("./", pathToFileURL(excelRequire.resolve("jszip/package.json")));
const wordAssets = new Map([["vendor/jszip.js", "dist/jszip.min.js"], ["vendor/jszip-LICENSE.txt", "LICENSE.markdown"]]);
const ocrRequire = createRequire(require.resolve("tesseract.js/package.json"));
const ocrCore = new URL("./", pathToFileURL(ocrRequire.resolve("tesseract.js-core/package.json")));
const coreFiles = new Set(["LICENSE", ...["", "simd-", "relaxedsimd-"].flatMap(variant =>
  [".wasm", ".wasm.js"].map(extension => `tesseract-core-${variant}lstm${extension}`))]);

const pdfDirectories = ["cmaps", "standard_fonts", "iccs", "wasm"];
export const vendorDirectories = [...pdfDirectories, "ocr-core", "ocr-lang"];

export function vendorSource(path) {
  if (wordAssets.has(path)) return new URL(wordAssets.get(path), zipRoot);
  const target = vendorFiles.get(path);
  if (target) return new URL(target, vendorRoot);
  const [, folder, name, extra] = path.split("/");
  if (extra === undefined && folder === "ocr-core" && coreFiles.has(name)) return new URL(name, ocrCore);
  if (extra === undefined && pdfDirectories.includes(folder) && /^[\w.-]+$/.test(name) && name !== "." && name !== "..") {
    return new URL(`pdfjs-dist/${folder}/${name}`, vendorRoot);
  }
  return null;
}

export async function publicVendorFiles() {
  const paths = [...vendorFiles.keys(), ...wordAssets.keys()];
  paths.push(...[...coreFiles].map(name => `vendor/ocr-core/${name}`));
  for (const folder of pdfDirectories) {
    const names = await readdir(new URL(`pdfjs-dist/${folder}/`, vendorRoot), { withFileTypes: true });
    paths.push(...names.filter(item => item.isFile()).map(item => `vendor/${folder}/${item.name}`));
  }
  return paths;
}

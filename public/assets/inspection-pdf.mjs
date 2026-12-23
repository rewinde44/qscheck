import { featureName, featureType, measurementLabels } from "./inspection-data.mjs";
import { formatMillimeters } from "./tolerance.mjs";

const vendor = new URL("../vendor/", import.meta.url);
let readerPromise;

export async function openDrawing(bytes, onTask) {
  readerPromise ??= import(new URL("pdf.mjs", vendor).href);
  const pdfjs = await readerPromise;
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.mjs", vendor).href;
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: new URL("cmaps/", vendor).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("standard_fonts/", vendor).href,
    iccUrl: new URL("iccs/", vendor).href,
    wasmUrl: new URL("wasm/", vendor).href,
    enableXfa: false,
    isEvalSupported: false,
  });
  if (onTask(task) === false) {
    await task.destroy();
    return null;
  }
  return task.promise;
}

export function stampRadius(width, height, unit = 1) {
  return Math.min(20 * unit, Math.max(7 * unit, Math.min(width, height) * 0.019));
}

export function stampPosition(view, x, y) {
  const margin = stampRadius(view.width, view.height, view.userUnit) + 1.5 * view.userUnit;
  const clamp = (point, extent) => Math.min(extent - Math.min(margin, extent / 2), Math.max(Math.min(margin, extent / 2), point));
  const [pdfX, pdfY] = view.convertToPdfPoint(clamp(x, view.width), clamp(y, view.height));
  return { x: pdfX, y: pdfY };
}

export async function stampedPdf(bytes, features, library, meta = {}) {
  const { PDFDocument, StandardFonts, rgb, degrees } = library ?? await import(new URL("pdf-lib.mjs", vendor).href);
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.68, 0.11, 0.15);
  for (const feature of features) {
    const page = pdf.getPage(feature.page - 1);
    const { width, height } = page.getCropBox();
    const radius = stampRadius(width, height);
    const label = String(feature.number);
    const size = radius * Math.min(1.15, 2.4 / label.length);
    const rotation = page.getRotation().angle;
    const angle = rotation * Math.PI / 180;
    const offsetX = -font.widthOfTextAtSize(label, size) / 2;
    const offsetY = -font.heightAtSize(size, { descender: false }) / 2;
    page.drawCircle({
      x: feature.x, y: feature.y, size: radius, color: rgb(1, 1, 1),
      borderColor: ink, borderWidth: radius * 0.13,
    });
    page.drawText(label, {
      x: feature.x + offsetX * Math.cos(angle) - offsetY * Math.sin(angle),
      y: feature.y + offsetX * Math.sin(angle) + offsetY * Math.cos(angle),
      size, font, color: ink, rotate: degrees(rotation),
    });
  }
  if (features.some(feature => feature.measurements?.length)) {
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    appendMeasurements(pdf, features, meta, regular, font, rgb);
  }
  return pdf.save();
}

export function pdfText(value, font, size, width) {
  let text = String(value ?? "").replace(/[\r\n\t]/g, " ").replace(/[⌀∅]/g, "Ø").replace(/−/g, "-");
  text = Array.from(text, character => {
    try { font.encodeText(character); return character; }
    catch { return "?"; }
  }).join("");
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  while (text && font.widthOfTextAtSize(`${text}…`, size) > width) text = text.slice(0, -1);
  return `${text}…`;
}

function appendMeasurements(pdf, features, meta, regular, bold, rgb) {
  const pageWidth = 842, pageHeight = 595, rowHeight = 19, rowsPerPage = 23;
  const columns = [34, 88, 140, 315, 546, 682, 808];
  const ink = rgb(0.09, 0.20, 0.17);
  const muted = rgb(0.28, 0.36, 0.33);
  const tableInk = rgb(0.12, 0.34, 0.28);
  const headers = ["Prüfling", "Stempel", "Merkmal", "Zeichnungsmaß / Prüfvorgabe", "Messwert", "Bewertung"];
  let page, y, count = 0, reportPage = 0;
  function print(values, font, size, color) {
    values.forEach((value, index) => {
      const width = columns[index + 1] - columns[index] - 12;
      page.drawText(pdfText(value, font, size, width), { x: columns[index] + 6, y, size, font, color });
    });
  }
  for (const feature of features) {
    for (const item of feature.measurements ?? []) {
      if (count % rowsPerPage === 0) {
        page = pdf.addPage([pageWidth, pageHeight]);
        reportPage++;
        page.drawText("Erstbemusterung · Messwerte", { x: 34, y: 552, size: 19, font: bold, color: ink });
        const detail = [meta.part, meta.description, meta.drawing && `Zeichnung ${meta.drawing}`, meta.revision && `Rev. ${meta.revision}`].filter(Boolean).join(" · ");
        page.drawText(pdfText(detail, regular, 10, 774), { x: 34, y: 530, size: 10, font: regular, color: muted });
        page.drawText(`Messwerte · Blatt ${reportPage}`, { x: 34, y: 26, size: 9, font: regular, color: muted });
        y = 500;
        page.drawRectangle({ x: 34, y: y - 6, width: 774, height: rowHeight, color: tableInk });
        print(headers, bold, 10, rgb(1, 1, 1));
        y -= rowHeight;
      }
      if (count % 2 === 0) page.drawRectangle({ x: 34, y: y - 6, width: 774, height: rowHeight, color: rgb(0.94, 0.97, 0.95) });
      const value = item.units === undefined ? (feature.attributive && ["pass", "fail"].includes(item.status) ? "" : item.raw)
        : `${formatMillimeters(item.units)} ${featureType(feature).unit}`;
      print([item.sample, feature.number, featureName(feature), feature.attributive ? feature.specification : feature.dimension,
        value, measurementLabels[item.status]], regular, 9, ink);
      count++;
      y -= rowHeight;
    }
  }
}

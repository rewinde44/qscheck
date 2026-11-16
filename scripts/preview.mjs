import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { vendorSource } from "./vendor-assets.mjs";

const fromDist = process.argv[2] === "--dist";
const root = new URL(fromDist ? "../dist/" : "../public/", import.meta.url);
const port = Number(process.env.QS_CHECK_PORT ?? 4186);
const mime = {
  html: "text/html; charset=utf-8", mjs: "text/javascript; charset=utf-8", js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8", svg: "image/svg+xml", wasm: "application/wasm",
  txt: "text/plain; charset=utf-8", bcmap: "application/octet-stream", pfb: "application/octet-stream",
  ttf: "font/ttf", icc: "application/octet-stream",
  gz: "application/gzip",
};

createServer(async (request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  const file = path === "/" ? "index.html" : path.slice(1);
  const type = mime[file.split(".").at(-1)];
  const asset = /^(index\.html|third-party-notices\.txt|assets\/[a-z.-]+)$/.test(file) ? new URL(file, root)
    : file.startsWith("vendor/") ? vendorSource(file) : null;
  if (!["GET", "HEAD"].includes(request.method) || !type || !asset) {
    response.writeHead(404).end("Nicht gefunden");
    return;
  }
  try {
    const body = await readFile(fromDist ? new URL(file, root) : asset);
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch {
    response.writeHead(404).end("Nicht gefunden");
  }
}).listen(port, "127.0.0.1", () => console.log(`QS-Check lokal auf http://127.0.0.1:${port}/`));

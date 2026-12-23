// Local preview of a page made by new.mjs:  node engine/serve.mjs <site-folder>   (PORT changes the port, 4180 by default)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

const root = resolve(process.argv[2] ?? "."), port = Number(process.env.PORT || 4180);
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
http.createServer(async (request, response) => {
  try {
    const file = resolve(root, "." + decodeURIComponent(new URL(request.url, "http://localhost").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(root + sep) || !types[extname(file)]) throw 0;     // nothing outside the folder
    const bytes = await readFile(file);
    response.writeHead(200, { "Content-Type": types[extname(file)], "Content-Length": bytes.length, "Cache-Control": "no-cache" }).end(bytes);
  } catch { response.writeHead(404).end(); }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));

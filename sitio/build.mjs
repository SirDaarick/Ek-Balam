import "./check.mjs";
import { copyFile, mkdir, readFile } from "node:fs/promises";

// Keep the same public URLs as the local preview, without deploying a server.
const site = new URL("./", import.meta.url);
const out = new URL("../dist/", site);
const sections = JSON.parse((await readFile(new URL("sections.json", site), "utf8")).trimStart());
const files = new Set([
  "index.html", "story.js", "viewer.js", "access.js", "blokey.js", "camera.js", "ground.js", "streets.js", "pavement.js", "zoning.js", "study.css", "sections.json", "blokey/one-click-lca.webp", "blokey/ahorro-carbono.webp",
  ...sections.flatMap(section => (section.images ?? []).map(image => image.src)),
  ...sections.flatMap(section => section.images?.find(image => image.src.endsWith(".jpg"))?.src.replace("laminas/", "miniaturas/").replace(".jpg", ".webp") ?? []),
  ...sections.flatMap(section => (section.layers ?? []).flatMap(layer => layer.map ?? [])),
  ...sections.flatMap(section => (section.photos ?? []).map(photo => photo.src)),
  ...sections.flatMap(section => (section.carousel ?? []).map(item => item.src)),
]);
for (const file of [...files, "modelo/maqueta.glb", "modelo/muebles.glb"]) {
  const target = new URL(file, out);
  await mkdir(new URL(".", target), { recursive: true });
  await copyFile(new URL(file.startsWith("modelo/") ? "../" + file : file, site), target);
}
console.log("Static site ready in dist, including the 3D model.");

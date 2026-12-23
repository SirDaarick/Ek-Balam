import "./check.mjs";
import { copyFile, cp, mkdir, readFile } from "node:fs/promises";

// Keep the same public URLs as the local preview, without deploying a server.
const site = new URL("./", import.meta.url);
const out = new URL("../dist/", site);
const sections = JSON.parse((await readFile(new URL("sections.json", site), "utf8")).trimStart());
const files = new Set([
  "index.html", "story.js", "gsap.min.js", "viewer.js", "access.js", "blokey.js", "camera.js", "ground.js", "streets.js", "pavement.js", "zoning.js", "study.css", "sections.json", "blokey/one-click-lca.webp", "blokey/ahorro-carbono.webp",
  ...sections.flatMap(section => (section.images ?? []).map(image => image.src)),
  ...sections.flatMap(section => section.images?.find(image => image.src.endsWith(".jpg"))?.src.replace("laminas/", "miniaturas/").replace(".jpg", ".webp") ?? []),
  ...sections.flatMap(section => (section.layers ?? []).flatMap(layer => layer.map ?? [])),
  ...sections.flatMap(section => (section.photos ?? []).map(photo => photo.src)),
  ...sections.flatMap(section => (section.carousel ?? []).map(item => item.src)),
]);
const model = ["maqueta.glb", "muebles.glb", "recorrido.glb", "luz.webp", "luz-viviendas.webp", "luz-suelo.webp"].map(name => "modelo/" + name);
const engine = ["finish.js", "collision.js", "tour.js", "tour.css", "montserrat.woff2"].map(name => "engine/" + name);
for (const file of [...files, ...model, ...engine]) {
  const target = new URL(file, out);
  await mkdir(new URL(".", target), { recursive: true });
  await copyFile(new URL(file.startsWith("modelo/") ? "../" + file : file.replace(/^engine\//, "../engine/web/"), site), target);
}
await cp(new URL("../engine/web/three/", site), new URL("engine/three/", out), { recursive: true });
console.log("Static site ready in dist, including the 3D model.");

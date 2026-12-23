// From a CAD model to a finished page:  node engine/new.mjs <model> <site-folder> [--title "..."] [--author "..."] [--light 4096] [--scale 1] [--height 2.7]
// Run it again after every new export: the model and the page code are replaced, proyecto.json (the texts) is never touched.
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url));
const fail = text => { console.error("\n" + text); process.exit(1); };
const flags = {}, plain = [];
for (let i = 2; i < process.argv.length; i++) process.argv[i].startsWith("--") ? flags[process.argv[i].slice(2)] = process.argv[++i] : plain.push(process.argv[i]);
const known = ["title", "author", "light", "scale", "height"], odd = Object.keys(flags).find(k => !known.includes(k));
if (odd) fail(`Unknown option --${odd}. Options: ${known.map(k => "--" + k).join(" ")}`);
if (plain.length !== 2) fail('Usage: node engine/new.mjs <model.ifc|dwg|dxf|fbx|obj|glb|stl|blend> <site-folder> [--title "..."] [--author "..."] [--light 4096] [--scale 1] [--height 2.7]');
const [source, site] = plain.map(p => resolve(p)), kind = extname(source).toLowerCase();
if (!existsSync(source)) fail("No such file: " + source);
if (kind === ".rvt") fail("Revit files open only in Revit. Export the model there (File > Export > IFC, from a 3D view with everything visible) and use the .ifc.");
if (existsSync(site) && readdirSync(site).length && !existsSync(join(site, "proyecto.json"))) fail(`${site} already holds other files, and they would be replaced. Give a new or empty folder.`);
if (![".ifc", ".dwg", ".dxf", ".fbx", ".obj", ".glb", ".gltf", ".stl", ".blend"].includes(kind)) fail(`${kind} is not supported. Export IFC from Revit, or FBX/DWG from AutoCAD.`);

function run(program, args, options = {}) {
  const { status, error, stdout } = spawnSync(program, args, { encoding: "utf8", maxBuffer: 1 << 29, stdio: ["ignore", "pipe", "inherit"], ...options });
  if (error || status) { console.error((stdout ?? "").split("\n").slice(-25).join("\n")); fail(`${basename(program)} failed${error ? ": " + error.message : ""}`); }
  return stdout;
}
/** The first program that answers; an environment variable always wins. */
function find(name, variable, places) {
  const list = [process.env[variable], ...places.flatMap(p => p.includes("*") ? globSync(p.replaceAll("\\", "/")).sort().reverse() : [p])].filter(Boolean);
  return list.find(p => (p.includes("/") || p.includes("\\") ? existsSync(p) : !spawnSync(p, ["--version"]).error)) ?? fail(`${name} was not found. Install it or set ${variable} to its path.`);
}
function python(module) {
  const list = [process.env.PYTHON, join(process.env.USERPROFILE ?? process.env.HOME ?? "", "ifcenv/Scripts/python.exe"), join(process.env.HOME ?? "", "ifcenv/bin/python"), "python", "python3"].filter(Boolean);
  return list.find(p => spawnSync(p, ["-c", `import ${module}, numpy, shapely`]).status === 0) ?? fail(`Python with ${module}, numpy and shapely is missing. Install them (pip install ${module} numpy shapely) or set PYTHON.`);
}

const temp = mkdtempSync(join(tmpdir(), "maqueta-"));
process.on("exit", () => rmSync(temp, { recursive: true, force: true }));   // also after a failure
let model = source;
if (kind === ".dwg") {
  const core = find("AutoCAD (accoreconsole)", "ACCORECONSOLE", ["C:/Program Files/Autodesk/AutoCAD*/accoreconsole.exe", "D:/AutoCAD/AutoCAD*/accoreconsole.exe", "E:/AutoCAD/AutoCAD*/accoreconsole.exe"]);
  const copy = join(temp, "plan.dwg"), script = join(temp, "save.scr"); model = join(temp, "plan.dxf");
  copyFileSync(source, copy); writeFileSync(script, `FILEDIA 0\n_.SAVEAS DXF 16 "${model}"\n_.QUIT Y\n`);
  console.log("Converting DWG to DXF…"); run(core, ["/i", copy, "/s", script, "/l", "en-US"], { stdio: ["ignore", "ignore", "ignore"] });
  if (!existsSync(model)) fail("AutoCAD did not write the DXF. Save the drawing as DXF by hand and use that file.");
}
if (/\.(ifc|dxf)$/i.test(model)) {
  const data = join(temp, "parts.pkl");
  console.log("Reading the model…"); process.stdout.write(run(python(/ifc$/i.test(model) ? "ifcopenshell" : "ezdxf"), [join(here, "read.py"), model, data, ...(/dxf$/i.test(model) ? [flags.height ?? "2.7", ...(flags.scale ? [flags.scale] : [])] : [])]));
  if (/dxf$/i.test(model)) delete flags.scale;   // already applied
  model = data;
}
const blender = find("Blender", "BLENDER", ["C:/Program Files/Blender Foundation/Blender*/blender.exe", "D:/blender/blender.exe", "E:/blender/blender.exe", "/Applications/Blender.app/Contents/MacOS/Blender", "blender"]);
console.log("Baking light in Blender (minutes, by size)…");
const result = join(temp, "modelo"), log = run(blender, ["-b", "--factory-startup", "--python-exit-code", "3", "--python", join(here, "blender/convert.py"), "--", model, result, ...["light", "scale"].flatMap(k => flags[k] ? ["--" + k, flags[k]] : [])]);
console.log(log.split("\n").filter(l => /^(SCALE|HIDDEN|LEVELS|DOORS|UNWRAP|DONE)/.test(l)).map(l => l.slice(0, 220)).join("\n"));

// The site changes only now, with everything made.
for (const folder of ["engine", "modelo"]) mkdirSync(join(site, folder), { recursive: true });
for (const name of readdirSync(result)) copyFileSync(join(result, name), join(site, "modelo", name));
for (const name of ["site.js", "site.css", "finish.js", "tour.js", "tour.css", "montserrat.woff2", "collision.js"]) copyFileSync(join(here, "web", name), join(site, "engine", name));
cpSync(join(here, "web/three"), join(site, "engine/three"), { recursive: true });
copyFileSync(join(here, "web/index.html"), join(site, "index.html"));
const texts = join(site, "proyecto.json"), facts = JSON.parse(readFileSync(join(site, "modelo/modelo.json"), "utf8"));
if (!existsSync(texts)) writeFileSync(texts, JSON.stringify(draft(facts), null, 2) + "\n");
const lost = JSON.parse(readFileSync(texts, "utf8")).sections?.filter(s => s.level >= facts.levels.length).map(s => s.id) ?? [];
if (lost.length) console.warn(`\nThe model now has ${facts.levels.length} floors. These sections of proyecto.json ask for one that is gone and show the top floor instead: ${lost.join(", ")}`);
console.log(`\nReady: ${site}\nTexts, colours and views: ${texts}\nLook at it: node "${join(here, "serve.mjs")}" "${site}"`);

/** First version of the page: true facts of the model and empty places for the story. */
function draft({ levels, high, low, spots }) {
  const title = flags.title ?? basename(source, extname(source)).replace(/[-_]+/g, " "), number = n => Math.round(n).toLocaleString("es-MX");
  return {
    title, author: flags.author ?? "", lang: "es", north: 0, colors: { primary: "#003778", deep: "#00295b", accent: "#2776bb" },
    sections: [
      { id: "portada", title, text: "Ubicación del proyecto", figures: [[String(levels.length), levels.length === 1 ? "nivel" : "niveles"], [number(levels.reduce((sum, l) => sum + l.area, 0)) + " m²", "de piso en el modelo"]], view: { azimuth: 35, elevation: 30 } },
      { id: "conjunto", menu: "Conjunto", kicker: "El proyecto", title: "Conjunto", text: "Describe aquí la idea del proyecto en dos o tres frases.", figures: [[`${number(high[0] - low[0])} × ${number(high[1] - low[1])} m`, "en planta"], [number(high[2] - levels[0].z) + " m", "de altura"]], side: "right", view: { azimuth: -40, elevation: 24 } },
      ...levels.map((l, i) => ({ id: "nivel-" + (i + 1), ...(i ? {} : { menu: "Plantas" }), kicker: "Plantas", title: l.name, level: i, text: "Describe aquí los espacios de este nivel.", figures: [[number(l.area) + " m²", "de piso"]], view: { azimuth: 0, elevation: 74 } })),
      ...(spots.length ? [{ id: "interior", menu: "Interior", kicker: "Recorrido", title: "Recorre el interior", text: "Camina por el edificio como en un videojuego: abre puertas, sube escaleras y cambia de nivel.", walk: true, side: "right", view: { azimuth: 140, elevation: 28 } }] : []),
    ],
  };
}

// Step 3. Swaps the building inside maqueta.glb and copies every other mesh byte for byte: the viewer matches
// terrain vertices exactly, so the site must not be compressed again.
// node graft.mjs maqueta.glb edificio.glb salida.glb
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const [site, part, target] = process.argv.slice(2);
const open = path => {
  const file = readFileSync(path), size = file.readUInt32LE(12);
  return { json: JSON.parse(file.subarray(20, 20 + size)), bin: file.subarray(28 + size) };
};
const sources = [open(site), open(part)];
const out = { ...sources[0].json, nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], scenes: [{ nodes: [] }], scene: 0 };
const chunks = [];
let length = 0;

function copier({ json, bin }) {
  const once = (list, copy) => {
    const seen = new Map();
    return i => {
      if (i === undefined) return undefined;
      if (!seen.has(i)) { seen.set(i, out[list].length); out[list].push(null); out[list][seen.get(i)] = copy(structuredClone(json[list][i])); }
      return seen.get(i);
    };
  };
  const view = once("bufferViews", v => {
    const bytes = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), pad = Buffer.alloc(-v.byteLength & 3);
    chunks.push(bytes, pad);
    const copy = { ...v, buffer: 0, byteOffset: length };
    length += bytes.length + pad.length;
    return copy;
  });
  const accessor = once("accessors", a => (a.bufferView === undefined ? a : { ...a, bufferView: view(a.bufferView) }));
  const material = once("materials", m => m);
  const mesh = once("meshes", m => ({ ...m, primitives: m.primitives.map(p => {
    const draco = p.extensions?.KHR_draco_mesh_compression;
    if (draco) draco.bufferView = view(draco.bufferView);
    return { ...p, indices: accessor(p.indices), material: material(p.material),
      attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, i]) => [k, accessor(i)])) };
  }) }));
  return function node(i) {
    const n = structuredClone(json.nodes[i]), at = out.nodes.push(null) - 1;
    if (n.mesh !== undefined) n.mesh = mesh(n.mesh);
    if (n.children) n.children = n.children.filter(c => !replaced.includes(json.nodes[c].name)).map(node);
    out.nodes[at] = n;
    return at;
  };
}

const replaced = [];
const addBuilding = copier(sources[1]), roots = sources[1].json.scenes[0].nodes;
const building = roots.map(addBuilding);
replaced.push(...roots.map(i => sources[1].json.nodes[i].name));
out.scenes[0].nodes = sources[0].json.scenes[0].nodes.map(copier(sources[0]));
const frame = out.nodes[out.scenes[0].nodes.find(i => out.nodes[i].name === "site_reference")];
assert.ok(frame, "site_reference holds the site");
frame.children.push(...building);
out.buffers = [{ byteLength: length }];

const text = Buffer.from(JSON.stringify(out)), json = Buffer.concat([text, Buffer.alloc(-text.length & 3, " ")]);
const header = Buffer.alloc(20), middle = Buffer.alloc(8);
header.write("glTF", 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + length, 8);
header.writeUInt32LE(json.length, 12); header.write("JSON", 16);
middle.writeUInt32LE(length, 0); middle.write("BIN\0", 4);
writeFileSync(target, Buffer.concat([header, json, middle, ...chunks]));
console.log(`${out.nodes.length} nodes, ${out.meshes.length} meshes, ${(length / 1e6).toFixed(2)} MB`);

import { makeAccess } from "./access.js";
import { isWall, openBlokey } from "./blokey.js";
import { applyPose, flyTo, heightOver, poseOf, stepFlight } from "./camera.js";
import { extendRim, riskLevel } from "./ground.js";
import { greenTop, groundPlan, inRing, makeGrass, makeStreets, placeTables, roadTop, streetLift, walkTop, within } from "./streets.js";
import { parking, grass as lawns } from "./pavement.js";
import { floors as zoning, zoneColors } from "./zoning.js";
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { derive, light, loadLight, makeFinisher, makeSky, skyReflection } from "./engine/finish.js";
import { makeTour, readDoors, split } from "./engine/tour.js";

const categories = {
  terreno: "Terreno", poligono: "Poligonal", contexto: "Contexto urbano", calles: "Calles",
  arboles: "Árboles", jardin: "Jardín", estacionamiento: "Estacionamiento", ruta_accesible: "Ruta accesible",
  edificio: "Edificio", nivel_1: "Planta baja", nivel_2: "Nivel 1", nivel_3: "Nivel 2",
  nivel_4: "Nivel 3", azotea: "Azotea", nucleo_escaleras: "Escaleras", elevadores: "Elevadores",
  muros_RF60: "Muros RF60", muros_RF120: "Muros RF120",
  zona_vivienda_A: "Vivienda A", zona_vivienda_B: "Vivienda B", zona_vivienda_C: "Vivienda C",
  zona_talleres: "Talleres", zona_amenidades: "Amenidades", zona_comunes: "Espacios comunes",
  control_acceso: "Control de acceso",
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`prototipo_${i + 1}`, `Vivienda ${i + 1}`])),
};
const levels = ["nivel_1", "nivel_2", "nivel_3", "nivel_4", "azotea"];
const spanningParts = ["nucleo_escaleras", "elevadores", "muros_RF60", "muros_RF120"];
const surfaceNames = ["terreno", "contexto", "envolvente_normativa", "plano_virtual"];
const markNames = ["calles", "poligono", "reticula", "trazos_reguladores", "centroide", "sol", "vientos", "ruta_accesible"];
const palette = {
  surface: [0xe0e5ea, 0x9ac4e7],
  solid: [0xbdc5cf, 0x2776bb],
  mark: [0x8291a3, 0x1760a0],
  ghost: [0x9ba7b4, 0x9ba7b4],
};
const zoneNames = ["zona_vivienda_A", "zona_vivienda_B", "zona_vivienda_C", "zona_talleres", "zona_amenidades", "zona_comunes", "control_acceso", "azotea"];
const hasAny = (names, keys) => keys?.some(key => names.has(key));
// S9: low-poly flora and fauna share three unit geometries, scaled per piece, and flat-shaded materials.
const ball = new THREE.IcosahedronGeometry(1, 1), stick = new THREE.CylinderGeometry(1, 1, 1, 6), spike = new THREE.ConeGeometry(1, 1, 5);
const lowPoly = (color, side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, side });
function piece(geometry, material, [x, y, z], [sx, sy, sz], [rx, ry, rz] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.rotation.set(rx, ry, rz);
  return mesh;
}
// PRE-06 fauna, facing +X, about 1 unit long, smooth-shaded. Named groups ("tail", "gills", "frog", "hind", "claws", "head",
// "neck", "legL"/"legR") are the joints the draw loop animates. `size` enlarges each kind so it reads from the section camera;
// `lift` sets it relative to the water surface (negative = submerged); `spread` is the herd's spacing along the canal in metres.
const smooth = new THREE.IcosahedronGeometry(1, 3), tube = new THREE.CylinderGeometry(1, 1, 1, 10);
const skinOf = (color, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
const joint = (name, [x, y, z], ...children) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.add(...children); return g; };
export const faunaModels = {
  "fauna-ajolote": { size: 2.4, count: 4, lift: -0.32, spread: 3.2, parts: () => {
    const skin = skinOf(0xf0b2bd, 0.45), gill = skinOf(0xd2536f, 0.5), eye = skinOf(0x1d1719, 0.2);
    const gills = joint("gills", [0.36, 0.14, 0], ...[-1, 1].flatMap(s => [0, 1, 2].map(k => {
      const stem = piece(tube, gill, [-0.02, 0.05 + 0.02 * k, s * (0.1 + 0.02 * k)], [0.012, 0.16, 0.012], [s * (0.55 + 0.4 * k), 0, 0.55]);
      return stem;
    })), ...[-1, 1].flatMap(s => [0, 1, 2].map(k => piece(smooth, gill, [-0.05, 0.11 + 0.035 * k, s * (0.15 + 0.05 * k)], [0.03, 0.03, 0.05]))));
    const tail = joint("tail", [-0.28, 0.1, 0], piece(smooth, skin, [-0.2, 0, 0], [0.24, 0.07, 0.035]), piece(smooth, skin, [-0.34, 0.01, 0], [0.18, 0.09, 0.012]));
    return [piece(smooth, skin, [0, 0.1, 0], [0.3, 0.085, 0.1]), piece(smooth, skin, [0.32, 0.11, 0], [0.13, 0.07, 0.14]),
      piece(smooth, skin, [0.42, 0.1, 0], [0.06, 0.04, 0.11]), gills, tail,
      ...[[0.17, 1], [0.17, -1], [-0.17, 1], [-0.17, -1]].map(([x, s]) => piece(tube, skin, [x, 0.06, s * 0.12], [0.02, 0.12, 0.02], [s * 1.2, 0, x > 0 ? -0.4 : 0.4])),
      ...[-1, 1].map(s => piece(smooth, eye, [0.39, 0.15, s * 0.1], [0.02, 0.02, 0.02]))];
  } },
  "fauna-rana": { size: 1.8, count: 4, lift: 0.02, spread: 2.6, parts: () => {
    const pad = skinOf(0x4b8a3c, 0.7), frog = skinOf(0x6c9a3d, 0.5), belly = skinOf(0xc9cf8a, 0.6), eye = skinOf(0xd8b84a, 0.3), pupil = skinOf(0x151515, 0.2);
    const padMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.02, 28, 1, false, 0.35, Math.PI * 2 - 0.7), pad); padMesh.position.y = 0.01;
    const hind = joint("hind", [-0.12, 0.08, 0], ...[-1, 1].flatMap(s => [piece(smooth, frog, [0, 0.02, s * 0.15], [0.15, 0.06, 0.07], [0, s * 0.5, 0]),
      piece(smooth, frog, [0.06, 0, s * 0.22], [0.13, 0.035, 0.045], [0, -s * 0.6, 0])]));
    const frogBody = joint("frog", [0, 0.02, 0], piece(smooth, frog, [0, 0.12, 0], [0.2, 0.11, 0.16], [0, 0, 0.3]), piece(smooth, belly, [0.02, 0.08, 0], [0.17, 0.07, 0.13], [0, 0, 0.3]),
      piece(smooth, frog, [0.17, 0.18, 0], [0.11, 0.07, 0.13]),
      ...[-1, 1].flatMap(s => [piece(smooth, eye, [0.2, 0.25, s * 0.07], [0.045, 0.045, 0.045]), piece(smooth, pupil, [0.235, 0.26, s * 0.075], [0.02, 0.02, 0.02]),
        piece(tube, frog, [0.12, 0.05, s * 0.1], [0.02, 0.12, 0.02], [s * 0.3, 0, -0.3])]), hind);
    return [padMesh, frogBody];
  } },
  "fauna-acocil": { size: 2.6, count: 5, lift: -0.48, spread: 2.4, parts: () => {
    const shell = skinOf(0xa8512d, 0.45), dark = skinOf(0x6e3018, 0.45);
    const claws = joint("claws", [0.22, 0.06, 0], ...[-1, 1].flatMap(s => [piece(tube, shell, [0.08, 0, s * 0.07], [0.014, 0.18, 0.014], [0, s * 0.5, -Math.PI / 2]),
      piece(smooth, shell, [0.2, 0, s * 0.13], [0.07, 0.025, 0.035], [0, s * 0.45, 0]),
      piece(spike, dark, [0.29, 0, s * 0.17], [0.012, 0.09, 0.012], [0, 0, -Math.PI / 2])]));
    return [piece(smooth, shell, [0.08, 0.07, 0], [0.16, 0.06, 0.07]),
      ...[0, 1, 2, 3].map(k => piece(smooth, shell, [-0.1 - 0.09 * k, 0.065 - 0.006 * k, 0], [0.055, 0.045 - 0.004 * k, 0.06 - 0.007 * k])),
      ...[-1, 0, 1].map(s => piece(spike, dark, [-0.48, 0.04, s * 0.035], [0.025, 0.08, 0.01], [0, s * 0.5, Math.PI / 2])), claws,
      ...[-1, 1].flatMap(s => [0, 1, 2, 3].map(k => piece(tube, dark, [0.06 - 0.05 * k, 0.03, s * 0.07], [0.006, 0.1, 0.006], [s * 1.1, 0, 0]))),
      ...[-1, 1].map(s => piece(tube, dark, [0.36, 0.1, s * 0.03], [0.004, 0.38, 0.004], [s * 0.25, 0, -1.35]))];
  } },
  "fauna-pato": { size: 2.2, count: 3, lift: 0.02, spread: 3, parts: () => {
    const body = skinOf(0x7a5c3d), dark = skinOf(0x4e3a27), speculum = skinOf(0x4b5fb0, 0.35), bill = skinOf(0xbfae3c, 0.4), eye = skinOf(0x111111, 0.2);
    const head = joint("head", [0.2, 0.22, 0], piece(tube, body, [0.03, 0.08, 0], [0.05, 0.16, 0.05], [0, 0, -0.25]),
      piece(smooth, body, [0.07, 0.17, 0], [0.085, 0.075, 0.07]), piece(smooth, bill, [0.17, 0.155, 0], [0.07, 0.018, 0.035]),
      ...[-1, 1].map(s => piece(smooth, eye, [0.11, 0.19, s * 0.06], [0.012, 0.012, 0.012])));
    return [piece(smooth, body, [0, 0.12, 0], [0.27, 0.11, 0.15]), piece(smooth, dark, [-0.03, 0.17, 0], [0.2, 0.06, 0.14]),
      ...[-1, 1].map(s => piece(smooth, speculum, [-0.08, 0.15, s * 0.13], [0.06, 0.025, 0.02])),
      piece(spike, dark, [-0.3, 0.17, 0], [0.06, 0.12, 0.04], [0, 0, 1.2]), head];
  } },
  "fauna-garza": { size: 2.4, count: 3, lift: -0.25, spread: 3.6, parts: () => {
    const white = skinOf(0xf6f5ee, 0.55), leg = skinOf(0x262626, 0.5), beak = skinOf(0xe3b42a, 0.4), eye = skinOf(0xe6c64a, 0.3);
    const legOf = (name, z) => joint(name, [0, 0.95, z], piece(tube, leg, [0, -0.25, 0], [0.012, 0.5, 0.012]), piece(tube, leg, [0, -0.72, 0], [0.01, 0.46, 0.01]),
      piece(spike, leg, [0.06, -0.95, 0], [0.012, 0.14, 0.01], [0, 0, -Math.PI / 2]));
    const neck = joint("neck", [0.18, 1.1, 0], piece(tube, white, [0.02, 0.14, 0], [0.028, 0.3, 0.028], [0, 0, -0.35]), piece(tube, white, [0.02, 0.38, 0], [0.024, 0.24, 0.024], [0, 0, 0.45]),
      piece(smooth, white, [0.06, 0.52, 0], [0.06, 0.045, 0.045]), piece(spike, beak, [0.2, 0.51, 0], [0.018, 0.22, 0.018], [0, 0, -Math.PI / 2]),
      ...[-1, 1].map(s => piece(smooth, eye, [0.08, 0.535, s * 0.035], [0.01, 0.01, 0.01])));
    return [legOf("legL", 0.05), legOf("legR", -0.05), piece(smooth, white, [0, 1.05, 0], [0.26, 0.13, 0.12], [0, 0, 0.2]),
      piece(spike, white, [-0.27, 1.0, 0], [0.07, 0.2, 0.05], [0, 0, 1.9]), neck];
  } },
};
// PRE-06 trees: seeded builders merge tapered limbs (bark) and jittered foliage lumps into two geometries per variant,
// so reloads are stable and each species reads by silhouette: columnar, weeping, round, broad, airy. Units are metres.
const V = (x, y, z) => new THREE.Vector3(x, y, z), up = V(0, 1, 0);
function seeded(a) { return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// Keyed on the rounded position so the duplicated corners of a non-indexed lump move together and leave no cracks.
const hash = (x, y, z, s) => { const h = Math.sin(Math.round(x * 997) * 12.9898 + Math.round(y * 997) * 78.233 + Math.round(z * 997) * 37.719 + s * 4.1) * 43758.5453; return h - Math.floor(h); };
function treeKit(seed) {
  const rnd = seeded(seed), r = (a, b) => a + (b - a) * rnd(), bark = [], leaf = [], v = new THREE.Vector3();
  const lumpy = (geo, amp) => { const p = geo.attributes.position, s = rnd() * 99;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).multiplyScalar(1 + amp * (hash(v.x, v.y, v.z, s) - 0.5)); p.setXYZ(i, v.x, v.y, v.z); }
    return geo; };
  return { r, bark, leaf,
    limb(a, b, r0, r1) { const d = b.clone().sub(a), len = d.length();
      bark.push(new THREE.CylinderGeometry(r1, r0, len, 5).toNonIndexed().translate(0, len / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize())).translate(a.x, a.y, a.z)); },
    lump(x, y, z, sx, sy = sx) { leaf.push(lumpy(new THREE.IcosahedronGeometry(1, 1), 0.45).scale(sx * r(0.85, 1.15), sy, sx * r(0.85, 1.15)).rotateY(r(0, 6.3)).translate(x, y, z)); },
    tier(x, y, z, rad, h) { leaf.push(lumpy(new THREE.ConeGeometry(1, 1, 7, 2).toNonIndexed(), 0.35).scale(rad, h, rad).rotateY(r(0, 6.3)).translate(x, y, z)); },
  };
}
// Per-face shades: darker underside and base, lighter sunlit top, with a little noise between neighbouring facets.
function shade(geo, hex, lightHex) {
  const base = new THREE.Color(hex), dark = base.clone().multiplyScalar(0.62), light = base.clone().lerp(new THREE.Color(lightHex), 0.35);
  const p = geo.attributes.position, colors = new Float32Array(p.count * 3), a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0);
  geo.computeBoundingBox(); const { min, max } = geo.boundingBox;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const ny = b.clone().sub(a).cross(c.clone().sub(a)).normalize().y, h = ((a.y + b.y + c.y) / 3 - min.y) / (max.y - min.y || 1);
    const t = 0.45 * (ny * 0.5 + 0.5) + 0.4 * h + 0.3 * hash(a.x, a.y, a.z, 7) - 0.15, col = t < 0.38 ? dark : t < 0.62 ? base : light;
    for (let k = 0; k < 3; k++) col.toArray(colors, (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}
// Each form: sunlit tint mixed into the top shade, bark color, builder.
const ring = (k, i, n, jitter) => i * 6.283 / n + k.r(0, jitter);
const treeForms = {
  ahuehuete: ["#e2ec9a", 0x7a5642, k => {
    k.limb(V(0, 0, 0), V(0, 0.6, 0), 1.15, 0.62); k.limb(V(0, 0.5, 0), V(0.15, 3, 0.1), 0.62, 0.42);
    for (let i = 0; i < 4; i++) { const a = ring(k, i, 4, 0.6), e = V(Math.cos(a) * 2, k.r(4.2, 5), Math.sin(a) * 2); k.limb(V(0.15, 2.8, 0.1), e, 0.3, 0.12); k.lump(e.x, e.y + 0.5, e.z, 1.7, 1); }
    k.limb(V(0.15, 2.8, 0.1), V(0, 6.3, 0), 0.3, 0.1); k.lump(0, 6.3, 0, 2, 1.1);
    // Weeping skirt: long hanging lumps around the crown.
    for (let i = 0; i < 10; i++) { const a = ring(k, i, 10, 0.3), rad = k.r(2.6, 3.1); k.lump(Math.cos(a) * rad, k.r(3.4, 4), Math.sin(a) * rad, 0.8, 1.9); }
  }],
  "cedro-blanco": ["#b8d0a8", 0x5e4636, k => {
    const lx = k.r(-0.25, 0.25), lz = k.r(-0.25, 0.25);
    k.limb(V(0, 0, 0), V(0, 0.5, 0), 0.42, 0.26); k.limb(V(0, 0.4, 0), V(lx, 7.5, lz), 0.26, 0.08);
    // Layered tiers narrowing to a spire, with a few lumps breaking the cone.
    for (let i = 0; i < 7; i++) { const f = i / 7; k.tier(lx * f, 1.9 + i, lz * f, 1.7 * (1 - f) ** 0.9 + 0.3, 1.9); }
    k.tier(lx, 8.9, lz, 0.35, 1.4);
    for (let i = 0; i < 5; i++) { const a = ring(k, i, 5, 0.5), rad = 1.2 * (1 - i / 6); k.lump(Math.cos(a) * rad, 2.5 + i * 1.1, Math.sin(a) * rad, 0.55 * (1 - i / 8), 0.7); }
  }],
  tepozan: ["#d4d8c6", 0x7d7468, k => {
    for (let i = 0; i < 3; i++) { const a = ring(k, i, 3, 0.4); k.limb(V(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15), V(Math.cos(a) * 0.7, 2, Math.sin(a) * 0.7), 0.17, 0.09); }
    k.lump(0, 3.8, 0, 1.8, 1.4);
    for (let i = 0; i < 7; i++) { const a = ring(k, i, 7, 0.3), rad = k.r(1.1, 1.5); k.lump(Math.cos(a) * rad, k.r(2.6, 3.6), Math.sin(a) * rad, k.r(1, 1.25), k.r(0.85, 1.05)); }
  }],
  encino: ["#cfe08a", 0x4f4338, k => {
    k.limb(V(0, 0, 0), V(0, 0.5, 0), 0.85, 0.5); k.limb(V(0, 0.4, 0), V(0.1, 2.3, 0), 0.5, 0.4);
    // Heavy limbs spread the crown; each carries an outer and an inner cluster.
    for (let i = 0; i < 5; i++) { const a = ring(k, i, 5, 0.4), rad = k.r(2.8, 3.4), e = V(Math.cos(a) * rad, k.r(3.6, 4.4), Math.sin(a) * rad);
      k.limb(V(0.1, 2.1, 0), e, 0.26, 0.1); k.lump(e.x, e.y + 0.5, e.z, 1.8, 1.25); k.lump(e.x * 0.5, e.y + 1.6, e.z * 0.5, 1.7, 1.3); }
    k.lump(0, 6.4, 0, 2.4, 1.5);
  }],
  "fresno-blanco": ["#eef59a", 0x8a8174, k => {
    k.limb(V(0, 0, 0), V(0, 0.5, 0), 0.5, 0.26); k.limb(V(0, 0.4, 0), V(0.1, 4.2, 0.05), 0.26, 0.17); k.limb(V(0.1, 4.1, 0.05), V(0, 8.4, 0), 0.17, 0.05);
    // Separate clusters on visible branches keep the crown open.
    for (let i = 0; i < 5; i++) { const a = ring(k, i, 5, 0.5), y0 = 3.6 + i * 0.55, rad = k.r(2, 2.6), e = V(Math.cos(a) * rad, y0 + k.r(1.8, 2.4), Math.sin(a) * rad);
      k.limb(V(0.08, y0, 0.04), e, 0.12, 0.05); k.lump(e.x, e.y + 0.3, e.z, k.r(1.1, 1.3), 0.85);
      k.lump(e.x * 0.6, y0 + 1.2, e.z * 0.6, 0.75, 0.55); k.lump(e.x * 1.25, e.y - 0.5, e.z * 1.25, 0.7, 0.55); }
    k.lump(0, 8.6, 0, 1.3, 1);
  }],
};
const shrubForm = k => { for (let i = 0; i < 4; i++) { const a = ring(k, i, 4, 0.6), rad = i ? k.r(0.4, 0.6) : 0; k.lump(Math.cos(a) * rad, 0.45, Math.sin(a) * rad, k.r(0.5, 0.7), k.r(0.4, 0.55)); } };

// Neighboring houses stay upright: each one, with its roof and windows, moves as a block to the lowest ground under its walls.
function settleHouses(geometries, groundHeight) {
  const parts = geometries.flatMap(geometry => {
    const { index, attributes: { position } } = geometry, ids = new Map(), parent = [];
    const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const vertex = Array.from({ length: position.count }, (_, i) => {
      const key = [position.getX(i), position.getY(i), position.getZ(i)].map(v => v.toFixed(2)).join();
      if (!ids.has(key)) { ids.set(key, parent.length); parent.push(parent.length); }
      return ids.get(key);
    });
    const corner = i => vertex[index ? index.getX(i) : i];
    for (let i = 0; i < (index?.count ?? position.count); i += 3) for (const k of [1, 2]) parent[find(corner(i + k))] = find(corner(i));
    const pieces = new Map(), point = new THREE.Vector3();
    vertex.forEach((id, i) => {
      const root = find(id);
      if (!pieces.has(root)) pieces.set(root, { position, vertices: [], box: new THREE.Box3() });
      const piece = pieces.get(root);
      piece.vertices.push(i); piece.box.expandByPoint(point.fromBufferAttribute(position, i));
    });
    return [...pieces.values()];
  });
  const houses = parts.filter(({ box }) => box.min.y < 0).map(({ box: { min, max } }) => ({
    x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, w: (max.x - min.x) / 2, d: (max.z - min.z) / 2,
    y: Math.min(...[min.x, max.x].flatMap(x => [min.z, max.z].map(z => groundHeight(new THREE.Vector3(x, 0, z))))),
  }));
  for (const { position, vertices, box } of parts) {
    const { x, z } = box.getCenter(new THREE.Vector3());
    const outside = h => Math.max(Math.abs(x - h.x) - h.w, Math.abs(z - h.z) - h.d);
    const house = houses.reduce((best, h) => outside(h) < outside(best) ? h : best);
    for (const i of vertices) position.setY(i, position.getY(i) + house.y);
  }
  for (const geometry of geometries) { geometry.computeBoundingBox(); geometry.computeBoundingSphere(); }
}

const decoderPath = "engine/three/draco/";

export async function start(sections) {
  const canvas = document.querySelector("canvas");
  const caption = document.querySelector("#scene-caption");
  const freeTools = document.querySelector("#free-tools");
  const isolate = document.querySelector("#isolate");
  const planPick = document.querySelector("#plan");
  // Floor levels of the west block in Revit (m): planta baja, niveles 1 to 3.
  const planFloors = [0, 3.5, 7, 10.5];
  const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), clips = new Map();
  // Cut pieces are open at the top, so their inner faces must show from above. Walls are closed solids: painting those inner faces
  // in one flat tone makes the cut look solid, like the walls of a drawn floor plan.
  const wallCuts = new Map();
  const clipped = (material, wall = false) => {
    const made = wall ? wallCuts : clips;
    if (!made.has(material)) {
      made.set(material, derive(material, { clippingPlanes: [cutPlane], clipShadows: true, side: THREE.DoubleSide }, wall ? (shader => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", "if (!gl_FrontFacing) outgoingLight = vec3(.035, .06, .12);\n#include <opaque_fragment>");
      }) : undefined, wall ? "cut wall" : ""));
    }
    return made.get(material);
  };
  // A prototype is drawn last, over a white wash that fades everything else.
  const fronts = new Map();
  const inFront = object => {
    const material = object.material;
    if (!fronts.has(material)) fronts.set(material, derive(material, { transparent: true, forceSinglePass: true }));
    object.material = fronts.get(material);
    object.renderOrder = material.transparent ? 12 : 11;
  };
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false,
    vertexShader: "void main(){ gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: "void main(){ gl_FragColor = vec4(1., 1., 1., .72); }" }));
  wash.renderOrder = 10; wash.frustumCulled = false; wash.visible = false;
  // Nothing faded may hide the prototype, so it starts on a clean depth buffer.
  wash.onAfterRender = renderer => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth(); };
  // The furniture is heavy and only shows in floor plans and prototypes, so its file loads on the first visit to one of them.
  // It lists every shape once and, per level or prototype, where its copies stand (3x4 placements in the building's own axes).
  let furniture, furnished;
  const furnitureSets = new Map();
  async function loadFurniture() {
    const draco = new DRACOLoader().setDecoderPath(decoderPath);
    try {
      const { scene: file } = await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL("../modelo/muebles.glb", import.meta.url).href);
      const shapes = new Map();
      let sets;
      file.traverse(o => {
        if (o.userData.sets) sets = JSON.parse(o.userData.sets);
        const id = o.isMesh && Number(/^mueble_(\d+)_/.exec(o.name)?.[1]);
        if (o.isMesh) shapes.set(id, [...(shapes.get(id) ?? []), o]);
      });
      // glTF is Y up and Revit Z up: turn each placement the same way the shapes were.
      const turn = new THREE.Matrix4().makeRotationX(-Math.PI / 2), back = turn.clone().invert();
      for (const [name, places] of Object.entries(sets)) {
        const group = new THREE.Group(), byFinish = new Map(), color = new THREE.Color();
        // The last three numbers of each place are the light that reaches it.
        for (const [id, ...m] of places) for (const { geometry, material } of shapes.get(id)) {
          const finish = material.name.replace("Revit ", "");
          if (!byFinish.has(finish)) byFinish.set(finish, { material, items: [] });
          byFinish.get(finish).items.push([geometry, m]);
        }
        for (const [finish, { material, items }] of byFinish) {
          if (!material.userData.finish) {
            if (finish === "vidrio") Object.assign(material, { transparent: true, opacity: 0.38, depthWrite: false });
            dress(material, finish, { lit: "copy", box: true });
            material.userData.finish = finish;
          }
          const once = [...new Set(items.map(([geometry]) => geometry))], total = count => once.reduce((sum, geometry) => sum + count(geometry), 0);
          const copies = new THREE.BatchedMesh(items.length, total(g => g.attributes.position.count), total(g => g.index.count), material);
          const ids = new Map(once.map(geometry => [geometry, copies.addGeometry(geometry)])), spots = [];
          for (const [geometry, m] of items) {
            const i = copies.addInstance(ids.get(geometry)), place = new THREE.Matrix4().set(...m.slice(0, 12), 0, 0, 0, 1).premultiply(turn).multiply(back);
            copies.setMatrixAt(i, place);
            copies.setColorAt(i, color.setRGB(...m.slice(12)));
            geometry.boundingSphere ?? geometry.computeBoundingSphere();
            spots.push(geometry.boundingSphere.center.clone().applyMatrix4(place), geometry.boundingSphere.radius);
          }
          copies.sortObjects = false;copies.receiveShadow = true;
          copies.userData = { whole: material, spots };
          // Floor plans cut the furniture together with the walls, so nothing stands above them.
          if (name.startsWith("prototipo_")) inFront(copies);
          else { copies.userData.cut = copies.material = clipped(material); if (name === "1") copies.renderOrder = -4; }   // before the ground lid
          group.add(copies);
        }
        group.visible = false;
        named.get("edificio").add(group);
        furnitureSets.set(name, group);
      }
      for (const [name, group] of furnitureSets) group.visible = name === furnished;
      if (touring.value) tourFurniture();
      queueDraw();
    } catch (error) {
      console.warn("Furniture not loaded", error);
      furniture = undefined;      // the next visit tries again
    } finally {
      draco.dispose();
    }
  }
  function showFurniture(set) {
    if (set === furnished && furniture) return;
    furnished = set;
    if (set) furniture ??= loadFurniture();
    for (const [name, group] of furnitureSets) group.visible = name === set;
    queueDraw();
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  // Keep centimetre-scale paving and markings distinct even in the aerial views.
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const fullRatio = Math.min(devicePixelRatio, 1.6);
  let pixelRatio = fullRatio, frameTime = 16;
  gl.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  scene.add(wash);
  const sky = new THREE.HemisphereLight(0xffffff, 0xabb4c1, 1.5);
  // Sun-study sky tones: day (the default look), dawn/dusk glow and night.
  const daySky = new THREE.Color(0xffffff), dayGround = new THREE.Color(0xabb4c1), dawnSky = new THREE.Color(0xf3c08f), nightSky = new THREE.Color(0x1b2740), moonlight = new THREE.Color(0x8ea3d4), nightGround = new THREE.Color(0x4a587c);
  scene.add(sky);
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(-100, 200, 115);
  scene.add(key);

  // Light baked in Blender: rooms, dwellings and the ground around the building (modelo/revit/build.py).
  const baked = Promise.all(["luz", "luz-viviendas", "luz-suelo"].map(name => loadLight(new URL("../modelo/" + name + ".webp", import.meta.url).href)));
  const decoder = new DRACOLoader().setDecoderPath(decoderPath);
  let model;
  try {
    ({ scene: model } = await new GLTFLoader().setDRACOLoader(decoder).loadAsync(new URL("../modelo/maqueta.glb", import.meta.url).href,event=>{
      if (event.total) document.documentElement.style.setProperty("--load", .9 * event.loaded / event.total);
      if(caption)caption.textContent=event.lengthComputable && event.total
        ? "Cargando maqueta · "+Math.round(100*event.loaded/event.total)+"%"
        : "Cargando maqueta · "+Math.round(event.loaded/1024)+" KB";
    }));
  } finally {
    decoder.dispose();
  }
  scene.add(model);
  model.updateMatrixWorld(true);
  const [roomLight, dwellingLight, groundLight] = await baked, groundReach = 88;
  // The tour opens the terrain over the building's footprint, so the rooms below it are free.
  const touring = { value: 0 }, footprintMap = document.createElement("canvas");
  footprintMap.width = footprintMap.height = 2048;
  {
    const ink = footprintMap.getContext("2d"), place = v => (v / (2 * groundReach) + .5) * 2048;
    ink.fillStyle = "#fff";
    for (const rings of JSON.parse(model.getObjectByName("edificio").userData.outline)) {
      ink.beginPath();
      for (const ring of rings) { ring.forEach(([x, z], i) => ink[i ? "lineTo" : "moveTo"](place(x), place(z))); ink.closePath(); }
      ink.fill("evenodd");
    }
  }
  const dress = makeFinisher(gl, { environment: skyReflection(gl, key.position), hole: Object.assign(new THREE.CanvasTexture(footprintMap), { flipY: false }), size: innerWidth < 760 ? 512 : 1024 });
  const onGround = { lit: "ground", map: groundLight, reach: groundReach, open: touring };

  const named = new Map();
  const renderables = [];
  model.traverse(object => {
    if (object.name && !named.has(object.name)) named.set(object.name, object);
    if (!object.isMesh && !object.isLine && !object.isPoints) return;
    const names = new Set();
    // A Revit piece can belong to several groups at once (a dwelling wall is also a fire wall), so those names travel as tags.
    for (let node = object; node; node = node.parent) for (const name of [...(node.userData.tags ?? []), node.name]) names.add(name);
    const role = hasAny(names, markNames) ? "mark" : hasAny(names, surfaceNames) ? "surface" : "solid";
    renderables.push({ object, names, role, sourceMaterial: object.material, sourceGeometry: object.geometry });
  });

  const bounds = name => {
    const box = renderables.reduce((box, { object, names }) => !name || names.has(name) ? box.expandByObject(object) : box, new THREE.Box3());
    // Groups built in this file (the fauna) are not model pieces: they are only in `named`.
    return box.isEmpty() && named.has(name) ? box.setFromObject(named.get(name)) : box;
  };
  const siteBounds = bounds("terreno");
  const roofTop = bounds("edificio").max.y + 4;
  const modelSize = bounds().getSize(new THREE.Vector3()).length();
  const floorGap = bounds("edificio").getSize(new THREE.Vector3()).y * 0.58;
  const floors = levels.flatMap((name, step) => {
    const node = named.get(name);
    if (!node) return [];
    const delta = node.parent.worldToLocal(new THREE.Vector3(0, floorGap * step, 0))
      .sub(node.parent.worldToLocal(new THREE.Vector3()));
    return [{ node, origin: node.position.clone(), delta }];
  });
  const topo = sections.find(s=>s.profiles);
  const relief=named.get("estudio_relieve");
  const reliefSurface=named.get("superficie_interpolada");
  const reliefMargin=named.get("margen_sin_cota");
  const exteriorParts = ["jardin", "estacionamiento"];
  // All site layers use the same local XZ coordinates. Split spanning faces at
  // the survey triangles before applying height: lifting just the endpoints
  // would leave the long grid lines and parking aisles bridging the slopes.
  function triangles(geometry, visit) {
    const {index, attributes:{position}} = geometry;
    const point = i => new THREE.Vector3().fromBufferAttribute(position,index ? index.getX(i) : i);
    for (let i=0; i<(index?.count ?? position.count); i+=3) visit(point(i),point(i+1),point(i+2));
  }
  const facets = [];
  function addFacet(target,a,b,c) {
    const plane = new THREE.Plane().setFromCoplanarPoints(a,b,c);
    if (Math.abs(plane.normal.y)<1e-6) return;
    const vertices = plane.normal.y>0 ? [a,c,b] : [a,b,c];
    const edges = vertices.map((p,i)=>{
      const q=vertices[(i+1)%3];
      return v=>(q.x-p.x)*(v.z-p.z)-(q.z-p.z)*(v.x-p.x);
    });
    const height = p => -(plane.constant + plane.normal.x*p.x + plane.normal.z*p.z)/plane.normal.y;
    target.push({box:new THREE.Box3().setFromPoints(vertices),edges,height});
  }
  for (const surface of [reliefSurface, reliefMargin]) {
    triangles(surface.geometry,(a,b,c)=>addFacet(facets,a,b,c));
  }
  function drape(geometry, faces=facets) {
    const out=[];
    triangles(geometry,(a,b,c)=>{
      const minX=Math.min(a.x,b.x,c.x), maxX=Math.max(a.x,b.x,c.x);
      const minZ=Math.min(a.z,b.z,c.z), maxZ=Math.max(a.z,b.z,c.z);
      for (const {box,edges,height} of faces) {
        if (minX>box.max.x || maxX<box.min.x || minZ>box.max.z || maxZ<box.min.z) continue;
        let polygon=[a,b,c];
        for (const distance of edges) {
          const clipped=[];
          let p=polygon.at(-1), d=distance(p);
          for (const q of polygon) {
            const e=distance(q);
            if ((d<0)!==(e<0)) clipped.push(p.clone().lerp(q,d/(d-e)));
            if (e>=0) clipped.push(q);
            p=q; d=e;
          }
          polygon=clipped;
          if (polygon.length<3) break;
        }
        for (let i=2;i<polygon.length;i++) {
          for (const p of [polygon[0],polygon[i-1],polygon[i]]) out.push(p.x,p.y+height(p),p.z);
        }
      }
    });
    const result=new THREE.BufferGeometry();
    result.setAttribute("position",new THREE.Float32BufferAttribute(out,3));
    result.computeVertexNormals();
    return result;
  }
  // Lawns, asphalt and walks take their finish from the colour they are drawn with.
  const paving = new Map([[0x6fa653, "pasto"], [0x86ad66, "pasto"], [0x3b4045, "asfalto"], [0xa9afb4, "concreto"], [0xbfc3c5, "concreto"], [0x427aa8, "asfalto"]]);
  function pave(o, options) {
    const finish = o.isMesh && !o.isInstancedMesh && o.material.isMeshStandardMaterial && !o.material.vertexColors && paving.get(o.material.color.getHex());
    if (!finish) return;
    dress(o.material, finish, options);
    o.receiveShadow = true;
  }
  const yard = dress(new THREE.MeshStandardMaterial({ color: 0xc9c4b8, side: THREE.DoubleSide }), "concreto", onGround);
  const siteMarks=["poligono","reticula","trazos_reguladores","centroide","ruta_accesible"];
  // Line sets that a section can draw stroke by stroke: one ribbon (two triangles) after another, each from end to end.
  const sketchMarks=["reticula","trazos_reguladores"];
  function drapeStrokes(geometry) {
    const corners=[], out=[];
    triangles(geometry,(...face)=>corners.push(...face));
    for (let i=0;i<corners.length;i+=6) {
      const ribbon=corners.slice(i,i+6);
      const along=ribbon.slice(0,3).map((p,k)=>ribbon[(k+1)%3].clone().sub(p)).sort((p,q)=>q.lengthSq()-p.lengthSq())[0];
      const p=drape(new THREE.BufferGeometry().setFromPoints(ribbon)).attributes.position.array, faces=[];
      for (let k=0;k<p.length;k+=9) faces.push([(p[k]+p[k+3]+p[k+6])*along.x+(p[k+2]+p[k+5]+p[k+8])*along.z,p.subarray(k,k+9)]);
      for (const [,face] of faces.sort((a,b)=>a[0]-b[0])) out.push(...face);
    }
    const result=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(out,3));
    result.computeVertexNormals();
    return result;
  }
  for (const part of ["Teak","Metal","Stone"]) placeTables(named.get("jardin_"+part).geometry, part==="Stone" ? .2 : 0);
  for (const part of renderables) {
    if (hasAny(part.names,siteMarks) || hasAny(part.names,exteriorParts)) {
      part.draped=(hasAny(part.names,sketchMarks) ? drapeStrokes : drape)(part.sourceGeometry);
      part.object.geometry=part.draped;
      // Keep the property line above the raised sidewalks.
      if(part.names.has("poligono"))part.object.position.y+=.1;
    }
  }
  // Use the actual upper edges of the relief plinth, including the intermediate
  // contour intersections. The outer ground is illustrative, not survey data.
  const plinth=named.get("base_del_relieve").geometry;
  const rim=[], neighbors=new Map();
  const plinthBounds=new THREE.Box3().setFromBufferAttribute(plinth.attributes.position);
  triangles(plinth,(a,b,c)=>{
    const top=[a,b,c].filter(p=>p.y>plinthBounds.min.y+.01);
    if(top.length!==2)return;
    for(const [p,q] of [top,top.slice().reverse()]){
      const key=p.toArray().join();
      if(!neighbors.has(key))neighbors.set(key,[]);
      neighbors.get(key).push(q);
    }
  });
  let cursor=neighbors.values().next().value[0];
  while(rim.length<neighbors.size){
    const previous=rim.at(-1);
    rim.push(cursor);
    const [left,right]=neighbors.get(cursor.toArray().join());
    cursor=previous && left.equals(previous) ? right : left;
  }
  if(rim.reduce((sum,p,i)=>sum+p.x*rim[(i+1)%rim.length].z-p.z*rim[(i+1)%rim.length].x,0)<0)rim.reverse();

  // Carry the rim heights outwards well past the modeled blocks.
  const positions=[],colors=[],surroundings=[];
  const curbColor=new THREE.Color(0xe5ebf0), flatColor=new THREE.Color(1.08,1.08,1.08);
  for(const corners of extendRim(rim.map(p=>p.toArray()),[0,2,6,15,35,70,130,250,modelSize])){
    addFacet(surroundings,...corners.map(({p})=>new THREE.Vector3(...p)));
    for(const {p:[x,y,z],distance} of corners){
      const color=curbColor.clone().lerp(flatColor,THREE.MathUtils.smoothstep(distance,0,15));
      // The drawn ground sits just under the blocks, whose tops are 0.1 m below the street lines; the plinth closes the gap at the rim.
      positions.push(x,y-.13,z);
      colors.push(color.r,color.g,color.b);
    }
  }
  const transitionGeometry=new THREE.BufferGeometry();
  transitionGeometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  transitionGeometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  transitionGeometry.computeVertexNormals();
  const transition=new THREE.Mesh(transitionGeometry,haze(new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide})));
  transition.name="site_surroundings";
  transition.receiveShadow=true;
  relief.parent.add(transition);

  const districtFacets=[...facets,...surroundings];
  for(const part of renderables){
    if(part.names.has("calles") || part.object===named.get("contexto")){
      part.sourceGeometry=drape(part.sourceGeometry,districtFacets);
      part.object.geometry=part.sourceGeometry;
    }
  }
  const toLocal=relief.parent.matrixWorld.clone().invert();
  const groundHeight=p=>districtFacets.find(f=>f.edges.every(test=>test(p)>=-1e-6))?.height(p) ?? 0;
  const streetHeight=world=>{const p=world.clone().applyMatrix4(toLocal);return groundHeight(p)+streetLift(p);};
  settleHouses(renderables.filter(r=>r.names.has("barrio_viviendas")).map(r=>r.sourceGeometry),groundHeight);
  // Separate Draco meshes can disagree by millimetres along the boundary.
  // Snap the fence to the rim instead of sampling through that narrow seam.
  const border=rim.map((p,i)=>new THREE.Line3(p,rim[(i+1)%rim.length]));
  function accessHeight(p){
    const closest=new THREE.Vector3();
    for(const line of border){
      const {start,end}=line, dx=end.x-start.x, dz=end.z-start.z;
      const t=((p.x-start.x)*dx+(p.z-start.z)*dz)/(dx*dx+dz*dz);
      line.at(THREE.MathUtils.clamp(t,0,1),closest);
      if(Math.hypot(p.x-closest.x,p.z-closest.z)<.08)return closest.y;
    }
    return groundHeight(p);
  }
  const access=makeAccess(accessHeight,geometry=>drape(geometry,districtFacets));
  relief.parent.add(access.group);
  const grass=makeGrass(drape);
  relief.parent.add(grass);
  for (const [root, options] of [[grass, onGround], [access.group, onGround]]) root.traverse(o => pave(o, options));
  // The terrain rises above some ground floors. The ground storey is drawn first, then this invisible lid over its footprint keeps the terrain out.
  const storeyShapes=JSON.parse(named.get("edificio").userData.outline).map(rings=>{
    const [shape,...holes]=rings.map(ring=>new THREE.Shape(ring.map(p=>new THREE.Vector2(...p))));
    shape.holes=holes;return shape;
  });
  const groundLid=new THREE.Mesh(drape(new THREE.ShapeGeometry(storeyShapes).rotateX(Math.PI/2).translate(0,.06,0)),new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide}));
  groundLid.renderOrder=-3;relief.parent.add(groundLid);
  const groundStorey=renderables.filter(r=>r.names.has("nivel_1"));
  for(const {object} of groundStorey)object.renderOrder=-4;
  // Garden and parking share one cutting plane, so they can appear from north to south as if plotted.
  const sweep=new THREE.Plane(new THREE.Vector3(0,0,-1),1e6);gl.localClippingEnabled=true;
  for(const r of renderables)if(hasAny(r.names,exteriorParts))r.sourceMaterial.clippingPlanes=[sweep];
  for(const part of [grass,access.group])part.traverse(o=>{if(o.material)o.material.clippingPlanes=[sweep];});
  let reliefPlan;
  // Project the plan onto the contour study so it follows either vertical scale.
  function createReliefPlan() {
    const faces = [];
    // All three layers share the site_reference frame, in metres.
    const top = new THREE.Box3().setFromBufferAttribute(named.get("terreno").geometry.attributes.position);
    top.expandByScalar(1);
    for (const {object, names, sourceGeometry, sourceMaterial} of renderables) {
      if (!hasAny(names, exteriorParts)) continue;
      const {index, attributes: {position: p}} = sourceGeometry;
      const color = sourceMaterial.color.getStyle();
      for (let i = 0; i < (index?.count ?? p.count); i += 3) {
        const ids = [i, i+1, i+2].map(j => index ? index.getX(j) : j);
        const [a,b,c] = ids;
        if (p.getY(a) !== p.getY(b) || p.getY(a) !== p.getY(c)) continue;
        const points = ids.map(j => new THREE.Vector3().fromBufferAttribute(p,j));
        faces.push({rings:[points], color, height:p.getY(a)});
      }
    }
    const size = top.getSize(new THREE.Vector3());
    // About 28 pixels per metre, so the plan stays sharp close up and at a low angle.
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    canvas.width = Math.min(4096, gl.capabilities.maxTextureSize);canvas.height = Math.round(canvas.width * size.z / size.x);
    const u = x => (x-top.min.x)/size.x, v = z => (z-top.min.z)/size.z;
    for (const {rings,color} of faces.concat(groundPlan).sort((a,b)=>a.height-b.height)) {
      ctx.fillStyle = ctx.strokeStyle = new THREE.Color(color).getStyle();
      ctx.beginPath();
      for (const points of rings) {
        points.forEach((p,i) => ctx[i ? "lineTo" : "moveTo"](u(p.x)*canvas.width, v(p.z)*canvas.height));
        ctx.closePath();
      }
      ctx.fill("evenodd");
      ctx.stroke();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = gl.capabilities.getMaxAnisotropy();
    const material = new THREE.MeshBasicMaterial({
      map, transparent:true, opacity:.83, depthWrite:false, side:THREE.DoubleSide,
      polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1,
    });
    const plan = new THREE.Group();
    for (const surface of [reliefSurface, reliefMargin]) {
      const geometry = surface.geometry.clone(), p = geometry.attributes.position;
      const uv = [];
      for (let i=0; i<p.count; i++) uv.push(u(p.getX(i)), 1-v(p.getZ(i)));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv,2));
      plan.add(new THREE.Mesh(geometry,material));
    }
    relief.add(plan);
    return plan;
  }
  // Mesh-space Y is always metres; exaggeration only scales the study parent.
  function terrainMaterial(side) {
    const mat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,side:THREE.DoubleSide});
    mat.customProgramCacheKey=()=>side?"relief-ruler":"relief-height";
    mat.onBeforeCompile=shader=>{
      shader.vertexShader="varying float terrainHeight;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>","#include <begin_vertex>\n terrainHeight=position.y;");
      const ramp=side
        ? "vec3 tint=mix(vec3(.46,.54,.55),vec3(.20,.31,.33),depth); float edge=abs(fract(terrainHeight+.5)-.5); float width=max(fwidth(terrainHeight),.012); tint*=mix(.54,1.,smoothstep(.01,.01+width,edge));"
        : "vec3 tint=mix(vec3(.76,.83,.62),vec3(.15,.44,.49),depth);";
      shader.fragmentShader="varying float terrainHeight;\n"+shader.fragmentShader.replace(
        "#include <color_fragment>","#include <color_fragment>\n float depth=clamp(-terrainHeight/5.,0.,1.); "+ramp+" diffuseColor.rgb*=tint;");
    };
    return mat;
  }
  const reliefMats={superficie_interpolada:terrainMaterial(false),base_del_relieve:terrainMaterial(true),
    margen_sin_cota:new THREE.MeshStandardMaterial({color:0xc6c8c8,roughness:1,side:THREE.DoubleSide})};
  let verticalScale=1, inspected=null;
  const heightPin=document.createElement("span");heightPin.className="height-pin";heightPin.hidden=true;document.body.append(heightPin);
  const cuts = (topo?.profiles || []).flatMap((profile,i)=>{
    const object=named.get(profile.node);
    if(!object)return [];
    const box=new THREE.Box3().setFromObject(object);
    const anchor=box.getCenter(new THREE.Vector3());
    // Label the two axes away from their intersection.
    if(i===0)anchor.z=THREE.MathUtils.lerp(box.min.z,box.max.z,.20);
    else anchor.x=THREE.MathUtils.lerp(box.min.x,box.max.x,.79);
    // Anchor the label to an actual vertex of the draped section.
    const goal=anchor.clone(), vertex=new THREE.Vector3();let closest=Infinity;
    object.traverse(o=>{
      const pos=o.geometry?.attributes.position;if(!pos)return;
      for(let j=0;j<pos.count;j++){
        vertex.fromBufferAttribute(pos,j).applyMatrix4(o.matrixWorld);
        const d=(vertex.x-goal.x)**2+(vertex.z-goal.z)**2;
        if(d<closest){closest=d;anchor.copy(vertex);}
      }
    });
    const button=document.createElement("button");button.type="button";button.className="cut-pin";button.hidden=true;
    button.textContent=profile.label;button.style.setProperty("--choice-color",profile.color);button.setAttribute("aria-label","Ver corte "+profile.label);
    button.onclick=()=>selectCut(profile.node);document.body.append(button);
    return [{...profile,object,anchor,button}];
  });
  const centroidPin=document.createElement("span");centroidPin.className="centroid-pin";centroidPin.textContent="Centroide";centroidPin.hidden=true;document.body.append(centroidPin);
  const centroidAnchor=named.has("centroide") ? bounds("centroide").getCenter(new THREE.Vector3()) : null;
  const contourLabels=[];
  named.get("curvas_nivel")?.traverse(object=>{
    const elevation=object.userData.relative_elevation_m;
    const vertices=object.geometry?.getAttribute("position");
    if(!vertices || !Number.isFinite(elevation))return;
    const label=document.createElement("span");label.className="contour-label";label.hidden=true;
    label.textContent=(elevation<0?"−"+Math.abs(elevation):"0")+" m";
    const box=new THREE.Box3().setFromObject(object), targetZ=THREE.MathUtils.lerp(box.min.z,box.max.z,.69);
    let anchor,nearest=Infinity;
    for(let i=0;i<vertices.count;i++){
      const vertex=new THREE.Vector3().fromBufferAttribute(vertices,i).applyMatrix4(object.matrixWorld);
      const delta=Math.abs(vertex.z-targetZ);if(delta<nearest){nearest=delta;anchor=vertex;}
    }
    document.body.append(label);contourLabels.push({label,anchor,elevation});
  });
  const projected=new THREE.Vector3();
  function placePin(pin,anchor,show,scale=1){
    if(!show || !anchor){pin.hidden=true;return;}
    projected.copy(anchor);projected.y*=scale;projected.project(camera);
    pin.hidden=Math.abs(projected.x)>1 || Math.abs(projected.y)>1 || Math.abs(projected.z)>1;
    if(!pin.hidden){pin.style.left=(projected.x+1)*viewport.width/2+"px";pin.style.top=(1-projected.y)*viewport.height/2+"px";}
  }
  // Inside the free stage the pin sits on its anchor; otherwise it is clamped to the stage border, pointing towards the anchor.
  const viewSpace=new THREE.Vector3();
  function placePhoto(pin,anchor,show){
    pin.hidden=!show;if(!show)return;
    const behind=viewSpace.copy(anchor).applyMatrix4(camera.matrixWorldInverse).z>0;
    projected.copy(anchor).project(camera);
    const x=(projected.x+1)*viewport.width/2, y=(1-projected.y)*viewport.height/2, {left,right,top,bottom}=stage;
    // The bubble rises about 100 px above its spot, so the spot must sit that far below the top.
    const edge=behind || x<left || x>right || y<top+100 || y>bottom;
    pin.classList.toggle("is-edge",edge);
    if(!edge){pin.style.left=x+"px";pin.style.top=y+"px";pin.style.translate="";return;}
    const cx=(left+right)/2, cy=(top+bottom)/2, flip=behind?-1:1, dx=flip*(x-cx), dy=flip*(y-cy);
    const k=Math.min((right-left)/2/Math.abs(dx),(bottom-top)/2/Math.abs(dy)), heading=Math.atan2(dy,dx);
    pin.style.left=cx+dx*k+"px";pin.style.top=cy+dy*k+"px";
    pin.style.translate=(-50-50*Math.cos(heading))+"% "+(-50-50*Math.sin(heading))+"%";
    pin.style.setProperty("--heading",heading+"rad");
  }
  function selectCut(node){
    document.querySelector("#poligonal .study-choices button[data-node='"+node+"']")?.click();
  }
  const available = Object.entries(categories).filter(([name]) => renderables.some(({ names }) => names.has(name)));
  if (isolate) isolate.replaceChildren(new Option("Toda la maqueta", ""), ...available.map(([name, label]) => new Option(label, name)));
  const picks = new Map(renderables.flatMap(({ object, names }) => {
    const category = [...names].find(name => Object.hasOwn(categories, name));
    return category ? [[object, category]] : [];
  }));

  const styles = new Map(), groupNames = new Set([...zoneNames, ...spanningParts]);
  let pointsAtGroup = false;
  function haze(material) {
    // Site-relative haze stays at the edge of the neighbourhood as the camera orbits.
    material.onBeforeCompile = shader => {
      shader.uniforms.districtOrigin = { value: new THREE.Vector2(center.x, center.z) };
      shader.uniforms.districtSpan = { value: span };
      shader.uniforms.districtSky = { value: scene.background };
      shader.vertexShader = "varying vec2 districtXZ;\n" + shader.vertexShader.replace(
        "#include <project_vertex>", `#include <project_vertex>
          vec4 districtAt = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            districtAt = instanceMatrix * districtAt;
          #endif
          districtXZ = (modelMatrix * districtAt).xz;`);
      shader.fragmentShader = "varying vec2 districtXZ; uniform vec2 districtOrigin; uniform float districtSpan; uniform vec3 districtSky;\n" + shader.fragmentShader.replace(
        "#include <colorspace_fragment>", `#include <colorspace_fragment>
          vec2 radial = abs(districtXZ - districtOrigin) / districtSpan;
          float edge = max(max(radial.x, radial.y), length(radial) * 0.82);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(districtSky, 1.0)).rgb, smoothstep(0.56, 1.21, edge));`);
    };
    material.customProgramCacheKey = () => "district-edge";
    return material;
  }
  function materialFor(object, role, highlighted, district, sourceMaterial, ink) {
    const type = object.isMesh ? "mesh" : object.isLine ? "line" : "points";
    const leaf = /^(?:Site foliage|District (?:foliage|crown))$/.test(sourceMaterial?.name);
    const revit = sourceMaterial?.name.startsWith("Revit "), glass = sourceMaterial?.name === "Revit vidrio";
    // Revit finishes show as modeled, except when a section points at one group of pieces (stairs, fire walls, zones).
    const original = role !== "ghost" && (leaf || (revit ? !(highlighted && pointsAtGroup) : !highlighted && sourceMaterial?.name.startsWith("District ")));
    const color = ink ?? (original ? sourceMaterial.color.getHex() : palette[role][Number(highlighted)]);
    const opacity = ink ? 1 : role === "ghost" ? (revit ? 0.035 : 0.13) : glass ? 0.38 : 1;
    // Revit finishes carry baked light: in the light map (they have texture coordinates) or in their vertices.
    const finish = revit && original && type === "mesh" && ink == null && sourceMaterial.name.replace("Revit ", ""), has = object.geometry.attributes;
    const lit = !finish || glass ? undefined : has.uv ? (object.name.startsWith("prototipo_") ? "dwelling" : "map") : has.color ? "vertex" : undefined;
    const key = `${type}:${color}:${opacity}:${district}:${revit}:${finish}:${lit}`;
    if (!styles.has(key)) {
      const transparent = opacity < 1;
      const props = { color, transparent, opacity, depthWrite: !transparent };
      const material = type === "mesh"
        ? new THREE.MeshStandardMaterial({ ...props, side: THREE.DoubleSide, roughness: glass ? 0.06 : 0.95, flatShading: Boolean(revit) && !finish, forceSinglePass: transparent })
        : type === "line" ? new THREE.LineBasicMaterial(props) : new THREE.PointsMaterial(props);
      if (district) haze(material);
      if (finish) dress(material, finish, { lit: lit === "dwelling" ? "map" : lit, map: lit === "dwelling" ? dwellingLight : roomLight });
      styles.set(key, material);
    }
    return styles.get(key);
  }

  // Equinox, local solar time. Three world axes: +X east, +Y up, -Z north.
  const latitude = THREE.MathUtils.degToRad(19.31047);
  const center = siteBounds.getCenter(new THREE.Vector3());
  const span = Math.max(siteBounds.max.x-siteBounds.min.x, siteBounds.max.z-siteBounds.min.z);
  const solar = new THREE.Group(); scene.add(solar);
  const streets = makeStreets(geometry=>drape(geometry,districtFacets),haze);
  streets.traverse(o=>{o.receiveShadow=true;pave(o,{glow:1});});relief.parent.add(streets);
  const sunDirection = hour => {
    const h = (hour-12)*Math.PI/12;
    return new THREE.Vector3(-Math.sin(h), Math.cos(latitude)*Math.cos(h), Math.sin(latitude)*Math.cos(h));
  };
  const markerAt = hour => sunDirection(hour).multiplyScalar(span*.49).add(center);
  const orbitLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
    Array.from({length:97},(_,i)=>markerAt(6+i/8))), new THREE.LineBasicMaterial({color:0xe4af52}));
  const solarMarker = new THREE.Mesh(new THREE.SphereGeometry(span*.032,24,16),new THREE.MeshBasicMaterial({color:0xffaf23}));
  solar.add(orbitLine,solarMarker);
  const wind = [];
  // Two flows from the client's arrows, nearly north-south (N from slightly east, S from slightly west), converge on the centroid.
  // Each streamline is cut where it first meets the massing and fades out towards that point; dashes travel along it.
  const windTarget=centroidAnchor ?? center, massing=renderables.filter(r=>r.object.isMesh && (r.names.has("contexto") || /^nivel_\d_(muro|ladrillo)$/.test(r.object.name))).map(r=>r.object);
  const windRay=new THREE.Raycaster(), windMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{time:{value:0},color:{value:new THREE.Color(0x2b7fb8)}},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv;
      void main(){
        vUv=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv; uniform float time; uniform vec3 color; uniform float phase, len;
      void main(){
        #include <logdepthbuf_fragment>
        float u=vUv.x, fade=smoothstep(0.,.12,u)*(1.-smoothstep(.62,1.,u));
        float dash=pow(fract(u*len/14.-time+phase),4.); gl_FragColor=vec4(color,fade*(.16+.84*dash)); }`});
  for(let i=0;i<14;i++){
    const north=i<7, k=i%7, from=new THREE.Vector3(north?.1:-.1,0,north?-.5:.5).multiplyScalar(span), dir=from.clone().normalize();
    const side=new THREE.Vector3(-dir.z,0,dir.x).multiplyScalar((k-3)*span*.035), height=siteBounds.max.y+6+2.5*(k%4);
    const to=dir.clone().multiplyScalar(span*.03).addScaledVector(side,.15);
    from.add(side);
    const curve=new THREE.CatmullRomCurve3([0,.25,.5,.75,1].map(t=>from.clone().lerp(to,t).add(windTarget)
      .addScaledVector(side,Math.sin(t*Math.PI*2+i*.7)*.25).setY(height+1.5*Math.sin(t*Math.PI))));
    let points=curve.getPoints(80);
    for(let p=1;p<points.length;p++){
      const step=points[p].clone().sub(points[p-1]);windRay.set(points[p-1],step.clone().normalize());windRay.far=step.length();
      const hit=windRay.intersectObjects(massing,false)[0];
      if(hit){points=[...points.slice(0,p),hit.point];break;}
    }
    if(points.length<4)continue;
    const kept=new THREE.CatmullRomCurve3(points), length=kept.getLength();
    const material=windMaterial.clone();material.uniforms.time=windMaterial.uniforms.time;material.uniforms.phase={value:i*.37};material.uniforms.len={value:length};
    const tube=new THREE.Mesh(new THREE.TubeGeometry(kept,Math.max(8,Math.round(length/1.5)),span*.003,5),material);tube.renderOrder=2;
    solar.add(tube);wind.push(tube);
  }
  // Night lighting of the sun study: glowing windows with the light they throw on the ground outside, and lamps in the garden and the parking.
  const nightLights=new THREE.Group(), glassParts=renderables.filter(r=>r.sourceMaterial?.name==="Revit vidrio" && r.names.has("edificio"));
  nightLights.visible=false;scene.add(nightLights);
  let lightUp=()=>{};
  let nw,ne;
  (named.get("terreno") ?? model).traverse(o=>{
    const pos=o.geometry?.attributes.position;if(!pos)return;
    for(let i=0;i<pos.count;i++){
      const v=new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);
      if(!nw || v.x+v.z<nw.x+nw.z)nw=v;
      if(!ne || v.x-v.z>ne.x-ne.z)ne=v;
    }
  });
  const east=ne.clone().sub(nw).setY(0).normalize(), south=new THREE.Vector3(-east.z,0,east.x);
  const at=([a,b])=>nw.clone().addScaledVector(east,a).addScaledVector(south,b).setY(siteBounds.max.y+.06);
  // The emblem, wings and planting plan share the surveyed plot axes, in metres.
  const toParcel=nw.clone().applyMatrix4(toLocal);
  const trace=new THREE.Group();trace.visible=false;scene.add(trace);
  let scrubProgress=0, updateScrub=()=>{};
  const growTrace=(mesh,value)=>mesh.geometry.setDrawRange(0,Math.floor(THREE.MathUtils.clamp(value,0,1)*mesh.geometry.attributes.position.count/6)*6);
  const logo=sections.find(s=>s.logo)?.logo, {footprint,wings}=sections.find(s=>s.footprint) ?? {};
  const gardenState=sections.find(s=>s.garden);
  const traceLift=bounds("poligono").max.y+.3, half=span*.0035, toWorld=p=>at(p).setY(traceLift);
  // Thick strokes are short overlapping pieces (about 1 m), so they grow smoothly and close their corners.
  function stroke(paths,width,closed){
    const out=[], d=new THREE.Vector3(), n=new THREE.Vector3(), y=traceLift;
    for(const path of paths){
      const pts=path.map(toWorld);
      for(let i=0;i<(closed?pts.length:pts.length-1);i++){
        const a=pts[i], b=pts[(i+1)%pts.length], steps=Math.max(1,Math.ceil(a.distanceTo(b)));
        d.subVectors(b,a).normalize().multiplyScalar(width);n.set(-d.z,0,d.x);
        for(let k=0;k<steps;k++){
          const p=a.clone().lerp(b,k/steps).sub(d), q=a.clone().lerp(b,(k+1)/steps).add(d);
          out.push(p.x+n.x,y,p.z+n.z,p.x-n.x,y,p.z-n.z,q.x+n.x,y,q.z+n.z,q.x+n.x,y,q.z+n.z,p.x-n.x,y,p.z-n.z,q.x-n.x,y,q.z-n.z);
        }
      }
    }
    return new THREE.BufferAttribute(new Float32Array(out),3);
  }
  const strokeMesh=(color,opacity=1)=>{
    const mesh=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,depthTest:false,depthWrite:false,transparent:true,opacity}));
    mesh.renderOrder=4;mesh.frustumCulled=false;trace.add(mesh);return mesh;
  };
  // Evenodd paths (the logo) let three.js find the holes; separate solids (the two blocks) each get their own shape, since
  // toShapes would turn a block wound the other way into a hole of its neighbour.
  const pathShapes=loops=>{const shape=new THREE.ShapePath();for(const loop of loops){const [first,...rest]=loop.map(toWorld);shape.moveTo(first.x,first.z);rest.forEach(v=>shape.lineTo(v.x,v.z));}return shape.toShapes(false);};
  const solidShapes=loops=>loops.map(loop=>new THREE.Shape(loop.map(toWorld).map(v=>new THREE.Vector2(v.x,v.z))));
  const fillMesh=(shapes,color)=>{
    const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shapes).rotateX(Math.PI/2),new THREE.MeshBasicMaterial({color,transparent:true,opacity:0,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));
    mesh.position.y=traceLift;mesh.renderOrder=3;trace.add(mesh);return mesh;
  };
  const traceParts={};
  if(logo && footprint){
    const corners=footprint.flat(), a=corners.map(p=>p[0]), b=corners.map(p=>p[1]);
    const mid=[(Math.min(...a)+Math.max(...a))/2,(Math.min(...b)+Math.max(...b))/2], s=(Math.max(...b)-Math.min(...b))*.92/193.5;
    // Logo units (y down, 193.5 wide) turned a quarter clockwise so the logo runs north-south over the building.
    const logoLoops=logo.split("M").filter(Boolean).map(loop=>{
      const n=loop.replace("Z","").trim().split(/\s+/).map(Number);
      return Array.from({length:n.length/2},(_,i)=>[mid[0]-(n[2*i+1]-55.25)*s,mid[1]+(n[2*i]-103.75)*s]);
    });
    traceParts.logo=strokeMesh(0x003778);traceParts.logo.geometry.setAttribute("position",stroke(logoLoops,half,true));
    traceParts.logoFill=fillMesh(pathShapes(logoLoops),0x2776bb);
    // The white counters belong to the emblem, not the building. Reveal a pair of
    // joined strips, slide them apart intact, then open their corresponding corners.
    traceParts.morph=strokeMesh(0x003778);
    traceParts.footprintFill=fillMesh(solidShapes(footprint),0x2776bb);
    traceParts.footprint=strokeMesh(0x1760a0,.7);
    traceParts.footprint.geometry.setAttribute("position",stroke(footprint,half*.7,true));
    const smooth=THREE.MathUtils.smoothstep;
    let lastProgress=-1;
    function morph(value){
      const reveal=smooth(value,0,.17), split=smooth(value,.17,.46), open=smooth(value,.49,.88);
      traceParts.logo.geometry.setDrawRange(0,Infinity);
      traceParts.logo.material.opacity=1-reveal;
      traceParts.logoFill.material.opacity=.22*(1-reveal);
      traceParts.morph.material.opacity=reveal;
      traceParts.footprintFill.material.opacity=reveal*(.68-.46*open);
      if(value===lastProgress)return;
      lastProgress=value;
      const blocks=wings.map((wing,i)=>wing.map(([x,y],j)=>{
        const [a,b]=footprint[i][j], offset=(i===0?-10:10)*split;
        return [(x+offset)*(1-open)+a*open,y*(1-open)+b*open];
      }));
      // Retire both GPU buffers when the fold changes, including on reverse scroll.
      traceParts.morph.geometry.dispose();
      traceParts.morph.geometry=new THREE.BufferGeometry().setAttribute("position",stroke(blocks,half,true));
      traceParts.footprintFill.geometry.dispose();
      traceParts.footprintFill.geometry=new THREE.ShapeGeometry(solidShapes(blocks)).rotateX(Math.PI/2);
    }
    // Garden: guide circles first, then the green linework; both grow with the scroll.
    const circles=(gardenState?.guides ?? []).map(([ca,cb,r])=>Array.from({length:73},(_,i)=>[ca+r*Math.cos(i*Math.PI/36),cb+r*Math.sin(i*Math.PI/36)]));
    const paths=text=>(text ?? "").split("M").filter(Boolean).map(path=>{const n=path.trim().split(/\s+/).map(Number);return Array.from({length:n.length/2},(_,i)=>[n[2*i],n[2*i+1]]);});
    const lines=paths(gardenState?.garden);
    // The block grid as on the client's building plan (6 columns, 3 rows per zig-zag arm), generated from the footprint.
    traceParts.grid=strokeMesh(0x2f6fc0,.9);traceParts.grid.geometry.setAttribute("position",stroke(paths(sections.find(s=>s.grid)?.grid),half*.25,false));
    traceParts.guides=strokeMesh(0x7fbf86,.6);traceParts.guides.geometry.setAttribute("position",stroke(circles,half*.28,false));
    traceParts.garden=strokeMesh(0x237a35);traceParts.garden.geometry.setAttribute("position",stroke(lines,half*.5,false));
    const toPlot=([x,z])=>[x-toParcel.x,z-toParcel.z];
    traceParts.parking=strokeMesh(0x2f3a42);traceParts.parking.geometry.setAttribute("position",stroke([...parking.road,...parking.walk].flat().map(ring=>ring.map(toPlot)),half*.4,true));
    updateScrub=()=>{
      const value=reduced.matches ? 1 : scrubProgress, m=mode();
      const visible={
        trace:["logo","logoFill"],
        morph:["logo","logoFill","morph","footprintFill","grid"],
        garden:["footprint","grid","guides","garden"],
        planted:["garden","parking"],
      }[m] ?? [];
      for(const [name,mesh] of Object.entries(traceParts))mesh.visible=visible.includes(name);
      if(m==="trace")traceParts.logo.material.opacity=1;
      traceParts.garden.material.opacity=1;
      if(m==="morph")morph(value);
      growTrace(traceParts.grid,m==="morph"?(value-.86)/.14:1);
      growTrace(traceParts.guides,value/.55);
      growTrace(traceParts.garden,m==="garden"?(value-.4)/.6:1);
      queueDraw();
    };
  }
  // S5: PRE-03 risk levels painted on the modeled context and plot. Each triangle takes the legend color that wins a vote of
  // the map pixels around its centre (mapRadius = image half-width in metres, north up = -Z); unclassified spots stay neutral.
  // All five maps are read once up front, so switching maps only swaps a color attribute.
  const riskSection=sections.find(s=>s.mapRadius), plotCenter=bounds("poligono").getCenter(new THREE.Vector3());
  const riskMaterial=haze(new THREE.MeshStandardMaterial({vertexColors:true,roughness:.95,side:THREE.DoubleSide}));
  // The green area east of the avenue is on the sheet too.
  const greenStrip={object:streets.children[0],names:new Set(["contexto"]),sourceGeometry:streets.children[0].geometry,sourceMaterial:streets.children[0].material};
  if(riskSection){
    const paint=[...riskSection.legend,["","#f3f0e0"]].map(([,hex])=>new THREE.Color(hex));
    const load=src=>new Promise((ok,fail)=>{const image=new Image();image.onload=()=>ok(image);image.onerror=fail;image.src=src;});
    Promise.all(riskSection.layers.map(l=>load(l.map))).then(images=>{
      const maps=images.map(image=>{const c=document.createElement("canvas");c.width=image.width;c.height=image.height;const g=c.getContext("2d",{willReadFrequently:true});g.drawImage(image,0,0);return g.getImageData(0,0,c.width,c.height);});
      maps.forEach((map,m)=>{map.orange=riskSection.layers[m].orange;});
      const level=(map,x,z,reach=2)=>{
        const {data,width,height,orange}=map;
        const votes=riskSection.legend.map(()=>0), u=((x-plotCenter.x)/(2*riskSection.mapRadius)+.5)*width, v=((z-plotCenter.z)/(2*riskSection.mapRadius)+.5)*height;
        for(let dy=-reach;dy<=reach;dy++)for(let dx=-reach;dx<=reach;dx++){
          const px=Math.round(u+dx), py=Math.round(v+dy);if(px<0||py<0||px>=width||py>=height)continue;
          const i=4*(py*width+px);if(data[i+3]<200)continue;
          const best=riskLevel(data[i],data[i+1],data[i+2],orange);
          if(best>=0)votes[best]++;
        }
        // The maps sit a few metres off the model, so a spot that falls on a white street looks a little further before staying blank.
        const top=votes.indexOf(Math.max(...votes));return votes[top]>=3 ? top : reach<5 ? level(map,x,z,5) : votes.length;
      };
      const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
      for(const r of [...renderables,greenStrip]){
        if(!r.object.isMesh || !hasAny(r.names,["contexto","terreno"]))continue;
        // Large ground triangles are split (longest edge first, same winding) until no edge exceeds 6 m, so each piece
        // takes the color under it instead of one color for a whole plot-sized triangle.
        const source=r.sourceGeometry.index ? r.sourceGeometry.toNonIndexed() : r.sourceGeometry, src=source.attributes.position, world=r.object.matrixWorld, out=[];
        const split=(p,q,s)=>{
          const lengths=[a.copy(p).applyMatrix4(world).distanceTo(b.copy(q).applyMatrix4(world)),b.distanceTo(c.copy(s).applyMatrix4(world)),c.distanceTo(a)];
          const k=lengths.indexOf(Math.max(...lengths));
          if(lengths[k]<6){out.push(...p.toArray(),...q.toArray(),...s.toArray());return;}
          const [x,y,z]=[[p,q,s],[q,s,p],[s,p,q]][k], mid=x.clone().lerp(y,.5);
          split(x,mid,z);split(mid,y,z);
        };
        for(let i=0;i<src.count;i+=3)split(new THREE.Vector3().fromBufferAttribute(src,i),new THREE.Vector3().fromBufferAttribute(src,i+1),new THREE.Vector3().fromBufferAttribute(src,i+2));
        const geometry=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(out,3));geometry.computeVertexNormals();
        const pos=geometry.attributes.position;
        const colors=maps.map(()=>new Float32Array(pos.count*3));
        for(let i=0;i<pos.count;i+=3){
          a.fromBufferAttribute(pos,i).applyMatrix4(r.object.matrixWorld);b.fromBufferAttribute(pos,i+1).applyMatrix4(r.object.matrixWorld);c.fromBufferAttribute(pos,i+2).applyMatrix4(r.object.matrixWorld);
          maps.forEach((map,m)=>{const col=paint[level(map,(a.x+b.x+c.x)/3,(a.z+b.z+c.z)/3)];for(let k=0;k<3;k++)col.toArray(colors[m],(i+k)*3);});
        }
        // The plot is one zone: it takes the level most of its (equal-sized) pieces fall on, so the map's few-metre
        // registration error does not speckle it with the streets around it.
        if(r.names.has("terreno"))colors.forEach(array=>{
          const counts=new Map();for(let i=0;i<array.length;i+=9){const key=array.slice(i,i+3).join();counts.set(key,(counts.get(key)??0)+1);}
          const neutral=Float32Array.from(paint.at(-1).toArray()).join(), ranked=[...counts].filter(([key])=>key!==neutral).sort((x,y)=>y[1]-x[1]);
          if(ranked.length)for(let i=0;i<array.length;i+=3)array.set(ranked[0][0].split(",").map(Number),i);
        });
        // Same for the green area: the part east of the avenue is one zone, streets on the map included.
        if(r===greenStrip)colors.forEach(array=>{
          const counts=new Map(), strip=[];for(let i=0;i<array.length;i+=9){
            if(pos.getX(i/3)<60)continue;
            const key=array.slice(i,i+3).join();counts.set(key,(counts.get(key)??0)+1);strip.push(i);
          }
          const color=[...counts].sort((x,y)=>y[1]-x[1])[0]?.[0].split(",").map(Number);
          for(const i of strip)for(const k of [0,3,6])array.set(color,i+k);
        });
        r.risk={geometry,colors:colors.map(array=>new THREE.BufferAttribute(array,3))};
      }
      if(current?.mapRadius)styleScene();
    }).catch(error=>console.warn("risk maps unavailable",error));
  }
  // Plot metres (a east along the north edge, b south) from the NW corner of the terrain; used by S11 zones and S7 infrastructure.
  // S7: PRE-04 infrastructure as low-poly models built here, enlarged just enough to read from the section camera while fitting a 2 m sidewalk.
  const infraGroup=new THREE.Group(), infraParts=new Map();infraGroup.visible=false;scene.add(infraGroup);
  let emphasized=null;
  for(const layer of sections.find(s=>s.layers?.some(l=>l.points))?.layers.filter(l=>l.points) ?? []){
    const flat=color=>new THREE.MeshStandardMaterial({color,roughness:.8,flatShading:true});
    const tint=flat(layer.color), light=flat(0xf4f6f8), ink=flat(0x22272b);
    tint.emissive.set(layer.color);tint.emissiveIntensity=0;
    const part=(geometry,material,x,y,z=0,rz=0)=>{const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.rotation.z=rz;return m;};
    const cyl=(r,h,n=8)=>new THREE.CylinderGeometry(r,r,h,n), box=(w,h,d)=>new THREE.BoxGeometry(w,h,d);
    // Traffic direction is painted on the roadway: a flat arrow 3.4 m long pointing along local +X.
    const floorArrow=()=>{
      const s=new THREE.Shape([[-1.7,-.16],[.5,-.16],[.5,-.55],[1.7,0],[.5,.55],[.5,.16],[-1.7,.16]].map(([x,y])=>new THREE.Vector2(x,y)));
      Object.assign(tint,{polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
      return [part(new THREE.ShapeGeometry(s).rotateX(-Math.PI/2),tint,0,.04)];
    };
    const models={
      alumbrado:()=>[part(cyl(.25,.4),ink,0,.2),part(cyl(.12,7,6),tint,0,3.5),part(box(1.8,.14,.14),tint,.85,6.95),part(box(.75,.22,.4),light,1.6,6.82)],
      alcantarillado:()=>[part(cyl(.95,.12,12),light,0,.06),part(cyl(.8,.2,12),tint,0,.12),...[-.4,0,.4].map(x=>part(box(.08,.06,1.2),light,x,.24))],
      "doble-sentido":floorArrow,
      "un-sentido":floorArrow,
      "toma-agua":()=>[part(cyl(.22,.75),tint,0,.375),part(cyl(.27,.12),tint,0,.8),part(new THREE.ConeGeometry(.2,.22,8),tint,0,.97),part(cyl(.08,.7),light,0,.5,0,Math.PI/2)],
      "toma-luz":()=>[part(box(.35,1.6,.25),tint,0,.8),part(box(.3,.4,.1),light,0,1.15,.17),part(box(.48,.06,.36),ink,0,1.63)],
    };
    const template=new THREE.Group();template.add(...models[layer.node]());
    const group=new THREE.Group(), size={alumbrado:1.3,alcantarillado:1.3,"doble-sentido":1,"un-sentido":1}[layer.node] ?? 2;group.userData.infra=layer.node;
    // Each point is [a, b, heading]: the heading (degrees in plot metres, 0 east, 90 south) points at the roadway.
    // Lamp arms and the hydrant outlet point along +X; the meter-box door faces +Z.
    const front={"toma-luz":Math.PI/2}[layer.node] ?? 0;
    // Floor arrows: [metres into the roadway from the sidewalk point, turn]; traffic keeps the sidewalk on its right, so the near lane
    // runs a quarter turn clockwise from the heading (seen from above) and the far lane the other way. Same offsets in check.mjs.
    const lanes={"doble-sentido":[[3,-Math.PI/2],[6,Math.PI/2]],"un-sentido":[[4.5,-Math.PI/2]]}[layer.node] ?? [[0,front]];
    for(const [a,b,heading] of layer.points)for(const [into,turn] of lanes){
      const item=template.clone(), h=THREE.MathUtils.degToRad(heading), toward=east.clone().multiplyScalar(Math.cos(h)).addScaledVector(south,Math.sin(h));
      item.position.copy(at([a,b])).addScaledVector(toward,into);item.position.y=siteBounds.max.y;
      // Drain centres were placed 2.5 m off the curb for the old 2.5x cover; pull the smaller cover back against the curb.
      if(layer.node==="alcantarillado")item.position.addScaledVector(toward,-(2.5-.95*size));
      item.position.y=streetHeight(item.position);
      item.rotation.y=Math.atan2(-toward.z,toward.x)+turn;item.scale.setScalar(size);group.add(item);
    }
    infraGroup.add(group);infraParts.set(layer.node,{group,tint,size});
  }
  // Regulation colors: each zone paints a piece of ground, model pieces (`parts`, in styleScene) or evacuation routes in plot metres.
  const zoneGroups=new Map(), zonePins=[];
  const plotGround={free:[[rim.map(p=>[p.x,p.z]),...footprint.map(ring=>ring.map(([a,b])=>[a+toParcel.x,b+toParcel.z]))]],grass:lawns,plot:[[rim.map(p=>[p.x,p.z])]]};
  const groundShapes=(areas,height)=>new THREE.ShapeGeometry(areas.map(([outline,...holes])=>{
    const ring=points=>points.map(([x,z])=>new THREE.Vector2(x,z)), shape=new THREE.Shape(ring(outline));
    shape.holes=holes.map(hole=>new THREE.Path(ring(hole)));return shape;
  })).rotateX(Math.PI/2).translate(0,height,0);
  for(const section of sections.filter(s=>s.zones)){
    const group=new THREE.Group();group.visible=false;relief.parent.add(group);zoneGroups.set(section.id,group);
    for(const [order,zone] of section.zones.entries()){
      if(zone.ground){
        const geometry=groundShapes(plotGround[zone.ground],zone.height ?? .21+.03*order);
        // A zone with a height is a level limit in the air, above street level; the others lie on the ground.
        const paint=new THREE.Mesh(zone.height ? geometry : drape(geometry),new THREE.MeshBasicMaterial({color:zone.color,side:THREE.DoubleSide,transparent:true,opacity:zone.height ? .42 : .72,depthWrite:false}));
        group.add(paint);
        if(zone.ground==="grass"){
          // The lawn outlines run on under the parking: an invisible lid over its pavement keeps the green off it.
          const lid=new THREE.Mesh(drape(groundShapes([...parking.road,...parking.walk],.4)),new THREE.MeshBasicMaterial({colorWrite:false,transparent:true,side:THREE.DoubleSide}));
          lid.renderOrder=1;paint.renderOrder=2;group.add(lid);
        }
      }
      for(const route of zone.routes ?? []){
        const curve=new THREE.CatmullRomCurve3(route.map(([a,b])=>new THREE.Vector3(a+toParcel.x,0,b+toParcel.z)),false,"centripetal");
        const length=curve.getLength(), head=3.2, steps=Math.ceil(length), out=[], dir=new THREE.Vector3();
        const edge=(t,half)=>{
          const p=curve.getPointAt(t);curve.getTangentAt(t,dir);
          return [1,-1].map(side=>{const v=new THREE.Vector3(p.x-dir.z*half*side,0,p.z+dir.x*half*side);return v.setY(groundHeight(v)+.4);});
        };
        const strip=(from,to,wide,narrow)=>{const [a,b]=edge(from,wide), [c,d]=edge(to,narrow);for(const v of [a,b,c,c,b,d])out.push(v.x,v.y,v.z);};
        const neck=1-head/length;
        for(let i=0;i<steps;i++)strip(neck*i/steps,neck*(i+1)/steps,.6,.6);
        strip(neck,1,1.7,0);
        // Seen through the ghosted building and over the trees, like the red marker on the client's plan.
        const mesh=new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(out,3)),new THREE.MeshBasicMaterial({color:zone.color,side:THREE.DoubleSide,depthTest:false,transparent:true}));
        mesh.renderOrder=5;group.add(mesh);
      }
      if(!zone.pin)continue;
      const pin=document.createElement("span");pin.className="zone-pin";pin.textContent=zone.label;pin.hidden=true;
      pin.style.setProperty("--zone-color",zone.color);document.body.append(pin);zonePins.push({pin,anchor:at(zone.pin),group});
    }
  }
  // Renders: each carousel item marks its `area` (metres, the building's own plan axes) on its floor of the east block; `floor` gives the height where level 1 is raised, or in the west block. Without a `level` it is an exterior and the building stays whole.
  const eastFloors=[-3.9,1.7,5.2,8.7], floorOf=item=>item.floor ?? eastFloors[item.level-1], spots=new Map();
  for(const {carousel} of sections)for(const item of carousel?.filter(c=>c.area) ?? []){
    const shape=new THREE.Shape(item.area.map(p=>new THREE.Vector2(...p))), lift=floorOf(item)+.3;
    const group=new THREE.Group().add(
      new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:0xe0701a,transparent:true,opacity:.4,side:THREE.DoubleSide,depthWrite:false})),
      new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(shape.getPoints()),new THREE.LineBasicMaterial({color:0xe0701a,depthTest:false,transparent:true})));
    group.rotation.x=-Math.PI/2;group.position.y=lift;group.visible=false;named.get("edificio").add(group);group.updateWorldMatrix(true,true);
    const box=new THREE.Box3().setFromObject(group);
    const pin=document.createElement("span");pin.className="zone-pin";pin.textContent=item.label;pin.hidden=true;pin.style.setProperty("--zone-color","#e0701a");document.body.append(pin);
    // The label sits just north of the mark, so it does not hide a small room.
    zonePins.push({pin,anchor:box.getCenter(new THREE.Vector3()).setZ(box.min.z-1.5),group});spots.set(item,{group,box});
  }
  // Zoning: the areas of each floor, painted over the floor plan of both blocks (the west one stands left of x = 4).
  const zoningFloors=zoning.map(({areas},i)=>{
    const group=new THREE.Group();group.rotation.x=-Math.PI/2;group.visible=false;named.get("edificio").add(group);
    for(const [name,places] of Object.entries(areas))for(const rings of places){
      const [shape,...holes]=rings.map(ring=>new THREE.Shape(ring.map(p=>new THREE.Vector2(...p))));shape.holes=holes;
      // Floors have raised parts (the east ground floor steps from -3.9 to -0.8 m), so the paint shows through them.
      const floor=(rings[0][0][0]<4 ? planFloors : eastFloors)[i];
      const paint=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:zoneColors[name],transparent:true,opacity:.62,side:THREE.DoubleSide,depthWrite:false,depthTest:false}));
      const edge=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(shape.getPoints()),new THREE.LineBasicMaterial({color:0x26303c,transparent:true,depthTest:false}));
      paint.position.z=edge.position.z=floor+.3;group.add(paint,edge);
    }
    return group;
  });
  // S8: PRE-05 photos as round bubbles at their spot (plot metres from the sheet); off-screen ones become an arrow on the view edge.
  const photoSection=sections.find(s=>s.photos), photoPins=[];
  const gallery=photoSection?.photos.map(p=>({src:p.src,alt:p.label+" · "+p.alt})) ?? [];
  for(const [i,photo] of (photoSection?.photos ?? []).entries()){
    const pin=document.createElement("button");pin.type="button";pin.className="photo-pin";pin.dataset.label=photo.label;pin.hidden=true;
    const image=new Image();image.loading="lazy";image.src=photo.src;image.alt="";
    const name=document.createElement("strong");name.textContent=photo.label;pin.append(image,name);
    for(const [text,className] of [[photo.category,"photo-category"],[photo.note,"photo-note"]]){
      if(!text)continue;const span=document.createElement("span");span.className=className;span.textContent=text;pin.append(span);
    }
    pin.setAttribute("aria-label","Ver foto: "+photo.label+", "+photo.alt);
    // Touch screens have no hover: the first tap highlights the element, the second opens the photo.
    pin.onclick=()=>{
      if(matchMedia("(hover: none)").matches && hot!==i){setHot(i);return;}
      document.dispatchEvent(new CustomEvent("photo-open",{detail:{items:gallery,index:i,trigger:pin}}));
    };
    pin.onpointerenter=pin.onfocus=()=>setHot(i);pin.onpointerleave=pin.onblur=()=>{if(hot===i)setHot(null);};
    document.body.append(pin);const anchor=at(photo.at);anchor.y+=streetHeight(anchor);photoPins.push({pin,anchor,label:photo.label});
  }
  // S7: the hovered bubble grows and a pulsing ring marks its element on the ground; TRANSPORTE also lights the buses that loop
  // along the streets (`routes` paths in plot metres, checked against the roadway in check.mjs; the routes themselves are not drawn).
  const urbanGroup=new THREE.Group(), rings=[], buses=[];urbanGroup.visible=false;scene.add(urbanGroup);
  let hot=null;
  function setHot(index){
    hot=index;photoPins.forEach(({pin},i)=>pin.classList.toggle("is-hot",i===index));queueDraw();
  }
  const ringGeometry=new THREE.RingGeometry(.8,1,48).rotateX(-Math.PI/2), discGeometry=new THREE.CircleGeometry(.8,48).rotateX(-Math.PI/2);
  for(const {pin,anchor} of photoPins){
    const color=new THREE.Color(getComputedStyle(pin).getPropertyValue("--photo-color").trim() || "#7d9eab"), ring=new THREE.Group();
    ring.add(new THREE.Mesh(ringGeometry,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.9,depthWrite:false})),
      new THREE.Mesh(discGeometry,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.22,depthWrite:false})));
    ring.position.copy(anchor).y+=.2;ring.renderOrder=3;ring.visible=false;urbanGroup.add(ring);rings.push(ring);
  }
  const busBody=new THREE.MeshStandardMaterial({color:0xf1efe6,roughness:.6}), busStripe=new THREE.MeshStandardMaterial({color:0x6f8a3c,roughness:.6}), busDark=new THREE.MeshStandardMaterial({color:0x26313b,roughness:.4});
  const bus=new THREE.Group();
  for(const [geometry,material,x,y,z] of [[new THREE.BoxGeometry(10,2.4,2.5),busBody,0,1.75,0],[new THREE.BoxGeometry(10.04,.45,2.54),busStripe,0,1.15,0],
    [new THREE.BoxGeometry(8.6,.8,2.56),busDark,-.4,2.25,0],[new THREE.BoxGeometry(.1,1.1,2.1),busDark,5,2.1,0],
    ...[-3.3,3.3].flatMap(x=>[-1.1,1.1].map(z=>[new THREE.CylinderGeometry(.5,.5,.3,10).rotateX(Math.PI/2),busDark,x,.5,z]))]){
    const part=new THREE.Mesh(geometry,material);part.position.set(x,y,z);bus.add(part);
  }
  for(const route of photoSection?.routes ?? []){
    const points=route.path.map(p=>at(p).setY(siteBounds.max.y+.08)), lengths=[0];
    for(let k=1;k<points.length;k++){
      lengths.push(lengths[k-1]+points[k-1].distanceTo(points[k]));
    }
    for(let k=0;k<route.buses;k++){const item=bus.clone();urbanGroup.add(item);buses.push({item,points,lengths,offset:k/route.buses});}
  }
  // S9: PRE-06 trees off the roadway (sidewalks and the green area east of the avenue), rows of four with shrubs and single trees at the crowns seen on satellite;
  // fauna groups in a canal patch inside the green area (Canal Nacional is outside the modeled context). All in plot metres.
  // Client round 2: these organized trees replace the model's own trees in every section; the canal and its fauna show wherever the streets do.
  const floraSection=sections.find(s=>s.flora), floraGroup=new THREE.Group(), treeGroup=new THREE.Group(), faunaGroup=new THREE.Group(), floraTints=new Map(), floraFrames=new Map(), treeMaterials=[], fauna=[], canal={along:new THREE.Vector3(1,0,0),across:new THREE.Vector3(0,0,1)};
  floraGroup.visible=faunaGroup.visible=false;floraGroup.add(treeGroup);scene.add(floraGroup,faunaGroup);
  if(floraSection){
    const foot=p=>{const v=at(p);return v.setY(streetHeight(v));};
    const reed=lowPoly(0x8a9a52), painted=()=>haze(Object.assign(lowPoly(0xffffff),{vertexColors:true,transparent:true}));
    const shrub=painted(), shrubs=[11,12].map(seed=>{const kit=treeKit(seed);shrubForm(kit);return shade(mergeGeometries(kit.leaf),0x557f3e,"#d8e6a0");});
    treeMaterials.push({materials:[shrub]});
    const bushes=[[],[]], pose=new THREE.Object3D();
    const plant=(spots,at,turn,width,height=width)=>{
      if(access.blocksDriveway(at.clone().applyMatrix4(toLocal)))return;
      pose.position.copy(at);pose.rotation.set(...turn);pose.scale.set(width,height,width);pose.updateMatrix();spots.push(pose.matrix.clone());
    };
    const batch=(geometry,material,spots)=>{
      const mesh=new THREE.InstancedMesh(geometry,material,spots.length);spots.forEach((m,i)=>mesh.setMatrixAt(i,m));mesh.castShadow=mesh.receiveShadow=true;treeGroup.add(mesh);return mesh;
    };
    for(const [n,species] of floraSection.flora.entries()){
      const leaf=painted();leaf.emissive.set(species.color);leaf.emissiveIntensity=0;floraTints.set(species.node,leaf);
      const around=new THREE.Box3();floraFrames.set(species.node,around);
      const [light,barkColor,build]=treeForms[species.node], bark=haze(Object.assign(lowPoly(barkColor),{transparent:true}));
      treeMaterials.push({node:species.node,materials:[leaf,bark]});
      // Two seeded variants per species, each drawn as one instanced batch.
      const variants=[1,2].map(v=>{
        const kit=treeKit(n*10+v);build(kit);const crown=shade(mergeGeometries(kit.leaf),species.color,light),{min,max}=crown.boundingBox;
        return {parts:[[mergeGeometries(kit.bark),bark],[crown,leaf]],width:(max.x-min.x+max.z-min.z)/2,spots:[]};
      });
      for(const [gi,g] of species.groups.entries()){
        const [a,b]=g.at, spots=g.row ? [-10.5,-3.5,3.5,10.5].map(d=>g.row==="east"?[a+d,b]:[a,b+d]) : [[-2.8,-6],[2.8,-6],[-2.8,6],[2.8,6]].map(([x,y])=>[a+x,b+y]);
        spots.forEach((p,k)=>{
          // Sidewalk rows get narrower, shorter crowns so they fit the 2 m sidewalk; the green area keeps full size.
          if(g.focus)around.expandByPoint(foot(p));
          const s=.9+.07*((k+gi)%3),w=g.row?.55:1,v=g.row?.8:1;
          plant(variants[(k+gi)%2].spots,foot(p),[.03*(k%3-1),k*2.1+gi,.03*((k+1)%3-1)],s*w,s*v*(.94+.06*((k+1)%3)));
        });
        // Shrubs sit between neighbouring trees.
        for(const [i,j] of g.row ? [[0,1],[1,2],[2,3]] : [[0,1],[2,3],[0,2],[1,3]])
          plant(bushes[(i+j)%2],foot([(spots[i][0]+spots[j][0])/2,(spots[i][1]+spots[j][1])/2]),[0,i+j,0],(g.row?.6:1)*(1+.1*(i%2)));
      }
      // Single trees take the crown width measured on the satellite view.
      for(const [k,[a,b,crown]] of species.trees.entries()){
        const {spots,width}=variants[k%2], s=crown/width;
        plant(spots,foot([a,b]),[.03*(k%3-1),k*2.1,.03*((k+1)%3-1)],s,s*(.92+.08*(k%3)));
      }
      for(const {parts,spots} of variants)for(const [geometry,material] of parts)batch(geometry,material,spots).userData.species=species.node;
    }
    shrubs.forEach((geometry,i)=>batch(geometry,shrub,bushes[i]));
    let canalLid;
    if(floraSection.water){
      const shape=new THREE.Shape(floraSection.water.map(p=>{const v=at(p);return new THREE.Vector2(v.x,v.z);}));
      const sheet=lift=>drape(new THREE.ShapeGeometry(shape).rotateX(Math.PI/2).applyMatrix4(toLocal).translate(0,lift,0),districtFacets).applyMatrix4(relief.parent.matrixWorld);
      const water=new THREE.Mesh(sheet(.12+greenTop),haze(new THREE.MeshStandardMaterial({color:0x5d9cc4,roughness:.3,transparent:true,opacity:.55,depthWrite:false,side:THREE.DoubleSide})));
      water.renderOrder=1;faunaGroup.add(water);
      canalLid=new THREE.Mesh(sheet(.05+greenTop),new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide}));
      // A darker bed under the surface, so submerged animals (ajolote, acocil) read through the water.
      faunaGroup.add(new THREE.Mesh(sheet(-.62+greenTop),haze(new THREE.MeshStandardMaterial({color:0x3f5f52,roughness:.95,side:THREE.DoubleSide}))));
    }
    // Each herd sits on the canal's centre line at its habitat's b and spreads along the canal, never across it,
    // so animals and their motion stay inside the 10 m channel.
    const w=floraSection.water, north=w[0].map((v,i)=>(v+w[1][i])/2), south=w[2].map((v,i)=>(v+w[3][i])/2);
    const canalA=b=>north[0]+(south[0]-north[0])*(b-north[1])/(south[1]-north[1]);
    const along=at(south).sub(at(north)).setY(0).normalize(), across=new THREE.Vector3(-along.z,0,along.x);Object.assign(canal,{along,across});
    const offsets=[[0,0],[1,.35],[-1,-.3],[2,-.15],[-2,.2]];
    for(const item of floraSection.carousel?.filter(c=>c.habitat) ?? []){
      const kind=faunaModels[item.node], template=new THREE.Group(), herd=new THREE.Group();template.add(...kind.parts());
      const centre=foot([canalA(item.habitat[1]),item.habitat[1]]);
      for(const [k,[u,v]] of offsets.slice(0,kind.count).entries()){
        const animal=template.clone();animal.scale.setScalar(kind.size);
        const base=centre.clone().addScaledVector(along,u*kind.spread).addScaledVector(across,v*kind.spread);base.y+=.12+kind.lift;
        animal.position.copy(base);herd.add(animal);
        fauna.push({animal,kind,base,phase:k*1.7+item.habitat[1]*.1,dir:k%2 ? -1 : 1});
      }
      // Reed tufts on both banks beside the habitat.
      for(const [side,shift] of [[-1,-4],[1,3],[-1,5]])for(let r=0;r<3;r++){
        const base=centre.clone().addScaledVector(across,side*(4.6+r*.25)).addScaledVector(along,shift+r*.5);
        herd.add(piece(spike,reed,[base.x,base.y+.9,base.z],[.08,1.8+.3*r,.08],[.12*(r-1),0,.1*(r-1)]));
      }
      herd.name=item.node;named.set(item.node,herd);faunaGroup.add(herd);
    }
    // Open the ground over the canal: its contents draw first, then an invisible lid keeps the ground from covering them.
    if(canalLid){
      faunaGroup.traverse(o=>{if(!o.material?.transparent)o.renderOrder=-2;});
      const opening=new THREE.Group();opening.renderOrder=-1;opening.add(canalLid);faunaGroup.add(opening);
    }
  }
  const lampSpots=sections.find(s=>s.lamps)?.lamps ?? [];
  if(lampSpots.length){
    const halo=document.createElement("canvas");halo.width=halo.height=128;
    const brush=halo.getContext("2d"), fadeOut=brush.createRadialGradient(64,64,0,64,64,64);
    for(const [stop,alpha] of [[0,1],[.25,.55],[.6,.14],[1,0]])fadeOut.addColorStop(stop,"rgba(255,255,255,"+alpha+")");
    brush.fillStyle=fadeOut;brush.fillRect(0,0,128,128);
    const glow={map:new THREE.CanvasTexture(halo),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0};
    const pool=new THREE.MeshBasicMaterial({...glow,color:0xffc878,side:THREE.DoubleSide}), spark=new THREE.PointsMaterial({...glow,color:0xffe2ac,size:4.5});
    const bulb=new THREE.MeshStandardMaterial({color:0xfff3d8,emissive:0xffcf82,emissiveIntensity:0}), post=new THREE.MeshStandardMaterial({color:0x39434b,roughness:.7});
    const feet=lampSpots.map(p=>{const v=at(p), l=v.clone().applyMatrix4(toLocal);return v.setY(groundHeight(l)+(within(parking.walk,l.x,l.z)?walkTop:0));});
    // Light thrown by the windows: one pool per stretch of ground-floor and first-floor glass, just outside the wall it belongs to.
    const spills=new Map(), a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3(), out=new THREE.Vector3();
    const outside=v=>{const p=v.clone().applyMatrix4(toLocal);return !footprint.some(ring=>inRing(ring,p.x-toParcel.x,p.z-toParcel.z));};
    for(const {object,sourceGeometry,names} of glassParts){
      if(!hasAny(names,["nivel_1","nivel_2"]))continue;
      triangles(sourceGeometry,(p,q,r)=>{
        a.copy(p).applyMatrix4(object.matrixWorld);b.copy(q).applyMatrix4(object.matrixWorld);c.copy(r).applyMatrix4(object.matrixWorld);
        const spot=a.clone().add(b).add(c).divideScalar(3);out.subVectors(b,a).cross(c.clone().sub(a)).setY(0);
        if(out.length()<.2)return;
        out.normalize();
        for(const side of [1,-1]){
          const foot=spot.clone().addScaledVector(out,3*side);if(!outside(foot))continue;
          const key=Math.round(foot.x/3.5)+","+Math.round(foot.z/3.5);if(!spills.has(key))spills.set(key,foot.setY(streetHeight(foot)));
          break;
        }
      });
    }
    const pose=new THREE.Object3D(), batch=(geometry,material,spots,scale,lift)=>{
      const mesh=new THREE.InstancedMesh(geometry,material,spots.length);
      spots.forEach((p,i)=>{pose.position.copy(p);pose.position.y+=lift;pose.scale.set(...scale);pose.updateMatrix();mesh.setMatrixAt(i,pose.matrix);});
      nightLights.add(mesh);return mesh;
    };
    const disc=new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2);
    batch(tube,post,feet,[.07,3.4,.07],1.7);batch(ball,bulb,feet,[.24,.24,.24],3.5);
    batch(disc,pool,feet,[8,1,8],.35).renderOrder=2;batch(disc,pool,[...spills.values()],[5.5,1,5.5],.35).renderOrder=2;
    nightLights.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(feet.map(p=>p.clone().setY(p.y+3.5))),spark));
    // on: 0 by day, 1 at night. Leaving the study happens after the next section took its own materials, so the lit ones are remembered.
    const lit=new Set();
    lightUp=on=>{
      pool.opacity=.62*on;spark.opacity=on;bulb.emissiveIntensity=1.4*on;
      if(solar.visible)for(const r of glassParts)if(r.object.material.emissive)lit.add(r.object.material);
      for(const material of lit){
        material.emissive.set(0xffc46b);material.emissiveIntensity=1.25*on;material.opacity=.38+.5*on;
      }
    };
  }
  gl.shadowMap.enabled=true;gl.shadowMap.autoUpdate=false;gl.shadowMap.type=THREE.PCFSoftShadowMap;key.castShadow=true;
  key.shadow.mapSize.setScalar(Math.min(innerWidth<760?2048:4096,gl.capabilities.maxTextureSize));
  Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:1,far:span*5});
  key.shadow.camera.updateProjectionMatrix();key.shadow.normalBias=.13;key.shadow.bias=-.00015;
  scene.add(key.target);let manualHour=null;
  const hourSeconds=1.6;
  const panel=document.querySelector("#analisis-sitio .panel");
  const clock=document.createElement("label");clock.className="sun-clock";
  const readout=document.createElement("span"),slider=document.createElement("input"),play=document.createElement("button");
  slider.type="range";slider.min="5";slider.max="20";slider.step=".05";slider.setAttribute("aria-label","Hora solar local en el equinoccio");
  play.type="button";play.textContent="Pausar";clock.append(readout,slider);panel?.append(clock,play);
  slider.oninput=()=>{manualHour=Number(slider.value);play.textContent="Reanudar";queueDraw();};
  play.onclick=()=>{if(manualHour===null){manualHour=Number(slider.value);play.textContent="Reanudar";}else{elapsed=(manualHour-5)*hourSeconds;manualHour=null;play.textContent="Pausar";}queueDraw();};
  // A logarithmic depth buffer would undo the antialiasing where pieces meet: dotted lines along every joint. draw() moves the near plane instead.
  const closest = Math.max(0.05, modelSize / 7000);
  const camera = new THREE.PerspectiveCamera(42, 1, closest, Math.max(1600, modelSize * 8));
  camera.position.set(1, 1, 1);
  const aim = new THREE.Vector3();
  const frame = { x: 0, y: 0, zoom: 1 };
  const probe = camera.clone();
  const corner = new THREE.Vector3();
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.minDistance = closest * 6;
  controls.maxDistance = camera.far * 0.6;

  let current, motion, flight, planned, viewport, pending = 0, ambient = 0, lastTime = 0, elapsed = 0, gateTime = 0, sketch = 0, spin = 0, inFlight = false, slow = false;
  // Screen area left free by the rail, panel, masthead and footer (set in setFrame); photo pins stay inside it.
  let stage = { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
  const up = new THREE.Vector3(0, 1, 0);
  const orbit = new THREE.Vector3();
  const heading = new THREE.Vector3(), screenUp = new THREE.Vector3(), compass = document.querySelector("#compass .compass-rose");
  // Seconds each section takes to draw itself; the clock gives the camera a moment to arrive, and reduced motion shows it finished.
  const sketchTime = () => current?.draws ? 1.4 : { trace: 1.4, planted: 2.5 }[mode()] ?? 0;
  const sketched = () => sketchTime() === 0 || reduced.matches || current.drawn ? 1 : THREE.MathUtils.clamp(sketch / sketchTime(), 0, 1);
  const mode = () => current?.effect ?? (current?.id === "portada" ? "orbit" : "");
  let manualView = false;
  // Gates and animals move smoothly up close, at a few frames per second from afar, and rest while none is in view.
  scene.updateMatrixWorld(true);
  const ambientParts = [...access.doors.map(object => ({ object, group: access.group })), ...fauna.map(({ animal }) => ({ object: animal, group: faunaGroup }))].map(part => {
    const ball = new THREE.Box3().setFromObject(part.object).getBoundingSphere(new THREE.Sphere());
    return { ...part, centre: part.object.worldToLocal(ball.center), radius: ball.radius };
  });
  const view = new THREE.Frustum(), viewMatrix = new THREE.Matrix4(), reach = new THREE.Sphere();
  const fenceBox = new THREE.Box3().setFromObject(access.group.getObjectByName("garden_fence"));
  // Share of the screen height that one metre takes at a distance.
  const metre = distance => camera.projectionMatrix.elements[5] / 2 / distance;
  function ambientInView(size) {
    view.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return ambientParts.some(({ object, group, centre, radius }) => {
      if (!group.visible) return false;
      reach.center.copy(centre).applyMatrix4(object.matrixWorld);
      if (radius * metre(reach.center.distanceTo(camera.position)) < size) return false;
      // The 4 m margin covers how far they travel, so they can come back into view.
      reach.radius = radius + 4;
      return view.intersectsSphere(reach);
    });
  }
  // The model rests behind the Blokey bubble, which needs the GPU for itself.
  const resting = () => reduced.matches || Boolean(document.querySelector(".blokey[open]"));
  const moving = () => !resting() && ((mode() === "orbit" && !manualView) || (mode() === "sun" && solar.visible) || sketched() < 1 || (infraGroup.visible && Boolean(emphasized)) || urbanGroup.visible || ambientInView(0.02));
  controls.addEventListener("change", queueDraw);
  document.addEventListener("close", queueDraw, true);
  controls.addEventListener("start", () => { manualView = true; });
  // Dragging takes over a flight at once; a plain click lets it carry on. Touch is left alone because it also scrolls the story.
  let caught;
  canvas.addEventListener("pointerdown", event => {
    caught = undefined;
    if (!flight || event.pointerType === "touch") return;
    caught = { flight, x: event.clientX, y: event.clientY };
    enableControls();
  }, { capture: true });
  addEventListener("pointerup", event => {
    if (caught && !flight && Math.hypot(event.clientX - caught.x, event.clientY - caught.y) < 6) { flight = caught.flight;controls.enabled = false;manualView = false;queueDraw(); }
    caught = undefined;
  });
  // Unmodified scrolling advances the story; OrbitControls still handles trackpad pinch (Ctrl+wheel).
  canvas.addEventListener("wheel", event => {
    if (mode() !== "free" && !event.ctrlKey) event.stopImmediatePropagation();
  }, { capture: true, passive: true });
  const viewTools = document.querySelector("#view-tools");
  function zoomBy(scale) {
    if (flight) { flight.goal[3] += Math.log(scale);return; }
    if (!controls.enabled) return;
    manualView = true;
    orbit.copy(camera.position).sub(controls.target);
    const start = poseOf(camera.position, controls.target, frame);
    const distance = THREE.MathUtils.clamp(orbit.length() * scale, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(orbit.setLength(distance));
    glide(camera.position.clone(), controls.target.clone(), { ...frame }, start);
  }
  document.querySelector("#zoom-in").onclick = () => zoomBy(0.8);
  document.querySelector("#zoom-out").onclick = () => zoomBy(1.25);
  document.querySelector("#view-reset").onclick = () => {
    if (controls.enabled) aim.copy(controls.target);
    manualView = false;
    moveCamera(planned.position, planned.target, planned.bounds, !reduced.matches);
  };
  if(relief && topo){
    const group=document.createElement("div");group.className="relief-tools";
    const side=document.createElement("button");side.type="button";side.textContent="Ver de lado";
    const label=document.createElement("label"),check=document.createElement("input");
    check.type="checkbox";label.append(check," Ampliar altura ×4");
    const readout=document.createElement("output");readout.setAttribute("aria-live","polite");
    readout.textContent="Las cotas se expresan en metros respecto al nivel 0.";
    group.append(side,label,readout);
    document.querySelector("#poligonal .study-choices")?.before(group);
    side.onclick=()=>{
      if(!current?.profiles || !planned)return;
      const distance=controls.enabled ? camera.position.distanceTo(controls.target) : planned.position.distanceTo(planned.target);
      if(controls.enabled)aim.copy(controls.target);
      glide(new THREE.Vector3(.04,.13,1).setLength(distance).add(planned.target),planned.target,{...frame});
    };
    check.onchange=()=>{
      verticalScale=check.checked?4:1;
      if(current?.profiles){
        const old=relief.scale.y;relief.scale.y=verticalScale;
        const dy=planned.target.y*(verticalScale/old-1);
        flight=null;planned.target.y+=dy;planned.position.y+=dy;planned.bounds=bounds("estudio_relieve");
        aim.y+=dy;controls.target.y+=dy;camera.position.y+=dy;enableControls();queueDraw();
      }
    };
  }
  function queueDraw() {
    if (!pending) pending = requestAnimationFrame(draw);
  }
  // Background motion waits between frames: briefly where flights had to give up sharpness, longer where it is far away.
  function queueAmbient(wait) {
    ambient ||= setTimeout(() => { ambient = 0;queueDraw(); }, wait);
  }
  // Weak graphics cards trade sharpness for a smooth flight.
  function keepPace(dt) {
    // One slow frame while a scene is being set up says nothing about the card.
    frameTime += (Math.min(dt * 1000, 60) - frameTime) * 0.1;
    if (frameTime < 30 || pixelRatio <= 0.75) return;
    pixelRatio = Math.max(0.75, pixelRatio * 0.8);frameTime = 16;
    gl.setPixelRatio(pixelRatio);
  }

  // Scene changes dissolve: the last frame stays on a second canvas and fades out over the new state.
  const veil = document.createElement("canvas"), paint = veil.getContext("2d");
  veil.id = "dissolve";veil.setAttribute("aria-hidden", "true");canvas.after(veil);
  let fade;
  function dissolve() {
    if (reduced.matches || !viewport || canvas.dataset.ready !== "true") return;
    gl.render(scene, camera);
    const left = fade?.playState === "running" ? Number(getComputedStyle(veil).opacity) : 0;
    if (!left) { veil.width = canvas.width;veil.height = canvas.height; }
    // Interrupted fades keep what was on screen: the older frame shows through in its remaining share.
    paint.globalAlpha = 1 - left;
    paint.drawImage(canvas, 0, 0, veil.width, veil.height);
    fade?.cancel();
    fade = veil.animate({ opacity: [1, 0] }, { duration: 650, easing: "ease-in-out" });
  }

  function draw(time) {
    pending = 0;
    if (!viewport) return;
    // About 60 frames per second are plenty: faster screens would only heat the machine. Just under the 13.3 ms of a 75 Hz screen.
    if (time - lastTime < 12.9) { queueDraw();return; }
    const passed = (time - lastTime) / 1000, dt = lastTime ? Math.min(passed, 0.1) : 0;
    lastTime = time;
    elapsed += dt;
    if (tour?.active) {
      if (inFlight) keepPace(passed);
      inFlight = tour.advance(dt);
      skyDome.position.copy(camera.position);skyDome.updateMatrixWorld();
      light.sky.value.copy(sky.color).multiplyScalar(sky.intensity);
      gl.render(scene, camera);
      if (inFlight) queueDraw();
      return;
    }
    if (!flight || elapsed > 0.4) sketch += dt;
    if(access.group.visible)access.update(gateTime += dt,reduced.matches);
    if (flight) {
      // Slow screens still fly in real time; the first frame after a pause does not jump.
      const landed = !stepFlight(flight, inFlight ? Math.min(passed, 0.1) : 0.016);
      applyPose(flight.at, camera.position, aim, frame);
      if (flight.reach) camera.position.y = Math.max(camera.position.y, heightOver(roofTop, wallGap(camera.position), flight.reach));
      if (inFlight) keepPace(passed);
      if (landed) enableControls();
    } else if (mode() === "orbit" && moving()) {
      spin = Math.min(1, spin + dt / 2);
      orbit.copy(camera.position).sub(aim).applyAxisAngle(up, dt * 0.105 * spin);
      camera.position.copy(aim).add(orbit);
    }
    if (solar.visible || motion?.isActive()) gl.shadowMap.needsUpdate = true;
    if (solar.visible) {
      // From before dawn (5:00) to night (20:00): the sun rises at 6 and sets at 18 on the equinox; light and sky follow it. After 20:00 the day restarts at 5:00 (24 s per day).
      const hour=manualHour??(reduced.matches?12:5+(elapsed/hourSeconds)%15);
      const direction=sunDirection(hour), day=THREE.MathUtils.smoothstep(direction.y,-.12,.18), dusk=1-THREE.MathUtils.smoothstep(Math.abs(direction.y),0,.3);
      solarMarker.position.copy(markerAt(hour));solarMarker.visible=direction.y>-.06;key.position.copy(center).addScaledVector(direction,span*2);
      key.target.position.copy(center);key.color.setHSL(.07+.035*day,.15+.5*(1-direction.y),.82);
      key.intensity=day*(1.7+direction.y*.65);slider.value=hour;
      sky.intensity=.55+.95*day;sky.color.copy(moonlight).lerp(daySky,day);sky.groundColor.copy(nightGround).lerp(dayGround,day);
      scene.background.copy(nightSky).lerp(dawnSky,dusk*.8).lerp(daySky,day*(1-dusk*.5));
      // Lights come on as the sun gets low and go off after sunrise.
      lightUp(1-THREE.MathUtils.smoothstep(direction.y,.02,.22));
      const mins=Math.round(hour*60), phase=direction.y<-.06 ? (hour<12 ? " · antes del amanecer" : " · noche") : dusk>.5 ? (hour<12 ? " · amanecer" : " · atardecer") : "";
      const label="Equinoccio · hora solar "+Math.floor(mins/60)+":"+String(mins%60).padStart(2,"0")+phase;
      if(readout.textContent!==label)readout.textContent=label;
      windMaterial.uniforms.time.value=reduced.matches?0:elapsed*.55;
    }

    const drawing = sketched();
    if (current.draws) {
      for (const { draped, names } of renderables) if (hasAny(names, current.draws)) draped.setDrawRange(0, Math.ceil(drawing * draped.attributes.position.count / 3) * 3);
      // The centroid is what the construction lines lead to, so it comes last.
      if (current.id === "centroide") named.get("centroide").visible = drawing === 1;
    }
    sweep.constant = 1e6;
    if (mode() === "planted" && traceParts.parking) {
      // Outlines first, then the surfaces fill in from north to south and the outlines fade.
      const { smoothstep } = THREE.MathUtils, fill = smoothstep(drawing, 0.3, 0.92);
      if (fill < 1) sweep.constant = THREE.MathUtils.lerp(siteBounds.min.z - 3, siteBounds.max.z + 3, fill);
      growTrace(traceParts.parking, drawing / 0.5);
      traceParts.garden.material.opacity = traceParts.parking.material.opacity = 1 - smoothstep(drawing, 0.8, 1);
    }
    if (mode() === "trace" && traceParts.logo) {
      const traceProgress = drawing;
      traceParts.logo.geometry.setDrawRange(0, Math.floor(traceProgress * traceParts.logo.geometry.attributes.position.count / 6) * 6);
      traceParts.logoFill.material.opacity = 0.22 * THREE.MathUtils.smoothstep(traceProgress, 0.85, 1);
    }
    if (infraGroup.visible) {
      // The selected category pulses and glows; reduced motion holds it enlarged.
      const wave = reduced.matches ? 1 : (1 + Math.sin(elapsed * 4)) / 2;
      for (const [node, { group, tint, size }] of infraParts) {
        const on = node === emphasized;
        tint.emissiveIntensity = on ? 0.25 + 0.35 * wave : 0;
        for (const item of group.children) item.scale.setScalar(size * (on ? 1.15 + 0.15 * wave : 1));
      }
    }
    if (urbanGroup.visible) {
      const transport = hot !== null && photoPins[hot].label === "TRANSPORTE", wave = reduced.matches ? 1 : (1 + Math.sin(elapsed * 4)) / 2;
      rings.forEach((ring, i) => { ring.visible = i === hot; ring.scale.setScalar(14 + 4 * wave); });
      busStripe.emissive.set(transport ? 0x6f8a3c : 0x000000);busStripe.emissiveIntensity = 0.4 + 0.4 * wave;
      // Buses loop along their route at about 8 m/s, turning with each segment; reduced motion parks them.
      for (const { item, points, lengths, offset } of buses) {
        const total = lengths.at(-1), d = (((reduced.matches ? 0 : elapsed * 8) / total + offset) % 1) * total;
        let k = 1;while (k < lengths.length - 1 && lengths[k] < d) k++;
        const a = points[k - 1], b = points[k];
        item.position.copy(a).lerp(b, (d - lengths[k - 1]) / (lengths[k] - lengths[k - 1]));
        item.position.y=streetHeight(item.position);
        item.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);item.scale.setScalar(transport ? 1.25 : 1);
      }
    }
    if (faunaGroup.visible && !reduced.matches) {
      // S8: one representative loop per kind, moving along the canal (never across it); reduced motion leaves them at rest.
      for (const { animal, kind, base, phase, dir } of fauna) {
        const t = elapsed + phase, part = name => animal.getObjectByName(name);
        // Back and forth along the canal over `reach` metres with a small sideways weave; faces where it is going.
        const cruise = (speed, reach, weave) => {
          const w = t * speed, u = Math.sin(w) * reach * dir, v = Math.sin(2 * w) * weave;
          const du = Math.cos(w) * reach * dir, dv = 2 * Math.cos(2 * w) * weave;
          animal.position.copy(base).addScaledVector(canal.along, u).addScaledVector(canal.across, v);
          const vx = canal.along.x * du + canal.across.x * dv, vz = canal.along.z * du + canal.across.z * dv;
          animal.rotation.set(0, Math.atan2(-vz, vx), 0);
        };
        if (kind === faunaModels["fauna-ajolote"]) {
          // Glides under the surface with a sweeping tail and fluttering gills.
          cruise(0.22, 3.5, 0.6);animal.position.y += 0.06 * Math.sin(t * 1.3);
          part("tail").rotation.y = 0.45 * Math.sin(t * 5);part("gills").rotation.x = 0.12 * Math.sin(t * 3);
        } else if (kind === faunaModels["fauna-rana"]) {
          // Sits on its drifting lily pad and leaps up every few seconds, hind legs stretching out.
          cruise(0.05, 1.2, 0.3);
          const h = (t / 3.2) % 1, k = h < 0.25 ? h / 0.25 : 0, hop = Math.sin(k * Math.PI);
          part("frog").position.y = 0.02 + 0.35 * hop;part("frog").rotation.z = 0.35 * Math.sin(k * Math.PI * 2) * (k > 0);
          part("hind").scale.x = 1 + 0.9 * hop;part("hind").rotation.z = -0.5 * hop;
        } else if (kind === faunaModels["fauna-acocil"]) {
          // Walks slowly over the bed, pausing to open and close its claws.
          cruise(0.12, 2.2, 0.4);part("claws").rotation.y = 0.18 * Math.sin(t * 2.4);part("claws").position.x = 0.22 + 0.03 * Math.sin(t * 2.4);
        } else if (kind === faunaModels["fauna-pato"]) {
          // Paddles along the canal, bobbing, and now and then dabbles: tail up, head under.
          cruise(0.09, 4, 0.8);animal.position.y += 0.03 * Math.sin(t * 2.2);
          const dab = Math.max(0, Math.sin(t * 0.45)) ** 8;animal.rotateZ(-0.9 * dab);part("head").rotation.z = -0.8 * dab;
        } else if (kind === faunaModels["fauna-garza"]) {
          // Wades in step through the shallows, then strikes down at a fish.
          const step = Math.sin(t * 1.6);cruise(0.04, 2.5, 0.3);
          part("legL").rotation.z = 0.35 * step;part("legR").rotation.z = -0.35 * step;
          part("neck").rotation.z = -1.1 * Math.max(0, Math.sin(t * 0.55)) ** 10;
        }
      }
    }
    const { width, height } = viewport;
    camera.near = Math.max(closest, camera.position.distanceTo(controls.enabled ? controls.target : aim) * .01);
    camera.zoom = frame.zoom;
    camera.setViewOffset(width, height, width * frame.x, height * frame.y, width, height);
    if (controls.enabled) controls.update();
    else camera.lookAt(aim);
    // Screen-up in world = forward + camera up; its XZ heading turns the rose (north = -Z).
    camera.getWorldDirection(heading).add(screenUp.set(0, 1, 0).applyQuaternion(camera.quaternion));
    const bearing = Math.round(Math.atan2(heading.x, -heading.z) * 1800 / Math.PI) / 10;
    compass.setAttribute("transform", `rotate(${-bearing})`);
    compass.style.setProperty("--upright", `${bearing}deg`);
    // 3% of the screen height per metre: a picket is then about two pixels wide.
    if (access.group.visible) access.detail(metre(fenceBox.distanceToPoint(camera.position)) > 0.03);
    light.sky.value.copy(sky.color).multiplyScalar(sky.intensity);
    gl.render(scene, camera);
    for(const cut of cuts)placePin(cut.button,cut.anchor,Boolean(current.profiles),verticalScale);
    placePin(heightPin,inspected,Boolean(current.profiles && inspected),verticalScale);
    placePin(centroidPin,centroidAnchor,current.id==="centroide" && drawing===1);
    for(const z of zonePins)placePin(z.pin,z.anchor,z.group.visible);
    for(const p of photoPins)placePhoto(p.pin,p.anchor,Boolean(current.photos));
    // Edge arrows that land on top of each other are pushed apart along their border.
    const edges=photoPins.filter(p=>!p.pin.hidden && p.pin.classList.contains("is-edge")).map(p=>({pin:p.pin,r:p.pin.getBoundingClientRect()}));
    for(let i=1;i<edges.length;i++)for(let j=0;j<i;j++){
      const a=edges[i].r,b=edges[j].r;if(!(a.left<b.right && b.left<a.right && a.top<b.bottom && b.top<a.bottom))continue;
      const across=Math.abs(a.bottom-stage.bottom)<30 || Math.abs(a.top-stage.top)<30, pin=edges[i].pin;
      if(across)pin.style.left=parseFloat(pin.style.left)+(b.right-a.left+6)+"px";else pin.style.top=parseFloat(pin.style.top)+(b.bottom-a.top+6)+"px";
      edges[i].r=pin.getBoundingClientRect();j=-1;
    }
    for(const c of contourLabels)placePin(c.label,c.anchor,Boolean(current.profiles),verticalScale);
    inFlight = Boolean(flight);
    if (flight || sketched() < 1 || (mode() === "orbit" && moving())) queueDraw();
    else if (moving()) slow ? queueAmbient(24) : queueDraw();
    else if (!resting() && ambientInView(0)) queueAmbient(60);
  }

  // Lens shift and zoom that keep the planned view clear of the panels.
  function setFrame() {
    const { width, height } = viewport;
    const compact = width <= 760;
    const hero = current.id === "portada";
    const sideCover = hero && !compact && height<=520;
    const panel = (!hero || sideCover) && document.getElementById(current.id)?.querySelector(".panel")?.getBoundingClientRect();
    const rail = document.querySelector(".rail")?.getBoundingClientRect().right ?? 0;
    const left = !compact && panel && current.side !== "right" ? panel.right + 18 : rail + 10;
    const right = !compact && panel && current.side === "right" ? panel.left - 18 : width - 16;
    const dialBottom = viewTools.getBoundingClientRect().bottom;
    stage = { left: left + 8, right: right - 8, top: dialBottom + 16, bottom: compact ? height * 0.46 : height - 44 };
    // The cover has no panel edge to clear, but its title sits at the left: the building moves aside.
    const x = 0.5 - (left + right) / (2 * width) - (hero && !compact ? .1 : 0);
    // Reserve the mobile tool strip above the drawing and the reading panel below.
    const drawingTop = Math.min(dialBottom + 6, height * .28), drawingBottom = height * .46;
    const y = hero ? (compact ? .15 : .04) : compact ? .5 - (drawingTop + drawingBottom) / (2 * height) : .01;
    const maxX = Math.max(0.24, (right - left) / width) * 0.96;
    const maxY = compact ? (hero ? .51 : (drawingBottom - drawingTop) / height) : .84;
    const aspect = width / height;
    probe.aspect = aspect;
    probe.position.copy(planned.position);
    probe.lookAt(planned.target);
    probe.updateProjectionMatrix();
    probe.updateMatrixWorld();

    // Keep the authored viewpoint; widen its lens only when the subject would cross a panel.
    const { min, max } = planned.bounds;
    let zoom = 1;
    for (const px of [min.x, max.x]) for (const py of [min.y, max.y]) for (const pz of [min.z, max.z]) {
      corner.set(px, py, pz).project(probe);
      zoom = Math.min(zoom, maxX / Math.abs(corner.x), maxY / Math.abs(corner.y));
    }
    zoom = Math.max(0.12, Number.isFinite(zoom) ? zoom : 1);
    return { x, y, zoom };
  }

  function styleScene() {
    const filter = mode() === "free" ? isolate?.value : "";
    const selected = filter ? [filter] : current.isolate;
    const shown = filter ? [] : current.show;
    const choice=document.querySelector("#"+current.id+" .study-choices")?.dataset.selected;
    for(const cut of cuts)cut.button.setAttribute("aria-pressed",String(choice===cut.node));
    const riskIndex=current.mapRadius ? current.layers.findIndex(l=>l.node===choice) : -1;
    const showSite = !current.hide.includes("jardin");
    const parcelRisk=renderables.find(r=>r.names.has("terreno"))?.risk?.colors[riskIndex];
    // A hex number, not a Color: materialFor caches by this value, and every Color object would share one key.
    const plotInk=parcelRisk ? new THREE.Color().fromBufferAttribute(parcelRisk,0).getHex() : showSite ? 0xe0e5ea : 0x9ac4e7;
    pointsAtGroup = Boolean(selected?.some(name => groupNames.has(name)));
    if (current.profiles && !reliefPlan) reliefPlan = createReliefPlan();
    if (reliefPlan) reliefPlan.visible = showSite && Boolean(current.profiles);
    let treesShown=false;
    // A floor plan cuts the building like a drawing: 1.2 m above that floor of the west block (`plan` 1 = ground floor).
    // A prototype shows in its own dwelling, with the building cut at `cut` metres and its furniture in place.
    const prototype = selected?.find(name => name.startsWith("prototipo_"));
    const spot = current.spot;
    const zoned = current.id === "zonificacion" && !filter ? Number(choice) : 0;
    const plan = spot ? spot.level : zoned || (mode() === "free" ? Number(planPick?.value || 0) : 0);
    zoningFloors.forEach((group, i) => { group.visible = i + 1 === zoned; });
    const height = prototype ? sections.find(s => s.focus === prototype).cut : spot?.level ? floorOf(spot) + 1.5 : plan ? planFloors[plan - 1] + 1.2 : undefined;
    for (const [item, { group }] of spots) group.visible = item === spot;
    if (height !== undefined) cutPlane.constant = named.get("edificio").localToWorld(new THREE.Vector3(0, height, 0)).y;
    wash.visible = Boolean(prototype);
    showFurniture(prototype ?? (plan && !filter ? String(plan) : undefined));
    for (const { object, names, role, sourceMaterial, sourceGeometry, draped, risk } of renderables) {
      object.geometry=draped ?? sourceGeometry;
      const highlighted = Boolean(hasAny(names, selected) || hasAny(names, shown));
      object.visible = (Boolean(filter) && highlighted) || !hasAny(names, current.hide);
      if (hasAny(names, exteriorParts)) {
        object.visible = object.visible && !current.profiles && (!filter || filter === "terreno" || highlighted);
        object.material = sourceMaterial;
        continue;
      }
      // The original slab remains a reference for framing and map votes only.
      if (names.has("terreno")) { object.visible=false; continue; }
      // Each prototype repeats a dwelling of the building, so it shows only in its own section. The roof plate closes the building and lifts off where levels are studied.
      if (!highlighted && (names.has("prototipos") || (names.has("azotea") && selected?.length))) object.visible = false;
      const cut=cuts.find(c=>names.has(c.node));
      const contour=names.has("curvas_nivel");
      // The building stays over the relief as a ghost, so the contours read through it.
      if (current.profiles) object.visible=names.has("estudio_relieve") || (names.has("edificio") && object.visible);
      if (cut || contour) object.visible=Boolean(current.profiles);
      if(current.layers?.some(l=>names.has(l.node)) && !names.has(choice))object.visible=false;
      // The model's trees only tell where trees show; the code-built ones stand in for them.
      if(names.has("arboles")){treesShown||=object.visible;object.visible=false;}
      const reliefPart=Object.keys(reliefMats).find(key=>names.has(key));
      if (reliefPart) {
        const side=reliefPart==="base_del_relieve";
        object.visible=true;
        object.material=current.profiles ? reliefMats[reliefPart]
          : !side && showSite && !parcelRisk ? yard : materialFor(object,"surface",false,false,sourceMaterial,side ? 0x7797b1 : plotInk);
        continue;
      }
      const centroidStudy=current.id==="centroide";
      const ink=cut ? (cut.node===choice ? cut.color : "#828993") :
        contour ? "#476e69" :
        centroidStudy && names.has("centroide") ? "#be5b2e" :
        sourceMaterial?.name==="Revit vidrio" ? null : current.zones?.find(z=>hasAny(names,z.parts))?.color;
      object.material = materialFor(
        object, selected?.length && !highlighted && !(prototype && names.has("edificio")) ? "ghost" : role, highlighted,
        hasAny(names, ["contexto", "calles", "arbolado_barrio"]), sourceMaterial, ink,
      );
      if (height !== undefined && names.has("edificio")) object.material = clipped(object.material, /muro|ladrillo/.test(object.name));
      if (prototype && names.has(prototype)) inFront(object);
      if(risk && riskIndex>=0){object.geometry=risk.geometry;risk.geometry.setAttribute("color",risk.colors[riskIndex]);object.material=riskMaterial;}
    }
    const strip=greenStrip.risk, painted=strip && riskIndex>=0;
    if(painted)strip.geometry.setAttribute("color",strip.colors[riskIndex]);
    greenStrip.object.geometry=painted ? strip.geometry : greenStrip.sourceGeometry;
    greenStrip.object.material=painted ? riskMaterial : greenStrip.sourceMaterial;
    transition.visible=!current.profiles;
    // Streets keep their asphalt in every section that shows the neighborhood, even when its houses fade.
    streets.visible=!current.profiles && !current.hide.includes("calles") && (!filter || filter==="calles");
    groundLid.visible=!current.profiles && groundStorey.some(r=>r.object.visible && !r.object.material.transparent);
    grass.visible=showSite && !current.profiles && (!filter || ["terreno","jardin"].includes(filter));
    access.group.visible=showSite && !current.profiles && (!filter || ["terreno","estacionamiento"].includes(filter));
    // The fence stands on the property line, so the painted line only shows while there is no fence.
    if(access.group.visible)for(const {object,names} of renderables)if(names.has("poligono"))object.visible=false;
    for(const [id,group] of zoneGroups)group.visible=id===current.id;urbanGroup.visible=Boolean(current.photos);if(!current.photos && hot!==null)setHot(null);
    infraGroup.visible=Boolean(current.layers?.some(l=>l.points));
    emphasized=infraGroup.visible && infraParts.has(choice) ? choice : null;
    for(const [node,{group}] of infraParts)group.visible=!emphasized || node===emphasized;
    // Trees are solid, except over layers or pins they would cover; the flora study shows only the chosen species solid and tinted.
    const faint=current.flora || current.layers || current.photos;
    floraGroup.visible=Boolean(current.flora) || treesShown;faunaGroup.visible=streets.visible && !filter;
    for(const {node,materials} of treeMaterials)for(const m of materials){
      const chosen=current.flora && node===choice;
      m.opacity=!faint || chosen ? 1 : current.flora ? .07 : .28;
      // Nearly invisible trees must not hide the chosen ones behind them.
      m.depthWrite=!current.flora || chosen;
    }
    for(const [node,leaf] of floraTints)leaf.emissiveIntensity=current.flora && node===choice ? .35 : 0;
    const wasSun=solar.visible;
    solar.visible=nightLights.visible=mode()==="sun";if(wasSun && !solar.visible)lightUp(0);if(!solar.visible){scene.background.copy(daySky);sky.color.copy(daySky);sky.groundColor.copy(dayGround);sky.intensity=1.5;key.color.set(0xffffff);key.intensity=2;}trace.visible=["trace","morph","garden","planted","built"].includes(mode());
    // Risk maps and the contour study are read by their colour, so nothing shades them.
    const shaded=!current.mapRadius && !current.profiles;
    key.castShadow=shaded;gl.shadowMap.needsUpdate=true;
    for(const {object,names,role} of renderables){
      if(solar.visible && (names.has("sol")||names.has("vientos")))object.visible=false;
      object.castShadow=shaded&&role!=="mark"&&!names.has("terreno")&&!object.material.transparent;
      object.receiveShadow=shaded&&role!=="mark";
    }
    // Plans, dwellings and the floors pulled apart are seen from above, without their ceiling: their shade is lifted so the rooms read.
    light.lift.value=height===undefined && mode()!=="levels" ? 1 : .2;
    sky.intensity=solar.visible?.68:1.5;
    play.hidden=reduced.matches;clock.hidden=!solar.visible;
    if(!solar.visible){key.position.set(-100,200,115);key.target.position.set(0,0,0);key.color.set(0xffffff);key.intensity=2;}
    queueDraw();
  }

  function enableControls() {
    flight = null;spin = 0;
    // Once landed, the scene can afford the sharpness that a slow flight gave up; only the turning cover keeps it low.
    slow = pixelRatio < fullRatio;
    if (slow && !(mode() === "orbit" && moving())) { pixelRatio = fullRatio;gl.setPixelRatio(pixelRatio); }
    controls.target.copy(aim);
    controls.enableDamping = mode() === "free" && !reduced.matches;
    controls.enabled = true;
    controls.update();
    queueDraw();
  }

  function moveCamera(position, target, subjectBounds, animate) {
    planned = { position, target, bounds: subjectBounds };
    const lens = viewport ? setFrame() : frame;
    if (animate) return glide(position, target, lens);
    Object.assign(frame, lens);
    camera.position.copy(position);
    aim.copy(target);
    enableControls();
  }
  // Metres from a point to the building's outline in plan; 0 inside it.
  function wallGap(point) {
    const p = point.clone().applyMatrix4(toLocal), a = p.x - toParcel.x, b = p.z - toParcel.z;
    if (footprint.some(ring => inRing(ring, a, b))) return 0;
    return Math.min(...footprint.flatMap(ring => ring.map(([x, z], i) => {
      const [u, v] = ring[(i + 1) % ring.length], dx = u - x, dz = v - z;
      const t = THREE.MathUtils.clamp(((a - x) * dx + (b - z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x + t * dx - a, z + t * dz - b);
    })));
  }
  function glide(position, target, lens, from = poseOf(camera.position, aim, frame)) {
    const goal = poseOf(position, target, lens);
    if (reduced.matches) { applyPose(goal, camera.position, aim, frame);return enableControls(); }
    flight = flyTo(goal, from, flight);
    // The camera flies over the building, never through it; a view that starts or ends low near its walls narrows the slope.
    flight.reach = Math.min(25, ...[position, camera.position].filter(p => p.y < roofTop).map(wallGap));
    controls.enabled = false;
    queueDraw();
  }
  // S8: choosing a species flies the camera to its sample group (`focus`), seen at an angle from the street: straight from the south the camera would stand inside the building.
  function frameSpecies(node) {
    const box = floraFrames.get(node)?.clone();
    if (!box || box.isEmpty()) return;
    box.expandByVector(new THREE.Vector3(3, 0, 3)).max.y += 9;
    if (controls.enabled) aim.copy(controls.target);
    const target = box.getCenter(new THREE.Vector3()), from = at([14, 13]).sub(at([0, 0])).setY(9);
    moveCamera(target.clone().add(from), target, box, !reduced.matches);
  }

  const picked = new Map();
  function apply(section, first = false) {
    if (!section) return;
    // A carousel item reframes its section on its own node (highlighted, rest ghosted, unless the item sets isolate/show) and camera.
    const item = section.carousel?.[picked.get(section.id) ?? 0];
    if (item) section = { ...section, focus: item.node ?? section.focus, isolate: item.isolate ?? (item.node ? [item.node] : section.isolate),
      show: item.show ?? (item.node ? [] : section.show), camera: item.camera ?? section.camera, target: item.target ?? section.target, spot: item.area && item };
    if (controls.enabled) aim.copy(controls.target);
    controls.enabled = false;
    if (!first) dissolve();
    motion?.kill();
    for (const { node, origin } of floors) node.position.copy(origin);

    current = section;
    inspected=null;
    if(section.profiles){
      const output=document.querySelector(".relief-tools output");if(output)output.textContent="Las cotas se expresan en metros respecto al nivel 0.";
    }
    if(relief)relief.scale.y=section.profiles ? verticalScale : 1;
    // Never orbit below the ground.
    controls.maxPolarAngle=section.profiles ? Math.PI*.497 : Math.PI*.48;
    manualView = false;
    elapsed = 0;
    sketch = 0;
    for (const { draped, names } of renderables) if (hasAny(names, sketchMarks)) draped.setDrawRange(0, Infinity);
    const effect = mode();
    const animate = !first && !reduced.matches, stagger = animate && Boolean(window.gsap);
    if (stagger) motion = window.gsap.timeline({ onUpdate: queueDraw });
    if (isolate) isolate.value = "";
    if (planPick) planPick.value = "0";
    if (freeTools) freeTools.hidden = effect !== "free";
    canvas.style.touchAction = effect === "free" ? "none" : "pan-y";
    controls.enablePan = effect === "free";
    canvas.dataset.section = section.id;
    canvas.dataset.mode = effect;
    if (caption) caption.textContent = section.sceneCaption ?? `${section.label} · Maqueta de estudio`;
    styleScene();
    scrubProgress = progress?.id === section.id ? progress.value : 0;
    updateScrub();

    model.updateMatrixWorld(true);
    const subject = section.spot ? spots.get(section.spot).box : section.focus ? bounds(section.focus) : null;
    const center = subject && !subject.isEmpty() ? subject.getCenter(new THREE.Vector3()) : new THREE.Vector3();
    const position = new THREE.Vector3(...section.camera).add(center);
    const target = new THREE.Vector3(...(section.target ?? section.lookAt ?? [0, 0, 0])).add(center);
    const subjectBounds = (subject && !subject.isEmpty() ? subject : siteBounds).clone();
    if (effect === "levels" && floors.length > 0) subjectBounds.max.y += floorGap * (levels.length - 1);
    moveCamera(position, target, subjectBounds, animate);

    if (effect === "levels") {
      for (const { node, origin, delta } of floors) {
        const { x, y, z } = origin.clone().add(delta);
        if (stagger) motion.to(node.position, { x, y, z, duration: 1.5, ease: "power3.inOut" }, 0.25);
        else node.position.set(x, y, z);
      }
    } else if (effect === "growth" && stagger) {
      // Toggle renderables as well as groups: an exported level may itself be a mesh.
      const stages = [...levels, ...spanningParts];
      const visible = renderables.filter(({ object }) => object.visible);
      for (const { object, names } of visible) {
        const stage = stages.findIndex(name => names.has(name));
        if (stage === -1) continue;
        object.visible = false;
        motion.set(object, { visible: true }, 0.5 + 0.3 * Math.min(stage, levels.length));
      }
    }
    queueDraw();
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    viewport = { width: rect.width, height: rect.height };
    gl.setSize(rect.width, rect.height, false);
    if (tour?.active) { tour.lens(rect.width / rect.height);return queueDraw(); }
    const lens = setFrame();
    Object.assign(frame, lens);
    if (flight) for (const pose of [flight.at, flight.lead, flight.goal]) pose.splice(6, 3, lens.x, lens.y, lens.zoom);
    queueDraw();
  }

  // Clicking a wall of the building opens the Blokey bubble. The face under the pointer decides: plates, roof and cores do not count.
  const shown = object => { for (let n = object; n; n = n.parent) if (!n.visible) return false; return true; };
  const buildingParts = renderables.filter(r => r.object.isMesh && hasAny(r.names, ["edificio", "prototipos"])).map(r => r.object);
  const wallsClickable = () => !current?.profiles && !current?.flora && !infraGroup.visible && buildingParts.some(shown);
  function aimRay(event) {
    const rect = canvas.getBoundingClientRect();
    point.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    camera.updateMatrixWorld();
    ray.setFromCamera(point, camera);
  }
  function wallUnderRay() {
    // Ghosted parts are only context, so the ray goes through them.
    const hit = ray.intersectObjects(buildingParts.filter(o => shown(o) && o.material.opacity > 0.3), false)[0];
    return Boolean(hit) && isWall(hit.object.name, hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y);
  }

  const ray = new THREE.Raycaster();
  const point = new THREE.Vector2();
  let pointerStart;
  canvas.addEventListener("pointerdown", event => {
    pointerStart = (current?.profiles || infraGroup.visible || current?.flora || (mode() === "free" && isolate) || wallsClickable()) && controls.enabled && event.isPrimary && event.button === 0
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : undefined;
  });
  function isClick(event) {
    return pointerStart?.id === event.pointerId
      && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) < 6;
  }
  canvas.addEventListener("pointermove", event => {
    if (!isClick(event)) pointerStart = undefined;
    if (event.buttons || event.pointerType === "touch") return;
    let wall = false;
    if (controls.enabled && wallsClickable()) { aimRay(event);wall = wallUnderRay(); }
    canvas.style.cursor = wall ? "pointer" : "";
    canvas.title = wall ? "Muro de Blokey: clic para conocerlo" : "";
  });
  canvas.addEventListener("pointercancel", () => { pointerStart = undefined; });
  canvas.addEventListener("pointerup", event => {
    const clicked = controls.enabled && isClick(event);
    pointerStart = undefined;
    if (!clicked) return;
    aimRay(event);
    if(current.flora){
      let node=ray.intersectObject(treeGroup,true)[0]?.object;while(node && !node.userData.species)node=node.parent;
      if(node)document.querySelector("#"+current.id+" .study-choices button[data-node='"+node.userData.species+"']")?.click();
      return;
    }
    if(infraGroup.visible){
      const hit=ray.intersectObjects([...infraParts.values()].filter(p=>p.group.visible).map(p=>p.group),true)[0];
      let node=hit?.object;while(node && !node.userData.infra)node=node.parent;
      if(node)document.querySelector("#"+current.id+" .study-choices button[data-node='"+node.userData.infra+"']")?.click();
      return;
    }
    if(current.profiles){
      const hit=ray.intersectObjects([...cuts.map(c=>c.object),reliefSurface,reliefMargin,named.get("base_del_relieve")].filter(Boolean),true)[0];
      if(hit){
        const cut=cuts.find(c=>c.object===hit.object || c.object.getObjectById(hit.object.id));
        if(cut){selectCut(cut.node);return;}
        if(hit.object===reliefSurface || hit.object===reliefMargin){
          inspected=hit.point.clone();inspected.y/=verticalScale;
          const value=inspected.y.toLocaleString("es-MX",{minimumFractionDigits:1,maximumFractionDigits:1}).replace("-","−");
          heightPin.textContent=hit.object===reliefSurface ? "≈ "+value+" m" : "Sin cota determinada";
          document.querySelector(".relief-tools output").textContent=hit.object===reliefSurface ? "Cota estimada del punto: "+value+" m." : "Fuera del intervalo documentado por las curvas.";
          queueDraw();
        }
      }
      return;
    }
    if (wallsClickable() && wallUnderRay()) { openBlokey(event.clientX, event.clientY);return; }
    if (mode() !== "free") return;
    const hit = ray.intersectObjects([...picks.keys()].filter(object => object.visible), false)[0];
    if (!hit) return;
    const choice = picks.get(hit.object);
    isolate.value = isolate.value === choice ? "" : choice;
    styleScene();
  });

  document.addEventListener("study:choice", e=>{
    if(current?.id!==e.detail.id)return;
    dissolve();
    sketch=0;
    styleScene();
    if(current.flora)frameSpecies(e.detail.node);
  });
  // The interior tour: the same scene seen by someone who walks through it.
  let tour, opening;
  const edificio = named.get("edificio"), rendersList = sections.flatMap(s => s.carousel ?? []).filter(c => c.area && c.level);
  const planPoint = new THREE.Vector3(), outside = JSON.parse(edificio.userData.outline);
  const insideBuilding = (x, z) => outside.some(([outline, ...holes]) => inRing(outline, x, z) && !holes.some(hole => inRing(hole, x, z)));
  // Level (1 to 4) of a point of the building's own axes; the west block stands left of x = 4.
  const levelAt = p => { const list = p.x < 4 ? planFloors : eastFloors; return Math.max(1, list.filter(y => y < p.y + 1).length); };
  // Where a visit can start outdoors: standing point and what it looks at, in the building's plan metres.
  const outdoors = [
    { label: "Estacionamiento", note: "Frente a la escalinata del acceso oriente", view: [[60.8, -8.7], [44.2, -7]] },
    { label: "Patio central", note: "Entre los dos edificios", image: "renders/patio-central.webp", view: [[13.6, 3.4], [27.3, -3]] },
  ];
  // The model has no door in the glazing of these two entrances, so during the tour one pane of each slides open: its two ends in plan.
  const entrances = [[[43.66, -12.33], [43.82, -10.13]], [[27.23, -4.29], [27.39, -1.65]]], panes = [];
  let tourLevel, tourSpot = new THREE.Vector3(1e9, 0, 0);
  function tourFurniture() {
    for (const [name, group] of furnitureSets) {
      group.visible = name === String(tourLevel);
      if (!group.visible) continue;
      for (const batch of group.children) {
        batch.material = batch.userData.whole;
        // Small pieces disappear in the distance, where nobody could tell them.
        const { spots } = batch.userData;
        for (let i = 0; i < spots.length; i += 2) batch.setVisibleAt(i / 2, spots[i].distanceTo(tourSpot) < 9 + spots[i + 1] * 34);
      }
    }
  }
  const skyDome = makeSky(key.position, Math.min(900, camera.far * .8));
  skyDome.visible = false;scene.add(skyDome);
  async function openTour() {
    const draco = new DRACOLoader().setDecoderPath(decoderPath);
    try {
      const { scene: file } = await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL("../modelo/recorrido.glb", import.meta.url).href);
      let rows;file.traverse(o => { if (o.userData.doors) rows = JSON.parse(o.userData.doors); });
      const solid = file.getObjectByName("colision");
      file.visible = false;edificio.add(file);file.updateMatrixWorld(true);
      const doors = readDoors(file, rows);
      const glazing = glassParts.map(p => p.object).filter(o => /^nivel_1_/.test(o.name));
      for (const [from, to] of entrances) {
        const width = Math.hypot(to[0] - from[0], to[1] - from[1]), axis = new THREE.Vector3((to[0] - from[0]) / width, 0, (from[1] - to[1]) / width), foot = new THREE.Vector3(from[0], 0, -from[1]), local = new THREE.Vector3();
        const inside = p => {
          edificio.worldToLocal(local.copy(p)).sub(foot);
          const along = local.x * axis.x + local.z * axis.z;
          return along > -.02 && along < width + .02 && Math.abs(local.x * axis.z - local.z * axis.x) < .14 && local.y < 2;
        };
        const mesh = glazing.find(o => { const parts = split(o, inside);if (parts) panes.push({ mesh: o, whole: o.geometry, ...parts });return parts; });
        if (!mesh) { console.warn("No glass pane to open at", from);continue; }
        solid.geometry = split(solid, inside)?.rest ?? solid.geometry;
        const pane = panes.at(-1), object = pane.object = new THREE.Mesh(pane.piece, mesh.material);
        mesh.matrixWorld.decompose(object.position, object.quaternion, object.scale);object.updateMatrixWorld();file.attach(object);
        pane.piece.computeBoundingBox();
        doors.push({ object, slides: true, half: false, at: foot.setY(pane.piece.boundingBox.min.y), axis, width });
      }
      solid.removeFromParent();
      const leaves = new Map();
      for (const { object } of doors) object.traverse(o => {
        if (!o.isMesh) return;
        o.geometry.computeVertexNormals();
        const name = o.material.name;
        if (!leaves.has(name)) leaves.set(name, dress(new THREE.MeshStandardMaterial({ color: o.material.color, side: THREE.DoubleSide, flatShading: true, ...(name === "Revit vidrio" && { transparent: true, opacity: .3, depthWrite: false, roughness: .06 }) }), name.replace("Revit ", ""), { box: true, glow: .42 }));
        o.material = leaves.get(name);o.receiveShadow = true;
      });
      const spots = rendersList.map(item => {
        const ring = item.area.map(([x, y]) => edificio.localToWorld(new THREE.Vector3(x, floorOf(item), -y))), xs = ring.map(p => p.x), zs = ring.map(p => p.z), flat = ring.map(p => [p.x, p.z]);
        return { label: item.label, note: item.place, group: zoning[item.level - 1].label, image: item.src, y: ring[0].y, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], inside: (x, z) => inRing(flat, x, z), view: item.view?.map(([x, y]) => edificio.localToWorld(new THREE.Vector3(x, floorOf(item), -y))) };
      });
      const ground = (x, z) => {
        planPoint.set(x, 0, z).applyMatrix4(toLocal);
        if (insideBuilding(planPoint.x, planPoint.z)) return -Infinity;
        const on = districtFacets.length && x > siteBounds.min.x + 1 && x < siteBounds.max.x - 1 && z > siteBounds.min.z + 1 && z < siteBounds.max.z - 1;
        if (!on) return -Infinity;
        const paved = within(parking.walk, planPoint.x, planPoint.z) ? walkTop : within(parking.road, planPoint.x, planPoint.z) ? roadTop : streetLift(planPoint);
        return relief.parent.localToWorld(new THREE.Vector3(planPoint.x, groundHeight(planPoint) + paved, planPoint.z)).y;
      };
      spots.unshift(...outdoors.map(({ view, ...spot }) => {
        const [from, to] = view.map(([x, y]) => edificio.localToWorld(new THREE.Vector3(x, 0, -y)));
        return { ...spot, group: "Exterior", box: [from.x, from.z, from.x, from.z], at: { x: from.x, y: ground(from.x, from.z), z: from.z, yaw: Math.atan2(from.x - to.x, from.z - to.z) } };
      }));
      tour = makeTour({ camera, canvas, solid: [solid, ...["Teak", "Metal", "Stone"].map(part => named.get("jardin_" + part))], doors, spots, draw: queueDraw, ground,
        labels: { look: "Entra por la escalinata o elige otro inicio en «Ir a…». Haz clic en la vista para mirar con el ratón.", touch: "Entra por la escalinata o elige otro inicio en «Ir a…». Mueve el círculo para caminar y arrastra la vista para mirar." },
        room(x, y, z) {
          const p = edificio.worldToLocal(planPoint.set(x, y, z)), level = levelAt(p), at = [p.x, -p.z];
          // Two views of one room share its name: "Biblioteca", without what each picture shows.
          const [here, other] = rendersList.filter(c => c.level === level && inRing(c.area, ...at));
          const known = (other ? here.label.split(":")[0] : here?.label) ?? Object.entries(zoning[level - 1].areas).find(([, places]) => within(places, ...at))?.[0];
          // Upper rooms reach out past the ground floor.
          if (!known && !insideBuilding(p.x, p.z)) return {};
          return { name: known ?? "Circulación", level: zoning[level - 1].label + " · Edificio " + (p.x < 4 ? "poniente" : "oriente") };
        },
        near(x, y, z) {
          const p = edificio.worldToLocal(planPoint.set(x, y, z)), level = levelAt(p);
          if (level === tourLevel && p.distanceTo(tourSpot) < 2) return;
          tourLevel = level;tourSpot.copy(p);tourFurniture();
        },
        leave() {
          scene.matrixWorldAutoUpdate = true;touring.value = 0;for (const { mesh, whole } of panes) mesh.geometry = whole;for (const { object } of glassParts) object.material.opacity = .38;
          skyDome.visible = file.visible = false;tourLevel = undefined;tourSpot.set(1e9, 0, 0);
          for (const group of furnitureSets.values()) for (const batch of group.children) {
            if (batch.userData.cut) batch.material = batch.userData.cut;
            for (let i = 0; i < batch.userData.spots.length; i += 2) batch.setVisibleAt(i / 2, true);
          }
          furnished = null;aim.copy(planned.target);
          apply(sections.find(s => s.id === (document.documentElement.dataset.section ?? sections[0].id)), true);resize();
        } });
      // `view` in sections.json is [where to stand, where to look], for rooms whose best view the tour cannot find alone.
      for (const spot of spots) if (spot.view) {
        const [from, to] = spot.view, at = tour.solid.nearest(from.x, from.z, from.y + .4);
        if (at) spot.at = { ...at, yaw: Math.atan2(at.x - to.x, at.z - to.z) };
      }
      tour.scene = file;
    } finally { draco.dispose(); }
  }
  document.addEventListener("tour:start", async event => {
    if (opening || tour?.active || canvas.dataset.ready !== "true") return;
    const { label, state } = event.detail ?? {};
    opening = true;state?.("loading");
    try {
      furniture ??= loadFurniture();
      if (!tour) await openTour();
      await furniture;
      dissolve();motion?.kill();flight = null;controls.enabled = false;
      apply({ ...sections.at(-1), effect: "tour", id: current.id, show: [] }, true);
      controls.enabled = false;touring.value = 1;styleTour();
      tour.scene.visible = skyDome.visible = true;
      tour.start(tourSpots(label));
      // Only the visitor, the sky and the doors move: placing thousands of still pieces on every frame is what slows phones down.
      scene.updateMatrixWorld(true);scene.matrixWorldAutoUpdate = false;
      state?.("ready");queueDraw();
    } catch (error) { console.warn("Tour not loaded", error);state?.("failed"); }
    opening = false;
  });
  const tourSpots = label => label ? tour.spots.find(s => s.label === label) : undefined;
  // Everything at its place, except what only helps from the outside.
  function styleTour() {
    groundLid.visible = false;
    for (const { mesh, rest, object } of panes) { mesh.geometry = rest;object.material = mesh.material; }
    for (const { object, names } of renderables) if (names.has("edificio") && /_puerta_/.test(object.name)) object.visible = false;
    for (const { pin } of zonePins) pin.hidden = true;
    light.lift.value = .85;scene.traverse(o => { if (o.material?.transparent) o.material.forceSinglePass = true; });
    // Seen from inside, glass is there for its reflections.
    for (const { object } of glassParts) object.material.opacity = .13;
  }
  let progress, arrival;
  document.addEventListener("study:progress", e => {
    progress = e.detail;
    if (current?.id !== e.detail.id || !current.scrub) return;
    scrubProgress = e.detail.value;
    updateScrub();
  });
  document.addEventListener("study:section", event => {
    const section = event.detail.section;
    // Fast scrolling skips the sections in between, so the camera heads straight for where the reader stops.
    clearTimeout(arrival);
    arrival = setTimeout(() => { if (section.id !== current?.id && !tour?.active) apply(section); }, 110);
  });
  document.addEventListener("study:item", e => {
    picked.set(e.detail.id, e.detail.index);
    if (current?.id === e.detail.id) apply(sections.find(s => s.id === e.detail.id));
  });
  isolate?.addEventListener("change", styleScene);
  // Choosing a floor plan looks down on the building from almost straight above.
  planPick?.addEventListener("change", () => {
    styleScene();
    if (planPick.value === "0" || !controls.enabled) return queueDraw();
    const center = bounds("edificio").getCenter(new THREE.Vector3());
    glide(new THREE.Vector3(.02, 1, .3).setLength(modelSize * .32).add(center), center, { ...frame });
  });
  reduced.addEventListener("change", () => {
    if (current) apply(current, true);
  });
  // The sun and relief studies use shaders and textures of their own: prepare them while loading, or the first visit freezes.
  const studies = sections.filter(section => section.effect === "sun" || section.profiles);
  for (const section of studies) { apply(section, true);await gl.compileAsync(scene, camera); }
  // One small render each also covers what compileAsync skips: shadow passes and texture uploads.
  for (const section of studies) { apply(section, true);gl.shadowMap.needsUpdate = true;gl.render(scene, camera); }
  apply(sections.find(section => section.id === document.documentElement.dataset.section) ?? sections[0], true);
  viewTools.hidden = false;
  resize();
  new ResizeObserver(resize).observe(canvas);
  canvas.dataset.ready = "true";
}


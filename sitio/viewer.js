import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const categories = {
  terreno: "Terreno", poligono: "Poligonal", contexto: "Contexto urbano", calles: "Calles",
  arboles: "Árboles", jardin: "Jardín", ruta_accesible: "Ruta accesible",
  edificio: "Edificio", nivel_1: "Nivel 1", nivel_2: "Nivel 2", nivel_3: "Nivel 3",
  nivel_4: "Nivel 4", azotea: "Azotea", nucleo_escaleras: "Escaleras", elevadores: "Elevadores",
  muros_RF60: "Muros RF60", muros_RF120: "Muros RF120",
  zona_vivienda_A: "Vivienda A", zona_vivienda_B: "Vivienda B", zona_vivienda_C: "Vivienda C",
  zona_talleres: "Talleres", zona_amenidades: "Amenidades", zona_comunes: "Espacios comunes",
  control_acceso: "Control de acceso",
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`prototipo_${i + 1}`, `Prototipo ${i + 1}`])),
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
const zoneColors = {
  zona_vivienda_A: 0x75b6e4, zona_vivienda_B: 0x2776bb, zona_vivienda_C: 0x153c82,
  zona_talleres: 0x258fa9, zona_amenidades: 0x006e8f, zona_comunes: 0x4465aa,
  control_acceso: 0x00295b, azotea: 0x91acc8,
};
const zoneNames = Object.keys(zoneColors);
const hasAny = (names, keys) => keys?.some(key => names.has(key));
// S9: low-poly flora and fauna share three unit geometries, scaled per piece, and flat-shaded materials.
const ball = new THREE.IcosahedronGeometry(1, 1), stick = new THREE.CylinderGeometry(1, 1, 1, 6), spike = new THREE.ConeGeometry(1, 1, 5);
const lowPoly = (color, side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, side });
function piece(geometry, material, [x, y, z], [sx, sy, sz], [rx, ry, rz] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.rotation.set(rx, ry, rz);
  return mesh;
}
// PRE-06 fauna, facing +X, about 1 unit long; `size` enlarges each kind so it reads from the section camera, `lift` sets it below/on the water.
export const faunaModels = {
  "fauna-ajolote": { size: 2.6, count: 4, lift: -0.35, parts: () => {
    const skin = lowPoly(0xeea5b3), gill = lowPoly(0xc94f6d), eye = lowPoly(0x2a2224);
    return [piece(ball, skin, [0, 0.13, 0], [0.42, 0.12, 0.14]), piece(ball, skin, [0.44, 0.15, 0], [0.15, 0.1, 0.17]),
      piece(ball, skin, [-0.55, 0.14, 0], [0.3, 0.09, 0.03]),
      ...[-1, 1].flatMap(s => [0, 1, 2].map(k => piece(spike, gill, [0.36, 0.2, s * 0.15], [0.03, 0.18, 0.03], [s * (0.5 + 0.45 * k), 0, 0.4]))),
      ...[[0.22, 1], [0.22, -1], [-0.22, 1], [-0.22, -1]].map(([x, s]) => piece(stick, skin, [x, 0.06, s * 0.16], [0.025, 0.14, 0.025], [s * 1.1, 0, 0])),
      ...[-1, 1].map(s => piece(ball, eye, [0.53, 0.2, s * 0.08], [0.025, 0.025, 0.025]))];
  } },
  "fauna-rana": { size: 2, count: 4, lift: 0.14, parts: () => {
    const pad = lowPoly(0x4f8a3a), frog = lowPoly(0x6f9b3c), eye = lowPoly(0xd9c25a);
    return [piece(stick, pad, [0, 0, 0], [0.55, 0.02, 0.55]), piece(ball, frog, [0, 0.16, 0], [0.3, 0.16, 0.24]),
      piece(ball, frog, [0.22, 0.2, 0], [0.15, 0.11, 0.18]),
      ...[-1, 1].flatMap(s => [piece(ball, eye, [0.27, 0.31, s * 0.09], [0.06, 0.06, 0.06]), piece(ball, frog, [-0.18, 0.1, s * 0.22], [0.2, 0.06, 0.08], [0, s * 0.5, 0])])];
  } },
  "fauna-acocil": { size: 3, count: 5, lift: -0.2, parts: () => {
    const shell = lowPoly(0xb4532a), dark = lowPoly(0x7d3a1e);
    return [piece(ball, shell, [0, 0.08, 0], [0.22, 0.07, 0.09]), piece(ball, shell, [-0.25, 0.07, 0], [0.12, 0.055, 0.08]),
      piece(ball, shell, [-0.38, 0.06, 0], [0.08, 0.045, 0.07]), piece(ball, dark, [-0.48, 0.05, 0], [0.05, 0.02, 0.1]),
      ...[-1, 1].flatMap(s => [piece(stick, shell, [0.28, 0.08, s * 0.08], [0.015, 0.18, 0.015], [0, s * 0.4, -Math.PI / 2]),
        piece(ball, dark, [0.42, 0.08, s * 0.13], [0.07, 0.03, 0.04], [0, s * 0.4, 0]),
        piece(stick, dark, [0.4, 0.12, s * 0.03], [0.006, 0.4, 0.006], [0, s * 0.2, -1.3])])];
  } },
  "fauna-pato": { size: 2.2, count: 3, lift: 0.1, parts: () => {
    const body = lowPoly(0x7b5b3a), wing = lowPoly(0x5d4630), bill = lowPoly(0xc8b13a);
    return [piece(ball, body, [0, 0.18, 0], [0.3, 0.15, 0.18]), piece(ball, wing, [-0.03, 0.25, 0], [0.22, 0.08, 0.17]),
      piece(ball, wing, [-0.3, 0.24, 0], [0.1, 0.04, 0.1]), piece(ball, body, [0.26, 0.38, 0], [0.1, 0.1, 0.09]),
      piece(ball, bill, [0.38, 0.36, 0], [0.08, 0.025, 0.045])];
  } },
  "fauna-garza": { size: 2, count: 3, lift: 0, parts: () => {
    const white = lowPoly(0xf4f4ef), leg = lowPoly(0x2b2b2b), beak = lowPoly(0xe2b52b);
    return [...[-1, 1].map(s => piece(stick, leg, [0, 0.45, s * 0.05], [0.012, 0.9, 0.012])),
      piece(ball, white, [0, 1, 0], [0.28, 0.16, 0.14], [0, 0, 0.25]),
      piece(stick, white, [0.22, 1.2, 0], [0.03, 0.36, 0.03], [0, 0, -0.5]), piece(stick, white, [0.27, 1.5, 0], [0.028, 0.3, 0.028], [0, 0, 0.4]),
      piece(ball, white, [0.22, 1.66, 0], [0.07, 0.05, 0.05]), piece(spike, beak, [0.36, 1.65, 0], [0.02, 0.2, 0.02], [0, 0, -Math.PI / 2])];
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

export async function start(sections) {
  const canvas = document.querySelector("canvas");
  const caption = document.querySelector("#scene-caption");
  const freeTools = document.querySelector("#free-tools");
  const isolate = document.querySelector("#isolate");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true });
  gl.setPixelRatio(Math.min(devicePixelRatio, 1.6));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  const sky = new THREE.HemisphereLight(0xffffff, 0xabb4c1, 1.5);
  scene.add(sky);
  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.position.set(-100, 200, 115);
  scene.add(key);

  const decoder = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/");
  let model;
  try {
    ({ scene: model } = await new GLTFLoader().setDRACOLoader(decoder).loadAsync(new URL("../modelo/maqueta.glb", import.meta.url).href,event=>{
      if(caption)caption.textContent=event.lengthComputable && event.total
        ? "Cargando maqueta · "+Math.round(100*event.loaded/event.total)+"%"
        : "Cargando maqueta · "+Math.round(event.loaded/1024)+" KB";
    }));
  } finally {
    decoder.dispose();
  }
  scene.add(model);
  model.updateMatrixWorld(true);

  const named = new Map();
  const renderables = [];
  model.traverse(object => {
    if (object.name && !named.has(object.name)) named.set(object.name, object);
    if (!object.isMesh && !object.isLine && !object.isPoints) return;
    const names = new Set();
    for (let node = object; node; node = node.parent) names.add(node.name);
    const role = hasAny(names, markNames) ? "mark" : hasAny(names, surfaceNames) ? "surface" : "solid";
    renderables.push({ object, names, role, sourceMaterial: object.material, zone: zoneNames.find(name => names.has(name)) });
  });

  const bounds = name => new THREE.Box3().setFromObject(named.get(name) ?? model);
  const siteBounds = bounds("terreno");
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
  let verticalScale=4, inspected=null;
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

  const styles = new Map();
  function materialFor(object, role, highlighted, zone, district, sourceMaterial, ink) {
    const type = object.isMesh ? "mesh" : object.isLine ? "line" : "points";
    const leaf = /^(?:Site foliage|District (?:foliage|crown))$/.test(sourceMaterial?.name);
    const original = role !== "ghost" && (leaf || (!highlighted && sourceMaterial?.name.startsWith("District ")));
    const color = ink ?? (original ? sourceMaterial.color.getHex() : (zoneColors[zone] ?? (highlighted && current.id === "portada" ? 0x8aaac4 : palette[role][Number(highlighted)])));
    const opacity = ink ? 1 : zone === "azotea" ? 0.34 : role === "ghost" ? 0.13 : 1;
    const key = `${type}:${color}:${opacity}:${district}`;
    if (!styles.has(key)) {
      const transparent = opacity < 1;
      const props = { color, transparent, opacity, depthWrite: !transparent };
      const material = type === "mesh"
        ? new THREE.MeshStandardMaterial({ ...props, side: THREE.DoubleSide, roughness: 0.95, forceSinglePass: transparent })
        : type === "line" ? new THREE.LineBasicMaterial(props) : new THREE.PointsMaterial(props);
      if (district) {
        // Site-relative haze stays at the edge of the neighbourhood as the camera orbits.
        material.onBeforeCompile = shader => {
          shader.uniforms.districtOrigin = { value: new THREE.Vector2(center.x, center.z) };
          shader.uniforms.districtSpan = { value: span };
          shader.vertexShader = "varying vec2 districtXZ;\n" + shader.vertexShader.replace(
            "#include <project_vertex>", "#include <project_vertex>\n districtXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
          shader.fragmentShader = "varying vec2 districtXZ; uniform vec2 districtOrigin; uniform float districtSpan;\n" + shader.fragmentShader.replace(
            "#include <colorspace_fragment>", `#include <colorspace_fragment>
              vec2 radial = abs(districtXZ - districtOrigin) / districtSpan;
              float edge = max(max(radial.x, radial.y), length(radial) * 0.82);
              gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), smoothstep(0.56, 1.21, edge));`);
        };
        material.customProgramCacheKey = () => "district-edge";
      }
      styles.set(key, material);
    }
    return styles.get(key);
  }

  // Equinox, local solar time. Three world axes: +X east, +Y up, -Z north.
  const latitude = THREE.MathUtils.degToRad(19.31047);
  const center = siteBounds.getCenter(new THREE.Vector3());
  const span = Math.max(siteBounds.max.x-siteBounds.min.x, siteBounds.max.z-siteBounds.min.z);
  const solar = new THREE.Group(); scene.add(solar);
  const sunDirection = hour => {
    const h = (hour-12)*Math.PI/12;
    return new THREE.Vector3(-Math.sin(h), Math.cos(latitude)*Math.cos(h), Math.sin(latitude)*Math.cos(h));
  };
  const markerAt = hour => sunDirection(hour).multiplyScalar(span*.49).add(center);
  const orbitLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
    Array.from({length:65},(_,i)=>markerAt(8+i/8))), new THREE.LineBasicMaterial({color:0xe4af52}));
  const solarMarker = new THREE.Mesh(new THREE.SphereGeometry(span*.032,24,16),new THREE.MeshBasicMaterial({color:0xffaf23}));
  solar.add(orbitLine,solarMarker);
  const wind = [];
  // Two flows keep the dominant NE/SW directions and converge on the plot centroid.
  const windTarget=centroidAnchor ?? center;
  for(let i=0;i<6;i++){
    const from=new THREE.Vector3(i<3?.2:-.24,0,i<3?-.21:.21).multiplyScalar(span), dir=from.clone().normalize();
    const side=new THREE.Vector3(-dir.z,0,dir.x).multiplyScalar((i%3-1)*span*.05);
    const to=dir.clone().multiplyScalar(span*.04).addScaledVector(side,.2);
    from.add(side);
    const curve=new THREE.CatmullRomCurve3([0,.25,.5,.75,1].map(t=>from.clone().lerp(to,t).add(windTarget)
      .addScaledVector(side,Math.sin(t*Math.PI*2+i*.2)*.3).setY(siteBounds.max.y+5+2*Math.sin(t*Math.PI))));
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(36)),new THREE.LineBasicMaterial({color:0x438bbc}));
    const arrow=new THREE.ArrowHelper(curve.getTangent(0),curve.getPoint(0),span*.076,0x126894,span*.04,span*.025);
    // Converging flows cross the massing, so draw them on top of it.
    [line,arrow.line,arrow.cone].forEach(o=>{o.material.depthTest=false;o.renderOrder=2;});
    solar.add(line,arrow);wind.push({curve,arrow});
  }
  // S3 trace: the UAM-logo outline from the concept bubble, drawn on the plot around its centroid.
  const trace=new THREE.Group();trace.visible=false;scene.add(trace);
  let traceProgress=1, traceRibbon, traceFill;
  const logo=sections.find(s=>s.logo)?.logo;
  if(logo){
    const loops=logo.split("M").filter(Boolean).map(loop=>{
      const n=loop.replace("Z","").trim().split(/\s+/).map(Number);
      return Array.from({length:n.length/2},(_,i)=>new THREE.Vector2(n[2*i]-103.75,n[2*i+1]-55.25));
    });
    const plot=bounds("poligono"), scale=(plot.max.x-plot.min.x)*.72/193.5, half=span*.0035/scale;
    const ribbon=[], shape=new THREE.ShapePath(), d=new THREE.Vector2(), n=new THREE.Vector2();
    for(const loop of loops){
      shape.moveTo(loop[0].x,loop[0].y);loop.slice(1).forEach(p=>shape.lineTo(p.x,p.y));
      loop.forEach((a,i)=>{
        // Short overlapping pieces (about 1 m) let the stroke grow smoothly and close its corners.
        const b=loop[(i+1)%loop.length], steps=Math.max(1,Math.ceil(a.distanceTo(b)*scale));
        d.subVectors(b,a).normalize().multiplyScalar(half);n.set(-d.y,d.x);
        for(let k=0;k<steps;k++){
          const p=a.clone().lerp(b,k/steps).sub(d), q=a.clone().lerp(b,(k+1)/steps).add(d);
          ribbon.push(p.x+n.x,p.y+n.y,0,p.x-n.x,p.y-n.y,0,q.x+n.x,q.y+n.y,0,q.x+n.x,q.y+n.y,0,p.x-n.x,p.y-n.y,0,q.x-n.x,q.y-n.y,0);
        }
      });
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute("position",new THREE.Float32BufferAttribute(ribbon,3));
    traceRibbon=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0x003778,side:THREE.DoubleSide,depthTest:false}));
    traceFill=new THREE.Mesh(new THREE.ShapeGeometry(shape.toShapes(false)),new THREE.MeshBasicMaterial({color:0x2776bb,transparent:true,opacity:0,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));
    traceRibbon.renderOrder=4;traceFill.renderOrder=3;trace.add(traceFill,traceRibbon);
    const origin=centroidAnchor ?? center;
    trace.rotation.x=Math.PI/2;trace.scale.setScalar(scale);trace.position.set(origin.x,plot.max.y+.3,origin.z);
  }
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(span*3.7,span*3.7),new THREE.ShadowMaterial({opacity:.25}));
  ground.rotation.x=-Math.PI/2;ground.position.set(center.x,siteBounds.min.y-.05,center.z);
  ground.receiveShadow=true;solar.add(ground);
  // S5: a PRE-03 map draped on the ground around the plot; mapRadius is the image half-width in metres (north up = -Z).
  // Drawn first without depth so the massing, plot and lines sit on it without z-fighting at long range.
  const riskTextures=new Map(), plotCenter=bounds("poligono").getCenter(new THREE.Vector3());
  const riskMap=new THREE.Mesh(new THREE.CircleGeometry(sections.find(s=>s.mapRadius)?.mapRadius ?? 1,96),new THREE.MeshBasicMaterial({depthTest:false,depthWrite:false}));
  riskMap.rotation.x=-Math.PI/2;riskMap.position.set(plotCenter.x,siteBounds.min.y,plotCenter.z);riskMap.renderOrder=-1;riskMap.visible=false;scene.add(riskMap);
  const hiddenGround=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});
  // Plot metres (a east along the north edge, b south) from the NW corner of the terrain; used by S11 zones and S7 infrastructure.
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
  // S7: PRE-04 infrastructure as low-poly models built here, enlarged just enough to read from the section camera while fitting a 2 m sidewalk.
  const infraGroup=new THREE.Group(), infraParts=new Map();infraGroup.visible=false;scene.add(infraGroup);
  let emphasized=null;
  for(const layer of sections.find(s=>s.layers?.some(l=>l.points))?.layers.filter(l=>l.points) ?? []){
    const flat=color=>new THREE.MeshStandardMaterial({color,roughness:.8,flatShading:true});
    const tint=flat(layer.color), light=flat(0xf4f6f8), ink=flat(0x22272b);
    tint.emissive.set(layer.color);tint.emissiveIntensity=0;
    const part=(geometry,material,x,y,z=0,rz=0)=>{const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.rotation.z=rz;return m;};
    const cyl=(r,h,n=8)=>new THREE.CylinderGeometry(r,r,h,n), box=(w,h,d)=>new THREE.BoxGeometry(w,h,d);
    // Road sign facing +Z: post, red disc, white face, black arrows (vertical pair for two-way, one horizontal for one-way).
    const sign=arrows=>[part(cyl(.06,2.4,6),light,0,1.2),part(cyl(.45,.06,16).rotateX(Math.PI/2),tint,0,2.6),part(cyl(.36,.02,16).rotateX(Math.PI/2),light,0,2.6,.035),
      ...arrows.flatMap(([x,y,r])=>[part(box(.07,.4,.02),ink,x,y,.05,r),part(new THREE.ConeGeometry(.11,.16,3),ink,x-Math.sin(r)*.24,y+Math.cos(r)*.24,.05,r)])];
    const models={
      alumbrado:()=>[part(cyl(.25,.4),ink,0,.2),part(cyl(.12,7,6),tint,0,3.5),part(box(1.8,.14,.14),tint,.85,6.95),part(box(.75,.22,.4),light,1.6,6.82)],
      alcantarillado:()=>[part(cyl(.95,.12,12),light,0,.06),part(cyl(.8,.2,12),tint,0,.12),...[-.4,0,.4].map(x=>part(box(.08,.06,1.2),light,x,.24))],
      "doble-sentido":()=>sign([[-.1,2.6,0],[.1,2.6,Math.PI]]),
      "un-sentido":()=>sign([[0,2.6,Math.PI/2]]),
      "toma-agua":()=>[part(cyl(.22,.75),tint,0,.375),part(cyl(.27,.12),tint,0,.8),part(new THREE.ConeGeometry(.2,.22,8),tint,0,.97),part(cyl(.08,.7),light,0,.5,0,Math.PI/2)],
      "toma-luz":()=>[part(box(.35,1.6,.25),tint,0,.8),part(box(.3,.4,.1),light,0,1.15,.17),part(box(.48,.06,.36),ink,0,1.63)],
    };
    const template=new THREE.Group();template.add(...models[layer.node]());
    const group=new THREE.Group(), size={alumbrado:1.3,alcantarillado:1.3}[layer.node] ?? 2;group.userData.infra=layer.node;
    // Each point is [a, b, heading]: the heading (degrees in plot metres, 0 east, 90 south) points at the roadway.
    // Lamp arms and the hydrant outlet point along +X; sign faces and the meter-box door face +Z.
    const front={"doble-sentido":Math.PI/2,"un-sentido":Math.PI/2,"toma-luz":Math.PI/2}[layer.node] ?? 0;
    for(const [a,b,heading] of layer.points){
      const item=template.clone(), h=THREE.MathUtils.degToRad(heading), toward=east.clone().multiplyScalar(Math.cos(h)).addScaledVector(south,Math.sin(h));
      item.position.copy(at([a,b]));item.position.y=siteBounds.max.y;
      // Drain centres were placed 2.5 m off the curb for the old 2.5x cover; pull the smaller cover back against the curb.
      if(layer.node==="alcantarillado")item.position.addScaledVector(toward,-(2.5-.95*size));
      item.rotation.y=Math.atan2(-toward.z,toward.x)+front;item.scale.setScalar(size);group.add(item);
    }
    infraGroup.add(group);infraParts.set(layer.node,{group,tint,size});
  }
  // S11: free-area zones in the same plot metres.
  const zoneGroup=new THREE.Group(), zonePins=[];zoneGroup.visible=false;scene.add(zoneGroup);
  const zoneSection=sections.find(s=>s.zones);
  if(zoneSection){
    for(const zone of zoneSection.zones){
      const material=new THREE.MeshBasicMaterial({color:zone.color,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
      for(const area of zone.areas){
        const shape=new THREE.Shape(area.map(p=>{const v=at(p);return new THREE.Vector2(v.x,v.z);}));
        const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(Math.PI/2),material);
        mesh.position.y=siteBounds.max.y+.06;zoneGroup.add(mesh);
      }
      const pin=document.createElement("span");pin.className="zone-pin";pin.textContent=zone.label;pin.hidden=true;
      pin.style.setProperty("--zone-color",zone.color);document.body.append(pin);zonePins.push({pin,anchor:at(zone.pin)});
    }
  }
  // S8: PRE-05 photos as round bubbles at their spot (plot metres from the sheet); off-screen ones become an arrow on the view edge.
  const photoSection=sections.find(s=>s.photos), photoPins=[];
  const gallery=photoSection?.photos.map(p=>({src:p.src,alt:p.label+" · "+p.alt})) ?? [];
  for(const [i,photo] of (photoSection?.photos ?? []).entries()){
    const pin=document.createElement("button");pin.type="button";pin.className="photo-pin";pin.dataset.label=photo.label;pin.hidden=true;
    const image=new Image();image.src=photo.src;image.alt="";image.loading="lazy";
    const name=document.createElement("strong");name.textContent=photo.label;pin.append(image,name);
    for(const [text,className] of [[photo.category,"photo-category"],[photo.note,"photo-note"]]){
      if(!text)continue;const span=document.createElement("span");span.className=className;span.textContent=text;pin.append(span);
    }
    pin.setAttribute("aria-label","Ver foto: "+photo.label+", "+photo.alt);
    pin.onclick=()=>document.dispatchEvent(new CustomEvent("photo-open",{detail:{items:gallery,index:i,trigger:pin}}));
    document.body.append(pin);photoPins.push({pin,anchor:at(photo.at)});
  }
  // S9: PRE-06 trees off the roadway (sidewalks and the squares east of the plot), four per group with shrubs, one species per group;
  // fauna groups in a canal patch east of the squares (Canal Nacional is outside the modeled context). All in plot metres.
  const floraSection=sections.find(s=>s.flora), floraGroup=new THREE.Group(), treeGroup=new THREE.Group(), floraTints=new Map();
  floraGroup.visible=false;floraGroup.add(treeGroup);scene.add(floraGroup);
  if(floraSection){
    const foot=p=>at(p).setY(siteBounds.max.y), reed=lowPoly(0x8a9a52), painted=()=>Object.assign(lowPoly(0xffffff),{vertexColors:true});
    const shrub=painted(), shrubs=[11,12].map(seed=>{const kit=treeKit(seed);shrubForm(kit);return shade(mergeGeometries(kit.leaf),0x557f3e,"#d8e6a0");});
    for(const [n,species] of floraSection.flora.entries()){
      const leaf=painted();leaf.emissive.set(species.color);leaf.emissiveIntensity=0;floraTints.set(species.node,leaf);
      const [light,barkColor,build]=treeForms[species.node], bark=lowPoly(barkColor);
      // Two seeded variants per species; clones share their geometry and materials.
      const variants=[1,2].map(v=>{
        const kit=treeKit(n*10+v);build(kit);const template=new THREE.Group();template.userData.species=species.node;
        template.add(new THREE.Mesh(mergeGeometries(kit.bark),bark),new THREE.Mesh(shade(mergeGeometries(kit.leaf),species.color,light),leaf));
        return template;
      });
      for(const [gi,g] of species.groups.entries()){
        const [a,b]=g.at, spots=g.row ? [-10.5,-3.5,3.5,10.5].map(d=>g.row==="east"?[a+d,b]:[a,b+d]) : [[-2.8,-6],[2.8,-6],[-2.8,6],[2.8,6]].map(([x,y])=>[a+x,b+y]);
        spots.forEach((p,k)=>{
          // Sidewalk rows get narrower, shorter crowns so they fit the 2 m sidewalk; squares keep full size.
          const tree=variants[(k+gi)%2].clone(),s=.9+.07*((k+gi)%3),w=g.row?.55:1,v=g.row?.8:1;tree.position.copy(foot(p));
          tree.rotation.set(.03*(k%3-1),k*2.1+gi,.03*((k+1)%3-1));tree.scale.set(s*w,s*v*(.94+.06*((k+1)%3)),s*w);treeGroup.add(tree);
        });
        // Shrubs sit between neighbouring trees.
        for(const [i,j] of g.row ? [[0,1],[1,2],[2,3]] : [[0,1],[2,3],[0,2],[1,3]]){
          const bush=new THREE.Mesh(shrubs[(i+j)%2],shrub);bush.position.copy(foot([(spots[i][0]+spots[j][0])/2,(spots[i][1]+spots[j][1])/2]));
          bush.rotation.y=i+j;bush.scale.setScalar((g.row?.6:1)*(1+.1*(i%2)));floraGroup.add(bush);
        }
      }
    }
    if(floraSection.water){
      const shape=new THREE.Shape(floraSection.water.map(p=>{const v=at(p);return new THREE.Vector2(v.x,v.z);}));
      const water=new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(Math.PI/2),new THREE.MeshStandardMaterial({color:0x5d9cc4,roughness:.3,transparent:true,opacity:.72,depthWrite:false,side:THREE.DoubleSide}));
      water.position.y=siteBounds.max.y+.12;water.renderOrder=1;floraGroup.add(water);
    }
    const spread=[[0,0],[2.6,1.8],[-2.2,2.4],[1.4,-2.6],[-2.8,-1.2]];
    for(const item of floraSection.carousel?.filter(c=>c.habitat) ?? []){
      const kind=faunaModels[item.node], template=new THREE.Group(), herd=new THREE.Group();template.add(...kind.parts());
      for(const [k,[x,y]] of spread.slice(0,kind.count).entries()){
        const animal=template.clone();animal.scale.setScalar(kind.size);animal.rotation.y=k*1.9+.4;
        animal.position.copy(foot([item.habitat[0]+x*kind.size*.45,item.habitat[1]+y*kind.size*.45])).y+=kind.lift;herd.add(animal);
      }
      // Reed tufts mark the habitat's water edge.
      for(const [x,y] of [[-5,3],[4.5,-4],[5,5]])for(let r=0;r<3;r++){
        const base=foot([item.habitat[0]+x+r*.4,item.habitat[1]+y-r*.3]);
        herd.add(piece(spike,reed,[base.x,base.y+.9,base.z],[.08,1.8+.3*r,.08],[.12*(r-1),0,.1*(r-1)]));
      }
      herd.name=item.node;named.set(item.node,herd);floraGroup.add(herd);
    }
  }
  gl.shadowMap.type=THREE.PCFSoftShadowMap;
  key.shadow.mapSize.set(2048,2048);
  Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:1,far:span*5});
  key.shadow.camera.updateProjectionMatrix();key.shadow.normalBias=.13;key.shadow.bias=-.00015;
  scene.add(key.target);let manualHour=null;
  const panel=document.querySelector("#analisis-sitio .panel");
  const clock=document.createElement("label");clock.className="sun-clock";
  const readout=document.createElement("span"),slider=document.createElement("input"),play=document.createElement("button");
  slider.type="range";slider.min="8";slider.max="16";slider.step=".05";slider.setAttribute("aria-label","Hora solar local en el equinoccio");
  play.type="button";play.textContent="Pausar";clock.append(readout,slider);panel?.append(clock,play);
  slider.oninput=()=>{manualHour=Number(slider.value);play.textContent="Reanudar";queueDraw();};
  play.onclick=()=>{if(manualHour===null){manualHour=Number(slider.value);play.textContent="Reanudar";}else{elapsed=Math.acos(THREE.MathUtils.clamp((12-manualHour)/4,-1,1))*10;manualHour=null;play.textContent="Pausar";}queueDraw();};
  const camera = new THREE.PerspectiveCamera(42, 1, Math.max(0.05, modelSize / 7000), Math.max(1600, modelSize * 8));
  camera.position.set(1, 1, 1);
  const aim = new THREE.Vector3();
  const frame = { x: 0, y: 0, zoom: 1 };
  const probe = camera.clone();
  const corner = new THREE.Vector3();
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.minDistance = camera.near * 6;
  controls.maxDistance = camera.far * 0.6;

  let current, motion, frameTween, planned, viewport, pending = 0, lastTime = 0, elapsed = 0;
  // Screen area left free by the rail, panel, masthead and footer (set in setFrame); photo pins stay inside it.
  let stage = { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
  const up = new THREE.Vector3(0, 1, 0);
  const orbit = new THREE.Vector3();
  const heading = new THREE.Vector3(), screenUp = new THREE.Vector3(), compass = document.querySelector("#compass g");
  const mode = () => current?.effect ?? (current?.id === "portada" ? "orbit" : "");
  let manualView = false;
  const moving = () => !reduced.matches && ((mode() === "orbit" && !manualView) || (mode() === "sun" && solar.visible) || (trace.visible && traceProgress < 1) || (infraGroup.visible && Boolean(emphasized)));
  controls.addEventListener("change", queueDraw);
  controls.addEventListener("start", () => { manualView = true; });
  // Unmodified scrolling advances the story; OrbitControls still handles trackpad pinch (Ctrl+wheel).
  canvas.addEventListener("wheel", event => {
    if (mode() !== "free" && !event.ctrlKey) event.stopImmediatePropagation();
  }, { capture: true, passive: true });
  const viewTools = document.querySelector("#view-tools");
  function zoomBy(scale) {
    if (!controls.enabled) return;
    manualView = true;
    orbit.copy(camera.position).sub(controls.target);
    const distance = THREE.MathUtils.clamp(orbit.length() * scale, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(orbit.setLength(distance));
    controls.update(); queueDraw();
  }
  document.querySelector("#zoom-in").onclick = () => zoomBy(0.8);
  document.querySelector("#zoom-out").onclick = () => zoomBy(1.25);
  document.querySelector("#view-reset").onclick = () => {
    if (!controls.enabled) return;
    manualView = false;
    camera.position.copy(planned.position);
    controls.target.copy(planned.target);
    controls.update(); queueDraw();
  };
  if(relief && topo){
    const group=document.createElement("div");group.className="relief-tools";
    const side=document.createElement("button");side.type="button";side.textContent="Ver de lado";
    const label=document.createElement("label"),check=document.createElement("input");
    check.type="checkbox";check.checked=true;label.append(check," Ampliar altura ×4");
    const readout=document.createElement("output");readout.setAttribute("aria-live","polite");
    readout.textContent="Las cotas se expresan en metros respecto al nivel 0.";
    group.append(side,label,readout);
    document.querySelector("#poligonal .study-choices")?.before(group);
    side.onclick=()=>{
      if(!current?.profiles || !planned)return;
      const distance=controls.enabled ? camera.position.distanceTo(controls.target) : planned.position.distanceTo(planned.target);
      motion?.kill();frameTween?.kill();controls.target.copy(planned.target);aim.copy(planned.target);
      camera.position.set(.04,.13,1).setLength(distance).add(aim);enableControls();
    };
    check.onchange=()=>{
      verticalScale=check.checked?4:1;
      if(current?.profiles){
        const old=relief.scale.y;relief.scale.y=verticalScale;
        const dy=planned.target.y*(verticalScale/old-1);
        motion?.kill();planned.target.y+=dy;planned.position.y+=dy;planned.bounds=bounds("estudio_relieve");
        aim.y+=dy;controls.target.y+=dy;camera.position.y+=dy;enableControls();queueDraw();
      }
    };
  }
  function queueDraw() {
    if (!pending) pending = requestAnimationFrame(draw);
  }

  function draw(time) {
    pending = 0;
    if (!viewport) return;
    const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
    lastTime = time;
    elapsed += dt;
    if (mode() === "orbit" && moving() && !motion?.isActive()) {
      orbit.copy(camera.position).sub(aim).applyAxisAngle(up, dt * 0.105);
      camera.position.copy(aim).add(orbit);
    }
    if (solar.visible) {
      const hour=manualHour??(reduced.matches?12:12-4*Math.cos(elapsed/10));
      const direction=sunDirection(hour);
      solarMarker.position.copy(markerAt(hour));key.position.copy(center).addScaledVector(direction,span*2);
      key.target.position.copy(center);key.color.setHSL(.105,.15+.42*(1-direction.y),.88);
      key.intensity=1.7+direction.y*.65;slider.value=hour;
      const mins=Math.round(hour*60), label="Equinoccio · hora solar "+Math.floor(mins/60)+":"+String(mins%60).padStart(2,"0");
      if(readout.textContent!==label)readout.textContent=label;
      wind.forEach(({curve,arrow},i)=>{const t=reduced.matches?.55:(elapsed*.19+i*.24)%1;arrow.position.copy(curve.getPoint(t));arrow.setDirection(curve.getTangent(t));});
    }

    if (trace.visible && traceRibbon) {
      // Start once the camera has settled; reduced motion shows the finished drawing.
      traceProgress = reduced.matches ? 1 : THREE.MathUtils.clamp((elapsed - 0.7) / 3.2, 0, 1);
      traceRibbon.geometry.setDrawRange(0, Math.floor(traceProgress * traceRibbon.geometry.attributes.position.count / 6) * 6);
      traceFill.material.opacity = 0.22 * THREE.MathUtils.smoothstep(traceProgress, 0.85, 1);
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
    const { width, height } = viewport;
    camera.zoom = frame.zoom;
    camera.setViewOffset(width, height, width * frame.x, height * frame.y, width, height);
    if (controls.enabled) controls.update();
    else camera.lookAt(aim);
    // Screen-up in world = forward + camera up; its XZ heading turns the rose (north = -Z).
    camera.getWorldDirection(heading).add(screenUp.set(0, 1, 0).applyQuaternion(camera.quaternion));
    compass?.setAttribute("transform", `rotate(${(-Math.atan2(heading.x, -heading.z) * 180 / Math.PI).toFixed(1)})`);
    gl.render(scene, camera);
    for(const cut of cuts)placePin(cut.button,cut.anchor,Boolean(current.profiles),verticalScale);
    placePin(heightPin,inspected,Boolean(current.profiles && inspected),verticalScale);
    placePin(centroidPin,centroidAnchor,current.id==="centroide");
    for(const z of zonePins)placePin(z.pin,z.anchor,zoneGroup.visible);
    for(const p of photoPins)placePhoto(p.pin,p.anchor,Boolean(current.photos));
    for(const c of contourLabels)placePin(c.label,c.anchor,Boolean(current.profiles),verticalScale);
    if (moving()) queueDraw();
  }

  function setFrame(animate) {
    const { width, height } = viewport;
    const compact = width <= 760;
    const hero = current.id === "portada";
    const panel = !hero && document.getElementById(current.id)?.querySelector(".panel")?.getBoundingClientRect();
    const rail = document.querySelector(".rail")?.getBoundingClientRect().right ?? 0;
    const left = !compact && panel && current.side !== "right" ? panel.right + 18 : rail + 10;
    const right = !compact && panel && current.side === "right" ? panel.left - 18 : width - 16;
    stage = { left: left + 8, right: right - 8, top: compact ? 120 : 140, bottom: compact ? height * 0.46 : height - 44 };
    const x = 0.5 - (left + right) / (2 * width);
    const y = hero ? (compact ? 0.13 : 0.04) : compact ? 0.22 : 0.02;
    const maxX = Math.max(0.24, (right - left) / width) * 0.96;
    const maxY = compact ? (hero ? 0.55 : 0.36) : 0.84;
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
    frameTween?.kill();
    if (animate) frameTween = window.gsap.to(frame, { x, y, zoom, duration: 0.85, ease: "power2.inOut", onUpdate: queueDraw });
    else Object.assign(frame, { x, y, zoom });
    queueDraw();
  }

  function styleScene() {
    const filter = mode() === "free" ? isolate?.value : "";
    const selected = filter ? [filter] : current.isolate;
    const shown = filter ? [] : current.show;
    const choice=document.querySelector("#"+current.id+" .study-choices")?.dataset.selected;
    for(const cut of cuts)cut.button.setAttribute("aria-pressed",String(choice===cut.node));
    const risk=current.mapRadius && current.layers.find(l=>l.node===choice);
    for (const { object, names, role, zone, sourceMaterial } of renderables) {
      const highlighted = Boolean(hasAny(names, selected) || hasAny(names, shown));
      object.visible = (Boolean(filter) && highlighted) || !hasAny(names, current.hide);
      const cut=cuts.find(c=>names.has(c.node));
      const contour=names.has("curvas_nivel");
      if(relief && (current.profiles || names.has("estudio_relieve")))object.visible=Boolean(current.profiles && names.has("estudio_relieve"));
      else if(cut || contour)object.visible=Boolean(current.profiles);
      if(current.layers?.some(l=>names.has(l.node)) && !names.has(choice))object.visible=false;
      const reliefPart=Object.keys(reliefMats).find(key=>names.has(key));
      if(reliefPart){object.material=reliefMats[reliefPart];continue;}
      const centroidStudy=current.id==="centroide";
      const terrainStudy=(current.profiles || centroidStudy || mode()==="trace") && names.has("terreno");
      const ink=cut ? (cut.node===choice ? cut.color : "#828993") : contour ? "#476e69" :
        terrainStudy ? "#edf1f3" : centroidStudy && names.has("centroide") ? "#be5b2e" : null;
      object.material = materialFor(
        object, selected?.length && !highlighted ? "ghost" : role, highlighted,
        current.id === "zonificacion" && highlighted ? zone : undefined,
        hasAny(names, ["contexto", "calles", "arbolado_barrio"]), sourceMaterial, ink,
      );
      // The flat block bases would cover the risk map; the houses parented to them stay.
      if(risk && object.name==="contexto")object.material=hiddenGround;
    }
    riskMap.visible=Boolean(risk);zoneGroup.visible=Boolean(current.zones);
    infraGroup.visible=Boolean(current.layers?.some(l=>l.points));
    emphasized=infraGroup.visible && infraParts.has(choice) ? choice : null;
    for(const [node,{group}] of infraParts)group.visible=!emphasized || node===emphasized;
    floraGroup.visible=Boolean(current.flora);
    for(const [node,leaf] of floraTints)leaf.emissiveIntensity=floraGroup.visible && node===choice ? .35 : 0;
    if(risk){
      if(!riskTextures.has(risk.map))riskTextures.set(risk.map,new THREE.TextureLoader().load(risk.map,texture=>{texture.colorSpace=THREE.SRGBColorSpace;queueDraw();}));
      riskMap.material.map=riskTextures.get(risk.map);riskMap.material.needsUpdate=true;
    }
    solar.visible=mode()==="sun";trace.visible=mode()==="trace";
    gl.shadowMap.enabled=key.castShadow=solar.visible;
    for(const {object,names,role} of renderables){
      if(solar.visible && (names.has("sol")||names.has("vientos")))object.visible=false;
      object.castShadow=solar.visible&&role!=="mark"&&!names.has("terreno");
      object.receiveShadow=solar.visible&&role!=="mark";
    }
    sky.intensity=solar.visible?.68:1.5;
    play.hidden=reduced.matches;clock.hidden=!solar.visible;
    if(!solar.visible){key.position.set(-100,200,115);key.target.position.set(0,0,0);key.color.set(0xffffff);key.intensity=2;}
    queueDraw();
  }

  function enableControls() {
    controls.target.copy(aim);
    controls.enableDamping = mode() === "free" && !reduced.matches;
    controls.enabled = true;
    controls.update();
    queueDraw();
  }

  const picked = new Map();
  function apply(section, first = false) {
    if (!section) return;
    // A carousel item reframes its section on its own node (highlighted, rest ghosted, unless the item sets isolate/show) and camera.
    const item = section.carousel?.[picked.get(section.id) ?? 0];
    if (item) section = { ...section, focus: item.node ?? section.focus, isolate: item.isolate ?? (item.node ? [item.node] : section.isolate),
      show: item.show ?? (item.node ? [] : section.show), camera: item.camera ?? section.camera, target: item.target ?? section.target };
    if (controls.enabled) aim.copy(controls.target);
    controls.enabled = false;
    motion?.kill();
    for (const { node, origin } of floors) node.position.copy(origin);

    current = section;
    inspected=null;
    if(section.profiles){
      const output=document.querySelector(".relief-tools output");if(output)output.textContent="Las cotas se expresan en metros respecto al nivel 0.";
    }
    if(relief)relief.scale.y=section.profiles ? verticalScale : 1;
    controls.maxPolarAngle=section.profiles ? Math.PI*.497 : Math.PI;
    manualView = false;
    elapsed = 0;
    lastTime = 0;
    const effect = mode();
    const animate = !first && !reduced.matches && Boolean(window.gsap);
    if (isolate) isolate.value = "";
    if (freeTools) freeTools.hidden = effect !== "free";
    canvas.style.touchAction = effect === "free" ? "none" : "pan-y";
    controls.enablePan = effect === "free";
    canvas.dataset.section = section.id;
    canvas.dataset.mode = effect;
    if (caption) caption.textContent = section.sceneCaption ?? `${section.label} · Maqueta de estudio`;
    styleScene();

    model.updateMatrixWorld(true);
    const subject = section.focus && named.has(section.focus) ? bounds(section.focus) : null;
    const center = subject && !subject.isEmpty() ? subject.getCenter(new THREE.Vector3()) : new THREE.Vector3();
    const position = new THREE.Vector3(...section.camera).add(center);
    const target = new THREE.Vector3(...(section.target ?? section.lookAt ?? [0, 0, 0])).add(center);
    const subjectBounds = (subject && !subject.isEmpty() ? subject : siteBounds).clone();
    if (effect === "levels" && floors.length > 0) subjectBounds.max.y += floorGap * (levels.length - 1);
    planned = { position, target, bounds: subjectBounds };
    if (viewport) setFrame(animate);

    if (animate) {
      motion = window.gsap.timeline({ onUpdate: queueDraw, onComplete: enableControls });
      const tween = { duration: 0.85, ease: "power2.inOut" };
      motion.to(camera.position, { x: position.x, y: position.y, z: position.z, ...tween }, 0);
      motion.to(aim, { x: target.x, y: target.y, z: target.z, ...tween }, 0);
    } else {
      camera.position.copy(position);
      aim.copy(target);
      enableControls();
    }

    if (effect === "levels") {
      for (const { node, origin, delta } of floors) {
        const { x, y, z } = origin.clone().add(delta);
        if (animate) motion.to(node.position, { x, y, z, duration: 0.95, ease: "power2.inOut" }, 0);
        else node.position.set(x, y, z);
      }
    } else if (effect === "growth" && animate) {
      // Toggle renderables as well as groups: an exported level may itself be a mesh.
      const stages = [...levels, ...spanningParts];
      const visible = renderables.filter(({ object }) => object.visible);
      for (const { object, names } of visible) {
        const stage = stages.findIndex(name => names.has(name));
        if (stage === -1) continue;
        object.visible = false;
        motion.set(object, { visible: true }, 0.15 + 0.23 * Math.min(stage, levels.length));
      }
    }
    queueDraw();
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    viewport = { width: rect.width, height: rect.height };
    gl.setSize(rect.width, rect.height, false);
    setFrame(false);
  }

  const ray = new THREE.Raycaster();
  const point = new THREE.Vector2();
  let pointerStart;
  canvas.addEventListener("pointerdown", event => {
    pointerStart = (current?.profiles || infraGroup.visible || floraGroup.visible || (mode() === "free" && isolate)) && controls.enabled && event.isPrimary && event.button === 0
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : undefined;
  });
  function isClick(event) {
    return pointerStart?.id === event.pointerId
      && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) < 6;
  }
  canvas.addEventListener("pointermove", event => {
    if (!isClick(event)) pointerStart = undefined;
  });
  canvas.addEventListener("pointercancel", () => { pointerStart = undefined; });
  canvas.addEventListener("pointerup", event => {
    const clicked = controls.enabled && isClick(event);
    pointerStart = undefined;
    if (!clicked) return;
    const rect = canvas.getBoundingClientRect();
    point.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    camera.updateMatrixWorld();
    ray.setFromCamera(point, camera);
    if(floraGroup.visible){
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
    const hit = ray.intersectObjects([...picks.keys()].filter(object => object.visible), false)[0];
    if (!hit) return;
    const choice = picks.get(hit.object);
    isolate.value = isolate.value === choice ? "" : choice;
    styleScene();
  });

  document.addEventListener("study:choice", e=>{
    if(current?.id===e.detail.id)styleScene();
  });
  document.addEventListener("study:section", event => {
    const section = event.detail.section;
    if (section !== current) apply(section);
  });
  document.addEventListener("study:item", e => {
    picked.set(e.detail.id, e.detail.index);
    if (current?.id === e.detail.id) apply(sections.find(s => s.id === e.detail.id));
  });
  isolate?.addEventListener("change", styleScene);
  reduced.addEventListener("change", () => {
    if (current) apply(current, true);
  });
  apply(sections.find(section => section.id === document.documentElement.dataset.section) ?? sections[0], true);
  resize();
  new ResizeObserver(resize).observe(canvas);
  canvas.dataset.ready = "true";
  viewTools.hidden = false;
}


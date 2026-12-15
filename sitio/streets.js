import * as THREE from "three";
import { street, parking, ramps, lanes, grass, tables } from "./pavement.js";

// Heights above the draped ground, in metres.
export const roadTop = .05, walkTop = .19, greenTop = .12, grassTop = .03;
const asphalt = 0x3b4045, concrete = 0xa9afb4, yellow = 0xf3b81a, rampBlue = 0x427aa8, white = 0xf6f2dd, lawn = 0x6fa653;
// Walkways between the houses are level with the sidewalks and have no painted curb: no cars use them.
const layers = ({ road, walk, curb, green = [], path = [] }) => [[green, 0x86ad66, greenTop], [path, 0xbfc3c5, walkTop], [road, asphalt, roadTop], [walk, concrete, walkTop], [curb, yellow, walkTop]];
// Flat outlines of the parking surfaces and the grass, for the plan drawn over the contour study.
export const groundPlan = [[grass, lawn, grassTop], ...layers(parking)].flatMap(([areas, color, height]) => areas.map(rings => ({ rings: rings.map(ring => ring.map(([x, z]) => ({ x, z }))), color, height })));

// `above` leaves the paving stones under the tables where they are.
export function placeTables(geometry, above = 0) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const move = p.getY(i) > above && tables.find(([[x, z]]) => Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .98);
    if (move) p.setXYZ(i, p.getX(i) + move[1][0] - move[0][0], p.getY(i), p.getZ(i) + move[1][1] - move[0][1]);
  }
}

export const inRing = (ring, x, z) => ring.reduce((inside, [ax, az], i) => {
  const [bx, bz] = ring.at(i - 1);
  return (az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax ? !inside : inside;
}, false);
export const within = (areas, x, z) => areas.some(rings => rings.reduce((inside, ring) => inside !== inRing(ring, x, z), false));
// How far the street surface stands above the bare ground at a point of the site_reference frame.
export const streetLift = ({ x, z }) => within(street.road, x, z) ? roadTop : within(street.walk, x, z) || within(street.curb, x, z) || within(street.path, x, z) ? walkTop : within(street.green, x, z) ? greenTop : 0;

function paved(project, positions, color, material) {
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Mesh(project(geometry), material(new THREE.MeshStandardMaterial({ color, roughness: .95, side: THREE.DoubleSide })));
}
// Each area gets its top and the vertical faces around it, so curbs read as real steps.
function slabs(areas, top) {
  const out = [];
  for (const rings of areas) {
    const [outline, ...holes] = rings.map(ring => ring.map(([x, z]) => new THREE.Vector2(x, z)));
    const points = [outline, ...holes].flat();
    for (const face of THREE.ShapeUtils.triangulateShape(outline, holes)) for (const i of face) out.push(points[i].x, top, points[i].y);
    for (const ring of rings) ring.forEach(([bx, bz], i) => {
      const [ax, az] = ring.at(i - 1);
      out.push(ax, -.13, az, bx, -.13, bz, bx, top, bz, ax, -.13, az, bx, top, bz, ax, top, az);
    });
  }
  return out;
}
function build(name, surfaces, project, material) {
  const group = new THREE.Group();
  group.name = name;
  for (const [areas, color, top] of layers(surfaces)) group.add(paved(project, slabs(areas, top), color, material));
  return group;
}

export function makeStreets(project, material) {
  const group = build("streets", street, project, material), dashes = [];
  for (const [[ax, az], [bx, bz]] of lanes) {
    const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length, w = .07;
    const at = (d, side) => [ax + ux * d - uz * side, roadTop + .02, az + uz * d + ux * side];
    for (let d = 0; d + 2 < length; d += 5) dashes.push(...at(d, -w), ...at(d + 2, -w), ...at(d + 2, w), ...at(d, -w), ...at(d + 2, w), ...at(d, w));
  }
  group.add(paved(project, dashes, white, material));
  return group;
}
export function makeGrass(project) {
  const mesh = paved(project, slabs(grass, grassTop), lawn, m => m);
  mesh.name = "garden_grass";
  return mesh;
}
export function makeParking(project) {
  const group = build("parking_pavement", parking, project, m => m);
  const slopes = ramps.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap(([x, z, h]) => [x, h, z]));
  group.add(paved(project, slopes, rampBlue, m => m));
  return group;
}

// node engine/check.mjs · The walking rules, on a small house: two rooms, a doorway, a stair and a balcony.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { makeSolid, trianglesOf, radius } from "./web/collision.js";

const parts = [], identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const faces = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
function box(x0, y0, z0, x1, y1, z1) {
  parts.push({ matrix: identity, index: faces, position: [x0, x1].flatMap(x => [y0, y1].flatMap(y => [z0, z1].flatMap(z => [x, y, z]))) });
}
box(0, -.2, 0, 10, 0, 6);                                           // floor
box(0, 0, -.1, 10, 3, 0); box(0, 0, 6, 10, 3, 6.1); box(-.1, 0, 0, 0, 3, 6);
box(5, 0, 0, 5.1, 3, 2); box(5, 0, 3, 5.1, 3, 6); box(5, 2.1, 2, 5.1, 3, 3);   // wall with a doorway between z 2 and 3
for (let i = 0; i < 10; i++) box(6 + i * .3, 0, 4.5, 6.3 + i * .3, .17 * (i + 1), 5.8);  // stair up along x
box(9, 1.5, 4.5, 10, 1.7, 5.8);
box(0, 3, 0, 5, 3.2, 6);                                             // roof over the first room only
const solid = makeSolid(trianglesOf(parts));

const go = (at, dx, dz, n = 60) => { for (let i = 0; i < n; i++) solid.walk(at, dx / n, dz / n); return at; };
let at = go({ x: 2, y: 0, z: 1 }, 8, 0);
assert.ok(Math.abs(at.x - (5 - radius)) < .02 && at.y === 0, "a wall stops the visitor at arm's length");
at = go({ x: 2, y: 0, z: 2.5 }, 5, 0);
assert.ok(at.x > 6.9, "the doorway lets the visitor through, under its lintel");
at = go({ x: 2, y: 0, z: 1 }, 6, 1.5);
assert.ok(at.z > 2.3, "walls make the visitor slide, not stick");
at = go({ x: 5.7, y: 0, z: 5.2 }, 3.8, 0);
assert.ok(Math.abs(at.y - 1.7) < .02, "stairs lift the visitor step by step");
at = go({ x: 9.5, y: 1.7, z: 5.2 }, 0, -3);
assert.ok(at.z > 4.4 && at.y > 1.6, "nobody falls off a landing");
at = go({ x: 8, y: 0, z: 1 }, 6, 0);
assert.ok(at.x <= 10, "nor walks out over nothing");
at = go({ x: 8, y: 0, z: 1 }, 6, 0) && solid.walk({ x: 9.95, y: 0, z: 1 }, .5, 0, () => -.3);
assert.ok(at.x > 10 && at.y === -.3, "but the terrain outside carries on");
assert.equal(Math.fround(3.2), solid.floor(2, 2, 3.1));
assert.equal(solid.ceiling(2, 2, 0), 3);
assert.equal(solid.ceiling(7, 2, 0), Infinity);
assert.ok(Math.abs(solid.sight(1, 0, 1, 1, 0) - 4) < .01 && Math.abs(solid.sight(1, 0, 2.5, 1, 0, 8) - 8) < .01, "sight stops at walls and passes the doorway");
const spot = solid.stand([0, 0, 5, 6], .3);
assert.ok(spot && spot.x > .4 && spot.x < 4.6, "a place to stand, clear of the walls");
const own = solid.stand([0, 0, 5, 6], .3, (x, z) => x > 0 && x < 5 && z > 0 && z < 6);
assert.ok(Math.abs(Math.sin(own.yaw)) < .8, "it looks along the room, not out through the doorway");

// A sofa in the middle of a room, closed in by its back and arms: nobody may start on it.
parts.length = 0;
box(0, -.2, 0, 8, 0, 8); box(3, 0, 3, 5, .5, 5);
box(2.9, 0, 2.9, 5.1, .9, 3); box(2.9, 0, 5, 5.1, .9, 5.1); box(2.9, 0, 3, 3, .9, 5); box(5, 0, 3, 5.1, .9, 5);
const lounge = makeSolid(trianglesOf(parts)), start = lounge.nearest(4, 4, .4);
assert.ok(start && start.y === 0 && Math.hypot(start.x - 4, start.z - 4) < 2.2, "it starts on the floor beside the sofa");
assert.equal(lounge.stand([3, 3, 5, 5], .3), undefined, "and never on top of it");
let lines = 0; solid.plan(1.2, () => { lines++; });
assert.ok(lines > 20, "the plan cuts the walls");

// The page must open without internet: every library file and the font are in the repository.
for (const page of ["web/index.html", "../sitio/index.html"]) {
  const html = readFileSync(new URL(page, import.meta.url), "utf8");
  assert.doesNotMatch(html, /<(script|link)[^>]*(src|href)="https?:/, `${page} loads something from the internet`);
  const { imports } = JSON.parse(html.match(/<script type="importmap">(.*?)<\/script>/s)[1]);
  for (const target of Object.values(imports)) assert.ok(target.startsWith("./engine/") && existsSync(new URL(target.replace("./engine/", "./web/"), import.meta.url)), `${page}: ${target} is not a local file`);
}
for (const script of ["web/site.js", "../sitio/viewer.js", "../sitio/access.js", "../sitio/blokey.js", "../sitio/streets.js"]) {
  const code = readFileSync(new URL(script, import.meta.url), "utf8");
  for (const [, name] of code.matchAll(/"three\/addons\/([^"]+)"/g)) assert.ok(existsSync(new URL("web/three/" + name, import.meta.url)), `${script}: ${name} is not a local file`);
  assert.doesNotMatch(code, /cdn\.jsdelivr/, script);
}
assert.ok(existsSync(new URL("web/montserrat.woff2", import.meta.url)));
console.log("Walking rules hold and the page needs no internet.");

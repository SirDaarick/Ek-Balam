// What a visitor bumps into and stands on. Plain arrays and no dependencies, so Node can test it: metres, Y up.
export const step = .46, eyes = 1.62, radius = .24;
const heights = [.55, 1, 1.5];

/** `corners` holds nine numbers per triangle. */
export function makeSolid(corners, cell = 1.5) {
  const count = corners.length / 9;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < corners.length; i += 3) {
    minX = Math.min(minX, corners[i]); maxX = Math.max(maxX, corners[i]);
    minZ = Math.min(minZ, corners[i + 2]); maxZ = Math.max(maxZ, corners[i + 2]);
  }
  const nx = Math.max(1, Math.ceil((maxX - minX) / cell)), nz = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const column = x => Math.min(nx - 1, Math.max(0, Math.floor((x - minX) / cell))), row = z => Math.min(nz - 1, Math.max(0, Math.floor((z - minZ) / cell)));
  // Upright part of each triangle's normal: 1 for floors, 0 for walls.
  const level = new Float32Array(count);
  // Each cell of the plan lists the triangles over it: one pass counts them, the second one writes them.
  function eachCell(visit) {
    for (let t = 0; t < count; t++) {
      const o = t * 9, ax = corners[o], az = corners[o + 2], bx = corners[o + 3], bz = corners[o + 5], cx = corners[o + 6], cz = corners[o + 8];
      const i0 = column(Math.min(ax, bx, cx) - .01), i1 = column(Math.max(ax, bx, cx) + .01), j0 = row(Math.min(az, bz, cz) - .01), j1 = row(Math.max(az, bz, cz) + .01);
      const wide = i1 > i0 && j1 > j0, turn = Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (wide && turn) {
          // Large slabs would otherwise be listed in every cell of the rectangle around them.
          const x = minX + (i + .5) * cell, z = minZ + (j + .5) * cell, reach = cell * .5 + .01;
          const out = (px, pz, qx, qz) => turn * ((qx - px) * (z - pz) - (qz - pz) * (x - px)) < -reach * (Math.abs(qx - px) + Math.abs(qz - pz));
          if (out(ax, az, bx, bz) || out(bx, bz, cx, cz) || out(cx, cz, ax, az)) continue;
        }
        visit(j * nx + i, t);
      }
    }
  }
  const first = new Uint32Array(nx * nz + 1);
  eachCell(c => { first[c + 1]++; });
  for (let c = 0; c < nx * nz; c++) first[c + 1] += first[c];
  const list = new Uint32Array(first[nx * nz]), next = first.slice();
  eachCell((c, t) => { list[next[c]++] = t; });
  for (let t = 0; t < count; t++) {
    const o = t * 9, ux = corners[o + 3] - corners[o], uy = corners[o + 4] - corners[o + 1], uz = corners[o + 5] - corners[o + 2], vx = corners[o + 6] - corners[o], vy = corners[o + 7] - corners[o + 1], vz = corners[o + 8] - corners[o + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    level[t] = Math.abs(y) / (Math.hypot(x, y, z) || 1);
  }

  /** Every height at which a vertical line crosses something lying flat enough. */
  function crossings(x, z, visit, flat = .6) {
    if (x < minX || x > maxX || z < minZ || z > maxZ) return;
    const c = row(z) * nx + column(x);
    for (let k = first[c]; k < first[c + 1]; k++) {
      const t = list[k], o = t * 9;
      if (level[t] < flat) continue;
      const ax = corners[o], az = corners[o + 2], bx = corners[o + 3] - ax, bz = corners[o + 5] - az, cx = corners[o + 6] - ax, cz = corners[o + 8] - az, d = bx * cz - bz * cx;
      if (!d) continue;
      const u = ((x - ax) * cz - (z - az) * cx) / d, v = (bx * (z - az) - bz * (x - ax)) / d;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) visit(corners[o + 1] + u * (corners[o + 4] - corners[o + 1]) + v * (corners[o + 7] - corners[o + 1]));
    }
  }
  /** The floor under someone whose feet are at `y`: up to one step above, any depth below. */
  function floor(x, z, y) {
    let best = -Infinity;
    crossings(x, z, h => { if (h <= y + step && h > best) best = h; });
    return best;
  }
  /** Height of the first thing overhead, or Infinity under the sky. */
  function ceiling(x, z, y) {
    let best = Infinity;
    crossings(x, z, h => { if (h > y + 1.2 && h < best) best = h; }, .2);
    return best;
  }
  /** Where triangles cross the horizontal plane at `y`, around a point: visit(ax, az, bx, bz). */
  function slice(x, z, y, reach, visit) {
    for (let j = row(z - reach); j <= row(z + reach); j++) for (let i = column(x - reach); i <= column(x + reach); i++) {
      const c = j * nx + i;
      for (let k = first[c]; k < first[c + 1]; k++) if (level[list[k]] < .8) cross(list[k], y, visit);
    }
  }
  function cross(t, y, visit) {
    const o = t * 9, a = corners[o + 1] - y, b = corners[o + 4] - y, c = corners[o + 7] - y;
    if (a > 0 && b > 0 && c > 0 || a < 0 && b < 0 && c < 0) return;
    let px, pz, n = 0;
    for (const [i, j, p, q] of [[0, 3, a, b], [3, 6, b, c], [6, 0, c, a]]) {
      if (p > 0 === q > 0) continue;
      const f = p / (p - q), x = corners[o + i] + f * (corners[o + j] - corners[o + i]), z = corners[o + i + 2] + f * (corners[o + j + 2] - corners[o + i + 2]);
      if (n++) visit(px, pz, x, z); else { px = x; pz = z; }
    }
  }
  /** Moves `at` ({x, z}) out of whatever it touches, with its feet at `y`. Says whether it touched anything. */
  function push(at, y, r = radius) {
    let touched = false;
    for (let round = 0; round < 3; round++) {
      let moved = false;
      for (const h of heights) slice(at.x, at.z, y + h, r, (ax, az, bx, bz) => {
        const dx = bx - ax, dz = bz - az, f = Math.min(1, Math.max(0, ((at.x - ax) * dx + (at.z - az) * dz) / (dx * dx + dz * dz || 1)));
        const ex = at.x - ax - f * dx, ez = at.z - az - f * dz, d = Math.hypot(ex, ez);
        if (d >= r - 1e-4 || d < 1e-7) return;
        at.x += ex / d * (r - d); at.z += ez / d * (r - d); moved = touched = true;
      });
      if (!moved) break;
    }
    return touched;
  }
  /** One walk of (dx, dz) from `at` ({x, y, z}, y at the feet). `ground` gives the terrain outside, or -Infinity. Steps never jump a wall. */
  function walk(at, dx, dz, ground = () => -Infinity) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * .6)));
    for (let k = 0; k < n; k++) {
      const to = { x: at.x + dx / n, z: at.z + dz / n };
      push(to, at.y);
      const below = Math.max(floor(to.x, to.z, at.y), ground(to.x, to.z, at.y));
      // Nobody walks off a slab with nothing under it, nor off a balcony.
      if (below < at.y - 1.1 || below > at.y + step + .3 || Math.hypot(to.x - at.x, to.z - at.z) > radius * 3) return at;
      at.x = to.x; at.z = to.z; at.y = below;
    }
    return at;
  }
  /** Free distance from a point at eye level along a direction, up to `far`. */
  function sight(x, y, z, dx, dz, far = 20) {
    let best = far;
    for (let d = 0; d < best; d += cell) slice(x + dx * d, z + dz * d, y + 1.3, cell, (ax, az, bx, bz) => {
      const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
      if (!den) return;
      const s = ((ax - x) * ez - (az - z) * ex) / den, u = ((ax - x) * dz - (az - z) * dx) / den;
      if (s > 0 && u >= 0 && u <= 1 && s < best) best = s;
    });
    return best;
  }
  /** Whether someone can start here: on the floor, not on a sofa or a table, and with a way out of the furniture. */
  function open(x, z, feet) {
    const around = [];
    for (let k = 0; k < 24; k++) {
      const r = k % 2 ? 1.5 : .9, h = floor(x + r * Math.cos(k * Math.PI / 12), z + r * Math.sin(k * Math.PI / 12), feet);
      if (h > feet - 1.1) around.push(h);
    }
    // A good part of what lies around is lower: this is the top of something.
    if (around.sort((a, b) => a - b)[Math.floor(around.length / 4)] < feet - .25) return false;
    const seen = new Set(["0,0"]), todo = [{ x, y: feet, z }];
    while (todo.length && seen.size < 400) {
      const from = todo.pop();
      if (Math.hypot(from.x - x, from.z - z) > 2) return true;
      for (const [dx, dz] of [[.3, 0], [-.3, 0], [0, .3], [0, -.3]]) {
        const to = walk({ ...from }, dx, dz), key = Math.round((to.x - x) / .3) + "," + Math.round((to.z - z) / .3);
        if (!seen.has(key)) { seen.add(key); todo.push(to); }
      }
    }
    return false;
  }
  /** The nearest place to (x, z) where someone can start, in sight of it and up to 3 m away. `y` is the height of the floor. */
  function nearest(x, z, y) {
    for (const r of [.4, .28]) for (let d = 0; d <= 3; d += .15) for (let k = 0; k < (d ? 24 : 1); k++) {
      const dx = Math.sin(k * Math.PI / 12), dz = Math.cos(k * Math.PI / 12), at = { x: x + dx * d, z: z + dz * d }, feet = floor(at.x, at.z, y);
      if (feet > y - 1 && !push({ ...at }, feet, r) && (!d || sight(x, y, z, dx, dz, d) >= d) && open(at.x, at.z, feet)) return { ...at, y: feet };
    }
  }
  /** Somewhere to stand near a height inside `inside(x, z)`: away from the walls, looking where the room is deepest. */
  function stand([x0, z0, x1, z1], y, inside = () => true) {
    let best;
    const across = Math.max(x1 - x0, z1 - z0) / 12 || 1;
    for (let x = x0; x <= x1; x += across) for (let z = z0; z <= z1; z += across) {
      if (!inside(x, z)) continue;
      const feet = floor(x, z, y);
      if (feet < y - 1 || push({ x, z }, feet, .45) || !open(x, z, feet)) continue;
      const away = Math.hypot(x - (x0 + x1) / 2, z - (z0 + z1) / 2) / (Math.hypot(x1 - x0, z1 - z0) || 1);
      let far = 0, yaw = 0, near = Infinity;
      const depth = Array.from({ length: 16 }, (_, k) => {
        const dx = -Math.sin(k * Math.PI / 8), dz = -Math.cos(k * Math.PI / 8), d = sight(x, feet, z, dx, dz, 16);
        near = Math.min(near, d);
        // What lies past the room counts little: it is often seen through a doorway, or behind a closed door.
        let own = 0;
        while (own < d && inside(x + dx * own, z + dz * own)) own += .4;
        return Math.min(own, d) + Math.max(0, d - own) * .15;
      });
      // A view is as wide as the screen, so each direction counts with its neighbours.
      depth.forEach((d, k) => {
        const wide = (d + depth[(k + 1) % 16] + depth[(k + 15) % 16] + (depth[(k + 2) % 16] + depth[(k + 14) % 16]) / 2) / 4;
        if (wide > far) { far = wide; yaw = k * Math.PI / 8; }
      });
      const score = Math.min(far, 12) * .5 + Math.min(near, 2) * 2 - away * 6;
      if (!best || score > best.score) best = { x, y: feet, z, yaw, score };
    }
    return best;
  }
  return { count, bounds: [minX, minZ, maxX, maxZ], floor, ceiling, slice, push, walk, sight, stand, nearest, plan(y, visit) { for (let t = 0; t < count; t++) if (level[t] < .8) cross(t, y, visit); } };
}

/** Triangles of a set of meshes as makeSolid wants them: `parts` lists { position, index, matrix } with column-major 4x4 matrices. */
export function trianglesOf(parts) {
  const out = new Float32Array(parts.reduce((n, p) => n + (p.index?.length ?? p.position.length / 3) * 3, 0));
  let n = 0;
  for (const { position, index, matrix: m } of parts) for (let i = 0; i < (index?.length ?? position.length / 3); i++) {
    const o = (index ? index[i] : i) * 3, x = position[o], y = position[o + 1], z = position[o + 2];
    out[n++] = m[0] * x + m[4] * y + m[8] * z + m[12]; out[n++] = m[1] * x + m[5] * y + m[9] * z + m[13]; out[n++] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return out;
}

// Illustrative ground outside the plot: every rim height runs straight outwards, so the
// neighborhood keeps the level of the nearest edge instead of climbing back to zero.
// `rim` is the plot outline as [x, y, z] points with positive XZ area.
// Returns triangles as [row, point] pairs of points; `rows` are the outward distances in metres.
export function extendRim(rim, rows) {
  const turn = (a, b, c) => {
    const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - b[0], vz = c[2] - b[2];
    return (ux * vz - uz * vx) / Math.hypot(ux, uz) / Math.hypot(vx, vz);
  };
  const triangles = [];
  let outline = rim;
  // shortcut: handles the plot's single re-entrant corner; loop over every one if the outline gains more.
  const notch = rim.findIndex((p, i) => turn(rim.at(i - 1), p, rim[(i + 1) % rim.length]) < -.5);
  if (notch >= 0) {
    const turned = [...rim.slice(notch), ...rim.slice(0, notch)], n = turned.length;
    const isCorner = i => turn(turned[i - 1], turned[i], turned[(i + 1) % n]) > .5;
    let next = 1, previous = n - 1;
    while (!isCorner(next)) next++;
    while (!isCorner(previous)) previous--;
    outline = turned.slice(next, previous + 1);
    // Bridge the two sides of the notch rung by rung, so the rays outside never cross.
    const left = [turned[0], ...turned.slice(previous).reverse()], right = turned.slice(0, next + 1);
    let i = 0, j = 0;
    while (i < left.length - 1 || j < right.length - 1) {
      const stepLeft = (i + 1) / (left.length - 1) <= (j + 1) / (right.length - 1);
      const added = stepLeft ? left[i + 1] : right[j + 1];
      if (i || j) triangles.push([left[i], right[j], added].map(p => ({ p, distance: 0 })));
      if (stepLeft) i++; else j++;
    }
  }
  const count = outline.length, normals = outline.map((p, i) => {
    const q = outline[(i + 1) % count], length = Math.hypot(q[0] - p[0], q[2] - p[2]);
    return [(q[2] - p[2]) / length, (p[0] - q[0]) / length];
  });
  const rays = normals.map((n, i) => {
    const m = normals.at(i - 1), k = 1 + n[0] * m[0] + n[1] * m[1];
    return [(n[0] + m[0]) / k, (n[1] + m[1]) / k];
  });
  const at = (i, distance) => {
    const p = outline[i % count], ray = rays[i % count];
    return { p: [p[0] + ray[0] * distance, p[1], p[2] + ray[1] * distance], distance };
  };
  for (let row = 1; row < rows.length; row++) for (let i = 0; i < count; i++) {
    const a = at(i, rows[row - 1]), b = at(i + 1, rows[row - 1]), c = at(i, rows[row]), d = at(i + 1, rows[row]);
    triangles.push([a, b, c], [b, d, c]);
  }
  return triangles;
}

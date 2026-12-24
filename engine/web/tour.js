// The walk through the building: keys and mouse as in a video game, or a stick and the finger on a phone.
import * as THREE from "three";
import { eyes, makeSolid, trianglesOf } from "./collision.js";
import { light } from "./finish.js";

const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
const words = {
  leave: "Salir del recorrido", places: "Ir a…", plan: "Plano", outside: "Exterior", loading: "Abriendo las puertas…", failed: "No se pudo abrir el recorrido interior.",
  keys: [["W A S D", "caminar"], ["Ratón", "mirar"], ["Mayús", "correr"], ["M", "destinos"], ["Esc", "soltar el ratón"]],
  touch: "Mueve el círculo para caminar y arrastra la vista para mirar.", look: "Haz clic en la vista para mirar con el ratón", go: "Entendido",
};
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * `solid`: meshes the visitor bumps into. `doors`: { object, slides, half, at, axis, width } in the axes of their parent, `at` on the hinge end.
 * `spots`: { label, note, image, box: [x0, z0, x1, z1], inside(x, z), y }, the first one is where the visit starts.
 * `ground(x, z)`: terrain height outside, or -Infinity. `room(x, y, z)`: { name, level } where the visitor stands.
 * `near(x, y, z)` tells the page where the visitor is, so it can show only what is close. `draw()` asks for a new frame.
 */
export function makeTour({ camera, canvas, solid: meshes, doors = [], spots, ground, room, near, draw, leave, labels = {} }) {
  const say = { ...words, ...labels };
  const solid = makeSolid(trianglesOf(meshes.map(mesh => ({ position: mesh.geometry.attributes.position.array, index: mesh.geometry.index?.array, matrix: mesh.matrixWorld.elements }))));
  const at = { x: 0, y: 0, z: 0 }, speed = { x: 0, z: 0 }, held = new Set(), stick = { x: 0, y: 0 };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)"), touch = matchMedia("(pointer: coarse)").matches;
  let active = false, yaw = 0, pitch = 0, head = 0, glow = 1, planAt, before, place, settled = false;

  // Doors swing away from the visitor or slide aside, and close behind.
  for (const door of doors) {
    const pivot = new THREE.Group();
    pivot.position.copy(door.at);
    door.object.parent.add(pivot);
    pivot.updateMatrixWorld(); pivot.attach(door.object);
    const side = new THREE.Vector3(-door.axis.z, 0, door.axis.x);
    Object.assign(door, { pivot, side, open: 0, turn: 1, middle: door.at.clone().addScaledVector(door.axis, door.width / 2) });
  }

  const hud = el("div", "tour"), top = el("div", "tour-top"), out = el("button", "tour-leave", say.leave), where = el("div", "tour-where"), name = el("strong"), level = el("span");
  hud.hidden = true; out.type = "button"; where.setAttribute("aria-live", "polite"); where.append(name, level); top.append(out, where);
  const map = el("canvas", "tour-map"), pen = map.getContext("2d"), aim = el("i", "tour-aim");
  map.width = map.height = 360; map.setAttribute("role", "img"); map.setAttribute("aria-label", say.plan);
  const go = el("button", "tour-go", say.places), list = el("div", "tour-places"); go.type = "button"; go.setAttribute("aria-expanded", "false"); list.hidden = true;
  let group;
  for (const spot of spots) {
    if (spot.group !== group) { group = spot.group; list.append(el("h3", "", group)); }
    const button = el("button"); button.type = "button";
    if (spot.image) { const image = new Image(); image.loading = "lazy"; image.src = spot.image; image.alt = ""; button.append(image); }
    const text = el("span", "", spot.label); if (spot.note) text.append(el("small", "", spot.note));
    button.append(text); button.onclick = () => { visit(spot); menu(false); if (!touch) lock(); }; list.append(button);
  }
  const help = el("div", "tour-help");
  if (touch) help.append(el("p", "", say.touch));
  else { const keys = el("dl"); for (const [key, does] of say.keys) { const row = el("div"); row.append(el("dt", "", key), el("dd", "", does)); keys.append(row); } help.append(el("p", "", say.look), keys); }
  const pad = el("div", "tour-pad"), knob = el("i"); pad.append(knob); pad.hidden = !touch;
  const veil = el("div", "tour-veil");
  hud.append(aim, top, go, list, map, pad, help, veil);
  document.body.append(hud);

  function menu(open) {
    list.hidden = !open; go.setAttribute("aria-expanded", String(open));
    if (open) { document.exitPointerLock?.(); list.querySelector("button")?.focus({ preventScroll: true }); }
  }
  const lock = () => { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* the mouse can still be dragged */ } };
  const locked = () => document.pointerLockElement === canvas;
  out.onclick = () => stop();
  go.onclick = () => menu(list.hidden);
  document.addEventListener("pointerlockchange", () => { if (active) { hud.classList.toggle("is-locked", locked()); if (locked()) help.hidden = true; draw(); } });

  const moves = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] }, turns = { ArrowLeft: 1, ArrowRight: -1 };
  addEventListener("keydown", event => {
    if (!active || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") { if (!list.hidden) { menu(false); go.focus(); } return; }
    if (event.code === "KeyM") { menu(list.hidden); return; }
    if (!list.hidden && /^Arrow/.test(event.code)) return;
    if (!moves[event.code] && !turns[event.code] && !/^Shift/.test(event.code)) return;
    held.add(event.code); event.preventDefault(); event.stopImmediatePropagation(); draw();
  }, true);
  addEventListener("keyup", event => held.delete(event.code));
  addEventListener("blur", () => held.clear());

  function look(dx, dy, scale) {
    yaw -= dx * scale; pitch = Math.max(-1.25, Math.min(1.25, pitch - dy * scale)); draw();
  }
  let finger;
  canvas.addEventListener("pointerdown", event => {
    if (!active) return;
    event.stopImmediatePropagation(); menu(false); help.hidden = true;
    if (event.pointerType === "mouse") return lock();
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY }; canvas.setPointerCapture(event.pointerId);
  }, true);
  // Some mice report one huge jump when the pointer gets locked.
  addEventListener("pointermove", event => {
    if (!active) return;
    if (locked()) { if (Math.abs(event.movementX) < 250 && Math.abs(event.movementY) < 250) look(event.movementX, event.movementY, .0021); }
    else if (finger?.id === event.pointerId) { look(event.clientX - finger.x, event.clientY - finger.y, .0052); finger.x = event.clientX; finger.y = event.clientY; }
  });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, event => { if (finger?.id === event.pointerId) finger = undefined; });
  const steer = event => {
    const box = pad.getBoundingClientRect(), r = box.width / 2; let x = (event.clientX - box.left) / r - 1, y = 1 - (event.clientY - box.top) / r; const n = Math.max(1, Math.hypot(x, y));
    stick.x = x / n; stick.y = y / n; knob.style.transform = `translate(${stick.x * r * .6}px,${-stick.y * r * .6}px)`; help.hidden = true; draw();
  };
  pad.onpointerdown = event => { pad.setPointerCapture(event.pointerId); steer(event); };
  pad.onpointermove = event => { if (pad.hasPointerCapture(event.pointerId)) steer(event); };
  pad.onlostpointercapture = () => { stick.x = stick.y = 0; knob.style.transform = ""; };

  // Plan of the floor the visitor is on, cut from the same triangles that stop them.
  const plans = new Map(), [x0, z0, x1, z1] = solid.bounds, scale = Math.min(14, 2400 / Math.max(x1 - x0, z1 - z0));
  function planOf(y) {
    const key = Math.round(y * 2);
    if (!plans.has(key)) {
      const sheet = document.createElement("canvas"), ink = sheet.getContext("2d");
      sheet.width = (x1 - x0) * scale; sheet.height = (z1 - z0) * scale;
      ink.strokeStyle = "#152540"; ink.lineWidth = 1.6; ink.beginPath();
      solid.plan(y + 1.25, (ax, az, bx, bz) => { ink.moveTo((ax - x0) * scale, (az - z0) * scale); ink.lineTo((bx - x0) * scale, (bz - z0) * scale); });
      ink.stroke();
      if (plans.size > 11) plans.delete(plans.keys().next().value);
      plans.set(key, sheet);
    }
    return plans.get(key);
  }
  function drawMap() {
    const size = map.width, zoom = 7.5;
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = "#fdfefe"; pen.fillRect(0, 0, size, size);
    pen.setTransform(zoom / scale, 0, 0, zoom / scale, size / 2 - (at.x - x0) * zoom, size / 2 - (at.z - z0) * zoom);
    pen.drawImage(planOf(planAt), 0, 0);
    pen.setTransform(Math.cos(yaw), -Math.sin(yaw), Math.sin(yaw), Math.cos(yaw), size / 2, size / 2);
    const cone = pen.createRadialGradient(0, 0, 0, 0, 0, 90); cone.addColorStop(0, "#2776bb66"); cone.addColorStop(1, "#2776bb00");
    pen.fillStyle = cone; pen.beginPath(); pen.moveTo(0, 0); pen.arc(0, 0, 90, -Math.PI / 2 - .55, -Math.PI / 2 + .55); pen.fill();
    pen.fillStyle = "#003778"; pen.strokeStyle = "#fff"; pen.lineWidth = 4; pen.beginPath(); pen.arc(0, 0, 10, 0, 7); pen.stroke(); pen.fill();
  }

  /** Closed, in its frame and in sight. */
  function shut(door) {
    door.open = 0; door.pivot.visible = true; door.pivot.position.copy(door.at); door.pivot.rotation.y = 0;
    door.pivot.updateWorldMatrix(false, true);
  }
  /** Puts the visitor somewhere: a spot of the list, or a point with a direction. */
  function visit(spot) {
    const [minX, minZ, maxX, maxZ] = spot.box, found = spot.at ?? solid.stand(spot.box, spot.y + .3, spot.inside);
    Object.assign(at, found ?? { x: (minX + maxX) / 2, y: spot.y, z: (minZ + maxZ) / 2 });
    yaw = found?.yaw ?? 0; pitch = 0; head = at.y + eyes; speed.x = speed.z = 0; planAt = at.y; settled = false;
    if (!reduced.matches) veil.animate({ opacity: [1, 0] }, { duration: 600, easing: "ease-out" });
    doors.forEach(shut);
    draw();
  }

  const forward = new THREE.Vector3(), beside = new THREE.Vector3();
  /** Advances the walk by `dt` seconds and places the camera. Says whether anything is still moving. */
  function advance(dt) {
    let x = stick.x, y = stick.y, spin = 0;
    for (const code of held) { x += moves[code]?.[0] ?? 0; y += moves[code]?.[1] ?? 0; spin += turns[code] ?? 0; }
    yaw += spin * dt * 1.7;
    const n = Math.max(1, Math.hypot(x, y)), pace = held.has("ShiftLeft") || held.has("ShiftRight") ? 5.2 : 2.5, ease = 1 - Math.exp(-dt * 11), sin = Math.sin(yaw), cos = Math.cos(yaw);
    speed.x += ((cos * x - sin * y) / n * pace - speed.x) * ease; speed.z += ((-sin * x - cos * y) / n * pace - speed.z) * ease;
    let busy = Boolean(x || y || spin) || Math.hypot(speed.x, speed.z) > .02;
    if (Math.hypot(speed.x, speed.z) > .02) {
      const from = { x: at.x, z: at.z };
      solid.walk(at, speed.x * dt, speed.z * dt, ground);
      // Whatever a wall takes from the step, it takes from the speed.
      if (dt) { speed.x = (at.x - from.x) / dt * .5 + speed.x * .5; speed.z = (at.z - from.z) / dt * .5 + speed.z * .5; }
    }
    head += (at.y + eyes - head) * (1 - Math.exp(-dt * 12));
    if (Math.abs(at.y + eyes - head) > .004) busy = true;

    if (doors.length) doors[0].pivot.parent.worldToLocal(beside.set(at.x, at.y, at.z));
    for (const door of doors) {
      const dx = beside.x - door.middle.x, dz = beside.z - door.middle.z, close = Math.abs(beside.y - door.at.y) < 1.4 && Math.hypot(dx, dz) < door.width / 2 + 1.35, goal = close ? 1 : 0;
      // Each door is a drawing order of its own; far away nobody can tell it from its frame.
      door.pivot.visible = Math.hypot(dx, dz) < (glow > 1.4 ? 40 : 90);
      if (door.open === goal) continue;
      if (!door.open) door.turn = dx * door.side.x + dz * door.side.z > 0 ? 1 : -1;
      door.open = goal ? Math.min(1, door.open + dt * 2.2) : Math.max(0, door.open - dt * 1.4);
      const k = smooth(door.open, 0, 1);
      if (door.slides) door.pivot.position.copy(door.at).addScaledVector(door.axis, k * door.width * (door.half ? .47 : .92));
      else door.pivot.rotation.y = door.turn * k * 1.5;
      door.pivot.updateWorldMatrix(false, true);   // the page keeps the rest of the scene still
      busy = true;
    }

    // Eyes get used to the light: brighter indoors, plain under the sky.
    const roof = solid.ceiling(at.x, at.z, at.y) - at.y, indoors = roof < 7 ? 1.9 : 1;
    if (!settled) { glow = indoors; settled = true; }
    glow += (indoors - glow) * (1 - Math.exp(-dt * 2.2));
    if (Math.abs(indoors - glow) > .01) busy = true;
    light.exposure.value = glow;

    if (Math.abs(at.y - planAt) > .9) planAt = at.y;
    const here = room?.(at.x, at.y, at.z) ?? {}, now = (here.name ?? (roof === Infinity ? say.outside : "")) + "|" + (here.level ?? "");
    if (now !== place) { place = now; [name.textContent, level.textContent] = now.split("|"); }
    near?.(at.x, at.y, at.z);
    drawMap();
    camera.position.set(at.x, head, at.z);
    camera.lookAt(forward.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).add(camera.position));
    return busy;
  }

  function start(spot = spots[0]) {
    if (!active) {
      before = { fov: camera.fov, near: camera.near, zoom: camera.zoom, exposure: light.exposure.value, focus: document.activeElement };
      active = true; hud.hidden = false; help.hidden = false; document.documentElement.classList.add("touring");
      camera.near = .1; camera.zoom = 1; camera.clearViewOffset(); lens(canvas.clientWidth / canvas.clientHeight);
      out.focus({ preventScroll: true });
    }
    visit(spot);
  }
  function stop() {
    if (!active) return;
    active = false; hud.hidden = true; menu(false); held.clear(); document.exitPointerLock?.(); document.documentElement.classList.remove("touring");
    camera.fov = before.fov; camera.near = before.near; camera.zoom = before.zoom; camera.updateProjectionMatrix();
    light.exposure.value = before.exposure; doors.forEach(shut);
    leave?.(); before.focus?.focus?.({ preventScroll: true });
  }
  /** Wider lens on tall screens, so a phone sees more than a slice of the room. */
  function lens(aspect) { camera.aspect = aspect; camera.fov = aspect < 1 ? 78 : 64; camera.updateProjectionMatrix(); }
  return { start, stop, advance, lens, visit, spots, get active() { return active; }, at, solid, words: say };
}

/** Splits off the triangles of `mesh` whose corners all pass `inside(point)`, in world metres: { rest, piece } as geometries, or nothing if there are none. */
export function split(mesh, inside) {
  const { geometry } = mesh, position = geometry.attributes.position, at = new THREE.Vector3(), rest = [], piece = [], count = (geometry.index ?? position).count;
  for (let i = 0; i < count; i += 3) {
    const corners = [0, 1, 2].map(k => geometry.index ? geometry.index.getX(i + k) : i + k);
    (corners.every(c => inside(at.fromBufferAttribute(position, c).applyMatrix4(mesh.matrixWorld))) ? piece : rest).push(...corners);
  }
  if (!piece.length) return;
  const [a, b] = [rest, piece].map(list => { const part = new THREE.BufferGeometry(); Object.assign(part.attributes, geometry.attributes); return part.setIndex(list); });
  return { rest: a, piece: b };
}

/** The doors of `recorrido.glb`: rows of [slides, x, y, z, axis x, axis y, width, height, first half], in the Z-up axes of the CAD model. */
export function readDoors(scene, rows) {
  const pieces = new Map();
  scene.traverse(o => { const k = o.isMesh && /^puerta_(\d+)_/.exec(o.name)?.[1]; if (k != null) pieces.set(Number(k), [...(pieces.get(Number(k)) ?? []), o]); });
  return rows.flatMap(([slides, x, y, z, ax, ay, width, , first], k) => {
    const parts = pieces.get(k); if (!parts) return [];
    const object = new THREE.Group(); scene.add(object); object.add(...parts);
    // Half of a wide sliding door stays put.
    const half = Boolean(slides) && width > 1.4;
    if (half && !first) return [];
    return [{ object, slides: Boolean(slides), half, at: new THREE.Vector3(x, z, -y), axis: new THREE.Vector3(ax, 0, -ay), width }];
  });
}

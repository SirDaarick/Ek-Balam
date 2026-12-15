// Blokey bubble: a turnable 3D block next to the reasons to use it. Sizes (cm), weight and strength come from the maker's
// technical sheet, the copy from https://www.arkinovsystems.com/blokey (both read 2026-12-12).
// three.js loads on the first opening, so check.mjs can import this file without it.

// Only walls are built with Blokey: floor plates, the roof and the vertical cores never are, not even their vertical edges.
// modelo/revit/build.py ends each mesh name with its finish.
export const isWall = (name, normalY) => /_(muro|ladrillo)$/.test(name) && !name.includes("elevadores") && Math.abs(normalY) < 0.5;

export const block = { length: 20, width: 10, height: 8, collar: 2 };
// Stepped running bond, centre block of the first course first: it is the one shown alone.
export const courses = [5, 4, 3].flatMap((count, row) => Array.from({ length: count }, (_, i) => [(i - (count - 1) / 2) * block.length, row * block.height]))
  .sort((a, b) => a[1] - b[1] || Math.abs(a[0]) - Math.abs(b[0]));

const reasons = [
  ["70%", "Hasta 70% menos tiempo de obra", "Los muros se levantan en una fracción del tiempo."],
  ["0%", "Cero merma", "Cada pieza se usa completa: lo que se pide, se coloca."],
  ['<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14.3 4l1.7-2m0 5v-5h-5"/></svg>', "Hecho con material reciclado", "Más sostenible que los sistemas tradicionales."],
  ['<svg viewBox="0 0 24 24"><path d="M4 14h16v6H4zM6 10h5v4H6zM13 10h5v4h-5zM12 2v5m-2.5-2.5L12 7l2.5-2.5"/></svg>', "Se ensambla a mano", "Sin mezcla, sin cortes y sin herramientas especiales."],
];
const facts = [["20 × 10 × 8 cm", "Medidas"], ["386 g", "Peso por pieza"], ["6,000–6,500 kg", "Resistencia a compresión"]];

let dialog, scene;

function build() {
  dialog = document.createElement("dialog");
  dialog.className = "blokey";
  dialog.setAttribute("aria-labelledby", "blokey-title");
  dialog.innerHTML = `<div class="blokey-stage"><canvas tabindex="0" role="img" aria-label="Modelo 3D del Blokey Stándard. Usa las flechas para girarlo."></canvas>
    <div class="blokey-modes" role="group" aria-label="Vista del modelo"><button type="button" aria-pressed="true">Pieza</button><button type="button" aria-pressed="false">Armar muro</button></div>
    <span class="blokey-hint">Arrastra para girar · rueda o pellizco para acercar</span></div>
    <div class="blokey-copy"><p class="blokey-kicker">Los muros de este edificio</p><h2 id="blokey-title">Blokey</h2>
    <p>Bloques reciclados que encajan entre sí, sin mezcla.</p>
    <ul>${reasons.map(([mark, title, text]) => `<li><b aria-hidden="true">${mark}</b><div><strong>${title}</strong><span>${text}</span></div></li>`).join("")}</ul>
    <dl>${facts.map(([value, label]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
    <a href="https://www.arkinovsystems.com/blokey" target="_blank" rel="noopener">Datos del fabricante: Arkinov Systems</a></div>
    <div class="blokey-lca" role="group" aria-label="One Click LCA" hidden><img src="blokey/one-click-lca.webp" width="877" height="408" alt="One Click LCA">
    <img src="blokey/ahorro-carbono.webp" width="800" height="600" alt="Gráfica de One Click LCA: el potencial de ahorro de carbono baja en cada etapa del proyecto, del diseño conceptual al diseño técnico, la especificación y la construcción"></div>
    <button type="button" class="blokey-turn"></button>
    <button type="button" class="blokey-close" aria-label="Cerrar" autofocus>×</button>`;
  document.body.append(dialog);
  dialog.querySelector(".blokey-close").onclick = () => dialog.close();
  dialog.querySelector(".blokey-turn").onclick = () => turn(dialog.querySelector(".blokey-lca").hidden);
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onclose = () => scene?.stop();
}

// Second page: One Click LCA covers the block; the same arrow goes there and back.
function turn(on) {
  const arrow = dialog.querySelector(".blokey-turn");
  dialog.querySelector(".blokey-lca").hidden = !on;
  for (const part of dialog.querySelectorAll(".blokey-stage,.blokey-copy")) part.inert = on;
  arrow.textContent = on ? "‹" : "›";
  arrow.setAttribute("aria-label", on ? "Volver a Blokey" : "Siguiente: One Click LCA");
}

async function buildScene(canvas) {
  const [THREE, { OrbitControls }, { mergeGeometries }] = await Promise.all([
    import("three"), import("three/addons/controls/OrbitControls.js"), import("three/addons/utils/BufferGeometryUtils.js")]);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const { length, width, height, collar } = block;

  // Square of side `s` with rounded corners, centred on x.
  function square(s, x, Kind = THREE.Shape) {
    const h = s / 2, r = 0.6, p = new Kind();
    p.moveTo(x - h + r, -h);
    p.lineTo(x + h - r, -h); p.quadraticCurveTo(x + h, -h, x + h, -h + r);
    p.lineTo(x + h, h - r); p.quadraticCurveTo(x + h, h, x + h - r, h);
    p.lineTo(x - h + r, h); p.quadraticCurveTo(x - h, h, x - h, h - r);
    p.lineTo(x - h, -h + r); p.quadraticCurveTo(x - h, -h, x - h + r, -h);
    return p;
  }
  // Extrudes a plan upwards from height y.
  const raise = (shape, y, depth, bevel = 0) => new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 6,
  }).translate(0, 0, y + bevel).rotateX(-Math.PI / 2);

  // Each end carries a tongue and a groove that mate with the next block; half a turn leaves the block unchanged.
  const end = [[10, -5], [10, -4.3], [9.4, -4.3], [9.4, -3.5], [10, -3.5], [10, 3.55], [10.5, 3.55], [10.5, 4.25], [10, 4.25], [10, 5]];
  const outline = [...end, ...end.map(([x, y]) => [-x, -y])].map(([x, y]) => new THREE.Vector2(x, y));
  const body = (cell, y, depth) => {
    const shape = new THREE.Shape(outline);
    shape.holes = [-5, 5].map(x => square(cell, x, THREE.Path));
    return raise(shape, y, depth);
  };
  // The rim is 0.5 thick: a bevel of 0.25 or more per side would turn it inside out and cap the cell.
  const bevel = 0.2;
  const collars = [-5, 5].map(x => {
    const shape = square(9 - 2 * bevel, x);
    shape.holes = [square(8 + 2 * bevel, x, THREE.Path)];
    return raise(shape, height - 0.7, collar + 0.7, bevel);
  });
  const tongues = [1, -1].map(s => raise(new THREE.Shape([[10, 3.55], [10.5, 3.55], [10.5, 4.25], [10, 4.25]].map(([x, y]) => new THREE.Vector2(s * x, s * y))), height, 0.6));
  // The wider cells at the foot receive the collars of the course below.
  const geometry = mergeGeometries([body(9, 0, collar), body(8, collar, height - collar), ...collars, ...tongues]);

  // Porous finish: fine speckle used as both colour and relief.
  const speckle = document.createElement("canvas");
  speckle.width = speckle.height = 256;
  const ctx = speckle.getContext("2d"), pixels = ctx.createImageData(256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = Math.random() < 0.025 ? 150 : 222 + Math.random() * 33;
    pixels.data.set([v, v, v, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(speckle);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(0.1);
  texture.anisotropy = 8;

  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  gl.setPixelRatio(Math.min(devicePixelRatio, 2));
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFSoftShadowMap;
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 1, 900);
  world.add(new THREE.HemisphereLight(0xdfeaff, 0x3a4658, 1.5));
  const key = new THREE.DirectionalLight(0xfff1dc, 4.2);
  key.position.set(-45, 90, 60);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.08;
  Object.assign(key.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 10, far: 260 });
  const rim = new THREE.DirectionalLight(0x8fc4ff, 2.2);
  rim.position.set(60, 35, -70);
  world.add(key, rim);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.38 }));
  floor.receiveShadow = true;
  const blocks = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: 0xb9b1a3, map: texture, bumpMap: texture, bumpScale: 0.6, roughness: 0.92 }), courses.length);
  blocks.castShadow = blocks.receiveShadow = true;
  blocks.frustumCulled = false;
  const tone = new THREE.Color();
  courses.forEach((_, i) => blocks.setColorAt(i, tone.setScalar(i ? 0.9 + 0.1 * ((i * 7) % 5) / 4 : 1)));
  world.add(floor, blocks);

  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 30, maxDistance: 330, maxPolarAngle: Math.PI * 0.49, autoRotateSpeed: 1.4 });
  controls.addEventListener("start", () => { controls.autoRotate = false; });
  const up = new THREE.Vector3(0, 1, 0);
  canvas.addEventListener("keydown", e => {
    const turn = { ArrowLeft: -0.15, ArrowRight: 0.15 }[e.key];
    if (!turn) return;
    e.preventDefault();
    controls.autoRotate = false;
    camera.position.sub(controls.target).applyAxisAngle(up, turn).add(controls.target);
  });

  let built = 0, goal = 0, last = 0, fit = 1;
  const matrix = new THREE.Matrix4(), ease = t => 1 - (1 - t) ** 3;
  // Each block drops onto its course after the previous one.
  function place() {
    courses.forEach(([x, y], i) => {
      const t = i ? THREE.MathUtils.clamp(built * (courses.length + 3) / 4 - (i - 1) / 4, 0, 1) : 1;
      matrix.makeTranslation(x, y + (1 - ease(t)) * 45, 0);
      if (t === 0) matrix.scale(new THREE.Vector3(0, 0, 0));
      blocks.setMatrixAt(i, matrix);
    });
    blocks.instanceMatrix.needsUpdate = true;
  }
  // The camera steps back ahead of the falling blocks.
  const back = () => THREE.MathUtils.smoothstep(built, 0, 0.45);
  const distance = () => THREE.MathUtils.lerp(58, 178, back()) * fit;
  // Keeps the visitor's angle while the subject grows from one block to a wall.
  function frame() {
    const way = camera.position.clone().sub(controls.target).setLength(distance());
    controls.target.y = THREE.MathUtils.lerp(4.5, 12, back());
    camera.position.copy(controls.target).add(way);
  }
  function draw(time) {
    const dt = last ? Math.min((time - last) / 1000, 0.1) : 0;
    last = time;
    if (built !== goal) {
      const step = reduced.matches ? 1 : dt / (goal ? 2.6 : 0.9);
      built = goal ? Math.min(1, built + step) : Math.max(0, built - step);
      place(); frame();
    }
    controls.update(dt);
    gl.render(world, camera);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement;
    if (!w || !h) return;
    gl.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Narrow stages step back so the whole length still fits.
    fit = Math.max(1, 1.15 / camera.aspect);
    frame();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  return {
    show(wall) { goal = Number(wall); },
    start() {
      built = goal = last = 0;
      controls.autoRotate = !reduced.matches;
      camera.position.set(30, 30, 44);
      resize(); place();
      gl.setAnimationLoop(draw);
    },
    stop() { gl.setAnimationLoop(null); },
  };
}

// Opens the bubble growing from the clicked wall (viewport pixels).
export async function openBlokey(x, y) {
  if (!dialog) build();
  if (dialog.open) return;
  turn(false);
  dialog.showModal();
  const box = dialog.getBoundingClientRect();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const from = `translate(${x - box.left - box.width / 2}px,${y - box.top - box.height / 2}px) scale(.04)`;
    dialog.animate([{ transform: from, opacity: 0, borderRadius: "50%" }, { opacity: 1, offset: 0.35 }, { transform: "none", opacity: 1 }], { duration: 560, easing: "cubic-bezier(.2,1.15,.35,1)" });
  }
  const [piece, wall] = dialog.querySelectorAll(".blokey-modes button");
  const choose = on => { piece.setAttribute("aria-pressed", String(!on)); wall.setAttribute("aria-pressed", String(on)); scene?.show(on); };
  piece.onclick = () => choose(false);
  wall.onclick = () => choose(true);
  choose(false);
  scene ??= await buildScene(dialog.querySelector("canvas"));
  if (dialog.open) scene.start();
}

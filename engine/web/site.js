// The generic page: everything it says and shows comes from proyecto.json (written by hand) and modelo/ (written by engine/new.mjs).
const $ = s => document.querySelector(s), root = document.documentElement;
const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
const read = async url => { const r = await fetch(url); if (!r.ok) throw Error(url + " " + r.status); return r.json(); };
const button = (text, act, className) => { const b = el("button", className, text); b.type = "button"; b.onclick = act; return b; };

const [page, model] = await Promise.all([read("proyecto.json"), read("modelo/modelo.json")]);
const say = { start: "Ver el proyecto", walk: "Recorrer el interior", enter: "Entrar a este espacio", loading: "Cargando maqueta…", opening: "Abriendo las puertas…", failed: "La vista 3D no está disponible en este equipo.", all: "Completo", ...page.labels };
for (const [name, value] of Object.entries(page.colors ?? {})) root.style.setProperty("--" + name, value);
root.lang = page.lang ?? "es"; document.title = page.title;

// Text first: the page reads well before the model arrives, and without it.
const story = $("#story"), chapters = $("#chapters"), parts = [], walks = [];
$("#home").textContent = page.title; $("#credit").textContent = page.author ?? "";
for (const [i, s] of page.sections.entries()) {
  const part = el("section", i ? "" : "cover"), panel = el("div", "panel");
  part.id = s.id; part.dataset.side = s.side ?? "left";
  if (s.kicker) panel.append(el("small", "", s.kicker));
  panel.append(el(i ? "h2" : "h1", "", s.title));
  for (const text of [s.text ?? []].flat()) panel.append(el("p", "", text));
  if (s.figures?.length) { const list = el("dl", "figures"); for (const [value, label] of s.figures) { const row = el("div"); row.append(el("dt", "", label), el("dd", "", value)); list.append(row); } panel.append(list); }
  if (s.list?.length) { const list = el("ul"); list.append(...s.list.map(text => el("li", "", text))); panel.append(list); }
  if (s.image) { const figure = el("figure"), image = new Image(); image.loading = "lazy"; image.src = s.image.src; image.alt = s.image.alt ?? s.title; figure.append(image); if (s.image.caption) figure.append(el("figcaption", "", s.image.caption)); panel.append(figure); }
  if (!i || s.walk) {
    const paths = el("div", "paths"), walk = button(s.walk && s.walk !== true ? say.enter : say.walk, () => enter(s.walk === true ? undefined : s.walk, walk), i ? "main" : "");
    if (!i && page.sections[1]) paths.append(button(say.start, () => go(1), "main"));
    walk.hidden = true; walks.push(walk); paths.append(walk); panel.append(paths);
  }
  part.append(panel); story.append(part); parts.push(part);
  if (s.menu) { const link = el("a", "", s.menu); link.href = "#" + s.id; chapters.append(link); }
}
const go = i => parts[Math.max(0, Math.min(parts.length - 1, i))].scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
$("#prev").onclick = () => go(active - 1); $("#next").onclick = () => go(active + 1);
$("#help").onclick = () => $("#guide").showModal();
addEventListener("keydown", e => {
  if (root.classList.contains("touring") || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || e.target.closest?.("input,select,textarea")) return;
  const step = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key];
  if (step) { e.preventDefault(); go(active + step); }
  else if (e.key.toLowerCase() === "h") root.classList.toggle("clean");
  else if (e.key.toLowerCase() === "f") (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
});

let active = -1, show = () => {}, enter = () => {};
function follow() {
  let i = parts.findIndex(p => p.getBoundingClientRect().bottom > innerHeight * .55); if (i < 0) i = parts.length - 1;
  if (i === active || root.classList.contains("touring")) return;
  active = i;
  parts.forEach((p, k) => p.classList.toggle("is-active", k === i));
  let near; for (const a of chapters.children) { a.removeAttribute("aria-current"); if (parts.findIndex(p => "#" + p.id === a.getAttribute("href")) <= i) near = a; }
  near?.setAttribute("aria-current", "location");
  $("#count").textContent = `${i + 1} / ${parts.length}`; $("#prev").disabled = !i; $("#next").disabled = i === parts.length - 1;
  show(page.sections[i]);
}
addEventListener("scroll", follow, { passive: true });
if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ behavior: "instant" });   // the browser looked for it before it existed
follow();

try { await scene(); } catch (error) { console.warn("3D unavailable", error); $("#state").textContent = say.failed; root.classList.add("ready"); }

async function scene() {
  // Loaded here, not at the top: when three.js cannot be downloaded the texts still show.
  const [THREE, { OrbitControls }, { GLTFLoader }, { DRACOLoader }, { derive, light, loadLight, makeFinisher, makeSky, skyReflection }, { makeTour, readDoors }] = await Promise.all([
    import("three"), import("three/addons/controls/OrbitControls.js"), import("three/addons/loaders/GLTFLoader.js"), import("three/addons/loaders/DRACOLoader.js"), import("./finish.js"), import("./tour.js")]);
  const canvas = $("canvas"), phone = innerWidth < 760, reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  gl.localClippingEnabled = true; gl.shadowMap.enabled = true; gl.shadowMap.autoUpdate = false; gl.shadowMap.type = THREE.PCFSoftShadowMap;
  const stage = new THREE.Scene(), span = Math.max(model.high[0] - model.low[0], model.high[1] - model.low[1], 8), tall = model.high[2] - model.levels[0].z;
  stage.background = new THREE.Color(0xffffff); stage.fog = new THREE.Fog(0xffffff, 1, 2);
  const camera = new THREE.PerspectiveCamera(38, 1, span / 200, span * 14), controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, enableZoom: false, enablePan: false, maxPolarAngle: 1.5 });
  canvas.style.touchAction = "";   // OrbitControls takes every gesture; the style sheet leaves the vertical one to the page
  // `north` turns the sun with the plan: degrees from the top of the drawing to true north, clockwise.
  const sun = new THREE.DirectionalLight(0xffffff, 2), toSun = new THREE.Vector3(-100, 200, 115).normalize(), middle = new THREE.Vector3(0, model.levels[0].z + tall / 2, 0);
  sun.position.copy(middle).addScaledVector(toSun, span * 2); sun.target.position.copy(middle); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(phone ? 2048 : 4096); Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: span * 5 });
  sun.shadow.normalBias = .1; sun.shadow.bias = -.00015; stage.add(sun, sun.target);
  const sky = makeSky(toSun, span * 6); sky.visible = false; stage.add(sky);

  const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/");
  const [{ scene: house }, walls, soil] = await Promise.all([
    new GLTFLoader().setDRACOLoader(draco).loadAsync("modelo/modelo.glb", e => { if (e.total) root.style.setProperty("--load", .9 * e.loaded / e.total); }), loadLight("modelo/luz.webp"), loadLight("modelo/luz-suelo.webp")]);
  draco.dispose();
  const dress = makeFinisher(gl, { environment: skyReflection(gl, toSun), size: phone ? 512 : 1024, custom: page.finishes });
  // Materials are named "finish|colour"; `paint` in proyecto.json changes the colour of a finish, `swap` gives it another one.
  const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6), made = new Map(), glass = [], melt = { value: 1 }; let rows = [], solid;
  house.traverse(o => { if (o.userData.doors) rows = JSON.parse(o.userData.doors); });
  for (const o of house.getObjectsByProperty("isMesh", true)) {
    if (o.name === "colision") { solid = o; continue; }
    const field = o.name === "suelo", [first, colour] = field ? ["suelo", page.ground ? undefined : "d8d5ce"] : o.material.name.split("|"), finish = field ? page.ground ?? "muro" : page.swap?.[first] ?? first, clear = finish === "vidrio";
    const lit = field ? "ground" : o.geometry.attributes.uv ? "map" : o.geometry.attributes.color ? "vertex" : undefined, key = [finish, colour, lit].join();
    if (!made.has(key)) made.set(key, dress(new THREE.MeshStandardMaterial({ color: page.paint?.[first] ?? (colour ? "#" + colour : "#6f8a4f"), side: THREE.DoubleSide, clippingPlanes: [cut], ...(clear && { transparent: true, opacity: .34, depthWrite: false, roughness: .06 }) }),
      finish, { lit, map: lit === "ground" ? soil : walls, reach: model.reach, box: !lit || lit === "vertex", glow: .6 }));
    o.material = made.get(key); o.receiveShadow = true; o.castShadow = !clear && !field;
    if (clear) glass.push(o.material);
    // The ground melts into the white page; walking on it, it goes on to the horizon.
    if (field) o.material = derive(o.material, { clippingPlanes: [] }, shader => {
      shader.uniforms.melt = melt;
      shader.fragmentShader = "uniform float melt;\n" + shader.fragmentShader.replace("#include <dithering_fragment>", `gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(1.),melt*smoothstep(.42,.95,length(finishAt.xz)/${model.reach.toFixed(1)}));`);
    }, "ground");
  }
  solid.removeFromParent(); solid.updateMatrixWorld(true); stage.add(house); house.updateMatrixWorld(true);

  // Each section looks from an angle (degrees, 0 = south, 90 = east) and a height; the distance fits the building beside its text.
  let flight, tour, width, height, queued, last = 0, view = page.sections[active];
  function pose(s) {
    const v = { azimuth: 35, elevation: 30, zoom: 1, ...(s.level != null && { elevation: 72 }), ...s.view }, a = v.azimuth * Math.PI / 180, e = v.elevation * Math.PI / 180;
    const back = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)), right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), up = back.clone().cross(right);
    // Every corner of the building has to fit in the part of the screen its text leaves free.
    const wide = width > 760, half = Math.tan(camera.fov * Math.PI / 360), tan = [half * width / height * (wide ? .62 : .92), half * (wide ? .78 : .5)]; let distance = 1;
    for (const x of [model.low[0], model.high[0]]) for (const y of [model.low[1], model.high[1]]) for (const z of [model.levels[0].z, model.high[2]]) {
      const corner = new THREE.Vector3(x, z, -y).sub(middle);
      distance = Math.max(distance, corner.dot(back) + Math.max(Math.abs(corner.dot(right)) / tan[0], Math.abs(corner.dot(up)) / tan[1]));
    }
    distance /= v.zoom;
    const target = v.target ? new THREE.Vector3(v.target[0], v.target[2] ?? 0, -v.target[1]) : middle.clone();
    return { target, position: back.multiplyScalar(distance).add(target), side: !wide ? 0 : s.side === "right" ? .17 : -.17 };
  }
  let aside = 0;
  const place = () => camera.setViewOffset(width, height, aside * width, width > 760 ? 0 : height * .2, width, height);
  show = s => {
    view = s;
    const goal = pose(s), from = { position: camera.position.clone(), target: controls.target.clone(), side: aside }, top = s.level != null ? (model.levels[s.level] ?? model.levels.at(-1)).z + (page.cut ?? 1.5) : model.high[2] + 5;
    const start = performance.now(), length = reduced.matches || !last ? 0 : 1500, low = Math.min(cut.constant, model.high[2] + 5);
    light.lift.value = s.level != null ? .3 : 1;
    flight = now => {
      const t = length ? Math.min(1, (now - start) / length) : 1, k = t * t * (3 - 2 * t);
      // Around the building, never through it.
      const a = from.position.clone().sub(from.target), b = goal.position.clone().sub(goal.target), p = new THREE.Spherical().setFromVector3(a), q = new THREE.Spherical().setFromVector3(b);
      const turn = Math.atan2(Math.sin(q.theta - p.theta), Math.cos(q.theta - p.theta));
      controls.target.lerpVectors(from.target, goal.target, k);
      camera.position.setFromSphericalCoords(p.radius + (q.radius - p.radius) * k, p.phi + (q.phi - p.phi) * k, p.theta + turn * k).add(controls.target);
      aside = from.side + (goal.side - from.side) * k; cut.constant = low + (top - low) * k; place();
      gl.shadowMap.needsUpdate = true;
      if (t === 1) flight = undefined;
    };
    draw();
  };
  function draw() { if (!queued) { queued = true; requestAnimationFrame(frame); } }
  function frame(now) {
    queued = false;
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
    let busy;
    if (tour?.active) busy = tour.advance(dt);
    else {
      if (flight) { flight(now); camera.lookAt(controls.target); busy = Boolean(flight); } else busy = controls.update();
      const far = camera.position.distanceTo(controls.target); stage.fog.near = far + span * .55; stage.fog.far = far + model.reach * 1.15;
    }
    light.sky.value.setScalar(1.5);
    gl.render(stage, camera);
    root.style.setProperty("--north", `${(page.north ?? 0) + controls.getAzimuthalAngle() * 180 / Math.PI}deg`);
    if (busy) draw();
  }
  controls.addEventListener("change", draw);
  THREE.DefaultLoadingManager.onLoad = draw;   // pictures used as materials arrive after the first frame
  const near = scale => { camera.position.sub(controls.target).multiplyScalar(scale).add(controls.target); draw(); };
  $("#in").onclick = () => near(.82); $("#out").onclick = () => near(1.22); $("#reset").onclick = () => show(view);
  function resize() {
    width = innerWidth; height = innerHeight;
    gl.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 2)); gl.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
    if (tour?.active) { tour.lens(width / height); draw(); } else show(view);
  }
  addEventListener("resize", resize);

  enter = (label, from) => {
    if (tour?.active) return;
    const text = from?.textContent; if (from) from.textContent = say.opening;
    // The first visit prepares the walls: let the button say so before the page stops for it.
    setTimeout(() => {
      try {
        tour ??= makeTour({ camera, canvas, solid: [solid], doors: readDoors(house, rows), draw, labels: page.tour?.labels,
          spots: (page.tour?.spots ?? model.spots).map(s => { const [x0, y0, x1, y1] = s.box; return { ...s, group: model.levels[s.level]?.name, y: s.z, box: [x0, -y1, x1, -y0] }; }),
          ground: () => model.levels[0].z - .04,
          room(x, y, z) {
            const level = Math.max(0, model.levels.findLastIndex(l => l.z < y + 1)), inside = s => { const [a, b, c, d] = s.box; return s.level === level && x >= a && x <= c && -z >= b && -z <= d; };
            const indoors = x > model.low[0] && x < model.high[0] && -z > model.low[1] && -z < model.high[1];
            return indoors ? { name: (page.tour?.spots ?? model.spots).find(inside)?.label ?? model.levels[level].name, level: model.levels[level].name } : {};
          },
          leave() { stage.matrixWorldAutoUpdate = true; melt.value = 1; sky.visible = false; stage.fog = fog; controls.enabled = true; for (const m of glass) m.opacity = .34; last = 0; resize(); follow(); } });
        if (!tour.spots.length) throw Error("There is nowhere to stand in this model");
        const fog = stage.fog; stage.fog = null; melt.value = 0; sky.visible = true; controls.enabled = false; flight = undefined; cut.constant = 1e6; light.lift.value = .85;
        for (const m of glass) m.opacity = .13;
        gl.shadowMap.needsUpdate = true;
        tour.start(tour.spots.find(s => s.label === (label ?? page.tour?.start ?? model.start)));
        stage.updateMatrixWorld(true); stage.matrixWorldAutoUpdate = false;   // only the doors move, and they place themselves
        draw();
      } catch (error) { console.warn("Tour not opened", error); }
      if (from) from.textContent = text;
    }, 30);
  };
  resize(); await gl.compileAsync(stage, camera);
  for (const b of walks) b.hidden = !(page.tour?.spots ?? model.spots).length;
  root.classList.add("ready");
}

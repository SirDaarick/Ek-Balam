"""Any architectural model -> the files the generic page reads.

blender -b --factory-startup --python-exit-code 3 --python convert.py -- model.(pkl|glb|gltf|fbx|obj|stl|blend) output-folder [--light 4096] [--scale 1]

Writes modelo.glb (one mesh per finish, every door leaf apart, and the hidden mesh the visitor bumps into), luz.webp (baked light of the
big flat surfaces), luz-suelo.webp (light on the ground) and modelo.json (levels, places to visit and measures).
.pkl comes from engine/read.py, which reads IFC and DXF.
"""
import argparse
import json
import math
import os
import pickle
import re
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import light as lit  # noqa: E402
from names import COLORS, DOOR, SLIDES, finish_of, plain  # noqa: E402

args = argparse.ArgumentParser()
args.add_argument("source"); args.add_argument("folder")
args.add_argument("--light", type=int, help="side of the light map, in pixels; by default, by the size of the building")
args.add_argument("--scale", type=float, help="metres per unit of the file, when the guess is wrong")
args = args.parse_args(sys.argv[sys.argv.index("--") + 1:])
os.makedirs(args.folder, exist_ok=True)
SAMPLES = 64 if args.light and args.light < 1024 else 512
BUDGET = 350_000        # triangles of everything that is not a big flat surface
WIDE = .35              # metres: flat faces wider than this use the light map


def native(path):
    kind = path.lower().rsplit(".", 1)[-1]
    if kind == "blend": bpy.ops.wm.open_mainfile(filepath=path)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        {"glb": bpy.ops.import_scene.gltf, "gltf": bpy.ops.import_scene.gltf, "fbx": bpy.ops.import_scene.fbx, "obj": bpy.ops.wm.obj_import, "stl": bpy.ops.wm.stl_import}[kind](filepath=path)
    parts, view = [], bpy.context.evaluated_depsgraph_get()
    for instance in view.object_instances:
        ob = instance.object
        if ob.type not in {"MESH", "CURVE", "SURFACE", "FONT"} or ob.hide_render: continue
        me = ob.to_mesh()
        if me is None: continue
        me.calc_loop_triangles()
        if len(me.loop_triangles):
            turn = np.array(instance.matrix_world)
            v = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", v); v = v.reshape(-1, 3) @ turn[:3, :3].T + turn[:3, 3]
            t, which = np.empty(len(me.loop_triangles) * 3, int), np.empty(len(me.loop_triangles), int)
            me.loop_triangles.foreach_get("vertices", t); me.loop_triangles.foreach_get("material_index", which); t = t.reshape(-1, 3)
            if np.linalg.det(turn[:3, :3]) < 0: t = t[:, ::-1]
            name, layers = ob.original.name, " ".join(c.name for c in ob.original.users_collection)
            door = bool(DOOR.search(plain(name + " " + layers)))
            for i in np.unique(which):
                mat = me.materials[i] if i < len(me.materials) else None
                rgb, clear = None, False
                if mat:
                    rgb = tuple(mat.diffuse_color[:3])
                    shader = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if mat.node_tree else None
                    if shader:
                        rgb = None if shader.inputs["Base Color"].is_linked else tuple(shader.inputs["Base Color"].default_value[:3])
                        clear = shader.inputs["Alpha"].default_value < .7 or shader.inputs["Transmission Weight"].default_value > .5
                parts.append({"name": name, "kind": "door" if door else "piece", "slides": bool(SLIDES.search(plain(name))), "rgb": rgb,
                              "tone": "vidrio" if clear else finish_of(mat.name if mat else "", name + " " + layers), "v": v, "t": t[which == i]})
        ob.to_mesh_clear()
    return {"parts": parts, "levels": [], "rooms": []}


def welded(v, t):
    """Only the vertices in use, one per place, without empty triangles."""
    v, back = np.unique(np.round(v[t.ravel()], 4), axis=0, return_inverse=True)
    t = back.reshape(-1, 3)
    return v, t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def joined(parts):
    v, t, n = [], [], 0
    for a, b in parts: v.append(a); t.append(b + n); n += len(a)
    return (np.vstack(v), np.vstack(t)) if v else (np.zeros((0, 3)), np.zeros((0, 3), int))


BOX = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [1, 5, 7], [1, 7, 3], [0, 2, 6], [0, 6, 4]])
def boxes(low, high):
    """Closed boxes between pairs of opposite corners."""
    v = np.stack([np.stack([(low, high)[i][:, 0], (low, high)[j][:, 1], (low, high)[k][:, 2]], 1) for i in (0, 1) for j in (0, 1) for k in (0, 1)], 1)
    return v.reshape(-1, 3), (BOX[None] + 8 * np.arange(len(low))[:, None, None]).reshape(-1, 3)


def bits(v, t):
    """The connected bits of a piece: which one each triangle belongs to, and their corners."""
    label = np.arange(len(v))
    while True:
        low = label.copy()
        for a, b in ((0, 1), (1, 2), (2, 0)): np.minimum.at(low, t[:, a], label[t[:, b]]); np.minimum.at(low, t[:, b], label[t[:, a]])
        low = low[low]
        if (low == label).all(): break
        label = low
    names, of = np.unique(label, return_inverse=True)
    lo, hi = np.full((len(names), 3), np.inf), np.full((len(names), 3), -np.inf)
    np.minimum.at(lo, of, v); np.maximum.at(hi, of, v)
    return of[t[:, 0]], lo, hi


def plainer(v, t):
    """Without screws, hinges and handles, which nobody sees at the scale of a building."""
    if len(t) < 200: return v, t
    of, lo, hi = bits(v, t)
    size = (hi - lo).max(1)
    return welded(v, t[size[of] > min(.12, size.max() * .2)])


def material(tone, rgb):
    name = f"{tone}|{'%02x%02x%02x' % tuple(int(255 * min(1, max(0, c)) ** (1 / 2.2)) for c in rgb)}"
    return lit.colour(name, rgb)


def put(name, v, t, tone, rgb):
    ob = lit.new_object(name, v, t)
    ob.data.materials.append(material(tone, rgb))
    return ob


data = pickle.load(open(args.source, "rb")) if args.source.endswith(".pkl") else native(args.source)
for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
parts = [p for p in data["parts"] if len(p["t"])]
if not parts: sys.exit("The model has no surfaces.")
lit.use_gpu()

# Scale: a building measures metres, whatever the file says.
corners = np.vstack([p["v"][np.unique(p["t"])] for p in parts])
extent = np.ptp(np.percentile(corners, [2, 98], axis=0), axis=0).max()
# read.py already writes metres.
scale = args.scale or (1 if args.source.endswith(".pkl") else .001 if extent > 5000 else .01 if extent > 500 else 1)
if scale != 1: print("SCALE", scale, "metres per unit (change it with --scale)")
seen = {}
for p in parts:      # pieces of one element share their vertices
    seen.setdefault(id(p["v"]), p["v"] * scale); p["v"] = seen[id(p["v"])]
# The building stands on the origin; terrain does not count.
body = np.vstack([p["v"][np.unique(p["t"])] for p in parts if p["kind"] != "site" and p["tone"] not in ("pasto", "asfalto", "verde")] or [corners * scale])
low, high = np.percentile(body, .5, axis=0), np.percentile(body, 99.5, axis=0)
shift = np.array([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, 0])
low, high = low - shift, high - shift
for p in parts: p["v"], p["t"] = welded(p["v"] - shift, p["t"])
parts = [p for p in parts if len(p["t"])]

# The model's own colour wins, unless it is the grey or white an author never chose.
for p in parts:
    chosen = p["rgb"] is not None and max(p["rgb"]) - min(p["rgb"]) > .04
    p["rgb"] = tuple(round(min(.9, max(.02, c)) * 24) / 24 for c in p["rgb"]) if chosen and p["tone"] not in ("vidrio", "pasto", "verde") else COLORS[p["tone"]]

# Big flat faces go to the light map; the rest keeps its light per vertex and fits in the budget.
flat, small, doors, solids = [], [], [], []
for p in parts:
    v, t = plainer(p["v"], p["t"]) if p["kind"] in ("piece", "door") else (p["v"], p["t"])
    if not len(t): continue
    size = np.ptp(v, 0)
    if p["kind"] == "door":
        doors.append((p, v, t)); continue
    # Only surfaces with few triangles for their size can be walls or floors; a dense piece is furniture.
    wide = lit.flat_faces(v, t)[1] > WIDE if p["tone"] not in ("vidrio", "verde") and (p["kind"] != "piece" or len(t) < 400 * max(1, size.max())) else np.zeros(len(t), bool)
    if wide.any(): flat.append((p, *welded(v, t[wide])))
    if not wide.all(): small.append((p, *welded(v, t[~wide])))
    # What stops the visitor: walls and floors as they are, furniture as its box, plants not at all.
    if p["tone"] == "verde" or size.max() < .3: continue
    if p["kind"] == "piece" and size.max() < 3:
        if size[2] > .3: solids.append(boxes(v.min(0)[None], v.max(0)[None]))
    elif len(t) > 2000:
        _, lo, hi = bits(v, t); big_ones = (hi - lo).max(1) > .3
        solids.append(boxes(lo[big_ones], hi[big_ones]) if (hi - lo).max() < 6 else (v, t))
    else: solids.append((v, t))
share = BUDGET / max(1, sum(len(t) for _, _, t in small))
door_share = 60_000 / max(1, sum(len(t) for _, _, t in doors))
solid = welded(*joined(solids))

# Levels: heights with much floor under the sky of the storey above, at least 2.2 m apart. Names come from the file when it has them.
sv, st = solid
way, area = lit.normals(sv, st)
up, z = way[:, 2] > .95, sv[st].mean(1)[:, 2]
bins = np.round(z[up] / .1).astype(int)
heights, back = np.unique(bins, return_inverse=True)
floor = np.bincount(back, area[up])
tree = BVHTree.FromPolygons(sv.tolist(), st.tolist())
def clear(x, y, z, far=60):
    hit = tree.ray_cast(Vector((x, y, z + .3)), Vector((0, 0, 1)), far)
    return hit[3] + .3 if hit[0] else math.inf
levels = []
for k in np.argsort(-floor):
    h = heights[k] * .1
    if floor[k] < .12 * floor.max() or any(abs(h - q) < 2.2 for q, _ in levels): continue
    here = np.flatnonzero(up)[bins == heights[k]]
    pick = here[np.argsort(-area[here])[:24]]
    roofed = np.mean([clear(*sv[st[i]].mean(0)) < 12 for i in pick])
    if roofed > .2: levels.append((float(np.average(z[here], weights=area[here])), float(floor[k])))
levels.sort()
if not levels: levels = [(float(heights[np.argmax(floor)] * .1), float(floor.max()))]
def called(i, h):
    near = min(data["levels"], key=lambda q: abs(q[1] - h), default=None)
    return str(near[0]).strip().capitalize() if near and abs(near[1] - h) < .6 else "Planta baja" if i == 0 else f"Nivel {i}"
levels = [{"name": called(i, h), "z": round(h, 2), "area": round(a)} for i, (h, a) in enumerate(levels)]
base = levels[0]["z"]

# Places to visit: the rooms of the file, or on each level the points with most free room around them.
spots = [{"label": str(name).strip().capitalize(), "level": max((i for i, l in enumerate(levels) if l["z"] < z0 + .8), default=0), "box": [round(float(q), 2) for q in (x0 - shift[0], y0 - shift[1], x1 - shift[0], y1 - shift[1])], "z": round(float(z0), 2)}
         for name, x0, y0, x1, y1, z0 in data["rooms"] if (x1 - x0) * (y1 - y0) > 5]
spots = sorted(spots, key=lambda s: (s["level"], s["label"]))[:40]
if not spots:
    turns = [Vector((math.cos(a), math.sin(a), 0)) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)]
    step = max(1, max(high[0] - low[0], high[1] - low[1]) / 45)
    # Indoors when there is a roof; a plan raised from a flat drawing has none.
    for roof, i, level in ((roof, i, level) for roof in (9, math.inf) for i, level in enumerate(levels)):
        if roof == math.inf and any(s["level"] <= i for s in spots): break
        found = []
        for x in np.arange(low[0], high[0], step):
            for y in np.arange(low[1], high[1], step):
                hit = tree.ray_cast(Vector((x, y, level["z"] + 1)), Vector((0, 0, -1)), 1.3)
                if hit[0] is None or not 2 < clear(x, y, level["z"]) <= roof: continue
                free = [(q[3] if (q := tree.ray_cast(Vector((x, y, level["z"] + 1.2)), way_, 14))[0] else 14) for way_ in turns]
                if min(free) > .6: found.append((sum(free) / 12 - 6 * (max(free) >= 14 and sum(f >= 14 for f in free) > 6), x, y))
        chosen = []
        for score, x, y in sorted(found, reverse=True):
            if all(math.hypot(x - a, y - b) > max(6, (high[0] - low[0]) / 6) for a, b in chosen): chosen.append((x, y))
            if len(chosen) == 4: break
        spots += [{"label": f"{level['name']} · vista {n}", "level": i, "box": [round(float(q), 2) for q in (x - .6, y - .6, x + .6, y + .6)], "z": level["z"]} for n, (x, y) in enumerate(chosen, 1)]
# The visit starts on the ground floor, or on the lowest one.
entry = next((i for i, l in enumerate(levels) if re.search(r"planta baja|ground|\bpb\b|nivel 0|level 0", plain(l["name"]))), 0)
start = next((s["label"] for s in spots if s["level"] == entry), None)
print("LEVELS", levels, "SPOTS", len(spots))

# Meshes: one per finish and colour.
def grouped(pieces):
    groups = {}
    for p, v, t in pieces: groups.setdefault((p["tone"], p["rgb"]), []).append((v, t))
    for (tone, rgb), group in groups.items(): yield tone, rgb, *joined(group)


out = []
mapped = list(grouped(flat))
v, t = joined([(v, t) for _, _, v, t in mapped])
owner = np.repeat(np.arange(len(mapped)), [len(q[3]) for q in mapped])
keep = lit.visible(v, t)
print(f"HIDDEN {1 - keep.mean():.0%} of {len(t)} flat triangles")
big = lit.new_object("plano", v, t[keep])
owner = owner[keep]
for k, (tone, rgb, _, _) in enumerate(mapped):
    # Ceilings glow a little: the artificial light of the rooms.
    big.data.materials.append(lit.colour(f"bake {k}", rgb, 0))
glow = lit.colour("bake ceiling", (.88, .87, .85), .8)
big.data.materials.append(glow)
index = owner.copy()
way, _ = lit.normals(*lit.arrays(big))
middle = v[t[keep]].mean(1)
for i in np.flatnonzero(way[:, 2] < -.9):
    drop = tree.ray_cast(Vector(middle[i] - [0, 0, .05]), Vector((0, 0, -1)), 6)
    if drop[0] is not None and drop[3] > 1.9: index[i] = len(mapped)
big.data.polygons.foreach_set("material_index", index.astype(np.int32))
# About 12 cm per pixel, which holds the shade of a corner, with a third of the image in use.
map_size = args.light or 2 ** min(12, max(10, math.ceil(math.log2(math.sqrt(lit.normals(*lit.arrays(big))[1].sum() / .33) / .12) - .2)))
lit.unwrap(big, map_size)
rest = [put(f"pieza_{n}", *lit.decimated(v, t, int(share * len(t)) + 12), tone, rgb) for n, (tone, rgb, v, t) in enumerate(grouped(small))]
rows, leaves = [], []
together = {}
for p, v, t in doors: together.setdefault(p["name"], []).append((p, v, t))
for name, group in together.items():
    # Pieces of one door share its place: split the group where leaves stand apart.
    while group:
        p0, v0, _ = group[0]
        lo, hi = v0.min(0) - .05, v0.max(0) + .05
        mine = [q for q in group if (q[1].max(0) > lo).all() and (q[1].min(0) < hi).all()]
        group = [q for q in group if not any(q is m for m in mine)]
        cloud = np.vstack([q[1] for q in mine])
        lo, hi = cloud.min(0), cloud.max(0)
        if hi[2] - lo[2] < 1.6: continue
        xy = cloud[:, :2] - cloud[:, :2].mean(0)
        axis = np.linalg.svd(xy, full_matrices=False)[2][0] if len(xy) < 5000 else np.linalg.eigh(xy.T @ xy)[1][:, 1]
        along = cloud[:, :2] @ axis
        side = np.array([-axis[1], axis[0]]); off = (cloud[:, :2] @ side); at = axis * along.min() + side * (off.min() + off.max()) / 2
        k = len(rows)
        rows.append([int(p0["slides"]), *(round(float(x), 3) for x in (*at, lo[2], *axis, np.ptp(along), hi[2] - lo[2])), 1])
        for tone, rgb, v, t in grouped(mine): leaves.append(put(f"puerta_{k}_{tone}", *lit.decimated(v, t, int(door_share * len(t)) + 12), tone, rgb))
print("DOORS", len(rows))

# Ground: the file's terrain if it brings one, else a plain field around the building.
span = float(max(high[0] - low[0], high[1] - low[1]))
reach = round(max(30, span * 1.6))
own = any(p["kind"] == "site" or p["tone"] in ("pasto", "asfalto") for p in parts)
line = np.linspace(-reach, reach, 65)
gv = np.array([(x, y, base - (.5 if own else .12)) for y in line for x in line])
gt = np.array([q for j in range(64) for i in range(64) for a in [j * 65 + i] for q in ((a, a + 1, a + 66), (a, a + 66, a + 65))])
field = lit.new_object("suelo", gv, gt)
field.data.materials.append(material("pasto", COLORS["pasto"]))
field.data.uv_layers.new(name="light").data.foreach_set("uv", ((gv[gt.ravel()][:, :2] + reach) / (2 * reach)).astype(np.float32).ravel())

# Light, with glass and door leaves out of its way.
lit.daylight((Vector((-100, -115, 200)), 3.2))
for ob in (*rest, *leaves):
    if "vidrio" in ob.data.materials[0].name: ob.hide_render = True
lit.bake_map(big, os.path.join(args.folder, "luz.webp"), map_size, SAMPLES)
lit.bake_map(field, os.path.join(args.folder, "luz-suelo.webp"), 1024, SAMPLES)
for ob in (*rest, *leaves):
    if "vidrio" in ob.data.materials[0].name: continue
    lit.paint(ob.data, lit.bake_points(ob, SAMPLES // 2, floor=.03))
    for layer in [c for c in ob.data.color_attributes if c.name != "Color"]: ob.data.color_attributes.remove(layer)
    lit.smooth(ob.data)

# Back to one mesh per finish for the page, each with its share of the light map.
v, t = lit.arrays(big)
uv = np.empty(len(t) * 6, np.float32); big.data.uv_layers.active.data.foreach_get("uv", uv); uv = uv.reshape(-1, 3, 2)
down = way[:, 2] < -.9
for k, (tone, rgb, _, _) in enumerate(mapped):
    for ceiling in (False, True) if tone in ("losa", "techo", "piso", "concreto") else (None,):
        mine = np.flatnonzero((owner == k) & (True if ceiling is None else down == ceiling))
        if not len(mine): continue
        kind = "plafon" if ceiling else tone
        ob = put(f"plano_{k}{'_techo' if ceiling else ''}", v, t[mine], kind, COLORS["plafon"] if ceiling else rgb)
        ob.data.uv_layers.new(name="light").data.foreach_set("uv", uv[mine].ravel())
        out.append(ob)
wall = lit.new_object("colision", *solid)
note = bpy.data.objects.new("proyecto", None); bpy.context.scene.collection.objects.link(note)
note["doors"] = json.dumps(rows, separators=(",", ":"))
bpy.data.objects.remove(big)
bpy.ops.object.select_all(action="DESELECT")
for ob in (*out, *rest, *leaves, field, wall, note): ob.hide_render = False; ob.select_set(True)
lit.export(os.path.join(args.folder, "modelo.glb"), 16, use_selection=True)
with open(os.path.join(args.folder, "modelo.json"), "w", encoding="utf8") as file:
    json.dump({"levels": levels, "spots": spots, "start": start, "reach": reach, "low": [round(float(q), 2) for q in low], "high": [round(float(q), 2) for q in high]}, file, ensure_ascii=False, indent=1)
print("DONE", sum(len(ob.data.polygons) for ob in (*out, *rest, *leaves)), "triangles drawn,", len(solid[1]), "for collisions")

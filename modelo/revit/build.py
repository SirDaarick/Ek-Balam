"""Step 3 (Blender). Turns parts.pkl into edificio.glb (light meshes grouped by level, scene names and finish) and
muebles.glb (each piece of furniture once, with the list of places where it stands).

blender -b --factory-startup --python build.py -- parts.pkl edificio.glb muebles.glb
"""
import collections, json, math, pickle, re, sys

import bpy
import numpy as np

source, target, furniture = sys.argv[sys.argv.index("--") + 1:]
data = pickle.load(open(source, "rb"))

# Revit plan -> site frame: both parcels measure 143.0 x 104.6 m, so matching corners only takes a shift.
SHIFT = np.array([3.69, -4.60, 0])
CUT = 1.5      # the prototypes are cut like a floor plan, a little above the building around them
# Talleres (sheet PRE-96, north arm of the east block); Revit only has its floor. Plot metres from the north-west corner.
WORKSHOPS = [(88.6, 16), (123, 7.2), (121.9, 24), (102.4, 29), (87.6, 28)]
# Client palette (reference photo, 2026-12-14): navy panels above a cream stone base, wood accents, dark grey edges and frames.
COLORS = {
    "muro": (.76, .70, .58), "fachada": (.024, .042, .107), "ladrillo": (.43, .16, .048), "losa": (.62, .60, .55),
    "vidrio": (.45, .66, .78), "madera": (.43, .16, .048), "metal": (.048, .052, .058), "oscuro": (.03, .032, .036),
    "blanco": (.95, .95, .94), "celosia": (.70, .64, .52), "verde": (.30, .45, .26), "tela": (.52, .58, .66), "techo": (.14, .135, .138),
}

# Client corrections (2026-12-15) to the ground floor that Revit does not have yet, in Revit plan axes.
# Fast food, north arm of the west block: Revit has one table; its copies stand where the client's CAD plan draws them.
FOOD_TABLE = (-36.03, 40.79)
FOOD_COURT = [
    (-33.64, 39.90), (-31.42, 39.00), (-28.93, 38.06), (-26.54, 37.17), (-24.31, 36.28), (-21.77, 35.34), (-36.29, 38.36), (-33.90, 37.47),
    (-31.68, 36.58), (-29.18, 35.64), (-26.80, 34.75), (-24.57, 33.86), (-22.03, 32.92), (-36.50, 36.05), (-31.83, 34.32), (-29.34, 33.38),
    (-27.01, 32.49), (-24.73, 31.59), (-22.24, 30.60), (-17.34, 43.54), (-15.06, 42.70), (-12.57, 41.76), (-10.18, 40.87), (-7.95, 39.97),
    (-5.41, 38.98), (-17.54, 41.11), (-15.32, 40.22), (-12.83, 39.33), (-10.44, 38.44), (-8.16, 37.50), (-5.67, 36.51), (-19.98, 39.69),
    (-17.75, 38.75), (-15.52, 37.85), (-13.03, 36.96), (-10.65, 36.02), (-8.37, 35.13), (-5.87, 34.19), (-20.13, 37.17), (-18.17, 36.32),
    (-15.62, 35.33), (-13.39, 34.43), (-10.85, 33.50), (-13.60, 31.91), (-11.05, 30.92),
]
# The round booth at the south end of the east block, repeated across the courtyard; the west floor is 1.8 m higher.
BOOTH, BOOTH_MOVE = (6.69, -35.31), np.array([-16.2, 1.7, 1.8])


def table_at(spot):
    """The ground floor piece of furniture standing at this point."""
    piece, m = min(data["sets"]["1"], key=lambda q: math.dist(q[1][:2, 3], spot))
    assert math.dist(m[:2, 3], spot) < .1, f"no table at {spot}: Revit moved it"
    return piece, m


def moved(m, by): return m + np.c_[np.zeros((3, 3)), by]


(food, at), (round_table, stand_at) = table_at(FOOD_TABLE), table_at(BOOTH)
booth = [p for p in data["parts"] if p["level"] == 1 and re.search(r":[35] cm:", p["name"]) and np.abs(p["v"][:, :2] - BOOTH).max() < 1.5]
assert booth, "no booth around the round table"
data["sets"]["1"] += [(food, moved(at, [x - FOOD_TABLE[0], y - FOOD_TABLE[1], 0])) for x, y in FOOD_COURT] + [(round_table, moved(stand_at, BOOTH_MOVE))]
data["parts"] += [{**p, "v": p["v"] + BOOTH_MOVE} for p in booth]

# Laundry, cleaning room and kitchen (client, 2026-12-15): both blocks have the same ones, but Revit drew them in the east block only (and the
# laundry on the west ground floor). The blocks mirror each other: MIRROR was fitted on the two ground floor laundries, within 15 cm.
MIRROR = np.array([[-.99238, .12324, 0], [.12324, .99238, 0], [0, 0, 1]])
LAUNDRY_MOVE, KITCHEN_MOVE = np.array([1.08, -.09, 0]), np.array([.92, -.13, 0])
EAST, WEST = {2: 1.7, 3: 5.2, 4: 8.7}, {2: 3.5, 3: 7.0, 4: 10.5}
LAUNDRY = (5.3, 17.1, -15.2, -8.0)     # x from, x to, y from, y to in the east block
KITCHEN = (21.3, 29.9, -11.0, 14.2)    # with its tables, games and the sofas at both ends


def inside(area, x, y): return area[0] <= x <= area[1] and area[2] <= y <= area[3]


def mirrored(m, move):
    turn = np.eye(4); turn[:3, :3] = MIRROR
    return (turn @ np.vstack([m[:3], [0, 0, 0, 1]]))[:3] + np.c_[np.zeros((3, 3)), move]


def twin(p, move, level):
    return {**p, "level": level, "v": p["v"] @ MIRROR.T + move, "t": p["t"][:, ::-1], "yaw": math.atan2(MIRROR[1, 0], MIRROR[0, 0]) - p["yaw"]}


# Above the ground floor Revit leaves the east cleaning room open: the ground floor wall and door close it on every level.
closet = [p for p in data["parts"] if p["level"] == 1 and p["v"][:, 0].mean() > 10 and (p["name"].endswith(":1390341") or ("Puerta Abatible" in p["name"] and inside((15.4, 17, -12.5, -11.5), *p["v"][:, :2].mean(0))))]
assert len(closet) >= 2, "no wall and door of the east ground floor cleaning room"
sill = min(p["v"][:, 2].min() for p in closet if p["cls"] != "IfcWall")
for level, floor in EAST.items():
    for p in closet:
        v = p["v"].copy()
        v[:, 2] = np.where(v[:, 2] > v[:, 2].mean(), floor + 3.5, floor) if p["cls"] == "IfcWall" else v[:, 2] - sill + floor
        data["parts"].append({**p, "level": level, "v": v})
room = [p for p in data["parts"] if p["level"] == 3 and re.search(r"MURO 15 CM|Acristalado|Puerta Abatible", p["name"]) and inside(LAUNDRY, *((p["v"].min(0) + p["v"].max(0)) / 2)[:2])]
goods = [(piece, m) for piece, m in data["sets"]["3"] if inside(LAUNDRY, *m[:2, 3])]
kitchen = [(piece, m) for piece, m in data["sets"]["2"] if inside(KITCHEN, *m[:2, 3])]
assert len(room) > 10 and len(goods) > 40 and len(kitchen) > 15, "the east laundry or kitchen moved"
for level, floor in WEST.items():
    up = np.array([0, 0, floor - EAST[3]])
    data["parts"] += [twin(p, LAUNDRY_MOVE + up, level) for p in room]
    data["sets"][str(level)] += [(piece, mirrored(m, LAUNDRY_MOVE + up)) for piece, m in goods]
data["sets"]["2"] += [(piece, mirrored(m, KITCHEN_MOVE + [0, 0, WEST[2] - EAST[2]])) for piece, m in kitchen]
print("TWINS", len(room), len(goods), len(kitchen))

# Entrance canopies by Revit number. Revit exports two of them warped and two side walls cut in half, so they are drawn as in the team's
# Revit view: a flat roof (its outline and top) on straight side walls (outline, top and height).
CANOPIES = {"466246": ([(39.83, -10.35), (42.72, -11.50), (44.32, 8.62), (41.17, 7.75)], .25),
            "1345525": ([(20.20, -5.20), (23.00, -6.09), (23.87, 6.00), (21.00, 6.68)], 1.70)}
CANOPY_WALLS = {"465867": ([(39.83, -10.35), (42.72, -11.50), (42.82, -11.20), (39.93, -10.05)], -.05, 4.75),
                "465949": ([(41.17, 7.45), (44.30, 8.32), (44.32, 8.62), (41.17, 7.75)], -.05, 4.75),
                "1345650": ([(20.31, -6.06), (23.14, -5.34), (23.07, -5.04), (20.23, -5.77)], 1.4, 4.75)}


def layered(parts):
    """Revit walls come as up to six loose layers. All but the inner plaster take the colour of the brick, or the ends and tops show stripes."""
    walls = collections.defaultdict(list)
    for p in parts:
        if p["cls"] == "IfcWall": walls[p["name"], p.get("level"), p["v"][:, 2].min().round(1)].append(p)
    for layers in walls.values():
        if len(layers) < 3 or "ladrillo" not in {p["kind"] for p in layers}: continue
        across = np.array([-math.sin(layers[0]["yaw"]), math.cos(layers[0]["yaw"]), 0])
        layers.sort(key=lambda p: (p["v"] @ across).mean())
        for p in layers[1:-1]: p["kind"] = "ladrillo"


seen = set()
def first(p):
    """Some pieces were modelled twice in the same place, which flickers."""
    key = p["kind"], p["v"].round(2).tobytes()
    return not (key in seen or seen.add(key))


data["parts"] = [p for p in data["parts"] if first(p)]
for parts in (data["parts"], *(m["parts"] for m in data["modules"].values())): layered(parts)
# The rods of a round stair reach two storeys up: each step shows whole, on the level its flight starts from (same heights as FLOORS in classify.py).
treads = {p["name"]: 1 + sum(p["v"][:, 2].max() >= z for z in ((3.5, 7, 10.5) if p["v"][:, 0].mean() < -.5 else (1.7, 5.2, 8.7))) for p in data["parts"] if p["name"].startswith("Paso Param") and p["kind"] == "tela"}
for p in data["parts"]:
    p["level"] = treads.get(p["name"], p["level"])
    # Nothing of a round stair comes out through the roof.
    if re.match("Paso Param|Armaz|Modelos gen", p["name"]): p["v"] = np.c_[p["v"][:, :2], np.minimum(p["v"][:, 2], 13.8 if p["v"][:, 0].mean() < -.5 else 12.0)]


def components(t, count):
    parent = list(range(count))
    def find(i):
        while parent[i] != i: parent[i] = i = parent[parent[i]]
        return i
    for a, b, c in t:
        parent[find(b)] = find(a)
        parent[find(c)] = find(a)
    groups = collections.defaultdict(list)
    for k, tri in enumerate(t): groups[find(tri[0])].append(k)
    return [t[g] for g in groups.values()]


BOX = np.array([[0,2,1],[1,2,3],[4,5,6],[5,7,6],[0,1,4],[1,5,4],[2,6,3],[3,6,7],[0,4,2],[2,4,6],[1,3,5],[3,7,5]])
def boxed(v, t, yaw, whole, smallest=.25):
    """Doors and appliances read as plain volumes from the site cameras; handles and hinges go."""
    c, s = math.cos(yaw), math.sin(yaw)
    turn, vs, ts, n = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]), [], [], 0
    for tri in [t] if whole else components(t, len(v)):
        p = v[np.unique(tri)] @ turn
        lo, hi = p.min(0), p.max(0)
        if (hi - lo).max() < smallest: continue
        corners = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) @ turn.T
        vs.append(corners); ts.append(BOX + n); n += 8
    return (np.vstack(vs), np.vstack(ts)) if vs else (np.zeros((0, 3)), np.zeros((0, 3), int))


def mesh_of(v, t):
    me = bpy.data.meshes.new("part")
    me.from_pydata(v.tolist(), [], t.tolist())
    return me


def decimated(v, t, limit):
    if len(t) <= limit: return v, t
    ob = bpy.data.objects.new("tmp", mesh_of(v, t))
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("d", "DECIMATE")
    mod.ratio = limit / len(t)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me.calc_loop_triangles()
    out = np.array([q.co for q in me.vertices]), np.array([q.vertices for q in me.loop_triangles])
    bpy.data.objects.remove(ob)
    return out if len(out[1]) else (v, t)


bpy.ops.wm.read_factory_settings(use_empty=True)
def empty(name, parent=None):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def emit(name, parent, finish, pieces, tags=(), tone=None):
    tone = tone or finish   # colour only: the object keeps its finish name, which the site uses to find walls
    vs, ts, n = [], [], 0
    for v, t in pieces:
        if not len(t): continue
        vs.append(v); ts.append(t + n); n += len(v)
    if not vs: return 0
    ob = bpy.data.objects.new(name, mesh_of(np.vstack(vs), np.vstack(ts)))
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    if tags: ob["tags"] = list(tags)
    mat = bpy.data.materials.get("Revit " + tone) or bpy.data.materials.new("Revit " + tone)
    mat.use_nodes = True
    next(q for q in mat.node_tree.nodes if q.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (*COLORS[tone], 1)
    ob.data.materials.append(mat)
    return sum(map(len, ts))


# Sloped, turned or curved pieces keep their shape, up to this many triangles: the box around them is a solid block (the stair
# strings looked like televisions) or sticks out through the walls and over the garden.
SHAPED = {r"Escalinata|Esenario|Landscap|ARROW": 8000, r"Armaz|Modelos gen": 2500, r"Paso Param": 240, r"Stringer|Montante circular": 100}
def light(p, v, t):
    """The piece as the site draws it."""
    limit = next((n for names, n in SHAPED.items() if re.search(names, p["name"])), None)
    if limit: return decimated(v, t, 40 if limit == 240 and np.ptp(v[:, 2]) < .2 else limit)
    if p["cls"] in ("IfcDoor", "IfcBuildingElementProxy", "IfcMember") and p["kind"] != "vidrio" and len(t) > 12:
        return boxed(v, t, p["yaw"], p["cls"] != "IfcDoor" or "Abatible" in p["name"])
    return v, t


def plate(ring, top, thick):
    n = len(ring)
    v = np.array([[x, y, z] for z in (top, top - thick) for x, y in ring])
    t = [[0, i, i + 1] for i in range(1, n - 1)] + [[n, n + i + 1, n + i] for i in range(1, n - 1)]
    for i in range(n):
        j = (i + 1) % n
        t += [[i, n + i, j], [j, n + i, n + j]]
    return v, np.array(t)


building = empty("edificio")
levels = {k: empty(f"nivel_{k}", building) for k in range(1, 5)}
groups = collections.defaultdict(list)
for p in data["parts"]:
    number = p["name"].split(":")[-1]
    if number in CANOPIES: v, t = plate(*CANOPIES[number], .3)
    elif number in CANOPY_WALLS: v, t = plate(*CANOPY_WALLS[number])
    else: v, t = light(p, p["v"], p["t"])
    v = v + SHIFT
    groups[int(p["level"]), tuple(p["tags"]), p["kind"]].append((v, t))
total = collections.Counter()
for (level, tags, finish), pieces in sorted(groups.items()):
    total["edificio"] += emit("_".join([f"nivel_{level}", *(tags[:1]), finish]), levels[level], finish, pieces, tags,
                               # Revit's brick walls are the outer skin: navy above the stone ground floor.
                               ("fachada" if level > 1 else "muro") if finish == "ladrillo" else None)
ring = [(a - 75.82, 49.42 - b) for a, b in WORKSHOPS][::-1]
emit("nivel_3_zona_talleres_losa", levels[3], "losa", [plate(ring, 5.24, .03)], ["zona_talleres"])
rims, outline = data["footing"]   # closes the gap between the flat floors and the sloping terrain
skirts = []
for ring, top, low in rims:
    n, at = len(ring), np.asarray(ring) + SHIFT[:2]
    skirts.append((np.vstack([np.c_[at, np.full(n, top)], np.c_[at, np.full(n, low)]]), np.array([q for i in range(n) for j in [(i + 1) % n] for q in ((i, j, n + j), (i, n + j, n + i))])))
emit("basamento", levels[1], "muro", skirts)
building["outline"] = json.dumps([[[[round(x + SHIFT[0], 2), round(-y - SHIFT[1], 2)] for x, y in ring] for ring in poly] for poly in outline])
emit("azotea", building, "losa", [(r["v"] + SHIFT + [0, 0, np.ptp(r["v"][:, 2]) + .01], r["t"]) for r in data["roofs"]], tone="techo")   # rests on the walls

def capped(p, z):
    """A floor plan cut: what stands higher is pressed down to the cut."""
    return None if p["v"][:, 2].min() > z - .05 else (np.c_[p["v"][:, :2], np.minimum(p["v"][:, 2], z)], p["t"])


stand = empty("prototipos")
for name, m in data["modules"].items():
    node, groups = empty(name, stand), collections.defaultdict(list)
    for k in range(m["storeys"]):
        base, off = m["floor"] + 3.5 * k, m["beside"] if k else np.zeros(3)
        for p in m["parts"]:
            mid = (p["v"][:, 2].min() + p["v"][:, 2].max()) / 2
            tall = p["cls"] in ("IfcWall", "IfcPlate", "IfcMember")      # walls can run through both storeys
            if p["v"][:, 2].max() < base - .3 or (k + 1 < m["storeys"] and p["cls"] == "IfcSlab" and mid > base + 2) or (k and not tall and mid < base - .25): continue
            cut = capped(p, base + CUT)
            if not cut: continue
            v, t = cut
            if k: v = np.c_[v[:, :2], np.maximum(v[:, 2], base - .15)]
            if p["cls"] in ("IfcDoor", "IfcBuildingElementProxy", "IfcMember") and "Stringer" not in p["name"] and p["kind"] != "vidrio" and len(t) > 12: v, t = boxed(v, t, p["yaw"], True)
            groups["fachada" if p["kind"] == "ladrillo" else p["kind"]].append((v + SHIFT + off, t))
        groups["losa"].append(plate([c + (SHIFT + off)[:2] for c in m["corners"]], base + off[2] + .015, .2))
    for finish, pieces in sorted(groups.items()):
        # The site finds the walls by "muro" or "ladrillo" in the name.
        total[name] += emit(f"{name}_{'ladrillo' if finish == 'fachada' else finish}", node, finish, pieces)

bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_extras=True, export_normals=False, export_texcoords=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=15)
print("TRIANGLES", dict(total))

# Furniture: every family once, in its own axes, and the places of its copies as text the site turns into instances.
bpy.ops.wm.read_factory_settings(use_empty=True)
# Both Revit copies and many families repeat the same shape under different numbers.
number, shapes, seen = {}, {}, {}
for piece in sorted({piece for places in data["sets"].values() for piece, _ in places}):
    parts = data["types"][piece]
    same = hash(tuple((k, v.round(3).tobytes(), t.tobytes()) for k, v, t in sorted(parts, key=lambda q: (q[0], len(q[1]), q[1].tobytes()))))
    i = number[piece] = seen.setdefault(same, len(seen))
    if i in shapes: continue
    faces, size = sum(len(t) for _, _, t in parts), np.ptp(np.vstack([v for _, v, _ in parts]), 0).max()
    keep = min(1, (350 if size < .35 else 2500) / faces)
    for kind in {k for k, _, _ in parts}:
        pieces = [decimated(v, t, max(12, int(len(t) * keep))) for k, v, t in parts if k == kind]
        shapes[i] = shapes.get(i, 0) + emit(f"mueble_{i}_{kind}", None, kind, pieces)
places = {name: [[number[piece], *(round(float(x), 3) for x in (m + np.c_[np.zeros((3, 3)), SHIFT]).ravel())] for piece, m in of] for name, of in data["sets"].items()}
empty("muebles")["sets"] = json.dumps(places, separators=(",", ":"))
bpy.ops.export_scene.gltf(filepath=furniture, export_format="GLB", export_extras=True, export_normals=False, export_texcoords=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=12)
print("FURNITURE", len(seen), "shapes", sum(shapes.values()), "triangles; drawn per set", {k: sum(shapes[q[0]] for q in v) for k, v in places.items()})

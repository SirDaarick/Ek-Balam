"""Step 4 (Blender). Turns clean.pkl into edificio.glb (light meshes grouped by level, scene names and finish) and
muebles.glb (each piece of furniture once, with the list of places where it stands).

blender -b --factory-startup --python build.py -- clean.pkl edificio.glb muebles.glb
"""
import collections, json, math, pickle, re, sys

import bpy
import numpy as np

source, target, furniture = sys.argv[sys.argv.index("--") + 1:]
data = pickle.load(open(source, "rb"))

# Revit plan -> site frame: both parcels measure 143.0 x 104.6 m, so matching corners only takes a shift.
SHIFT = np.array([3.69, -4.60, 0])
# Talleres (sheet PRE-96, north arm of the east block); Revit only has its floor. Plot metres from the north-west corner.
WORKSHOPS = [(88.6, 16), (123, 7.2), (121.9, 24), (102.4, 29), (87.6, 28)]
# Client palette (reference photo, 2026-12-14): navy panels above a cream stone base, wood accents, dark grey edges and frames.
COLORS = {
    "muro": (.76, .70, .58), "fachada": (.024, .042, .107), "ladrillo": (.43, .16, .048), "losa": (.62, .60, .55),
    "vidrio": (.45, .66, .78), "madera": (.43, .16, .048), "metal": (.048, .052, .058), "oscuro": (.03, .032, .036),
    "blanco": (.95, .95, .94), "celosia": (.70, .64, .52), "verde": (.30, .45, .26), "tela": (.52, .58, .66), "techo": (.14, .135, .138),
    # Furniture only: muted versions of the Revit materials.
    "roble": (.50, .33, .18), "acero": (.50, .51, .52), "gris": (.16, .165, .17), "piedra": (.34, .325, .30), "arena": (.64, .56, .45),
    "terracota": (.38, .13, .06), "mostaza": (.60, .38, .09), "azul": (.035, .065, .16),
}

# Entrance canopies by Revit number. Revit exports two of them warped and two side walls cut in half, so they are drawn as in the team's
# Revit view: a flat roof (its outline and top) on straight side walls (outline, top and height).
CANOPIES = {"466246": ([(39.83, -10.35), (42.72, -11.50), (44.32, 8.62), (41.17, 7.75)], .25),
            "1345525": ([(20.20, -5.20), (23.00, -6.09), (23.87, 6.00), (21.00, 6.68)], 1.70)}
CANOPY_WALLS = {"465867": ([(39.83, -10.35), (42.72, -11.50), (42.82, -11.20), (39.93, -10.05)], -.05, 4.75),
                "465949": ([(41.17, 7.45), (44.30, 8.32), (44.32, 8.62), (41.17, 7.75)], -.05, 4.75),
                "1345650": ([(20.31, -6.06), (23.14, -5.34), (23.07, -5.04), (20.23, -5.77)], 1.4, 4.75)}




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
        lo, hi = lo + len(vs) % 4 * .0015, hi - len(vs) % 4 * .0015     # the end of one bar must not reach the face of the next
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
    if p["cls"] in ("IfcDoor", "IfcBuildingElementProxy", "IfcMember") and p["kind"] != "vidrio" and len(t) > 12 and "Abatible" not in p["name"]:
        return boxed(v, t, p["yaw"], p["cls"] != "IfcDoor")
    if "Slim line" in p["name"] and p["kind"] == "oscuro": return boxed(v, t, p["yaw"], True)     # the slats of the blind shimmer from a few metres away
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

stand = empty("prototipos")
for name, m in data["modules"].items():      # cut and cleaned in clean.py
    node, groups = empty(name, stand), collections.defaultdict(list)
    for p in m["parts"]: groups["fachada" if p["kind"] == "ladrillo" else p["kind"]].append((p["v"] + SHIFT, p["t"]))
    for finish, pieces in sorted(groups.items()):
        # The site finds the walls by "muro" or "ladrillo" in the name.
        total[name] += emit(f"{name}_{'ladrillo' if finish == 'fachada' else finish}", node, finish, pieces)
bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_extras=True, export_normals=False, export_texcoords=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=18)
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

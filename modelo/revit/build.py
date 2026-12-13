"""Step 2 (Blender). Turns parts.pkl into edificio.glb: light meshes grouped by level, scene names and finish.

blender -b --factory-startup --python build.py -- parts.pkl edificio.glb
"""
import collections, math, pickle, sys

import bpy
import numpy as np

source, target = sys.argv[sys.argv.index("--") + 1:]
data = pickle.load(open(source, "rb"))

# Revit plan -> site frame: both parcels measure 143.0 x 104.6 m, so matching corners only takes a shift.
SHIFT = np.array([3.69, -4.60, 0])
# Where the furnished units stand, one at a time, with the building hidden; cut like a floor plan so the rooms show.
STAND = np.array([-22.0, -14.0, 0.2])
CUT = 1.7
# Talleres (sheet PRE-96, north arm of the east block); Revit only has its floor. Plot metres from the north-west corner.
WORKSHOPS = [(88.6, 16), (123, 7.2), (121.9, 24), (102.4, 29), (87.6, 28)]
COLORS = {
    "muro": (.93, .92, .89), "ladrillo": (.72, .42, .29), "losa": (.80, .80, .78), "vidrio": (.45, .66, .78),
    "madera": (.66, .46, .28), "metal": (.52, .40, .30), "oscuro": (.12, .13, .15), "blanco": (.95, .95, .94),
    "verde": (.30, .45, .26), "tela": (.52, .58, .66),
}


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


def emit(name, parent, finish, pieces, tags=()):
    vs, ts, n = [], [], 0
    for v, t in pieces:
        if not len(t): continue
        vs.append(v); ts.append(t + n); n += len(v)
    if not vs: return 0
    ob = bpy.data.objects.new(name, mesh_of(np.vstack(vs), np.vstack(ts)))
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    if tags: ob["tags"] = list(tags)
    mat = bpy.data.materials.get("Revit " + finish) or bpy.data.materials.new("Revit " + finish)
    mat.use_nodes = True
    next(q for q in mat.node_tree.nodes if q.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (*COLORS[finish], 1)
    ob.data.materials.append(mat)
    return sum(map(len, ts))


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
    v, t = p["v"] + SHIFT, p["t"]
    if p["cls"] in ("IfcDoor", "IfcBuildingElementProxy", "IfcFurniture", "IfcMember") and p["kind"] != "vidrio" and len(t) > 12:
        v, t = boxed(v, t, p["yaw"], p["cls"] in ("IfcBuildingElementProxy", "IfcMember") or "Abatible" in p["name"])
    groups[int(p["level"]), tuple(p["tags"]), p["kind"]].append((v, t))
total = collections.Counter()
for (level, tags, finish), pieces in sorted(groups.items()):
    total["edificio"] += emit("_".join([f"nivel_{level}", *(tags[:1]), finish]), levels[level], finish, pieces, tags)
ring = [(a - 75.82, 49.42 - b) for a, b in WORKSHOPS][::-1]
emit("nivel_3_zona_talleres_losa", levels[3], "losa", [plate(ring, 5.24, .03)], ["zona_talleres"])
emit("azotea", building, "losa", [(r["v"] + SHIFT + [0, 0, np.ptp(r["v"][:, 2]) + .01], r["t"]) for r in data["roofs"]])   # rests on the walls

stand = empty("prototipos")
for name, parts in data["modules"].items():
    node = empty(name, stand)
    yaw = collections.Counter(round(p["yaw"] % (math.pi / 2), 3) for p in parts if p["cls"] == "IfcWall").most_common(1)[0][0]
    c, s = math.cos(-yaw), math.sin(-yaw)
    turn = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    for p in parts: p["v"] = p["v"] @ turn.T
    walls = np.vstack([p["v"] for p in parts if p["cls"] == "IfcWall"])
    lo, hi = walls.min(0), walls.max(0)
    mid = np.array([*(lo + hi)[:2] / 2, lo[2]])
    two = name == "prototipo_3"     # The duplex shows its upper floor beside the lower one.
    gap = hi[0] - lo[0] + 2.5
    groups = collections.defaultdict(list)
    for p in parts:
        upper = two and (p["v"][:, 2].min() + p["v"][:, 2].max()) / 2 > lo[2] + 3.4 and not p["cls"].startswith("IfcStair")
        base = lo[2] + (3.5 if upper else 0)
        if p["v"][:, 2].min() > base + CUT - .05: continue
        p["v"][:, 2] = np.minimum(p["v"][:, 2], base + CUT)
        off = np.array([gap / 2 if upper else -gap / 2 if two else 0, 0, -3.5 if upper else 0])
        v, t = decimated(p["v"], p["t"], 90 if len(parts) > 250 and len(p["t"]) < 400 else 260)
        groups[p["kind"]].append((v - mid + STAND + off, t))
    half = (hi - lo)[:2] / 2 + .35
    for k in (-1, 1) if two else (0,):
        x, y = STAND[0] + k * gap / 2, STAND[1]
        groups["losa"].append(plate([(x-half[0], y-half[1]), (x+half[0], y-half[1]), (x+half[0], y+half[1]), (x-half[0], y+half[1])], STAND[2], 1.2))
    for finish, pieces in sorted(groups.items()): total[name] += emit(f"{name}_{finish}", node, finish, pieces)

# Prototypes 1 and 2 are not in the Revit file yet: walls (x0, y0, x1, y1) from the dimensions on sheets PRE-58 and PRE-60.
T, H = .15, CUT
P1 = [(0, 0, 4.6, T), (5.6, 0, 8, T), (0, 0, T, 9.2), (8 - T, 0, 8, 9.2), (3.92, 4, 4.08, 9.2), (0, 4, 2.9, 4.15), (5.1, 4, 8, 4.15),
      (1.9, 1.2, 2.05, 4), (0, 1.5, 1.9, 1.65), (0, 9.05, .9, 9.2), (3.1, 9.05, 4.9, 9.2), (7.1, 9.05, 8, 9.2)]
LOW = [(0, 0, 4, T), (5, 0, 8, T), (0, 0, T, 9.6), (8 - T, 0, 8, 9.6), (3.92, 5.6, 4.08, 9.6), (0, 4.4, 2.9, 4.55), (0, 2.7, 2.6, 2.85),
       (2.6, 2.7, 2.75, 3.6), (0, 9.45, .9, 9.6), (3.1, 9.45, 4.9, 9.6), (7.1, 9.45, 8, 9.6)]
UP = LOW[2:] + [(0, 0, 8, T), (5.1, 4.4, 8, 4.55)]
def solid(x0, y0, x1, y1, z0, z1): return plate([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z1, z1 - z0)
for name, floors, depth in (("prototipo_1", [P1], 9.2), ("prototipo_2", [LOW, UP], 9.6)):
    node, pieces = empty(name, stand), collections.defaultdict(list)
    for k, walls in enumerate(floors):
        ox, oy, z = STAND[0] - 4 + (k - (len(floors) - 1) / 2) * 10.5, STAND[1] - 5.3, STAND[2]
        put = lambda kind, *b: pieces[kind].append(solid(b[0] + ox, b[1] + oy, b[2] + ox, b[3] + oy, b[4] + z, b[5] + z))
        pieces["losa"].append(plate([(ox - .3, oy - .3), (ox + 8.3, oy - .3), (ox + 8.3, oy + depth + 1), (ox - .3, oy + depth + 1.5)], z, 1.2))
        for w in walls: put("muro", *w, 0, H)
        for x in (.9, 4.9): put("vidrio", x, depth - .1, x + 2.2, depth - .05, 0, CUT)
        put("vidrio", 0, depth + .9, 8, depth + .95, 0, 1)
        for x in (.2, 6.85) if k or len(floors) == 1 else (.2,):      # beds and desks drawn on the sheet
            for y in (depth - 1.4, depth - 2.9): put("tela", x, y, x + 1, y + .95, .15, .5)
            put("madera", x, depth - 4.6, x + 1, depth - 4, .7, .75)
        put("madera", 4.4, 1.6, 5.5, 2.7, .7, .76)
        put("blanco", 7.2, .3, 7.8, 3.2, 0, .9)
        if len(floors) == 2:
            for i in range(9 if k == 0 else 0): put("madera", .2 + i * .28, .3, .48 + i * .28, 1.3, 0, .17 * (i + 1))
    for finish, p in sorted(pieces.items()): total[name] += emit(f"{name}_{finish}", node, finish, p)

bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_extras=True, export_normals=False, export_texcoords=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=15)
print("TRIANGLES", dict(total))

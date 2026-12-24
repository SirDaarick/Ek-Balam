"""Step 4 (Blender). Turns clean.pkl into:
- edificio.glb: light meshes grouped by level, scene names and finish, with their baked light (step 5 puts it in maqueta.glb);
- in the output folder, muebles.glb (each piece of furniture once, with the places where it stands), recorrido.glb (what the interior tour
  collides with, and its doors) and the light maps luz.webp, luz-viviendas.webp and luz-suelo.webp.

blender -b --factory-startup --python build.py -- clean.pkl site.glb edificio.glb output-folder [light-map-size]
"""
import collections, json, math, os, pickle, re, sys

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "engine", "blender"))
import light as lit

source, site, target, folder, *rest = sys.argv[sys.argv.index("--") + 1:]
SIZE = int(rest[0]) if rest else 4096
SAMPLES = 1024 if SIZE >= 4096 else 48
data = pickle.load(open(source, "rb"))

# Revit plan -> site frame: both parcels measure 143.0 x 104.6 m, so matching corners only takes a shift.
SHIFT = np.array([3.69, -4.60, 0])
# Talleres (sheet PRE-96, north arm of the east block); Revit only has its floor. Plot metres from the north-west corner.
WORKSHOPS = [(88.6, 16), (123, 7.2), (121.9, 24), (102.4, 29), (87.6, 28)]
# Client palette (reference photo, 2026-12-14): navy panels above a cream stone base, wood accents, dark grey edges and frames.
COLORS = {
    "muro": (.80, .775, .73), "piedra_base": (.72, .655, .54), "piso": (.52, .48, .43), "plafon": (.88, .87, .85), "fachada": (.024, .042, .107), "ladrillo": (.43, .16, .048), "losa": (.62, .60, .55),
    "vidrio": (.45, .66, .78), "madera": (.45, .225, .10), "metal": (.048, .052, .058), "oscuro": (.03, .032, .036),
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


decimated = lit.decimated


bpy.ops.wm.read_factory_settings(use_empty=True)
def empty(name, parent=None):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


# Flat finishes keep their light in the map; the rest keeps it per vertex.
MAPPED = {"muro", "ladrillo", "losa", "techo"}
pending = []


def emit(name, parent, finish, pieces, tags=(), tone=None, atlas="luz"):
    """Queues one mesh; `write` makes them all at once, after the light is baked."""
    pieces = [(v, t) for v, t in pieces if len(t)]
    if not pieces: return 0
    v, t = joined(pieces)
    pending.append(dict(name=name, parent=parent, finish=finish, tone=tone or finish, tags=list(tags), v=v, t=t, atlas=atlas))
    return len(t)


def joined(pieces):
    n = np.cumsum([0] + [len(v) for v, _ in pieces])
    return np.vstack([v for v, _ in pieces]), np.vstack([t + k for (_, t), k in zip(pieces, n)])


def material(tone):
    return lit.colour("Revit " + tone, COLORS[tone])      # the name tells the site which finish to draw


def place(q, name, tone, v, t, uv=None, shine=None):
    """One exported mesh, with only the vertices its triangles use."""
    used, at = np.unique(t, return_inverse=True)
    ob = lit.new_object(name, v[used], at.reshape(-1, 3), q["parent"])
    ob.hide_render = True      # it lies on the baked mesh: a later bake would find the rooms closed and dark
    if q["tags"]: ob["tags"] = q["tags"]
    ob.data.materials.append(material(tone))
    if uv is not None: ob.data.uv_layers.new(name="light").data.foreach_set("uv", uv.astype(np.float32).ravel())
    if shine is not None:
        lit.smooth(ob.data)
        lit.paint(ob.data, shine[used])


def called(q, tone): return q["name"] if tone == q["tone"] else re.sub("_losa$", "", q["name"]) + "_" + tone


def write(scenery):
    """Bakes the light of every queued mesh and creates the objects to export. `scenery` hides and shows what each bake sees."""
    baked = {}
    for atlas, size in (("luz", SIZE), ("luz-viviendas", SIZE // 2)):
        big = [q for q in pending if q["atlas"] == atlas and q["finish"] in MAPPED]
        small = [q for q in pending if q["atlas"] == atlas and q["finish"] not in MAPPED and q["finish"] != "vidrio"]
        for q in big:
            up = lit.normals(q["v"], q["t"])[0][:, 2]
            q["face"] = np.where(up > .5, "piso", np.where(up < -.5, "plafon", q["tone"])) if q["finish"] == "losa" and q["tone"] != "techo" else np.where(up < -.5, "plafon", q["tone"]) if q["tone"] == "techo" else np.full(len(up), q["tone"])
        v, t = joined([(q["v"], q["t"]) for q in big])
        keep = lit.visible(v, t)
        print("HIDDEN", atlas, f"{1 - keep.mean():.0%} of", len(t), "triangles")
        faces, owner = np.concatenate([q["face"] for q in big])[keep], np.repeat(np.arange(len(big)), [len(q["t"]) for q in big])[keep]
        t = t[keep]
        # Welded, so each flat face unwraps in one piece.
        _, first, same = np.unique(v.round(4), axis=0, return_index=True, return_inverse=True)
        v, t = v[first], same.ravel()[t]
        whole = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
        t, faces, owner = t[whole], faces[whole], owner[whole]
        base = lit.new_object("base", v, t)
        assert len(base.data.polygons) == len(t)
        tones = sorted(set(faces))
        for tone in tones: base.data.materials.append(lit.colour("bake " + tone, COLORS[tone], .8 if tone == "plafon" and atlas == "luz" else 0))
        base.data.polygons.foreach_set("material_index", np.searchsorted(tones, faces))
        # Edges and strips cost as much room in the image as a small room and show no shading, so they keep their light per vertex too.
        flat, across = lit.flat_faces(v, t)
        thin = across < .2
        edges = []
        for k, q in enumerate(big):
            for tone in sorted(set(faces[(owner == k) & thin])):
                mine = (owner == k) & (faces == tone) & thin
                corner, at = np.unique(np.c_[np.repeat(flat[mine], 3), t[mine].ravel()], axis=0, return_inverse=True)
                edges.append((q, tone, v[corner[:, 1]], at.reshape(-1, 3)))
        solid = (v, t)
        t, faces, owner = t[~thin], faces[~thin], owner[~thin]
        bpy.data.objects.remove(base)
        base = lit.new_object("base", v, t)
        for tone in tones: base.data.materials.append(bpy.data.materials["bake " + tone])
        base.data.polygons.foreach_set("material_index", np.searchsorted(tones, faces))
        lit.unwrap(base, size)
        v2, t2 = joined([(q["v"], q["t"]) for q in small] + [(a, b) for _, _, a, b in edges])
        parts = lit.new_object("parts", v2, t2)
        parts.data.materials.append(lit.colour("bake parts", (.5, .47, .42)))
        scenery(atlas, True)
        lit.bake_map(base, os.path.join(folder, atlas + ".webp"), size, SAMPLES)
        shine = lit.bake_points(parts, SAMPLES)
        uv = np.empty(len(t) * 6, np.float32)
        base.data.uv_layers.active.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 3, 2)
        baked[atlas] = base, parts, solid
        for k, q in enumerate(big):
            for tone in sorted(set(faces[owner == k])):
                mine = (owner == k) & (faces == tone)
                place(q, called(q, tone), tone, v, t[mine], uv[mine])
        n = 0
        for q in small:
            place(q, q["name"], q["tone"], q["v"], q["t"], shine=shine[n:n + len(q["v"])])
            n += len(q["v"])
        for q, tone, a, b in edges:
            place(q, called(q, tone), tone, a, b, shine=shine[n:n + len(a)])
            n += len(a)
        for q in pending:
            if q["atlas"] == atlas and q["finish"] == "vidrio": place(q, q["name"], q["tone"], q["v"], q["t"])
        scenery(atlas, False)
        for ob in (base, parts): ob.hide_render = True
    return baked


# Sloped, turned or curved pieces keep their shape, up to this many triangles: the box around them is a solid block (the stair
# strings looked like televisions) or sticks out through the walls and over the garden.
SHAPED = {r"Escalinata|Esenario": 3000, r"Landscap": 1500, r"ARROW": 700, r"Armaz|Modelos gen": 1200, r"Paso Param": 60, r"Stringer|Montante circular|Barandilla:Panel": 100}
def light(p, v, t):
    """The piece as the site draws it."""
    limit = next((n for names, n in SHAPED.items() if re.search(names, p["name"])), None)
    if limit: return decimated(v, t, 40 if limit == 60 and np.ptp(v[:, 2]) < .2 else limit)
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
walls, leaves = [], []      # for the tour: what stops the visitor, and the doors that open
for p in data["parts"]:
    number = p["name"].split(":")[-1]
    if number in CANOPIES: v, t = plate(*CANOPIES[number], .3)
    elif number in CANOPY_WALLS: v, t = plate(*CANOPY_WALLS[number])
    else: v, t = light(p, p["v"], p["t"])
    if not len(t): continue
    v = v + SHIFT
    # The frame of a hinged door stays; only its leaf turns.
    c, s = math.cos(p["yaw"]), math.sin(p["yaw"])
    door = p["cls"] == "IfcDoor" and ("Abatible" not in p["name"] or np.ptp(v[:, :2] @ (c, s)) > .5 and np.ptp(v[:, 2]) > 1.5)
    if door: leaves.append((p, v, t))
    elif p["cls"] in ("IfcPlate", "IfcMember", "IfcCovering", "IfcWindow") and "Stringer" not in p["name"]: walls.append(boxed(v, t, p["yaw"], True, 0))
    elif p["cls"] not in ("IfcWall", "IfcSlab", "IfcDoor") and not (re.match("PLANTA|Barandilla:Panel de vidrio", p["name"]) and p["kind"] != "vidrio") and not (p["name"].startswith("Paso") and p["kind"] == "blanco"):
        walls.append(decimated(v, t, 600))
    groups[int(p["level"]), tuple(p["tags"]), p["kind"], door].append((v, t))
total = collections.Counter()
for (level, tags, finish, door), pieces in sorted(groups.items()):
    # Doors are meshes of their own: the tour hides them and draws the ones that open.
    total["edificio"] += emit("_".join([f"nivel_{level}", *(tags[:1]), *(["puerta"] if door else []), finish]), levels[level], finish, pieces, tags,
                               # Revit's brick walls are the outer skin: navy above the stone ground floor.
                               ("fachada" if level > 1 else "piedra_base") if finish == "ladrillo" else None)
ring = [(a - 75.82, 49.42 - b) for a, b in WORKSHOPS][::-1]
emit("nivel_3_zona_talleres_losa", levels[3], "losa", [plate(ring, 5.24, .03)], ["zona_talleres"])
rims, outline = data["footing"]   # closes the gap between the flat floors and the sloping terrain
skirts = []
for ring, top, low in rims:
    n, at = len(ring), np.asarray(ring) + SHIFT[:2]
    skirts.append((np.vstack([np.c_[at, np.full(n, top)], np.c_[at, np.full(n, low)]]), np.array([q for i in range(n) for j in [(i + 1) % n] for q in ((i, j, n + j), (i, n + j, n + i))])))
emit("basamento", levels[1], "muro", skirts, tone="piedra_base")
rings = [[[(x + SHIFT[0], y + SHIFT[1]) for x, y in ring] for ring in poly] for poly in outline]
building["outline"] = json.dumps([[[[round(x, 2), round(-y, 2)] for x, y in ring] for ring in poly] for poly in rings])
roofs = [(r["v"] + SHIFT + [0, 0, np.ptp(r["v"][:, 2]) + .01], r["t"]) for r in data["roofs"]]   # rests on the walls
emit("azotea", building, "losa", roofs, ["azotea"], tone="techo")

stand = empty("prototipos")
for name, m in data["modules"].items():      # cut and cleaned in clean.py
    node, groups = empty(name, stand), collections.defaultdict(list)
    for p in m["parts"]: groups["fachada" if p["kind"] == "ladrillo" else p["kind"]].append((p["v"] + SHIFT, p["t"]))
    for finish, pieces in sorted(groups.items()):
        # The site finds the walls by "muro" or "ladrillo" in the name.
        kind = "ladrillo" if finish == "fachada" else finish
        total[name] += emit(f"{name}_{kind}", node, kind, pieces, tone=finish, atlas="luz-viviendas")

# Furniture: every family once, in its own axes, and the places of its copies as text the site turns into instances.
# Both Revit copies and many families repeat the same shape under different numbers.
number, shapes, seen = {}, {}, {}
for piece in sorted({piece for places in data["sets"].values() for piece, _ in places}):
    parts = data["types"][piece]
    same = hash(tuple((k, v.round(3).tobytes(), t.tobytes()) for k, v, t in sorted(parts, key=lambda q: (q[0], len(q[1]), q[1].tobytes()))))
    i = number[piece] = seen.setdefault(same, len(seen))
    if i in shapes: continue
    faces, size = sum(len(t) for _, _, t in parts), np.ptp(np.vstack([v for _, v, _ in parts]), 0).max()
    keep = min(1, (200 if size < .35 else 1000 if size < 1.4 else 2600) / faces)
    shapes[i] = [(kind, *joined([decimated(v, t, max(12, int(len(t) * keep))) for k, v, t in parts if k == kind])) for kind in sorted({k for k, _, _ in parts})]
stands = {name: [(number[piece], m + np.c_[np.zeros((3, 3)), SHIFT]) for piece, m in of] for name, of in data["sets"].items()}

# What the bakes see besides the baked meshes: the terrain around the building and the furniture where it stands.
lit.use_gpu()
lamp = lit.daylight((SUN := (-100, -115, 200), 3.2))
known = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=site)
land = [lit.arrays(bpy.data.objects[name]) for name in ("superficie_interpolada", "margen_sin_cota") if all(len(p.vertices) == 3 for p in bpy.data.objects[name].data.polygons)]
for ob in set(bpy.data.objects) - known: bpy.data.objects.remove(ob)
relief = BVHTree.FromPolygons(*(q.tolist() for q in joined(land)))
def inside(ring, x, y): return sum((a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] for a, b in zip(ring, ring[1:] + ring[:1])) % 2
STEP, REACH = 1.0, 88      # the ground map is a square of 2 x REACH metres around the origin
line = np.arange(-REACH, REACH + STEP, STEP)
def ground(x, y):
    hit = relief.ray_cast((x, y, 50), (0, 0, -1))[0]
    return hit.z if hit else None
heights = np.array([[np.nan if (z := ground(x, y)) is None else z for x in line] for y in line])
for _ in range(400):       # beyond the plot the ground keeps the nearest height
    empty_ones = np.isnan(heights)
    if not empty_ones.any(): break
    around = np.stack([np.roll(heights, s, a) for s, a in ((1, 0), (-1, 0), (1, 1), (-1, 1))])
    with np.errstate(all="ignore"): import warnings; warnings.simplefilter("ignore"); heights = np.where(empty_ones, np.nanmean(around, 0), heights)
wide, n = np.array([(x, y, heights[j, i]) for j, y in enumerate(line) for i, x in enumerate(line)]), len(line)
quads = [(j * n + i, i, j) for j in range(n - 1) for i in range(n - 1)]
def floor_of(quads): return np.array([t for a, _, _ in quads for t in ((a, a + 1, a + n + 1), (a, a + n + 1, a + n))])
under = lambda i, j: any(inside(poly[0], line[i] + .5, line[j] + .5) and not any(inside(hole, line[i] + .5, line[j] + .5) for hole in poly[1:]) for poly in rings)
yard = lit.new_object("yard", wide, floor_of([q for q in quads if not under(*q[1:])]))
yard.data.materials.append(lit.colour("bake yard", (.30, .33, .22)))
yard.data.uv_layers.new(name="light").data.foreach_set("uv", ((lit.arrays(yard)[0][lit.arrays(yard)[1].ravel()][:, :2] + REACH) / (2 * REACH)).astype(np.float32).ravel())
models = {}
for i, kinds in shapes.items():
    models[i] = lit.new_object(f"model_{i}", *joined([(v, t) for _, v, t in kinds]))
    models[i].data.materials.append(lit.colour("bake furniture", (.5, .45, .38)))
copies = collections.defaultdict(list)
for name, of in stands.items():
    for i, m in of:
        ob = bpy.data.objects.new("copy", models[i].data)
        ob.matrix_world = Matrix(np.vstack([m, [0, 0, 0, 1]]).tolist())
        bpy.context.scene.collection.objects.link(ob)
        copies["luz-viviendas" if name.startswith("prototipo") else "luz"].append(ob)
for ob in models.values(): ob.hide_render = True


def scenery(atlas, on):
    for name, obs in copies.items():
        for ob in obs: ob.hide_render = name != atlas or not on
    yard.hide_render = atlas != "luz" or not on


baked = write(scenery)
walls.append(baked["luz"][2])
baked = {name: obs[:2] for name, obs in baked.items()}
print("TRIANGLES", dict(total), "drawn", sum(len(ob.data.polygons) for ob in bpy.data.objects if ob.type == "MESH" and ob.name.startswith(("nivel_", "azotea", "basamento"))))
def only(roots):
    bpy.ops.object.select_all(action="DESELECT")
    for root in roots:
        for ob in (root, *root.children_recursive): ob.select_set(True)
only([building, stand])
lit.export(target, 18, use_selection=True)

# The ground under the open sky: the site multiplies its lawns and paving by it.
for ob in baked["luz"]: ob.hide_render = False
yard.hide_render = False
lit.bake_map(yard, os.path.join(folder, "luz-suelo.webp"), 1024, SAMPLES, smooth=False)

# One white ball per piece of furniture reads the light where it stands, with the furniture out of the way.
for obs in copies.values():
    for ob in obs: ob.hide_render = True
ball = (np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]) * .08, np.array([(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]))
middle = {i: (lambda v: ((v.min(0) + v.max(0)) / 2 * [1, 1, 0]) + [0, 0, v[:, 2].max()])(np.vstack([v for _, v, _ in kinds])) for i, kinds in shapes.items()}
def glow(spots, name):
    """Light at each spot, as an (n, 3) array."""
    ob = lit.new_object(name, *joined([(ball[0] + p, ball[1]) for p in spots]))
    ob.data.materials.append(lit.colour("bake probe", (.8, .8, .8)))
    out = lit.bake_points(ob, SAMPLES).reshape(-1, 6, 3).mean(1)
    ob.hide_render = True
    return out
def show(atlas):
    for name, obs in baked.items():
        for ob in obs: ob.hide_render = name != atlas
    yard.hide_render = atlas != "luz"
shine = {}
for atlas in baked:
    show(atlas)
    names = [name for name in stands if name.startswith("prototipo") == (atlas != "luz")]
    spots = [m[:, :3] @ middle[i] + m[:, 3] + [0, 0, .12] for name in names for i, m in stands[name]]
    values = iter(glow(spots, "probes " + atlas))
    for name in names: shine[name] = [next(values) for _ in stands[name]]
for obs in baked.values():
    for ob in obs: ob.hide_render = True
yard.hide_render = True


def rows(name): return [[i, *(round(float(x), 3) for x in m.ravel()), *(round(float(x), 2) for x in np.clip(c, .04, 2))] for (i, m), c in zip(stands[name], shine[name])]


exported = []
for i, kinds in shapes.items():
    for kind, v, t in kinds:
        ob = lit.new_object(f"mueble_{i}_{kind}", v, t)
        ob.data.materials.append(material(kind))
        lit.smooth(ob.data)
        exported.append(ob)
note = empty("muebles")
note["sets"] = json.dumps({name: rows(name) for name in stands}, separators=(",", ":"))
only([note, *exported])
lit.export(os.path.join(folder, "muebles.glb"), 12, use_selection=True, export_texcoords=False, export_vertex_color="NONE")
print("FURNITURE", len(shapes), "shapes", sum(len(t) for kinds in shapes.values() for _, _, t in kinds), "triangles")

# The tour. Every leaf of a door is a piece of its own: hinged ones turn, sliding ones move aside.
doors = []
by_door = collections.defaultdict(list)
for p, v, t in leaves: by_door[p["name"], p["level"], v[:, 0].mean() > 3].append((p, v, t))
exported = []
for key, parts in by_door.items():
    yaw = parts[0][0]["yaw"]
    c, s = math.cos(yaw), math.sin(yaw)
    turn = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    flat = np.vstack([v for _, v, _ in parts]) @ turn
    lo, hi = flat.min(0), flat.max(0)
    if hi[2] - lo[2] < 1.6: continue
    along = 0 if hi[0] - lo[0] >= hi[1] - lo[1] else 1
    slides, wide = bool(re.search("orredera", key[0])), hi[along] - lo[along]
    half = (lo[along] + hi[along]) / 2 if slides and wide > 1.4 else hi[along] + 1
    for first in (True, False):
        for p, v, t in parts:
            local = v @ turn
            pick = [tri for tri in components(t, len(v)) if (((lo_ := local[np.unique(tri)].min(0)[along]) + (hi_ := local[np.unique(tri)].max(0)[along])) / 2 < half) == first]
            if not pick: continue
            exported.append((len(doors), p["kind"], v, np.vstack(pick)))
        if any(q[0] == len(doors) for q in exported):
            at = np.array([lo[0] if along == 0 else (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 if along == 0 else lo[1], lo[2]]) @ turn.T
            axis = (np.eye(3)[along] @ turn.T)
            doors.append([int(slides), *(round(float(x), 3) for x in (*at, *axis[:2], wide, hi[2] - lo[2])), int(first)])
only_tour = []
for k in range(len(doors)):
    for kind in sorted({q[1] for q in exported if q[0] == k}):
        ob = lit.new_object(f"puerta_{k}_{kind}", *joined([(v, t) for i, f, v, t in exported if i == k and f == kind]))
        used = np.unique(lit.arrays(ob)[1])
        v, t = lit.arrays(ob)
        me = ob.data; ob.data = lit.new_object("tmp", v[used], np.searchsorted(used, t)).data
        ob.data.materials.append(material(kind))
        only_tour.append(ob)
# Furniture stops the visitor as a box in its own axes; long curved pieces (counters, benches) keep their shape.
obstacle = {}
for i, kinds in shapes.items():
    fv, ft = joined([(v, t) for _, v, t in kinds])
    size = np.ptp(fv, 0)
    if size[2] < .3 or size[:2].max() < .3: continue
    obstacle[i] = boxed(fv, ft, 0, True, 0) if size[:2].max() < 2.4 else decimated(fv, ft, 90)
for name in "1234":
    for i, m in stands.get(name, []):
        if i not in obstacle: continue
        fv, ft = obstacle[i]
        walls.append((fv @ m[:, :3].T + m[:, 3], ft))
v, t = joined(walls)
t = t[lit.normals(v, t)[1] > 1e-6]
used, at = np.unique(t, return_inverse=True)
solid = lit.new_object("colision", v[used], at.reshape(-1, 3))
note = empty("recorrido")
note["doors"] = json.dumps(doors, separators=(",", ":"))
only([note, solid, *only_tour])
lit.export(os.path.join(folder, "recorrido.glb"), 16, use_selection=True, export_normals=False, export_texcoords=False, export_vertex_color="NONE")
print("TOUR", len(t), "collision triangles,", len(doors), "door leaves")

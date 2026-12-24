"""Step 3. Client corrections missing in Revit, then clean solids: no two surfaces of different finish share a place, which flickers on the site.

python clean.py parts.pkl clean.pkl
"""
import collections, math, pickle, re, sys

import numpy as np
from shapely import STRtree
from shapely.geometry import Polygon
from shapely.ops import polygonize, unary_union

from classify import clipped, extruded, finish

source, target = sys.argv[1:]
data = pickle.load(open(source, "rb"))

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
    # No wall and nothing of a round stair comes out through the roof.
    if p["cls"] == "IfcWall" or re.match("Paso Param|Armaz|Modelos gen", p["name"]): p["v"] = np.c_[p["v"][:, :2], np.minimum(p["v"][:, 2], (13.8 if p["v"][:, 0].mean() < -.5 else 12.0) + .3 * (p["cls"] == "IfcWall"))]


# Furniture. Beds and rugs are redrawn in the same place and size: Revit's bed has slab pillows in the colour of the blanket, and the rug is a
# flat print with 150 thousand triangles that cannot be told from the floor under it.
def block(lo, hi, edge=.03):
    """A box with its top edges rounded off, like a mattress."""
    (x0, y0, z0), (x1, y1, z1), n = lo, hi, 4
    rings = [[(x0 + a, y0 + a, z), (x1 - a, y0 + a, z), (x1 - a, y1 - a, z), (x0 + a, y1 - a, z)] for a, z in ((0, z0), (0, z1 - edge), (edge * .3, z1 - edge * .3), (edge, z1))]
    t = [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n] for k in range(3) for i in range(n)] + [[k * n + i, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for k in range(3) for i in range(n)]
    return np.array(sum(rings, [])), np.array(t + [[12, 13, 14], [12, 14, 15], [2, 1, 0], [3, 2, 0]])


def pillow(x, y, z, w, d, h, nx=10, ny=7):
    """A soft cushion: full in the middle, thin at the seam, with pulled-in sides."""
    s, r = np.meshgrid(np.linspace(-1, 1, nx), np.linspace(-1, 1, ny))
    full = ((1 - s ** 4) * (1 - r ** 4)) ** .5
    px, py = x + s * w / 2 * (1 - .07 * (1 - r ** 2)), y + r * d / 2 * (1 - .07 * (1 - s ** 2))
    v = np.vstack([np.c_[px.ravel(), py.ravel(), (z + h * (.4 + .6 * full)).ravel()], np.c_[px.ravel(), py.ravel(), (z + h * .4 * (1 - full)).ravel()]])
    quads = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    k = nx * ny
    return v, np.array([t for a, b, c, d in quads for t in ((a, b, c), (a, c, d), (k + c, k + b, k + a), (k + d, k + c, k + a))])


def bookcase(lo, hi, front):
    """A full bookcase, as in the team's renders. `front` is the side of the books: 1 towards +y, -1 towards -y."""
    (x0, y0, z0), (x1, y1, z1), pick, thick, rows = lo, hi, np.random.default_rng(6), .03, 6
    back, face = (y0, y1) if front > 0 else (y1, y0)
    parts = collections.defaultdict(list)
    def box(kind, xs, ys, zs, faces):
        v = np.array([[x, y, z] for x in xs for y in sorted(ys) for z in zs])
        quads = {"-x": (0, 1, 3, 2), "+x": (4, 6, 7, 5), "-y": (0, 4, 5, 1), "+y": (2, 3, 7, 6), "-z": (0, 2, 6, 4), "+z": (1, 5, 7, 3)}
        parts[kind].append((v, np.array([t for f in faces for a, b, c, d in [quads[f]] for t in ((a, b, c), (a, c, d))])))
    every, toward = ("-x", "+x", "-y", "+y", "-z", "+z"), "+y" if front > 0 else "-y"
    for x in (x0, x1 - thick): box("madera", (x, x + thick), (y0, y1), (z0, z1), every)
    box("madera", (x0 + thick, x1 - thick), (back, back + front * .015), (z0, z1), ("-y", "+y"))
    gap = (z1 - z0 - .06 - thick) / rows
    for k in range(rows + 1):
        z = z0 + .06 + k * gap
        box("madera", (x0 + thick, x1 - thick), (y0, y1), (z, z + thick) if k else (z0, z + thick), every)
        if k == rows: break
        x = x0 + thick
        while x < x1 - thick - .07:
            if pick.random() < .05: x += pick.uniform(.05, .16)      # a gap where books are out
            wide = min(pick.uniform(.035, .068), x1 - thick - x)
            if wide < .02: break
            kind = pick.choice(["azul", "terracota", "mostaza", "verde", "arena", "gris", "tela", "blanco"], p=[.17, .17, .1, .12, .16, .1, .1, .08])
            box(kind, (x, x + wide - .003), (back + front * .02, face - front * pick.uniform(.03, .07)), (z + thick, z + thick + (gap - thick) * pick.uniform(.66, .93)), ("-x", "+x", toward, "+z"))
            x += wide
    joined = []
    for kind, boxes in parts.items():
        steps = np.cumsum([0] + [len(v) for v, _ in boxes])
        joined.append((kind, np.vstack([v for v, _ in boxes]), np.vstack([t + n for (_, t), n in zip(boxes, steps)])))
    return joined


def extent(parts): return np.min([v.min(0) for _, v, _ in parts], 0), np.max([v.max(0) for _, v, _ in parts], 0)


for key, parts in data["types"].items():
    name = data["names"].get(key, "")
    if name.startswith("CM.1_Cama"):
        (x0, y0, z0), (x1, y1, _) = extent([q for q in parts if q[0] != "roble"])
        # The pillows lie at the +y end.
        fold, mid, wide = y1 - .52, (x0 + x1) / 2, (x1 - x0) / 2
        parts[:] = [q for q in parts if q[0] == "roble"] + [("blanco", *block((x0 + .01, y0 + .01, z0), (x1 - .01, y1, z0 + .2))), ("tela", *block((x0 - .005, y0, z0 + .03), (x1 + .005, fold, z0 + .235), .045)),
                    ("blanco", *block((x0 - .01, fold - .16, z0 + .08), (x1 + .01, fold + .02, z0 + .25), .03))] + [("blanco", *pillow(mid + side * wide / 2, y1 - .22, z0 + .195, wide - .04, .36, .13)) for side in (-1, 1)]
    elif name.startswith("Blocks_Palau Outdoor Rug"):
        (x0, y0, z0), (x1, y1, _) = extent(parts)
        parts[:] = [("gris", *block((x0, y0, z0), (x1, y1, z0 + .012), .004)), ("arena", *block((x0 + .1, y0 + .1, z0 + .01), (x1 - .1, y1 - .1, z0 + .017), .004))]
    elif name.startswith("62:6 2"):      # the library's bookcases: with fewer triangles their books melted into one grey board
        lo, hi = extent(parts)
        parts[:] = bookcase(lo, hi, 1 if hi[1] > -lo[1] else -1)


# Some laptops hover over their desk in Revit.
for places in data["sets"].values():
    boxes = [(data["names"][piece], *((lambda w: (w.min(0), w.max(0)))(np.vstack([v for _, v, _ in data["types"][piece]]) @ m[:, :3].T + m[:, 3]))) for piece, m in places]
    desks = [(lo, hi) for name, lo, hi in boxes if name.startswith("M.5_Mesa")]
    for k, ((piece, m), (name, lo, hi)) in enumerate(zip(places, boxes)):
        if name.split(":")[0] != "LAPTOP": continue
        mid = (lo + hi) / 2
        drop = [lo[2] - b[2] for a, b in desks if (a[:2] < mid[:2]).all() and (mid[:2] < b[:2]).all() and .01 < lo[2] - b[2] < .3]
        if drop: places[k] = piece, m - np.c_[np.zeros((3, 3)), [0, 0, min(drop)]]

# The stage and the grandstand keep the colours of their Revit materials.
for p in data["parts"]:
    if re.match("Escalinata|Esenario", p["name"]): p["kind"] = finish("", p["mat"])


# Clean solids. Walls and slabs are upright prisms, so each one is rebuilt from its plan outlines between heights.
def section(v, t, z):
    """The outline of a closed mesh at height z."""
    d, lines = v[:, 2] - z, []
    for tri in t[(d[t].min(1) < 0) & (d[t].max(1) > 0)]:
        ends = [v[i, :2] + (v[j, :2] - v[i, :2]) * d[i] / (d[i] - d[j]) for i, j in zip(tri, np.roll(tri, -1)) if d[i] * d[j] < 0]
        ends += [v[i, :2] for i in tri if d[i] == 0]
        a, b = np.round(ends[:2], 4)
        if (a != b).any(): lines.append((tuple(a), tuple(b)))
    if not lines: return Polygon()
    a, b = np.array([q[0] for q in lines]), np.array([q[1] for q in lines])
    def solid(p):     # inside where a ray crosses the outline an odd number of times
        hit = (a[:, 1] > p[1]) != (b[:, 1] > p[1])
        return np.sum(a[hit, 0] + (p[1] - a[hit, 1]) * (b[hit, 0] - a[hit, 0]) / (b[hit, 1] - a[hit, 1]) > p[0]) % 2
    return unary_union([g for g in polygonize(unary_union([Polygon([*q, q[0]]).boundary for q in lines])) if solid(g.representative_point().coords[0])])


def tidy(shape, gap=.001): return shape.buffer(-gap, join_style="mitre").buffer(gap, join_style="mitre")
def closed(shape, gap): return tidy(shape.buffer(gap, join_style="mitre").buffer(-gap, join_style="mitre")).simplify(.001)


def stacked(items):
    """Joins layers whose outlines differ by a few millimetres: such a step is an open slit in the face of the wall."""
    out = []
    for shape, lo, hi in items:
        if out and abs(out[-1][2] - lo) < .001 and tidy(out[-1][0].symmetric_difference(shape), .004).area < 1e-3: out[-1] = (out[-1][0], out[-1][1], hi)
        else: out.append((shape, lo, hi))
    return out


def prisms(parts, gap=.001):
    """What the parts fill together, as (outline, from, to)."""
    cuts, out = [], []
    for z in sorted(z for p in parts for z in np.unique(p["v"][:, 2].round(3))):
        if not cuts or z - cuts[-1] > .005: cuts.append(float(z))
    for lo, hi in zip(cuts, cuts[1:]):
        shape = closed(unary_union([section(p["v"], p["t"], (lo + hi) / 2 + 1e-4) for p in parts]), gap)
        if shape.area > 1e-4: out.append((shape, lo, hi))
    return stacked(out)


class Solid:
    """Prisms that other pieces give way to."""
    def __init__(self, items): self.items, self.tree = items, STRtree([s for s, _, _ in items])

    def out_of(self, items):
        done = []
        for shape, lo, hi in items:
            near = [self.items[k] for k in self.tree.query(shape, predicate="intersects")]
            near = [q for q in near if q[1] < hi - .001 and q[2] > lo + .001]
            cuts = sorted({lo, hi, *(z for q in near for z in q[1:] if lo + .001 < z < hi - .001)})
            for a, b in zip(cuts, cuts[1:]):
                left = tidy(shape.difference(unary_union([s for s, c, d in near if c < b - .001 and d > a + .001])))
                if left.area > 1e-4 and b - a > .002: done.append((left, a, b))
        return done


def pieces(p, items): return [{**p, **extruded(s, a, b)} for s, a, b in items]
def lidded(shape, cover):
    """The face between a solid and the one standing against it stays just inside: where it reaches the surface it shines through as a dotted line."""
    if cover.is_empty: return shape
    bare = tidy(shape.difference(cover), .003)
    return tidy(unary_union([shape.buffer(-.004, join_style="mitre"), bare.buffer(.004, join_style="mitre").intersection(shape)]), 1e-4)


def sealed(of):
    """Triangles of all (part, pieces). Those with the same finish and heights join, and each reaches 2 mm into the one below, so no gap opens between them."""
    groups = collections.defaultdict(list)
    for p, items in of:
        for shape, lo, hi in items: groups[p["cls"], p["kind"], p.get("level"), tuple(p.get("tags", ())), round(lo, 3), round(hi, 3)].append((p, shape))
    joined = [(ps[0][0], closed(unary_union([q for _, q in ps]), .003), key[-2], key[-1]) for key, ps in groups.items()]
    joined = [q for q in joined if q[1].area > 1e-4]
    tree, out = STRtree([q[1] for q in joined]), []
    for p, shape, lo, hi in joined:
        near = [joined[k] for k in tree.query(shape, predicate="intersects")]
        top = unary_union([q[1] for q in near if q[2] < hi + .003 and q[3] > hi + .003])
        low = unary_union([q[1] for q in near if q[3] > lo - .003 and q[2] < lo - .003])
        whole, lids = extruded(shape, lo - .002, hi), [extruded(lidded(shape, cover), lo - .002, hi) for cover in (top, low)]
        v, t, n = [], [], 0
        for q, up in ((whole, 0), (lids[0], 1), (lids[1], -1)):
            if not len(q["t"]): continue
            z = q["v"][q["t"]][:, :, 2]
            flat = np.where(np.ptp(z, axis=1) > 1e-6, 0, np.where(z[:, 0] > (lo + hi) / 2, 1, -1))
            v.append(q["v"]); t.append(q["t"][flat == up] + n); n += len(q["v"])
        out.append({**p, "v": np.vstack(v), "t": np.vstack(t)})
    return out


def upright(p):
    a, b, c = (p["v"][p["t"][:, k]] for k in range(3))
    n = np.cross(b - a, c - a)
    size = np.linalg.norm(n, axis=1)
    up = np.abs(n[size > 1e-6, 2] / size[size > 1e-6])
    return ((up < .02) | (up > .98)).all()


# The layers of a brick wall make one solid; the inner plaster and every other wall stop at it, and the slabs stop at all of them.
brick, plain, slabs, rest = collections.defaultdict(list), [], [], []
for p in data["parts"]:
    if p["cls"] == "IfcWall" and upright(p): (brick[p["name"], p["level"], tuple(p["tags"])] if p["kind"] == "ladrillo" else plain).append(p)
    elif p["cls"] == "IfcSlab" and "Escalera" not in p["name"] and upright(p): slabs.append(p)
    else: rest.append(p)
walls = [(ps[0], prisms(ps, .02)) for ps in brick.values()]
skin = Solid([q for _, items in walls for q in items])
walls += [(p, skin.out_of(prisms([p]))) for p in plain]
# A slab stops at the walls that go on above it and, near its rim, at those that end in it, so no edge of it shows through the facade.
# Elsewhere the walls below stop under it, or the floor would show their outline.
plates = {id(p): prisms([p]) for p in slabs}
masonry, floors = [q for _, items in walls for q in items], []
tall = {top: Solid([q for q in masonry if q[2] > top + .02]) for top in {hi for p in slabs for _, _, hi in plates[id(p)]}}
every = Solid(masonry)
for p in slabs:
    done = []
    for shape, lo, hi in plates[id(p)]:
        rim = shape.boundary.buffer(.4)
        done += tall[hi].out_of([(tidy(shape.difference(rim)), lo, hi)]) + every.out_of([(tidy(shape.intersection(rim)), lo, hi)])
    cuts = sorted({z for _, lo, hi in done for z in (lo, hi)})      # rim and middle in equal layers, so they join again without a seam
    floors.append((p, [(shape, a, b) for shape, lo, hi in done for a, b in zip(cuts, cuts[1:]) if lo <= a and b <= hi]))
under = Solid([q for _, items in floors for q in items])
walls = [(p, stacked(under.out_of(items))) for p, items in walls]
before = sum(len(p["t"]) for p in data["parts"])
data["parts"] = rest + sealed(walls + floors)
print("SOLIDS", len(walls), "walls", len(floors), "slabs; triangles", before, "->", sum(len(p["t"]) for p in data["parts"]))


def capped(p, z):
    """A floor plan cut: what stands higher goes, and the cut shows solid."""
    if p["v"][:, 2].max() <= z: return p
    low = clipped(p, z, False)
    if low is None or p["v"][:, 2].min() > z - .05: return None
    if p["kind"] == "vidrio": return low
    shape = section(p["v"], p["t"], z - 1e-4)
    if shape.area < 1e-5: return low
    lid = extruded(shape, z - .004, z)
    return {**low, "v": np.vstack([low["v"], lid["v"]]), "t": np.vstack([low["t"], lid["t"] + len(low["v"])])}


def hinged(p, detail):
    """A hinged door: jambs, head, a thin leaf and, up close, its handles. Revit's is a block once it is simplified."""
    c, s = math.cos(p["yaw"]), math.sin(p["yaw"])
    turn = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    (x0, y0, z0), (x1, y1, z1) = (p["v"] @ turn).min(0), (p["v"] @ turn).max(0)
    mid, box = (y0 + y1) / 2, lambda *q: Polygon([(q[0], q[1]), (q[2], q[1]), (q[2], q[3]), (q[0], q[3])])
    frame = [(box(x0, y0, x0 + .05, y1), z0, z1), (box(x1 - .05, y0, x1, y1), z0, z1), (box(x0 + .05, y0, x1 - .05, y1), z1 - .05, z1),
             (box(x0 + .05, mid - .02, x1 - .05, mid + .02), z0 + .005, z1 - .05)]
    grip = [(box(x1 - .22, mid + a, x1 - .09, mid + a + .02), z0 + 1.0, z0 + 1.03) for a in (.04, -.06)]
    return [{**q, "v": q["v"] @ turn.T} for q in pieces(p, frame) + (pieces({**p, "kind": "metal"}, grip) if detail else [])]


def doors(parts, detail=False):
    out = []
    for p in parts:
        if "Puerta Abatible Bari" not in p["name"]: out.append(p)
        elif "Paint" in (p.get("mat") or "") or np.ptp(p["v"][:, 2]) > 2.1: out += hinged(p, detail)
    return out


data["parts"] = doors(data["parts"])

# The dwellings that show each prototype, cut like a floor plan a little above the building around them. Walls and floors come from the
# clean building; the wall behind a shelf keeps its height, or the shelf would float over the cut.
CUT, SHELF = 1.5, 2.3
for name, m in data["modules"].items():
    area, floor = Polygon(m["corners"]), m["floor"]
    reach = area.buffer(.2, join_style="mitre")
    shelves = [Polygon((np.array([[x, y, 0] for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]) * half + mid) @ t[:2, :3].T + t[:2, 3])
               for piece, t in data["sets"][name] if data["names"][piece].startswith("ESTANTES")
               for v in [np.vstack([v for _, v, _ in data["types"][piece]])] for half, mid in [((np.ptp(v, 0) / 2 + [0, .3, 0]) * [1, 1, 0], (v.min(0) + v.max(0)) / 2)]]
    out = []
    for k in range(m["storeys"]):
        base = floor + 3.5 * k
        off = m["beside"] if k else np.zeros(3)
        here, cut = [], base + CUT
        for p, items in walls:
            for shape, lo, hi in items:
                lo, part = max(lo, base - .15), shape.intersection(reach)
                if hi < base + .05 or lo > cut - .05 or part.area < 1e-4: continue
                here.append((p, [(part, lo, min(hi, cut))]))
                if hi > cut + .1 and shelves:
                    behind = tidy(part.intersection(unary_union(shelves).buffer(.001) if not k else unary_union([Polygon(np.array(s.exterior.coords) - off[:2]) for s in shelves])))
                    if behind.area > .01: here.append((p, [(behind, cut, min(hi, base + SHELF))]))
        stood = unary_union([shape for _, items in here for shape, lo, _ in items if lo < base])
        slab = closed(unary_union([s for p in slabs for s, lo, hi in plates[id(p)] if abs(hi - base) < .06]).intersection(area), .03)
        here = sealed(here + [(dict(cls="IfcSlab", name="Suelo", kind="losa", yaw=0.), [(tidy(slab.difference(stood)), base - .15, base)])])
        print(name, k, "floor", round(slab.area, 1), "of", round(area.area, 1))
        for p in doors(m["parts"], True):
            lo, hi = p["v"][:, 2].min(), p["v"][:, 2].max()
            if p["cls"] in ("IfcWall", "IfcSlab") and "Escalera" not in p["name"]: continue
            tall = p["cls"] in ("IfcPlate", "IfcMember")      # glazing can run through both storeys
            if hi < base + .02 or (k and not tall and (lo + hi) / 2 < base - .25) or (k and tall and hi < base + .1): continue
            if k: p = clipped(p, base - .15, True)
            p = p and capped(p, cut)
            if p: here.append(p)
        out += [{**{q: p[q] for q in ("cls", "name", "kind", "yaw")}, "v": p["v"] + off, "t": p["t"]} for p in here]
    m["parts"] = out

pickle.dump(data, open(target, "wb"), protocol=4)

"""Step 2. Joins both Revit copies and writes parts.pkl: triangles in Revit plan axes labelled with the scene names the
website looks up, the dwellings that show each prototype, and where every piece of furniture stands.

python classify.py main.ifc ground.ifc furniture_main.pkl furniture_ground.pkl parts.pkl
"""
import collections, math, multiprocessing, pickle, re, sys

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element as ue
import ifcopenshell.util.placement as up
import numpy as np
from shapely import STRtree, constrained_delaunay_triangles
from shapely.geometry import MultiPoint, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

# Floor tops (m) of levels 2, 3 and 4 in each block, from the Revit levels; the blocks are split at x = -0.5.
FLOORS = {"west": (3.5, 7.0, 10.5), "east": (1.7, 5.2, 8.7)}
ROOFS = {"west": 14.0, "east": 12.2}
# Lift shafts of the east block, read off the plan. Revit has no lift elements yet.
SHAFTS = [(24.1, 24.9), (20.7, -24.5)]
# The dwelling of the model that shows each prototype: centre (x, y), axis turn, outline in those axes (u0, v0, u1, v1; u is
# about north, v about west) with its balcony, storeys and floor height. Found by matching the walls of the furnished samples
# of the earlier export: 3, 5, 6, 7 and 8 are the same plan and 4 nearly so. Sheets 1 and 2 are not drawn in Revit:
# 1 stands in its closest flat and 2 in a duplex.
DWELLINGS = {
    "prototipo_1": (35.2, -13.9, 1.50, (-7.2, -4.35, 4.4, 3.85), 1, 8.7),
    "prototipo_2": (-15.8, 14.2, 1.52, (-2.6, -3.75, 5.9, 3.7), 2, 0.0),
    "prototipo_3": (18.1, 12.7, 1.50, (-2.6, -3.75, 5.9, 3.7), 2, -3.2),
    "prototipo_4": (34.6, -42.9, 1.50, (-7.2, -3.15, 4.5, 3.75), 1, 5.2),
    "prototipo_5": (12.0, 17.2, 1.50, (-7.4, -3.65, 4.0, 4.65), 1, 8.7),
    "prototipo_6": (32.4, 31.0, 1.50, (-4.2, -4.25, 3.7, 1.95), 1, 1.7),
    "prototipo_7": (31.0, 17.6, 1.50, (-3.6, -4.65, 5.2, 4.6), 1, 1.7),
    "prototipo_8": (38.5, 1.1, 1.50, (-2.12, -3.1, 2.12, 4.6), 1, 1.7),
}
SKIP = ("IfcOpeningElement", "IfcDistributionPort", "IfcSpace", "IfcGeographicElement")
FURNISHING = ("IfcFurniture", "IfcSystemFurnitureElement", "IfcLightFixture", "IfcDistributionElement", "IfcSanitaryTerminal")
# Modelled as generic pieces in Revit but part of the building or of the drawing, so they are not furniture.
FIXED = re.compile(r"Paso Param|neas de modelo|ARROW|Armaz|Modelos gen|Escalinata|Esenario|PLANTA|Parking|Landscap|Separador de Lamas|specialty", re.I)


def movable(cls, name):
    """Furniture and fittings: furniture.py reads them and the site loads them apart, only where they are looked at."""
    return cls in FURNISHING and "Celos" not in name or cls == "IfcBuildingElementProxy" and not FIXED.search(name)


def kind(cls, name, mat):
    m = mat or ""
    if re.search(r"crist|vidri|glass|aire", m, re.I) and cls != "IfcWall": return "vidrio"
    if cls == "IfcSlab": return "losa"
    if re.search(r"ladrillo", m, re.I): return "ladrillo"
    if cls == "IfcWall": return "muro"
    if re.search(r"ash|birch|mader|wood|maple|travert", m, re.I): return "madera"
    if re.search(r"black|negro|65-65|rubber", m, re.I): return "oscuro"
    if re.search(r"vegetation", m, re.I): return "verde"
    if re.search(r"fabric|cotton|lin|textil|tela", m, re.I): return "tela"
    if cls in ("IfcMember", "IfcStairFlight", "IfcStair"): return "metal" if cls == "IfcMember" else "losa"
    return "blanco"


# Finish of furniture from its Revit material, or from its family where Revit has none (its default wood, "Listel", covers plants and laptops).
FAMILIES = [("verde", r"Monstera|Fern|Cactus"), ("blanco", r"WC con|Toilet|Plato de ducha|toallas"), ("acero", r"LAPTOP|^Ducha"), ("oscuro", r"TELEVIS|WideScreen|Tablet"), ("arena", r"canasta")]
MATERIALS = [
    ("vidrio", r"glass|vidrio|transparen"), ("oscuro", r"black|negro|noir|preto|rubber|oscuro|65-65|vitro|iron|screen"), ("verde", r"vegetation|planta - verde"),
    ("blanco", r"blanc|branc|white|laca|gypsum|porcel|milk"), ("piedra", r"tablero|m[aá]rmol|marble|granit|concret|stone|cubierta|travert|ceramic"),
    ("roble", r"\bash\b|birch|maple|\boak|wood inn|melamine claro"), ("madera", r"mader|wood|listel|planked"), ("acero", r"mirror"),
    ("azul", r"azul|blue"), ("tela", r"celeste|cyan|purple|morado"), ("verde", r"verde|green"), ("terracota", r"terracota|\bred\b|rojo|burg|cinnamon|tierra|rosa|earth|mulch"),
    ("mostaza", r"mostaza|amarillo|yellow|orange|\bgold|brass"), ("acero", r"m[eé]tal|steel|acero|inox|alumi|chrom|crom|nickel|zinc|silver|satin"),
    ("gris", r"gris|gr[ae]y|grafito|carbon|slate|anthra"), ("arena", r"bei[gs]|lino|linen|fabric|crema|clara|sand|carpet|alfombra|moqueta|vime|canvas"),
]


def finish(name, mat):
    own = [k for k, names in FAMILIES if re.search(names, name)]
    if own and (own[0] != "acero" or not re.search("negro", mat or "", re.I)): return own[0]
    return next((k for k, words in MATERIALS if re.search(words, mat or "", re.I)), "blanco")


def read(path, keep=lambda e, p: True):
    f = ifcopenshell.open(path)
    style = {r.id(): s.Name for s in f.by_type("IfcSurfaceStyle") for r in s.Styles or ()}
    place = lambda e: up.get_local_placement(e.ObjectPlacement) if e.ObjectPlacement else np.eye(4)
    els = [e for e in f.by_type("IfcElement") if e.is_a() not in SKIP and keep(e, place(e)[:3, 3])]
    s = ifcopenshell.geom.settings()
    s.set("use-world-coords", True)
    s.set("weld-vertices", True)
    it, out = ifcopenshell.geom.iterator(s, f, multiprocessing.cpu_count(), include=els), []
    ok = it.initialize()
    while ok:
        shape = it.get()
        e, g, m = f.by_id(shape.id), shape.geometry, place(f.by_id(shape.id))
        v, t, ids = np.array(g.verts).reshape(-1, 3), np.array(g.faces).reshape(-1, 3), np.array(g.material_ids)
        for k in set(ids.tolist()):
            number = re.search(r"(\d+)$", g.materials[k].name) if k >= 0 else None
            mat = style.get(int(number[1]), g.materials[k].name) if number else None
            u, inv = np.unique(t[ids == k], return_inverse=True)
            out.append(dict(id=e.id(), cls=e.is_a(), name=e.Name or "", mat=mat, yaw=math.atan2(m[1, 0], m[0, 0]),
                            v=v[u], t=inv.reshape(-1, 3), kind=kind(e.is_a(), e.Name or "", mat)))
        ok = it.next()
    return out


CELL = .5
BOX8 = np.array([[0,2,1],[1,2,3],[4,5,6],[5,7,6],[0,1,4],[1,5,4],[2,6,3],[3,6,7],[0,4,2],[2,4,6],[1,3,5],[3,7,5]])


def lattice(path):
    """The facade lattice comes as ~17k loose blocks; the site only needs the panels they form, on a CELL grid."""
    blocks = collections.defaultdict(list)
    for p in read(path, lambda e, q: "Celos" in (e.Name or "")): blocks[p["id"]].append(p)
    planes = collections.defaultdict(list)
    for ps in blocks.values():
        yaw = ps[0]["yaw"] % math.pi
        c, s = math.cos(yaw), math.sin(yaw)
        local = np.vstack([p["v"] for p in ps]) @ np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        lo, hi = local.min(0), local.max(0)
        planes[round(math.degrees(yaw)) % 180, round((lo[1] + hi[1]) / 2 / .3)].append((lo, hi, yaw))
    out = []
    for group in planes.values():
        yaw = group[0][2]
        # Each cell keeps how much of it the blocks really fill, so no panel grows through a floor or a wall.
        cells = {}
        for lo, hi, _ in group:
            for i in range(math.floor(lo[0] / CELL), math.ceil(hi[0] / CELL)):
                for k in range(math.floor(lo[2] / CELL), math.ceil(hi[2] / CELL)):
                    a, b = cells.get((i, k), (np.full(3, np.inf), np.full(3, -np.inf)))
                    low, high = np.array([i * CELL, -np.inf, k * CELL]), np.array([(i + 1) * CELL, np.inf, (k + 1) * CELL])
                    cells[i, k] = np.minimum(a, np.maximum(lo, low)), np.maximum(b, np.minimum(hi, high))
        c, s = math.cos(yaw), math.sin(yaw)
        turn = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        for k in sorted({k for _, k in cells}):
            row = sorted(i for i, kk in cells if kk == k)
            start = row[0]
            for a, b in zip(row, row[1:] + [None]):
                if b == a + 1: continue
                run = [cells[i, k] for i in range(start, a + 1)]
                (x0, y0, z0), (x1, y1, z1) = np.min([q[0] for q in run], 0), np.max([q[1] for q in run], 0)
                v = np.array([[x, y, z] for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]) @ turn.T
                out.append(dict(id=-len(out) - 1, cls="IfcCovering", name="Celosia", mat=None, yaw=yaw, v=v, t=BOX8, kind="celosia"))
                start = b
    return out


# The team works on two copies of the Revit file. The ground copy has the finished ground floor, and its west block was
# modelled apart: turned TURN radians about PIVOT and moved by MOVE (fitted on the outer walls both copies share, 6 cm median).
# The main copy has the three upper floors, but its west block stands DROP higher (floors 5.6, 9.1, 12.6; roof 16.1).
DROP, SEAM = 2.1, 3.35     # SEAM: underside of the level 2 slab; below it the ground copy rules, above it the main one
TURN, PIVOT, MOVE = math.radians(1.508), np.array([-4., 40.]), np.array([.229, .098])
CUTTABLE = ("IfcWall", "IfcPlate", "IfcMember", "IfcColumn", "IfcCovering")     # the rest belongs whole to one side of the seam


def clipped(p, z, above, axis=(0, 0, 1)):
    """The part of a piece above (or below) height z, or along another axis; None when nothing is left."""
    sign, out = 1 if above else -1, []
    d = (p["v"] @ np.array(axis) - z) * sign
    if d.min() >= 0: return p
    for tri in p["t"]:
        ring = []
        for i, j in zip(tri, np.roll(tri, -1)):
            if d[i] >= 0: ring.append(p["v"][i])
            if (d[i] > 0 > d[j]) or (d[i] < 0 < d[j]): ring.append(p["v"][i] + (p["v"][j] - p["v"][i]) * d[i] / (d[i] - d[j]))
        out += [(ring[0], ring[k], ring[k + 1]) for k in range(1, len(ring) - 1)]
    if not out: return None
    v, t = np.unique(np.array(out).reshape(-1, 3).round(5), axis=0, return_inverse=True)
    return {**p, "v": v, "t": t.reshape(-1, 3)}


def elements(parts):
    by = collections.defaultdict(list)
    for p in parts: by[p["id"]].append(p)
    return list(by.values())


def foot(ps): return MultiPoint(np.vstack([p["v"][:, :2] for p in ps])).convex_hull.buffer(.02)
def heights(ps): return min(p["v"][:, 2].min() for p in ps), max(p["v"][:, 2].max() for p in ps)
def west(ps): return -46 < np.vstack([p["v"] for p in ps])[:, 0].mean() < -.5


def side_of(ps, z, above):
    """An element above or below height z: walls and glazing are cut there, the rest goes where its middle is."""
    if ps[0]["cls"] in CUTTABLE: return [q for q in (clipped(p, z, above) for p in ps) if q]
    return ps if (sum(heights(ps)) / 2 > z) == above else []


def lifted(ps):
    """West tables and beds are modelled 0.4 m below their own floor in Revit, hanging from the ceiling of the storey below."""
    lo, hi = heights(ps)
    for z in FLOORS["west"]:
        if ps[0]["kind"] == "mueble" and .05 < z - lo < .5 and hi > z: return [{**p, "v": p["v"] + [0, 0, z - lo]} for p in ps]
    return ps


# The round stairs: their rods reach two storeys up, so cut at the seam they lose steps. The ground copy has both west ones complete.
ROUND = re.compile(r"Paso Param|Armaz|Modelos gen")


# The stationery shop, in Revit plan metres (x, y from and to). The main copy still has its furniture 0.65 m above the floor, from an earlier
# design; the ground copy has it on the floor and with its products.
SHOP = (21, 4.9, 29.5, 13.2)


def in_shop(ps):
    x, y = np.vstack([p["v"] for p in ps])[:, :2].mean(0)
    return ps[0]["kind"] == "mueble" and SHOP[0] < x < SHOP[2] and SHOP[1] < y < SHOP[3] and heights(ps)[1] < FLOORS["east"][0]


def with_ground(parts, ground):
    """West block: ground floor and whole duplexes from the ground copy, everything above from the main one.
    East ground floor: the main copy plus what only the ground copy has."""
    c, s = math.cos(TURN), math.sin(TURN)
    main, extra = [ps for ps in elements(parts) if not in_shop(ps)], elements([{**p, "id": p["id"] + 10 ** 9} for p in ground])
    turned = []
    for ps in extra:
        if not west(ps): continue
        for p in ps:
            v = p["v"].copy()
            v[:, :2] = (v[:, :2] - PIVOT) @ np.array([[c, s], [-s, c]]) + PIVOT + MOVE
            p.update(v=v, yaw=p["yaw"] + TURN)
        turned.append(ps)
    # The duplexes take two storeys: where their upper slab is, the ground copy rules one floor more.
    size = lambda ps: np.ptp(np.vstack([p["v"] for p in ps]), 0)
    duplex = unary_union([foot(ps) for ps in turned if ps[0]["cls"] == "IfcSlab" and "LOSA" in ps[0]["name"]
                          and 7 < size(ps)[0] < 8.4 and 9.4 < size(ps)[1] < 10.6 and abs(heights(ps)[1] - 3.5) < .1]).buffer(.35)
    top = lambda ps: SEAM + 3.5 if foot(ps).intersection(duplex).area > .6 * foot(ps).area else SEAM
    out = []
    for ps in main:
        if not west(ps): out += ps; continue
        # Left over from the earlier design: slabs still at its floor heights, and the railings that stood on them.
        if ps[0]["cls"] == "IfcSlab" and min(abs(heights(ps)[1] - z) for z in (*FLOORS["west"], ROOFS["west"])) < .05: continue
        if ps[0]["name"].startswith("Barandilla:Con paneles") or ROUND.match(ps[0]["name"]): continue
        ps = lifted([{**p, "v": p["v"] - [0, 0, DROP]} for p in ps])
        out += side_of(ps, top(ps), True)
    for ps in turned:
        if ROUND.match(ps[0]["name"]): out += ps; continue
        lo, hi = heights(ps)
        if ps[0]["cls"] == "IfcSlab" and abs(hi - 3.5) < .1 and top(ps) == SEAM:
            out += [{**p, "v": p["v"] - [0, 0, .02]} for p in ps]      # closes the ground floor, just under the main slab
            continue
        for p in side_of(ps, top(ps), False):
            # Its outer walls run through both storeys in one piece; split, each half gets its own level and colour.
            low, high = (clipped(p, FLOORS["west"][0], up) for up in (False, True)) if p["cls"] == "IfcWall" else (p, None)
            if low: out.append(low)
            if high: out.append({**high, "id": high["id"] + 10 ** 9})
    there, stood = collections.defaultdict(list), collections.defaultdict(list)
    middle = lambda ps: np.vstack([p["v"] for p in ps])[:, :2].mean(0)
    for ps in main:
        if west(ps): continue
        there[ps[0]["cls"]].append((foot(ps).buffer(.25), *heights(ps)))
        if ps[0]["kind"] == "mueble": stood[ps[0]["name"].rsplit(":", 1)[0]].append((*middle(ps), heights(ps)[0]))
    # The same piece again up to 0.8 m lower: the floor went up in the main copy, and this one is left under it.
    sunk = lambda ps: ps[0]["kind"] == "mueble" and any(math.dist(middle(ps), (x, y)) < .35 and .04 < z - heights(ps)[0] < .8 for x, y, z in stood[ps[0]["name"].rsplit(":", 1)[0]])
    trees = {k: STRtree([f for f, _, _ in v]) for k, v in there.items()}
    for ps in extra:
        lo, hi = heights(ps)
        if west(ps) or np.vstack([p["v"] for p in ps])[:, 0].mean() < -.5 or hi > FLOORS["east"][0] + .05: continue
        area, cls = foot(ps), ps[0]["cls"]
        same = [there[cls][k] for k in trees[cls].query(area)] if cls in trees else []
        # A wall split differently in each copy is covered by several pieces, so their footprints count together.
        covers = unary_union([f for f, a, b in same if min(b, hi) - max(a, lo) > .5 * (hi - lo)])
        if covers.intersection(area).area < .5 * area.area and not sunk(ps): out += ps
    return out


def grounded(parts):
    """Drops loose objects: chains of touching pieces that hold no wall or slab and reach no floor."""
    items = elements(parts)
    area, span = [foot(ps).buffer(.1) for ps in items], [heights(ps) for ps in items]
    root = list(range(len(items)))
    def find(i):
        while root[i] != i: root[i] = i = root[root[i]]
        return i
    for i, j in STRtree(area).query(area, predicate="intersects").T:
        if i < j and span[i][0] - .12 < span[j][1] and span[j][0] - .12 < span[i][1]: root[find(i)] = find(j)
    firm = {find(i) for i, ps in enumerate(items) if ps[0]["cls"] in ("IfcWall", "IfcSlab", "IfcCovering")}
    kept = lambda i: find(i) in firm or span[i][0] <= -3
    gone = collections.Counter(ps[0]["name"].split(":")[0] for i, ps in enumerate(items) if not kept(i))
    print("loose objects dropped", sum(gone.values()), gone.most_common(12))
    return [p for i, ps in enumerate(items) if kept(i) for p in ps]


def building(path):
    parts = read(path, lambda e, p: p[0] < 46 and not e.is_a() in FURNISHING and not movable(e.is_a(), e.Name or "")) + lattice(path)
    return [p for p in parts if within_site(p["v"])]


def within_site(v):
    """Both Revit car parks and their booths are left out: the site draws them itself, on the terrain, from sheet ARQ-1."""
    return -46 < v[:, 0].min() and v[:, 0].max() < 46


def footing(parts):
    """What carries the ground floor down to the terrain: the rim of every ground slab, and the outline they cover together."""
    rims, area = [], []
    for ps in elements(parts):
        lo, hi = heights(ps)
        if not (ps[0]["cls"] == "IfcSlab" or ps[0]["name"].startswith("Escalinata de descanso")) or hi > (.05 if west(ps) else -1.7) or foot(ps).area < 4: continue
        shape = unary_union([g for p in ps for g in map(Polygon, p["v"][p["t"]][..., :2]) if g.area > 1e-4]).buffer(.02).simplify(.03)
        area.append(shape)
        for poly in getattr(shape, "geoms", [shape]):
            rims += [(np.array(ring.coords)[:-1], lo + .02, -3.6 if west(ps) else -5.6) for ring in (poly.exterior, *poly.interiors)]
    whole = unary_union(area).buffer(-.05).simplify(.05)
    return rims, [[np.array(r.coords)[:-1].round(2).tolist() for r in (p.exterior, *p.interiors)] for p in getattr(whole, "geoms", [whole])]


# Courtyard pieces by Revit number: how far they rise to stand on the site's terrain, or None where the site draws its own.
COURTYARD = {"1629231": None, "1629293": .4, "1629290": .55}


def shape_of(p):
    return unary_union([g for g in map(Polygon, p["v"][p["t"]][..., :2]) if g.area > 1e-4])


def extruded(shape, low, high):
    """A flat slab with this outline."""
    out = []
    for tri in constrained_delaunay_triangles(shape).geoms:
        a, b, c = tri.exterior.coords[:3] if tri.exterior.is_ccw else tri.exterior.coords[2::-1]
        out += [[(*q, high) for q in (a, b, c)], [(*q, low) for q in (c, b, a)]]
    for poly in map(orient, getattr(shape, "geoms", [shape])):      # faces look outwards
        for ring in (poly.exterior, *poly.interiors):
            for a, b in zip(ring.coords, ring.coords[1:]):
                out += [[(*a, low), (*b, low), (*b, high)], [(*a, low), (*b, high), (*a, high)]]
    v, t = np.unique(np.array(out).reshape(-1, 3).round(5), axis=0, return_inverse=True)
    return dict(v=v, t=t.reshape(-1, 3))


def courtyard(parts, roofs):
    """The courtyard belongs to the site: the ground slabs stop under the floors above them, and what stands outside meets the terrain."""
    above = unary_union([shape_of(p) for p in parts if p["cls"] == "IfcSlab" and p["level"] > 1] + [shape_of(r) for r in roofs]).buffer(.05)
    out = []
    for p in parts:
        lift = COURTYARD.get(p["name"].split(":")[-1], 0)
        if lift is None: continue
        if lift: p = {**p, "v": p["v"] + [0, 0, lift]}
        if p["cls"] == "IfcSlab" and "LOSA" in p["name"] and p["level"] == 1 and not p["tags"]:
            whole = shape_of(p)
            kept = whole.intersection(above).buffer(-.05, join_style="mitre").buffer(.05, join_style="mitre")
            if whole.area - kept.area > 5: p = {**p, **extruded(kept, p["v"][:, 2].min(), p["v"][:, 2].max())}
        out.append(p)
    return out


def stairwells(parts):
    """Revit leaves the west floors closed over the round stairs. They are the east stair turned, so its openings and railings are repeated there."""
    treads = [p for p in parts if p["name"].startswith("Paso Param") and p["kind"] == "tela"]
    first = lambda side, north: min((p for p in treads if (p["v"][:, 0].mean() < -.5) == side and (p["v"][:, 1].mean() > 0) == north), key=lambda p: p["v"][:, 2].max())
    model = first(False, True)
    origin, near = model["v"].mean(0), Point(model["v"].mean(0)[:2]).buffer(5)
    wells = {p["level"]: Polygon(ring) for p in parts if p["cls"] == "IfcSlab" and p["level"] > 1 for g in getattr(shape_of(p), "geoms", [shape_of(p)])
             for ring in g.interiors if near.contains(Polygon(ring).centroid) and Polygon(ring).area > 10}
    assert sorted(wells) == [2, 3, 4], "east stair openings not found"
    rails = [p for p in parts if p["cls"] == "IfcRailing" and near.contains(Point(p["v"].mean(0)[:2]))]
    # The glazed coworking rooms of the top floor stand partly where the opening would be: it stops at their edge.
    rooms = unary_union([shape_of(p) for p in parts if p["name"].startswith("Suelo:COWORKING") and p["level"] == 4 and p["v"][:, 0].mean() < -.5]).buffer(.15)
    for north in (True, False):
        stair = first(True, north)
        a = stair["yaw"] - model["yaw"]
        turn = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]])
        place = lambda q: (np.asarray(q)[:, :2] - origin[:2]) @ turn + stair["v"].mean(0)[:2]
        holes, out = {k: Polygon(place(w.exterior.coords)) for k, w in wells.items()}, []
        holes[4] = holes[4].difference(rooms)
        for p in parts:
            hole = holes.get(p["level"]) if p["cls"] == "IfcSlab" and p["v"][:, 0].mean() < -.5 else None
            if hole and shape_of(p).intersection(hole).area > .1: p = {**p, **extruded(shape_of(p).difference(hole), p["v"][:, 2].min(), p["v"][:, 2].max())}
            out.append(p)
        rise = FLOORS["west"][0] - FLOORS["east"][0]
        for p in rails:
            v = np.c_[place(p["v"]), p["v"][:, 2] + rise]
            t = p["t"] if p["level"] < 4 else np.array([q for q in p["t"] if not rooms.contains(Point(v[q].mean(0)[:2]))])
            out.append({**p, "v": v, "t": t, "yaw": p["yaw"] + a})
        parts = out
    return parts


CORNERS = np.array([[x, y, z] for x in (0, 1) for y in (0, 1) for z in (0, 1)])
def stand_ins(furniture, source):
    """Each piece of furniture as the box around it, so that it goes through the same joining as the building."""
    types, items = furniture
    size = {k: (np.min([v.min(0) for _, v, _ in ps], 0) - .005, np.max([v.max(0) for _, v, _ in ps], 0) + .005) for k, ps in types.items() if ps}
    out = []
    for i in items:
        if i["type"] not in size: continue
        lo, hi = size[i["type"]]
        local = lo + CORNERS * (hi - lo)
        v = local @ i["m"][:3, :3].T + i["m"][:3, 3]
        if within_site(v): out.append(dict(id=5 * 10 ** 8 + i["id"], cls="mueble " + i["name"].split(":")[0], name=i["name"], mat=None, yaw=0.,
                                               v=v, t=BOX8, kind="mueble", piece=(source, i["type"]), local=local))
    return out


def placement(p, v=None):
    """Where a stand-in ended up, as the 3x4 placement of its piece."""
    return np.linalg.lstsq(np.c_[p["local"], np.ones(8)], p["v"] if v is None else v, rcond=None)[0].T


def main(main_ifc, ground_ifc, main_furniture, ground_furniture, target):
    load = lambda f: pickle.load(open(f, "rb"))
    assemble(building(main_ifc), building(ground_ifc), load(main_furniture), load(ground_furniture), target)


def assemble(main_parts, ground_parts, main_furniture, ground_furniture, target):
    parts = grounded(with_ground(main_parts + stand_ins(main_furniture, "main"), ground_parts + stand_ins(ground_furniture, "ground")))
    boxes = collections.defaultdict(list)
    for p in parts: boxes[p["id"]].append(p)
    items = []
    for ps in boxes.values():
        lo = np.min([p["v"].min(0) for p in ps], 0)
        hi = np.max([p["v"].max(0) for p in ps], 0)
        items.append(dict(ps=ps, lo=lo, hi=hi, mid=(lo + hi) / 2, cls=ps[0]["cls"], name=ps[0]["name"], size=hi - lo))

    plan = lambda i: MultiPoint(np.vstack([p["v"][:, :2] for p in i["ps"]])).convex_hull
    # Each duplex has its own upper slab (about 7.6 x 9.8 m), which also says where its second storey starts.
    duplex = [(plan(i).buffer(.25), i["hi"][2]) for i in items
              if i["cls"] == "IfcSlab" and "LOSA" in i["name"] and 7 < i["size"][0] < 8.4 and 9.4 < i["size"][1] < 10.2]

    for i in items:
        x, y, z = i["mid"]
        at, side = Point(x, y), "west" if x < -.5 else "east"
        i["unit"] = next((u for u in duplex if u[0].contains(at) and i["hi"][2] < u[1] + 3.8), None)
        reach = i["hi"][2] + .05 if i["cls"] == "IfcSlab" else z
        floors = (i["unit"][1], 99, 99) if i["unit"] else FLOORS[side]
        i["level"] = 1 + sum(reach >= h for h in floors)
        i["side"] = side

    # The other dwellings are clusters of short partition walls on one level.
    clusters = []
    for side in FLOORS:
        for level in (1, 2, 4):
            walls = [box(*i["lo"][:2], *i["hi"][:2]).buffer(.3) for i in items if i["cls"] == "IfcWall" and not i["unit"]
                     and (i["side"], i["level"]) == (side, level) and max(i["size"][:2]) < 10.2
                     and min(math.dist(i["mid"][:2], s) for s in SHAFTS) > 2]
            if not walls: continue
            blob = unary_union(walls)
            for g in getattr(blob, "geoms", [blob]):
                if g.convex_hull.area > 25: clusters.append((side, level, g.convex_hull))

    for i in items:
        at, tags = Point(*i["mid"][:2]), []
        if i["cls"] == "IfcWall" and min(math.dist(i["mid"][:2], s) for s in SHAFTS) < 2:
            tags = ["elevadores", "muros_RF120"]
        elif i["unit"]: tags = ["zona_vivienda_A"]
        elif "ESCALONES  EXTERIOR" in i["name"] and i["size"][1] < 30 or "BOCINA" in i["name"]: tags = ["control_acceso"]
        elif "COWORKING" in i["name"] or "ESCALONES JUEGOS" in i["name"] or "Neón" in i["name"]:
            tags = ["zona_amenidades" if i["mid"][1] < 15 else "zona_comunes"]
        elif max(i["size"][:2]) < 11 and any((i["side"], i["level"]) == c[:2] and c[2].contains(at) for c in clusters):
            tags = ["zona_vivienda_B" if i["level"] == 4 else "zona_vivienda_C"]
        if tags and tags[0].startswith("zona_vivienda") and i["cls"] == "IfcWall": tags.append("muros_RF60")
        if i["cls"].startswith("IfcStair") or "Escalera" in i["name"]: tags.append("nucleo_escaleras")
        for p in i["ps"]: p.update(level=i["level"], tags=tags)

    pieces = [p for p in parts if p["kind"] == "mueble"]
    parts = [p for p in parts if p["kind"] != "mueble"]
    sets = collections.defaultdict(list)
    for p in pieces: sets[str(int(p["level"]))].append((p["piece"], placement(p)))

    modules = {}
    for name, (x, y, turn, (u0, v0, u1, v1), storeys, floor) in DWELLINGS.items():
        c, s = math.cos(turn), math.sin(turn)
        u, w = (c, s, 0), (-s, c, 0)
        cu, cw = x * c + y * s, -x * s + y * c
        walls = []
        for p in parts:
            edge = .2 if p["cls"] == "IfcWall" else 0      # outer walls have several layers: cut halfway, two faces coincide
            for axis, z, above in ((u, cu + u0 - edge, True), (u, cu + u1 + edge, False), (w, cw + v0 - edge, True), (w, cw + v1 + edge, False),
                                   ((0, 0, 1), floor - .4, True), ((0, 0, 1), floor + 3.5 * storeys - .3, False)):
                p = p and clipped(p, z, above, axis)
            if p: walls.append({k: p[k] for k in ("cls", "name", "kind", "yaw", "v", "t")})
        inside = lambda q: u0 < q @ u - cu < u1 and v0 < q @ w - cw < v1 and floor - .3 < q[2] < floor + 3.5 * storeys - .3
        own = [p for p in pieces if inside(p["v"].mean(0))]
        # The upper storey of a duplex is set down beside the lower one, over the garden side.
        beside = np.array([*(np.array(u[:2]) * (u0 - u1 - 1.2)), -3.3])
        modules[name] = dict(parts=walls, floor=floor, storeys=storeys, beside=beside,
                             corners=[(cu + a) * np.array(u[:2]) + (cw + b) * np.array(w[:2]) for a, b in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))])
        for p in own:
            up = storeys == 2 and p["v"][:, 2].mean() > floor + 3.3
            if p["v"][:, 2].min() > floor + 3.5 * up + 1.25: continue      # hangs on a wall higher than the cut: it would float
            sets[name].append((p["piece"], placement(p, p["v"] + (beside if up else 0))))
        print(name, "pieces", len(walls), "furniture", len(own))
        assert walls and own, name + " is empty"

    # The real roof slabs go apart: the site lifts them to show a floor.
    over = lambda z, p: z - ROOFS["west" if p["v"][:, 0].mean() < -.5 else "east"]
    top = lambda p: p["cls"] == "IfcSlab" and abs(over(p["v"][:, 2].max(), p)) < .1
    # The round stairs are drawn a few steps past the roof.
    parts = [p for p in parts if over(p["v"][:, 2].min(), p) < -.2 or p["cls"] in ("IfcSlab", "IfcWall", "IfcCovering", "IfcBeam")]
    roofs = [dict(v=p["v"], t=p["t"]) for p in parts if top(p)]
    assert roofs, "no roof slab at ROOFS"
    parts = stairwells(courtyard([p for p in parts if not top(p)], roofs))
    pickle.dump(dict(parts=[{k: p[k] for k in ("cls", "name", "kind", "mat", "yaw", "v", "t", "level", "tags")} for p in parts],
                     modules=modules, roofs=roofs, footing=footing(parts), sets=dict(sets),
                     names={(k, i["type"]): i["name"] for k, f in (("main", main_furniture), ("ground", ground_furniture)) for i in f[1]},
                     types={("main", k): v for k, v in main_furniture[0].items()} | {("ground", k): v for k, v in ground_furniture[0].items()}), open(target, "wb"), protocol=4)
    print("duplex units", len(duplex), "clusters", [(c[0], c[1], round(c[2].area)) for c in clusters])
    print(collections.Counter((p["level"], *p["tags"]) for p in parts))
    print("furniture", {k: len(v) for k, v in sets.items()})


if __name__ == "__main__":
    main(*sys.argv[1:])

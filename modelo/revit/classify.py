"""Step 1 (IfcOpenShell). Reads the two Revit IFC exports and writes parts.pkl: triangles in the
site frame's plan (Revit axes), labelled with the scene names the website looks up.

python classify.py edificio-avance.ifc edificio-completo.ifc parts.pkl
"""
import collections, math, multiprocessing, pickle, re, sys

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element as ue
import ifcopenshell.util.placement as up
import numpy as np
from shapely.geometry import MultiPoint, Point, box
from shapely.ops import unary_union

# Floor tops (m) of levels 2, 3 and 4 in each block, from the Revit levels; the blocks are split at x = -0.5.
FLOORS = {"west": (3.5, 7.0, 10.5), "east": (1.7, 5.2, 8.7)}
ROOFS = {"west": 14.0, "east": 12.2}
# Lift shafts of the east block, read off the plan. Revit has no lift elements yet.
SHAFTS = [(24.1, 24.9), (20.7, -24.5)]
# Furnished units shown on their own: plan box (x0, y0, x1, y1) and height range in the complete export.
MODULES = {
    "prototipo_3": (102.5, -31, 112, -19.5, -4.5, 4),
    "prototipo_4": (78.5, -19.5, 86, -8.5, -1, 4),
    "prototipo_5": (76, -48, 86, -35.5, -1, 4),
    "prototipo_7": (69, 30.5, 78, 43, 1, 6),
    "prototipo_6": (30.3, 27.0, 35.1, 35.6, 1.5, 4.9),
    "prototipo_8": (33.2, -1.0, 41.9, 3.4, 1.5, 4.9),
}
SKIP = ("IfcOpeningElement", "IfcDistributionPort", "IfcSpace", "IfcGeographicElement")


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


def main(main_ifc, full_ifc, target):
    parts = [p for p in read(main_ifc, lambda e, p: p[0] < 46) if p["v"][:, 0].max() < 46]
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
        elif "COWORKING" in i["name"] or "ESCALONES JUEGOS" in i["name"] or i["cls"] == "IfcFurniture" or "Neón" in i["name"]:
            tags = ["zona_amenidades" if i["mid"][1] < 15 else "zona_comunes"]
        elif max(i["size"][:2]) < 11 and any((i["side"], i["level"]) == c[:2] and c[2].contains(at) for c in clusters):
            tags = ["zona_vivienda_B" if i["level"] == 4 else "zona_vivienda_C"]
        if tags and tags[0].startswith("zona_vivienda") and i["cls"] == "IfcWall": tags.append("muros_RF60")
        if i["cls"].startswith("IfcStair") or "Escalera" in i["name"]: tags.append("nucleo_escaleras")
        for p in i["ps"]: p.update(level=i["level"], tags=tags)

    modules = {}
    inside = lambda q, b: b[0] < q[0] < b[2] and b[1] < q[1] < b[3] and b[4] < q[2] < b[5]
    near = lambda q: any(inside(q, (b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2, b[4] - 1, b[5] + 1)) for b in MODULES.values())
    loose = read(full_ifc, lambda e, p: near(p) and "Rug" not in (e.Name or ""))
    for name, b in MODULES.items():
        modules[name] = [p for p in loose if inside((p["v"].min(0) + p["v"].max(0)) / 2, b)]

    plates = {side: next(i for i in sorted(items, key=lambda i: -i["hi"][2]) if i["cls"] == "IfcSlab"
                         and i["side"] == side and i["size"][1] > 90) for side in FLOORS}
    roofs = [dict(v=p["v"] + [0, 0, ROOFS[s] - i["hi"][2]], t=p["t"]) for s, i in plates.items() for p in i["ps"]]
    pickle.dump(dict(parts=[{k: p[k] for k in ("cls", "name", "kind", "mat", "yaw", "v", "t", "level", "tags")} for p in parts],
                     modules=modules, roofs=roofs), open(target, "wb"), protocol=4)
    print("duplex units", len(duplex), "clusters", [(c[0], c[1], round(c[2].area)) for c in clusters])
    print(collections.Counter((p["level"], *p["tags"]) for p in parts))
    print({k: (len(m), sum(len(p["t"]) for p in m)) for k, m in modules.items()})


if __name__ == "__main__":
    main(*sys.argv[1:])

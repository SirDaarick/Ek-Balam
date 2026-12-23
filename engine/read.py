"""Reads the formats Blender cannot open and writes them as plain triangles for engine/blender/convert.py.

python read.py model.ifc|model.dxf output.pkl [wall-height] [metres-per-unit, for DXF]

- IFC (Revit, ArchiCAD): every product with its material; storeys, rooms and doors come with their names.
- DXF (AutoCAD): solids drawn as faces or meshes stay as they are. In a flat plan, closed outlines and double lines of the wall layers
  are raised to `wall-height` (2.7 m), over a floor slab.
Output: {parts: [{name, tone, rgb, kind, v, t}], levels: [[name, z]], rooms: [[name, x0, y0, x1, y1, z]]}, metres, Z up.
"""
import multiprocessing
import os
import pickle
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "blender"))
from names import DOOR, SLIDES, finish_of, plain  # noqa: E402

HIDDEN = {"IfcOpeningElement", "IfcVirtualElement", "IfcGrid", "IfcAnnotation", "IfcDistributionPort"}


def read_ifc(path):
    import ifcopenshell
    import ifcopenshell.geom
    import ifcopenshell.util.placement as placement
    import ifcopenshell.util.unit as unit
    model = ifcopenshell.open(path)
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    settings.set("weld-vertices", True)
    parts, rooms = [], []
    run = ifcopenshell.geom.iterator(settings, model, multiprocessing.cpu_count())
    if not run.initialize(): sys.exit("The IFC holds no geometry: export it again from a 3D view.")
    while True:
        shape = run.get()
        item, mesh = model.by_id(shape.id), shape.geometry
        cls, v, t = item.is_a(), np.array(mesh.verts, float).reshape(-1, 3), np.array(mesh.faces, int).reshape(-1, 3)
        if cls == "IfcSpace" and len(v):
            (x0, y0, z), (x1, y1, _) = v.min(0), v.max(0)
            rooms.append([item.LongName or item.Name or "Espacio", x0, y0, x1, y1, z])
        elif cls not in HIDDEN and len(t):
            which = np.array(mesh.material_ids, int) if len(mesh.material_ids) else np.full(len(t), -1)
            name = item.Name or cls
            kind = "door" if cls == "IfcDoor" else "site" if cls in ("IfcSite", "IfcGeographicElement") else "fixed" if cls in ("IfcWall", "IfcWallStandardCase", "IfcSlab", "IfcRoof", "IfcCovering", "IfcStair", "IfcStairFlight", "IfcColumn") else "piece"
            for i in np.unique(which):
                style = mesh.materials[i] if i >= 0 else None
                rgb = None
                if style is not None:
                    c = style.diffuse
                    rgb = tuple(float(x) ** 2.2 for x in ((c.r(), c.g(), c.b()) if callable(getattr(c, "r", None)) else c.components if hasattr(c, "components") else c))
                clear = style is not None and getattr(style, "transparency", 0) > .3     # NaN when the file gives none
                parts.append({"name": name, "kind": kind, "slides": bool(SLIDES.search(plain(name))), "rgb": rgb, "v": v, "t": t[which == i],
                              "tone": "vidrio" if clear else finish_of(style.name if style is not None else "", name, cls)})
        if not run.next(): break
    scale = unit.calculate_unit_scale(model)
    levels = sorted(([s.Name or "Nivel", float(placement.get_storey_elevation(s)) * scale] for s in model.by_type("IfcBuildingStorey")), key=lambda q: q[1])
    return parts, levels, rooms


def raised(rings, z, height):
    """Solids over closed outlines (shapely polygons)."""
    from shapely import constrained_delaunay_triangles
    from shapely.geometry.polygon import orient
    v, t = [], []
    for poly in rings:
        poly = orient(poly)
        for tri in constrained_delaunay_triangles(poly).geoms:
            corners = list(orient(tri).exterior.coords)[:3]
            for at, order in ((z + height, (0, 1, 2)), (z, (0, 2, 1))):
                t.append([len(v) + i for i in order]); v.extend((x, y, at) for x, y, *_ in corners)
        for ring in (poly.exterior, *poly.interiors):
            for (ax, ay, *_), (bx, by, *_) in zip(ring.coords, ring.coords[1:]):
                n = len(v); v += [(ax, ay, z), (bx, by, z), (bx, by, z + height), (ax, ay, z + height)]; t += [[n, n + 1, n + 2], [n, n + 2, n + 3]]
    return np.array(v, float).reshape(-1, 3), np.array(t, int).reshape(-1, 3)


def read_dxf(path, height, scale=None):
    import ezdxf
    from ezdxf import path as paths
    from ezdxf.colors import aci2rgb
    from ezdxf.disassemble import recursive_decompose
    from shapely.geometry import LineString, Polygon
    from shapely.ops import polygonize, unary_union
    doc = ezdxf.readfile(path)
    faces, lines, solids = {}, {}, 0
    for e in recursive_decompose(doc.modelspace()):
        kind, layer = e.dxftype(), e.dxf.layer
        if kind == "3DFACE":
            p = [tuple(q) for q in e.wcs_vertices()]
            faces.setdefault(layer, []).extend([p[:3]] + ([[p[0], p[2], p[3]]] if len(p) == 4 and p[3] != p[2] else []))
        elif kind in ("MESH", "POLYLINE") and (kind == "MESH" or e.is_poly_face_mesh or e.is_polygon_mesh):
            from ezdxf.render import MeshBuilder
            mesh = MeshBuilder.from_polyface(e) if kind == "POLYLINE" else MeshBuilder()
            if kind == "MESH": mesh.vertices, mesh.faces = list(e.vertices), [tuple(f) for f in e.faces]
            for f in mesh.faces:
                p = [tuple(mesh.vertices[i]) for i in f]
                faces.setdefault(layer, []).extend([p[0], p[i], p[i + 1]] for i in range(1, len(p) - 1))
        elif kind in ("LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "SPLINE", "ELLIPSE"):
            p = paths.make_path(e)
            if len(p): lines.setdefault(layer, []).append(p)
        elif kind in ("3DSOLID", "BODY", "SURFACE", "REGION"): solids += 1
    if solids and not faces: sys.exit(f"{solids} ACIS solids cannot be read from a DXF. In AutoCAD run FBXEXPORT (or CONVTOMESH) and use that file.")
    everything = np.array([(q[0], q[1]) for group in (*faces.values(), *([p.control_vertices() for p in group] for group in lines.values())) for p in group for q in p])
    if not len(everything): sys.exit("The drawing holds nothing in model space.")
    size = np.ptp(everything, 0).max()
    # The units of the header count only when they give the size of a building; else metres when that makes sense, or millimetres.
    said = {1: .0254, 2: .3048, 4: .001, 5: .01, 6: 1}.get(doc.header.get("$INSUNITS", 0), 0)
    scale = scale or (said if 1 < size * said < 1500 else 1 if size < 1500 else .001)
    print("SCALE", scale, "metres per unit (change it with --scale)")
    lines = {layer: [[(q.x, q.y) for q in p.flattening(.01 / scale)] for p in group] for layer, group in lines.items()}
    def colour(layer):
        aci = abs(doc.layers.get(layer).color) if doc.layers.has_entry(layer) else 7
        return None if aci in (0, 7, 256) else tuple((c / 255) ** 2.2 for c in aci2rgb(aci))
    parts = []
    for layer, group in faces.items():
        v = np.array(group, float).reshape(-1, 3) * scale
        parts.append({"name": layer, "kind": "door" if DOOR.search(plain(layer)) else "piece", "slides": False, "rgb": colour(layer), "tone": finish_of("", layer), "v": v, "t": np.arange(len(v)).reshape(-1, 3)})
    if not faces:
        walls = {layer: group for layer, group in lines.items() if finish_of("", layer) in ("muro", "ladrillo", "concreto")}
        if not walls: sys.exit("No wall layer was found. Name it with 'muro' or 'wall'. Layers: " + ", ".join(sorted(lines)))
        for layer, group in walls.items():
            cells = polygonize(unary_union([LineString([(x * scale, y * scale) for x, y in p]) for p in group]))
            # Between the two lines of a wall there is little room; the cells left over are the rooms themselves.
            thin = [c for c in cells if c.area > .01 and 2 * c.area / c.length < .6]
            if thin: parts.append({"name": layer, "kind": "fixed", "slides": False, "rgb": None, "tone": finish_of("", layer), **dict(zip("vt", raised(thin, 0, height)))})
        if not parts: sys.exit("The wall layers hold no closed outline up to 0.6 m wide.")
        glass = [c for layer, group in lines.items() if finish_of("", layer) == "vidrio" or "ventana" in plain(layer) or "window" in plain(layer) for c in (LineString([(x * scale, y * scale) for x, y in p]).buffer(.02, cap_style="flat") for p in group)]
        if glass: parts.append({"name": "ventanas", "kind": "piece", "slides": False, "rgb": None, "tone": "vidrio", **dict(zip("vt", raised([g for g in getattr(unary_union(glass), "geoms", [unary_union(glass)])], .9, height - 1.2)))})
        around = unary_union([Polygon(p["v"][tri][:, :2]).buffer(.01) for p in parts if p["kind"] == "fixed" for tri in p["t"] if np.ptp(p["v"][tri][:, 2]) < 1e-6]).convex_hull
        parts.append({"name": "losa", "kind": "fixed", "slides": False, "rgb": None, "tone": "piso", **dict(zip("vt", raised([around.buffer(.15)], -.2, .2)))})
    return parts, [], []


if __name__ == "__main__":
    source, target = sys.argv[1:3]
    parts, levels, rooms = read_ifc(source) if source.lower().endswith(".ifc") else read_dxf(source, *map(float, sys.argv[3:]))
    with open(target, "wb") as out: pickle.dump({"parts": parts, "levels": levels, "rooms": rooms}, out)
    print(f"READ {len(parts)} parts, {sum(len(p['t']) for p in parts)} triangles, {len(levels)} levels, {len(rooms)} rooms")

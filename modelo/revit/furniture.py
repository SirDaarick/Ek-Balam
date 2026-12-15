"""Step 1. Reads the furniture of one Revit IFC export: every family once, in full detail, and where each copy stands.

python furniture.py export.ifc furniture.pkl
"""
import multiprocessing, pickle, re, sys

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.placement as up
import numpy as np

from classify import kind, movable


def furnish(path):
    """types: {key: [(kind, v, t)]} in each family's own axes; items: one dict per copy with its 4x4 placement."""
    f = ifcopenshell.open(path)
    style = {r.id(): s.Name for s in f.by_type("IfcSurfaceStyle") for r in s.Styles or ()}
    at = lambda e: up.get_local_placement(e.ObjectPlacement)[0, 3]
    els = [e for e in f.by_type("IfcElement") if e.ObjectPlacement and movable(e.is_a(), e.Name or "") and abs(at(e)) < 46]
    s = ifcopenshell.geom.settings()
    s.set("weld-vertices", True)
    it, types, items = ifcopenshell.geom.iterator(s, f, multiprocessing.cpu_count(), include=els), {}, []
    ok = it.initialize()
    while ok:
        shape = it.get()
        e, g = f.by_id(shape.id), shape.geometry
        if g.id not in types:
            v, t, ids, out = np.array(g.verts).reshape(-1, 3), np.array(g.faces).reshape(-1, 3), np.array(g.material_ids), []
            for k in set(ids.tolist()):
                number = re.search(r"(\d+)$", g.materials[k].name) if k >= 0 else None
                mat = style.get(int(number[1]), g.materials[k].name) if number else None
                u, inv = np.unique(t[ids == k], return_inverse=True)
                out.append((kind(e.is_a(), e.Name or "", mat), v[u], inv.reshape(-1, 3)))
            types[g.id] = out
        m = np.array(shape.transformation.matrix).reshape(4, 4).T
        items.append(dict(id=e.id(), cls=e.is_a(), name=e.Name or "", type=g.id, m=m))
        ok = it.next()
    return types, items


if __name__ == "__main__":
    types, items = furnish(sys.argv[1])
    pickle.dump((types, items), open(sys.argv[2], "wb"), protocol=4)
    print(len(types), "families", sum(len(t) for ps in types.values() for _, _, t in ps), "triangles,", len(items), "pieces", flush=True)
    print("sample", items[0]["name"], items[0]["m"].round(2).tolist())

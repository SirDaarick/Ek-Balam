"""Blender helpers shared by every project: hidden faces, light UVs, baked indirect light and glTF export.

The browser never computes indirect light. Cycles does it once here, in one of two forms:
- `bake_map`: big flat surfaces (walls, floors, ceilings) share one image. Its UVs are the mesh's only UV set; finishes are mapped in metres by
  the site's shader, so they need none.
- `bake_points`: everything small keeps its light per vertex.
A value of 1 is a white surface under the open sky; stored values are halved, so 2 is the brightest one.
"""
import math, os, sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import grain

SKY = (.93, .97, 1.0)


def use_gpu():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try: prefs.compute_device_type = kind
        except TypeError: continue
        prefs.get_devices()
        found = [d for d in prefs.devices if d.type == kind]
        if found:
            for d in prefs.devices: d.use = d.type == kind
            scene.cycles.device = "GPU"
            return print("BAKE ON", kind, found[0].name)
    print("BAKE ON CPU")


def new_object(name, v, t, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.asarray(v).tolist(), [], np.asarray(t).tolist())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def colour(name, rgb, emission=0):
    """A plain material; `emission` turns ceilings into the soft artificial light of the rooms."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    if emission:
        shader.inputs["Emission Color"].default_value = (1, .94, .85, 1)
        shader.inputs["Emission Strength"].default_value = emission
    return mat


def normals(v, t):
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    size = np.linalg.norm(n, axis=1)
    return n / np.maximum(size, 1e-12)[:, None], size / 2


def visible(v, t, gap=.06, inside=.5):
    """Faces pressed against another face, or buried in another solid, are never seen: they only waste light map and triangles."""
    tree, (n, area) = BVHTree.FromPolygons(v.tolist(), t.tolist()), normals(v, t)
    keep = area > 1e-6
    weights = np.array([[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [4, 4, 1], [1, 4, 4], [4, 1, 4]], float)
    weights /= weights.sum(1, keepdims=True)
    for k in np.flatnonzero(keep):
        way, corners = Vector(n[k]), v[t[k]]
        def seen(p):
            _, facing, _, far = tree.ray_cast(Vector(p + n[k] * 1e-4), way, inside)
            return facing is None or (far > gap and facing.dot(way) < 0)     # leaving through a back face: the point is inside a solid
        keep[k] = any(seen(p) for p in weights @ corners)
    return keep


def flat_faces(v, t):
    """For each triangle, the number of the flat face it belongs to and how wide that face is (area over length)."""
    n, area = normals(v, t)
    parent, edges = list(range(len(t))), {}
    def find(i):
        while parent[i] != i: parent[i] = i = parent[parent[i]]
        return i
    for k, (a, b, c) in enumerate(t.tolist()):
        for edge in ((a, b), (b, c), (c, a)):
            others = edges.setdefault((min(edge), max(edge)), [])
            for other in others:
                if n[k] @ n[other] > .999: parent[find(k)] = find(other)
            others.append(k)
    face = np.unique([find(k) for k in range(len(t))], return_inverse=True)[1]
    low = np.full((face.max() + 1, 3), np.inf)
    high = -low
    np.minimum.at(low, np.repeat(face, 3), v[t].reshape(-1, 3))
    np.maximum.at(high, np.repeat(face, 3), v[t].reshape(-1, 3))
    return face, (np.bincount(face, area) / np.maximum(np.linalg.norm(high - low, axis=1), 1e-9))[face]


def unwrap(ob, size, margin=2):
    """One island per flat face, all with the same texels per metre."""
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(30), margin_method="FRACTION", island_margin=margin / size, area_weight=0)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(ob.data.loops) * 2, np.float32)
    ob.data.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 3, 2)
    used = np.abs(np.cross(uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0])).sum() / 2
    area = normals(*arrays(ob))[1].sum()
    print(f"UNWRAP {ob.name}: {area:.0f} m2, {used:.0%} of the image, {math.sqrt(area / used) / size * 100:.1f} cm per texel")


def arrays(ob):
    me = ob.data
    v, t = np.empty(len(me.vertices) * 3), np.empty(len(me.polygons) * 3, int)
    me.vertices.foreach_get("co", v)
    me.loops.foreach_get("vertex_index", t)
    return v.reshape(-1, 3), t.reshape(-1, 3)


def decimated(v, t, limit):
    """About `limit` triangles: first the flat faces are redrawn with fewer, which changes nothing, then edges collapse."""
    if len(t) <= limit: return v, t
    ob, low, high = new_object("tmp", v, t), v.min(0) - .01, v.max(0) + .01
    flat = ob.modifiers.new("flat", "DECIMATE")
    flat.decimate_type, flat.angle_limit = "DISSOLVE", math.radians(3)
    split = ob.modifiers.new("split", "TRIANGULATE")
    less = ob.modifiers.new("less", "DECIMATE")
    def result():
        me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        me.calc_loop_triangles()
        v2, t2 = np.empty(len(me.vertices) * 3), np.empty(len(me.loop_triangles) * 3, int)
        me.vertices.foreach_get("co", v2)
        me.loop_triangles.foreach_get("vertices", t2)
        return v2.reshape(-1, 3), t2.reshape(-1, 3)
    v2, t2 = result()
    first = len(t2)
    # Collapsing thin pieces sometimes throws a vertex far away: keep more triangles until none leaves the piece.
    while first > limit:
        less.ratio = limit / first
        v2, t2 = result()
        if len(t2) and (v2 > low).all() and (v2 < high).all(): break
        limit *= 2
        if limit >= first:
            less.ratio = 1
            v2, t2 = result()
            break
    bpy.data.objects.remove(ob)
    return v2, t2


def daylight(sun=None):
    """The even sky and, for its bounce only, the sun: (direction towards it, strength)."""
    world = bpy.context.scene.world = bpy.context.scene.world or bpy.data.worlds.new("sky")
    world.use_nodes = True
    back = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    back.inputs[0].default_value, back.inputs[1].default_value = (*SKY, 1), 1
    if sun:
        lamp = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        lamp.data.energy, lamp.data.angle = sun[1], .02
        lamp.rotation_euler = Vector(sun[0]).to_track_quat("Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(lamp)
        return lamp


def bake(ob, target, samples, sun):
    """Sky and lamps in full, then what the sun's light adds after its first bounce; the direct sun stays live on the site."""
    scene = bpy.context.scene
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    scene.cycles.samples, scene.cycles.use_denoising = samples, target == "IMAGE_TEXTURES"
    scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 6
    scene.cycles.sample_clamp_indirect = 4
    lamp, back = bpy.data.objects.get("sun"), next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    for only_sun in (False, True) if lamp and sun else (False,):
        if lamp: lamp.hide_render = not only_sun
        back.inputs[1].default_value = 0 if only_sun else 1
        glow = [(n.inputs["Emission Strength"], n.inputs["Emission Strength"].default_value) for m in bpy.data.materials if m.use_nodes for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED" and n.inputs["Emission Strength"].default_value]
        if only_sun:
            for socket, _ in glow: socket.default_value = 0
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"} if only_sun else {"DIRECT", "INDIRECT"}, target=target, margin=4, use_clear=True)
        for socket, value in glow: socket.default_value = value
        yield
    back.inputs[1].default_value = 1


def bake_map(ob, path, size, samples=192, sun=True, quality=86, smooth=True):
    image = bpy.data.images.new("light", size, size, float_buffer=True, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    spots = []
    for slot in ob.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        nodes.active = node
        spots.append((nodes, node))
    total = np.zeros(size * size * 4, np.float32)
    for _ in bake(ob, "IMAGE_TEXTURES", samples, sun):
        part = np.empty_like(total)
        image.pixels.foreach_get(part)
        total += part
    for nodes, node in spots: nodes.remove(node)
    bpy.data.images.remove(image)
    save(total.reshape(size, size, 4)[:, :, :3], path, quality, smooth)


def save(light, path, quality=86, smooth=False):
    size = light.shape
    x = np.clip(light / 2, 0, 1)
    out = np.ones((size[0], size[1], 4), np.float32)
    out[:, :, :3] = np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
    if smooth: out[:, :, :3] = grain.clean(out[:, :, :3])
    image = bpy.data.images.new("out", size[1], size[0], alpha=False)
    image.pixels.foreach_set(out.ravel())
    settings = bpy.context.scene.render.image_settings
    settings.file_format, settings.color_mode, settings.quality = "WEBP", "RGB", quality
    bpy.context.scene.view_settings.view_transform = "Standard"
    image.save_render(path)
    bpy.data.images.remove(image)
    print("LIGHT MAP", path, f"mean {light.mean():.2f}")


def bake_points(ob, samples=128, sun=True, floor=.0):
    """Light per vertex, as an (n, 3) array. A vertex buried in another piece takes the light of the rest of its own piece."""
    me = ob.data
    layer = me.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = layer
    total = np.zeros(len(me.vertices) * 4, np.float32)
    for _ in bake(ob, "VERTEX_COLORS", samples, sun):
        part = np.empty_like(total)
        me.color_attributes["light"].data.foreach_get("color", part)
        total += part
    me.color_attributes.remove(me.color_attributes["light"])
    light = np.maximum(total.reshape(-1, 4)[:, :3], floor)
    v, t = arrays(ob)
    piece = np.arange(len(v))
    while True:     # lowest vertex number reachable along the edges: one label per piece
        low = piece.copy()
        for a, b in ((0, 1), (1, 2), (2, 0)):
            np.minimum.at(low, t[:, a], piece[t[:, b]])
            np.minimum.at(low, t[:, b], piece[t[:, a]])
        low = low[low]
        if (low == piece).all(): break
        piece = low
    mean = np.stack([np.bincount(piece, light[:, k], len(v)) for k in range(3)], 1) / np.maximum(np.bincount(piece, minlength=len(v)), 1)[:, None]
    mean = mean[piece]
    return np.where(light.mean(1, keepdims=True) < .35 * mean.mean(1, keepdims=True), mean * .6, light * .7 + mean * .3)


def paint(me, light):
    """Stores the light of `bake_points` as the mesh's vertex colour."""
    layer = me.color_attributes.new("Color", "BYTE_COLOR", "POINT")
    me.color_attributes.active_color = layer
    rgba = np.ones((len(light), 4), np.float32)
    rgba[:, :3] = np.clip(light / 2, 0, 1)
    layer.data.foreach_set("color", rgba.ravel())


def smooth(me, degrees=35):
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.set_sharp_from_angle(angle=math.radians(degrees))


def export(path, position=16, **options):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_extras=True, export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7, export_draco_position_quantization=position, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=14, export_draco_color_quantization=8, **{"export_vertex_color": "ACTIVE", **options})

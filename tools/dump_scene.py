"""dump_scene.py — 探查 blend 结构：对象/面数/材质/贴图/动画，输出 JSON。

用法：
  blender -b venus.blend --python dump_scene.py -- out.json
"""
import bpy
import json
import sys

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_path = args[0] if args else "scene_dump.json"

dg = bpy.context.evaluated_depsgraph_get()


def fmt(v, n=4):
    try:
        return [round(float(x), n) for x in v]
    except TypeError:
        return round(float(v), n)


def mat_summary(mat):
    info = {"name": mat.name, "users": mat.users}
    if not getattr(mat, "use_nodes", False) or not mat.node_tree:
        info["nodes"] = 0
        return info
    tree = mat.node_tree
    types = {}
    for n in tree.nodes:
        types[n.bl_idname] = types.get(n.bl_idname, 0) + 1
    imgs = []
    for n in tree.nodes:
        if n.bl_idname == "ShaderNodeTexImage" and getattr(n, "image", None):
            im = n.image
            imgs.append({
                "image": im.name,
                "size": list(im.size),
                "channels": im.channels,
                "packed": bool(im.packed_file),
                "filepath": im.filepath,
                "mtime": str(im.filepath_raw),
            })
    info["nodes"] = len(tree.nodes)
    info["types"] = types
    info["images"] = imgs
    return info


def action_summary(act):
    if not act:
        return None
    try:
        fr = list(act.frame_range)
    except Exception:
        fr = None
    curves = 0
    try:
        for layer in act.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    curves += len(bag.fcurves)
    except Exception:
        try:
            curves = len(act.fcurves)
        except Exception:
            curves = -1
    return {"name": act.name, "frame_range": fr, "fcurves": curves}


objects = []
for o in bpy.data.objects:
    d = {
        "name": o.name,
        "type": o.type,
        "parent": o.parent.name if o.parent else None,
        "loc": fmt(o.location),
        "scale": fmt(o.scale),
        "hidden": o.hide_get(),
        "modifiers": [m.type for m in o.modifiers],
        "collections": [c.name for c in o.users_collection],
    }
    ad = o.animation_data
    if ad and ad.action:
        d["action"] = action_summary(ad.action)
    if o.type == "MESH":
        d["verts"] = len(o.data.vertices)
        d["polys"] = len(o.data.polygons)
        d["materials"] = [ms.material.name if ms.material else None for ms in o.material_slots]
        d["uv"] = [uv.name for uv in o.data.uv_layers]
        d["shapekeys"] = len(o.data.shape_keys.key_blocks) if o.data.shape_keys else 0
        d["tri_estimate"] = sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)
        try:
            eo = o.evaluated_get(dg)
            me = eo.to_mesh()
            d["eval_verts"] = len(me.vertices)
            d["eval_polys"] = len(me.polygons)
            eo.to_mesh_clear()
        except Exception as e:
            d["eval_polys"] = -1
            d["eval_error"] = str(e)[:120]
    if o.type == "CAMERA":
        d["lens"] = o.data.lens
        d["sensor_width"] = o.data.sensor_width
        d["cam_type"] = o.data.type
        d["clip"] = [o.data.clip_start, o.data.clip_end]
    if o.type == "LIGHT":
        d["light_type"] = o.data.type
        d["energy"] = o.data.energy
    objects.append(d)

images = []
for im in bpy.data.images:
    images.append({
        "name": im.name,
        "size": list(im.size),
        "channels": im.channels,
        "packed": bool(im.packed_file),
        "users": im.users,
        "filepath": im.filepath,
        "source": im.source,
    })

materials = [mat_summary(m) for m in bpy.data.materials]

scene = bpy.context.scene
scenes = []
for s in bpy.data.scenes:
    scenes.append({
        "name": s.name,
        "frames": [s.frame_start, s.frame_end],
        "fps": s.render.fps,
        "camera": s.camera.name if s.camera else None,
        "engine": s.render.engine,
        "resolution": [s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage],
    })

# 相机逐帧世界矩阵（用于滚动映射），只采 active scene 的相机
cam_samples = []
cam = scene.camera
if cam:
    step = max(1, int((scene.frame_end - scene.frame_start) / 96)) if scene.frame_end > scene.frame_start else 1
    f = scene.frame_start
    while f <= scene.frame_end:
        scene.frame_set(f)
        mw = cam.matrix_world
        cam_samples.append({
            "f": f,
            "loc": [round(v, 5) for v in mw.translation],
            "quat": [round(v, 5) for v in mw.to_quaternion()],
            "lens": round(cam.data.lens, 4),
        })
        f += step

payload = {
    "blender": bpy.app.version_string,
    "file": bpy.data.filepath,
    "scenes": scenes,
    "objects": objects,
    "materials": materials,
    "images": images,
    "counts": {
        "objects": len(bpy.data.objects),
        "meshes": len(bpy.data.meshes),
        "materials": len(bpy.data.materials),
        "images": len(bpy.data.images),
        "textures": len(bpy.data.textures),
        "actions": len(bpy.data.actions),
        "node_groups": len(bpy.data.node_groups),
    },
    "camera_samples": cam_samples,
}

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, ensure_ascii=False, indent=1)
print("[dump_scene] ->", out_path)
print("[dump_scene] objects=%d images=%d materials=%d" % (len(objects), len(images), len(materials)))

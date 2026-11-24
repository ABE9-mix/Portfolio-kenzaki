"""opt_export.py — 把扫描模型压到网页可用，并导出 glb（含相机动画）。

用法：
  blender --factory-startup -b venus.blend --python opt_export.py -- \
      --out-glb dist/venus.glb --out-tex dist/venus_diffuse.jpg \
      --ratio 0.032 --tex 2048 --no-cam-anim 0

流程：
  1. 清理孤儿数据
  2. 对 venus 加 Decimate(COLLAPSE) 并应用
  3. 贴图降采样并另存 JPEG
  4. 重设材质（Principled：base color 贴图 + roughness 常量）
  5. 只选 venus + 相机导出 glb（含相机 TRS 动画）
"""
import bpy
import sys
import os
import json
import time

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return default


out_glb = arg("--out-glb", "venus.glb")
out_tex = arg("--out-tex", "venus_diffuse.jpg")
ratio = float(arg("--ratio", "0.032"))
tex_size = int(arg("--tex", "2048"))
keep_ground = arg("--ground", "0") == "1"

t0 = time.time()
log = []


def say(msg):
    line = "[opt] %6.1fs  %s" % (time.time() - t0, msg)
    print(line, flush=True)
    log.append(line)


say("file=%s" % bpy.data.filepath)

# ---------- 1. 清理 ----------
bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
bpy.data.images.remove(bpy.data.images["Render Result"]) if "Render Result" in bpy.data.images else None
say("purged orphans")

# ---------- 2. 主网格 ----------
obj = bpy.data.objects.get("venus")
if obj is None:
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    obj = max(meshes, key=lambda o: len(o.data.polygons))
say("target mesh: %s  verts=%d polys=%d" % (obj.name, len(obj.data.vertices), len(obj.data.polygons)))

before_tris = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)

if ratio < 0.999:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new(name="WebDecimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    say("decimated -> verts=%d polys=%d" % (len(obj.data.vertices), len(obj.data.polygons)))

after_tris = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
say("tris %d -> %d (%.2f%%)" % (before_tris, after_tris, 100.0 * after_tris / max(1, before_tris)))

# 平滑着色 + 清理退化面
try:
    bpy.ops.object.shade_smooth()
except Exception as e:
    say("shade_smooth failed: %s" % e)

try:
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.dissolve_degenerate(threshold=0.0001)
    bpy.ops.object.mode_set(mode="OBJECT")
    say("dissolved degenerate")
except Exception as e:
    try:
        bpy.ops.object.mode_set(mode="OBJECT")
    except Exception:
        pass
    say("degenerate cleanup skipped: %s" % e)

# ---------- 3. 贴图 ----------
img = None
for im in bpy.data.images:
    if im.size[0] >= 1024 and im.source == "FILE":
        img = im
        break

if img:
    say("texture: %s %dx%d packed=%s" % (img.name, img.size[0], img.size[1], bool(img.packed_file)))
    if max(img.size) > tex_size:
        img.scale(tex_size, tex_size)
        say("resized -> %dx%d" % (img.size[0], img.size[1]))
    os.makedirs(os.path.dirname(os.path.abspath(out_tex)), exist_ok=True)
    img.filepath_raw = os.path.abspath(out_tex)
    img.file_format = "JPEG"
    try:
        img.save(quality=88)
    except TypeError:
        img.save()
    size_kb = os.path.getsize(out_tex) / 1024.0 if os.path.exists(out_tex) else -1
    say("saved texture %.0f KB" % size_kb)
else:
    say("no usable texture found")

# ---------- 4. 材质 ----------
mat = obj.data.materials[0] if obj.data.materials else None
if mat and mat.node_tree:
    for n in mat.node_tree.nodes:
        if n.bl_idname == "ShaderNodeBsdfPrincipled":
            n.inputs["Roughness"].default_value = 0.62
            n.inputs["Metallic"].default_value = 0.0
            if "Specular IOR Level" in n.inputs:
                n.inputs["Specular IOR Level"].default_value = 0.28
            say("material tuned: %s" % mat.name)

# ---------- 5. 导出 ----------
os.makedirs(os.path.dirname(os.path.abspath(out_glb)), exist_ok=True)

for o in bpy.data.objects:
    o.select_set(False)

obj.select_set(True)
cam = bpy.data.objects.get("摄像机") or next((o for o in bpy.data.objects if o.type == "CAMERA"), None)
if cam:
    cam.select_set(True)
if keep_ground:
    g = bpy.data.objects.get("平面")
    if g:
        g.select_set(True)

bpy.context.view_layer.objects.active = obj

kwargs = dict(
    filepath=os.path.abspath(out_glb),
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_cameras=True,
    export_lights=False,
    export_animations=True,
    export_frame_range=False,
    export_anim_single_armature=False,
    export_optimize_animation_size=True,
    export_image_format="AUTO",
)

# 不同版本参数名有差异，逐个剔除不支持的
while True:
    try:
        bpy.ops.export_scene.gltf(**kwargs)
        break
    except TypeError as e:
        msg = str(e)
        bad = None
        for k in list(kwargs.keys()):
            if k in msg and k not in ("filepath", "export_format", "use_selection"):
                bad = k
                break
        if bad is None:
            say("export failed: %s" % msg[:300])
            raise
        say("drop unsupported arg: %s" % bad)
        kwargs.pop(bad)

sz = os.path.getsize(out_glb) / 1024.0 / 1024.0 if os.path.exists(out_glb) else -1
say("exported %s  %.2f MB" % (out_glb, sz))

report = {
    "tris_before": before_tris,
    "tris_after": after_tris,
    "verts_after": len(obj.data.vertices),
    "glb_mb": round(sz, 3),
    "tex": out_tex,
    "ratio": ratio,
    "log": log,
}
with open(os.path.join(os.path.dirname(os.path.abspath(out_glb)), "opt_report.json"), "w", encoding="utf-8") as f:
    json.dump(report, f, ensure_ascii=False, indent=1)
say("done")

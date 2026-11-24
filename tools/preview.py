"""preview.py — 用 EEVEE 快速渲染 3 帧（动画首/中/尾），确认模型与构图。

用法：
  blender --factory-startup -b venus.blend --python preview.py -- outdir
"""
import bpy
import os
import sys

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
outdir = os.path.abspath(args[0] if args else "preview")
os.makedirs(outdir, exist_ok=True)

scene = bpy.context.scene
for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH"):
    try:
        scene.render.engine = eng
        print("[preview] engine =", eng, flush=True)
        break
    except TypeError:
        continue
try:
    scene.eevee.taa_render_samples = 24
except Exception:
    pass

scene.render.resolution_x = 560
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.film_transparent = False

cam = scene.camera
anim = cam.animation_data.action if cam and cam.animation_data else None
frames = [1, 24, 48] if anim else [1]

# 先减面再渲染，否则 EEVEE 也要扛 282 万面
obj = bpy.data.objects.get("venus")
if obj:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new(name="PrevDec", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = 0.05
    bpy.ops.object.modifier_apply(modifier=mod.name)
    print("[preview] decimated to", len(obj.data.polygons), flush=True)

for f in frames:
    scene.frame_set(f)
    scene.render.filepath = os.path.join(outdir, "frame_%03d.png" % f)
    bpy.ops.render.render(write_still=True)
    print("[preview] rendered", scene.render.filepath, flush=True)

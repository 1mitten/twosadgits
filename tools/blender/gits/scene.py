"""The Blender side: turn a Builder, a bone list and clip functions into objects, and export.

Written for Blender 4.4 and later (slotted actions); developed on 5.2 LTS.
"""

import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

from . import anim

FPS = 30


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1.0
    scene.frame_set(0)
    return scene


# ------------------------------------------------------------------------------------------
# Texture and material
# ------------------------------------------------------------------------------------------


def make_images(atlas, name, folder):
    """Write the atlas as two PNGs and load them: colour, and occlusion/roughness/metal."""
    os.makedirs(folder, exist_ok=True)
    size = atlas.size
    out = []
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(atlas.rgb, 0.0, 1.0)
    orm = np.ones((size, size, 4), dtype=np.float32)
    orm[..., 1] = np.clip(atlas.rough, 0.04, 1.0)
    orm[..., 2] = 0.0
    for suffix, pixels, space in (("colour", rgba, "sRGB"), ("rough", orm, "Non-Color")):
        img = bpy.data.images.new("%s_%s_tmp" % (name, suffix), size, size, alpha=False)
        img.colorspace_settings.name = space
        img.pixels.foreach_set(pixels.ravel())
        path = os.path.join(folder, "%s_%s.png" % (name, suffix))
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)
        loaded = bpy.data.images.load(path)
        loaded.name = "%s_%s" % (name, suffix)
        loaded.colorspace_settings.name = space
        out.append(loaded)
    return out[0], out[1]


def make_material(name, colour, rough):
    mat = bpy.data.materials.new(name)
    try:
        mat.use_nodes = True
    except Exception:  # noqa: BLE001 - always on in newer Blenders
        pass
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        outp = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs["BSDF"], outp.inputs["Surface"])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = colour
    tex.location = (-520, 300)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    orm = nt.nodes.new("ShaderNodeTexImage")
    orm.image = rough
    orm.location = (-700, -60)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-380, -60)
    nt.links.new(orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = 0.0
    return mat


# ------------------------------------------------------------------------------------------
# Mesh and skeleton
# ------------------------------------------------------------------------------------------


def make_mesh(b, name, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(b.points().tolist(), [], [list(f) for f in b.faces])
    me.update()
    layer = me.uv_layers.new(name="UVMap")
    flat = np.array([c for face in b.uvs for uv in face for c in uv], dtype=np.float32)
    layer.data.foreach_set("uv", flat)
    me.polygons.foreach_set("use_smooth", b.smooth)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make_armature(name, bones):
    data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for bone_name, head, tail, parent in bones:
        eb = data.edit_bones.new(bone_name)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.roll = 0.0
        if parent is not None:
            eb.parent = data.edit_bones[parent]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


def bind(obj, arm, b):
    """Vertex groups from the builder's weights, at most four bones a vertex."""
    n = b.count
    names = []
    for _start, part_names, _W in b.weights:
        for nm in part_names:
            if nm not in names:
                names.append(nm)
    known = {bone.name for bone in arm.data.bones}
    missing = [nm for nm in names if nm not in known]
    if missing:
        raise RuntimeError("weights name bones that are not in the skeleton: %s" % ", ".join(missing))
    full = np.zeros((n, len(names)))
    for start, part_names, W in b.weights:
        for k, nm in enumerate(part_names):
            full[start:start + len(W), names.index(nm)] += W[:, k]
    # Keep the four strongest and make them add up to one.
    if full.shape[1] > 4:
        order = np.argsort(-full, axis=1)[:, 4:]
        np.put_along_axis(full, order, 0.0, axis=1)
    total = full.sum(axis=1)
    if np.any(total < 1e-6):
        raise RuntimeError("%d vertices have no skin weight" % int(np.sum(total < 1e-6)))
    full /= total[:, None]
    for k, nm in enumerate(names):
        group = obj.vertex_groups.new(name=nm)
        col = full[:, k]
        for i in np.nonzero(col > 1e-4)[0]:
            group.add([int(i)], float(col[i]), "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    obj.parent = arm
    return full, names


# ------------------------------------------------------------------------------------------
# Animation
# ------------------------------------------------------------------------------------------


def _channelbag(action, arm):
    slot = action.slots.new(id_type="OBJECT", name=arm.name)
    layer = action.layers.new("Layer")
    strip = layer.strips.new(type="KEYFRAME")
    return slot, strip.channelbag(slot, ensure=True)


def _curve(bag, path, index, frames, values, group):
    try:
        fc = bag.fcurves.new(path, index=index, group_name=group)
    except TypeError:
        fc = bag.fcurves.new(path, index=index)
    n = len(frames)
    fc.keyframe_points.add(n)
    co = np.empty(n * 2, dtype=np.float32)
    co[0::2] = frames
    co[1::2] = values
    fc.keyframe_points.foreach_set("co", co)
    fc.keyframe_points.foreach_set("interpolation", np.full(n, 1, dtype=np.int32))  # linear
    fc.update()


def bake(arm, sk, name, n_frames, fn, loop):
    """Sample fn(t) at every frame and write it as an action called `name`.

    A looping clip is sampled at t = 0, 1/n ... 1, and fn must give the same pose at 0 and 1.
    A one-shot is sampled the same way and simply holds its last frame.
    """
    rest = {bone.name: bone.matrix_local.to_quaternion() for bone in arm.data.bones}
    order = [bone.name for bone in arm.data.bones]
    frames = np.arange(n_frames + 1, dtype=np.float32)
    rots = {nm: np.zeros((n_frames + 1, 4)) for nm in order}
    locs = np.zeros((n_frames + 1, 3))
    worst = {}
    for f in range(n_frames + 1):
        t = f / float(n_frames)
        if loop and f == n_frames:
            t = 0.0
        D, loc, P = anim.solve(sk, fn(t))
        for limb, ratio in P["_reach"].items():
            if ratio > worst.get(limb, 0.0):
                worst[limb] = ratio
        for nm in order:
            d = D.get(nm)
            qb = Quaternion() if d is None else rest[nm].inverted() @ d @ rest[nm]
            qb.normalize()
            if f > 0 and sum(a * b for a, b in zip(qb, rots[nm][f - 1])) < 0.0:
                qb.negate()
            rots[nm][f] = qb
        locs[f] = rest["Hips"].inverted() @ loc
    far = ["%s %.0f%%" % (limb, ratio * 100.0) for limb, ratio in sorted(worst.items()) if ratio > 0.999]
    if far:
        print("  ! %s: target out of reach (limb length = 100%%): %s" % (name, ", ".join(far)))
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    slot, bag = _channelbag(action, arm)
    for nm in order:
        path = 'pose.bones["%s"].rotation_quaternion' % nm
        for i in range(4):
            _curve(bag, path, i, frames, rots[nm][:, i], nm)
    for i in range(3):
        _curve(bag, 'pose.bones["Hips"].location', i, frames, locs[:, i], "Hips")
    return action, slot


def show(arm, action, slot, frame):
    """Put the armature in one frame of an action (for previews)."""
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = action
    if action is not None and slot is not None:
        ad.action_slot = slot
    bpy.context.scene.frame_set(int(frame))
    bpy.context.view_layer.update()


def stash(arm, clips):
    """Every action on its own muted NLA track: that is what the exporter writes out."""
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = None
    for track in list(ad.nla_tracks):
        ad.nla_tracks.remove(track)
    for name, action, slot in clips:
        track = ad.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.name = name
        strip.action_slot = slot
        track.mute = True
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.scene.frame_set(0)


def export_glb(path):
    wanted = {
        "filepath": os.path.abspath(path),
        "check_existing": False,
        "export_format": "GLB",
        "use_selection": False,
        "export_yup": True,
        "export_apply": False,
        "export_cameras": False,
        "export_lights": False,
        "export_extras": False,
        "export_materials": "EXPORT",
        "export_image_format": "AUTO",
        "export_draco_mesh_compression_enable": False,
        "export_skins": True,
        "export_all_influences": False,
        "export_def_bones": False,
        "export_rest_position_armature": True,
        "export_animations": True,
        "export_animation_mode": "ACTIONS",
        "export_nla_strips": True,
        "export_force_sampling": True,
        "export_frame_range": False,
        "export_anim_slide_to_zero": True,
        "export_current_frame": False,
        "export_reset_pose_bones": True,
        "export_optimize_animation_size": False,
        "export_optimize_animation_keep_anim_armature": True,
    }
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(**{k: v for k, v in wanted.items() if k in known})


# ------------------------------------------------------------------------------------------
# Preview renders
# ------------------------------------------------------------------------------------------

VIEWS = {
    # name: direction the camera looks along
    "front": (0.0, 1.0, 0.0),
    "back": (0.0, -1.0, 0.0),
    "side": (1.0, 0.0, 0.0),  # the character's right side; it faces the right of the picture
    "left": (-1.0, 0.0, 0.0),
    "quarter": (0.62, 0.78, -0.12),
    "rear": (0.55, -0.8, -0.12),
    "top": (0.0, 0.35, -1.0),
}


def setup_render(width=640, height=800, background=(0.42, 0.47, 0.5)):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "TEXTURE"
    sh.show_cavity = True
    sh.show_shadows = False
    sh.show_specular_highlight = True
    try:
        scene.display.render_aa = "8"
    except Exception:  # noqa: BLE001
        pass
    world = bpy.data.worlds.new("preview")
    world.color = background
    scene.world = world
    scene.view_settings.view_transform = "Standard"
    cam_data = bpy.data.cameras.new("preview")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("preview", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def aim(cam, view, centre=(0.0, 0.0, 0.85), span=2.0):
    direction = Vector(VIEWS[view] if isinstance(view, str) else view).normalized()
    cam.location = Vector(centre) - direction * 6.0
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = span


def render(path):
    scene = bpy.context.scene
    scene.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


def read_png(path):
    img = bpy.data.images.load(os.path.abspath(path))
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def write_png(path, px):
    h, w, _ = px.shape
    img = bpy.data.images.new("sheet", w, h, alpha=False)
    img.pixels.foreach_set(px.astype(np.float32).ravel())
    img.filepath_raw = os.path.abspath(path)
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def tile(paths, cols, out):
    """Paste equal-sized pictures into one sheet, left to right, top to bottom."""
    tiles = [read_png(p) for p in paths]
    h, w, _ = tiles[0].shape
    rows = int(math.ceil(len(tiles) / float(cols)))
    sheet = np.zeros((rows * h, cols * w, 4), dtype=np.float32)
    sheet[..., 3] = 1.0
    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        y0 = (rows - 1 - r) * h  # pixel rows run bottom-up
        sheet[y0:y0 + h, c * w:(c + 1) * w] = t
    write_png(out, sheet)

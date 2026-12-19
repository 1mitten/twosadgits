"""Pack a rigged character and its animations into one .glb for Two Sad Gits.

Run it with Blender 4.2 LTS or newer (no window needed):

    blender --background --python tools/blender/pack_character.py -- \\
        --who kev \\
        --model work/kev/model.fbx \\
        --anims work/kev/anims \\
        --out public/characters/kev.glb

What it does, in order:

  1. starts from an empty scene and imports the rigged model (.fbx, .glb or .gltf);
  2. imports every animation file in --anims, keeps its action and throws the rest away;
  3. names each action after the game clip it is for (from the file name, see CLIP_RULES,
     or from a --map JSON file);
  4. bakes all transforms into the model, stands it on the ground facing -Y (Blender's front
     view, which becomes +Z in glTF) and scales it to --height metres;
  5. makes the travelling clips (walk, run, creep, climb, carry_walk) play on the spot;
  6. thins the mesh towards --tris triangles and shrinks textures larger than --texture;
  7. puts every action on its own NLA track so each one exports as its own animation;
  8. exports a .glb (no Draco, no cameras or lights) and prints what ended up in it.

docs/characters.md has the whole workflow. The game side is src/view/chars/GltfCharacter.ts.
"""

import argparse
import json
import math
import os
import re
import struct
import sys
import traceback

try:
    import bpy
    from mathutils import Matrix, Vector
except ImportError:  # Lets the pure helpers be imported and checked outside Blender.
    bpy = None
    Matrix = None
    Vector = None


# --------------------------------------------------------------------------------------------
# Constants that mirror the game. Keep in step with src/view/chars/CharacterRig.ts (CLIPS)
# and src/view/chars/clips.ts (FALLBACK, IN_PLACE, BONE_ALIASES).
# --------------------------------------------------------------------------------------------

EXPECTED_CLIPS = [
    "idle",
    "walk",
    "run",
    "creep",
    "climb",
    "search",
    "set",
    "carry_idle",
    "carry_walk",
    "shove",
    "hit_head",
    "hit_face",
    "hit_groin",
    "slip",
    "tumble",
    "soaked",
    "trip",
    "glued",
    "stunned",
    "groggy",
    "wee",
    "wash",
    "drink",
    "laugh",
    "cheer",
    "slump",
]

# The game moves the character itself, so these must not travel.
IN_PLACE = {"walk", "run", "creep", "climb", "carry_walk"}

# What the game plays when a clip is missing: one step along the chain, ending at idle.
FALLBACK = {
    "walk": "idle",
    "run": "walk",
    "creep": "walk",
    "climb": "walk",
    "carry_walk": "walk",
    "carry_idle": "idle",
    "search": "idle",
    "set": "search",
    "shove": "idle",
    "hit_head": "hit_face",
    "hit_face": "stunned",
    "hit_groin": "stunned",
    "slip": "stunned",
    "tumble": "slip",
    "soaked": "stunned",
    "trip": "slip",
    "glued": "search",
    "stunned": "idle",
    "groggy": "stunned",
    "wee": "idle",
    "wash": "idle",
    "drink": "idle",
    "laugh": "cheer",
    "cheer": "idle",
    "slump": "idle",
}

HEIGHTS = {"kev": 1.70, "baz": 1.62}

HEAD_ALIASES = ["head"]
RIGHT_HAND_ALIASES = ["righthand", "hand_r", "hand.r", "r_hand", "handr"]
LEFT_HAND_ALIASES = ["lefthand", "hand_l", "hand.l", "l_hand", "handl"]
HIPS_ALIASES = ["hips", "pelvis", "hip"]

MODEL_EXTENSIONS = (".fbx", ".glb", ".gltf")
MIN_BLENDER = (4, 2, 0)
FPS = 30

# File name -> clip, for files that are not already named after a clip. Each rule is a clip
# and a list of alternatives; an alternative matches when every word in it is found among the
# words of the file name. A trailing * matches the start of a word ("walk*" matches
# "walking"). Rules are tried top to bottom, so the specific ones come first: "drunk walk"
# must become groggy, not walk. These are guesses at how stock animations tend to be titled;
# anything they get wrong, or miss, goes in a --map file.
CLIP_RULES = [
    ("hit_groin", [["groin"], ["crotch"], ["nuts"], ["nutcracker"], ["low", "blow"]]),
    ("hit_head", [["head", "hit*"], ["head", "impact"], ["head", "reaction"], ["bonk*"]]),
    ("hit_face", [["face", "hit*"], ["face", "impact"], ["face", "reaction"], ["face", "punch*"], ["slap*"], ["rake"]]),
    ("slip", [["slip*"], ["fall*", "back*"], ["fall*", "flat"]]),
    ("tumble", [["tumbl*"], ["fall*", "stair*"], ["fall*", "down"], ["falling"]]),
    ("trip", [["trip*"], ["stumbl*"]]),
    ("soaked", [["soak*"], ["shiver*"], ["drench*"], ["wet"], ["cold"]]),
    ("glued", [["glue*"], ["stuck"], ["struggl*"]]),
    ("stunned", [["stun*"], ["dizzy"], ["daze*"], ["seeing", "stars"]]),
    ("groggy", [["grogg*"], ["drunk*"], ["stagger*"], ["wobbl*"], ["injured"], ["limp*"]]),
    ("wee", [["wee"], ["weeing"], ["pee"], ["peeing"], ["urinat*"], ["piss*"]]),
    ("wash", [["wash*"], ["shower*"], ["scrub*"]]),
    ("drink", [["drink*"], ["sip"], ["sipping"], ["pint"]]),
    ("laugh", [["laugh*"]]),
    ("cheer", [["cheer*"], ["victory"], ["celebrat*"], ["fist", "pump*"]]),
    ("slump", [["slump*"], ["defeat*"], ["sad"], ["disappoint*"], ["deject*"], ["depress*"]]),
    ("shove", [["shov*"], ["push*"]]),
    ("search", [["search*"], ["rummag*"], ["look*", "through"], ["dig*"], ["inspect*"]]),
    ("creep", [["creep*"], ["sneak*"], ["tiptoe*"], ["stealth*"], ["crouch*", "walk*"]]),
    ("carry_walk", [["carry*", "walk*"], ["walk*", "with"], ["walk*", "hold*"]]),
    ("carry_idle", [["carry*"], ["hold*", "idle"], ["hold*", "stand*"]]),
    ("climb", [["climb*"], ["stair*"], ["ascend*"]]),
    ("set", [["set"], ["setting"], ["plant*"], ["place"], ["placing"], ["kneel*"], ["crouch*"], ["pick*", "up"]]),
    ("run", [["run*"], ["jog*"], ["sprint*"]]),
    ("walk", [["walk*"], ["stroll*"]]),
    ("idle", [["idle"], ["breath*"], ["stand*"]]),
]


class PackError(Exception):
    """Something the owner can fix: reported in one line, without a traceback."""


WARNINGS = []


def log(msg=""):
    print(msg)
    sys.stdout.flush()


def warn(msg):
    WARNINGS.append(msg)
    log("  ! " + msg)


# --------------------------------------------------------------------------------------------
# Pure helpers (no Blender needed)
# --------------------------------------------------------------------------------------------


def words_of(name):
    """'Hit To Head (1).fbx' -> ['hit', 'to', 'head']: lower-case words, numbering dropped."""
    stem = os.path.splitext(os.path.basename(name))[0]
    words = [w for w in re.split(r"[^a-z0-9]+", stem.lower()) if w]
    while len(words) > 1 and words[-1].isdigit():
        words.pop()
    return words


def norm_stem(name):
    """The words of a file name joined with underscores: 'Hit Groin.fbx' -> 'hit_groin'."""
    return "_".join(words_of(name))


def _word_matches(pattern, word):
    if pattern.endswith("*"):
        return word.startswith(pattern[:-1])
    return word == pattern


def clip_for_name(name, overrides=None):
    """The game clip a file or action name stands for.

    Returns a clip name, "" when a --map entry says to skip the file, or None when the name
    means nothing to us.
    """
    stem = norm_stem(name)
    if overrides and stem in overrides:
        return overrides[stem]
    if stem in EXPECTED_CLIPS:
        return stem
    # Blender's own "Armature|walk" style: try the last part on its own.
    tail = norm_stem(re.split(r"[|]", os.path.splitext(os.path.basename(name))[0])[-1])
    if tail in EXPECTED_CLIPS:
        return tail
    words = words_of(name)
    for clip, alternatives in CLIP_RULES:
        for alt in alternatives:
            if all(any(_word_matches(p, w) for w in words) for p in alt):
                return clip
    return None


def load_clip_map(path):
    """Read a --map file: {"file name without extension": "clip name", ...}.

    An empty string or null as the clip means "ignore this file".
    """
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except OSError as err:
        raise PackError("cannot read --map file %s: %s" % (path, err))
    except ValueError as err:
        raise PackError("--map file %s is not valid JSON: %s" % (path, err))
    if not isinstance(data, dict):
        raise PackError('--map file %s must be a JSON object like {"My Walk": "walk"}' % path)
    out = {}
    for key, value in data.items():
        if value is None or value == "":
            out[norm_stem(str(key))] = ""
            continue
        if value not in EXPECTED_CLIPS:
            raise PackError(
                '--map file %s: "%s" is mapped to "%s", which is not a clip name. Clip names are: %s'
                % (path, key, value, ", ".join(EXPECTED_CLIPS))
            )
        out[norm_stem(str(key))] = value
    return out


def norm_bone(name):
    """Comparable bone name: lower case, no 'mixamorig:' prefix, no separators."""
    name = name.lower()
    name = re.sub(r"^mixamorig\d*", "", name)
    return re.sub(r"[\s._:|\-]+", "", name)


def match_bone(names, aliases):
    """The name matching one of the aliases: exactly if possible, else by its ending."""
    wanted = [norm_bone(a) for a in aliases]
    normed = [norm_bone(n) for n in names]
    for w in wanted:
        if w in normed:
            return names[normed.index(w)]
    for w in wanted:
        for i, n in enumerate(normed):
            if n.endswith(w):
                return names[i]
    return None


def exported_clip(raw):
    """The game clip an animation name in an exported file stands for, or None.

    Stricter than clip_for_name on purpose: this is the game's own test (the name must BE a
    clip name, give or take Blender's "Armature|" prefix and ".001" suffix), not a guess.
    """
    name = norm_stem(raw.split("|")[-1])
    return name if name in EXPECTED_CLIPS else None


def fallback_for(clip, have):
    """What the game will play for a missing clip, given the set of clips in the file."""
    seen = {clip}
    nxt = FALLBACK.get(clip)
    while nxt is not None and nxt not in seen:
        if nxt in have:
            return nxt
        seen.add(nxt)
        nxt = FALLBACK.get(nxt)
    return None


def _image_size(data, mime):
    """(width, height) of PNG or JPEG bytes, or None if it cannot be told."""
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n":
            w, h = struct.unpack(">II", data[16:24])
            return w, h
        if data[:2] == b"\xff\xd8":
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                    i += 2
                    continue
                size = struct.unpack(">H", data[i + 2 : i + 4])[0]
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", data[i + 5 : i + 9])
                    return w, h
                i += 2 + size
    except (struct.error, IndexError):
        pass
    return None


def read_glb(path):
    """What is really in an exported .glb: clips, triangles, textures, bones, size.

    Read back from the file rather than taken from the scene, so the summary reports what the
    game will actually load.
    """
    with open(path, "rb") as fh:
        blob = fh.read()
    if len(blob) < 20 or blob[:4] != b"glTF":
        raise PackError("%s is not a .glb file" % path)
    json_len, json_type = struct.unpack("<II", blob[12:20])
    if json_type != 0x4E4F534A:
        raise PackError("%s has no JSON chunk" % path)
    doc = json.loads(blob[20 : 20 + json_len].decode("utf-8"))
    bin_start = 20 + json_len + 8
    accessors = doc.get("accessors", [])
    views = doc.get("bufferViews", [])

    triangles = 0
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if prim.get("mode", 4) != 4:
                continue
            if "indices" in prim:
                triangles += accessors[prim["indices"]]["count"] // 3
            elif "POSITION" in prim.get("attributes", {}):
                triangles += accessors[prim["attributes"]["POSITION"]]["count"] // 3

    images = []
    for img in doc.get("images", []):
        entry = {"name": img.get("name", ""), "mime": img.get("mimeType", ""), "bytes": 0, "size": None}
        if "bufferView" in img:
            view = views[img["bufferView"]]
            start = bin_start + view.get("byteOffset", 0)
            data = blob[start : start + view["byteLength"]]
            entry["bytes"] = len(data)
            entry["size"] = _image_size(data, entry["mime"])
        images.append(entry)

    nodes = doc.get("nodes", [])
    joints = set()
    for skin in doc.get("skins", []):
        joints.update(skin.get("joints", []))
    return {
        "bytes": len(blob),
        "clips": [a.get("name", "") for a in doc.get("animations", [])],
        "triangles": triangles,
        "images": images,
        "skins": len(doc.get("skins", [])),
        "bones": [nodes[j].get("name", "") for j in sorted(joints)],
        "extensions": list(doc.get("extensionsUsed", [])),
        "cameras": len(doc.get("cameras", [])),
    }


def human_size(n):
    if n >= 1024 * 1024:
        return "%.1f MB" % (n / (1024.0 * 1024.0))
    return "%.0f kB" % (n / 1024.0)


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        raise PackError("%s\n\n%s" % (message, self.format_usage().strip()))


def parse_args(argv):
    """Read and check the arguments after the '--'. Raises PackError with a readable reason."""
    p = _Parser(
        prog="blender --background --python tools/blender/pack_character.py --",
        description="Pack a rigged character and its animations into one .glb for Two Sad Gits.",
    )
    p.add_argument("--who", required=True, help="which character: kev or baz")
    p.add_argument("--model", required=True, help="the rigged character (.fbx, .glb or .gltf)")
    p.add_argument("--anims", help="folder of animation files (.fbx/.glb), one clip each")
    p.add_argument("--out", required=True, help="where to write the .glb, e.g. public/characters/kev.glb")
    p.add_argument("--height", type=float, help="standing height in metres (default: 1.70 for kev, 1.62 for baz)")
    p.add_argument("--tris", type=int, default=30000, help="thin the mesh to about this many triangles (0 = leave alone)")
    p.add_argument("--texture", type=int, default=2048, help="shrink textures larger than this many pixels (0 = leave alone)")
    p.add_argument("--map", help='JSON file of {"file name": "clip name"} to override the built-in guesses')
    p.add_argument("--yaw", type=float, default=0.0, help="extra turn about the vertical in degrees, if it faces the wrong way")
    p.add_argument("--head-bone", help="name of the head bone, if the script cannot find it (it is renamed to Head)")
    p.add_argument("--hand-bone", help="name of the right-hand bone, if the script cannot find it (it is renamed to RightHand)")
    p.add_argument("--jpeg", action="store_true", help="store textures as JPEG: much smaller, but loses transparency")
    p.add_argument("--keep-metal", action="store_true", help="keep metallic materials (they render dark in the game)")
    args = p.parse_args(argv)

    args.who = args.who.lower()
    if args.who not in HEIGHTS:
        raise PackError("--who must be kev or baz, not '%s'" % args.who)
    if not os.path.isfile(args.model):
        raise PackError("--model: no such file: %s" % args.model)
    if not args.model.lower().endswith(MODEL_EXTENSIONS):
        raise PackError("--model must be a .fbx, .glb or .gltf file, not %s" % os.path.basename(args.model))
    if args.anims is not None and not os.path.isdir(args.anims):
        raise PackError("--anims: no such folder: %s" % args.anims)
    if not args.out.lower().endswith(".glb"):
        raise PackError("--out must end in .glb, not %s" % os.path.basename(args.out))
    if os.path.abspath(args.out) == os.path.abspath(args.model):
        raise PackError("--out would overwrite --model; write somewhere else")
    if args.height is None:
        args.height = HEIGHTS[args.who]
    if not (0.3 <= args.height <= 3.0):
        raise PackError("--height is in metres and should be between 0.3 and 3, not %s" % args.height)
    if args.tris < 0 or (0 < args.tris < 500):
        raise PackError("--tris should be 0 (leave alone) or at least 500, not %s" % args.tris)
    if args.texture < 0 or (0 < args.texture < 64):
        raise PackError("--texture should be 0 (leave alone) or at least 64, not %s" % args.texture)
    args.overrides = load_clip_map(args.map) if args.map else {}
    return args


def list_anim_files(folder):
    files = []
    for name in sorted(os.listdir(folder)):
        if name.startswith("."):
            continue
        if name.lower().endswith(MODEL_EXTENSIONS):
            files.append(os.path.join(folder, name))
    return files


# --------------------------------------------------------------------------------------------
# Blender: actions (old single-layer actions and the slotted actions of 4.4 and later)
# --------------------------------------------------------------------------------------------

_BONE_PATH = re.compile(r'^pose\.bones\["(.+)"\]\.([A-Za-z_][A-Za-z0-9_]*)$')
_OBJECT_PATHS = {"location", "rotation_euler", "rotation_quaternion", "rotation_axis_angle", "scale"}


def action_channels(action):
    """[(slot or None, fcurve collection)] for an action, on any supported Blender.

    Up to 4.3 an action is one bag of F-curves. From 4.4 it has layers, strips and slots, and
    in 5.0 the old `action.fcurves` is gone, so go through the layers when there are any.
    """
    out = []
    layers = getattr(action, "layers", None)
    if layers is not None and len(layers) > 0:
        slots = list(getattr(action, "slots", []))
        for layer in layers:
            for strip in layer.strips:
                for bag in getattr(strip, "channelbags", []):
                    slot = getattr(bag, "slot", None)
                    if slot is None:
                        handle = getattr(bag, "slot_handle", None)
                        for s in slots:
                            if getattr(s, "handle", object()) == handle:
                                slot = s
                                break
                    out.append((slot, bag.fcurves))
        return out
    legacy = getattr(action, "fcurves", None)
    if legacy is not None:
        out.append((None, legacy))
    return out


def bone_of(fcurve):
    """(bone name, property) for a pose-bone F-curve, else (None, None)."""
    m = _BONE_PATH.match(fcurve.data_path)
    if not m:
        return None, None
    return bpy.utils.unescape_identifier(m.group(1)), m.group(2)


def bone_path(bone, prop):
    return 'pose.bones["%s"].%s' % (bpy.utils.escape_identifier(bone), prop)


def main_channel(action):
    """The (slot, fcurves) of an action that animates bones: the one with most bone curves."""
    best = None
    best_count = 0
    for slot, fcurves in action_channels(action):
        count = sum(1 for fc in fcurves if bone_of(fc)[0] is not None)
        if count > best_count:
            best, best_count = (slot, fcurves), count
    return best, best_count


def key_span(fcurves):
    """(first frame, last frame) over the keys of some F-curves, or None when there are none."""
    lo, hi = None, None
    for fc in fcurves:
        pts = fc.keyframe_points
        if len(pts) == 0:
            continue
        a, b = pts[0].co[0], pts[len(pts) - 1].co[0]
        lo = a if lo is None else min(lo, a)
        hi = b if hi is None else max(hi, b)
    if lo is None:
        return None
    return lo, hi


def set_slot(owner, slot, action):
    """Point an object's animation data, or an NLA strip, at the right slot of its action.

    Blender 4.4+ only plays an action through a slot. It usually picks one itself, but not
    reliably for an action that was made for a different armature, which is our case.
    """
    if not hasattr(owner, "action_slot"):
        return
    try:
        if slot is not None:
            owner.action_slot = slot
        elif owner.action_slot is None:
            suitable = list(getattr(owner, "action_suitable_slots", []))
            if not suitable:
                suitable = list(getattr(action, "slots", []))
            if suitable:
                owner.action_slot = suitable[0]
    except Exception as err:  # noqa: BLE001 - report and carry on, the export may still work
        warn("could not pick an action slot for '%s': %s" % (action.name, err))


# --------------------------------------------------------------------------------------------
# Blender: importing
# --------------------------------------------------------------------------------------------


def _has_op(module, name):
    if hasattr(bpy.types, "%s_OT_%s" % (module.upper(), name)):
        return True
    try:
        return name in dir(getattr(bpy.ops, module))
    except Exception:  # noqa: BLE001
        return False


def _enable_addon(module):
    try:
        import addon_utils

        addon_utils.enable(module, default_set=False)
    except Exception:  # noqa: BLE001 - checked again by the caller
        pass


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    # Mixamo downloads are 30 frames a second; matching it keeps one key per frame.
    scene.render.fps = FPS
    scene.render.fps_base = 1.0
    scene.frame_set(0)


def import_file(path):
    """Import one file and return the objects and actions it added."""
    before_objects = {o.name for o in bpy.data.objects}
    before_actions = {a.name for a in bpy.data.actions}
    ext = os.path.splitext(path)[1].lower()
    path = os.path.abspath(path)
    try:
        if ext == ".fbx":
            if not _has_op("import_scene", "fbx"):
                _enable_addon("io_scene_fbx")
            if _has_op("import_scene", "fbx"):
                result = bpy.ops.import_scene.fbx(filepath=path)
            elif _has_op("wm", "fbx_import"):
                result = bpy.ops.wm.fbx_import(filepath=path)
            else:
                raise PackError("this Blender has no FBX importer; enable the FBX add-on in Preferences")
        else:
            if not _has_op("import_scene", "gltf"):
                _enable_addon("io_scene_gltf2")
            if not _has_op("import_scene", "gltf"):
                raise PackError("this Blender has no glTF importer; enable the glTF add-on in Preferences")
            # Newer importers add an "Icosphere" mesh to draw the bones with. It is not part of
            # the model, and counting it made the model measure a metre too tall.
            extra = {}
            if "disable_bone_shape" in bpy.ops.import_scene.gltf.get_rna_type().properties:
                extra["disable_bone_shape"] = True
            result = bpy.ops.import_scene.gltf(filepath=path, **extra)
    except RuntimeError as err:
        raise PackError("Blender could not import %s: %s" % (path, str(err).strip()))
    if "FINISHED" not in result:
        raise PackError("Blender could not import %s" % path)
    bpy.context.view_layer.update()
    objects = [o for o in bpy.data.objects if o.name not in before_objects]
    actions = [a for a in bpy.data.actions if a.name not in before_actions]
    # Nothing uses an action once its armature is deleted, and Blender drops unused data.
    for a in actions:
        a.use_fake_user = True
    return objects, actions


def mean_scale(obj):
    s = obj.matrix_world.to_scale()
    return (abs(s.x) + abs(s.y) + abs(s.z)) / 3.0


def biggest_armature(objects):
    arms = [o for o in objects if o.type == "ARMATURE"]
    if not arms:
        return None
    return max(arms, key=lambda o: len(o.data.bones))


def remove_objects(objects):
    """Delete objects and whatever mesh or armature data only they were using."""
    datas = []
    for obj in objects:
        if obj.data is not None and obj.type in {"MESH", "ARMATURE"}:
            datas.append((obj.type, obj.data))
        bpy.data.objects.remove(obj, do_unlink=True)
    for kind, data in datas:
        try:
            if data.users == 0:
                if kind == "MESH":
                    bpy.data.meshes.remove(data)
                else:
                    bpy.data.armatures.remove(data)
        except ReferenceError:
            pass


def real_actions(actions):
    """Actions that animate bones, each with its channel: [(action, slot, fcurves)]."""
    out = []
    for action in actions:
        channel, count = main_channel(action)
        if channel is not None and count > 0:
            out.append((action, channel[0], channel[1]))
    return out


# --------------------------------------------------------------------------------------------
# Blender: fitting the model
# --------------------------------------------------------------------------------------------


def reset_object(obj):
    obj.matrix_basis = Matrix.Identity(4)
    obj.delta_location = (0.0, 0.0, 0.0)
    obj.delta_rotation_euler = (0.0, 0.0, 0.0)
    obj.delta_rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
    obj.delta_scale = (1.0, 1.0, 1.0)


def world_bounds(meshes):
    """(min, max) corners of the meshes in world space, from their rest-pose vertices."""
    import numpy as np

    lo = np.array([math.inf] * 3)
    hi = np.array([-math.inf] * 3)
    for obj in meshes:
        me = obj.data
        n = len(me.vertices)
        if n == 0:
            continue
        co = np.empty(n * 3, dtype=np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(n, 3).astype(np.float64)
        m = np.array([list(row) for row in obj.matrix_world])
        world = co @ m[:3, :3].T + m[:3, 3]
        lo = np.minimum(lo, world.min(axis=0))
        hi = np.maximum(hi, world.max(axis=0))
    if not np.all(np.isfinite(lo)):
        raise PackError("the model has no mesh with any vertices")
    return Vector(lo.tolist()), Vector(hi.tolist())


def count_triangles(meshes):
    total = 0
    for obj in meshes:
        obj.data.calc_loop_triangles()
        total += len(obj.data.loop_triangles)
    return total


def bone_world(arm, name):
    return arm.matrix_world @ arm.data.bones[name].head_local


def facing_yaw(arm, height):
    """How far to turn the model about Z so that it faces -Y, from where its hands are.

    A character facing -Y has its left hand at +X. Snapped to quarter turns: models arrive
    axis-aligned, and a few degrees of asymmetry in the hands should not twist the result.
    Returns (angle in radians, how it was worked out).
    """
    names = [b.name for b in arm.data.bones]
    left = match_bone(names, LEFT_HAND_ALIASES)
    right = match_bone(names, RIGHT_HAND_ALIASES)
    if left is None or right is None or left == right:
        return 0.0, "left and right hands not found, so facing was left as imported"
    across = bone_world(arm, left) - bone_world(arm, right)
    across.z = 0.0
    if across.length < 0.05 * height:
        return 0.0, "hands too close together to tell which way it faces, so facing was left as imported"
    across.normalize()
    forward = across.cross(Vector((0.0, 0.0, 1.0)))
    turn = -math.pi / 2.0 - math.atan2(forward.y, forward.x)
    quarter = math.pi / 2.0
    turn = round(turn / quarter) * quarter
    turn = math.atan2(math.sin(turn), math.cos(turn))
    if abs(turn) < 1e-6:
        return 0.0, "already facing the front"
    return turn, "turned %d degrees to face the front" % round(math.degrees(turn))


def skin_bone_parented(obj, arm):
    """Turn a mesh parented to a single bone (glasses, a hat) into an ordinary skinned mesh.

    Bone parenting does not survive having its transform baked, and skinning it wholly to
    that bone moves it exactly the same way.
    """
    bone = obj.parent_bone
    group = obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)
    group.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm


def fit_model(arm, meshes, args):
    """Bake every transform, then stand the model at the origin, facing -Y, at full height.

    One matrix per object does it all: (scale * turn * move) * the object's own world matrix
    is applied straight to the mesh and armature data, and the objects are left with no
    transform at all. Returns the scale factor that was applied on top of the world size.
    """
    # Measure in the rest pose: whatever pose the importer left behind must not count.
    if arm.animation_data is not None:
        arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    arm.data.pose_position = "REST"
    bpy.context.view_layer.update()

    for obj in meshes:
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        mods = [m for m in obj.modifiers if m.type == "ARMATURE"]
        if obj.parent == arm and obj.parent_type == "BONE" and obj.parent_bone in arm.data.bones and not mods:
            skin_bone_parented(obj, arm)
            log("  %s was parented to the bone %s; skinned it to that bone instead" % (obj.name, obj.parent_bone))
            continue
        if not mods:
            warn("mesh '%s' is not skinned to the armature, so it will not move with the body" % obj.name)
        for m in mods:
            m.object = arm

    lo, hi = world_bounds(meshes)
    tall = hi.z - lo.z
    if tall <= 1e-6:
        raise PackError("the model is flat: it has no height to scale")
    names = [b.name for b in arm.data.bones]
    hips = match_bone(names, HIPS_ALIASES)
    centre = (lo + hi) / 2.0
    if hips is not None:
        h = bone_world(arm, hips)
        if lo.x <= h.x <= hi.x and lo.y <= h.y <= hi.y:
            centre = h
    yaw, how = facing_yaw(arm, tall)
    yaw += math.radians(args.yaw)
    k = args.height / tall
    fit = Matrix.Scale(k, 4) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Translation(Vector((-centre.x, -centre.y, -lo.z)))
    log("  was %.3f units tall; scaled by %.4f to %.2f m; %s" % (tall, k, args.height, how))
    if args.yaw:
        log("  plus --yaw %g degrees" % args.yaw)

    mesh_matrices = [(obj, fit @ obj.matrix_world) for obj in meshes]
    arm_matrix = fit @ arm.matrix_world

    arm.parent = None
    arm.data.transform(arm_matrix)
    reset_object(arm)
    for obj, m in mesh_matrices:
        me = obj.data
        if me.shape_keys is not None:
            me.transform(m, shape_keys=True)
        else:
            me.transform(m)
        if m.determinant() < 0.0 and hasattr(me, "flip_normals"):
            me.flip_normals()
        me.update()
        obj.parent = arm
        obj.parent_type = "OBJECT"
        obj.matrix_parent_inverse = Matrix.Identity(4)
        reset_object(obj)
    bpy.context.view_layer.update()

    lo2, hi2 = world_bounds(meshes)
    if abs(lo2.z) > 0.005 or abs((hi2.z - lo2.z) - args.height) > 0.01:
        warn("after fitting, the model spans z = %.3f to %.3f m instead of 0 to %.2f" % (lo2.z, hi2.z, args.height))
    return k


# --------------------------------------------------------------------------------------------
# Blender: making the actions fit the model
# --------------------------------------------------------------------------------------------


def _shift_key(fcurve, fn):
    """Apply value = fn(frame, value) to every key and its handles."""
    for kp in fcurve.keyframe_points:
        for pt in (kp.co, kp.handle_left, kp.handle_right):
            pt[1] = fn(pt[0], pt[1])
    fcurve.update()


def adapt_action(clip, fcurves, arm, location_scale):
    """Make one action play properly on the fitted armature. Returns False if it cannot.

    - curves for bones whose name differs only by prefix ("mixamorig1:Hips") are re-pointed;
    - curves that move the armature object itself are dropped, since its transform is now
      baked in and such a curve would scale or turn the whole model back;
    - bone location curves are rescaled, because they are in the units of the rig they came
      from and the armature has just changed size;
    - travelling clips lose their travel, so they play on the spot.
    """
    names = [b.name for b in arm.data.bones]
    by_norm = {}
    for n in names:
        by_norm.setdefault(norm_bone(n), n)
    name_set = set(names)

    matched, unmatched, dropped = 0, 0, 0
    for fc in list(fcurves):
        bone, prop = bone_of(fc)
        if bone is None:
            if fc.data_path in _OBJECT_PATHS:
                fcurves.remove(fc)
                dropped += 1
            continue
        if bone in name_set:
            matched += 1
            continue
        other = by_norm.get(norm_bone(bone))
        if other is not None:
            fc.data_path = bone_path(other, prop)
            matched += 1
        else:
            unmatched += 1
    if matched == 0:
        warn("clip '%s' was skipped: none of its bones exist in the model (was it made for a different skeleton?)" % clip)
        return False
    if unmatched > matched:
        warn("clip '%s': %d of its %d bone curves have no matching bone in the model" % (clip, unmatched, matched + unmatched))
    if dropped:
        log("  %s: dropped %d curve(s) that moved the whole armature object" % (clip, dropped))

    if abs(location_scale - 1.0) > 1e-9:
        for fc in fcurves:
            bone, prop = bone_of(fc)
            if bone is not None and prop == "location":
                _shift_key(fc, lambda _frame, value: value * location_scale)

    if clip in IN_PLACE:
        hips = match_bone(names, HIPS_ALIASES)
        roots = {b.name for b in arm.data.bones if b.parent is None}
        if hips is not None:
            roots.add(hips)
        biggest = 0.0
        for fc in fcurves:
            bone, prop = bone_of(fc)
            if bone not in roots or prop != "location":
                continue
            pts = fc.keyframe_points
            if len(pts) < 2:
                continue
            t0, v0 = pts[0].co[0], pts[0].co[1]
            t1, v1 = pts[len(pts) - 1].co[0], pts[len(pts) - 1].co[1]
            drift = v1 - v0
            if t1 <= t0 or abs(drift) < 1e-9:
                continue
            biggest = max(biggest, abs(drift))
            # Take out the steady travel only; the bob and sway within the stride stay.
            _shift_key(fc, lambda frame, value, t0=t0, t1=t1, drift=drift: value - drift * (frame - t0) / (t1 - t0))
        if biggest > 0.02:
            log("  %s: removed %.2f m of travel so it plays on the spot" % (clip, biggest))
    return True


def rename_bone(arm, old, new, clips):
    """Rename a bone and re-point every clip at it (vertex groups follow automatically)."""
    if old not in arm.data.bones:
        raise PackError(
            "there is no bone called '%s'. The bones are: %s" % (old, ", ".join(b.name for b in arm.data.bones))
        )
    if old == new:
        return
    if new in arm.data.bones:
        raise PackError("cannot rename '%s' to '%s': a bone of that name already exists" % (old, new))
    arm.data.bones[old].name = new
    for _clip, _action, _slot, fcurves in clips:
        for fc in fcurves:
            bone, prop = bone_of(fc)
            if bone == old:
                fc.data_path = bone_path(new, prop)
    log("  renamed bone %s -> %s" % (old, new))


# --------------------------------------------------------------------------------------------
# Blender: slimming down
# --------------------------------------------------------------------------------------------


def decimate(meshes, target):
    """Thin the meshes to about `target` triangles in total. Returns (before, after)."""
    before = count_triangles(meshes)
    if target <= 0 or before <= target * 1.05:
        return before, before
    ratio = max(0.01, float(target) / float(before))
    for obj in meshes:
        me = obj.data
        if me.shape_keys is not None:
            warn("mesh '%s' has shape keys, so it was not thinned" % obj.name)
            continue
        if len(me.polygons) < 16:
            continue
        mod = None
        states = []
        try:
            mod = obj.modifiers.new("pack_decimate", "DECIMATE")
            mod.decimate_type = "COLLAPSE"
            mod.ratio = ratio
            # Evaluate the decimate modifier alone: the armature must not bake a pose in.
            for other in obj.modifiers:
                if other != mod:
                    states.append((other, other.show_viewport))
                    other.show_viewport = False
            bpy.context.view_layer.update()
            depsgraph = bpy.context.evaluated_depsgraph_get()
            thinned = bpy.data.meshes.new_from_object(
                obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph
            )
            name = me.name
            obj.data = thinned
            if me.users == 0:
                bpy.data.meshes.remove(me)
            thinned.name = name
        except Exception as err:  # noqa: BLE001 - a fat mesh still works, so carry on
            warn("could not thin mesh '%s': %s" % (obj.name, err))
        finally:
            for other, shown in states:
                other.show_viewport = shown
            if mod is not None:
                obj.modifiers.remove(mod)
    bpy.context.view_layer.update()
    return before, count_triangles(meshes)


def used_images(meshes):
    """Images used by the materials on these meshes."""
    images = []
    seen = set()
    for obj in meshes:
        for slot in obj.material_slots:
            mat = slot.material
            if mat is None or mat.node_tree is None:
                continue
            for node in mat.node_tree.nodes:
                img = getattr(node, "image", None)
                if node.type == "TEX_IMAGE" and img is not None and img.name not in seen:
                    seen.add(img.name)
                    images.append(img)
    return images


def shrink_textures(meshes, limit):
    """Scale down any texture larger than `limit` pixels on its longer side."""
    if limit <= 0:
        return 0
    shrunk = 0
    for img in used_images(meshes):
        try:
            w, h = int(img.size[0]), int(img.size[1])
            if w == 0 or h == 0:
                warn("texture '%s' could not be loaded (is the image file missing?)" % img.name)
                continue
            if max(w, h) <= limit:
                continue
            f = float(limit) / float(max(w, h))
            nw, nh = max(1, int(round(w * f))), max(1, int(round(h * f)))
            img.scale(nw, nh)
            # The exporter re-encodes changed images. If Blender did not mark this one as
            # changed, pack the smaller pixels so the original file is not used instead.
            if not img.is_dirty:
                img.pack()
                img.file_format = "PNG"
            shrunk += 1
            log("  texture %s: %dx%d -> %dx%d" % (img.name, w, h, nw, nh))
        except Exception as err:  # noqa: BLE001
            warn("could not shrink texture '%s': %s" % (img.name, err))
    return shrunk


def tame_metal(meshes):
    """Set metallic to zero. The house has no reflections to show, so metal renders black."""
    changed = 0
    seen = set()
    for obj in meshes:
        for slot in obj.material_slots:
            mat = slot.material
            if mat is None or mat.name in seen or mat.node_tree is None:
                continue
            seen.add(mat.name)
            for node in mat.node_tree.nodes:
                if node.type != "BSDF_PRINCIPLED":
                    continue
                sock = node.inputs.get("Metallic")
                if sock is None:
                    continue
                try:
                    linked = list(sock.links)
                    if not linked and float(sock.default_value) <= 0.0:
                        continue
                    for link in linked:
                        mat.node_tree.links.remove(link)
                    sock.default_value = 0.0
                    changed += 1
                except Exception as err:  # noqa: BLE001
                    warn("could not change the metallic setting of material '%s': %s" % (mat.name, err))
    return changed


# --------------------------------------------------------------------------------------------
# Blender: export
# --------------------------------------------------------------------------------------------


def stash_actions(arm, clips):
    """Give every clip its own NLA track, which is how the exporter knows to write them all."""
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = None
    for track in list(ad.nla_tracks):
        ad.nla_tracks.remove(track)
    for clip, action, slot, fcurves in clips:
        span = key_span(fcurves)
        start = int(math.floor(span[0])) if span is not None else 0
        track = ad.nla_tracks.new()
        track.name = clip
        strip = track.strips.new(clip, start, action)
        strip.name = clip
        set_slot(strip, slot, action)
        # Muted like a stashed action, so the tracks do not blend into each other.
        track.mute = True
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)


def export_glb(path, jpeg):
    if not _has_op("export_scene", "gltf"):
        _enable_addon("io_scene_gltf2")
    if not _has_op("export_scene", "gltf"):
        raise PackError("this Blender has no glTF exporter; enable the glTF add-on in Preferences")
    path = os.path.abspath(path)
    wanted = {
        "filepath": path,
        "check_existing": False,
        "export_format": "GLB",
        "use_selection": False,
        "export_yup": True,
        "export_apply": False,
        "export_cameras": False,
        "export_lights": False,
        "export_extras": False,
        "export_materials": "EXPORT",
        "export_image_format": "JPEG" if jpeg else "AUTO",
        "export_jpeg_quality": 85,
        "export_draco_mesh_compression_enable": False,
        "export_skins": True,
        "export_all_influences": False,
        "export_def_bones": False,
        "export_rest_position_armature": True,
        "export_morph": True,
        "export_animations": True,
        "export_animation_mode": "ACTIONS",
        "export_nla_strips": True,
        "export_force_sampling": True,
        "export_frame_range": False,
        "export_anim_slide_to_zero": True,
        "export_current_frame": False,
        "export_reset_pose_bones": True,
        "export_optimize_animation_keep_anim_armature": True,
    }
    # Options come and go between Blender versions; only pass the ones this one knows.
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {k: v for k, v in wanted.items() if k in known}
    out_dir = os.path.dirname(os.path.abspath(path))
    os.makedirs(out_dir, exist_ok=True)
    try:
        result = bpy.ops.export_scene.gltf(**kwargs)
    except RuntimeError as err:
        raise PackError("the glTF export failed: %s" % str(err).strip())
    if "FINISHED" not in result or not os.path.isfile(path):
        raise PackError("the glTF export did not produce %s" % path)


# --------------------------------------------------------------------------------------------
# The whole job
# --------------------------------------------------------------------------------------------


def gather_clips(args, model_actions, model_scale):
    """Import the animation files and decide which action is which clip.

    Returns [(clip, action, slot, fcurves, source scale)].
    """
    clips = []
    taken = {}

    def take(clip, action, slot, fcurves, scale, source):
        if clip in taken:
            warn("two sources for clip '%s': kept %s, ignored %s" % (clip, taken[clip], source))
            return
        taken[clip] = source
        clips.append((clip, action, slot, fcurves, scale))

    # Clips that came inside the model file itself (some tools export them that way).
    model_real = real_actions(model_actions)
    for action, slot, fcurves in model_real:
        clip = clip_for_name(action.name, args.overrides)
        if clip is None and len(model_real) == 1:
            clip = clip_for_name(args.model, args.overrides)
        if clip:
            take(clip, action, slot, fcurves, model_scale, "an action in the model file ('%s')" % action.name)

    files = list_anim_files(args.anims) if args.anims else []
    if args.anims and not files:
        warn("no .fbx or .glb files in %s" % args.anims)
    for path in files:
        base = os.path.basename(path)
        objects, actions = import_file(path)
        src = biggest_armature(objects)
        scale = mean_scale(src) if src is not None else 1.0
        found = real_actions(actions)
        if not found:
            warn("%s has no bone animation in it; ignored" % base)
        elif len(found) == 1:
            action, slot, fcurves = found[0]
            clip = clip_for_name(base, args.overrides)
            if clip is None:
                clip = clip_for_name(action.name, args.overrides)
            if clip is None:
                warn("%s: cannot tell which clip this is; rename it after a clip or add it to a --map file" % base)
            elif clip == "":
                log("  %s: skipped, as the --map file says" % base)
            else:
                take(clip, action, slot, fcurves, scale, base)
                log("  %s -> %s" % (base, clip))
        else:
            # A file holding several animations: go by what each one is called.
            for action, slot, fcurves in found:
                clip = clip_for_name(action.name, args.overrides)
                if clip:
                    take(clip, action, slot, fcurves, scale, "%s ('%s')" % (base, action.name))
                    log("  %s: %s -> %s" % (base, action.name, clip))
                elif clip is None:
                    warn("%s: animation '%s' has a name the script does not recognise; ignored" % (base, action.name))
        remove_objects(objects)

    # Free the names first, so a leftover "walk" cannot push ours to "walk.001".
    keep = {c[1].name for c in clips}
    for action in list(bpy.data.actions):
        if action.name not in keep:
            bpy.data.actions.remove(action)
    for clip, action, _slot, _fcurves, _scale in clips:
        action.name = clip
    return clips


def pack(args):
    version = tuple(bpy.app.version)
    if version < MIN_BLENDER:
        raise PackError(
            "this needs Blender %d.%d or newer; this is %s" % (MIN_BLENDER[0], MIN_BLENDER[1], bpy.app.version_string)
        )
    log("")
    log("pack_character: %s, Blender %s" % (args.who, bpy.app.version_string))

    reset_scene()

    log("Importing the model: %s" % args.model)
    objects, model_actions = import_file(args.model)
    arm = biggest_armature(objects)
    if arm is None:
        raise PackError(
            "%s has no armature: it is a bare mesh, not a rigged character. Rig it first "
            "(the image-to-3D tool's auto-rig, or Mixamo), then run this again. See docs/characters.md."
            % os.path.basename(args.model)
        )
    extra_arms = [o for o in objects if o.type == "ARMATURE" and o != arm]
    if extra_arms:
        warn("the model has %d armatures; kept '%s' (the one with most bones)" % (len(extra_arms) + 1, arm.name))
    meshes = [o for o in objects if o.type == "MESH" and len(o.data.vertices) > 0]
    if not meshes:
        raise PackError("%s has a skeleton but no mesh. Was it downloaded 'without skin'?" % os.path.basename(args.model))
    model_scale = mean_scale(arm)

    if args.anims:
        log("Importing animations from: %s" % args.anims)
    clips = gather_clips(args, model_actions, model_scale)

    log("Fitting the model")
    k = fit_model(arm, meshes, args)
    # Everything else the import brought along (empties, cameras, lamps, spare armatures).
    keep = {arm.name} | {o.name for o in meshes}
    remove_objects([o for o in objects if o.name not in keep])

    log("Fitting the clips")
    fitted = []
    for clip, action, slot, fcurves, scale in clips:
        if adapt_action(clip, fcurves, arm, scale * k):
            fitted.append((clip, action, slot, fcurves))
        else:
            bpy.data.actions.remove(action)
    clips = fitted

    if args.head_bone:
        rename_bone(arm, args.head_bone, "Head", clips)
    if args.hand_bone:
        rename_bone(arm, args.hand_bone, "RightHand", clips)
    names = [b.name for b in arm.data.bones]
    head = match_bone(names, HEAD_ALIASES)
    hand = match_bone(names, RIGHT_HAND_ALIASES)
    if head is None:
        warn("no head bone found: things on the head will not follow it. Pass --head-bone NAME (bone names are listed below)")
    if hand is None:
        warn("no right-hand bone found: carried things will float. Pass --hand-bone NAME (bone names are listed below)")

    log("Slimming down")
    tris_before, tris_after = decimate(meshes, args.tris)
    if tris_after != tris_before:
        log("  triangles: %d -> %d" % (tris_before, tris_after))
    shrink_textures(meshes, args.texture)
    if not args.keep_metal:
        n = tame_metal(meshes)
        if n:
            log("  set metallic to 0 on %d material(s) (pass --keep-metal to stop this)" % n)

    arm.data.pose_position = "POSE"
    stash_actions(arm, clips)
    bpy.context.view_layer.update()

    log("Exporting: %s" % args.out)
    export_glb(args.out, args.jpeg)
    return {
        "arm_bones": names,
        "head": head,
        "hand": hand,
        "tris_before": tris_before,
        "clips_sent": [c[0] for c in clips],
    }


def summarise(args, info):
    """Print what is in the exported file. Returns nothing; adds to WARNINGS."""
    glb = read_glb(args.out)
    have = []
    for raw in glb["clips"]:
        clip = exported_clip(raw)
        if clip is not None and clip not in have:
            have.append(clip)
    have_set = set(have)
    have = [c for c in EXPECTED_CLIPS if c in have_set]
    missing = [c for c in EXPECTED_CLIPS if c not in have_set]
    lost = [c for c in info["clips_sent"] if c not in have_set]
    if lost:
        warn("these clips were prepared but are not in the exported file: %s" % ", ".join(lost))
    odd = [raw for raw in glb["clips"] if exported_clip(raw) is None]
    if odd:
        warn("the file has animations the game will ignore because of their names: %s" % ", ".join(odd))
    if "idle" not in have_set:
        warn("there is no 'idle' clip. Every fallback ends at idle, so without it most states will not animate")
    if glb["skins"] == 0:
        warn("the exported file has no skin: the mesh will not follow the skeleton")
    if any("draco" in e.lower() for e in glb["extensions"]):
        warn("the file is Draco-compressed, which the game cannot read")
    if args.tris and glb["triangles"] > args.tris * 1.5:
        warn("%d triangles is well over the target of %d" % (glb["triangles"], args.tris))
    largest = 0
    for img in glb["images"]:
        if img["size"]:
            largest = max(largest, max(img["size"]))
    if args.texture and largest > args.texture:
        warn("a texture is %d px, larger than --texture %d: it was not shrunk" % (largest, args.texture))
    if glb["bytes"] > 15 * 1024 * 1024:
        warn("the file is %s. Try --jpeg, a smaller --texture, or fewer --tris" % human_size(glb["bytes"]))
    exported_head = match_bone(glb["bones"], HEAD_ALIASES)
    exported_hand = match_bone(glb["bones"], RIGHT_HAND_ALIASES)

    bar = "=" * 72
    log("")
    log(bar)
    log(" %s -> %s" % (args.who, args.out))
    log(bar)
    log(" File size     %s" % human_size(glb["bytes"]))
    log(" Height        %.2f m, feet on the ground, facing -Y in Blender (+Z in glTF)" % args.height)
    if info["tris_before"] != glb["triangles"]:
        log(" Triangles     %d (was %d, target %d)" % (glb["triangles"], info["tris_before"], args.tris))
    else:
        log(" Triangles     %d" % glb["triangles"])
    if glb["images"]:
        log(
            " Textures      %d, largest %s px, %s in all"
            % (len(glb["images"]), largest or "?", human_size(sum(i["bytes"] for i in glb["images"])))
        )
    else:
        log(" Textures      none")
    log(" Bones         %d" % len(glb["bones"]))
    log(" Head bone     %s" % (exported_head or "NOT FOUND"))
    log(" Hand bone     %s" % (exported_hand or "NOT FOUND"))
    log(" Clips (%d of %d)" % (len(have), len(EXPECTED_CLIPS)))
    log("   " + (", ".join(have) if have else "none"))
    log(" Missing (%d)" % len(missing))
    for clip in missing:
        instead = fallback_for(clip, have_set)
        log("   %-11s the game will play %s instead" % (clip, instead if instead else "nothing (it will hold still)"))
    if exported_head is None or exported_hand is None:
        log(" Bone names in the file:")
        log("   " + ", ".join(glb["bones"]))
    log(" Warnings (%d)" % len(WARNINGS))
    for w in WARNINGS:
        log("   - " + w)
    log(bar)
    log(" Done. Start the game (npm run dev): the menu shows which characters were loaded.")
    log("")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    try:
        if not argv:
            raise PackError(
                "no arguments. Put them after a '--', for example:\n"
                "  blender --background --python tools/blender/pack_character.py -- "
                "--who kev --model work/kev/model.fbx --anims work/kev/anims --out public/characters/kev.glb"
            )
        args = parse_args(argv)
        if bpy is None:
            raise PackError("this script runs inside Blender: blender --background --python %s -- ..." % __file__)
        info = pack(args)
        summarise(args, info)
    except PackError as err:
        log("")
        log("pack_character: ERROR: %s" % err)
        log("")
        sys.exit(1)
    except SystemExit:
        raise
    except Exception:  # noqa: BLE001 - anything else is a bug or a Blender change: show it all
        traceback.print_exc()
        log("")
        log("pack_character: ERROR: unexpected failure, see the traceback above.")
        log("")
        sys.exit(1)
    sys.exit(0)


if __name__ == "__main__":
    main()

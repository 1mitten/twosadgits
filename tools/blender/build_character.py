"""Build Kev or Baz from scratch in Blender: mesh, painted texture, skeleton and animations.

    blender --background --python tools/blender/build_character.py -- --who kev --export

writes work/kev/model.glb (a rigged model with every clip inside it), which then goes through
tools/blender/pack_character.py like any other rigged model:

    blender --background --python tools/blender/pack_character.py -- --who kev \\
        --model work/kev/model.glb --out public/characters/kev.glb

Options after the "--":

  --who kev|baz        which character (required)
  --work FOLDER        where textures, previews and model.glb go (default work/<who>)
  --export             bake the clips and write model.glb
  --turnaround         render front / three-quarter / side / back stills of the rest pose
  --sheets LIST        render a strip of frames for these clips ("all", or "walk,run,slip")
  --views LIST         views for --sheets (default "side,quarter"); see gits/scene.py VIEWS
  --blend              also save work/<who>/<who>.blend, to open and look at

The characters are made by the modules in tools/blender/gits: kev.py and baz.py hold the
shapes and colours, clips.py the animations.
"""

import argparse
import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

from gits import anim, scene  # noqa: E402


def log(msg):
    print("build_character: " + msg)
    sys.stdout.flush()


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="build_character")
    p.add_argument("--who", required=True, choices=("kev", "baz"))
    p.add_argument("--work")
    p.add_argument("--export", action="store_true")
    p.add_argument("--turnaround", action="store_true")
    p.add_argument("--sheets", default="")
    p.add_argument("--views", default="side,quarter")
    p.add_argument("--frames", type=int, default=8, help="frames per strip for --sheets")
    p.add_argument("--stack", type=int, default=4, help="strips per sheet for --sheets")
    p.add_argument("--tile", type=int, default=260, help="width of one frame in a sheet, pixels")
    p.add_argument("--blend", action="store_true")
    args = p.parse_args(argv)
    work = os.path.abspath(args.work or os.path.join("work", args.who))
    previews = os.path.join(work, "preview")
    os.makedirs(previews, exist_ok=True)

    mod = importlib.import_module("gits." + args.who)
    b, atlas, bones, dims = mod.make()
    scene.reset()
    colour, rough = scene.make_images(atlas, args.who, work)
    mat = scene.make_material(args.who.capitalize(), colour, rough)
    obj = scene.make_mesh(b, args.who.capitalize(), mat)
    arm = scene.make_armature("Armature", bones)
    scene.bind(obj, arm, b)
    pts = b.points()
    log("%s: %d vertices, %d triangles, %d bones, z from %.3f to %.3f m" % (args.who, b.count, b.triangles(), len(bones), pts[:, 2].min(), pts[:, 2].max()))

    cam = None
    if args.turnaround:
        cam = scene.setup_render(640, 800)
        shots = []
        for view in ("front", "quarter", "side", "back"):
            scene.aim(cam, view, (0.0, 0.0, dims["height"] * 0.5), dims["height"] * 1.12)
            path = os.path.join(previews, "turn_%s.png" % view)
            scene.render(path)
            shots.append(path)
        scene.tile(shots, 4, os.path.join(previews, "turnaround.png"))
        shots = []
        hz = dims["head_c"][2] - 0.03
        for view in ("front", "quarter", "side", "rear"):
            scene.aim(cam, view, (0.0, 0.0, hz), 0.62)
            path = os.path.join(previews, "head_%s.png" % view)
            scene.render(path)
            shots.append(path)
        scene.tile(shots, 4, os.path.join(previews, "head.png"))
        log("turnaround written to %s" % previews)

    wanted = [s for s in args.sheets.split(",") if s]
    if args.export or wanted:
        from gits import clips

        sk = anim.Skel(bones, dims["arm_deg"])
        table = clips.table(dims, sk)
        baked = []
        names = list(table) if (args.export or "all" in wanted) else wanted
        for name in names:
            n_frames, loop, fn = table[name]
            action, slot = scene.bake(arm, sk, name, n_frames, fn, loop)
            baked.append((name, action, slot, n_frames))
        log("baked %d clips" % len(baked))
        if wanted:
            if cam is None:
                cam = scene.setup_render(args.tile, int(args.tile * 1.2))
            scene_ = bpy.context.scene
            scene_.render.resolution_x, scene_.render.resolution_y = args.tile, int(args.tile * 1.2)
            views = [v for v in args.views.split(",") if v]
            rows = []
            for name, action, slot, n_frames in baked:
                if "all" not in wanted and name not in wanted:
                    continue
                for view in views:
                    shots = []
                    for k in range(args.frames):
                        f = round(k * n_frames / float(args.frames if table[name][1] else args.frames - 1))
                        scene.show(arm, action, slot, min(f, n_frames))
                        scene.aim(cam, view, (0.0, 0.0, dims["height"] * 0.5), dims["height"] * 1.5)
                        path = os.path.join(previews, "_f_%s_%s_%02d.png" % (name, view, k))
                        scene.render(path)
                        shots.append(path)
                    rows.append((name, shots))
            # A few clips to a sheet, one row for each clip and view.
            for i in range(0, len(rows), args.stack):
                group = rows[i:i + args.stack]
                label = "_".join(dict.fromkeys(n for n, _ in group))
                scene.tile([s for _, shots in group for s in shots], args.frames, os.path.join(previews, "clips_%s.png" % label))
                log("sheet: " + label)
            for _, shots in rows:
                for s in shots:
                    os.remove(s)
        if args.export:
            scene.stash(arm, [(n, a, s) for n, a, s, _ in baked])
            if cam is not None:
                bpy.data.objects.remove(cam)
            out = os.path.join(work, "model.glb")
            scene.export_glb(out)
            log("wrote %s (%.1f MB)" % (out, os.path.getsize(out) / 1048576.0))
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(work, args.who + ".blend"))


if __name__ == "__main__":
    try:
        main()
    except Exception:  # noqa: BLE001
        import traceback

        traceback.print_exc()
        sys.exit(1)

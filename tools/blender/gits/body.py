"""Parts both housemates share: the skeleton, hands, legs, boots and the bits of a face.

Each character module supplies a dictionary of measurements (metres) and calls these to add
parts to a meshkit.Builder. The model is built in an A-pose, facing -Y, left side at +X.
"""

import math

import numpy as np

from . import meshkit as mk
from .meshkit import ellipsoid, loft, ring, rot, smoothstep, sphere, tube, unit, w_chain, w_rigid

SPINE = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"]


def skeleton(d):
    """[(name, head, tail, parent)], parents first. Names follow the usual Mixamo ones."""
    bones = []

    def bone(name, head, tail, parent):
        bones.append((name, np.array(head, dtype=float), np.array(tail, dtype=float), parent))

    ny, nz = d["neck"]
    hy, hz = d["head"]
    bone("Hips", (0, 0, d["hips"]), (0, 0, d["spine"]), None)
    bone("Spine", (0, 0, d["spine"]), (0, 0, d["spine1"]), "Hips")
    bone("Spine1", (0, 0, d["spine1"]), (0, 0, d["spine2"]), "Spine")
    bone("Spine2", (0, 0, d["spine2"]), (0, ny, nz), "Spine1")
    bone("Neck", (0, ny, nz), (0, hy, hz), "Spine2")
    bone("Head", (0, hy, hz), (0, hy, d["head_top"]), "Neck")
    a = math.radians(d["arm_deg"])
    for side, sg in (("Left", 1.0), ("Right", -1.0)):
        s = np.array((sg * d["shoulder"][0], 0.0, d["shoulder"][1]))
        along = np.array((sg * math.sin(a), 0.0, -math.cos(a)))
        e = s + along * d["upper"]
        w = e + along * d["fore"]
        k = w + along * d["knuckle"]
        bone(side + "Shoulder", (sg * d["clav"][0], 0, d["clav"][1]), s, "Spine2")
        bone(side + "Arm", s, e, side + "Shoulder")
        bone(side + "ForeArm", e, w, side + "Arm")
        bone(side + "Hand", w, k, side + "ForeArm")
        bone(side + "HandMiddle1", k, k + along * d["finger"], side + "Hand")
        hx, hipz = d["hip"]
        ty, tz = d["toe"]
        bone(side + "UpLeg", (sg * hx, 0, hipz), (sg * hx, 0, d["knee"]), "Hips")
        bone(side + "Leg", (sg * hx, 0, d["knee"]), (sg * hx, 0, d["ankle"]), side + "UpLeg")
        bone(side + "Foot", (sg * hx, 0, d["ankle"]), (sg * hx, ty, tz), side + "Leg")
        bone(side + "ToeBase", (sg * hx, ty, tz), (sg * hx, ty - 0.08, tz), side + "Foot")
    for name, head, tail, parent in d.get("extras", []):
        bone(name, head, tail, parent)
    return bones


def joints(d):
    return {name: head for name, head, _tail, _parent in skeleton(d)}


def arm_frame(d):
    """(rotation, origin) taking the left arm from 'hanging straight down from the origin'
    to where it is in the A-pose."""
    return rot("y", -d["arm_deg"]), np.array((d["shoulder"][0], 0.0, d["shoulder"][1]))


def in_arm(d, geom):
    r3, t = arm_frame(d)
    return mk.moved(geom, r3, t)


def spine_weights(d, widths=(0.04, 0.05, 0.05, 0.035, 0.025)):
    """Blend up the spine by height, for anything worn on the trunk."""
    zs = [d["spine"], d["spine1"], d["spine2"], d["neck"][1], d["head"][1]]
    return w_chain(SPINE, [((0, 0, z), (0, 0, 1), w) for z, w in zip(zs, widths)])


def torso_weights(d, shoulder=0.7):
    """Spine weights, with the shoulders following the collar bones so a shrug shows."""
    base = spine_weights(d)
    sx, sz = d["shoulder"]

    def fn(pts):
        names, W = base(pts)
        pts = np.asarray(pts)
        m = smoothstep(sx * 0.45, sx * 0.95, np.abs(pts[:, 0])) * smoothstep(sz - 0.12, sz - 0.02, pts[:, 2]) * shoulder
        left = np.where(pts[:, 0] > 0, m, 0.0)
        right = np.where(pts[:, 0] <= 0, m, 0.0)
        W = W * (1.0 - m)[:, None]
        return names + ["LeftShoulder", "RightShoulder"], np.concatenate([W, left[:, None], right[:, None]], axis=1)

    return fn


# ------------------------------------------------------------------------------------------
# Arms and hands. Built hanging straight down from the shoulder at the origin (arm along -Z,
# palm facing the thigh at -X, thumb forward at -Y), then swung out into the A-pose.
# ------------------------------------------------------------------------------------------


def add_forearm(b, d, cell, r_elbow, r_wrist, name="forearm"):
    """Bare forearm from the elbow to the wrist, with a ball at the elbow."""
    e = -d["upper"]
    w = e - d["fore"]
    path = [(0, 0, e), (0, 0, e - 0.05), (0, 0, lerp(e, w, 0.6)), (0, 0, w)]
    radii = [r_elbow, r_elbow * 1.02, lerp(r_elbow, r_wrist, 0.6), r_wrist]
    b.add(name, in_arm(d, tube(path, radii, C=12, round0=3, round1=2)), cell, "LeftForeArm", mirror=True)


def lerp(a, b, t):
    return a + (b - a) * t


def add_hand(b, d, cell, scale=1.0):
    s = scale
    w = -(d["upper"] + d["fore"])
    k = w - d["knuckle"]
    palm = ellipsoid((-0.002 * s, -0.002 * s, w - 0.052 * s), (0.023 * s, 0.046 * s, 0.058 * s), C=12, R=8, expo=2.4)
    b.add("palm", in_arm(d, palm), cell, "LeftHand", mirror=True)
    fingers = [(-0.031, 0.060, 0.0128), (-0.0105, 0.068, 0.0132), (0.0105, 0.062, 0.0128), (0.030, 0.050, 0.0118)]
    for i, (y, ln, r) in enumerate(fingers):
        base = np.array((-0.003 * s, y * s, k + 0.006))
        tip = base + unit((-0.22, y * 3.0, -1.0)) * ln * s
        g = tube([base, tip], r * s, C=6, round0=1, round1=2)
        b.add("finger%d" % i, in_arm(d, g), cell, "LeftHandMiddle1", mirror=True)
    base = np.array((-0.006 * s, -0.038 * s, w - 0.032 * s))
    tip = base + unit((-0.35, -0.72, -0.62)) * 0.052 * s
    b.add("thumb", in_arm(d, tube([base, tip], 0.0145 * s, C=6, round0=1, round1=2)), cell, "LeftHand", mirror=True)


# ------------------------------------------------------------------------------------------
# Legs and boots
# ------------------------------------------------------------------------------------------


def add_trouser_legs(b, d, cell, cuff_cell, r_top, r_knee, r_hem, hem_z, cuff_h=0.05, cuff_out=0.007, deep_top=1.22):
    hx, hz = d["hip"]
    kz = d["knee"]
    zs = [hz + 0.01, hz - 0.08, lerp(hz, kz, 0.6), kz + 0.05, kz, kz - 0.05, lerp(kz, hem_z, 0.55), hem_z + 0.02, hem_z]

    def radius(z):
        if z >= kz:
            return lerp(r_knee, r_top, smoothstep(kz, hz, z))
        return lerp(r_hem, r_knee, smoothstep(hem_z, kz, z))

    path = [(hx, 0.0, z) for z in zs]
    rx = np.array([radius(z) for z in zs])
    deep = np.array([lerp(1.06, deep_top, smoothstep(kz + 0.05, hz, z)) for z in zs])
    weights = w_chain(["LeftUpLeg", "LeftLeg"], [((hx, 0, kz), (0, 0, -1), 0.055)])
    b.add("leg", tube(path, rx, rx * deep, C=16, round0=3), cell, weights, mirror=True)
    b.add("knee", ellipsoid((hx, 0.0, kz), (r_knee * 0.98, r_knee * 1.04, r_knee * 0.98), C=12, R=6), cell, "LeftLeg", mirror=True)
    # The turn-up: a band round the hem, a little wider than the leg.
    c = (hx, 0.0, 0.0)
    rings = []
    for z, r in ((hem_z - 0.004, r_hem - 0.012), (hem_z - 0.006, r_hem + cuff_out), (hem_z + cuff_h, r_hem + cuff_out + 0.001), (hem_z + cuff_h + 0.005, r_hem - 0.004)):
        rings.append(ring((c[0], 0.0, z), r, r * 1.06, 16))
    b.add("turnup", loft(rings, wrap_v=True, vs=[0.0, 0.1, 0.9, 1.0, 1.1]), cuff_cell, "LeftLeg", mirror=True)


def boot_weights(d):
    hx = d["hip"][0]
    az = d["ankle"]
    ty = d["toe"][0]

    def fn(pts):
        pts = np.asarray(pts)
        leg = smoothstep(az + 0.01, az + 0.09, pts[:, 2])
        toe = smoothstep(-0.015, 0.03, -(pts[:, 1] - ty)) * (1.0 - smoothstep(az - 0.02, az + 0.02, pts[:, 2]))
        W = np.stack([leg, (1.0 - leg) * (1.0 - toe), (1.0 - leg) * toe], axis=1)
        return ["LeftLeg", "LeftFoot", "LeftToeBase"], W

    return fn


def add_boots(b, d, cell, sole_cell, top_z, length=0.285, half_w=0.064):
    """Chunky round-toed lace-up boots. The ankle is at (hip x, 0, ankle z)."""
    hx = d["hip"][0]
    hl = length / 2.0
    cy = 0.085 - hl  # the heel sits a little behind the ankle

    def outline(z, cyz, hlz, hwz, C=20):
        pts = ring((hx, cyz, z), hwz, hlz, C, expo=2.5)
        # Wider at the ball of the foot than at the heel.
        f = (pts[:, 1] - cyz) / hlz
        pts[:, 0] = hx + (pts[:, 0] - hx) * (1.0 - 0.09 * f)
        return pts

    sole = loft([outline(0.0, cy, hl, half_w), outline(0.034, cy, hl, half_w)], cap0="mid", cap1="mid")
    b.add("sole", sole, sole_cell, boot_weights(d), smooth=False, mirror=True)
    shaft = 0.062
    prof = [
        (0.030, cy, hl - 0.004, half_w - 0.003),
        (0.060, cy, hl - 0.005, half_w - 0.002),
        (0.082, cy + 0.006, hl - 0.014, half_w - 0.004),
        (0.100, cy + 0.03, hl - 0.045, half_w - 0.006),
        (0.118, 0.004, shaft + 0.014, shaft - 0.002),
        (0.150, 0.008, shaft + 0.002, shaft - 0.003),
        (0.200, 0.008, shaft, shaft - 0.002),
        (top_z, 0.008, shaft + 0.001, shaft - 0.001),
    ]
    rings = [outline(z, c, l, w) for z, c, l, w in prof]
    vs = np.array([p[0] for p in prof])
    vs = (vs - vs[0]) / (vs[-1] - vs[0])
    b.add("boot", loft(rings, cap1="mid", vs=vs), cell, boot_weights(d), mirror=True)


# ------------------------------------------------------------------------------------------
# Face
# ------------------------------------------------------------------------------------------


def head_shape(centre, radii, expo=2.3, jaw=0.08, chin=0.012, brow=0.0):
    """Maps unit directions to a head: a rounded block, wider at the cheeks, with a chin."""
    centre = np.asarray(centre, dtype=float)
    radii = np.asarray(radii, dtype=float)

    def f(dirs):
        dirs = np.asarray(dirs, dtype=float)
        p = mk.spow(dirs, 2.0 / expo) * radii
        low = np.clip(-dirs[:, 2], 0.0, 1.0)
        # Cheeks and jowls: widest a third of the way down, back in again at the chin.
        p[:, 0] *= 1.0 + jaw * np.sin(np.pi * np.clip(low * 1.25, 0.0, 1.0)) ** 1.5
        front = np.clip(-dirs[:, 1], 0.0, 1.0)
        p[:, 1] -= chin * front * np.sin(np.pi * np.clip(low * 1.1, 0.0, 1.0))
        p[:, 1] -= brow * front * np.exp(-((dirs[:, 2] - 0.42) / 0.16) ** 2)
        return centre + p

    return f


def add_eyes(b, cell, x, y, z, r, lid_cell=None):
    """Eyeballs with the pupil painted at the pole, which points forward."""
    turn = rot("x", 90.0)
    b.add("eye", ellipsoid((x, y, z), (r, r, r * 0.9), C=16, R=10, R3=turn), cell, "Head", mirror=True)


def add_nose(b, cell, bridge, tip, r_bridge, r_tip, droop=0.0):
    """A big bulbous nose: a tube that swells towards a round tip."""
    bridge = np.asarray(bridge, dtype=float)
    tip = np.asarray(tip, dtype=float)
    ts = [0.0, 0.3, 0.6, 0.85, 1.0]
    path = [lerp(bridge, tip, t) + np.array((0.0, 0.0, -droop * math.sin(math.pi * t))) for t in ts]
    radii = [lerp(r_bridge, r_tip, smoothstep(0.15, 1.0, t)) for t in ts]
    rz = [r * (0.9 if i < len(ts) - 1 else 1.0) for i, r in enumerate(radii)]
    b.add("nose", tube(path, radii, rz, C=14, round0=1, round1=4, ax_hint=(1, 0, 0), ay_hint=(0, 0, 1)), cell, "Head")
    # Nostril wings either side of the tip.
    wing = tip + np.array((r_tip * 0.72, r_tip * 0.75, -r_tip * 0.42))
    b.add("nostril", ellipsoid(wing, (r_tip * 0.5, r_tip * 0.62, r_tip * 0.45), C=10, R=6), cell, "Head", mirror=True)


def add_ears(b, cell, x, y, z, size=1.0, flare=28.0):
    g = ellipsoid((0, 0, 0), (0.011 * size, 0.03 * size, 0.042 * size), C=10, R=7)
    g = mk.moved(g, rot("z", -flare), (x, y, z))
    b.add("ear", g, cell, "Head", mirror=True)


def add_brows(b, cell, pts, radii, flat=0.6):
    """A thick eyebrow along the given points (the left one; it is mirrored)."""
    pts = np.asarray(pts, dtype=float)
    radii = np.asarray(radii, dtype=float)
    g = tube(pts, radii, radii * flat, C=8, round0=1, round1=1, ax_hint=(0, 0, 1), ay_hint=(0, 1, 0))
    b.add("brow", g, cell, "Head", mirror=True)


def paint_eye(cell, iris, lid, lid_drop=0.42, iris_deg=30.0, pupil_deg=14.0):
    """Eye cell: v = 1 is the pole that faces forward; u = 0 (and 1) is the top of the eye."""
    U, V = cell.grids()
    lat = V * 180.0 - 90.0
    ang = 90.0 - lat  # degrees away from straight ahead
    cell.fill((0.95, 0.94, 0.92), 0.25)
    cell.paint(iris, smoothstep(iris_deg + 1.5, iris_deg - 1.5, ang))
    cell.paint(np.array(iris) * 0.45, mk_band(ang, iris_deg, 1.6))
    cell.paint((0.03, 0.02, 0.02), smoothstep(pupil_deg + 1.5, pupil_deg - 1.5, ang))
    # A small highlight, up and to one side of the pupil.
    upness = np.cos(2 * np.pi * U) * np.cos(np.radians(lat))
    sideness = -np.sin(2 * np.pi * U) * np.cos(np.radians(lat))
    spot = np.clip(1.0 - np.sqrt((upness - 0.2) ** 2 + (sideness + 0.16) ** 2) / 0.085, 0.0, 1.0)
    cell.paint((1.0, 1.0, 1.0), np.clip(spot * 3.0, 0, 1))
    # The upper lid, with a dark lash line under it, then a thin lower lid.
    cell.paint((0.12, 0.07, 0.05), smoothstep(lid_drop - 0.07, lid_drop - 0.02, upness))
    cell.paint(lid, smoothstep(lid_drop - 0.02, lid_drop + 0.02, upness), rough=0.6)
    cell.paint(lid, smoothstep(-0.66, -0.72, upness), rough=0.6)


def mk_band(x, centre, half):
    return np.clip(1.0 - np.abs(np.asarray(x) - centre) / half, 0.0, 1.0)

"""Kev: long wavy brown hair, cream shirt with rolled sleeves, loose maroon tie, brown
trousers with turn-ups, black boots. 1.70 m. Matches art/reference/kev-*.png."""

import math

import numpy as np

from . import body
from . import meshkit as mk
from .meshkit import Builder, box, ellipsoid, lerp, loft, ring, smoothstep, sphere, torus, tube, unit, w_chain
from .paint import Atlas, band, blob, fbm

D = dict(
    who="kev",
    height=1.70,
    hips=0.80,
    spine=0.90,
    spine1=1.02,
    spine2=1.14,
    neck=(0.005, 1.315),
    head=(0.005, 1.385),
    head_top=1.60,
    clav=(0.05, 1.225),
    shoulder=(0.19, 1.225),
    arm_deg=45.0,
    upper=0.25,
    fore=0.21,
    knuckle=0.088,
    finger=0.065,
    hip=(0.10, 0.76),
    knee=0.43,
    ankle=0.10,
    toe=(-0.115, 0.03),
    extras=[
        ("Tie", (0.0, -0.085, 1.31), (0.0, -0.19, 1.05), "Spine2"),
        ("Hair", (0.0, 0.03, 1.45), (0.0, 0.13, 1.30), "Head"),
    ],
    # Things the clips need to know about his shape.
    belly=0.21,  # how far the belly comes forward of the spine
    chest=0.15,
    head_c=(0.0, -0.008, 1.505),
    head_r=(0.116, 0.126, 0.152),
    hand_gap=0.0,  # extra room the arms need to clear the body
    arm_out=9.0,  # how far out the arms hang at rest, degrees
)

SKIN = (0.91, 0.69, 0.59)
ROSY = (0.90, 0.50, 0.46)
HAIR = (0.34, 0.22, 0.14)
SHIRT = (0.83, 0.79, 0.68)
TROUSER = (0.41, 0.29, 0.18)

HEAD = body.head_shape(D["head_c"], D["head_r"], expo=2.3, jaw=0.09, chin=0.012)

# (z, half width, front depth, back depth) of the shirt, bottom to top.
TORSO = [
    (0.815, 0.180, 0.158, 0.128),
    (0.845, 0.192, 0.178, 0.136),
    (0.900, 0.206, 0.200, 0.142),
    (0.970, 0.210, 0.208, 0.146),
    (1.050, 0.206, 0.196, 0.148),
    (1.130, 0.200, 0.172, 0.150),
    (1.200, 0.194, 0.150, 0.148),
    (1.250, 0.190, 0.132, 0.140),
    (1.285, 0.168, 0.112, 0.124),
    (1.312, 0.118, 0.090, 0.098),
    (1.332, 0.072, 0.068, 0.072),
]


def torso_front(z):
    zs = [r[0] for r in TORSO]
    return float(np.interp(z, zs, [r[2] for r in TORSO]))


def on_head(az, lat, lift=0.0):
    """A point on the head: az degrees round from the front towards his left, lat degrees up."""
    a, l = math.radians(az), math.radians(lat)
    d = np.array([[math.sin(a) * math.cos(l), -math.cos(a) * math.cos(l), math.sin(l)]])
    p = HEAD(d)[0]
    return p + unit(p - np.array(D["head_c"])) * lift


def hairline(az):
    """Latitude above which hair grows, for an angle round from the front (degrees)."""
    a = np.abs(az)
    return lerp(50.0, -62.0, smoothstep(80.0, 114.0, a)) + 5.0 * np.exp(-((a - 30.0) / 16.0) ** 2)


def hair_shape(dirs):
    dirs = np.asarray(dirs, dtype=float)
    c = np.array(D["head_c"])
    p = HEAD(dirs)
    out = p - c
    out /= np.linalg.norm(out, axis=1)[:, None]
    az = np.degrees(np.arctan2(dirs[:, 0], -dirs[:, 1]))
    lat = np.degrees(np.arcsin(np.clip(dirs[:, 2], -1.0, 1.0)))
    side = smoothstep(30.0, 80.0, np.abs(az))
    thick = 0.024 + 0.030 * smoothstep(60.0, 5.0, lat) * side
    thick += 0.006 * np.sin(np.radians(az * 7.0 + lat * 5.0)) + 0.005 * np.sin(np.radians(az * 3.0 - lat * 9.0))
    thick -= 0.010 * np.exp(-(az / 7.0) ** 2) * smoothstep(40.0, 60.0, lat)  # the parting
    grows = smoothstep(-7.0, 7.0, lat - hairline(az))
    return p + out * (grows * thick - (1.0 - grows) * 0.014)[:, None]


def paint(at):
    """Paint every cell of the atlas. Returns the cells by name."""
    c = {}
    c["head"] = at.cell("head", 384, 256, SKIN, 0.62)
    c["torso"] = at.cell("torso", 320, 256, SHIRT, 0.85)
    c["trousers"] = at.cell("trousers", 192, 256, TROUSER, 0.9)
    c["tie"] = at.cell("tie", 64, 256, (0.37, 0.11, 0.17), 0.6)
    c["hair"] = at.cell("hair", 256, 192, HAIR, 0.7)
    c["boot"] = at.cell("boot", 192, 192, (0.075, 0.075, 0.085), 0.32)
    c["seat"] = at.cell("seat", 192, 128, TROUSER, 0.9)
    c["skin"] = at.cell("skin", 96, 96, SKIN, 0.62)
    c["nose"] = at.cell("nose", 96, 96, SKIN, 0.5)
    c["eye"] = at.cell("eye", 96, 96, (0.95, 0.94, 0.92), 0.25)
    c["shirt"] = at.cell("shirt", 96, 96, SHIRT, 0.85)
    c["turnup"] = at.cell("turnup", 96, 64, (0.46, 0.34, 0.22), 0.9)
    c["belt"] = at.cell("belt", 256, 48, (0.36, 0.20, 0.12), 0.5)
    c["buckle"] = at.cell("buckle", 48, 48, (0.68, 0.60, 0.38), 0.3)
    c["sole"] = at.cell("sole", 96, 48, (0.15, 0.12, 0.09), 0.6)
    c["brow"] = at.cell("brow", 48, 48, (0.22, 0.13, 0.08), 0.7)

    # ---- face ----
    h = c["head"]
    U, V = h.grids()
    az = (U - 0.5) * 360.0
    lat = V * 180.0 - 90.0
    aa = np.abs(az)
    h.grain(11, 0.025, (20, 30))
    for sgn in (-1.0, 1.0):
        h.paint(ROSY, 0.42 * blob(az, lat, sgn * 40.0, -6.0, 24.0, 17.0, 0.8))
    top = lerp(-13.0, 10.0, smoothstep(45.0, 95.0, aa))
    stubble = smoothstep(top + 7.0, top - 7.0, lat) * smoothstep(118.0, 88.0, aa)
    speck = fbm(h.h, h.w, 60, 90, 5, 2)
    h.paint((0.40, 0.29, 0.24), stubble * (0.38 + 0.3 * speck))
    mouth = -27.0 + 2.6 * (az / 25.0) ** 2
    h.paint((0.84, 0.50, 0.46), 0.55 * blob(az, lat, 0.0, -31.0, 15.0, 3.6, 0.6))
    h.paint((0.36, 0.14, 0.13), band(lat, mouth, 0.7, 0.9) * smoothstep(26.0, 22.0, aa))
    h.shade(1.0 - 0.14 * smoothstep(-58.0, -75.0, lat))
    grows = smoothstep(-2.0, 2.0, lat - hairline(az))
    h.paint(HAIR, grows, rough=0.7)

    # ---- shirt ----
    t = c["torso"]
    U, V = t.grids()
    weave = fbm(t.h, t.w, 50, 70, 3, 2)
    t.shade(1.0 + (weave - 0.5) * 0.07)
    t.shade(1.0 - 0.08 * band(U, 0.5, 0.0, 0.004) - 0.05 * band(np.abs(U - 0.5), 0.017, 0.0, 0.004))
    # Chest pocket on his left, as a stitched outline with a slightly darker patch.
    z0, z1 = TORSO[0][0], TORSO[-1][0]
    vz = lambda z: (z - z0) / (z1 - z0)  # noqa: E731
    pu, pv, pw, ph = 0.615, vz(1.155), 0.036, vz(1.155) - vz(1.105)
    inside = band(U, pu, pw, 0.004) * band(V, pv, ph, 0.006)
    edge = inside * (1.0 - band(U, pu, pw - 0.006, 0.003) * band(V, pv - 0.004, ph - 0.01, 0.004))
    t.shade(1.0 - 0.04 * inside - 0.16 * edge)
    t.shade(1.0 - 0.12 * smoothstep(0.06, 0.0, V))
    # Side seams and a little shadow under the arms.
    t.shade(1.0 - 0.05 * band(np.abs(U - 0.5), 0.25, 0.0, 0.006))
    c["shirt"].grain(4, 0.035, (30, 30))

    # ---- tie ----
    k = c["tie"]
    U, V = k.grids()
    phase = np.mod(V * 15.0 + U * 1.7, 1.0)
    k.paint((0.20, 0.07, 0.12), band(phase, 0.25, 0.2, 0.05))
    k.paint((0.80, 0.70, 0.68), band(phase, 0.72, 0.035, 0.03))
    k.grain(8, 0.05, (60, 16))

    # ---- hair ----
    r = c["hair"]
    streak = fbm(r.h, r.w, 3, 56, 21, 3)
    r.shade(0.72 + 0.62 * streak)
    r.shade(1.0 + 0.2 * (fbm(r.h, r.w, 6, 6, 9, 2) - 0.5))

    # ---- trousers ----
    for name, seed in (("trousers", 31), ("seat", 37)):
        tr = c[name]
        U, V = tr.grids()
        tr.shade(0.93 + 0.14 * fbm(tr.h, tr.w, 10, 44, seed, 3))
        tr.shade(1.0 - 0.14 * band(np.abs(U - 0.5), 0.25, 0.0, 0.007))  # side seams
    s = c["seat"]
    U, V = s.grids()
    s.shade(1.0 - 0.16 * band(U, 0.5, 0.0, 0.006) * smoothstep(0.95, 0.5, V))  # fly
    back = np.minimum(U, 1.0 - U)  # back pockets, either side of the seam at u = 0 / 1
    pocket = band(back, 0.085, 0.045, 0.004) * band(V, 0.52, 0.2, 0.01)
    rim = pocket * (1.0 - band(back, 0.085, 0.039, 0.003) * band(V, 0.52, 0.185, 0.008))
    s.shade(1.0 - 0.16 * rim)
    tr = c["trousers"]
    U, V = tr.grids()
    tr.shade(1.0 + 0.10 * blob(U, V, 0.5, 0.52, 0.14, 0.09, 0.9))  # worn knees
    tu = c["turnup"]
    tu.shade(0.92 + 0.16 * fbm(tu.h, tu.w, 8, 30, 41, 2))

    # ---- belt and boots ----
    bl = c["belt"]
    U, V = bl.grids()
    bl.shade(1.0 + 0.25 * band(np.abs(V - 0.5), 0.36, 0.0, 0.06))
    bl.shade(0.9 + 0.2 * fbm(bl.h, bl.w, 6, 40, 51, 2))
    paint_boot(c["boot"], c["sole"])

    # ---- small things ----
    n = c["nose"]
    U, V = n.grids()
    n.paint(ROSY, 0.85 * smoothstep(0.15, 0.75, V))
    c["skin"].grain(13, 0.03, (20, 20))
    body.paint_eye(c["eye"], (0.36, 0.23, 0.12), SKIN, lid_drop=0.66)
    return c


def paint_boot(boot, sole):
    U, V = boot.grids()
    front = np.abs(U - 0.5)
    # The tongue and laces up the front, from the instep to the top.
    up = smoothstep(0.30, 0.36, V)
    boot.paint((0.12, 0.12, 0.13), band(front, 0.0, 0.05, 0.01) * up, rough=0.6)
    rungs = band(np.mod(V * 11.0, 1.0), 0.5, 0.12, 0.08)
    boot.paint((0.20, 0.20, 0.21), rungs * band(front, 0.0, 0.062, 0.006) * up, rough=0.7)
    boot.paint((0.42, 0.40, 0.36), band(np.mod(V * 11.0, 1.0), 0.5, 0.1, 0.1) * band(front, 0.068, 0.006, 0.006) * up)
    # Yellow welt stitching just above the sole.
    dash = band(np.mod(U * 44.0, 1.0), 0.5, 0.28, 0.08)
    boot.paint((0.84, 0.70, 0.22), dash * band(V, 0.03, 0.012, 0.01), rough=0.7)
    boot.shade(1.0 + 0.5 * blob(U, V, 0.5, 0.2, 0.2, 0.12, 0.9))  # shine on the toe cap
    U, V = sole.grids()
    sole.shade(1.0 - 0.25 * band(np.mod(V * 4.0, 1.0), 0.5, 0.08, 0.1))


def build(at):
    b = Builder()
    c = paint(at)
    tw = body.torso_weights(D)
    sw = body.spine_weights(D)
    hc = np.array(D["head_c"])

    # ---- shirt body ----
    z0, z1 = TORSO[0][0], TORSO[-1][0]
    rings = [ring((0.0, 0.0, z), hw, back, 36, expo=2.35, ry_front=front) for z, hw, front, back in TORSO]
    vs = [(row[0] - z0) / (z1 - z0) for row in TORSO]
    b.add("torso", loft(rings, vs=vs, cap0="mid", cap1="mid"), c["torso"], tw)

    # ---- collar: a folded band, open at the front, with two points ----
    C = 32
    a = 2.0 * math.pi * np.arange(C) / C
    az = np.degrees(np.arctan2(-np.sin(a), -np.cos(a)))  # 0 at the front
    gap = smoothstep(20.0, 8.0, np.abs(az))
    point = np.exp(-((np.abs(az) - 30.0) / 15.0) ** 2)

    def collar_ring(radius, z):
        radius = np.broadcast_to(radius, (C,))
        z = np.broadcast_to(z, (C,))
        return np.stack([-np.sin(a) * radius, 0.004 + np.cos(a) * radius * 0.96, z], axis=1)

    outer_r = lerp(0.094 + 0.022 * point, 0.066, gap)
    outer_z = lerp(1.318 - 0.036 * point, 1.345, gap)
    rings = [collar_ring(0.0615, 1.366), collar_ring(0.076, 1.362), collar_ring(outer_r, outer_z), collar_ring(0.06, 1.325)]
    b.add("collar", loft(rings, wrap_v=True), c["shirt"], tw)

    # ---- tie: a knot at the collar and a flat blade down the belly ----
    knot = ellipsoid((0.0, -0.081, 1.312), (0.021, 0.016, 0.023), C=10, R=6, expo=2.8)
    b.add("knot", knot, c["tie"], tw)
    zs = [1.305, 1.25, 1.18, 1.10, 1.02, 0.95, 0.905]
    widths = [0.016, 0.021, 0.026, 0.031, 0.036, 0.039, 0.039]
    rings = []
    for z, w in zip(zs, widths):
        y = -torso_front(z) - 0.011
        x = 0.006 * (1.305 - z) / 0.4
        rings.append(np.array([(x - w, y, z), (x + w, y, z), (x + w, y + 0.007, z), (x - w, y + 0.007, z)]))
    tip = (0.006, -torso_front(0.86) - 0.008, 0.858)
    vs = [(zs[0] - z) / (zs[0] - 0.858) for z in zs]
    blade = mk.grid(np.stack(rings), us=[0.0, 1.0, 1.0, 0.0, 0.0], vs=vs, cap0="mid", cap1=tip)
    b.add("tie", blade, c["tie"], "Tie", smooth=False)

    # ---- belt and buckle ----
    rings = []
    for z, grow in ((0.816, -0.014), (0.814, 0.0), (0.866, 0.0), (0.868, -0.014)):
        rings.append(ring((0.0, 0.0, z), 0.203 + grow, 0.160 + grow, 36, expo=2.35, ry_front=0.184 + grow))
    b.add("belt", loft(rings, wrap_v=True, vs=[0.0, 0.1, 0.9, 1.0, 1.1]), c["belt"], sw)
    b.add("buckle", box((0.0, -0.187, 0.841), (0.026, 0.006, 0.021)), c["buckle"], sw, smooth=False)

    # ---- trousers: the seat, then the legs ----
    seat = [(0.862, 0.186, 0.164, 0.138), (0.820, 0.196, 0.170, 0.150), (0.770, 0.200, 0.152, 0.152), (0.720, 0.198, 0.138, 0.142), (0.670, 0.166, 0.100, 0.110), (0.638, 0.100, 0.070, 0.080)]
    rings = [ring((0.0, 0.0, z), hw, back, 32, expo=2.3, ry_front=front) for z, hw, front, back in reversed(seat)]
    vs = [(row[0] - 0.638) / (0.862 - 0.638) for row in reversed(seat)]
    b.add("seat", loft(rings, vs=vs, cap0=(0.0, 0.0, 0.622), cap1="mid"), c["seat"], sw)
    body.add_trouser_legs(b, D, c["trousers"], c["turnup"], r_top=0.098, r_knee=0.084, r_hem=0.076, hem_z=0.225, deep_top=1.08)
    body.add_boots(b, D, c["boot"], c["sole"], top_z=0.255)

    # ---- arms: sleeve to just above the elbow with a thick rolled cuff, then bare forearm ----
    path = [(0, 0, 0), (0, 0, -0.07), (0, 0, -0.15), (0, 0, -0.215)]
    sleeve = tube(path, [0.070, 0.068, 0.064, 0.060], C=14, round0=4)
    b.add("sleeve", body.in_arm(D, sleeve), c["shirt"], "LeftArm", mirror=True)
    cuff = torus((0.0, 0.0, -0.198), 0.062, 0.019, C=14, S=8, squash=1.35)
    b.add("cuff", body.in_arm(D, cuff), c["shirt"], "LeftArm", mirror=True)
    body.add_forearm(b, D, c["skin"], 0.052, 0.040)
    body.add_hand(b, D, c["skin"], scale=1.22)

    # ---- neck and head ----
    neck = tube([(0.0, 0.004, 1.30), (0.0, 0.004, 1.36), (0.0, 0.002, 1.43)], [0.060, 0.057, 0.058], C=14)
    b.add("neck", neck, c["skin"], sw)
    b.add("head", sphere(HEAD, C=40, R=26), c["head"], "Head")
    eye_r = 0.031
    p = on_head(20.5, 16.5)
    eye = p - unit(p - hc) * eye_r * 0.5
    body.add_eyes(b, c["eye"], eye[0], eye[1], eye[2], eye_r)
    body.add_nose(b, c["nose"], (0.0, -0.116, 1.566), (0.0, -0.192, 1.494), 0.017, 0.042)
    ear = on_head(92.0, -3.0, 0.004)
    body.add_ears(b, c["skin"], ear[0], ear[1], ear[2], size=1.12, flare=30.0)
    brow = [on_head(azd, latd, 0.003) for azd, latd in ((6.5, 38.0), (17.0, 43.0), (30.0, 43.0), (43.0, 36.0))]
    body.add_brows(b, c["brow"], brow, [0.007, 0.012, 0.012, 0.007])

    # ---- hair: a thick cap, then a wavy curtain round the back down to the shoulders ----
    b.add("hair", sphere(hair_shape, C=44, R=28), c["hair"], "Head")
    hair_w = w_chain(["Head", "Hair"], [((0.0, 0.0, 1.455), (0, 0, -1), 0.05)])
    start, N, R = 97.0, 40, 10
    outer = np.empty((R, N, 3))
    inner = np.empty((R, N, 3))
    for i in range(N):
        azd = lerp(start, 360.0 - start, i / (N - 1.0))  # round the back, from his left ear to his right
        a0 = math.radians(azd)
        dev = 180.0 - abs(azd - 180.0)
        base = HEAD(np.array([[math.sin(a0), -math.cos(a0), 0.0]]))[0]
        r_base = math.hypot(base[0], base[1] - hc[1])
        edge = float(smoothstep(0.0, 16.0, dev - start))
        z_bot = lerp(1.318, 1.24, float(smoothstep(100.0, 160.0, dev))) + 0.017 * math.sin(5.0 * a0 + 1.0) + 0.011 * math.sin(11.0 * a0)
        for j in range(R):
            t = j / (R - 1.0)
            z = lerp(1.565, z_bot, t)
            wavy = 0.013 * math.sin(6.0 * a0 + 9.0 * t + 0.5) * (0.3 + 0.7 * t) + 0.008 * math.sin(13.0 * a0 - 7.0 * t)
            r_out = r_base + (0.016 + 0.034 * t + wavy) * (0.45 + 0.55 * edge) + 0.022 * edge
            # The front edges start tucked under the cap, so no slab shows beside the ear.
            r_out -= 0.034 * (1.0 - edge) * float(smoothstep(0.6, 0.3, t))
            r_in = r_out - (0.012 + 0.04 * edge)
            # Flick the ends outwards a little.
            r_out += 0.02 * smoothstep(0.75, 1.0, t)
            outer[j, i] = (math.sin(a0) * r_out, hc[1] - math.cos(a0) * r_out, z)
            inner[j, i] = (math.sin(a0) * r_in, hc[1] - math.cos(a0) * r_in, z + 0.012 * t)
    b.add("hair_long", mk.shell(outer, inner), c["hair"], hair_w)
    return b


def make():
    at = Atlas(1024)
    b = build(at)
    return b, at, body.skeleton(D), D

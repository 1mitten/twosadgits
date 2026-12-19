"""Baz: bald, round tortoiseshell glasses, stubble, an olive hooded puffer jacket open over a
white T-shirt and a belly, navy jeans with turn-ups, black boots. 1.62 m.
Matches art/reference/baz-*.png."""

import math

import numpy as np

from . import body
from . import meshkit as mk
from .meshkit import Builder, ellipsoid, lerp, loft, ring, smoothstep, sphere, spow, torus, tube, unit
from .paint import Atlas, band, blob, fbm

D = dict(
    who="baz",
    height=1.62,
    hips=0.74,
    spine=0.84,
    spine1=0.96,
    spine2=1.08,
    neck=(0.005, 1.265),
    head=(0.005, 1.33),
    head_top=1.62,
    clav=(0.05, 1.19),
    shoulder=(0.225, 1.19),
    arm_deg=45.0,
    upper=0.235,
    fore=0.205,
    knuckle=0.088,
    finger=0.065,
    hip=(0.105, 0.70),
    knee=0.40,
    ankle=0.10,
    toe=(-0.115, 0.03),
    extras=[],
    # Things the clips need to know about his shape.
    belly=0.28,  # how far the belly comes forward of the spine
    chest=0.20,
    head_c=(0.0, -0.008, 1.468),
    head_r=(0.122, 0.132, 0.152),
    arm_out=15.0,  # the jacket keeps his arms well out from his sides
    fat=1.0,
    groin_fwd=0.235,
    groin_up=0.0,
    back=0.21,  # how high the spine is off the floor when he lies on his back (jacket and hood)
)

SKIN = (0.89, 0.68, 0.59)
ROSY = (0.91, 0.54, 0.50)
OLIVE = (0.30, 0.33, 0.17)
TEE = (0.91, 0.90, 0.87)
DENIM = (0.09, 0.11, 0.19)

HEAD = body.head_shape(D["head_c"], D["head_r"], expo=2.2, jaw=0.10, chin=0.010)
EXPO = 2.4

# (z, half width, front depth, back depth) of the T-shirt, hem to neck.
TORSO = [
    (0.715, 0.230, 0.222, 0.176),
    (0.745, 0.238, 0.250, 0.180),
    (0.800, 0.244, 0.272, 0.184),
    (0.870, 0.246, 0.280, 0.186),
    (0.950, 0.240, 0.268, 0.184),
    (1.030, 0.230, 0.235, 0.180),
    (1.130, 0.222, 0.200, 0.172),
    (1.190, 0.214, 0.170, 0.160),
    (1.230, 0.190, 0.140, 0.140),
    (1.262, 0.130, 0.105, 0.108),
    (1.285, 0.080, 0.078, 0.080),
]

# The outside of the jacket, hem to collar: (z, half width, front depth, back depth).
JACKET = [
    (0.585, 0.258, 0.252, 0.208),
    (0.660, 0.272, 0.288, 0.222),
    (0.745, 0.282, 0.300, 0.226),
    (0.800, 0.288, 0.316, 0.230),
    (0.870, 0.290, 0.324, 0.232),
    (0.950, 0.286, 0.312, 0.232),
    (1.030, 0.278, 0.280, 0.228),
    (1.130, 0.270, 0.246, 0.220),
    (1.190, 0.264, 0.216, 0.210),
    (1.235, 0.240, 0.186, 0.190),
    (1.268, 0.190, 0.152, 0.160),
    (1.295, 0.140, 0.122, 0.130),
]
HEM = JACKET[0][0]
BAND = 0.12  # height of one quilted band
BANDS = 5
# Half the gap between the jacket's front edges, by height: the belly pushes them apart.
EDGE_Z = [0.585, 0.70, 0.87, 1.00, 1.13, 1.235, 1.295]
EDGE_X = [0.105, 0.118, 0.132, 0.118, 0.098, 0.088, 0.078]


def on_head(az, lat, lift=0.0):
    """A point on the head: az degrees round from the front towards his left, lat degrees up."""
    a, l = math.radians(az), math.radians(lat)
    d = np.array([[math.sin(a) * math.cos(l), -math.cos(a) * math.cos(l), math.sin(l)]])
    p = HEAD(d)[0]
    return p + unit(p - np.array(D["head_c"])) * lift


def jacket_rows():
    """Heights of the jacket's rings: four to a quilted band, then the collar."""
    zs = [HEM + BAND * k / 4.0 for k in range(BANDS * 4 + 1)]
    return zs + [1.235, 1.268, 1.295]


def jacket_surface(n=40, inset=0.0):
    """(rings, n, 3): the jacket from his left front edge, round the back, to his right."""
    zs = jacket_rows()
    tz = [r[0] for r in JACKET]
    out = np.empty((len(zs), n, 3))
    for j, z in enumerate(zs):
        hw, front, back = (float(np.interp(z, tz, [r[k] for r in JACKET])) for k in (1, 2, 3))
        # Each band puffs out between its seams.
        k = (z - HEM) / BAND
        puff = abs(math.sin(math.pi * k)) ** 0.55 if k < BANDS else 1.0
        pinch = 0.030 * (1.0 - puff) * (0.0 if j == 0 else 1.0)
        xe = float(np.interp(z, EDGE_Z, EDGE_X))
        a0 = math.asin(min(1.0, xe / hw) ** (EXPO / 2.0))
        hw, front, back = hw - pinch - inset, front - pinch - inset, back - pinch - inset
        for i in range(n):
            a = lerp(a0, 2.0 * math.pi - a0, i / (n - 1.0))
            s, c = math.sin(a), math.cos(a)
            x = hw * float(spow(s, 2.0 / EXPO))
            y = -(front if c > 0 else back) * float(spow(c, 2.0 / EXPO))
            out[j, i] = (x, y, z)
    return out


def jacket_weights():
    """The trunk's weights, with the skirt of the jacket following the thighs like a coat."""
    base = body.torso_weights(D)
    hz = D["hip"][1]

    def fn(pts):
        names, W = base(pts)
        pts = np.asarray(pts)
        m = smoothstep(hz + 0.04, HEM, pts[:, 2]) * 0.6 * smoothstep(0.0, 0.08, np.abs(pts[:, 0]))
        left = np.where(pts[:, 0] > 0, m, 0.0)
        right = np.where(pts[:, 0] <= 0, m, 0.0)
        W = W * (1.0 - m)[:, None]
        return names + ["LeftUpLeg", "RightUpLeg"], np.concatenate([W, left[:, None], right[:, None]], axis=1)

    return fn


def paint(at):
    c = {}
    c["jacket"] = at.cell("jacket", 512, 320, OLIVE, 0.78)
    c["head"] = at.cell("head", 384, 256, SKIN, 0.78)
    c["tee"] = at.cell("tee", 256, 256, TEE, 0.9)
    c["jeans"] = at.cell("jeans", 192, 256, DENIM, 0.85)
    c["seat"] = at.cell("seat", 192, 128, DENIM, 0.85)
    c["boot"] = at.cell("boot", 192, 192, (0.075, 0.075, 0.085), 0.32)
    c["sleeve"] = at.cell("sleeve", 128, 192, OLIVE, 0.78)
    c["olive"] = at.cell("olive", 96, 96, OLIVE, 0.78)
    c["lining"] = at.cell("lining", 48, 48, (0.15, 0.17, 0.10), 0.8)
    c["cuff"] = at.cell("cuff", 96, 32, (0.21, 0.24, 0.13), 0.9)
    c["skin"] = at.cell("skin", 96, 96, SKIN, 0.6)
    c["nose"] = at.cell("nose", 96, 96, SKIN, 0.5)
    c["eye"] = at.cell("eye", 96, 96, (0.95, 0.94, 0.92), 0.25)
    c["turnup"] = at.cell("turnup", 96, 64, (0.17, 0.21, 0.33), 0.85)
    c["sole"] = at.cell("sole", 96, 48, (0.15, 0.12, 0.09), 0.6)
    c["brow"] = at.cell("brow", 48, 48, (0.20, 0.13, 0.09), 0.7)
    c["frame"] = at.cell("frame", 64, 64, (0.42, 0.20, 0.08), 0.3)

    # ---- face: bald, with stubble round the jaw and a shadow where the hair would be ----
    h = c["head"]
    U, V = h.grids()
    az = (U - 0.5) * 360.0
    lat = V * 180.0 - 90.0
    aa = np.abs(az)
    h.grain(11, 0.025, (20, 30))
    for sgn in (-1.0, 1.0):
        h.paint(ROSY, 0.40 * blob(az, lat, sgn * 42.0, -8.0, 24.0, 17.0, 0.8))
    top = lerp(-11.0, 12.0, smoothstep(45.0, 95.0, aa))
    stubble = smoothstep(top + 7.0, top - 7.0, lat) * smoothstep(120.0, 90.0, aa)
    speck = fbm(h.h, h.w, 60, 90, 5, 2)
    h.paint((0.42, 0.33, 0.29), stubble * (0.42 + 0.3 * speck))
    scalp = smoothstep(62.0, 100.0, aa) * smoothstep(52.0, 30.0, lat) * smoothstep(-40.0, -20.0, lat)
    h.paint((0.62, 0.50, 0.45), scalp * (0.20 + 0.14 * speck))
    mouth = -29.0 + 2.2 * (az / 25.0) ** 2
    h.paint((0.84, 0.52, 0.48), 0.5 * blob(az, lat, 0.0, -33.0, 16.0, 3.6, 0.6))
    h.paint((0.36, 0.15, 0.14), band(lat, mouth, 0.7, 0.9) * smoothstep(27.0, 23.0, aa))
    h.shade(1.0 - 0.14 * smoothstep(-58.0, -75.0, lat))

    # ---- T-shirt ----
    t = c["tee"]
    U, V = t.grids()
    t.shade(1.0 + (fbm(t.h, t.w, 9, 6, 3, 3) - 0.5) * 0.10)
    t.shade(1.0 - 0.10 * smoothstep(0.05, 0.0, V) - 0.07 * band(V, 0.045, 0.004, 0.004))  # hem
    t.shade(1.0 - 0.10 * smoothstep(0.93, 1.0, V))  # neck band

    # ---- jacket: u from his left front edge round the back to his right; v up from the hem ----
    j = c["jacket"]
    U, V = j.grids()
    rows = len(jacket_rows()) - 1.0
    j.shade(0.92 + 0.16 * fbm(j.h, j.w, 14, 22, 9, 3))
    for k in range(1, BANDS + 1):
        v = k * 4.0 / rows
        j.shade(1.0 - 0.34 * band(V, v, 0.0, 0.010) + 0.07 * band(V, v - 0.035, 0.0, 0.03))
    j.shade(1.0 - 0.22 * smoothstep(0.03, 0.0, V))  # hem
    edge = np.minimum(U, 1.0 - U)
    j.shade(1.0 - 0.20 * band(edge, 0.045, 0.0, 0.004))  # the placket's stitch line
    j.paint((0.19, 0.21, 0.11), band(edge, 0.0, 0.005, 0.003))  # the edge, and the lining just inside it
    snaps = band(np.mod(V * rows / 2.0 + 0.5, 1.0), 0.5, 0.045, 0.02) * band(edge, 0.024, 0.006, 0.003)
    j.paint((0.55, 0.52, 0.42), snaps, rough=0.3)
    # A big flapped pocket low on each front panel.
    pu, pw = 0.135, 0.062
    v0, v1 = 1.4 / rows, 6.2 / rows
    inside = band(edge, pu, pw, 0.004) * band(V, (v0 + v1) / 2.0, (v1 - v0) / 2.0, 0.004)
    outline = inside * (1.0 - band(edge, pu, pw - 0.007, 0.003) * band(V, (v0 + v1) / 2.0, (v1 - v0) / 2.0 - 0.012, 0.004))
    flap = band(edge, pu, pw + 0.004, 0.004) * band(V, v1 - 0.045, 0.0, 0.008)
    j.shade(1.0 - 0.05 * inside - 0.24 * outline - 0.26 * flap)
    j.shade(1.0 - 0.10 * band(np.abs(U - 0.5), 0.27, 0.0, 0.004))  # side seams

    s = c["sleeve"]
    U, V = s.grids()
    s.shade(0.92 + 0.16 * fbm(s.h, s.w, 8, 12, 19, 3))
    c["olive"].shade(0.9 + 0.2 * fbm(96, 96, 6, 8, 23, 3))
    k = c["cuff"]
    U, V = k.grids()
    k.shade(1.0 - 0.3 * band(np.mod(U * 26.0, 1.0), 0.5, 0.12, 0.2))

    # ---- jeans ----
    for name, seed in (("jeans", 31), ("seat", 37)):
        tr = c[name]
        U, V = tr.grids()
        tr.shade(0.9 + 0.2 * fbm(tr.h, tr.w, 10, 60, seed, 3))
        tr.paint((0.42, 0.30, 0.14), 0.55 * band(np.abs(U - 0.5), 0.25, 0.0, 0.006))  # tan side seams
    tr = c["jeans"]
    U, V = tr.grids()
    tr.paint((0.20, 0.25, 0.40), 0.35 * blob(U, V, 0.5, 0.60, 0.16, 0.20, 0.9))  # faded thighs
    tu = c["turnup"]
    U, V = tu.grids()
    tu.shade(0.9 + 0.2 * fbm(tu.h, tu.w, 8, 30, 41, 2))
    tu.paint((0.42, 0.30, 0.14), 0.5 * band(V, 0.9, 0.0, 0.05))

    from .kev import paint_boot

    paint_boot(c["boot"], c["sole"])

    # ---- small things ----
    n = c["nose"]
    U, V = n.grids()
    n.paint(ROSY, 0.7 * smoothstep(0.2, 0.8, V))
    c["skin"].grain(13, 0.03, (20, 20))
    body.paint_eye(c["eye"], (0.30, 0.22, 0.14), SKIN, lid_drop=0.60)
    f = c["frame"]
    f.paint((0.16, 0.07, 0.03), smoothstep(0.45, 0.62, fbm(f.h, f.w, 7, 7, 61, 2)))
    return c


def build(at):
    b = Builder()
    c = paint(at)
    tw = body.torso_weights(D)
    sw = body.spine_weights(D)
    hc = np.array(D["head_c"])

    # ---- T-shirt over the belly ----
    z0, z1 = TORSO[0][0], TORSO[-1][0]
    rings = [ring((0.0, 0.0, z), hw, back, 36, expo=EXPO, ry_front=front) for z, hw, front, back in TORSO]
    vs = [(row[0] - z0) / (z1 - z0) for row in TORSO]
    b.add("tee", loft(rings, vs=vs, cap0="mid", cap1="mid"), c["tee"], tw)

    # ---- the puffer: a thick quilted shell, open down the front ----
    outer = jacket_surface()
    inner = jacket_surface(inset=0.028)
    b.add("jacket", mk.shell(outer, inner), c["jacket"], jacket_weights())

    # The hood lies in a heap behind his neck, and its rim comes round as a fat collar.
    side = [(0.092, -0.150, 1.150), (0.112, -0.120, 1.215), (0.132, -0.040, 1.272), (0.128, 0.050, 1.292), (0.080, 0.128, 1.300)]
    path = side + [(0.0, 0.150, 1.302)] + [(-x, y, z) for x, y, z in reversed(side)]
    half = [0.030, 0.040, 0.047, 0.052, 0.055]
    radii = half + [0.056] + half[::-1]
    b.add("collar", tube(path, radii, C=10, ax_hint=(0, 0, 1), ay_hint=(0, 1, 0), round0=3, round1=3), c["olive"], tw)
    b.add("hood", ellipsoid((0.0, 0.178, 1.195), (0.172, 0.085, 0.122), C=18, R=10, expo=2.3), c["olive"], tw)

    # ---- sleeves: two fat quilted sections and an elastic cuff ----
    e = -D["upper"]
    w = e - D["fore"]
    path = [(0, 0, 0), (0, 0, -0.055), (0, 0, -0.105), (0, 0, -0.122), (0, 0, -0.175), (0, 0, e + 0.005)]
    b.add("sleeve_up", body.in_arm(D, tube(path, [0.090, 0.097, 0.090, 0.083, 0.093, 0.085], C=14, round0=4)), c["sleeve"], "LeftArm", mirror=True)
    path = [(0, 0, e), (0, 0, e - 0.05), (0, 0, e - 0.092), (0, 0, e - 0.106), (0, 0, e - 0.150), (0, 0, w + 0.022)]
    b.add("sleeve_low", body.in_arm(D, tube(path, [0.086, 0.091, 0.083, 0.077, 0.083, 0.062], C=14, round0=3, round1=1)), c["sleeve"], "LeftForeArm", mirror=True)
    b.add("cuff", body.in_arm(D, torus((0.0, 0.0, w + 0.016), 0.043, 0.017, C=14, S=8, squash=1.3)), c["cuff"], "LeftForeArm", mirror=True)
    body.add_hand(b, D, c["skin"], scale=1.2)

    # ---- jeans and boots ----
    seat = [(0.800, 0.214, 0.200, 0.166), (0.760, 0.222, 0.204, 0.172), (0.710, 0.222, 0.180, 0.172), (0.660, 0.214, 0.152, 0.158), (0.615, 0.180, 0.108, 0.120), (0.585, 0.110, 0.074, 0.084)]
    rings = [ring((0.0, 0.0, z), hw, back, 32, expo=2.3, ry_front=front) for z, hw, front, back in reversed(seat)]
    vs = [(row[0] - 0.585) / (0.800 - 0.585) for row in reversed(seat)]
    b.add("seat", loft(rings, vs=vs, cap0=(0.0, 0.0, 0.570), cap1="mid"), c["seat"], sw)
    body.add_trouser_legs(b, D, c["jeans"], c["turnup"], r_top=0.106, r_knee=0.092, r_hem=0.084, hem_z=0.215, deep_top=1.08)
    body.add_boots(b, D, c["boot"], c["sole"], top_z=0.25)

    # ---- neck and head ----
    neck = tube([(0.0, 0.004, 1.25), (0.0, 0.004, 1.31), (0.0, 0.002, 1.39)], [0.072, 0.068, 0.068], C=14)
    b.add("neck", neck, c["skin"], sw)
    b.add("head", sphere(HEAD, C=40, R=26), c["head"], "Head")
    eye_r = 0.030
    p = on_head(20.5, 14.0)
    eye = p - unit(p - hc) * eye_r * 0.5
    body.add_eyes(b, c["eye"], eye[0], eye[1], eye[2], eye_r)
    zc = hc[2]
    body.add_nose(b, c["nose"], (0.0, -0.122, zc + 0.052), (0.0, -0.186, zc - 0.012), 0.017, 0.034)
    ear = on_head(92.0, -4.0, 0.004)
    body.add_ears(b, c["skin"], ear[0], ear[1], ear[2], size=1.3, flare=34.0)
    brow = [on_head(azd, latd, 0.004) for azd, latd in ((7.0, 37.0), (17.0, 42.0), (30.0, 42.0), (43.0, 35.0))]
    body.add_brows(b, c["brow"], brow, [0.007, 0.012, 0.012, 0.007])

    # ---- glasses: round frames, a bridge, and arms back to the ears ----
    gy = eye[1] - eye_r - 0.007
    gz = eye[2] - 0.002
    R, r = 0.042, 0.0072
    gx = eye[0] + 0.004
    b.add("rim", torus((gx, gy, gz), R, r, C=22, S=6, ax=(1, 0, 0), ay=(0, 0, 1)), c["frame"], "Head", mirror=True)
    bridge = [(-(gx - R) - 0.002, gy, gz + 0.010), (0.0, gy - 0.006, gz + 0.019), (gx - R + 0.002, gy, gz + 0.010)]
    b.add("bridge", tube(bridge, [0.0048, 0.0048, 0.0048], C=6), c["frame"], "Head")
    hook = on_head(96.0, 5.0, 0.010)
    arm = [(gx + R - 0.002, gy, gz + 0.012), (gx + R + 0.012, gy + 0.030, gz + 0.014), (hook[0] + 0.004, hook[1] - 0.03, hook[2] + 0.006), (hook[0], hook[1] + 0.02, hook[2] - 0.004)]
    b.add("temple", tube(arm, [0.0045, 0.0042, 0.004, 0.004], C=6), c["frame"], "Head", mirror=True)
    return b


def make():
    at = Atlas(1024)
    b = build(at)
    return b, at, body.skeleton(D), D

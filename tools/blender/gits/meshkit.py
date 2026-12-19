"""Small mesh-building kit: grids of points become quads with UVs and skin weights.

Everything here is plain numpy so it can be checked without Blender. Conventions:

  - Blender axes: +Z up, the character faces -Y, its left side is +X. Metres.
  - A ring of points runs with u: 0 at the back, 0.25 at the character's right, 0.5 at the
    front, 0.75 at its left. Seen from the front, u grows from the viewer's left to right.
  - Vertices are shared across UV seams (UVs are stored per face corner), so shading stays
    smooth over a seam.
"""

import math

import numpy as np


def smoothstep(a, b, x):
    x = np.asarray(x, dtype=float)
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def rot(axis, deg):
    """3x3 rotation about a world axis ('x', 'y' or 'z'), right-handed, in degrees."""
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    if axis == "x":
        return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=float)
    if axis == "y":
        return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=float)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=float)


def unit(v):
    v = np.asarray(v, dtype=float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v


def spow(x, p):
    """Signed power, for superellipses."""
    return np.sign(x) * np.abs(x) ** p


# ------------------------------------------------------------------------------------------
# Geometry: every builder returns {"pts": (n,3), "faces": [...], "uvs": [...]}
# ------------------------------------------------------------------------------------------


def grid(P, wrap=True, wrap_v=False, us=None, vs=None, cap0=None, cap1=None):
    """Quads over a (rings, columns, 3) array of points.

    wrap joins the last column to the first; wrap_v joins the last ring to the first (a
    torus). cap0 / cap1 close the first / last ring with a fan to the given apex point, or to
    the ring's middle when "mid".
    """
    P = np.asarray(P, dtype=float)
    R, C, _ = P.shape
    n_u = C if wrap else C - 1
    n_v = R if wrap_v else R - 1
    if us is None:
        us = np.linspace(0.0, 1.0, n_u + 1)
    if vs is None:
        d = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(axis=1)
        if wrap_v:
            d = np.concatenate([d, [np.linalg.norm(P[0] - P[-1], axis=1).mean()]])
        vs = np.concatenate([[0.0], np.cumsum(d)])
        vs = vs / vs[-1] if vs[-1] > 1e-12 else np.linspace(0.0, 1.0, len(vs))
    pts = [P.reshape(-1, 3)]
    faces, uvs = [], []
    for j in range(n_v):
        j2 = (j + 1) % R
        for i in range(n_u):
            i2 = (i + 1) % C
            faces.append((j * C + i, j * C + i2, j2 * C + i2, j2 * C + i))
            uvs.append(((us[i], vs[j]), (us[i + 1], vs[j]), (us[i + 1], vs[j + 1]), (us[i], vs[j + 1])))
    count = R * C

    def cap(row, apex, flip):
        nonlocal count
        ring = P[row]
        point = ring.mean(axis=0) if isinstance(apex, str) else np.asarray(apex, dtype=float)
        pts.append(point.reshape(1, 3))
        v = vs[row if row >= 0 else len(vs) - 1]
        r = row % R
        for i in range(n_u):
            i2 = (i + 1) % C
            a, b = r * C + i, r * C + i2
            um = 0.5 * (us[i] + us[i + 1])
            if flip:
                faces.append((count, b, a))
                uvs.append(((um, v), (us[i + 1], v), (us[i], v)))
            else:
                faces.append((count, a, b))
                uvs.append(((um, v), (us[i], v), (us[i + 1], v)))
        count += 1

    if cap0 is not None:
        cap(0, cap0, True)
    if cap1 is not None:
        cap(-1, cap1, False)
    return {"pts": np.concatenate(pts, axis=0), "faces": faces, "uvs": uvs}


def ring(c, rx, ry, C, ax=(1, 0, 0), ay=(0, 1, 0), expo=2.0, ry_front=None):
    """C points round a (super)ellipse. u = 0 is at +ay (the back), u = 0.5 at -ay (the front).

    ry_front gives the front half its own depth, for bellies.
    """
    a = 2.0 * math.pi * np.arange(C) / C
    cx = spow(-np.sin(a), 2.0 / expo)
    cy = spow(np.cos(a), 2.0 / expo)
    depth = np.where(cy >= 0, ry, ry if ry_front is None else ry_front)
    c = np.asarray(c, dtype=float)
    ax = np.asarray(ax, dtype=float)
    ay = np.asarray(ay, dtype=float)
    return c + np.outer(cx * rx, ax) + np.outer(cy * depth, ay)


def loft(rings, **kw):
    return grid(np.stack(rings, axis=0), **kw)


def sphere(f, C=16, R=10):
    """A UV sphere pushed through f, which maps unit directions (n,3) to points (n,3).

    u is longitude (0.5 = front, -Y) and v is latitude (0 = bottom, 1 = top).
    """
    lat = np.radians(-90.0 + 180.0 * (np.arange(R) + 1) / (R + 1))
    a = 2.0 * math.pi * np.arange(C) / C
    dirs = np.empty((R, C, 3))
    dirs[:, :, 0] = np.outer(np.cos(lat), -np.sin(a))
    dirs[:, :, 1] = np.outer(np.cos(lat), np.cos(a))
    dirs[:, :, 2] = np.sin(lat)[:, None]
    P = np.asarray(f(dirs.reshape(-1, 3))).reshape(R, C, 3)
    poles = np.asarray(f(np.array([[0.0, 0.0, -1.0], [0.0, 0.0, 1.0]])))
    vs = (np.degrees(lat) + 90.0) / 180.0
    return grid(P, vs=vs, cap0=poles[0], cap1=poles[1])


def ellipsoid(c, radii, C=16, R=10, R3=None, expo=2.0):
    c = np.asarray(c, dtype=float)
    radii = np.asarray(radii, dtype=float)

    def f(d):
        p = spow(d, 2.0 / expo) * radii
        if R3 is not None:
            p = p @ np.asarray(R3).T
        return c + p

    return sphere(f, C, R)


def frame_for(t, ax_hint=(1, 0, 0), ay_hint=(0, 1, 0)):
    """Two unit vectors square to the tangent t, as close as possible to the hints."""
    t = unit(t)
    ay = np.asarray(ay_hint, dtype=float)
    ay = ay - t * ay.dot(t)
    if np.linalg.norm(ay) < 1e-6:
        ay = np.cross(t, ax_hint)
    ay = unit(ay)
    ax = np.asarray(ax_hint, dtype=float)
    ax = ax - t * ax.dot(t) - ay * ax.dot(ay)
    if np.linalg.norm(ax) < 1e-6:
        ax = np.cross(ay, t)
    return unit(ax), ay


def tube(path, rx, ry=None, C=12, ax_hint=(1, 0, 0), ay_hint=(0, 1, 0), round0=0, round1=0, cap0=True, cap1=True, expo=2.0):
    """A tube along a polyline. rx / ry are radii per path point (ry defaults to rx).

    round0 / round1 add that many rings of rounded end; otherwise an end is closed flat.
    """
    path = np.asarray(path, dtype=float)
    n = len(path)
    rx = np.broadcast_to(np.asarray(rx, dtype=float), (n,)).copy()
    ry = rx.copy() if ry is None else np.broadcast_to(np.asarray(ry, dtype=float), (n,)).copy()
    tang = np.empty_like(path)
    tang[0] = path[1] - path[0]
    tang[-1] = path[-1] - path[-2]
    if n > 2:
        tang[1:-1] = path[2:] - path[:-2]
    rings = []
    apex0 = apex1 = None

    def rounded(i, sign, steps):
        t = unit(tang[i]) * sign
        ax, ay = frame_for(tang[i], ax_hint, ay_hint)
        out = []
        r = min(rx[i], ry[i])
        for k in range(1, steps + 1):
            b = 0.5 * math.pi * k / (steps + 1)
            out.append(ring(path[i] + t * r * math.sin(b), rx[i] * math.cos(b), ry[i] * math.cos(b), C, ax, ay, expo))
        return out, path[i] + t * r

    if round0:
        extra, apex0 = rounded(0, -1.0, round0)
        rings.extend(reversed(extra))
    for i in range(n):
        ax, ay = frame_for(tang[i], ax_hint, ay_hint)
        rings.append(ring(path[i], rx[i], ry[i], C, ax, ay, expo))
    if round1:
        extra, apex1 = rounded(n - 1, 1.0, round1)
        rings.extend(extra)
    c0 = apex0 if round0 else ("mid" if cap0 else None)
    c1 = apex1 if round1 else ("mid" if cap1 else None)
    return loft(rings, cap0=c0, cap1=c1)


def torus(c, R, r, C=20, S=8, ax=(1, 0, 0), ay=(0, 1, 0), squash=1.0, Ry=None):
    """A ring of radius R (Ry along ay if given) and thickness r in the plane of ax and ay."""
    c = np.asarray(c, dtype=float)
    ax = unit(ax)
    ay = unit(ay)
    az = np.cross(ax, ay)
    Ry = R if Ry is None else Ry
    rings = []
    for k in range(S):
        b = 2.0 * math.pi * k / S
        grow = math.cos(b) * r
        rings.append(ring(c + az * math.sin(b) * r * squash, R + grow, Ry + grow, C, ax, ay))
    return loft(rings, wrap_v=True)


def shell(outer, inner):
    """A thick open sheet (a coat, a curtain of hair): two (rings, n, 3) surfaces joined
    round all four edges. u runs along each ring on both faces; v from first ring to last.
    """
    outer = np.asarray(outer, dtype=float)
    inner = np.asarray(inner, dtype=float)
    R, N, _ = outer.shape
    P = np.concatenate([outer, inner[:, ::-1]], axis=1)
    us = np.concatenate([np.linspace(0.0, 1.0, N), np.linspace(1.0, 0.0, N), [0.0]])
    g = grid(P, wrap=True, us=us)
    vs = np.linalg.norm(np.diff(outer, axis=0), axis=2).mean(axis=1)
    vs = np.concatenate([[0.0], np.cumsum(vs)])
    vs = vs / vs[-1]
    C = 2 * N
    for row, flip in ((0, True), (R - 1, False)):
        for i in range(N - 1):
            a, b = row * C + i, row * C + i + 1
            c, d = row * C + (C - 2 - i), row * C + (C - 1 - i)
            quad = (a, b, c, d)
            uv = ((us[i], vs[row]), (us[i + 1], vs[row]), (us[i + 1], vs[row]), (us[i], vs[row]))
            if flip:
                quad, uv = quad[::-1], uv[::-1]
            g["faces"].append(quad)
            g["uvs"].append(uv)
    return g


def box(c, half, R3=None):
    """A box with hard edges (give it smooth=False)."""
    c = np.asarray(c, dtype=float)
    hx, hy, hz = half
    corners = np.array([[sx * hx, sy * hy, sz * hz] for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)], dtype=float)
    if R3 is not None:
        corners = corners @ np.asarray(R3).T
    quads = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    sq = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
    return {"pts": c + corners, "faces": quads, "uvs": [sq] * 6}


def moved(geom, R3=None, T=None):
    pts = geom["pts"]
    if R3 is not None:
        pts = pts @ np.asarray(R3).T
    if T is not None:
        pts = pts + np.asarray(T, dtype=float)
    return {"pts": pts, "faces": geom["faces"], "uvs": geom["uvs"]}


# ------------------------------------------------------------------------------------------
# Skin weights: every helper returns (bone names, (n, k) array)
# ------------------------------------------------------------------------------------------


def w_rigid(bone):
    return lambda pts: ([bone], np.ones((len(pts), 1)))


def w_chain(bones, joints):
    """Weights along a chain of bones. joints[i] = (position, direction, half-width) of the
    blend between bones[i] and bones[i + 1]: fully the first bone `half-width` before the
    joint (measured along direction), fully the second the same distance after it.
    """

    def fn(pts):
        pts = np.asarray(pts, dtype=float)
        W = np.zeros((len(pts), len(bones)))
        carry = np.ones(len(pts))
        for i, (pos, direction, width) in enumerate(joints):
            s = (pts - np.asarray(pos, dtype=float)) @ unit(direction)
            t = smoothstep(-width, width, s)
            W[:, i] = carry * (1.0 - t)
            carry = carry * t
        W[:, len(bones) - 1] = carry
        return list(bones), W

    return fn


def w_mix(fn_a, fn_b, amount):
    """Blend two weightings: amount(pts) in 0..1 is how much of fn_b to use."""

    def fn(pts):
        na, Wa = fn_a(pts)
        nb, Wb = fn_b(pts)
        m = np.clip(np.asarray(amount(pts), dtype=float), 0.0, 1.0)[:, None]
        names = list(na) + [n for n in nb if n not in na]
        W = np.zeros((len(pts), len(names)))
        for k, n in enumerate(na):
            W[:, names.index(n)] += Wa[:, k:k + 1][:, 0] * (1.0 - m[:, 0])
        for k, n in enumerate(nb):
            W[:, names.index(n)] += Wb[:, k] * m[:, 0]
        return names, W

    return fn


def swap_side(name):
    if "Left" in name:
        return name.replace("Left", "Right")
    if "Right" in name:
        return name.replace("Right", "Left")
    return name


class Builder:
    """Collects parts into one mesh: points, faces, per-corner UVs and skin weights."""

    def __init__(self):
        self.pts = []
        self.faces = []
        self.uvs = []
        self.smooth = []
        self.weights = []  # (start index, names, W)
        self.count = 0
        self.parts = {}

    def add(self, name, geom, cell, weights, smooth=True, mirror=False):
        """Add a part. cell maps part UVs into the texture; weights is a bone name or one of
        the w_* helpers. mirror adds the same part again on the other side of the body.
        """
        fn = w_rigid(weights) if isinstance(weights, str) else weights
        sides = (False, True) if mirror else (False,)
        for flipped in sides:
            pts = np.array(geom["pts"], dtype=float)
            names, W = fn(pts)
            if flipped:
                pts[:, 0] *= -1.0
                names = [swap_side(n) for n in names]
            start = self.count
            self.pts.append(pts)
            for face, fuv in zip(geom["faces"], geom["uvs"]):
                idx = [start + i for i in face]
                corners = [cell.uv(u, v) for u, v in fuv]
                if flipped:
                    idx.reverse()
                    corners.reverse()
                self.faces.append(tuple(idx))
                self.uvs.append(tuple(corners))
                self.smooth.append(smooth)
            self.weights.append((start, names, W))
            self.count += len(pts)
            self.parts[name + ("_R" if flipped else "")] = (start, len(pts))

    def triangles(self):
        return sum(len(f) - 2 for f in self.faces)

    def points(self):
        return np.concatenate(self.pts, axis=0)

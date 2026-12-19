"""A painted texture atlas made with numpy: one colour image and one roughness image.

Each part of a character gets a rectangular cell. Painting is done per cell with arrays of
u and v (0..1, v upwards), so a stripe or a seam is a line of arithmetic. Colours are sRGB
0..1, as they should look on screen.
"""

import numpy as np


def value_noise(h, w, cells_y, cells_x, seed, wrap_x=True):
    """Smooth noise in 0..1 on an (h, w) grid, tileable along x if wrap_x."""
    rng = np.random.default_rng(seed)
    g = rng.random((cells_y + 1, cells_x + (0 if wrap_x else 1)))
    ys = np.linspace(0, cells_y, h, endpoint=False)
    xs = np.linspace(0, cells_x, w, endpoint=False)
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    fy = ys - y0
    fx = xs - x0
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    cols = g.shape[1]
    x1 = (x0 + 1) % cols if wrap_x else np.minimum(x0 + 1, cols - 1)
    x0 = x0 % cols
    y1 = np.minimum(y0 + 1, cells_y)
    a = g[np.ix_(y0, x0)]
    b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]
    d = g[np.ix_(y1, x1)]
    top = a + (b - a) * fx[None, :]
    bot = c + (d - c) * fx[None, :]
    return top + (bot - top) * fy[:, None]


def fbm(h, w, cells_y, cells_x, seed, octaves=3, wrap_x=True):
    out = np.zeros((h, w))
    amp, total = 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(h, w, cells_y * 2**o, cells_x * 2**o, seed + 17 * o, wrap_x)
        total += amp
        amp *= 0.5
    return out / total


def band(x, centre, half, soft):
    """1 inside centre +- half, falling to 0 over `soft` outside it."""
    d = np.abs(np.asarray(x, dtype=float) - centre) - half
    return np.clip(1.0 - d / max(soft, 1e-9), 0.0, 1.0)


def blob(u, v, cu, cv, ru, rv, soft=0.35):
    """Soft-edged ellipse mask."""
    d = np.sqrt(((u - cu) / ru) ** 2 + ((v - cv) / rv) ** 2)
    return np.clip((1.0 - d) / max(soft, 1e-9), 0.0, 1.0)


class Cell:
    def __init__(self, atlas, name, x, y, w, h):
        self.atlas = atlas
        self.name = name
        self.x, self.y, self.w, self.h = x, y, w, h

    def uv(self, u, v):
        """Cell coordinates (0..1) to atlas coordinates, kept clear of the cell's edge."""
        pad = self.atlas.pad
        s = float(self.atlas.size)
        return ((self.x + pad + u * (self.w - 2 * pad)) / s, (self.y + pad + v * (self.h - 2 * pad)) / s)

    def grids(self):
        """(U, V) for every pixel of the cell, matching uv(). Outside 0..1 in the padding."""
        pad = self.atlas.pad
        u = (np.arange(self.w) + 0.5 - pad) / (self.w - 2 * pad)
        v = (np.arange(self.h) + 0.5 - pad) / (self.h - 2 * pad)
        return np.meshgrid(u, v)

    @property
    def rgb(self):
        return self.atlas.rgb[self.y:self.y + self.h, self.x:self.x + self.w]

    @property
    def rough(self):
        return self.atlas.rough[self.y:self.y + self.h, self.x:self.x + self.w]

    def fill(self, colour, rough=None):
        self.rgb[:] = np.asarray(colour, dtype=np.float32)
        if rough is not None:
            self.rough[:] = rough

    def paint(self, colour, mask, rough=None):
        m = np.clip(mask, 0.0, 1.0)[..., None]
        self.rgb[:] = self.rgb * (1.0 - m) + np.asarray(colour, dtype=np.float32) * m
        if rough is not None:
            self.rough[:] = self.rough * (1.0 - m[..., 0]) + rough * m[..., 0]

    def shade(self, factor):
        """Multiply the colour by an array (or number): >1 lightens, <1 darkens."""
        f = np.asarray(factor, dtype=np.float32)
        self.rgb[:] = np.clip(self.rgb * (f[..., None] if f.ndim == 2 else f), 0.0, 1.0)

    def grain(self, seed, amount=0.06, cells=(24, 24), octaves=3):
        n = fbm(self.h, self.w, cells[0], cells[1], seed, octaves)
        self.shade(1.0 + (n - 0.5) * 2.0 * amount)


class Atlas:
    def __init__(self, size=1024, pad=4):
        self.size = size
        self.pad = pad
        self.rgb = np.full((size, size, 3), 0.5, dtype=np.float32)
        self.rough = np.full((size, size), 0.8, dtype=np.float32)
        self.cells = {}
        self._x = 0
        self._y = 0
        self._row = 0

    def cell(self, name, w, h, colour, rough=0.8):
        if self._x + w > self.size:
            self._x = 0
            self._y += self._row
            self._row = 0
        if self._y + h > self.size:
            raise ValueError("the texture atlas is full; cell '%s' does not fit" % name)
        c = Cell(self, name, self._x, self._y, w, h)
        self._x += w
        self._row = max(self._row, h)
        c.fill(colour, rough)
        self.cells[name] = c
        return c

    def __getitem__(self, name):
        return self.cells[name]

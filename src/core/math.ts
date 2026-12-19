export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential smoothing. */
export const damp = (cur: number, target: number, rate: number, dt: number) =>
  target + (cur - target) * Math.exp(-rate * dt);

/** Critically-dampable spring for one scalar. */
export class Spring {
  x = 0;
  v = 0;
  constructor(
    public stiffness = 120,
    public damping = 14,
  ) {}
  step(target: number, dt: number): number {
    const a = (target - this.x) * this.stiffness - this.v * this.damping;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
  kick(impulse: number) {
    this.v += impulse;
  }
}

// ---------------------------------------------------------------------------
// CPU value noise (used for asteroid geometry and the 3D detail texture).
// ---------------------------------------------------------------------------
function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise in [0,1]. If period > 0 the lattice wraps (tileable). */
export function vnoise3(x: number, y: number, z: number, seed = 0, period = 0): number {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z);
  const xf = fade(x - xi),
    yf = fade(y - yi),
    zf = fade(z - zi);
  const w = (v: number) => (period > 0 ? ((v % period) + period) % period : v);
  const x0 = w(xi),
    x1 = w(xi + 1),
    y0 = w(yi),
    y1 = w(yi + 1),
    z0 = w(zi),
    z1 = w(zi + 1);
  const c000 = hash3(x0, y0, z0, seed),
    c100 = hash3(x1, y0, z0, seed),
    c010 = hash3(x0, y1, z0, seed),
    c110 = hash3(x1, y1, z0, seed),
    c001 = hash3(x0, y0, z1, seed),
    c101 = hash3(x1, y0, z1, seed),
    c011 = hash3(x0, y1, z1, seed),
    c111 = hash3(x1, y1, z1, seed);
  const a = c000 + (c100 - c000) * xf,
    b = c010 + (c110 - c010) * xf,
    c = c001 + (c101 - c001) * xf,
    d = c011 + (c111 - c011) * xf;
  const e = a + (b - a) * yf,
    f = c + (d - c) * yf;
  return e + (f - e) * zf;
}

export function fbm3(x: number, y: number, z: number, seed = 0, octaves = 4): number {
  let amp = 0.5,
    sum = 0,
    norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise3(x, y, z, seed + i * 31);
    norm += amp;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 3.1;
    z = z * 2.03 + 7.9;
    amp *= 0.5;
  }
  return sum / norm;
}

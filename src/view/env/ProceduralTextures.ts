/**
 * Every surface in the game is painted here, at start-up, on a canvas. Each texture comes as a
 * colour map plus a bump map drawn alongside it (white = raised), from which a normal map is made.
 * All of them tile.
 */
import * as THREE from 'three';
import { Rng } from '../../core/rng';

export interface TexSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** World metres covered by one repeat. */
  metres: number;
}

type Ctx = CanvasRenderingContext2D;
type Draw = (c: Ctx, h: Ctx, S: number, r: Rng) => void;

let anisotropy = 4;
export function setTextureAnisotropy(a: number) {
  anisotropy = a;
}

function canvas(size: number): [HTMLCanvasElement, Ctx] {
  const el = document.createElement('canvas');
  el.width = el.height = size;
  const ctx = el.getContext('2d', { willReadFrequently: true })!;
  return [el, ctx];
}

function make(size: number, seed: number, metres: number, bump: number, draw: Draw): TexSet {
  const [ce, c] = canvas(size);
  const [, h] = canvas(size);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, size, size);
  draw(c, h, size, new Rng(seed));
  const map = new THREE.CanvasTexture(ce);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(normalFromHeight(h, size, bump));
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  return { map, normalMap, metres };
}

/** Sobel over the bump canvas, wrapping at the edges so the result still tiles. */
function normalFromHeight(h: Ctx, S: number, strength: number): HTMLCanvasElement {
  const src = h.getImageData(0, 0, S, S).data;
  const [el, ctx] = canvas(S);
  const out = ctx.createImageData(S, S);
  const at = (x: number, y: number) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * S + x) * 4;
      out.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      out.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      out.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return el;
}

// ---- painting helpers -----------------------------------------------------------------------

const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

function hex(col: number, a = 1, shade = 1): string {
  return rgb(((col >> 16) & 255) * shade, ((col >> 8) & 255) * shade, (col & 255) * shade, a);
}

/** Fine per-pixel grain on colour and bump, so nothing looks airbrushed. */
function grain(c: Ctx, h: Ctx | null, S: number, r: Rng, colour: number, bump: number) {
  const img = c.getImageData(0, 0, S, S);
  const d = img.data;
  const hi = h ? h.getImageData(0, 0, S, S) : null;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r.next() - 0.5) * 2;
    d[i] = Math.max(0, Math.min(255, d[i] + n * colour));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n * colour));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * colour));
    if (hi) {
      const v = Math.max(0, Math.min(255, hi.data[i] + (r.next() - 0.5) * 2 * bump));
      hi.data[i] = hi.data[i + 1] = hi.data[i + 2] = v;
    }
  }
  c.putImageData(img, 0, 0);
  if (h && hi) h.putImageData(hi, 0, 0);
}

/** Soft blotches (damp, grime, wear), drawn nine times so they wrap across the edges. */
function blotches(c: Ctx, S: number, r: Rng, n: number, col: string, rMin: number, rMax: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const x = r.next() * S;
    const y = r.next() * S;
    const rad = r.range(rMin, rMax) * S;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const g = c.createRadialGradient(x + ox * S, y + oy * S, 0, x + ox * S, y + oy * S, rad);
        g.addColorStop(0, col.replace('ALPHA', String(alpha * r.range(0.5, 1))));
        g.addColorStop(1, col.replace('ALPHA', '0'));
        c.fillStyle = g;
        c.fillRect(x + ox * S - rad, y + oy * S - rad, rad * 2, rad * 2);
      }
    }
  }
}

function fill(c: Ctx, S: number, style: string) {
  c.fillStyle = style;
  c.fillRect(0, 0, S, S);
}

// ---- the textures ---------------------------------------------------------------------------

function plaster(seed: number, base: number): TexSet {
  return make(512, seed, 2.4, 1.2, (c, h, S, r) => {
    fill(c, S, hex(base));
    blotches(c, S, r, 26, 'rgba(120,105,80,ALPHA)', 0.05, 0.22, 0.12);
    blotches(c, S, r, 14, 'rgba(255,250,235,ALPHA)', 0.05, 0.2, 0.14);
    blotches(h, S, r, 60, 'rgba(255,255,255,ALPHA)', 0.02, 0.08, 0.1);
    blotches(h, S, r, 60, 'rgba(0,0,0,ALPHA)', 0.02, 0.08, 0.1);
    grain(c, h, S, r, 7, 10);
  });
}

function stripes(seed: number, base: number, a: number, b: number): TexSet {
  return make(512, seed, 1.2, 0.7, (c, h, S, r) => {
    fill(c, S, hex(base));
    const n = 8;
    const w = S / n;
    for (let i = 0; i < n; i++) {
      c.fillStyle = hex(a, 0.85);
      c.fillRect(i * w + w * 0.1, 0, w * 0.34, S);
      c.fillStyle = hex(b, 0.9);
      c.fillRect(i * w + w * 0.62, 0, w * 0.05, S);
      c.fillRect(i * w + w * 0.8, 0, w * 0.05, S);
      // a faint embossed dot run between the stripes
      for (let y = 0; y < 16; y++) {
        c.fillStyle = hex(b, 0.5);
        c.beginPath();
        c.arc(i * w + w * 0.71, (y + 0.5) * (S / 16), w * 0.025, 0, Math.PI * 2);
        c.fill();
      }
      h.fillStyle = 'rgba(255,255,255,0.12)';
      h.fillRect(i * w + w * 0.1, 0, w * 0.34, S);
    }
    blotches(c, S, r, 18, 'rgba(90,70,40,ALPHA)', 0.06, 0.25, 0.13);
    grain(c, h, S, r, 6, 8);
  });
}

/** A loud seventies repeat: ogee medallions with a flower in each. */
function damask(seed: number, base: number, mid: number, hi: number): TexSet {
  return make(512, seed, 1.1, 0.9, (c, h, S, r) => {
    fill(c, S, hex(base));
    const n = 4;
    const cell = S / n;
    const motif = (cx: number, cy: number) => {
      for (const ctx of [c, h]) {
        const isH = ctx === h;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = isH ? 'rgba(255,255,255,0.2)' : hex(mid);
        ctx.beginPath();
        ctx.moveTo(0, -cell * 0.48);
        ctx.bezierCurveTo(cell * 0.42, -cell * 0.2, cell * 0.42, cell * 0.2, 0, cell * 0.48);
        ctx.bezierCurveTo(-cell * 0.42, cell * 0.2, -cell * 0.42, -cell * 0.2, 0, -cell * 0.48);
        ctx.fill();
        ctx.fillStyle = isH ? 'rgba(255,255,255,0.25)' : hex(hi);
        for (let k = 0; k < 6; k++) {
          ctx.save();
          ctx.rotate((k / 6) * Math.PI * 2);
          ctx.beginPath();
          ctx.ellipse(0, -cell * 0.16, cell * 0.06, cell * 0.13, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = isH ? 'rgba(255,255,255,0.3)' : hex(base, 1, 0.75);
        ctx.beginPath();
        ctx.arc(0, 0, cell * 0.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };
    for (let y = -1; y <= n * 2; y++) {
      for (let x = -1; x <= n; x++) motif((x + (y % 2 === 0 ? 0.5 : 0)) * cell, y * cell * 0.5);
    }
    blotches(c, S, r, 20, 'rgba(60,40,20,ALPHA)', 0.06, 0.25, 0.16);
    grain(c, h, S, r, 7, 8);
  });
}

function sprigs(seed: number, base: number, leaf: number, flower: number): TexSet {
  return make(512, seed, 1.0, 0.6, (c, h, S, r) => {
    fill(c, S, hex(base));
    const n = 6;
    const cell = S / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const cx = (x + 0.5 + (y % 2 ? 0.5 : 0)) * cell;
        const cy = (y + 0.5) * cell;
        for (const ox of [0, -S]) {
          c.save();
          c.translate(cx + ox, cy);
          c.rotate((x * 7 + y * 3) % 4);
          c.strokeStyle = hex(leaf);
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(0, cell * 0.22);
          c.quadraticCurveTo(cell * 0.1, 0, 0, -cell * 0.1);
          c.stroke();
          c.fillStyle = hex(leaf);
          c.beginPath();
          c.ellipse(cell * 0.09, cell * 0.08, cell * 0.08, cell * 0.035, 0.6, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = hex(flower);
          for (let k = 0; k < 5; k++) {
            c.beginPath();
            c.arc(Math.cos((k / 5) * 6.283) * cell * 0.07, -cell * 0.12 + Math.sin((k / 5) * 6.283) * cell * 0.07, cell * 0.045, 0, 6.283);
            c.fill();
          }
          c.fillStyle = '#f2d25a';
          c.beginPath();
          c.arc(0, -cell * 0.12, cell * 0.03, 0, 6.283);
          c.fill();
          c.restore();
        }
      }
    }
    blotches(c, S, r, 22, 'rgba(120,90,40,ALPHA)', 0.06, 0.25, 0.14);
    grain(c, h, S, r, 6, 8);
  });
}

/** Painted-over woodchip: the landlord's favourite. */
function woodchip(seed: number, base: number): TexSet {
  return make(512, seed, 1.4, 2.2, (c, h, S, r) => {
    fill(c, S, hex(base));
    for (let i = 0; i < 2600; i++) {
      const x = r.next() * S;
      const y = r.next() * S;
      const a = r.next() * 6.283;
      const l = r.range(2, 6);
      h.strokeStyle = 'rgba(255,255,255,0.55)';
      h.lineWidth = r.range(1.5, 3);
      h.beginPath();
      h.moveTo(x, y);
      h.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      h.stroke();
    }
    blotches(c, S, r, 20, 'rgba(130,110,60,ALPHA)', 0.06, 0.25, 0.14);
    grain(c, h, S, r, 5, 4);
  });
}

function boards(seed: number, base: number, metres: number, rows: number): TexSet {
  return make(512, seed, metres, 1.6, (c, h, S, r) => {
    const rh = S / rows;
    for (let row = 0; row < rows; row++) {
      const off = r.next() * S;
      let x = -off;
      while (x < S) {
        const len = r.range(0.45, 0.9) * S;
        const shade = r.range(0.78, 1.12);
        c.fillStyle = hex(base, 1, shade);
        c.fillRect(x, row * rh, len, rh);
        // grain
        for (let k = 0; k < 14; k++) {
          const gy = row * rh + r.next() * rh;
          c.strokeStyle = hex(base, r.range(0.12, 0.3), shade * r.range(0.55, 0.8));
          c.lineWidth = r.range(0.6, 1.6);
          c.beginPath();
          c.moveTo(x, gy);
          c.bezierCurveTo(x + len * 0.3, gy + r.range(-2, 2), x + len * 0.7, gy + r.range(-2, 2), x + len, gy);
          c.stroke();
        }
        if (r.next() < 0.35) {
          const kx = x + r.range(0.2, 0.8) * len;
          const ky = row * rh + r.range(0.3, 0.7) * rh;
          c.fillStyle = hex(base, 0.7, 0.45);
          c.beginPath();
          c.ellipse(kx, ky, rh * 0.12, rh * 0.08, 0, 0, 6.283);
          c.fill();
        }
        // gap at the board end
        for (const ctx of [c, h]) {
          ctx.fillStyle = ctx === h ? 'rgba(0,0,0,0.75)' : 'rgba(20,12,6,0.75)';
          ctx.fillRect(x + len - 1.5, row * rh, 3, rh);
        }
        x += len;
      }
      for (const ctx of [c, h]) {
        ctx.fillStyle = ctx === h ? 'rgba(0,0,0,0.8)' : 'rgba(20,12,6,0.8)';
        ctx.fillRect(0, row * rh - 1.5, S, 3);
      }
    }
    blotches(c, S, r, 14, 'rgba(30,20,10,ALPHA)', 0.05, 0.2, 0.2);
    grain(c, h, S, r, 8, 6);
  });
}

function checker(seed: number, a: number, b: number, n: number, metres: number): TexSet {
  return make(512, seed, metres, 0.9, (c, h, S, r) => {
    const cell = S / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        c.fillStyle = hex((x + y) % 2 ? a : b, 1, r.range(0.9, 1.05));
        c.fillRect(x * cell, y * cell, cell, cell);
        h.strokeStyle = 'rgba(0,0,0,0.5)';
        h.lineWidth = 2;
        h.strokeRect(x * cell, y * cell, cell, cell);
        c.strokeStyle = 'rgba(40,30,20,0.35)';
        c.lineWidth = 1.5;
        c.strokeRect(x * cell, y * cell, cell, cell);
      }
    }
    // scuffs and a lifetime of spilt tea
    blotches(c, S, r, 30, 'rgba(50,35,20,ALPHA)', 0.03, 0.16, 0.2);
    for (let i = 0; i < 40; i++) {
      c.strokeStyle = 'rgba(30,25,20,0.12)';
      c.lineWidth = r.range(1, 3);
      const x = r.next() * S;
      const y = r.next() * S;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + r.range(-40, 40), y + r.range(-10, 10));
      c.stroke();
    }
    grain(c, h, S, r, 6, 5);
  });
}

function tiles(seed: number, base: number, grout: number, n: number, metres: number, vary = 0.06): TexSet {
  return make(512, seed, metres, 2.0, (c, h, S, r) => {
    fill(c, S, hex(grout));
    fill(h, S, '#303030');
    const cell = S / n;
    const g = Math.max(2, cell * 0.05);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        c.fillStyle = hex(base, 1, 1 + (r.next() - 0.5) * vary * 2);
        c.fillRect(x * cell + g, y * cell + g, cell - g * 2, cell - g * 2);
        const grd = c.createLinearGradient(x * cell, y * cell, x * cell + cell, y * cell + cell);
        grd.addColorStop(0, 'rgba(255,255,255,0.18)');
        grd.addColorStop(0.5, 'rgba(255,255,255,0)');
        c.fillStyle = grd;
        c.fillRect(x * cell + g, y * cell + g, cell - g * 2, cell - g * 2);
        h.fillStyle = '#c8c8c8';
        h.fillRect(x * cell + g, y * cell + g, cell - g * 2, cell - g * 2);
      }
    }
    blotches(c, S, r, 16, 'rgba(70,80,50,ALPHA)', 0.04, 0.16, 0.16);
    grain(c, null, S, r, 4, 0);
  });
}

/** Swirly pub carpet: the kind that hides everything. */
function swirl(seed: number, base: number, a: number, b: number, metres: number): TexSet {
  return make(512, seed, metres, 1.4, (c, h, S, r) => {
    fill(c, S, hex(base));
    const n = 4;
    const cell = S / n;
    for (let y = -1; y <= n; y++) {
      for (let x = -1; x <= n; x++) {
        const cx = (x + 0.5 + (y % 2 ? 0.5 : 0)) * cell;
        const cy = (y + 0.5) * cell;
        c.strokeStyle = hex(a, 0.9);
        c.lineWidth = cell * 0.07;
        c.beginPath();
        for (let t = 0; t < 14; t += 0.2) {
          const rad = t * cell * 0.03;
          const px = cx + Math.cos(t) * rad;
          const py = cy + Math.sin(t) * rad;
          if (t === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.stroke();
        c.fillStyle = hex(b, 0.9);
        for (let k = 0; k < 4; k++) {
          c.beginPath();
          c.ellipse(cx + Math.cos(k * 1.57 + 0.8) * cell * 0.46, cy + Math.sin(k * 1.57 + 0.8) * cell * 0.46, cell * 0.09, cell * 0.04, k * 1.57 + 0.8, 0, 6.283);
          c.fill();
        }
      }
    }
    blotches(c, S, r, 30, 'rgba(20,10,10,ALPHA)', 0.04, 0.2, 0.25);
    grain(c, h, S, r, 14, 46);
  });
}

function brick(seed: number, base: number, mortar: number): TexSet {
  return make(512, seed, 1.8, 2.4, (c, h, S, r) => {
    fill(c, S, hex(mortar));
    fill(h, S, '#2a2a2a');
    const rows = 12;
    const cols = 4;
    const bh = S / rows;
    const bw = S / cols;
    const g = 3.5;
    for (let y = 0; y < rows; y++) {
      for (let x = -1; x < cols; x++) {
        const ox = (y % 2 ? bw / 2 : 0) + x * bw;
        const sh = r.range(0.7, 1.15);
        const warm = r.range(-14, 14);
        c.fillStyle = rgb((((base >> 16) & 255) + warm) * sh, ((base >> 8) & 255) * sh, (base & 255) * sh);
        c.fillRect(ox + g, y * bh + g, bw - g * 2, bh - g * 2);
        if (r.next() < 0.18) {
          c.fillStyle = 'rgba(30,20,20,0.35)';
          c.fillRect(ox + g, y * bh + g, bw - g * 2, bh - g * 2);
        }
        const v = 170 + r.range(-25, 25);
        h.fillStyle = rgb(v, v, v);
        h.fillRect(ox + g, y * bh + g, bw - g * 2, bh - g * 2);
      }
    }
    blotches(c, S, r, 26, 'rgba(20,20,15,ALPHA)', 0.04, 0.2, 0.22);
    blotches(c, S, r, 10, 'rgba(210,205,190,ALPHA)', 0.03, 0.1, 0.12);
    grain(c, h, S, r, 12, 22);
  });
}

function slate(seed: number, base: number): TexSet {
  return make(512, seed, 2.2, 2.2, (c, h, S, r) => {
    const rows = 8;
    const cols = 6;
    const rh = S / rows;
    const cw = S / cols;
    for (let y = 0; y < rows; y++) {
      for (let x = -1; x < cols; x++) {
        const ox = (y % 2 ? cw / 2 : 0) + x * cw;
        c.fillStyle = hex(base, 1, r.range(0.75, 1.15));
        c.fillRect(ox, y * rh, cw, rh);
        const grd = h.createLinearGradient(0, y * rh, 0, (y + 1) * rh);
        grd.addColorStop(0, '#404040');
        grd.addColorStop(1, '#e0e0e0');
        h.fillStyle = grd;
        h.fillRect(ox, y * rh, cw, rh);
        for (const ctx of [c, h]) {
          ctx.fillStyle = ctx === h ? '#101010' : 'rgba(10,12,16,0.7)';
          ctx.fillRect(ox - 1, y * rh, 2.5, rh);
          ctx.fillRect(ox, (y + 1) * rh - 2.5, cw, 2.5);
        }
      }
    }
    blotches(c, S, r, 26, 'rgba(90,110,60,ALPHA)', 0.03, 0.14, 0.2);
    grain(c, h, S, r, 9, 14);
  });
}

function grass(seed: number): TexSet {
  return make(512, seed, 2.6, 2.0, (c, h, S, r) => {
    fill(c, S, '#4a6a2c');
    blotches(c, S, r, 40, 'rgba(110,130,50,ALPHA)', 0.04, 0.2, 0.4);
    blotches(c, S, r, 30, 'rgba(40,70,30,ALPHA)', 0.04, 0.2, 0.45);
    blotches(c, S, r, 9, 'rgba(120,100,60,ALPHA)', 0.03, 0.1, 0.5);
    for (let i = 0; i < 9000; i++) {
      const x = r.next() * S;
      const y = r.next() * S;
      const l = r.range(3, 9);
      const a = -1.57 + r.range(-0.7, 0.7);
      const g = r.range(70, 150);
      c.strokeStyle = rgb(g * 0.55, g, g * 0.3, 0.55);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
      h.strokeStyle = 'rgba(255,255,255,0.3)';
      h.beginPath();
      h.moveTo(x, y);
      h.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      h.stroke();
    }
    grain(c, h, S, r, 8, 10);
  });
}

function paving(seed: number, base: number, n: number, metres: number): TexSet {
  return make(512, seed, metres, 1.8, (c, h, S, r) => {
    const cell = S / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        c.fillStyle = hex(base, 1, r.range(0.86, 1.1));
        c.fillRect(x * cell, y * cell, cell, cell);
        h.fillStyle = rgb(150 + r.range(-20, 20), 150, 150);
        h.fillRect(x * cell, y * cell, cell, cell);
        for (const ctx of [c, h]) {
          ctx.strokeStyle = ctx === h ? '#181818' : 'rgba(30,30,28,0.8)';
          ctx.lineWidth = 3;
          ctx.strokeRect(x * cell, y * cell, cell, cell);
        }
        if (r.next() < 0.3) {
          for (const ctx of [c, h]) {
            ctx.strokeStyle = ctx === h ? '#202020' : 'rgba(30,30,28,0.6)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            let px = x * cell + r.next() * cell;
            let py = y * cell;
            ctx.moveTo(px, py);
            for (let k = 0; k < 5; k++) {
              px += r.range(-cell * 0.15, cell * 0.15);
              py += cell * 0.2;
              ctx.lineTo(px, py);
            }
            ctx.stroke();
          }
        }
      }
    }
    blotches(c, S, r, 30, 'rgba(30,30,25,ALPHA)', 0.03, 0.16, 0.22);
    blotches(c, S, r, 12, 'rgba(70,95,50,ALPHA)', 0.02, 0.07, 0.3);
    grain(c, h, S, r, 12, 26);
  });
}

function tarmac(seed: number): TexSet {
  return make(512, seed, 3, 1.6, (c, h, S, r) => {
    fill(c, S, '#2b2c2f');
    blotches(c, S, r, 30, 'rgba(60,60,64,ALPHA)', 0.05, 0.25, 0.4);
    blotches(c, S, r, 20, 'rgba(10,10,12,ALPHA)', 0.05, 0.25, 0.4);
    for (let i = 0; i < 5000; i++) {
      const v = r.range(40, 120);
      c.fillStyle = rgb(v, v, v * 1.02, 0.5);
      const x = r.next() * S;
      const y = r.next() * S;
      const s = r.range(0.8, 2.4);
      c.fillRect(x, y, s, s);
      h.fillStyle = 'rgba(255,255,255,0.5)';
      h.fillRect(x, y, s, s);
    }
    grain(c, h, S, r, 8, 20);
  });
}

function wood(seed: number, base: number, contrast = 1): TexSet {
  return make(256, seed, 0.9, 1.0, (c, h, S, r) => {
    fill(c, S, hex(base));
    for (let i = 0; i < 90; i++) {
      const y = r.next() * S;
      c.strokeStyle = hex(base, r.range(0.15, 0.45) * contrast, r.range(0.5, 0.85));
      c.lineWidth = r.range(0.5, 2.2);
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(S * 0.3, y + r.range(-5, 5), S * 0.7, y + r.range(-5, 5), S, y);
      c.stroke();
      h.strokeStyle = `rgba(0,0,0,${0.2 * contrast})`;
      h.beginPath();
      h.moveTo(0, y);
      h.lineTo(S, y);
      h.stroke();
    }
    grain(c, h, S, r, 6, 6);
  });
}

function fabric(seed: number, base: number, cord: boolean): TexSet {
  return make(256, seed, 0.5, 1.8, (c, h, S, r) => {
    fill(c, S, hex(base));
    if (cord) {
      const n = 24;
      for (let i = 0; i < n; i++) {
        const x = (i / n) * S;
        const g = h.createLinearGradient(x, 0, x + S / n, 0);
        g.addColorStop(0, '#303030');
        g.addColorStop(0.5, '#e0e0e0');
        g.addColorStop(1, '#303030');
        h.fillStyle = g;
        h.fillRect(x, 0, S / n, S);
        c.fillStyle = 'rgba(0,0,0,0.16)';
        c.fillRect(x, 0, 2, S);
      }
    } else {
      for (let y = 0; y < S; y += 3) {
        for (let x = 0; x < S; x += 3) {
          const up = (x / 3 + y / 3) % 2 === 0;
          h.fillStyle = up ? '#b0b0b0' : '#505050';
          h.fillRect(x, y, 3, 3);
        }
      }
    }
    blotches(c, S, r, 10, 'rgba(0,0,0,ALPHA)', 0.08, 0.3, 0.14);
    grain(c, cord ? null : h, S, r, 12, 14);
  });
}

function metal(seed: number, base: number): TexSet {
  return make(256, seed, 0.8, 0.8, (c, h, S, r) => {
    fill(c, S, hex(base));
    for (let i = 0; i < 260; i++) {
      const y = r.next() * S;
      c.strokeStyle = r.next() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)';
      c.lineWidth = r.range(0.5, 1.5);
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(S, y + r.range(-2, 2));
      c.stroke();
    }
    blotches(c, S, r, 12, 'rgba(120,70,30,ALPHA)', 0.03, 0.14, 0.25);
    grain(c, h, S, r, 6, 8);
  });
}

function concrete(seed: number, base: number): TexSet {
  return make(512, seed, 2.4, 1.6, (c, h, S, r) => {
    fill(c, S, hex(base));
    blotches(c, S, r, 34, 'rgba(40,40,36,ALPHA)', 0.04, 0.22, 0.22);
    blotches(c, S, r, 20, 'rgba(210,205,190,ALPHA)', 0.04, 0.2, 0.14);
    blotches(c, S, r, 8, 'rgba(70,95,50,ALPHA)', 0.03, 0.1, 0.25);
    grain(c, h, S, r, 12, 26);
  });
}

function dirt(seed: number): TexSet {
  return make(256, seed, 1.5, 2.0, (c, h, S, r) => {
    fill(c, S, '#4b3a2a');
    blotches(c, S, r, 40, 'rgba(30,22,14,ALPHA)', 0.04, 0.18, 0.5);
    blotches(c, S, r, 30, 'rgba(110,90,60,ALPHA)', 0.03, 0.12, 0.35);
    grain(c, h, S, r, 14, 40);
  });
}

function pebbledash(seed: number, base: number): TexSet {
  return make(512, seed, 2.0, 2.6, (c, h, S, r) => {
    fill(c, S, hex(base));
    for (let i = 0; i < 7000; i++) {
      const x = r.next() * S;
      const y = r.next() * S;
      const s = r.range(1.2, 3.2);
      const v = r.range(0.7, 1.15);
      c.fillStyle = hex(base, 0.9, v);
      c.beginPath();
      c.arc(x, y, s, 0, 6.283);
      c.fill();
      h.fillStyle = 'rgba(255,255,255,0.6)';
      h.beginPath();
      h.arc(x, y, s, 0, 6.283);
      h.fill();
    }
    blotches(c, S, r, 26, 'rgba(40,40,30,ALPHA)', 0.05, 0.22, 0.25);
    grain(c, h, S, r, 8, 10);
  });
}

export interface Textures {
  plaster: TexSet;
  ceiling: TexSet;
  cut: TexSet;
  wpKitchen: TexSet;
  wpHall: TexSet;
  wpLounge: TexSet;
  wpBedroom: TexSet;
  wpLanding: TexSet;
  wpBath: TexSet;
  wpPub: TexSet;
  boards: TexSet;
  boardsDark: TexSet;
  lino: TexSet;
  carpetLounge: TexSet;
  carpetPub: TexSet;
  carpetStair: TexSet;
  tileWhite: TexSet;
  tileFloor: TexSet;
  tileGreen: TexSet;
  brick: TexSet;
  brickDark: TexSet;
  slate: TexSet;
  grass: TexSet;
  paving: TexSet;
  patio: TexSet;
  tarmac: TexSet;
  woodDark: TexSet;
  woodPine: TexSet;
  woodPaint: TexSet;
  fence: TexSet;
  fabric: TexSet;
  cord: TexSet;
  metal: TexSet;
  concrete: TexSet;
  dirt: TexSet;
  pebbledash: TexSet;
}

export function makeTextures(): Textures {
  return {
    plaster: plaster(11, 0xd9d2c0),
    ceiling: plaster(12, 0xe6e0cf),
    cut: plaster(13, 0xcfc6b2),
    wpKitchen: sprigs(21, 0xe6d9a8, 0x6f8a3a, 0xd9742e),
    wpHall: stripes(22, 0xc9c9a4, 0x8fa27a, 0x6d7f5c),
    wpLounge: damask(23, 0x8a5a26, 0xb9862f, 0xd9a441),
    wpBedroom: stripes(24, 0x9fb4c4, 0x7f99ae, 0xd8dfe2),
    wpLanding: woodchip(25, 0xddd3ae),
    wpBath: woodchip(26, 0xa9c6c0),
    wpPub: damask(27, 0x4a1f1c, 0x6b2a22, 0xa07a3a),
    boards: boards(31, 0x9a6a3c, 2.0, 8),
    boardsDark: boards(32, 0x5a3a22, 2.0, 8),
    lino: checker(33, 0x9a5b3e, 0xd9cdae, 4, 1.3),
    carpetLounge: swirl(34, 0x6b2f1f, 0xb5762a, 0x2f4a2a, 1.6),
    carpetPub: swirl(35, 0x5a1420, 0xb08a2a, 0x1c2c4a, 1.6),
    carpetStair: swirl(36, 0x3d4a2c, 0x8a7a3a, 0x5a2a20, 1.2),
    tileWhite: tiles(41, 0xe9e7df, 0x8f8a7c, 6, 0.9),
    tileFloor: tiles(42, 0x6f8f98, 0x3d4a4c, 8, 1.2, 0.12),
    tileGreen: tiles(43, 0x1f4a36, 0x16261e, 5, 1.0, 0.1),
    brick: brick(51, 0xa0492f, 0x9a9282),
    brickDark: brick(52, 0x6e3a2c, 0x77705f),
    slate: slate(53, 0x49505c),
    grass: grass(61),
    paving: paving(62, 0x8f8b80, 4, 2.4),
    patio: paving(63, 0xa5927a, 3, 1.8),
    tarmac: tarmac(64),
    woodDark: wood(71, 0x4a2f1c),
    woodPine: wood(72, 0xb98a52),
    woodPaint: wood(73, 0xffffff, 0.22),
    fence: boards(74, 0x6a5238, 1.6, 2),
    fabric: fabric(81, 0xffffff, false),
    cord: fabric(82, 0xffffff, true),
    metal: metal(83, 0xb8bcc0),
    concrete: concrete(84, 0x8d8a80),
    dirt: dirt(85),
    pebbledash: pebbledash(86, 0xb8ae96),
  };
}

/** A one-off canvas texture for signs, posters, screens and labels. */
export function paintTexture(w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

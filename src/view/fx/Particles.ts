/**
 * All the small flying things — water, stars, sparkles, stink, dust, birds, flies — drawn as one
 * batch of camera-facing points cut from a little painted atlas.
 */
import * as THREE from 'three';

export const CELL = { dot: 0, star: 1, twinkle: 2, puff: 3, bird: 4, fly: 5, ring: 6, drop: 7 } as const;
export type Cell = (typeof CELL)[keyof typeof CELL];
const CELLS = 8;

export interface Burst {
  cell: Cell;
  count: number;
  color: number;
  /** Second colour to mix towards, per particle. */
  color2?: number;
  size: [number, number];
  life: [number, number];
  /** Speed range and how much of it is upward. */
  speed: [number, number];
  up?: number;
  spread?: number;
  gravity?: number;
  drag?: number;
  /** Particles die (or bounce, if `bounce` is set) at this height. */
  floor?: number;
  bounce?: number;
  /** Size multiplier reached at the end of life. */
  grow?: number;
  alpha?: number;
  /** Scatter the starting positions by this much. */
  jitter?: number;
  /** Sideways push applied to every particle. */
  dirX?: number;
}

function atlas(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s * CELLS;
  c.height = s;
  const g = c.getContext('2d')!;
  const at = (i: number) => {
    g.setTransform(1, 0, 0, 1, i * s + s / 2, s / 2);
  };
  // 0 soft dot
  at(0);
  let gr = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.75)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(-32, -32, 64, 64);
  // 1 five-point star with a dark edge
  at(1);
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 12 : 28;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = '#fff';
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(40,20,0,0.75)';
  g.stroke();
  // 2 four-point twinkle
  at(2);
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 5 : 30;
    const a = (i * Math.PI) / 4;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  // 3 cloud puff
  at(3);
  for (const [x, y, r] of [
    [0, 2, 17],
    [-13, 5, 12],
    [13, 6, 12],
    [-6, -8, 12],
    [8, -7, 11],
  ]) {
    gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, 6.283);
    g.fill();
  }
  // 4 cartoon bird
  at(4);
  g.fillStyle = '#ffd23a';
  g.strokeStyle = '#3a2a00';
  g.lineWidth = 3;
  g.beginPath();
  g.ellipse(0, 2, 17, 12, 0, 0, 6.283);
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(-4, -2);
  g.quadraticCurveTo(-14, -26, 6, -8);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#ff8a2a';
  g.beginPath();
  g.moveTo(15, 0);
  g.lineTo(27, 4);
  g.lineTo(15, 8);
  g.closePath();
  g.fill();
  g.fillStyle = '#1a1a1c';
  g.beginPath();
  g.arc(9, -2, 2.6, 0, 6.283);
  g.fill();
  // 5 fly
  at(5);
  g.fillStyle = 'rgba(230,240,255,0.8)';
  g.beginPath();
  g.ellipse(-7, -7, 10, 5, -0.6, 0, 6.283);
  g.ellipse(7, -7, 10, 5, 0.6, 0, 6.283);
  g.fill();
  g.fillStyle = '#14140f';
  g.beginPath();
  g.ellipse(0, 3, 6, 9, 0, 0, 6.283);
  g.fill();
  // 6 ring
  at(6);
  g.strokeStyle = '#fff';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(0, 0, 25, 0, 6.283);
  g.stroke();
  // 7 drop
  at(7);
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(0, -26);
  g.bezierCurveTo(22, 4, 16, 24, 0, 24);
  g.bezierCurveTo(-16, 24, -22, 4, 0, -26);
  g.fill();
  g.setTransform(1, 0, 0, 1, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const col = new THREE.Color();
const col2 = new THREE.Color();

export class Particles {
  readonly points: THREE.Points;
  private readonly max: number;
  private n = 0;
  /** Particles drawn for one frame only (things that orbit a head, twinkles on a spot). */
  private extra = 0;
  private readonly pos: Float32Array;
  private readonly color: Float32Array;
  private readonly misc: Float32Array; // size, cell, spin
  private readonly vel: Float32Array;
  private readonly life: Float32Array; // age, max
  private readonly phys: Float32Array; // gravity, drag, floor, bounce
  private readonly look: Float32Array; // size0, grow, alpha, _
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private seed = 12345;

  constructor(max: number) {
    this.max = max;
    const total = max + 96;
    this.pos = new Float32Array(total * 3);
    this.color = new Float32Array(total * 4);
    this.misc = new Float32Array(total * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max * 2);
    this.phys = new Float32Array(max * 4);
    this.look = new Float32Array(max * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aMisc', new THREE.BufferAttribute(this.misc, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: atlas() }, uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aColor;
        attribute vec3 aMisc;
        uniform float uScale;
        varying vec4 vColor;
        varying float vCell;
        varying float vSpin;
        void main() {
          vColor = aColor;
          vCell = aMisc.y;
          vSpin = aMisc.z;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aMisc.x * uScale / max(0.1, -mv.z);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec4 vColor;
        varying float vCell;
        varying float vSpin;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vSpin), s = sin(vSpin);
          p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          if (abs(p.x) > 0.5 || abs(p.y) > 0.5) discard;
          vec4 t = texture2D(uMap, vec2((p.x + 0.5 + vCell) / ${CELLS}.0, 0.5 - p.y));
          gl_FragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a);
          if (gl_FragColor.a < 0.01) discard;
        }
      `,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private range(r: [number, number]): number {
    return r[0] + (r[1] - r[0]) * this.rnd();
  }

  burst(at: THREE.Vector3, b: Burst) {
    col.setHex(b.color);
    for (let k = 0; k < b.count; k++) {
      if (this.n >= this.max) return;
      const i = this.n++;
      // One-frame particles sit just past the live ones. If some are already in for this frame,
      // the slot about to be taken holds the first of them: move it to the end of the queue.
      if (this.extra > 0) {
        const e = i + this.extra;
        for (let c = 0; c < 3; c++) {
          this.pos[e * 3 + c] = this.pos[i * 3 + c];
          this.misc[e * 3 + c] = this.misc[i * 3 + c];
        }
        for (let c = 0; c < 4; c++) this.color[e * 4 + c] = this.color[i * 4 + c];
      }
      const j = b.jitter ?? 0;
      this.pos[i * 3] = at.x + (this.rnd() - 0.5) * j;
      this.pos[i * 3 + 1] = at.y + (this.rnd() - 0.5) * j;
      this.pos[i * 3 + 2] = at.z + (this.rnd() - 0.5) * j;
      const a = this.rnd() * Math.PI * 2;
      const sp = this.range(b.speed);
      const spread = b.spread ?? 1;
      const up = b.up ?? 0.5;
      this.vel[i * 3] = Math.cos(a) * sp * spread + (b.dirX ?? 0);
      this.vel[i * 3 + 1] = sp * up * (0.5 + this.rnd());
      this.vel[i * 3 + 2] = Math.sin(a) * sp * spread * 0.6;
      this.life[i * 2] = 0;
      this.life[i * 2 + 1] = this.range(b.life);
      this.phys[i * 4] = b.gravity ?? 0;
      this.phys[i * 4 + 1] = b.drag ?? 0;
      this.phys[i * 4 + 2] = b.floor ?? -1e9;
      this.phys[i * 4 + 3] = b.bounce ?? 0;
      this.look[i * 4] = this.range(b.size);
      this.look[i * 4 + 1] = b.grow ?? 1;
      this.look[i * 4 + 2] = b.alpha ?? 1;
      const c = b.color2 !== undefined ? col2.setHex(b.color2).lerp(col, this.rnd()) : col;
      this.color[i * 4] = c.r;
      this.color[i * 4 + 1] = c.g;
      this.color[i * 4 + 2] = c.b;
      // Size and alpha as they will be at age zero, in case it is drawn before its first update.
      this.color[i * 4 + 3] = (b.alpha ?? 1) * 0.3;
      this.misc[i * 3] = this.look[i * 4];
      this.misc[i * 3 + 1] = b.cell;
      this.misc[i * 3 + 2] = b.cell === CELL.star || b.cell === CELL.twinkle ? this.rnd() * 6.28 : 0;
    }
  }

  /** Draw one particle this frame only. Call after `update`. */
  spot(x: number, y: number, z: number, cell: Cell, size: number, color: number, alpha = 1, spin = 0) {
    if (this.extra >= 96) return;
    const i = this.n + this.extra++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    col.setHex(color);
    this.color[i * 4] = col.r;
    this.color[i * 4 + 1] = col.g;
    this.color[i * 4 + 2] = col.b;
    this.color[i * 4 + 3] = alpha;
    this.misc[i * 3] = size;
    this.misc[i * 3 + 1] = cell;
    this.misc[i * 3 + 2] = spin;
  }

  update(dt: number, pixelsPerUnitAtOne: number) {
    this.mat.uniforms.uScale.value = pixelsPerUnitAtOne;
    this.extra = 0;
    let i = 0;
    while (i < this.n) {
      const age = (this.life[i * 2] += dt);
      const max = this.life[i * 2 + 1];
      let dead = age >= max;
      if (!dead) {
        const g = this.phys[i * 4];
        const drag = Math.exp(-this.phys[i * 4 + 1] * dt);
        this.vel[i * 3] *= drag;
        this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - g * dt;
        this.vel[i * 3 + 2] *= drag;
        this.pos[i * 3] += this.vel[i * 3] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        const floor = this.phys[i * 4 + 2];
        if (this.pos[i * 3 + 1] < floor) {
          const b = this.phys[i * 4 + 3];
          if (b > 0 && Math.abs(this.vel[i * 3 + 1]) > 0.4) {
            this.pos[i * 3 + 1] = floor;
            this.vel[i * 3 + 1] *= -b;
            this.vel[i * 3] *= 0.7;
            this.vel[i * 3 + 2] *= 0.7;
          } else dead = true;
        }
      }
      if (dead) {
        // Swap the last live particle into this slot.
        const l = --this.n;
        if (l !== i) {
          for (let k = 0; k < 3; k++) {
            this.pos[i * 3 + k] = this.pos[l * 3 + k];
            this.vel[i * 3 + k] = this.vel[l * 3 + k];
            this.misc[i * 3 + k] = this.misc[l * 3 + k];
          }
          for (let k = 0; k < 4; k++) {
            this.color[i * 4 + k] = this.color[l * 4 + k];
            this.phys[i * 4 + k] = this.phys[l * 4 + k];
            this.look[i * 4 + k] = this.look[l * 4 + k];
          }
          this.life[i * 2] = this.life[l * 2];
          this.life[i * 2 + 1] = this.life[l * 2 + 1];
        }
        continue;
      }
      const k = age / max;
      this.misc[i * 3] = this.look[i * 4] * (1 + (this.look[i * 4 + 1] - 1) * k);
      this.color[i * 4 + 3] = this.look[i * 4 + 2] * Math.min(1, (1 - k) * 3) * Math.min(1, k * 12 + 0.3);
      i++;
    }
  }

  /** Push the buffers to the GPU. Call once a frame, after every `spot`. */
  commit() {
    const count = this.n + this.extra;
    this.geo.setDrawRange(0, count);
    for (const name of ['position', 'aColor', 'aMisc'] as const) {
      const a = this.geo.attributes[name] as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  clear() {
    this.n = 0;
    this.extra = 0;
  }
}

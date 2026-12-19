/**
 * The set is made of a few thousand boxes and cylinders. Drawing each one separately would be
 * slow, so the Builder collects them by material and bakes one mesh per material at the end.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface Bucket {
  geos: THREE.BufferGeometry[];
}

const tmp = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);

/** Scale a box's UVs so a texture keeps its real-world size whatever the box measures. */
function worldUV(geo: THREE.BufferGeometry, w: number, h: number, d: number, metres: number) {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; four vertices each.
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  if (uv.count !== 24) return;
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / metres, (uv.getY(k) * dims[f][1]) / metres);
    }
  }
}

export class Builder {
  private buckets = new Map<THREE.Material, Bucket>();
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  private get top(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1];
  }

  /** Move the origin for everything added until the matching pop(). */
  push(x: number, y: number, z: number, ry = 0, s = 1): this {
    const m = new THREE.Matrix4().compose(v.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), new THREE.Vector3(s, s, s));
    this.stack.push(this.top.clone().multiply(m));
    return this;
  }

  pop(): this {
    if (this.stack.length > 1) this.stack.pop();
    return this;
  }

  /** Add any geometry. It is transformed by `local`, then by the current origin. */
  add(geo: THREE.BufferGeometry, mat: THREE.Material, local?: THREE.Matrix4): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (local) g.applyMatrix4(local);
    g.applyMatrix4(this.top);
    // Merging needs every piece to carry the same attributes.
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    let b = this.buckets.get(mat);
    if (!b) this.buckets.set(mat, (b = { geos: [] }));
    b.geos.push(g);
    return this;
  }

  /** A box given by two opposite corners. */
  box(mat: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): this {
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    const d = Math.abs(z1 - z0);
    if (w < 1e-4 || h < 1e-4 || d < 1e-4) return this;
    const g = new THREE.BoxGeometry(w, h, d);
    worldUV(g, w, h, d, (mat.userData.metres as number) || 1);
    return this.add(g, mat, tmp.makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).clone());
  }

  /** A box standing on y0, centred on (cx, cz), optionally turned about the vertical. */
  boxAt(mat: THREE.Material, cx: number, y0: number, cz: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0): this {
    const g = new THREE.BoxGeometry(w, h, d);
    worldUV(g, w, h, d, (mat.userData.metres as number) || 1);
    return this.add(g, mat, new THREE.Matrix4().compose(v.set(cx, y0 + h / 2, cz), q.setFromEuler(e.set(rx, ry, rz)), one));
  }

  /** A soft-edged box: cushions, mattresses, appliances. */
  rbox(mat: THREE.Material, cx: number, y0: number, cz: number, w: number, h: number, d: number, radius = 0.04, ry = 0, rx = 0, rz = 0): this {
    const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
    const m = (mat.userData.metres as number) || 1;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const s = Math.max(w, h, d) / m;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s);
    return this.add(g, mat, new THREE.Matrix4().compose(v.set(cx, y0 + h / 2, cz), q.setFromEuler(e.set(rx, ry, rz)), one));
  }

  /** An upright cylinder (or cone, with a different top radius) standing on y0. */
  cyl(mat: THREE.Material, cx: number, y0: number, cz: number, r: number, h: number, seg = 14, rTop = r, open = false): this {
    const g = new THREE.CylinderGeometry(rTop, r, h, seg, 1, open);
    return this.add(g, mat, tmp.makeTranslation(cx, y0 + h / 2, cz).clone());
  }

  /** A cylinder between two points: rails, pipes, legs at an angle. */
  rod(mat: THREE.Material, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, seg = 8): this {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const len = a.distanceTo(b);
    if (len < 1e-4) return this;
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    const dir = b.clone().sub(a).normalize();
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), one);
    return this.add(g, mat, m);
  }

  sphere(mat: THREE.Material, cx: number, cy: number, cz: number, r: number, sx = 1, sy = 1, sz = 1, seg = 14): this {
    const g = new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)));
    return this.add(g, mat, new THREE.Matrix4().compose(v.set(cx, cy, cz), q.identity(), new THREE.Vector3(sx, sy, sz)));
  }

  /** A flat rectangle facing +z (towards the camera): posters, screens, decals. */
  plane(mat: THREE.Material, cx: number, cy: number, cz: number, w: number, h: number, ry = 0, rx = 0): this {
    const g = new THREE.PlaneGeometry(w, h);
    return this.add(g, mat, new THREE.Matrix4().compose(v.set(cx, cy, cz), q.setFromEuler(e.set(rx, ry, 0)), one));
  }

  /** Bake everything into one mesh per material. */
  finish(name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, b] of this.buckets) {
      if (b.geos.length === 0) continue;
      const merged = mergeGeometries(b.geos, false);
      for (const g of b.geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      const flags = mat.userData as { noCast?: boolean; noReceive?: boolean };
      mesh.castShadow = !flags.noCast;
      mesh.receiveShadow = !flags.noReceive;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    this.buckets.clear();
    return group;
  }
}

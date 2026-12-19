import * as THREE from 'three';
import { damp } from '../core/math';

/**
 * A long lens a long way back, looking very slightly down: the house reads as a stage set.
 * The rig is told what to frame (a point and how many metres tall the picture should be) and
 * eases there; hits add a shake and a snap zoom on top.
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(20, 1, 1, 900);
  /** What it is easing towards. */
  readonly want = { x: 12, y: 2.75, height: 6.9 };
  private cur = { x: 12, y: 2.75, height: 6.9 };
  private shake = 0;
  private punch = 0;
  private t = 0;
  /** Extra zoom multiplier (<1 closer) eased in by cinematics. */
  zoom = 1;
  private zoomCur = 1;

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Jump straight to the target, with no easing (start of a match, a cut). */
  snap() {
    this.cur.x = this.want.x;
    this.cur.y = this.want.y;
    this.cur.height = this.want.height;
    this.zoomCur = this.zoom;
  }

  /** Rattle the picture; `amount` is roughly centimetres at the subject. */
  addShake(amount: number) {
    this.shake = Math.min(1.6, this.shake + amount);
  }

  /** A quick push-in that springs back. */
  addPunch(amount: number) {
    this.punch = Math.min(0.35, this.punch + amount);
  }

  update(dt: number) {
    this.t += dt;
    const c = this.cur;
    c.x = damp(c.x, this.want.x, 3.2, dt);
    c.y = damp(c.y, this.want.y, 2.6, dt);
    c.height = damp(c.height, this.want.height, 2.2, dt);
    this.zoomCur = damp(this.zoomCur, this.zoom, 5, dt);
    this.shake = damp(this.shake, 0, 7, dt);
    this.punch = damp(this.punch, 0, 6, dt);

    const cam = this.camera;
    const h = c.height * this.zoomCur * (1 - this.punch);
    // On a tall, narrow window, widen out so the width of the room still fits.
    const fit = cam.aspect < 1.6 ? 1.6 / cam.aspect : 1;
    const dist = (h * fit) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    const sx = (Math.sin(this.t * 61) + Math.sin(this.t * 37.3)) * 0.02 * this.shake;
    const sy = (Math.cos(this.t * 53) + Math.sin(this.t * 41.7)) * 0.02 * this.shake;
    cam.position.set(c.x + sx, c.y + dist * 0.075 + sy, 1.7 + dist);
    cam.lookAt(c.x + sx, c.y + sy, 1.5);
  }

  /** Where a world point lands on screen, 0…1 from the bottom left. */
  project(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p).project(this.camera);
    out.x = out.x * 0.5 + 0.5;
    out.y = out.y * 0.5 + 0.5;
    return out;
  }
}

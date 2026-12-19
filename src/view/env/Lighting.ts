import * as THREE from 'three';
import type { QualitySettings } from '../../core/Quality';
import type { LampDef, Registry } from './Registry';
import { ramp } from './Sky';

interface Lamp {
  def: LampDef;
  light: THREE.PointLight;
  /** 0…1, eased, so lamps come on and go off rather than snapping. */
  level: number;
  seed: number;
}

/**
 * Light for the whole set. The sun sets behind the house, so outdoors is rim-lit and long-shadowed
 * and the rooms are lit by their own lamps, with shafts coming in through the back windows. As
 * dusk turns to night the lamps take over. Flipping the fuse kills every lamp marked `house`.
 */
export class Lighting {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly fill = new THREE.DirectionalLight(0xffffff, 0.5);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0.6);
  private lamps: Lamp[] = [];
  private dusk = 0;
  private dark = 0;
  private darkTarget = 0;
  /** How dark it is where the player is for reasons other than the fuse (the cellar), 0…1. */
  gloom = 0;
  /** A torch for the player when the fuse has gone. */
  readonly torch = new THREE.PointLight(0xffe2b0, 0, 6, 1.6);

  constructor(
    scene: THREE.Scene,
    reg: Registry,
    private q: QualitySettings,
  ) {
    const s = this.sun;
    s.castShadow = q.shadows > 0;
    s.shadow.mapSize.setScalar(q.shadows || 512);
    const c = s.shadow.camera;
    c.left = -17;
    c.right = 17;
    c.top = 13;
    c.bottom = -9;
    c.near = 1;
    c.far = 70;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.03;
    s.shadow.radius = 3;
    scene.add(s, s.target, this.fill, this.fill.target, this.hemi, this.torch);

    reg.lamps.forEach((def, i) => {
      const light = new THREE.PointLight(def.color, 0, def.distance, 1.7);
      light.position.copy(def.pos);
      scene.add(light);
      this.lamps.push({ def, light, level: 1, seed: i * 7.31 });
    });
    this.setDusk(0);
  }

  setDusk(k: number) {
    this.dusk = Math.max(0, Math.min(1, k));
  }

  setLightsOut(out: boolean) {
    this.darkTarget = out ? 1 : 0;
  }

  /** How dark the house is right now, 0…1 (for the screen effect). */
  get darkness(): number {
    return this.dark;
  }

  update(t: number, dt: number, focus: THREE.Vector3, torchAt: THREE.Vector3 | null) {
    const k = this.dusk;
    this.dark += (this.darkTarget - this.dark) * Math.min(1, dt * 8);

    // Sun until about two thirds of the way through, then the same light comes back as the moon.
    const sunPhase = Math.min(1, k / 0.62);
    const isMoon = k > 0.62;
    const dir = new THREE.Vector3();
    if (!isMoon) {
      const elev = THREE.MathUtils.lerp(0.5, 0.1, sunPhase);
      dir.set(-0.42, Math.sin(elev), -Math.cos(elev) * 0.9).normalize();
      this.sun.color.copy(ramp(sunPhase, [0xffd9a0, 0xff9a52, 0xe0562c]));
      this.sun.intensity = 3.4 * (1 - sunPhase) ** 1.15;
    } else {
      const m = (k - 0.62) / 0.38;
      dir.set(0.45, 0.72, -0.5).normalize();
      this.sun.color.setHex(0x8fb0ff);
      this.sun.intensity = 0.42 * THREE.MathUtils.smoothstep(m, 0, 0.6);
    }
    this.sun.target.position.set(focus.x, 2, 1.5);
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 34);

    // Sky light from the camera side: there is no front wall to stop it.
    this.fill.color.copy(ramp(k, [0xb9c8e6, 0x8f8fc2, 0x3d4a8a, 0x26305e]));
    this.fill.intensity = THREE.MathUtils.lerp(0.55, 0.16, k);
    this.fill.target.position.set(focus.x, 1.5, 1.5);
    this.fill.position.set(focus.x - 6, 9, 20);

    this.hemi.color.copy(ramp(k, [0xc6d4f0, 0x9a8fc0, 0x3a437e, 0x1c2348]));
    this.hemi.groundColor.copy(ramp(k, [0x6a5238, 0x4a3530, 0x1a1a26, 0x0c0d16]));
    this.hemi.intensity = THREE.MathUtils.lerp(0.75, 0.3, k);

    // Lamps: weak against daylight, dominant at night. Only the nearest few are lit at once.
    const base = THREE.MathUtils.lerp(0.62, 1, THREE.MathUtils.smoothstep(k, 0, 0.7));
    // Lamps below ground only count while the view is below ground, and then they come first.
    const under = focus.y < 0;
    const far = (l: Lamp) => Math.abs(l.def.pos.x - focus.x) + (l.def.pos.y < 0 === under ? 0 : 60);
    const order = [...this.lamps].sort((a, b) => far(a) - far(b));
    order.forEach((lamp, i) => {
      const { def, light } = lamp;
      const on = i < this.q.lamps ? 1 : 0;
      lamp.level += (on - lamp.level) * Math.min(1, dt * 4);
      let f = 1;
      if (def.flicker === 'tv') f = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * 9 + Math.sin(t * 23.7) * 2.1)) * (0.75 + 0.25 * Math.sin(t * 2.3 + lamp.seed));
      else if (def.flicker === 'tube') f = Math.sin(t * 0.37 + lamp.seed) > 0.985 ? 0.35 : 0.96 + 0.04 * Math.sin(t * 100);
      else if (def.flicker === 'candle') f = 0.85 + 0.15 * Math.sin(t * 11 + Math.sin(t * 5.1 + lamp.seed) * 3);
      const fuse = def.house ? 1 - this.dark : 1;
      const level = base * f * fuse * lamp.level;
      light.intensity = def.power * level * 0.7;
      // The number of lights switched on never changes (the two just outside the set are still
      // fading out), so the shaders are compiled once and not again mid-match.
      light.visible = i < this.q.lamps + 2;
      if (def.glow) def.glow.emissiveIntensity = (def.glowStrength ?? 2) * (0.25 + 0.75 * base) * f * fuse;
    });

    const murk = Math.max(this.dark, this.gloom);
    if (torchAt && murk > 0.02) {
      this.torch.position.copy(torchAt);
      this.torch.intensity = 9 * murk;
    } else {
      this.torch.intensity = 0;
    }
  }
}

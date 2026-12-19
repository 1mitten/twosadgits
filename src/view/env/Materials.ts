import * as THREE from 'three';
import type { TexSet, Textures } from './ProceduralTextures';

type Std = THREE.MeshStandardMaterial;

interface Opt {
  color?: number;
  rough?: number;
  metal?: number;
  normal?: number;
  emissive?: number;
  glow?: number;
  /** Does not cast a shadow (thin decals, glass, glowing things). */
  noCast?: boolean;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

/** One place for every material, so the same wood is the same wood everywhere and meshes merge. */
export class Mats {
  private cache = new Map<string, Std>();

  constructor(readonly tex: Textures) {}

  private make(key: string, set: TexSet | null, o: Opt): Std {
    let m = this.cache.get(key);
    if (m) return m;
    m = new THREE.MeshStandardMaterial({
      color: o.color ?? 0xffffff,
      roughness: o.rough ?? 0.85,
      metalness: o.metal ?? 0,
      map: set?.map ?? null,
      normalMap: set?.normalMap ?? null,
      side: o.side ?? THREE.FrontSide,
      transparent: o.transparent ?? false,
      opacity: o.opacity ?? 1,
    });
    if (set) m.normalScale.setScalar(o.normal ?? 1);
    if (o.emissive !== undefined) {
      m.emissive.setHex(o.emissive);
      m.emissiveIntensity = o.glow ?? 1;
    }
    m.userData.metres = set?.metres ?? 1;
    if (o.noCast) m.userData.noCast = true;
    // Two-sided shadows stop sunlight leaking through single-skinned walls and roofs.
    m.shadowSide = THREE.DoubleSide;
    this.cache.set(key, m);
    return m;
  }

  /** A named textured surface, optionally tinted. */
  t(name: keyof Textures, o: Opt = {}): Std {
    return this.make(`t:${name}:${o.color ?? ''}:${o.rough ?? ''}:${o.metal ?? ''}:${o.normal ?? ''}`, this.tex[name], o);
  }

  /** Flat paint. */
  paint(color: number, rough = 0.7, metal = 0): Std {
    return this.make(`p:${color}:${rough}:${metal}`, null, { color, rough, metal });
  }

  wood(color: number, rough = 0.6): Std {
    return this.make(`w:${color}:${rough}`, this.tex.woodPaint, { color, rough, normal: 0.6 });
  }

  fabric(color: number, cord = false): Std {
    return this.make(`f:${color}:${cord}`, cord ? this.tex.cord : this.tex.fabric, { color, rough: 0.95, normal: 0.9 });
  }

  metal(color = 0xc8ccd0, rough = 0.35): Std {
    return this.make(`m:${color}:${rough}`, this.tex.metal, { color, rough, metal: 0.9, normal: 0.3 });
  }

  chrome(): Std {
    return this.make('chrome', null, { color: 0xe8ecf0, rough: 0.12, metal: 1 });
  }

  ceramic(color = 0xf2f0ea): Std {
    return this.make(`c:${color}`, null, { color, rough: 0.18 });
  }

  plastic(color: number, rough = 0.4): Std {
    return this.make(`pl:${color}:${rough}`, null, { color, rough });
  }

  /** Something that gives off light: bulbs, screens, signs. Picked up by bloom. */
  glow(color: number, strength = 2): Std {
    return this.make(`g:${color}:${strength}`, null, { color: 0x111111, emissive: color, glow: strength, noCast: true, rough: 0.5 });
  }

  glass(tint = 0x9fb8c8, opacity = 0.22): Std {
    return this.make(`gl:${tint}:${opacity}`, null, { color: tint, rough: 0.05, metal: 0.1, transparent: true, opacity, noCast: true });
  }

  /** A picture on a flat panel. */
  picture(key: string, map: THREE.Texture, glow = 0, rough = 0.8): Std {
    let m = this.cache.get(`pic:${key}`);
    if (m) return m;
    m = new THREE.MeshStandardMaterial({ map, roughness: rough });
    if (glow > 0) {
      m.emissive.setHex(0xffffff);
      m.emissiveMap = map;
      m.emissiveIntensity = glow;
    }
    m.userData.metres = 1;
    m.userData.noCast = true;
    this.cache.set(`pic:${key}`, m);
    return m;
  }

  /** Every material made so far (for lights-out dimming of glowing things, and disposal). */
  all(): Std[] {
    return [...this.cache.values()];
  }
}

import * as THREE from 'three';

export type LampFlicker = 'none' | 'tv' | 'tube' | 'candle';

export interface LampDef {
  id: string;
  pos: THREE.Vector3;
  color: number;
  /** Candela-ish strength once it is properly dark outside. */
  power: number;
  distance: number;
  /** Goes out when the fuse is flipped. */
  house: boolean;
  flicker: LampFlicker;
  /** Glowing material for the bulb or shade, dimmed along with the light. */
  glow?: THREE.MeshStandardMaterial;
  glowStrength?: number;
}

export interface DoorDef {
  id: string;
  /** Hinge position; the leaf swings about the vertical here. */
  hinge: THREE.Vector3;
  leaf: THREE.Object3D;
  /** +1 if the leaf opens towards +x, -1 towards -x. */
  side: 1 | -1;
}

/**
 * Where things are on the set. The builders fill it in as they place furniture; the game view
 * reads it to put sparkles on search spots, hands on drawers, light in lamps and buckets on doors.
 */
export class Registry {
  /** Search spot id → the place a hand would go. */
  readonly spots = new Map<string, THREE.Vector3>();
  /** Search spot id → switch its "been rummaged through" look on or off. */
  readonly rummage = new Map<string, (on: boolean) => void>();
  /** Fixture id → where you stand to use it and where the effect shows. */
  readonly fixtures = new Map<string, THREE.Vector3>();
  readonly lamps: LampDef[] = [];
  /** Where a holdable object sits before anyone has touched it, keyed `kind@x`. */
  readonly rests = new Map<string, { pos: THREE.Vector3; rot: THREE.Euler }>();
  readonly doors: DoorDef[] = [];
  /** Things that move on their own: washing on the line, the telly picture, the pub sign. */
  readonly animated: ((t: number, dt: number) => void)[] = [];
  /** Loose objects the game view moves by name: the phone's handset, the trolley, the cellar door. */
  readonly handles = new Map<string, THREE.Object3D>();
  /** Loose objects that are not part of the merged set (door leaves, drawers that open…). */
  readonly dynamic = new THREE.Group();

  spot(id: string, x: number, y: number, z: number) {
    this.spots.set(id, new THREE.Vector3(x, y, z));
  }

  rest(kind: string, x: number, px: number, py: number, pz: number, rx = 0, ry = 0, rz = 0) {
    this.rests.set(`${kind}@${x}`, { pos: new THREE.Vector3(px, py, pz), rot: new THREE.Euler(rx, ry, rz) });
  }

  /** A loose part that swings or slides when its spot has been searched. */
  openable(id: string, obj: THREE.Object3D, open: { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }) {
    this.dynamic.add(obj);
    const p0 = obj.position.clone();
    const r0 = obj.rotation.clone();
    const prev = this.rummage.get(id);
    this.rummage.set(id, (on) => {
      prev?.(on);
      obj.position.set(p0.x + (on ? (open.x ?? 0) : 0), p0.y + (on ? (open.y ?? 0) : 0), p0.z + (on ? (open.z ?? 0) : 0));
      obj.rotation.set(r0.x + (on ? (open.rx ?? 0) : 0), r0.y + (on ? (open.ry ?? 0) : 0), r0.z + (on ? (open.rz ?? 0) : 0));
    });
  }

  fixture(id: string, x: number, y: number, z: number) {
    this.fixtures.set(id, new THREE.Vector3(x, y, z));
  }

  lamp(def: Omit<LampDef, 'pos'> & { x: number; y: number; z: number }) {
    const { x, y, z, ...rest } = def;
    this.lamps.push({ ...rest, pos: new THREE.Vector3(x, y, z) });
  }
}

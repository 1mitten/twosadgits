/**
 * The loose objects: things you carry, traps once they are laid, coins on the floor.
 * Each is a small group with its origin at the base and +Y up.
 */
import * as THREE from 'three';
import type { ItemKind } from '../sim/House';
import type { Fill } from '../sim/World';
import type { Mats } from './env/Materials';

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A prop with the alternative looks it can switch between. */
export interface Prop {
  root: THREE.Group;
  /** Named sub-groups: e.g. a carpet has `rolled` and `flat`. */
  parts: Record<string, THREE.Object3D>;
  /** How far up the object the hand grips it. */
  grip: number;
}

export function makeProp(kind: ItemKind, m: Mats): Prop {
  const root = new THREE.Group();
  const parts: Record<string, THREE.Object3D> = {};
  let grip = 0;
  const wood = m.wood(0xb98a52, 0.6);
  const steel = m.metal(0xa8adb2, 0.4);

  switch (kind) {
    case 'bucket': {
      // Galvanised, but not so mirror-like that it goes black indoors.
      const side = m.paint(0xaeb6bc, 0.42, 0.45);
      side.side = THREE.DoubleSide;
      root.add(mesh(new THREE.CylinderGeometry(0.16, 0.115, 0.27, 18, 1, true), side, 0, 0.135, 0));
      root.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.012, 18), side, 0, 0.006, 0));
      root.add(mesh(new THREE.TorusGeometry(0.162, 0.009, 6, 22), steel, 0, 0.27, 0).rotateX(Math.PI / 2));
      const handle = mesh(new THREE.TorusGeometry(0.165, 0.006, 5, 18, Math.PI), steel, 0, 0.25, 0);
      handle.rotation.x = -0.5;
      root.add(handle);
      const liquid = mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.01, 18), m.paint(0x6aa8d8, 0.08), 0, 0.22, 0);
      liquid.castShadow = false;
      liquid.visible = false;
      root.add(liquid);
      parts.liquid = liquid;
      grip = 0.27;
      break;
    }
    case 'broom': {
      root.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.25, 7), wood, 0, 0.7, 0));
      root.add(mesh(new THREE.BoxGeometry(0.3, 0.05, 0.07), m.paint(0xb23a2a, 0.5), 0, 0.085, 0));
      root.add(mesh(new THREE.BoxGeometry(0.28, 0.08, 0.05), m.paint(0xd9b878, 0.95), 0, 0.03, 0));
      grip = 0.75;
      break;
    }
    case 'rake': {
      root.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.3, 7), wood, 0, 0.72, 0));
      root.add(mesh(new THREE.BoxGeometry(0.34, 0.025, 0.03), steel, 0, 0.07, 0));
      for (let i = 0; i < 8; i++) root.add(mesh(new THREE.BoxGeometry(0.012, 0.07, 0.012), steel, -0.15 + i * 0.043, 0.03, 0.01));
      grip = 0.75;
      break;
    }
    case 'carpet': {
      const pile = m.t('carpetStair', { rough: 1 });
      const back = m.paint(0x6a5238, 0.95);
      const rolled = new THREE.Group();
      const roll = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.62, 16), pile, 0, 0.1, 0);
      roll.rotation.x = Math.PI / 2;
      rolled.add(roll);
      for (const s of [-1, 1]) {
        const end = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.006, 16), back, 0, 0.1, s * 0.313);
        end.rotation.x = Math.PI / 2;
        rolled.add(end);
      }
      const tie = mesh(new THREE.TorusGeometry(0.103, 0.006, 5, 16), m.paint(0xd9d2c0, 0.8), 0, 0.1, 0);
      rolled.add(tie);
      const flat = new THREE.Group();
      // A runner with a tell-tale ruck in it.
      const geo = new THREE.BoxGeometry(1.25, 0.018, 0.62, 12, 1, 1);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setY(i, pos.getY(i) + Math.exp(-((x - 0.2) ** 2) * 60) * 0.05 + Math.exp(-((x + 0.35) ** 2) * 90) * 0.025);
      }
      geo.computeVertexNormals();
      flat.add(mesh(geo, pile, 0, 0.012, 0));
      flat.visible = false;
      root.add(rolled, flat);
      parts.rolled = rolled;
      parts.flat = flat;
      grip = 0.1;
      break;
    }
    case 'nutcracker': {
      // A golf club, and enough garden twine to be dangerous.
      const loose = new THREE.Group();
      loose.add(mesh(new THREE.CylinderGeometry(0.009, 0.007, 0.95, 6), steel, 0, 0.55, 0));
      loose.add(mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.24, 8), m.plastic(0x1a1a1c, 0.8), 0, 0.93, 0));
      const head = mesh(new THREE.BoxGeometry(0.11, 0.045, 0.03), m.metal(0x8a8e92, 0.25), 0.045, 0.06, 0);
      head.rotation.z = 0.2;
      loose.add(head);
      loose.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), m.paint(0xc9a86a, 0.95), -0.06, 0.045, 0.05));
      // Rigged: the club hung head-down from a pivot, drawn back, with a tripwire at shin height.
      const rigged = new THREE.Group();
      const swing = new THREE.Group();
      swing.position.set(0, 1.55, 0);
      swing.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.8, 6), steel, 0, -0.4, 0));
      const h2 = mesh(new THREE.BoxGeometry(0.04, 0.05, 0.12), m.metal(0x8a8e92, 0.25), 0, -0.8, 0.04);
      swing.add(h2);
      swing.rotation.z = 1.25;
      rigged.add(swing);
      const twine = m.paint(0xc9a86a, 0.95);
      const wire = mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.1, 4), twine, 0, 0.16, 0);
      wire.rotation.x = Math.PI / 2;
      rigged.add(wire);
      const line = mesh(new THREE.CylinderGeometry(0.003, 0.003, 1.45, 4), twine, 0, 0.86, 0.5);
      rigged.add(line);
      rigged.visible = false;
      root.add(loose, rigged);
      parts.loose = loose;
      parts.rigged = rigged;
      parts.swing = swing;
      grip = 0.85;
      break;
    }
    case 'mousetrap': {
      root.add(mesh(new THREE.BoxGeometry(0.13, 0.014, 0.065), m.wood(0xd9b878, 0.7), 0, 0.007, 0));
      const bar = mesh(new THREE.TorusGeometry(0.03, 0.0035, 4, 10, Math.PI), steel, 0.02, 0.016, 0);
      bar.rotation.x = -Math.PI / 2;
      root.add(bar);
      root.add(mesh(new THREE.BoxGeometry(0.02, 0.012, 0.02), m.paint(0xe8c23a, 0.6), -0.035, 0.02, 0));
      grip = 0.01;
      break;
    }
    case 'soap': {
      const g = new THREE.SphereGeometry(0.05, 12, 8);
      g.scale(1, 0.38, 0.66);
      root.add(mesh(g, m.paint(0xf0a8c0, 0.25), 0, 0.02, 0));
      grip = 0.02;
      break;
    }
    case 'glue': {
      const tube = new THREE.Group();
      tube.add(mesh(new THREE.CylinderGeometry(0.02, 0.012, 0.11, 8), m.paint(0xe8c23a, 0.4), 0, 0.055, 0));
      tube.add(mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.03, 8), m.paint(0xc23a2a, 0.4), 0, 0.125, 0));
      const coin = new THREE.Group();
      coin.add(makeCoin(50, m));
      coin.visible = false;
      root.add(tube, coin);
      parts.tube = tube;
      parts.coin = coin;
      grip = 0.05;
      break;
    }
    case 'umbrella': {
      root.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.85, 6), m.metal(0x2a2622, 0.5), 0, 0.5, 0));
      root.add(mesh(new THREE.ConeGeometry(0.05, 0.62, 10), m.fabric(0x1a1a1c), 0, 0.55, 0).rotateX(Math.PI));
      const hook = mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12, Math.PI), m.wood(0x6a4a2a, 0.5), 0.04, 0.075, 0);
      hook.rotation.z = Math.PI;
      root.add(hook);
      // Opened (and promptly ruined) when it takes a bucket.
      const open = mesh(new THREE.ConeGeometry(0.5, 0.2, 10, 1, true), m.fabric(0x1a1a1c), 0, 0.86, 0);
      (open.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      open.visible = false;
      root.add(open);
      parts.open = open;
      grip = 0.12;
      break;
    }
    case 'box': {
      const g = new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      g.scale(0.85, 0.8, 1.2);
      root.add(mesh(g, m.plastic(0xf2f0ea, 0.35), 0, 0, 0));
      root.add(mesh(new THREE.TorusGeometry(0.07, 0.008, 5, 14), m.fabric(0xd9d2c0), 0, 0.006, 0).rotateX(Math.PI / 2));
      grip = 0.03;
      break;
    }
  }
  return { root, parts, grip };
}

const LIQUID: Record<Fill, number> = { empty: 0, water: 0x6aa8d8, wee: 0xd9c23a };

export function setBucketFill(p: Prop, fill: Fill) {
  const l = p.parts.liquid as THREE.Mesh | undefined;
  if (!l) return;
  l.visible = fill !== 'empty';
  if (fill !== 'empty') {
    // Each bucket owns its liquid colour: one may be water while another is not.
    if (!l.userData.own) {
      l.material = (l.material as THREE.MeshStandardMaterial).clone();
      l.material.userData.own = true;
      l.userData.own = true;
    }
    (l.material as THREE.MeshStandardMaterial).color.setHex(LIQUID[fill]);
  }
}

const COIN_LOOK: Record<number, [number, number]> = {
  1: [0xb87333, 0.0115],
  2: [0xb87333, 0.014],
  5: [0xc8ccd0, 0.0105],
  10: [0xc8ccd0, 0.0135],
  20: [0xc8ccd0, 0.012],
  50: [0xc8ccd0, 0.0155],
  100: [0xd9b03a, 0.0125],
  200: [0xd9b03a, 0.0155],
};
const coinGeo = new THREE.CylinderGeometry(1, 1, 0.12, 14);

/** A coin lying flat. Drawn about three times life size so it can be seen from the cheap seats. */
export function makeCoin(value: number, m: Mats): THREE.Mesh {
  const [color, r] = COIN_LOOK[value] ?? COIN_LOOK[10];
  const c = new THREE.Mesh(coinGeo, m.metal(color, 0.28));
  const s = r * 3.4;
  c.scale.set(s, s, s);
  c.position.y = 0.01;
  c.castShadow = true;
  return c;
}

/**
 * Free what a prop holds on the graphics card once it is finished with. Materials come from the
 * shared set and are left alone, apart from the few a prop cloned for itself; the coin shape is
 * shared too.
 */
export function disposeProp(root: THREE.Object3D) {
  root.removeFromParent();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry !== coinGeo) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material;
    if (mat.userData.own) mat.dispose();
  });
}

/** A spill on the floor. */
export function makePuddle(fill: Fill, m: Mats): THREE.Mesh {
  const g = new THREE.CircleGeometry(0.42, 20);
  const pos = g.attributes.position;
  for (let i = 1; i < pos.count; i++) {
    const a = Math.atan2(pos.getY(i), pos.getX(i));
    const k = 1 + 0.18 * Math.sin(a * 3 + 1) + 0.1 * Math.sin(a * 5);
    pos.setXY(i, pos.getX(i) * k * 1.25, pos.getY(i) * k * 0.7);
  }
  const mat = m.glass(fill === 'wee' ? 0xc9b83a : 0x8fb4d0, 0.55).clone();
  mat.roughness = 0.03;
  mat.metalness = 0.2;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.userData.own = true;
  const p = new THREE.Mesh(g, mat);
  p.rotation.x = -Math.PI / 2;
  p.receiveShadow = true;
  return p;
}

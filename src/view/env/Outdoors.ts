/**
 * Everything outside the house: the back garden with its shed and outside loo, the front step,
 * the street of terraces, the pub at the end of it, the ground they all stand on, and the
 * rooftops behind.
 */
import * as THREE from 'three';
import { BAR_X, PUB_DOOR_X } from '../../sim/House';
import type { Builder } from './build';
import { DEPTH, DOOR_H, DOOR_Z0, DOOR_Z1 } from './dims';
import type { Mats } from './Materials';
import { paintTexture } from './ProceduralTextures';
import type { Registry } from './Registry';
import { addDoorLeaf } from './Structure';

function dyn(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function buildOutdoors(b: Builder, m: Mats, reg: Registry) {
  ground(b, m);
  garden(b, m, reg);
  frontStep(b, m, reg);
  street(b, m, reg);
  pub(b, m, reg);
  backdrop(b, m);
}

// ---------------------------------------------------------------------------------------------

function ground(b: Builder, m: Mats) {
  const grass = m.t('grass', { rough: 1 });
  // Back garden lawn, and a strip of it running on in front of the house.
  b.box(grass, -30, -0.6, -6, -0.3, 0, 12);
  b.box(grass, -0.3, -0.6, DEPTH + 1.1, 16.3, -0.04, 12);
  b.box(m.t('patio', { rough: 0.9 }), -0.3, -0.6, DEPTH, 16.3, -0.03, DEPTH + 1.1);
  b.box(m.t('patio', { rough: 0.9 }), -3.4, -0.01, 0.2, -0.3, 0.012, 3.6);
  // Behind the house and street: scrub that only ever shows as a dark edge.
  b.box(m.t('dirt', { rough: 1 }), -0.3, -0.6, -6, 60, -0.03, -0.3);
  // Front step and path, pavement, kerb, road.
  const paving = m.t('paving', { rough: 0.9 });
  b.box(paving, 16.3, -0.6, -0.3, 60, 0, DEPTH + 0.2);
  b.box(m.t('concrete', { rough: 0.9 }), 16.3, -0.6, DEPTH + 0.2, 60, -0.01, DEPTH + 0.42);
  b.box(m.t('tarmac', { rough: 0.85 }), 16.3, -0.6, DEPTH + 0.42, 60, -0.14, 14);
  // Double yellows, worn.
  const yellow = m.paint(0xb99a2a, 0.8);
  b.box(yellow, 18, -0.14, DEPTH + 0.6, 60, -0.135, DEPTH + 0.68);
  b.box(yellow, 18, -0.14, DEPTH + 0.76, 60, -0.135, DEPTH + 0.84);
}

// ---------------------------------------------------------------------------------------------

function garden(b: Builder, m: Mats, reg: Registry) {
  const fence = m.t('fence', { rough: 0.9 });
  const brick = m.t('brickDark');
  const wood = m.t('woodDark', { rough: 0.8 });

  // Back fence (feather-edge panels with posts) and the left boundary wall.
  for (let x = -14; x < -0.4; x += 1.8) {
    const x1 = Math.min(x + 1.8, -0.28);
    b.box(fence, x, 0, -0.16, x1, 1.75 + ((x * 7) % 3) * 0.02, -0.11);
    b.box(wood, x - 0.05, 0, -0.2, x + 0.05, 1.9, -0.08);
    b.box(wood, x, 1.5, -0.11, x1, 1.58, -0.07);
    b.box(wood, x, 0.3, -0.11, x1, 0.38, -0.07);
  }
  b.box(brick, -14.35, 0, -0.3, -14.0, 2.0, 6);
  b.box(m.t('concrete'), -14.4, 2.0, -0.3, -13.95, 2.06, 6);

  // ---- outside loo: brick box, tin roof, a bare bulb and a spider ----
  const lx0 = -13.95;
  const lx1 = -12.3;
  b.box(brick, lx0, 0, 0.1, lx1, 2.3, 0.26);
  // Right-hand wall with its doorway.
  b.box(brick, lx1 - 0.08, 0, 0.1, lx1 + 0.08, 2.3, DOOR_Z0);
  b.box(brick, lx1 - 0.08, 0, DOOR_Z1, lx1 + 0.08, 2.3, 3.0);
  b.box(brick, lx1 - 0.08, DOOR_H, DOOR_Z0, lx1 + 0.08, 2.3, DOOR_Z1);
  b.box(m.t('concrete', { rough: 0.9 }), lx0, 0, 0.26, lx1, 0.03, 3.0);
  // Corrugated roof, sloping forward.
  b.add(new THREE.BoxGeometry(lx1 - lx0 + 0.3, 0.04, 3.2), m.metal(0x6a7a70, 0.6), new THREE.Matrix4().compose(new THREE.Vector3((lx0 + lx1) / 2, 2.36, 1.55), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, 0, 0)), new THREE.Vector3(1, 1, 1)));
  addDoorLeaf(m, reg, 'loo', lx1, 0, DOOR_Z0, DOOR_Z1 - DOOR_Z0 - 0.02, DOOR_H - 0.03, 0x4a6a5a, true, 1);
  const enamel = m.ceramic(0xe2ddcf);
  const tx = -13.1;
  b.rbox(enamel, tx, 0.03, 0.62, 0.3, 0.38, 0.5, 0.12);
  b.rbox(m.wood(0x3a2a1a, 0.5), tx, 0.41, 0.64, 0.4, 0.04, 0.5, 0.015);
  b.rbox(enamel, tx, 1.5, 0.36, 0.42, 0.32, 0.18, 0.05);
  b.rod(m.metal(0x7a6a4a, 0.5), tx, 0.4, 0.34, tx, 1.5, 0.34, 0.02, 6);
  b.rod(m.metal(0x7a6a4a, 0.5), tx + 0.16, 1.5, 0.4, tx + 0.16, 0.95, 0.4, 0.004, 4);
  b.cyl(m.wood(0x3a2a1a), tx + 0.16, 0.86, 0.4, 0.02, 0.1, 6);
  b.cyl(m.plastic(0xf2f0ea, 0.9), tx - 0.55, 0.7, 0.34, 0.055, 0.11, 12);
  b.plane(m.picture('lootext', paintTexture(128, 96, looNotice)), tx + 0.45, 1.35, 0.275, 0.3, 0.22);
  const bulb = m.glow(0xffe0a8, 3);
  b.rod(m.paint(0x2a2622), tx, 2.3, 1.4, tx, 2.02, 1.4, 0.006, 4);
  b.sphere(bulb, tx, 1.98, 1.4, 0.045);
  reg.lamp({ id: 'loo', x: tx, y: 1.75, z: 1.5, color: 0xffd9a0, power: 5, distance: 5, house: false, flicker: 'candle', glow: bulb, glowStrength: 3 });
  reg.fixture('outloo', tx, 0.6, 0.9);

  // ---- compost bin ----
  const cx = -11.4;
  for (let i = 0; i < 5; i++) {
    b.box(fence, cx - 0.45, 0.04 + i * 0.17, 0.3, cx + 0.45, 0.17 + i * 0.17, 0.34);
    b.box(fence, cx - 0.45, 0.04 + i * 0.17, 1.1, cx + 0.45, 0.17 + i * 0.17, 1.14);
    b.box(fence, cx - 0.47, 0.04 + i * 0.17, 0.3, cx - 0.43, 0.17 + i * 0.17, 1.14);
    b.box(fence, cx + 0.43, 0.04 + i * 0.17, 0.3, cx + 0.47, 0.17 + i * 0.17, 1.14);
  }
  b.box(m.t('dirt', { rough: 1 }), cx - 0.42, 0, 0.34, cx + 0.42, 0.7, 1.1);
  const lid = new THREE.Group();
  lid.add(dyn(new THREE.BoxGeometry(1.0, 0.04, 0.9), fence, 0, 0, 0.45));
  lid.position.set(cx, 0.9, 0.28);
  reg.openable('compost', lid, { rx: -1.1 });
  reg.spot('compost', cx, 0.8, 1.0);

  // ---- shed: a lean-to on the fence, open at the front so we can see the junk ----
  const sx0 = -10.3;
  const sx1 = -7.4;
  const shedWood = m.t('fence', { color: 0x8a9a8a, rough: 0.9 });
  b.box(shedWood, sx0, 0, 0.0, sx1, 2.15, 0.06);
  b.box(shedWood, sx0 - 0.06, 0, 0, sx0, 2.15, 1.75);
  b.box(shedWood, sx1, 0, 0, sx1 + 0.06, 2.15, 1.75);
  b.box(m.t('boardsDark', { rough: 0.9 }), sx0, 0, 0.06, sx1, 0.05, 1.75);
  b.add(new THREE.BoxGeometry(sx1 - sx0 + 0.4, 0.05, 2.1), m.paint(0x2a2d31, 0.95), new THREE.Matrix4().compose(new THREE.Vector3((sx0 + sx1) / 2, 2.1, 0.95), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, 0, 0)), new THREE.Vector3(1, 1, 1)));
  for (const x of [sx0 + 0.03, sx1 - 0.03]) b.box(wood, x - 0.04, 0, 1.68, x + 0.04, 1.98, 1.76);
  // Shelf with tins and jars; one jar tips when searched.
  b.box(m.t('woodPine', { rough: 0.8 }), -10.25, 1.2, 0.06, -9.2, 1.24, 0.42);
  [0x7a1f1f, 0x3d5a4a, 0xd9a441, 0x8a8e92].forEach((c, i) => b.cyl(m.metal(c, 0.5), -10.1 + i * 0.2, 1.24, 0.24, 0.07, 0.16 + (i % 2) * 0.06, 10));
  reg.openable('shedshelf', dyn(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10), m.glass(0xb8d0c0, 0.5), -9.4, 1.33, 0.26), { rz: -1.5, y: -0.04, x: 0.08 });
  reg.spot('shedshelf', -9.7, 1.3, 0.5);
  // Toolbox on a workbench.
  b.box(wood, -9.25, 0.05, 0.08, -8.3, 0.8, 0.6);
  b.box(m.t('woodPine', { rough: 0.8 }), -9.3, 0.8, 0.06, -8.25, 0.85, 0.66);
  b.box(m.metal(0xb23a2a, 0.5), -9.05, 0.85, 0.2, -8.55, 1.03, 0.48);
  reg.openable('toolbox', dyn(new THREE.BoxGeometry(0.5, 0.05, 0.28), m.metal(0x9a2a20, 0.5), -8.8, 1.055, 0.34), { rx: -1.2, z: -0.13, y: 0.1 });
  reg.spot('toolbox', -8.85, 1.0, 0.6);
  // Wellies, a lawnmower, flowerpots, a spade.
  for (const s of [0, 1]) {
    b.cyl(m.plastic(0x2f4a2a, 0.5), -8.02 + s * 0.16, 0.05, 0.9, 0.06, 0.36, 10, 0.07);
    b.rbox(m.plastic(0x2f4a2a, 0.5), -8.02 + s * 0.16, 0.05, 1.0, 0.11, 0.09, 0.26, 0.04);
  }
  reg.openable('wellies', dyn(new THREE.CylinderGeometry(0.07, 0.06, 0.36, 10), m.plastic(0x2f4a2a, 0.5), -7.7, 0.23, 1.0), { rz: -1.5, y: -0.11, x: 0.14 });
  reg.spot('wellies', -7.95, 0.4, 1.1);
  b.rbox(m.metal(0xc23a2a, 0.5), -9.85, 0.12, 1.1, 0.5, 0.2, 0.6, 0.06);
  for (const [wx, wz] of [
    [-10.05, 0.9],
    [-9.65, 0.9],
    [-10.05, 1.35],
    [-9.65, 1.35],
  ]) b.add(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 10), m.plastic(0x1a1a1c), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(wx, 0.13, wz));
  b.rod(m.metal(0x8a8e92), -9.85, 0.3, 1.35, -9.85, 1.0, 1.7, 0.015, 5);
  for (let i = 0; i < 3; i++) b.cyl(m.paint(0xa8603c, 0.9), -7.75, 0.05 + i * 0.1, 0.4, 0.12 - i * 0.01, 0.12, 12, 0.14 - i * 0.01);
  b.rod(wood, -7.5, 0.05, 0.2, -7.55, 1.3, 0.12, 0.018, 5);
  b.box(m.metal(0x7a7e82, 0.5), -7.6, 0.05, 0.14, -7.42, 0.3, 0.17);
  reg.rest('nutcracker', -9.05, -9.5, 0.05, 1.4, 0, 0.2, 0.16);
  reg.rest('bucket', -8.45, -8.5, 0.05, 1.2);
  reg.rest('rake', -6.2, -6.3, 0, 0.18, 0.1, 0, 0.06);

  // ---- bird table, washing line, gnome, a pot with something dead in it ----
  const bt = -5.4;
  b.rod(wood, bt, 0, 1.1, bt, 1.35, 1.1, 0.03, 6);
  b.box(wood, bt - 0.26, 1.35, 0.86, bt + 0.26, 1.38, 1.34);
  for (const [px, pz] of [
    [-0.22, -0.2],
    [0.22, -0.2],
    [-0.22, 0.2],
    [0.22, 0.2],
  ]) b.rod(wood, bt + px, 1.38, 1.1 + pz, bt + px, 1.62, 1.1 + pz, 0.012, 4);
  const roof = new THREE.Group();
  const r1 = dyn(new THREE.BoxGeometry(0.62, 0.02, 0.36), wood, 0, 0.07, 0.15);
  r1.rotation.x = 0.5;
  const r2 = dyn(new THREE.BoxGeometry(0.62, 0.02, 0.36), wood, 0, 0.07, -0.15);
  r2.rotation.x = -0.5;
  roof.add(r1, r2);
  roof.position.set(bt, 1.62, 1.1);
  reg.openable('birdtable', roof, { rz: 0.5, y: 0.08, x: 0.14 });
  reg.spot('birdtable', bt, 1.45, 1.2);

  // Washing line with last week's washing still on it.
  const lz = 1.25;
  for (const x of [-5.0, -2.7]) {
    b.rod(m.metal(0x8a8e92, 0.5), x, 0, lz, x, 2.0, lz, 0.025, 6);
    b.rod(m.metal(0x8a8e92, 0.5), x - 0.2, 1.95, lz, x + 0.2, 1.95, lz, 0.02, 6);
  }
  b.rod(m.plastic(0xd8dfc8), -5.0, 1.95, lz, -2.7, 1.95, lz, 0.006, 4);
  const washing: THREE.Mesh[] = [];
  const items: [number, number, number, number][] = [
    [-4.55, 0.5, 0.62, 0xd9d2c0],
    [-3.95, 0.34, 0.34, 0xb23a2a],
    [-3.5, 0.42, 0.7, 0x26324a],
    [-3.05, 0.2, 0.3, 0xe8c23a],
  ];
  for (const [x, w, h, c] of items) {
    const g = new THREE.PlaneGeometry(w, h, 4, 6);
    g.translate(0, -h / 2, 0);
    const mesh = new THREE.Mesh(g, m.fabric(c));
    (mesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    mesh.position.set(x, 1.94, lz);
    mesh.castShadow = true;
    reg.dynamic.add(mesh);
    washing.push(mesh);
    b.box(m.wood(0xb98a52), x - w / 2 + 0.04, 1.92, lz - 0.012, x - w / 2 + 0.06, 1.99, lz + 0.012);
    b.box(m.wood(0xb98a52), x + w / 2 - 0.06, 1.92, lz - 0.012, x + w / 2 - 0.04, 1.99, lz + 0.012);
  }
  reg.animated.push((t) => {
    washing.forEach((w, i) => {
      w.rotation.x = Math.sin(t * 1.3 + i * 1.7) * 0.12 + Math.sin(t * 0.47 + i) * 0.08;
    });
  });

  // Gnome, fishing in the lawn. Tips over when searched.
  const gnome = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => gnome.add(dyn(geo, mat, x, y, z));
  add(new THREE.CylinderGeometry(0.1, 0.13, 0.22, 12), m.ceramic(0x3a5ac2), 0, 0.11, 0);
  add(new THREE.SphereGeometry(0.09, 12, 10), m.ceramic(0xe8b89a), 0, 0.29, 0);
  add(new THREE.ConeGeometry(0.1, 0.24, 12), m.ceramic(0xc23a2a), 0, 0.46, 0);
  add(new THREE.SphereGeometry(0.075, 10, 8), m.ceramic(0xf2f0ea), 0, 0.23, 0.05);
  add(new THREE.CylinderGeometry(0.005, 0.005, 0.5, 4), m.paint(0x6a5238), 0.1, 0.3, 0.12).rotation.x = 0.9;
  gnome.position.set(-3.4, 0, 1.15);
  reg.openable('gnome', gnome, { rz: -1.45, y: 0.1, x: 0.12 });
  reg.spot('gnome', -3.4, 0.3, 1.2);

  // Big terracotta pot.
  const pot = new THREE.Group();
  pot.add(dyn(new THREE.CylinderGeometry(0.26, 0.18, 0.42, 14), m.paint(0xa8603c, 0.9), 0, 0.21, 0));
  pot.add(dyn(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 14), m.t('dirt', { rough: 1 }), 0, 0.41, 0));
  for (let i = 0; i < 7; i++) {
    const tw = dyn(new THREE.CylinderGeometry(0.006, 0.01, 0.5 + (i % 3) * 0.12, 4), m.paint(0x5a4a2a, 0.9), Math.cos(i * 2.1) * 0.08, 0.62, Math.sin(i * 2.1) * 0.08);
    tw.rotation.set(Math.sin(i * 3) * 0.3, 0, Math.cos(i * 2) * 0.3);
    pot.add(tw);
  }
  pot.position.set(-2.0, 0.012, 0.85);
  reg.openable('plantpot', pot, { rz: -1.4, y: 0.2, x: 0.25 });
  reg.spot('plantpot', -2.0, 0.5, 0.95);

  // Outside tap with a hose that has never once been coiled properly.
  b.rod(m.metal(0xb9a060, 0.4), -0.25, 0.75, 1.15, -0.42, 0.75, 1.15, 0.016, 6);
  b.rod(m.metal(0xb9a060, 0.4), -0.42, 0.75, 1.15, -0.42, 0.68, 1.15, 0.014, 6);
  b.add(new THREE.TorusGeometry(0.2, 0.022, 6, 22), m.plastic(0x4a8a3a, 0.5), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(-0.85, 0.035, 1.2));
  b.add(new THREE.TorusGeometry(0.15, 0.022, 6, 22), m.plastic(0x4a8a3a, 0.5), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(-0.82, 0.07, 1.22));
  b.rod(m.plastic(0x4a8a3a, 0.5), -0.42, 0.68, 1.15, -0.72, 0.06, 1.1, 0.02, 6);
  reg.fixture('tap', -0.85, 0.5, 1.3);

  // A few weeds, a deflated football, the barbecue from 2019.
  const weed = m.paint(0x5a7a34, 0.9);
  for (let i = 0; i < 26; i++) {
    const x = -13.6 + ((i * 7.31) % 13);
    const z = 0.1 + ((i * 3.77) % 3.2);
    b.add(new THREE.ConeGeometry(0.03, 0.16 + (i % 4) * 0.05, 4), weed, new THREE.Matrix4().compose(new THREE.Vector3(x, 0.08, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((i % 3) * 0.2 - 0.2, i, (i % 5) * 0.12 - 0.24)), new THREE.Vector3(1, 1, 1)));
  }
  b.sphere(m.plastic(0xd9d2c0, 0.6), -6.9, 0.09, 0.9, 0.12, 1, 0.75, 1);
  b.cyl(m.metal(0x2a2622, 0.6), -1.15, 0.5, 0.55, 0.26, 0.2, 14, 0.3);
  for (let i = 0; i < 3; i++) b.rod(m.metal(0x2a2622, 0.6), -1.15 + Math.cos(i * 2.09) * 0.2, 0.5, 0.55 + Math.sin(i * 2.09) * 0.2, -1.15 + Math.cos(i * 2.09) * 0.3, 0, 0.55 + Math.sin(i * 2.09) * 0.3, 0.012, 5);

  // Light over the back door.
  const lampGlow = m.glow(0xffd9a0, 3);
  // (Over the door itself: the drainpipe and the way up it are to the camera side.)
  b.rbox(m.paint(0x2a2622, 0.5), -0.33, 2.24, 2.17, 0.12, 0.2, 0.12, 0.03);
  b.sphere(lampGlow, -0.42, 2.29, 2.17, 0.06);
  reg.lamp({ id: 'backdoor', x: -0.9, y: 2.2, z: 2.6, color: 0xffcf8a, power: 9, distance: 9, house: true, flicker: 'none', glow: lampGlow, glowStrength: 3 });
}

// ---------------------------------------------------------------------------------------------

function frontStep(b: Builder, m: Mats, reg: Registry) {
  const brick = m.t('brickDark');
  // Step, doormat (lifts when searched), low wall and gate posts.
  b.box(m.t('concrete', { rough: 0.9 }), 16.25, 0, DOOR_Z0 - 0.2, 16.75, 0.08, DOOR_Z1 + 0.2);
  const mat = new THREE.Group();
  mat.add(dyn(new THREE.BoxGeometry(0.5, 0.025, 0.8), m.fabric(0x6a5238), 0.25, 0, 0));
  mat.position.set(16.5, 0.095, (DOOR_Z0 + DOOR_Z1) / 2);
  reg.openable('doormat', mat, { rz: 0.9 });
  reg.spot('doormat', 16.7, 0.15, 2.2);
  b.box(brick, 16.25, 0, 0.0, 18.35, 0.75, 0.2);
  b.box(m.t('concrete'), 16.2, 0.75, -0.03, 18.4, 0.81, 0.23);
  for (const z of [0.1, DEPTH]) {
    b.box(brick, 18.3, 0, z - 0.14, 18.6, 1.05, z + 0.14);
    b.box(m.t('concrete'), 18.26, 1.05, z - 0.18, 18.64, 1.12, z + 0.18);
  }
  // The coal hole: an iron plate in the path, and under it the chute to the cellar.
  b.cyl(m.metal(0x2a2d31, 0.65), 17.55, 0.001, 2.2, 0.3, 0.018, 18);
  b.cyl(m.metal(0x3a3d41, 0.6), 17.55, 0.019, 2.2, 0.22, 0.006, 18);
  b.box(m.metal(0x1a1c1f, 0.6), 17.45, 0.025, 2.17, 17.65, 0.04, 2.23);
  reg.fixture('chute', 17.55, 0.15, 2.2);
  // Recycling box, overflowing with cans.
  const rx = 18.3;
  b.box(m.plastic(0x2a5a9a, 0.6), rx - 0.3, 0, 0.55, rx + 0.3, 0.34, 1.0);
  for (let i = 0; i < 8; i++) b.cyl(m.metal([0xd9c23a, 0xc23a2a, 0x3a5ac2, 0x8a8e92][i % 4], 0.3), rx - 0.2 + (i % 4) * 0.13, 0.34 + Math.floor(i / 4) * 0.02, 0.68 + Math.floor(i / 4) * 0.16, 0.033, 0.12, 8);
  reg.openable('recycling', dyn(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 8), m.metal(0xd9c23a, 0.3), rx + 0.1, 0.42, 0.9), { x: 0.35, y: -0.38, z: 0.3, rz: 1.57 });
  reg.spot('recycling', rx, 0.4, 0.95);
  // A dead hanging basket and the house number.
  b.rod(m.metal(0x2a2622), 16.25, 2.3, 0.9, 16.6, 2.3, 0.9, 0.012, 5);
  b.sphere(m.paint(0x5a4a2a, 0.95), 16.58, 2.0, 0.9, 0.2, 1, 0.75, 1);
  b.plane(m.picture('num', paintTexture(64, 64, (c) => houseNumber(c, '13'))), 16.26, 1.7, 1.2, 0.2, 0.2, Math.PI / 2);
  const glow = m.glow(0xffd9a0, 3);
  b.rbox(m.paint(0x2a2622, 0.5), 16.33, 2.25, 3.0, 0.12, 0.2, 0.12, 0.03);
  b.sphere(glow, 16.42, 2.3, 3.0, 0.06);
  reg.lamp({ id: 'frontdoor', x: 16.9, y: 2.2, z: 2.7, color: 0xffcf8a, power: 9, distance: 9, house: true, flicker: 'none', glow, glowStrength: 3 });
}

// ---------------------------------------------------------------------------------------------

function street(b: Builder, m: Mats, reg: Registry) {
  const brick = m.t('brick');
  const dark = m.t('brickDark');
  const white = m.wood(0xdedad0, 0.5);
  const slate = m.t('slate', { rough: 0.7 });

  // A terrace of four fronts between our house and the pub.
  const x0 = 18.6;
  const n = 4;
  const w = (39.2 - x0) / n;
  const doorCols = [0x26324a, 0x3d5a4a, 0x7a1f1f, 0x2a2622];
  for (let i = 0; i < n; i++) {
    const hx = x0 + i * w;
    const face = i % 2 ? m.t('pebbledash', { rough: 0.95 }) : brick;
    b.box(face, hx, 0, -0.5, hx + w, 5.6, -0.2);
    // Front door with a step and a fanlight.
    const dx = hx + 0.9;
    b.box(white, dx - 0.5, 0, -0.2, dx + 0.5, 2.25, -0.14);
    b.box(m.paint(doorCols[i], 0.4), dx - 0.42, 0.1, -0.14, dx + 0.42, 2.0, -0.1);
    b.box(m.glow(i === 1 ? 0xffd28a : 0x4a4030, i === 1 ? 0.6 : 0.3), dx - 0.36, 2.02, -0.14, dx + 0.36, 2.2, -0.11);
    b.box(m.t('concrete'), dx - 0.6, 0, -0.2, dx + 0.6, 0.1, 0.15);
    b.sphere(m.metal(0xb9a060, 0.3), dx + 0.28, 1.05, -0.08, 0.03);
    // Bay window downstairs, sash upstairs; some lit, some dark, one with the telly on.
    const lit = [0xffcf8a, 0x1c1a20, 0x8fb4ff, 0xffb76a][i];
    const lit2 = [0x1c1a20, 0xffc27a, 0x1c1a20, 0xffe0b0][i];
    window3(b, m, hx + 2.3, 0.75, hx + 4.3, 2.15, lit, i === 2 ? 1.0 : 1.6, true);
    window3(b, m, hx + 0.5, 3.3, hx + 1.5, 4.7, lit2, 1.4, false);
    window3(b, m, hx + 2.6, 3.3, hx + 4.0, 4.7, i === 0 ? 0xffb76a : 0x1c1a20, 1.2, false);
    // Low wall with railings, a little front patch.
    b.box(dark, hx + 0.1, 0, 0.46, hx + w - 0.1, 0.5, 0.62);
    b.box(m.t('concrete'), hx + 0.06, 0.5, 0.42, hx + w - 0.06, 0.56, 0.66);
    b.box(dark, hx - 0.07, 0, -0.2, hx + 0.07, 0.9, 0.62);
    // Drainpipe between houses.
    b.rod(m.paint(0x2a2d31, 0.5), hx + 0.06, 0, -0.15, hx + 0.06, 5.6, -0.15, 0.045, 6);
  }
  // One long roof with chimneys.
  b.add(new THREE.BoxGeometry(39.2 - x0 + 0.4, 0.1, 3.2), slate, new THREE.Matrix4().compose(new THREE.Vector3((x0 + 39.2) / 2, 6.45, -1.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.62, 0, 0)), new THREE.Vector3(1, 1, 1)));
  b.rod(m.paint(0x2a2d31, 0.5), x0, 5.58, -0.12, 39.2, 5.58, -0.12, 0.06, 6);
  for (let i = 0; i < n; i++) {
    const cx = x0 + i * w + 0.1;
    b.box(dark, cx - 0.4, 6.6, -2.9, cx + 0.4, 8.1, -2.3);
    b.cyl(m.paint(0xa8603c, 0.8), cx - 0.18, 8.1, -2.6, 0.11, 0.3, 8, 0.09);
    b.cyl(m.paint(0xa8603c, 0.8), cx + 0.18, 8.1, -2.6, 0.11, 0.3, 8, 0.09);
  }

  // Street lamps: sodium orange, one of them on the blink.
  [19.8, 29.6, 34.6].forEach((lx, i) => {
    const post = m.paint(0x2a2d31, 0.5);
    b.cyl(post, lx, 0, 0.95, 0.07, 0.9, 8, 0.05);
    b.rod(post, lx, 0.9, 0.95, lx, 4.5, 0.95, 0.04, 8);
    b.rod(post, lx, 4.5, 0.95, lx, 4.62, 1.75, 0.035, 6);
    const glow = m.glow(0xffa040 + i, 4);
    b.rbox(m.paint(0x3a3d41, 0.5), lx, 4.58, 1.9, 0.18, 0.1, 0.44, 0.04);
    b.box(glow, lx - 0.07, 4.555, 1.72, lx + 0.07, 4.58, 2.08);
    reg.lamp({ id: `street${i}`, x: lx, y: 4.2, z: 2.0, color: 0xff9a3a, power: 26, distance: 13, house: false, flicker: i === 1 ? 'tube' : 'none', glow, glowStrength: 4 });
  });

  // Wheelie bin (tips across the path when armed).
  const bin = new THREE.Group();
  const green = m.plastic(0x2f5a3a, 0.55);
  bin.add(dyn(new THREE.BoxGeometry(0.52, 0.9, 0.6), green, 0, 0.55, 0));
  const lidB = dyn(new THREE.BoxGeometry(0.58, 0.06, 0.66), green, 0, 1.03, 0);
  bin.add(lidB);
  for (const s of [-1, 1]) {
    const wh = dyn(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12), m.plastic(0x1a1a1c), s * 0.22, 0.1, -0.22);
    wh.rotation.z = Math.PI / 2;
    bin.add(wh);
  }
  bin.add(dyn(new THREE.PlaneGeometry(0.22, 0.22), m.picture('bin13', paintTexture(64, 64, (c) => houseNumber(c, '13'))), 0, 0.6, 0.305));
  bin.position.set(21.5, 0, 1.15);
  reg.dynamic.add(bin);
  reg.rummage.set('fixture:bin', (on) => {
    bin.rotation.x = on ? Math.PI / 2 - 0.05 : 0;
    bin.position.set(21.5, on ? 0.3 : 0, on ? 1.5 : 1.15);
  });
  reg.fixture('bin', 21.5, 0.8, 1.4);

  // Shopping trolley, a long way from any shop. One careful owner.
  const trolley = new THREE.Group();
  const wire = m.metal(0xb4b8bc, 0.35);
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = wire) => trolley.add(dyn(new THREE.BoxGeometry(w, h, d), mat, x, y, z));
  bar(0.86, 0.03, 0.5, 0, 0.36, 0);
  for (const y of [0.5, 0.64, 0.78]) {
    bar(0.86, 0.02, 0.02, 0, y, 0.25);
    bar(0.86, 0.02, 0.02, 0, y, -0.25);
    bar(0.02, 0.02, 0.5, 0.43, y, 0);
    bar(0.02, 0.02, 0.5, -0.43, y, 0);
  }
  for (let i = 0; i < 7; i++) {
    bar(0.015, 0.44, 0.015, -0.43 + i * 0.143, 0.57, 0.25);
    bar(0.015, 0.44, 0.015, -0.43 + i * 0.143, 0.57, -0.25);
  }
  for (const sx of [-0.43, 0.43]) for (const sz of [-0.25, 0.25]) bar(0.025, 0.3, 0.025, sx * 0.9, 0.21, sz * 0.9);
  bar(0.03, 0.03, 0.56, -0.5, 0.92, 0, m.plastic(0xc23a2a, 0.5));
  for (const sz of [-0.25, 0.25]) bar(0.1, 0.03, 0.03, -0.46, 0.86, sz);
  for (const sx of [-0.38, 0.38]) {
    for (const sz of [-0.22, 0.22]) {
      const wh = dyn(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 10), m.plastic(0x1a1a1c), sx, 0.06, sz);
      wh.rotation.x = Math.PI / 2;
      trolley.add(wh);
    }
  }
  trolley.position.set(20.2, 0, 1.5);
  reg.dynamic.add(trolley);
  reg.handles.set('trolley', trolley);
  reg.fixture('trolley', 20.2, 0.95, 1.6);

  // Milk crate by a doorstep (kicked into the path when armed).
  const crate = new THREE.Group();
  const blue = m.plastic(0x2a4a9a, 0.6);
  crate.add(dyn(new THREE.BoxGeometry(0.42, 0.03, 0.32), blue, 0, 0.015, 0));
  for (const sz of [-0.15, 0.15]) crate.add(dyn(new THREE.BoxGeometry(0.42, 0.26, 0.02), blue, 0, 0.14, sz));
  for (const sx of [-0.2, 0.2]) crate.add(dyn(new THREE.BoxGeometry(0.02, 0.26, 0.32), blue, sx, 0.14, 0));
  for (let i = 0; i < 3; i++) {
    crate.add(dyn(new THREE.CylinderGeometry(0.04, 0.045, 0.22, 8), m.glass(0xe8f0f0, 0.3), -0.12 + i * 0.12, 0.14, -0.05));
    crate.add(dyn(new THREE.CylinderGeometry(0.02, 0.03, 0.08, 8), m.glass(0xe8f0f0, 0.3), -0.12 + i * 0.12, 0.29, -0.05));
  }
  crate.position.set(25.7, 0, 0.5);
  reg.dynamic.add(crate);
  reg.rummage.set('fixture:crate', (on) => {
    crate.position.set(on ? 25.75 : 25.7, on ? 0.14 : 0, on ? 2.2 : 0.5);
    crate.rotation.set(on ? 0.3 : 0, on ? 0.7 : 0, on ? 1.2 : 0);
  });
  reg.fixture('crate', 25.7, 0.4, 0.9);

  // Drain grate in the gutter.
  b.box(m.metal(0x3a3d41, 0.7), 24.0, 0.001, DEPTH - 0.3, 24.6, 0.012, DEPTH + 0.1);
  for (let i = 0; i < 6; i++) b.box(m.paint(0x0a0a0c, 0.9), 24.05 + i * 0.09, 0.012, DEPTH - 0.26, 24.09 + i * 0.09, 0.014, DEPTH + 0.06);
  reg.spot('drain', 24.3, 0.05, DEPTH - 0.1);

  // Phone box. Smells exactly how you think.
  phoneBox(b, m, reg, 27, 0.75);

  // Loose paving slab (rocks up on one edge when propped).
  const slab = new THREE.Group();
  slab.add(dyn(new THREE.BoxGeometry(0.6, 0.05, 0.6), m.t('paving', { rough: 0.9 }), 0.3, 0.025, 0));
  slab.position.set(31.7, 0.001, 2.2);
  reg.dynamic.add(slab);
  reg.rummage.set('fixture:slab', (on) => {
    slab.rotation.z = on ? 0.22 : 0;
  });
  reg.fixture('slab', 32, 0.1, 2.2);

  // Flower tub and bench outside the pub.
  const tub = new THREE.Group();
  tub.add(dyn(new THREE.CylinderGeometry(0.36, 0.3, 0.42, 12), m.t('woodDark', { rough: 0.8 }), 0, 0.21, 0));
  for (let i = 0; i < 9; i++) {
    const f = dyn(new THREE.SphereGeometry(0.07, 8, 6), m.paint([0xd9442e, 0xe8c23a, 0xe89aa8][i % 3], 0.8), Math.cos(i * 0.7) * 0.2, 0.5 + (i % 2) * 0.05, Math.sin(i * 0.7) * 0.2);
    tub.add(f);
  }
  tub.add(dyn(new THREE.SphereGeometry(0.3, 10, 8), m.paint(0x3d5a2c, 0.95), 0, 0.42, 0));
  tub.position.set(35.2, 0, 0.95);
  reg.openable('tub', tub, { rz: -0.35, x: 0.08 });
  reg.spot('tub', 35.2, 0.5, 1.1);

  const wood = m.t('woodDark', { rough: 0.7 });
  const bx = 37;
  for (let i = 0; i < 4; i++) b.box(wood, bx - 0.8, 0.44, 0.75 + i * 0.11, bx + 0.8, 0.47, 0.84 + i * 0.11);
  for (let i = 0; i < 3; i++) b.box(wood, bx - 0.8, 0.6 + i * 0.13, 0.7, bx + 0.8, 0.7 + i * 0.13, 0.73);
  for (const s of [-1, 1]) {
    b.box(m.metal(0x2a2d31, 0.6), bx + s * 0.72, 0, 0.72, bx + s * 0.76, 0.98, 0.76);
    b.box(m.metal(0x2a2d31, 0.6), bx + s * 0.72, 0, 1.14, bx + s * 0.76, 0.46, 1.18);
    b.box(m.metal(0x2a2d31, 0.6), bx + s * 0.72, 0.4, 0.72, bx + s * 0.76, 0.44, 1.18);
  }
  reg.openable('bench', dyn(new THREE.CylinderGeometry(0.04, 0.03, 0.14, 10), m.glass(0xd8c8a0, 0.5), bx + 0.5, 0.54, 0.95), { rz: 1.5, y: -0.04, x: 0.1 });
  reg.spot('bench', bx, 0.5, 1.0);
}

/** A framed window with a glowing pane behind it. */
function window3(b: Builder, m: Mats, x0: number, y0: number, x1: number, y1: number, light: number, strength: number, bay: boolean, wallZ = -0.2) {
  const white = m.wood(0xdedad0, 0.5);
  const z = wallZ + (bay ? 0.3 : 0.04);
  const lit = light !== 0x1c1a20;
  if (bay) {
    b.box(m.t('brick'), x0 - 0.1, 0, wallZ, x1 + 0.1, y0, z + 0.02);
    b.box(m.t('slate'), x0 - 0.16, y1 + 0.1, wallZ, x1 + 0.16, y1 + 0.2, z + 0.1);
  }
  b.box(white, x0 - 0.08, y0 - 0.08, z - 0.06, x1 + 0.08, y1 + 0.08, z);
  b.box(lit ? m.glow(light, strength * 0.42) : m.paint(0x14161c, 0.2), x0, y0, z - 0.03, x1, y1, z + 0.005);
  const cx = (x0 + x1) / 2;
  b.box(white, cx - 0.025, y0, z, cx + 0.025, y1, z + 0.02);
  b.box(white, x0, (y0 + y1) / 2 - 0.02, z, x1, (y0 + y1) / 2 + 0.02, z + 0.02);
  if (lit) {
    // Half-drawn curtains.
    b.box(m.fabric(0x5a2a20), x0, y0, z + 0.004, x0 + (x1 - x0) * 0.18, y1, z + 0.012);
    b.box(m.fabric(0x5a2a20), x1 - (x1 - x0) * 0.18, y0, z + 0.004, x1, y1, z + 0.012);
  }
  b.box(m.t('concrete'), x0 - 0.12, y0 - 0.14, z - 0.06, x1 + 0.12, y0 - 0.08, z + 0.08);
}

function phoneBox(b: Builder, m: Mats, reg: Registry, x: number, z: number) {
  const red = m.paint(0xa01c1c, 0.45);
  const glass = m.glass(0xc8d8d0, 0.25);
  const w = 0.45;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(red, x + sx * w - 0.05, 0, z + sz * w - 0.05, x + sx * w + 0.05, 2.3, z + sz * w + 0.05);
  b.box(red, x - w - 0.05, 2.3, z - w - 0.05, x + w + 0.05, 2.55, z + w + 0.05);
  b.sphere(red, x, 2.55, z, w + 0.05, 1, 0.32, 1);
  b.box(red, x - w, 0, z - w, x + w, 0.12, z + w);
  b.box(red, x - w, 0, z - w - 0.02, x + w, 2.3, z - w + 0.02);
  for (const sx of [-1, 1]) b.box(glass, x + sx * w - 0.01, 0.12, z - w, x + sx * w + 0.01, 2.3, z + w);
  for (let i = 1; i < 6; i++) for (const sx of [-1, 1]) b.box(red, x + sx * w - 0.02, 0.12 + i * 0.36, z - w, x + sx * w + 0.02, 0.15 + i * 0.36, z + w);
  const sign = m.glow(0xfff2d0, 1.4);
  b.box(sign, x - w + 0.06, 2.34, z + w + 0.05, x + w - 0.06, 2.5, z + w + 0.06);
  b.plane(m.picture('tel', paintTexture(128, 28, telSign), 1.2), x, 2.42, z + w + 0.065, 0.74, 0.15);
  // The phone itself, and the coin return.
  b.box(m.metal(0x3a3d41, 0.5), x - 0.2, 1.0, z - w + 0.02, x + 0.2, 1.6, z - w + 0.2);
  b.rbox(m.plastic(0x1a1a1c, 0.4), x - 0.12, 1.35, z - w + 0.24, 0.07, 0.24, 0.06, 0.02);
  reg.openable('phonebox', dyn(new THREE.BoxGeometry(0.1, 0.07, 0.02), m.metal(0x8a8e92, 0.4), x + 0.1, 1.08, z - w + 0.21), { rx: 0.9, y: -0.02, z: 0.02 });
  reg.spot('phonebox', x, 1.1, z);
  reg.lamp({ id: 'phonebox', x, y: 2.1, z, color: 0xfff0d0, power: 3, distance: 4, house: false, flicker: 'tube', glow: sign, glowStrength: 1.4 });
}

// ---------------------------------------------------------------------------------------------

function pub(b: Builder, m: Mats, reg: Registry) {
  const x0 = PUB_DOOR_X;
  const x1 = 46.6;
  const top = 3.3;
  const tile = m.t('tileGreen', { rough: 0.25 });
  const wood = m.t('woodDark', { rough: 0.4 });
  const brick = m.t('brick');

  // Floor, back wall, end walls. The left wall has the door; the front is open like the house.
  b.box(m.t('carpetPub', { rough: 1 }), x0, -0.02, 0, x1, 0.012, DEPTH);
  b.box(brick, x0 - 0.3, 0, -0.3, x1 + 0.3, 7.2, -0.03);
  b.box(m.t('wpPub', { rough: 0.9 }), x0, 1.1, -0.03, x1, top, 0);
  b.box(wood, x0, 0, -0.03, x1, 1.1, 0.02);
  b.box(wood, x0, 1.1, 0, x1, 1.16, 0.05);
  // Left wall with doorway: glazed green tiles outside, like every proper local.
  b.box(tile, x0 - 0.3, 0, 0, x0, top + 0.5, DOOR_Z0);
  b.box(tile, x0 - 0.3, 0, DOOR_Z1, x0, top + 0.5, DEPTH);
  b.box(tile, x0 - 0.3, DOOR_H + 0.1, DOOR_Z0, x0, top + 0.5, DOOR_Z1);
  b.box(brick, x0 - 0.3, top + 0.5, 0, x0, 7.2, DEPTH);
  b.box(brick, x1, 0, 0, x1 + 0.3, 7.2, DEPTH);
  b.box(m.t('wpPub', { rough: 0.9 }), x1 - 0.02, 0, 0, x1, top, DEPTH);
  addDoorLeaf(m, reg, 'pub', x0 - 0.15, 0, DOOR_Z0, DOOR_Z1 - DOOR_Z0 - 0.02, DOOR_H + 0.05, 0x1f4a36, true, 1);
  // Ceiling with beams, and rooms above (curtained, lit).
  b.box(m.t('ceiling', { color: 0xd8c8a0 }), x0, top, 0, x1, top + 0.35, DEPTH);
  for (let x = x0 + 0.8; x < x1; x += 1.3) b.box(wood, x - 0.07, top - 0.16, 0, x + 0.07, top, DEPTH);
  b.box(m.t('pebbledash', { color: 0xe6dcc0, rough: 0.95 }), x0, top + 0.35, DEPTH - 0.25, x1, 7.2, DEPTH);
  for (const wx of [41.4, 43.3, 45.2]) window3(b, m, wx - 0.55, 5.1, wx + 0.55, 6.5, wx < 42 ? 0xffc27a : wx > 45 ? 0xffb76a : 0x1c1a20, 1.2, false, DEPTH);
  b.add(new THREE.BoxGeometry(x1 - x0 + 1, 0.1, 3.6), m.t('slate', { rough: 0.7 }), new THREE.Matrix4().compose(new THREE.Vector3((x0 + x1) / 2, 7.9, 2.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.6, 0, 0)), new THREE.Vector3(1, 1, 1)));

  // The sign across the front, lit from above.
  const signTex = paintTexture(1024, 160, pubSign);
  b.box(m.paint(0x14301f, 0.4), x0 - 0.3, top + 0.4, DEPTH, x1 + 0.3, top + 1.3, DEPTH + 0.1);
  b.plane(m.picture('pubsign', signTex, 0.38), (x0 + x1) / 2, top + 0.85, DEPTH + 0.105, x1 - x0 + 0.2, 0.74);
  for (let x = x0 + 0.5; x < x1; x += 1.5) {
    const g = m.glow(0xffd9a0, 4);
    b.rod(m.metal(0xb9a060, 0.3), x, top + 1.3, DEPTH + 0.1, x, top + 1.42, DEPTH + 0.5, 0.012, 5);
    b.sphere(g, x, top + 1.4, DEPTH + 0.52, 0.05);
  }
  reg.lamp({ id: 'pubsign', x: 43.3, y: top + 1.6, z: DEPTH + 1.6, color: 0xffd9a0, power: 10, distance: 10, house: false, flicker: 'none' });
  // Hanging sign on a bracket, swinging a little.
  const hang = new THREE.Group();
  const board = dyn(new THREE.BoxGeometry(0.06, 0.9, 0.7), wood, 0, -0.5, 0);
  hang.add(board);
  const pic = m.picture('hangsign', paintTexture(160, 200, hangingSign), 0.5);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.8), pic);
    p.position.set(s * 0.035, -0.5, 0);
    p.rotation.y = s * Math.PI * 0.5;
    hang.add(p);
  }
  hang.position.set(x0 - 0.9, 4.6, DEPTH - 0.4);
  hang.rotation.y = Math.PI / 2;
  reg.dynamic.add(hang);
  b.rod(m.metal(0x2a2d31, 0.5), x0 - 0.3, 4.65, DEPTH - 0.4, x0 - 1.4, 4.65, DEPTH - 0.4, 0.02, 6);
  reg.animated.push((t) => {
    hang.rotation.x = Math.sin(t * 1.1) * 0.07;
  });

  // The bar along the back wall.
  const bx0 = 42.2;
  const bx1 = 45.9;
  b.box(wood, bx0, 0, 0.7, bx1, 1.05, 1.15);
  b.box(m.t('woodDark', { color: 0xc8a070, rough: 0.25 }), bx0 - 0.08, 1.05, 0.62, bx1 + 0.08, 1.11, 1.25);
  b.rod(m.metal(0xb9a060, 0.3), bx0, 0.18, 1.24, bx1, 0.18, 1.24, 0.02, 6);
  for (let x = bx0 + 0.25; x < bx1; x += 0.62) b.box(m.t('woodDark', { color: 0x8a6a50 }), x, 0.12, 1.15, x + 0.4, 0.92, 1.165);
  // Hand pumps and a row of glasses.
  for (let i = 0; i < 4; i++) {
    const px = 43.2 + i * 0.26;
    b.cyl(m.metal(0xb9a060, 0.3), px, 1.11, 0.95, 0.035, 0.06, 10);
    b.rod(m.t('woodDark', { rough: 0.3 }), px, 1.17, 0.95, px, 1.52, 1.0, 0.022, 8);
    b.plane(m.picture(`clip${i}`, paintTexture(48, 64, (c, w, h) => pumpClip(c, w, h, i))), px, 1.3, 1.03, 0.1, 0.13);
  }
  for (let i = 0; i < 5; i++) b.cyl(m.glass(0xd8e8e0, 0.3), 44.6 + i * 0.12, 1.11, 0.82, 0.035, 0.13, 10, 0.04);
  // The pint. This is what it is all about.
  b.cyl(m.glow(0xd99a2a, 0.5), BAR_X + 0.2, 1.11, 1.08, 0.04, 0.14, 12, 0.047);
  b.cyl(m.paint(0xf6efe0, 0.9), BAR_X + 0.2, 1.25, 1.08, 0.047, 0.025, 12);
  // Back bar: mirror, shelves of bottles, optics.
  b.box(wood, bx0 + 0.2, 1.16, 0.0, bx1 - 0.2, 2.75, 0.12);
  b.box(m.metal(0x6f6a5c, 0.16), bx0 + 0.4, 1.4, 0.12, bx1 - 0.4, 2.6, 0.125);
  const bottle = [0x3a6a3a, 0x8a4a1a, 0xd8d8c8, 0x2a3a6a, 0x7a1f1f, 0xb9862f];
  for (let row = 0; row < 3; row++) {
    b.box(wood, bx0 + 0.4, 1.45 + row * 0.38, 0.12, bx1 - 0.4, 1.48 + row * 0.38, 0.3);
    for (let i = 0; i < 20; i++) {
      const c = bottle[(i * 3 + row) % bottle.length];
      const h = 0.2 + ((i + row) % 3) * 0.04;
      b.cyl(m.glass(c, 0.75), bx0 + 0.5 + i * 0.145, 1.48 + row * 0.38, 0.21, 0.032, h, 8, 0.012);
    }
  }
  const backGlow = m.glow(0xffc27a, 0.9);
  b.box(backGlow, bx0 + 0.4, 2.62, 0.12, bx1 - 0.4, 2.66, 0.2);
  reg.lamp({ id: 'backbar', x: 44, y: 2.2, z: 0.9, color: 0xffc27a, power: 6, distance: 8, house: false, flicker: 'none', glow: backGlow, glowStrength: 0.9 });
  // Stools, a round table, a fruit machine with its lights going.
  for (const sx of [42.5, 43.3, 44.4, 45.3]) {
    b.cyl(m.fabric(0x7a1f1f), sx, 0.72, 1.62, 0.17, 0.07, 14);
    b.rod(m.metal(0x2a2d31, 0.5), sx, 0, 1.62, sx, 0.72, 1.62, 0.02, 6);
    b.cyl(m.metal(0x2a2d31, 0.5), sx, 0, 1.62, 0.16, 0.02, 12);
    b.add(new THREE.TorusGeometry(0.13, 0.01, 5, 14), m.metal(0xb9a060, 0.3), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(sx, 0.3, 1.62));
  }
  b.cyl(wood, 41.2, 0.72, 0.75, 0.38, 0.04, 18);
  b.rod(m.metal(0x2a2d31, 0.5), 41.2, 0, 0.75, 41.2, 0.72, 0.75, 0.035, 8);
  b.cyl(m.metal(0x2a2d31, 0.5), 41.2, 0, 0.75, 0.25, 0.03, 12);
  b.cyl(m.glass(0xd8e8e0, 0.3), 41.1, 0.76, 0.8, 0.035, 0.13, 10, 0.04);
  b.cyl(m.glass(0x3a1a0a, 0.6), 41.32, 0.76, 0.7, 0.07, 0.02, 12);
  const fm = 46.15;
  b.box(m.plastic(0x1a1a2a, 0.4), fm - 0.35, 0, 0.1, fm + 0.35, 1.85, 0.65);
  const fruit = m.picture('fruit', paintTexture(128, 256, fruitMachine), 1.5, 0.3);
  b.plane(fruit, fm, 1.05, 0.655, 0.62, 1.5);
  reg.lamp({ id: 'fruit', x: fm - 0.2, y: 1.2, z: 1.2, color: 0xff5ad0, power: 3, distance: 4, house: false, flicker: 'tv', glow: fruit, glowStrength: 1.5 });
  // Framed photos of regulars, most of them barred.
  for (let i = 0; i < 4; i++) {
    b.box(wood, 40.5 + i * 0.5, 1.7 + (i % 2) * 0.3, 0, 40.9 + i * 0.5, 2.05 + (i % 2) * 0.3, 0.03);
    b.box(m.paint(0xc8b890, 0.8), 40.54 + i * 0.5, 1.74 + (i % 2) * 0.3, 0.03, 40.86 + i * 0.5, 2.01 + (i % 2) * 0.3, 0.035);
  }
  // Warm pendants over the bar.
  for (const lx of [41.4, 43.4, 45.2]) {
    const g = m.glow(0xffc27a, 1.3);
    b.rod(m.metal(0xb9a060, 0.3), lx, top - 0.16, 1.9, lx, top - 0.6, 1.9, 0.008, 5);
    b.cyl(m.glass(0x2f6a4a, 0.85), lx, top - 0.82, 1.9, 0.2, 0.22, 14, 0.07, true);
    b.sphere(g, lx, top - 0.78, 1.9, 0.055);
    reg.lamp({ id: `pub${lx}`, x: lx, y: top - 1.2, z: 2.0, color: 0xffbf78, power: 7, distance: 8, house: false, flicker: 'none', glow: g, glowStrength: 1.3 });
  }
  // Outside: a chalkboard A-frame.
  const board2 = paintTexture(128, 180, chalkboard);
  b.add(new THREE.BoxGeometry(0.5, 0.8, 0.03), m.t('woodDark'), new THREE.Matrix4().compose(new THREE.Vector3(39.0, 0.4, 2.95), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0)), new THREE.Vector3(1, 1, 1)));
  b.plane(m.picture('chalk', board2, 0.15), 39.0, 0.42, 2.975, 0.42, 0.66, 0, -0.2);
}

// ---------------------------------------------------------------------------------------------

function backdrop(b: Builder, m: Mats) {
  // Rooftops behind the garden: dark shapes with a few lit windows.
  const dark = m.paint(0x241c1c, 1);
  const roofs = m.paint(0x1a1c22, 1);
  const houses: [number, number, number, number][] = [
    [-27, 7, 6.6, -11],
    [-19.6, 6.5, 7.0, -12],
    [-12.6, 7.5, 6.3, -11.5],
    [-4.6, 7, 6.9, -12.5],
    [47.5, 7, 11.2, -1],
    [55, 8, 10.2, -1.5],
  ];
  const base = -3.8;
  houses.forEach(([x, w, h, z], i) => {
    const top = base + h;
    b.box(dark, x, base, z - 4, x + w, top, z);
    b.add(new THREE.BoxGeometry(w + 0.3, 0.1, 3), roofs, new THREE.Matrix4().compose(new THREE.Vector3(x + w / 2, top + 0.8, z - 1.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.6, 0, 0)), new THREE.Vector3(1, 1, 1)));
    b.box(dark, x + 0.6, top + 0.6, z - 2.6, x + 1.4, top + 2.2, z - 2.0);
    for (const cx of [x + 0.8, x + 1.2]) b.cyl(roofs, cx, top + 2.2, z - 2.3, 0.1, 0.28, 6, 0.08);
    for (let k = 0; k < 3; k++) {
      const on = (i * 3 + k) % 3 !== 0;
      const wx = x + 0.8 + k * (w / 3.4);
      b.box(on ? m.glow([0xffc27a, 0xffe0b0, 0x8fb4ff][(i + k) % 3], 0.7) : m.paint(0x0f1016, 0.3), wx, top - 1.9, z, wx + 1.0, top - 0.6, z + 0.03);
    }
  });
  // A couple of scrubby trees over the fence.
  const leaf = m.paint(0x243a22, 1);
  const trunk = m.paint(0x2a2018, 1);
  for (const [x, z, s] of [
    [-11.6, -2.6, 0.8],
    [-5.9, -3.4, 1.0],
    [-21, -5, 1.2],
  ]) {
    b.cyl(trunk, x, 0, z, 0.2 * s, 2.6 * s, 7, 0.12 * s);
    b.sphere(leaf, x, 3.5 * s, z, 1.35 * s, 1, 0.85, 1, 9);
    b.sphere(leaf, x + 0.8 * s, 3.0 * s, z + 0.3, 0.95 * s, 1, 0.85, 1, 8);
    b.sphere(leaf, x - 0.75 * s, 3.15 * s, z - 0.2, 1.0 * s, 1, 0.85, 1, 8);
  }
  // Telegraph pole and wires along the street.
  const pole = m.paint(0x2a2018, 0.9);
  b.rod(pole, 33.5, 0, -0.9, 33.5, 8.2, -0.9, 0.09, 7);
  b.rod(pole, 32.8, 7.8, -0.9, 34.2, 7.8, -0.9, 0.04, 5);
  for (const dx of [-0.6, 0, 0.6]) b.rod(pole, 33.5 + dx, 7.85, -0.9, 60, 7.2, -1.4, 0.008, 3);
  for (const dx of [-0.6, 0.6]) b.rod(pole, 33.5 + dx, 7.85, -0.9, 10.4, 9.0, 1.9, 0.008, 3);
}

// ---- signs and paintings --------------------------------------------------------------------

type C2 = CanvasRenderingContext2D;

function pubSign(c: C2, w: number, h: number) {
  c.fillStyle = '#12301f';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#c9a24a';
  c.lineWidth = 6;
  c.strokeRect(12, 12, w - 24, h - 24);
  c.fillStyle = '#e6c56a';
  c.font = "bold 84px Georgia, 'Times New Roman', serif";
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('THE LEGLESS ARMS', w / 2, h / 2 + 4);
  for (const x of [58, w - 58]) {
    c.save();
    c.translate(x, h / 2);
    c.rotate(Math.PI / 4);
    c.fillRect(-13, -13, 26, 26);
    c.restore();
  }
}

function hangingSign(c: C2, w: number, h: number) {
  c.fillStyle = '#12301f';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#c9a24a';
  c.lineWidth = 5;
  c.strokeRect(6, 6, w - 12, h - 12);
  // A suit of armour with no legs, holding a pint.
  c.fillStyle = '#b8bcc0';
  c.beginPath();
  c.arc(w / 2, h * 0.3, w * 0.15, 0, 6.283);
  c.fill();
  c.fillRect(w * 0.3, h * 0.42, w * 0.4, h * 0.26);
  c.fillRect(w * 0.14, h * 0.44, w * 0.16, h * 0.08);
  c.fillRect(w * 0.7, h * 0.44, w * 0.16, h * 0.08);
  c.fillStyle = '#12301f';
  c.fillRect(w * 0.4, h * 0.27, w * 0.2, h * 0.025);
  c.fillStyle = '#d99a2a';
  c.fillRect(w * 0.8, h * 0.3, w * 0.1, h * 0.14);
  c.fillStyle = '#f6efe0';
  c.fillRect(w * 0.8, h * 0.28, w * 0.1, h * 0.03);
  c.fillStyle = '#e6c56a';
  c.font = 'bold 20px Georgia, serif';
  c.textAlign = 'center';
  c.fillText('LEGLESS ARMS', w / 2, h * 0.88);
}

function pumpClip(c: C2, w: number, h: number, i: number) {
  c.fillStyle = ['#7a1f1f', '#26324a', '#3d5a2c', '#b9862f'][i % 4];
  c.beginPath();
  c.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 2, 0, 0, 6.283);
  c.fill();
  c.strokeStyle = '#e6c56a';
  c.lineWidth = 3;
  c.stroke();
  c.fillStyle = '#f2e8c8';
  c.font = 'bold 11px sans-serif';
  c.textAlign = 'center';
  c.fillText(['OLD', 'BEST', 'GIT', 'MILD'][i % 4], w / 2, h / 2 - 2);
  c.fillText(['PECULIAR', 'BITTER', 'ALE', '3.2%'][i % 4].slice(0, 6), w / 2, h / 2 + 12);
}

function fruitMachine(c: C2, w: number, h: number) {
  c.fillStyle = '#16122a';
  c.fillRect(0, 0, w, h);
  const cols = ['#ff4ad0', '#ffd23a', '#3ad0ff', '#6aff5a'];
  for (let i = 0; i < 14; i++) {
    c.fillStyle = cols[i % 4];
    c.beginPath();
    c.arc(10 + (i % 7) * 18, i < 7 ? 12 : h - 12, 5, 0, 6.283);
    c.fill();
  }
  c.fillStyle = '#f2f0ea';
  c.fillRect(14, 60, w - 28, 70);
  ['♥', '7', '★'].forEach((s, i) => {
    c.fillStyle = ['#c23a2a', '#1a1a1c', '#c9a22a'][i];
    c.font = 'bold 38px sans-serif';
    c.textAlign = 'center';
    c.fillText(s, 34 + i * 30, 110);
  });
  c.fillStyle = '#ffd23a';
  c.font = 'bold 20px sans-serif';
  c.textAlign = 'center';
  c.fillText('JACKPOT', w / 2, 44);
  c.fillText('£5.80', w / 2, 160);
  for (let i = 0; i < 3; i++) {
    c.fillStyle = cols[i];
    c.fillRect(18 + i * 34, 190, 26, 18);
  }
}

function chalkboard(c: C2, w: number, h: number) {
  c.fillStyle = '#16201a';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#f2f0e6';
  c.textAlign = 'center';
  c.font = 'bold 22px sans-serif';
  c.fillText('PINT', w / 2, 40);
  c.font = 'bold 34px sans-serif';
  c.fillText('£5.80', w / 2, 84);
  c.font = '14px sans-serif';
  c.fillText('NO TICK', w / 2, 118);
  c.fillText('NO MINGERS', w / 2, 140);
  c.fillText('LAST ORDERS', w / 2, 162);
}

function telSign(c: C2, w: number, h: number) {
  c.fillStyle = '#f6efd8';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#7a1414';
  c.font = 'bold 20px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('TELEPHONE', w / 2, h / 2 + 1);
}

function houseNumber(c: C2, n: string) {
  c.fillStyle = '#f2f0e6';
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#1a1a1c';
  c.font = 'bold 44px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(n, 32, 34);
}

function looNotice(c: C2, w: number, h: number) {
  c.fillStyle = '#efe9d8';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#2a2622';
  c.font = 'bold 15px sans-serif';
  c.textAlign = 'center';
  c.fillText('IF IT IS YELLOW', w / 2, 30);
  c.fillText('LET IT MELLOW', w / 2, 52);
  c.font = '12px sans-serif';
  c.fillText('(bucket not provided)', w / 2, 78);
}

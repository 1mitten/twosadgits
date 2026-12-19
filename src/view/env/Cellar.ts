/**
 * Below ground: the earth the house and street stand in, and the cellar dug out of it under the
 * hall and lounge. None of it shows until somebody goes down there, when the game view cuts away
 * everything in front of the house so that the ground is seen in section like the house itself.
 */
import * as THREE from 'three';
import { CELLAR_STAIR, FIXTURES, SPOTS, STOREY } from '../../sim/House';
import type { Builder } from './build';
import { CELLAR_CEIL, CELLAR_X0, CELLAR_X1, CELLAR_Y, DEPTH, DOOR_H, DOOR_Z0, DOOR_Z1, HATCH, STAIR_Z0, STAIR_Z1 } from './dims';
import type { Mats } from './Materials';
import type { Registry } from './Registry';

function dyn(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

const spotX = (id: string) => SPOTS.find((s) => s.id === id)!.x;
const fixtureX = (id: string) => FIXTURES.find((f) => f.id === id)!.x;

export function buildCellar(b: Builder, m: Mats, reg: Registry) {
  const F = CELLAR_Y;
  const C = CELLAR_CEIL;
  const X0 = CELLAR_X0;
  const X1 = CELLAR_X1;

  // ---- the earth ------------------------------------------------------------------------------
  // Solid ground under the garden, the kitchen, the street and the cellar floor, a hair inside
  // the surfaces that sit on it so nothing lies in the same plane.
  // It glows a little of its own accord: no lamp reaches it, and pitch black reads as a hole in the picture.
  const soil = new THREE.MeshLambertMaterial({ color: 0x4a3626, emissive: 0x2a1c12 });
  b.box(soil, -30, -6, -0.25, -0.31, -0.006, DEPTH - 0.01);
  b.box(soil, -0.3, -6, -0.25, X0, -0.456, DEPTH);
  b.box(soil, X1 + 0.01, -6, -0.25, 60, -0.006, DEPTH - 0.01);
  b.box(soil, X0, -6, -0.25, X1, F - 0.15, DEPTH);
  // A few stones and a lost drain in the section, so it reads as dug ground and not a brown wall.
  const stone = new THREE.MeshLambertMaterial({ color: 0x6a6258, emissive: 0x38332d });
  for (let i = 0; i < 26; i++) {
    const left = i % 2 === 0;
    const x = left ? -14 + ((i * 3.37) % 18) : 17 + ((i * 2.91) % 26);
    const y = -0.5 - ((i * 1.73) % 3.2);
    b.sphere(stone, x, y, DEPTH - 0.02, 0.07 + (i % 4) * 0.03, 1.3, 0.8, 0.5);
  }
  b.rod(m.paint(0x7a4a34, 0.8), 16.4, -1.05, DEPTH - 0.02, 31, -1.3, DEPTH - 0.02, 0.09, 8);

  // ---- the room -------------------------------------------------------------------------------
  const wall = m.t('brickDark');
  const lime = m.paint(0x8f897a, 0.98);
  b.box(m.t('paving', { rough: 0.95, color: 0x8a8a86 }), X0, F - 0.15, -0.3, X1, F, DEPTH);
  b.box(wall, X0, F, -0.3, X1, C, -0.02);
  // Whitewash, once, a long time ago: the bottom metre has given up.
  b.box(lime, 5.58, F + 0.9, -0.02, 16, C, 0);
  b.box(wall, 5.58, F, -0.02, 16, F + 0.9, 0);
  b.box(wall, X0, F, 0, 5.58, C, DEPTH);
  b.box(wall, 16, F, 0, X1, C, DEPTH);
  // The wall between the cellar and the coal hole, with its doorway.
  b.box(wall, 11.42, F, 0, 11.58, C, DOOR_Z0);
  b.box(wall, 11.42, F, DOOR_Z1, 11.58, C, DEPTH);
  b.box(wall, 11.42, F + DOOR_H, DOOR_Z0, 11.58, C, DOOR_Z1);
  // Joists under the ground floor.
  const joist = m.t('woodDark', { rough: 0.8 });
  for (let x = 6.1; x < 16; x += 0.9) {
    if (x > HATCH.x0 - 0.1 && x < HATCH.x1 + 0.1) {
      b.box(joist, x - 0.04, C - 0.16, STAIR_Z1, x + 0.04, C, DEPTH);
      continue;
    }
    b.box(joist, x - 0.04, C - 0.16, 0, x + 0.04, C, DEPTH);
  }

  // ---- the steps down from under the stairs -----------------------------------------------------
  const steps = 12;
  const run = CELLAR_STAIR.x1 - CELLAR_STAIR.x0;
  const rise = STOREY / steps;
  const going = run / steps;
  const wood = m.t('woodPine', { rough: 0.8, color: 0xb09a7a });
  const z0 = STAIR_Z0 + 0.04;
  const z1 = STAIR_Z1 - 0.04;
  for (let i = 0; i < steps; i++) {
    const x = CELLAR_STAIR.x0 + i * going;
    const y = F + (i + 1) * rise;
    b.box(wood, x - 0.02, y - 0.04, z0, x + going + 0.03, y, z1);
  }
  const len = Math.hypot(run, STOREY);
  const ang = Math.atan2(STOREY, run);
  for (const z of [z0, z1]) {
    b.add(
      new THREE.BoxGeometry(len + 0.1, 0.22, 0.04),
      joist,
      new THREE.Matrix4().compose(new THREE.Vector3((CELLAR_STAIR.x0 + CELLAR_STAIR.x1) / 2, F + STOREY / 2 - 0.1, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, ang)), new THREE.Vector3(1, 1, 1)),
    );
  }
  // A rope for a handrail.
  b.rod(m.fabric(0x9a8a6a), CELLAR_STAIR.x0 + 0.1, F + 1.0, z1 + 0.06, HATCH.x1 - 0.15, C - 0.05, z1 + 0.06, 0.018, 6);

  // ---- what is kept down here -------------------------------------------------------------------
  // One bare bulb, by the foot of the steps. The coal hole has none.
  const bulb = m.glow(0xffc880, 2.4);
  b.rod(m.paint(0x2a2622, 0.6), 9.9, C, 1.8, 9.9, C - 0.42, 1.8, 0.008, 5);
  b.sphere(bulb, 9.9, C - 0.47, 1.8, 0.05);
  reg.lamp({ id: 'cellar', x: 9.9, y: C - 0.7, z: 1.9, color: 0xffb060, power: 6, distance: 7, house: true, flicker: 'candle', glow: bulb, glowStrength: 2.4 });

  // Old paint tins on a plank, in front of the steps.
  const px = spotX('paint');
  const zf = STAIR_Z1 + 0.06;
  b.box(joist, px - 0.45, F + 0.4, zf, px + 0.45, F + 0.44, zf + 0.3);
  for (const s of [-1, 1]) b.box(wall, px + s * 0.36 - 0.07, F, zf + 0.04, px + s * 0.36 + 0.07, F + 0.4, zf + 0.26);
  const tins = [0xd9d2c0, 0x4a6a8a, 0x9a3a2a, 0x5a7a34, 0xd9a441];
  tins.forEach((c, i) => {
    const x = px - 0.34 + i * 0.17;
    b.cyl(m.metal(0x9a9c9e, 0.5), x, F + 0.44, zf + 0.15, 0.07, 0.15 + (i % 2) * 0.03, 12);
    b.cyl(m.paint(c, 0.6), x, F + 0.47, zf + 0.15, 0.072, 0.07, 12);
  });
  reg.openable('paint', dyn(new THREE.CylinderGeometry(0.07, 0.07, 0.15, 12), m.metal(0x9a9c9e, 0.5), px + 0.05, F + 0.075, zf + 0.42), { x: 0.2, rz: 1.57, y: 0.0 });
  reg.spot('paint', px, F + 0.6, zf + 0.25);

  // A trunk nobody has opened since the move.
  const tx = spotX('trunk');
  b.rbox(m.wood(0x4a3a2c, 0.8), tx, F, zf + 0.22, 0.8, 0.4, 0.42, 0.03);
  for (const s of [-0.28, 0.28]) b.box(m.metal(0x6a5a3a, 0.6), tx + s - 0.025, F, zf + 0.005, tx + s + 0.025, F + 0.41, zf + 0.44);
  const lid = new THREE.Group();
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 0.44), m.wood(0x55432f, 0.8));
  lidMesh.position.set(0, 0.035, 0.22);
  lidMesh.castShadow = lidMesh.receiveShadow = true;
  lid.add(lidMesh);
  lid.position.set(tx, F + 0.4, zf);
  reg.openable('trunk', lid, { rx: -1.15 });
  reg.spot('trunk', tx, F + 0.5, zf + 0.3);

  // Fuse box and meter, on the back wall.
  const fx = fixtureX('fuse');
  const fy = F + 1.25;
  b.box(m.paint(0x3a3a38, 0.5), fx - 0.24, fy, 0, fx + 0.24, fy + 0.5, 0.1);
  b.box(m.paint(0x1a1a1c, 0.4), fx - 0.2, fy + 0.27, 0.1, fx + 0.2, fy + 0.45, 0.11);
  for (let i = 0; i < 6; i++) b.box(m.plastic(i === 2 ? 0xd9442e : 0xe8e4d8), fx - 0.17 + i * 0.06, fy + 0.31, 0.11, fx - 0.13 + i * 0.06, fy + 0.41, 0.13);
  b.box(m.glass(0xcfd8dc, 0.5), fx - 0.16, fy + 0.05, 0.1, fx + 0.16, fy + 0.21, 0.11);
  b.rod(m.paint(0x1a1a1c), fx, fy + 0.5, 0.05, fx, C, 0.05, 0.015, 5);
  reg.fixture('fuse', fx, fy + 0.25, 0.15);

  // The rising main and its stopcock.
  const sx = fixtureX('stopcock');
  const copper = m.metal(0xb87a4a, 0.4);
  b.rod(copper, sx, F, 0.08, sx, C, 0.08, 0.022, 8);
  b.rod(copper, sx, F + 1.6, 0.08, 11.42, F + 1.6, 0.08, 0.018, 8);
  b.rbox(m.metal(0x9a8a5a, 0.5), sx, F + 0.86, 0.08, 0.09, 0.14, 0.09, 0.02);
  b.rod(m.metal(0x9a8a5a, 0.5), sx, F + 0.93, 0.08, sx, F + 0.93, 0.2, 0.012, 6);
  const wheel = dyn(new THREE.TorusGeometry(0.07, 0.014, 6, 16), m.paint(0xb23a2a, 0.5), sx, F + 0.93, 0.2);
  reg.dynamic.add(wheel);
  reg.handles.set('stopcock', wheel);
  reg.fixture('stopcock', sx, F + 0.93, 0.25);
  // A barrel and some crates, because every cellar has them.
  b.cyl(m.t('woodDark', { rough: 0.7 }), 10.15, F, 0.5, 0.3, 0.85, 14, 0.27);
  for (const y of [0.15, 0.7]) b.cyl(m.metal(0x3a3d41, 0.6), 10.15, F + y, 0.5, 0.305, 0.04, 14, 0.3, true);

  // ---- the coal hole ----------------------------------------------------------------------------
  // The coin meter: fifty pences in, light out. It has not been emptied in years.
  const mx = spotX('meter');
  const my = F + 1.15;
  b.box(m.paint(0x55585a, 0.5), mx - 0.18, my, 0, mx + 0.18, my + 0.52, 0.16);
  b.box(m.glass(0xcfd8dc, 0.4), mx - 0.12, my + 0.3, 0.16, mx + 0.12, my + 0.44, 0.165);
  b.box(m.paint(0x0a0a0c, 0.6), mx + 0.08, my + 0.2, 0.16, mx + 0.1, my + 0.26, 0.165);
  b.rod(m.paint(0x1a1a1c), mx, my + 0.52, 0.06, mx, C, 0.06, 0.02, 6);
  reg.openable('meter', dyn(new THREE.BoxGeometry(0.24, 0.1, 0.14), m.metal(0x7a7d80, 0.5), mx - 0.03, my + 0.08, 0.1), { z: 0.13, y: -0.01 });
  reg.spot('meter', mx, my + 0.15, 0.25);

  // The heap, under the chute it came down.
  const cx = spotX('coal');
  const coal = m.paint(0x141416, 0.55);
  b.add(new THREE.ConeGeometry(1.05, 0.85, 9), coal, new THREE.Matrix4().makeTranslation(cx + 0.45, F + 0.42, 0.95));
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4;
    const r = 0.5 + ((i * 0.37) % 0.75);
    b.sphere(coal, cx + 0.45 + Math.cos(a) * r, F + 0.07 + ((i * 0.13) % 0.25), 0.95 + Math.sin(a) * r * 0.8, 0.07 + (i % 3) * 0.03, 1.2, 0.8, 1);
  }
  reg.openable('coal', dyn(new THREE.SphereGeometry(0.1, 7, 5), coal, cx - 0.1, F + 0.35, 1.45), { x: -0.35, y: -0.27, z: 0.3 });
  reg.spot('coal', cx, F + 0.45, 1.5);
  // The chute: a steel trough down from the pavement.
  b.rod(m.metal(0x3a3d41, 0.6), 16.02, C - 0.2, 1.25, 15.25, F + 1.15, 1.25, 0.26, 10);
  b.rod(m.paint(0x0a0a0c, 0.9), 15.27, F + 1.17, 1.25, 15.22, F + 1.1, 1.25, 0.2, 10);
  // A shovel against the wall, and a window that used to let light in.
  b.rod(m.t('woodPine'), 12.0, F, 0.12, 12.05, F + 1.2, 0.05, 0.02, 6);
  b.box(m.metal(0x55585a, 0.6), 11.9, F, 0.1, 12.12, F + 0.3, 0.13);
  b.box(m.paint(0x23262a, 0.7), 13.4, C - 0.5, -0.03, 14.2, C - 0.1, 0.01);
}

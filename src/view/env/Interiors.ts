/**
 * Everything inside the house. Furniture sits against the back wall (z from 0 to about 1.5) so
 * the two walking lanes in front of it stay clear. Positions along x come straight from the
 * sim's lists, so what you can search is what you can see.
 */
import * as THREE from 'three';
import { STAIR, STOREY } from '../../sim/House';
import type { Builder } from './build';
import { CEIL, DEPTH, STAIR_Z1 } from './dims';
import type { Mats } from './Materials';
import { paintTexture } from './ProceduralTextures';
import type { Registry } from './Registry';
import { WINDOWS } from './Structure';

const U = STOREY;

function dyn(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A hinged or sliding part: geometry is offset inside a group so it turns about its edge. */
function hinged(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ox: number, oy: number, oz: number): THREE.Group {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(ox, oy, oz);
  mesh.castShadow = mesh.receiveShadow = true;
  g.add(mesh);
  g.position.set(x, y, z);
  return g;
}

/** A hanging light: flex, shade, glowing bulb, and the light itself. */
function pendant(b: Builder, m: Mats, reg: Registry, id: string, x: number, yCeil: number, z: number, drop: number, shade: number, color: number, power: number, house = true) {
  const bulb = m.glow(color, 3);
  b.rod(m.paint(0x2a2622, 0.6), x, yCeil, z, x, yCeil - drop, z, 0.008, 5);
  b.cyl(m.fabric(shade), x, yCeil - drop - 0.2, z, 0.2, 0.2, 14, 0.09, true);
  b.sphere(bulb, x, yCeil - drop - 0.14, z, 0.05);
  reg.lamp({ id, x, y: yCeil - drop - 0.45, z, color, power, distance: 9, house, flicker: 'none', glow: bulb, glowStrength: 3 });
}

function curtains(b: Builder, m: Mats, id: string, colour: number) {
  const w = WINDOWS.find((k) => k.id === id)!;
  const mat = m.fabric(colour);
  b.rod(m.metal(0x7a6a4a, 0.5), w.x0 - 0.22, w.y1 + 0.12, 0.09, w.x1 + 0.22, w.y1 + 0.12, 0.09, 0.012, 6);
  for (const [x0, x1] of [
    [w.x0 - 0.2, w.x0 + 0.16],
    [w.x1 - 0.16, w.x1 + 0.2],
  ]) {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const x = x0 + ((i + 0.5) / n) * (x1 - x0);
      b.cyl(mat, x, w.y0 - 0.25, 0.08, 0.05, w.y1 - w.y0 + 0.36, 8);
    }
  }
}

export function buildInteriors(b: Builder, m: Mats, reg: Registry) {
  kitchen(b, m, reg);
  hall(b, m, reg);
  lounge(b, m, reg);
  bathroom(b, m, reg);
  landing(b, m, reg);
  bedroom(b, m, reg);
}

// ---------------------------------------------------------------------------------------------

function kitchen(b: Builder, m: Mats, reg: Registry) {
  const unit = m.wood(0x7f8f6a, 0.55); // avocado units
  const top = m.t('woodDark', { color: 0x9a8f80, rough: 0.4 });
  const white = m.plastic(0xe8e4d8, 0.35);
  const chrome = m.chrome();

  // Fridge-freezer, humming in the corner.
  b.rbox(white, 0.7, 0, 0.36, 0.62, 1.78, 0.64, 0.03);
  b.box(m.paint(0x9a968a, 0.5), 0.4, 1.12, 0.68, 1.0, 1.13, 0.69);
  b.box(chrome, 0.44, 0.75, 0.69, 0.47, 1.05, 0.71);
  b.box(chrome, 0.44, 1.2, 0.69, 0.47, 1.55, 0.71);
  const magnets = [0xd9442e, 0xe8c23a, 0x3a78c2, 0x4aa85a, 0xe07a2a];
  magnets.forEach((c, i) => b.box(m.plastic(c), 0.6 + (i % 3) * 0.12, 1.3 + Math.floor(i / 3) * 0.14, 0.68, 0.66 + (i % 3) * 0.12, 1.35 + Math.floor(i / 3) * 0.14, 0.695));
  b.plane(m.picture('takeaway', paintTexture(128, 180, menuPoster)), 0.82, 1.38, 0.696, 0.16, 0.22);
  reg.fixture('fridge', 0.7, 1.1, 0.75);

  // Base units and worktop along the back wall, with gaps for the cooker and washing machine.
  const y = 0.88;
  const runs: [number, number][] = [
    [1.08, 2.62],
    [3.28, 3.4],
    [4.0, 5.3],
  ];
  for (const [x0, x1] of runs) b.box(unit, x0, 0.1, 0.02, x1, y, 0.58);
  b.box(m.paint(0x2a2622, 0.8), 1.08, 0, 0.06, 5.3, 0.1, 0.52);
  b.box(top, 1.05, y, 0, 2.62, y + 0.04, 0.63);
  b.box(top, 3.28, y, 0, 5.33, y + 0.04, 0.63);
  // Cupboard doors and handles.
  for (const x of [1.12, 1.62, 2.12]) {
    b.box(m.wood(0x8b9c74, 0.5), x, 0.14, 0.58, x + 0.46, y - 0.04, 0.6);
    b.box(chrome, x + 0.38, 0.5, 0.6, x + 0.4, 0.66, 0.62);
  }
  // Splashback tiles, either side of and under the window.
  const tile = m.t('tileWhite', { rough: 0.25 });
  b.box(tile, 1.05, y + 0.04, 0, 5.33, 1.2, 0.012);
  b.box(tile, 1.05, 1.2, 0, 1.59, 1.46, 0.012);
  b.box(tile, 3.01, 1.2, 0, 5.33, 1.46, 0.012);

  // Biscuit tin (lid lifts when searched), kettle, toaster.
  b.cyl(m.metal(0x9a2a2a, 0.45), 1.5, y + 0.04, 0.32, 0.12, 0.16, 16);
  reg.openable('biscuits', dyn(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 16), m.metal(0xc9a24a, 0.4), 1.5, y + 0.215, 0.32), { y: 0.02, x: 0.2, z: 0.12, rz: -0.5 });
  reg.spot('biscuits', 1.5, y + 0.2, 0.35);
  b.cyl(white, 1.22, y + 0.04, 0.3, 0.085, 0.2, 14, 0.07);
  b.rod(m.plastic(0x2a2622), 1.3, y + 0.1, 0.3, 1.34, y + 0.2, 0.3, 0.012, 5);
  b.rbox(chrome, 4.25, y + 0.04, 0.28, 0.28, 0.18, 0.16, 0.03);

  // Sink under the window, with a week of washing-up.
  b.box(m.metal(0xc8ccd0, 0.3), 1.85, y + 0.035, 0.08, 2.6, y + 0.05, 0.58);
  b.box(m.metal(0x8a8e92, 0.4), 1.95, y - 0.12, 0.14, 2.5, y + 0.04, 0.5);
  b.rod(chrome, 2.22, y + 0.04, 0.12, 2.22, y + 0.3, 0.12, 0.014, 6);
  b.rod(chrome, 2.22, y + 0.3, 0.12, 2.22, y + 0.27, 0.3, 0.012, 6);
  for (let i = 0; i < 5; i++) b.cyl(m.ceramic(i % 2 ? 0xe8e2d0 : 0xc9d6dc), 2.38, y + 0.045 + i * 0.022, 0.32, 0.11, 0.015, 14);
  b.cyl(m.ceramic(0xd9742e), 2.08, y + 0.05, 0.36, 0.045, 0.1, 10);
  reg.fixture('sink', 2.3, y + 0.2, 0.4);
  reg.rest('soap', 2.85, 2.72, y + 0.06, 0.5);

  // Cooker.
  b.rbox(white, 2.95, 0, 0.31, 0.62, 0.9, 0.6, 0.02);
  b.box(m.paint(0x1a1a1c, 0.3), 2.68, 0.9, 0.04, 3.22, 0.915, 0.58);
  for (const [hx, hz] of [
    [2.82, 0.18],
    [3.08, 0.18],
    [2.82, 0.44],
    [3.08, 0.44],
  ]) b.cyl(m.paint(0x0c0c0d, 0.5), hx, 0.915, hz, 0.085, 0.012, 14);
  b.cyl(m.metal(0x8a8e92, 0.35), 3.08, 0.927, 0.18, 0.1, 0.09, 14);
  b.rod(m.plastic(0x1a1a1c), 3.16, 0.98, 0.18, 3.36, 0.99, 0.2, 0.012, 5);
  b.box(m.paint(0x1a1a1c, 0.25), 2.72, 0.2, 0.615, 3.18, 0.62, 0.62);
  reg.openable('oven', hinged(new THREE.BoxGeometry(0.5, 0.46, 0.03), m.glass(0x221a14, 0.75), 2.95, 0.17, 0.63, 0, 0.23, 0), { rx: 1.1 });
  b.box(white, 2.66, 0.92, 0, 3.24, 1.06, 0.05);
  for (let i = 0; i < 4; i++) b.cyl(m.plastic(0x2a2622), 2.76 + i * 0.13, 0.99, 0.05, 0.022, 0.03, 8);
  reg.spot('oven', 2.95, 0.5, 0.7);

  // Washing machine: the door swings open when searched.
  // It fills its gap up to the worktop: a slit of wallpaper round it shimmers from across the room.
  b.rbox(white, 3.7, 0, 0.31, 0.6, 0.88, 0.58, 0.02);
  b.rod(m.paint(0x1c2230, 0.3), 3.7, 0.42, 0.59, 3.7, 0.42, 0.612, 0.17, 20);
  const wdoor = hinged(new THREE.TorusGeometry(0.19, 0.03, 8, 22), chrome, 3.5, 0.42, 0.62, 0.2, 0, 0);
  reg.openable('washer', wdoor, { ry: -1.9 });
  b.box(m.paint(0xc9c4b4, 0.4), 3.42, 0.7, 0.6, 3.98, 0.84, 0.605);
  b.cyl(m.plastic(0x2a2622), 3.88, 0.77, 0.6, 0.035, 0.03, 10);
  b.rbox(m.fabric(0x9a5a6a), 3.62, 0.86, 0.3, 0.3, 0.1, 0.3, 0.04, 0.3);
  reg.spot('washer', 3.7, 0.45, 0.75);

  // Drawer unit; the top drawer pulls out.
  for (let i = 0; i < 3; i++) {
    if (i === 2) continue;
    b.box(m.wood(0x8b9c74, 0.5), 4.42, 0.14 + i * 0.25, 0.58, 4.98, 0.36 + i * 0.25, 0.6);
    b.box(chrome, 4.62, 0.24 + i * 0.25, 0.6, 4.78, 0.26 + i * 0.25, 0.62);
  }
  const drawer = new THREE.Group();
  drawer.add(dyn(new THREE.BoxGeometry(0.56, 0.2, 0.5), m.wood(0x8b9c74, 0.5), 0, 0, -0.24));
  drawer.add(dyn(new THREE.BoxGeometry(0.16, 0.02, 0.02), chrome, 0, 0, 0.02));
  drawer.position.set(4.7, 0.75, 0.6);
  reg.openable('drawer', drawer, { z: 0.3 });
  reg.spot('drawer', 4.7, 0.8, 0.75);
  reg.rest('mousetrap', 4.2, 4.5, y + 0.06, 0.45);
  reg.rest('glue', 5.1, 5.08, y + 0.07, 0.4);
  reg.rest('bucket', 3.15, 3.2, 0, 1.0);

  // Wall cupboards, a shelf of mugs, the clock that stopped in March.
  b.box(unit, 3.3, 1.5, 0, 5.3, 2.12, 0.34);
  for (const x of [3.34, 3.84, 4.34, 4.84]) b.box(m.wood(0x8b9c74, 0.5), x, 1.54, 0.34, x + 0.44, 2.08, 0.36);
  b.box(m.t('woodPine'), 1.1, 1.62, 0, 1.56, 1.65, 0.16);
  [0xd9442e, 0xe8e2d0, 0x3a78c2].forEach((c, i) => b.cyl(m.ceramic(c), 1.2 + i * 0.13, 1.65, 0.09, 0.04, 0.09, 10));
  b.cyl(m.plastic(0xe8e4d8), 0.3, 2.05, 0.03, 0.15, 0.03, 20);
  b.add(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 20), m.plastic(0xe8e4d8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0.62, 2.18, 0.03));
  b.plane(m.picture('clock', paintTexture(128, 128, clockFace)), 0.62, 2.18, 0.05, 0.26, 0.26);
  b.plane(m.picture('calendar', paintTexture(128, 180, calendar)), 5.1, 1.3, 0.02, 0.24, 0.34);

  // Pizza boxes, empties, the bin that nobody takes out.
  for (let i = 0; i < 4; i++) b.boxAt(m.paint(i % 2 ? 0xc9b48a : 0xb9a47a, 0.9), 4.75, y + 0.04 + i * 0.04, 0.32, 0.34, 0.035, 0.34, i * 0.3);
  for (let i = 0; i < 4; i++) b.cyl(m.glass(0x3a6a3a, 0.7), 5.0 + (i % 2) * 0.1, 0, 0.75 + Math.floor(i / 2) * 0.1, 0.035, 0.26, 8, 0.012);
  b.rbox(m.plastic(0x1a1a1c, 0.6), 0.32, 0, 1.0, 0.42, 0.5, 0.42, 0.14);
  b.sphere(m.plastic(0x1a1a1c, 0.5), 0.34, 0.56, 1.0, 0.2, 1, 0.7, 1);

  // Strip light.
  const tube = m.glow(0xdff0e8, 3.2);
  b.box(m.paint(0xd0ccc0, 0.6), 1.9, CEIL - 0.05, 1.45, 3.5, CEIL, 1.58);
  b.rod(tube, 1.95, CEIL - 0.08, 1.515, 3.45, CEIL - 0.08, 1.515, 0.022, 8);
  reg.lamp({ id: 'kitchen', x: 2.7, y: CEIL - 0.75, z: 1.7, color: 0xdff0e0, power: 13, distance: 9, house: true, flicker: 'tube', glow: tube, glowStrength: 3.2 });
  curtains(b, m, 'kitchen', 0xd9a441);
}

// ---------------------------------------------------------------------------------------------

function hall(b: Builder, m: Mats, reg: Registry) {
  const wood = m.t('woodDark', { rough: 0.5 });
  // Coat hooks by the kitchen door: three coats, one of them with money in.
  b.box(wood, 5.68, 1.7, 0, 6.22, 1.78, 0.03);
  const coats = [0x3d4a2c, 0x5a2a20, 0x26324a];
  coats.forEach((c, i) => {
    const x = 5.78 + i * 0.17;
    b.rod(m.metal(0xb9a060), x, 1.74, 0.03, x, 1.72, 0.1, 0.01, 5);
    b.rbox(m.fabric(c), x, 0.72, 0.13 + i * 0.03, 0.3, 1.0, 0.14, 0.06, 0, 0, (i - 1) * 0.04);
  });
  reg.spot('coats', 5.95, 1.2, 0.3);

  // In front of the under-stairs panel: phone, broom, hoover, umbrella stand, shoes. (The cellar door is between the last two.)
  const zp = STAIR_Z1 + 0.03;
  reg.rest('broom', 7.3, 7.32, 0, zp + 0.1, 0.12, 0, 0);
  // Hoover.
  b.rbox(m.plastic(0xb23a2a, 0.35), 7.9, 0.08, zp + 0.22, 0.3, 0.3, 0.42, 0.1);
  b.cyl(m.plastic(0x1a1a1c), 7.78, 0, zp + 0.3, 0.09, 0.05, 10);
  b.cyl(m.plastic(0x1a1a1c), 8.02, 0, zp + 0.3, 0.09, 0.05, 10);
  b.rod(m.plastic(0x2a2622), 7.9, 0.36, zp + 0.1, 7.84, 1.05, zp + 0.06, 0.02, 6);
  reg.openable('hoover', hinged(new THREE.BoxGeometry(0.22, 0.03, 0.3), m.plastic(0x8a2a20, 0.35), 7.9, 0.385, zp + 0.08, 0, 0, 0.15), { rx: -1.1 });
  reg.spot('hoover', 7.9, 0.45, zp + 0.3);
  // The phone, on a little table at the foot of the stairs. It only ever rings for money.
  const tz = zp + 0.2;
  const tw = m.t('woodPine');
  b.box(tw, 6.62, 0.6, zp + 0.02, 7.08, 0.63, zp + 0.38);
  for (const [lx, lz] of [
    [6.65, zp + 0.05],
    [7.05, zp + 0.05],
    [6.65, zp + 0.35],
    [7.05, zp + 0.35],
  ]) b.rod(tw, lx, 0, lz, lx, 0.6, lz, 0.016, 6);
  const phone = m.plastic(0x8a1f1f, 0.3);
  b.rbox(phone, 6.85, 0.63, tz, 0.24, 0.075, 0.2, 0.025);
  b.cyl(m.plastic(0xe8e4d8, 0.4), 6.85, 0.705, tz + 0.02, 0.055, 0.008, 14);
  b.rod(m.plastic(0x1a1a1c), 6.74, 0.68, tz - 0.05, 6.6, 0.3, zp + 0.02, 0.006, 4);
  const handset = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.035, 0.05), phone);
  bar.position.y = 0.03;
  handset.add(bar);
  for (const sx of [-0.105, 0.105]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.035, 10), phone);
    cup.position.set(sx, 0.005, 0);
    handset.add(cup);
  }
  handset.position.set(6.85, 0.72, tz - 0.05);
  reg.dynamic.add(handset);
  reg.handles.set('phone', handset);
  reg.fixture('phone', 6.85, 0.8, tz);
  // Umbrella stand.
  b.cyl(m.metal(0x6a5a3a, 0.5), 8.38, 0, zp + 0.16, 0.12, 0.5, 14, 0.14, true);
  b.rod(m.paint(0x1a1a1c), 8.42, 0.05, zp + 0.14, 8.46, 0.95, zp + 0.18, 0.012, 5);
  reg.rest('umbrella', 8.4, 8.36, 0.12, zp + 0.18, 0, 0, 0.08);
  // Shoe rack with a heap on and around it.
  b.box(m.t('woodPine'), 9.32, 0.18, zp + 0.02, 9.88, 0.2, zp + 0.3);
  b.box(m.t('woodPine'), 9.32, 0, zp + 0.02, 9.34, 0.2, zp + 0.3);
  b.box(m.t('woodPine'), 9.86, 0, zp + 0.02, 9.88, 0.2, zp + 0.3);
  const shoes = [0x2a2622, 0x6a4a2a, 0xd9d2c0, 0x1c2c4a, 0x5a2a20];
  shoes.forEach((c, i) => b.rbox(m.plastic(c, 0.6), 9.42 + (i % 3) * 0.17, i < 3 ? 0.2 : 0, zp + 0.16 + (i % 2) * 0.06, 0.1, 0.09, 0.24, 0.04, (i - 2) * 0.25));
  reg.openable('shoes', dyn(new THREE.BoxGeometry(0.1, 0.09, 0.24), m.plastic(0x2a2622, 0.6), 9.6, 0.045, zp + 0.5), { x: 0.2, z: 0.25, ry: 1.2, rz: 1.5, y: 0.01 });
  reg.spot('shoes', 9.55, 0.25, zp + 0.3);

  // Framed prints going up the stairs, slightly squint.
  for (let i = 0; i < 3; i++) {
    const x = STAIR.x0 + 0.7 + i * 0.95;
    const y = 1.75 + i * 0.86;
    b.boxAt(wood, x, y - 0.2, 0.02, 0.42, 0.4, 0.03, 0, 0, (i - 1) * 0.06);
    b.plane(m.picture(`print${i}`, paintTexture(96, 96, (c, w, h) => landscape(c, w, h, i))), x, y, 0.04, 0.32, 0.3);
  }
  // Radiator by the lounge door, and the phone on a little table nobody uses.
  radiator(b, m, 5.9, 0.12, 0.06, 0.5, 0.62);
  pendant(b, m, reg, 'hall', 8.05, CEIL, 2.35, 0.35, 0xc9b48a, 0xffd6a0, 13);
}

function radiator(b: Builder, m: Mats, x: number, y: number, z: number, w: number, h: number) {
  const mat = m.paint(0xdcd8cc, 0.4);
  const n = Math.round(w / 0.07);
  for (let i = 0; i < n; i++) b.rbox(mat, x - w / 2 + (i + 0.5) * (w / n), y, z, w / n - 0.012, h, 0.07, 0.02);
  b.rod(m.metal(0xb9a060), x + w / 2, y + 0.05, z, x + w / 2 + 0.06, y + 0.05, z, 0.012, 5);
}

// ---------------------------------------------------------------------------------------------

function lounge(b: Builder, m: Mats, reg: Registry) {
  const wood = m.t('woodDark', { rough: 0.45 });
  const cord = m.fabric(0x6a4a2a, true);
  const cordDark = m.fabric(0x52381f, true);

  // Record player on a sideboard.
  b.box(wood, 10.32, 0.12, 0.06, 11.0, 0.62, 0.5);
  for (const x of [10.36, 10.96]) b.rod(wood, x, 0, 0.12, x, 0.12, 0.12, 0.02, 5);
  for (const x of [10.36, 10.96]) b.rod(wood, x, 0, 0.44, x, 0.12, 0.44, 0.02, 5);
  b.box(m.plastic(0x2a2622, 0.4), 10.45, 0.62, 0.12, 10.9, 0.7, 0.46);
  b.cyl(m.plastic(0x0c0c0d, 0.25), 10.64, 0.7, 0.29, 0.14, 0.008, 22);
  b.cyl(m.plastic(0xd9442e), 10.64, 0.708, 0.29, 0.045, 0.004, 14);
  b.rod(m.chrome(), 10.84, 0.72, 0.16, 10.72, 0.72, 0.33, 0.006, 5);
  reg.openable('records', hinged(new THREE.BoxGeometry(0.3, 0.44, 0.02), wood, 10.36, 0.15, 0.51, 0.15, 0.22, 0), { ry: -1.5 });
  for (let i = 0; i < 7; i++) b.boxAt(m.paint([0xd9442e, 0x26324a, 0xe8c23a, 0x1a1a1c][i % 4], 0.6), 10.42 + i * 0.012, 0.16, 0.3, 0.008, 0.31, 0.31);
  reg.spot('records', 10.75, 0.6, 0.55);
  reg.rest('carpet', 10.9, 11.06, 0.12, 0.92, 0, 0.2, Math.PI / 2);

  // The sofa. Corduroy, saggy, and the seat cushions lift when you look underneath.
  const sx = 12.0;
  b.rbox(cordDark, sx, 0.12, 0.6, 2.1, 0.3, 0.9, 0.08);
  b.rbox(cordDark, sx, 0.3, 0.2, 2.1, 0.72, 0.26, 0.1, 0, -0.12);
  for (const s of [-1, 1]) b.rbox(cordDark, sx + s * 1.02, 0.12, 0.6, 0.22, 0.58, 0.92, 0.09);
  for (const s of [-1, 1]) b.rbox(cord, sx + s * 0.44, 0.55, 0.36, 0.8, 0.42, 0.2, 0.09, 0, -0.2);
  reg.openable('sofa', hinged(new THREE.BoxGeometry(0.84, 0.16, 0.66), cord, sx - 0.44, 0.42, 0.34, 0, 0.08, 0.33), { rx: -0.9 });
  reg.openable('sofa', hinged(new THREE.BoxGeometry(0.84, 0.16, 0.66), cord, sx + 0.44, 0.42, 0.34, 0, 0.08, 0.33), { rx: -0.25, rz: 0.12 });
  for (const x of [sx - 0.95, sx + 0.95]) for (const z of [0.22, 0.98]) b.cyl(wood, x, 0, z, 0.03, 0.12, 6);
  b.rbox(m.fabric(0xb5562f), sx - 0.72, 0.58, 0.56, 0.38, 0.36, 0.14, 0.07, 0.3, -0.25);
  b.rbox(m.fabric(0x3d5a4a), sx + 0.7, 0.58, 0.56, 0.36, 0.34, 0.14, 0.07, -0.25, -0.3);
  reg.spot('sofa', sx, 0.55, 0.8);
  // Around it: cans, a pizza box, the remote.
  for (let i = 0; i < 5; i++) b.cyl(m.metal([0xd9c23a, 0xc23a2a, 0x3a5ac2][i % 3], 0.3), 11.05 + i * 0.09 + (i % 2) * 0.03, 0, 1.2 + (i % 3) * 0.07, 0.033, 0.12, 10);
  b.add(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 10), m.metal(0xd9c23a, 0.3), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(12.9, 0.033, 1.25));
  b.boxAt(m.paint(0xc9b48a, 0.9), 12.55, 0, 1.2, 0.36, 0.04, 0.36, 0.4);

  // Chimney breast, gas fire and a mantelpiece with a jar of coppers on it.
  const fx = 13.25;
  b.box(m.t('wpLounge', { rough: 0.9 }), fx - 0.6, 0, 0, fx + 0.6, CEIL, 0.32);
  b.box(m.t('tileGreen', { rough: 0.3 }), fx - 0.5, 0, 0.32, fx + 0.5, 0.95, 0.36);
  b.box(m.paint(0x0c0c0d, 0.9), fx - 0.3, 0.06, 0.36, fx + 0.3, 0.72, 0.38);
  b.rbox(m.metal(0x5a4a3a, 0.5), fx, 0.08, 0.44, 0.5, 0.56, 0.14, 0.03);
  const bars = m.glow(0xff6a2a, 2.6);
  for (let i = 0; i < 4; i++) b.box(bars, fx - 0.2, 0.18 + i * 0.1, 0.51, fx + 0.2, 0.22 + i * 0.1, 0.515);
  reg.lamp({ id: 'fire', x: fx, y: 0.4, z: 0.9, color: 0xff7a3a, power: 5, distance: 5, house: true, flicker: 'candle', glow: bars, glowStrength: 2.6 });
  b.box(m.t('tileGreen', { rough: 0.3 }), fx - 0.55, 0, 0.36, fx + 0.55, 0.03, 0.75);
  b.box(wood, fx - 0.68, 1.05, 0.3, fx + 0.68, 1.11, 0.5);
  b.cyl(m.glass(0xb8d0c0, 0.4), fx, 1.11, 0.4, 0.06, 0.15, 12);
  b.cyl(m.metal(0x9a6a3a, 0.4), fx, 1.11, 0.4, 0.05, 0.05, 12);
  reg.openable('ashtray', dyn(new THREE.CylinderGeometry(0.062, 0.062, 0.02, 12), m.metal(0xb9a060, 0.4), fx, 1.27, 0.4), { x: 0.16, y: -0.15, rz: 1.2 });
  reg.spot('ashtray', fx, 1.25, 0.45);
  b.rbox(wood, fx - 0.4, 1.11, 0.4, 0.2, 0.26, 0.08, 0.03);
  b.plane(m.picture('clock', paintTexture(128, 128, clockFace)), fx - 0.4, 1.25, 0.445, 0.14, 0.14);
  b.boxAt(m.metal(0xb9a060), fx + 0.42, 1.11, 0.4, 0.16, 0.2, 0.02, 0.2, -0.12);
  // Flying ducks. Three of them. Of course.
  for (let i = 0; i < 3; i++) duck(b, m, fx - 0.3 + i * 0.3, 1.55 + i * 0.22, 0.34, 0.16 - i * 0.025);

  // Armchair, floral, with antimacassar.
  const ax = 14.25;
  const floral = m.fabric(0x8a6a4a);
  b.rbox(floral, ax, 0.12, 0.55, 0.84, 0.3, 0.84, 0.08);
  b.rbox(floral, ax, 0.3, 0.2, 0.84, 0.78, 0.24, 0.1, 0, -0.14);
  for (const s of [-1, 1]) b.rbox(floral, ax + s * 0.4, 0.12, 0.55, 0.18, 0.56, 0.86, 0.08);
  reg.openable('armchair', hinged(new THREE.BoxGeometry(0.6, 0.15, 0.6), m.fabric(0x9a7a56), ax, 0.42, 0.3, 0, 0.075, 0.3), { rx: -0.8 });
  b.box(m.fabric(0xe8e2d0), ax - 0.22, 0.98, 0.26, ax + 0.22, 1.1, 0.3);
  reg.spot('armchair', ax, 0.55, 0.75);

  // The telly, on a cabinet with doors, tuned to something with a laugh track.
  const tx = 15.2;
  b.box(wood, tx - 0.5, 0.06, 0.06, tx + 0.5, 0.62, 0.56);
  for (const s of [-1, 1]) reg.openable('telly', hinged(new THREE.BoxGeometry(0.46, 0.48, 0.02), m.t('woodDark', { color: 0xb89a80, rough: 0.45 }), tx + s * 0.48, 0.1, 0.57, -s * 0.23, 0.24, 0), { ry: s * 1.3 });
  b.rbox(m.plastic(0x2a2622, 0.4), tx, 0.62, 0.3, 0.74, 0.58, 0.5, 0.05);
  const screen = m.picture('telly', paintTexture(160, 120, tellyPicture), 1.6, 0.2);
  b.add(new THREE.PlaneGeometry(0.56, 0.42), screen, new THREE.Matrix4().makeTranslation(tx - 0.04, 0.92, 0.556));
  b.cyl(m.plastic(0x1a1a1c), tx + 0.31, 0.78, 0.55, 0.018, 0.02, 8);
  b.rod(m.chrome(), tx - 0.1, 1.2, 0.2, tx - 0.36, 1.62, 0.16, 0.006, 5);
  b.rod(m.chrome(), tx + 0.1, 1.2, 0.2, tx + 0.34, 1.6, 0.16, 0.006, 5);
  reg.lamp({ id: 'telly', x: tx - 0.1, y: 0.95, z: 1.1, color: 0x8fb4ff, power: 4.5, distance: 6, house: true, flicker: 'tv', glow: screen, glowStrength: 1.6 });
  reg.spot('telly', tx, 0.4, 0.7);

  // Standard lamp with a fringed shade, and a paper lantern in the middle of the room.
  const lx = 10.42;
  const shade = m.glow(0xffc27a, 1.5);
  b.cyl(wood, lx, 0, 0.82, 0.14, 0.03, 14);
  b.rod(wood, lx, 0.03, 0.82, lx, 1.5, 0.82, 0.016, 6);
  b.cyl(shade, lx, 1.42, 0.82, 0.2, 0.28, 16, 0.12, true);
  reg.lamp({ id: 'standard', x: lx + 0.1, y: 1.5, z: 1.0, color: 0xffb76a, power: 10, distance: 8, house: true, flicker: 'none', glow: shade, glowStrength: 1.5 });
  pendant(b, m, reg, 'lounge', 13.6, CEIL, 2.2, 0.3, 0xb5562f, 0xffcf96, 12);
  curtains(b, m, 'lounge', 0x7a3a2a);
  // A dartboard beside the door, with the wall around it showing how good they are.
  dartboard(b, m, 15.72, 1.6, 0.02);
}

function duck(b: Builder, m: Mats, x: number, y: number, z: number, s: number) {
  const body = m.ceramic(0x7a5a3a);
  b.sphere(body, x, y, z + 0.02, s, 1.3, 0.7, 0.35);
  b.sphere(m.ceramic(0x2f5a3a), x + s * 1.3, y + s * 0.5, z + 0.02, s * 0.42, 1, 1, 0.5);
  b.add(new THREE.ConeGeometry(s * 0.14, s * 0.5, 6), m.ceramic(0xd9a441), new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(x + s * 1.85, y + s * 0.5, z + 0.02));
  b.add(new THREE.SphereGeometry(s * 0.9, 8, 6), m.ceramic(0xd9d2c0), new THREE.Matrix4().compose(new THREE.Vector3(x - s * 0.3, y + s * 0.55, z + 0.02), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.7)), new THREE.Vector3(1.2, 0.35, 0.2)));
}

function dartboard(b: Builder, m: Mats, x: number, y: number, z: number) {
  b.add(new THREE.CylinderGeometry(0.23, 0.23, 0.03, 24), m.paint(0x1a1a1c, 0.8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z + 0.015));
  b.plane(m.picture('darts', paintTexture(128, 128, dartFace)), x, y, z + 0.035, 0.42, 0.42);
  const dart = m.metal(0xb9a060, 0.3);
  b.rod(dart, x + 0.05, y + 0.06, z + 0.03, x + 0.07, y + 0.08, z + 0.16, 0.006, 5);
  b.rod(dart, x - 0.3, y - 0.2, z, x - 0.28, y - 0.16, z + 0.13, 0.006, 5);
}

// ---------------------------------------------------------------------------------------------

function bathroom(b: Builder, m: Mats, reg: Registry) {
  const enamel = m.ceramic(0xe9e6dc);
  const chrome = m.chrome();
  // Bath along the back wall, panel facing us (a loose one, naturally).
  b.rbox(enamel, 1.15, U + 0.14, 0.42, 1.76, 0.44, 0.74, 0.1);
  b.box(m.paint(0xbfd6d8, 0.2), 0.42, U + 0.5, 0.14, 1.9, U + 0.585, 0.7);
  b.box(m.wood(0xcfd8d4, 0.5), 0.9, U, 0.78, 2.03, U + 0.52, 0.8);
  reg.openable('bathpanel', hinged(new THREE.BoxGeometry(0.62, 0.5, 0.02), m.wood(0xcfd8d4, 0.5), 0.27, U + 0.01, 0.79, 0.31, 0.25, 0), { rx: 0.5, z: 0.04 });
  reg.spot('bathpanel', 0.45, U + 0.3, 0.9);
  b.rod(chrome, 1.85, U + 0.58, 0.2, 1.85, U + 0.7, 0.2, 0.014, 6);
  b.rod(chrome, 1.85, U + 0.7, 0.2, 1.72, U + 0.68, 0.24, 0.012, 6);
  // Shower: riser, head, rail and a mouldy curtain pushed to one end.
  b.rod(chrome, 1.98, U + 0.6, 0.06, 1.98, U + 2.0, 0.06, 0.012, 6);
  b.cyl(chrome, 1.82, U + 1.93, 0.14, 0.07, 0.03, 12);
  b.rod(chrome, 1.98, U + 1.98, 0.06, 1.82, U + 1.95, 0.14, 0.01, 5);
  b.rod(chrome, 0.04, U + 2.02, 0.76, 2.1, U + 2.02, 0.76, 0.012, 6);
  for (let i = 0; i < 5; i++) b.cyl(m.plastic(0xd8dfc8, 0.6), 0.16 + i * 0.07, U + 0.5, 0.76, 0.04, 1.5, 8);
  b.rbox(m.fabric(0x3d6a7a), 1.4, U, 1.25, 0.6, 0.02, 0.4, 0.009);
  reg.fixture('bath', 1.2, U + 0.7, 0.8);

  // Basin, mirror cabinet (door opens), toothbrush mug.
  const bx = 2.55;
  b.cyl(enamel, bx, U, 0.22, 0.09, 0.72, 12, 0.07);
  b.rbox(enamel, bx, U + 0.72, 0.26, 0.56, 0.16, 0.44, 0.07);
  b.box(m.paint(0xbfd6d8, 0.2), bx - 0.19, U + 0.868, 0.14, bx + 0.19, U + 0.872, 0.42);
  for (const s of [-1, 1]) b.rod(chrome, bx + s * 0.14, U + 0.88, 0.1, bx + s * 0.14, U + 0.97, 0.1, 0.014, 6);
  b.box(m.wood(0xdedad0, 0.4), bx - 0.3, U + 1.35, 0, bx + 0.3, U + 1.95, 0.14);
  reg.openable('cabinet', hinged(new THREE.BoxGeometry(0.58, 0.58, 0.02), m.chrome(), bx - 0.29, U + 1.36, 0.15, 0.29, 0.29, 0), { ry: -1.25 });
  reg.spot('cabinet', bx, U + 1.6, 0.25);
  b.cyl(m.ceramic(0x3a78c2), bx + 0.22, U + 0.88, 0.14, 0.035, 0.09, 10);
  reg.rest('soap', 3.05, bx + 0.02, U + 0.895, 0.34);

  // The toilet.
  const tx = 3.7;
  b.rbox(enamel, tx, U + 0.5, 0.14, 0.46, 0.4, 0.2, 0.05);
  b.rbox(enamel, tx, U, 0.42, 0.3, 0.38, 0.5, 0.12);
  b.rbox(enamel, tx, U + 0.38, 0.46, 0.4, 0.05, 0.5, 0.02);
  b.rbox(m.wood(0x5a3a22, 0.4), tx, U + 0.44, 0.18, 0.4, 0.44, 0.04, 0.02, 0, -0.15);
  b.rod(chrome, tx + 0.16, U + 0.82, 0.25, tx + 0.24, U + 0.82, 0.27, 0.01, 5);
  b.cyl(m.plastic(0xf2f0ea, 0.9), tx + 0.52, U + 0.7, 0.07, 0.055, 0.11, 12);
  b.rbox(m.plastic(0xe8e4d8), tx - 0.4, U, 0.2, 0.1, 0.36, 0.1, 0.04);
  reg.fixture('toilet', tx, U + 0.6, 0.6);

  // Laundry basket, overflowing.
  const lx = 4.7;
  b.cyl(m.t('woodPine', { rough: 0.8 }), lx, U, 0.4, 0.24, 0.6, 16, 0.28);
  reg.openable('laundry', dyn(new THREE.CylinderGeometry(0.29, 0.29, 0.05, 16), m.t('woodPine', { rough: 0.8 }), lx, U + 0.625, 0.4), { x: 0.3, y: -0.25, z: 0.3, rx: 1.3 });
  b.rbox(m.fabric(0xb5562f), lx - 0.2, U + 0.5, 0.56, 0.3, 0.1, 0.2, 0.05, 0.4, 0, 0.5);
  b.rbox(m.fabric(0xd9d2c0), lx + 0.34, U, 0.7, 0.34, 0.06, 0.3, 0.03, 0.6);
  reg.spot('laundry', lx, U + 0.55, 0.6);
  radiator(b, m, 5.05, U + 0.12, 0.06, 0.5, 0.62);
  b.rbox(m.fabric(0x9fb4c4), 5.05, U + 0.6, 0.11, 0.42, 0.34, 0.04, 0.018);

  // Ceiling globe.
  const globe = m.glow(0xf2f6ff, 2.2);
  b.sphere(globe, 2.8, U + CEIL - 0.12, 1.5, 0.13);
  reg.lamp({ id: 'bathroom', x: 2.8, y: U + CEIL - 0.3, z: 1.5, color: 0xeaf2ff, power: 7.5, distance: 9, house: true, flicker: 'none', glow: globe, glowStrength: 2.2 });
}

// ---------------------------------------------------------------------------------------------

function landing(b: Builder, m: Mats, reg: Registry) {
  // Airing cupboard with a louvred door.
  b.box(m.wood(0xdedad0, 0.5), 5.62, U, 0.02, 6.5, U + 2.1, 0.62);
  const door = hinged(new THREE.BoxGeometry(0.8, 1.96, 0.03), m.wood(0xcfc8b4, 0.5), 5.66, U + 0.06, 0.64, 0.4, 0.98, 0);
  for (let i = 0; i < 14; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.02, 0.02), m.wood(0xbdb6a2, 0.5));
    slat.position.set(0.4, 0.2 + i * 0.125, 0.02);
    slat.rotation.x = 0.5;
    door.add(slat);
  }
  reg.openable('airing', door, { ry: -1.1 });
  reg.spot('airing', 6.05, U + 1.1, 0.75);
  reg.rest('mousetrap', 6.6, 6.62, U, 1.0);

  // A fern that died some time ago.
  const fx = 7.2;
  const fz = STAIR_Z1 + 0.22;
  b.cyl(m.t('woodDark'), fx, U, fz, 0.1, 0.03, 10);
  b.rod(m.t('woodDark'), fx, U, fz, fx, U + 0.62, fz, 0.02, 6);
  b.cyl(m.t('woodDark'), fx, U + 0.62, fz, 0.13, 0.02, 10);
  const pot = dyn(new THREE.CylinderGeometry(0.11, 0.08, 0.16, 12), m.paint(0xa8603c, 0.8), fx, U + 0.72, fz);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.4, 4), m.paint(0x7a6a3a, 0.9));
    frond.position.set(Math.cos(a) * 0.12, 0.14, Math.sin(a) * 0.12);
    frond.rotation.set(Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9);
    pot.add(frond);
  }
  reg.openable('fern', pot, { rz: -0.9, x: 0.1, y: -0.02 });
  reg.spot('fern', fx, U + 0.8, fz);
  reg.rest('carpet', 7.5, 7.7, U + 0.12, fz + 0.05, 0, 0.1, Math.PI / 2);

  // Low bookcase backing on to the stairwell rail.
  const bx = 8.5;
  const wood = m.t('woodPine', { rough: 0.6 });
  b.box(wood, bx - 0.45, U, fz - 0.14, bx + 0.45, U + 0.86, fz + 0.1);
  b.box(m.paint(0x2a2018, 0.9), bx - 0.42, U + 0.04, fz + 0.02, bx + 0.42, U + 0.82, fz + 0.105);
  b.box(wood, bx - 0.45, U + 0.42, fz - 0.14, bx + 0.45, U + 0.45, fz + 0.11);
  const spines = [0x7a1f1f, 0x26324a, 0x3d5a4a, 0xb9862f, 0x52381f, 0x8a8478, 0x5a2a4a];
  for (let row = 0; row < 2; row++) {
    let x = bx - 0.4;
    let i = row * 3;
    while (x < bx + 0.36) {
      const w = 0.03 + ((i * 7) % 4) * 0.008;
      const h = 0.26 + ((i * 5) % 5) * 0.02;
      b.box(m.paint(spines[i % spines.length], 0.8), x, U + 0.05 + row * 0.41, fz + 0.03, x + w, U + 0.05 + row * 0.41 + h, fz + 0.115);
      x += w + 0.004;
      i++;
    }
  }
  reg.openable('bookshelf', dyn(new THREE.BoxGeometry(0.04, 0.3, 0.2), m.paint(0x7a1f1f, 0.8), bx + 0.1, U + 0.89, fz), { x: 0.22, y: -0.86, z: 0.4, rz: 1.5 });
  b.boxAt(m.paint(0xb9862f, 0.8), bx - 0.2, U + 0.86, fz, 0.2, 0.04, 0.14, 0.3);
  reg.spot('bookshelf', bx, U + 0.6, fz + 0.15);

  // Bare bulb. They keep meaning to buy a shade.
  const bulb = m.glow(0xffe0b0, 3.5);
  b.rod(m.paint(0x2a2622), 7.9, U + CEIL, 2.3, 7.9, U + CEIL - 0.5, 2.3, 0.008, 5);
  b.sphere(bulb, 7.9, U + CEIL - 0.55, 2.3, 0.05);
  reg.lamp({ id: 'landing', x: 7.9, y: U + CEIL - 0.8, z: 2.3, color: 0xffd9a8, power: 12, distance: 9, house: true, flicker: 'none', glow: bulb, glowStrength: 3.5 });
  curtains(b, m, 'landing', 0x8fa27a);
}

// ---------------------------------------------------------------------------------------------

function bedroom(b: Builder, m: Mats, reg: Registry) {
  const pine = m.t('woodPine', { rough: 0.55 });
  const wood = m.t('woodDark', { rough: 0.5 });

  // Bedside drawers with a lamp.
  const dx = 10.85;
  b.box(pine, dx - 0.26, U, 0.06, dx + 0.26, U + 0.56, 0.5);
  b.box(m.t('woodPine', { color: 0xd8c8a8 }), dx - 0.22, U + 0.06, 0.5, dx + 0.22, U + 0.26, 0.52);
  const dr = new THREE.Group();
  dr.add(dyn(new THREE.BoxGeometry(0.44, 0.2, 0.42), m.t('woodPine', { color: 0xd8c8a8 }), 0, 0, -0.2));
  dr.add(dyn(new THREE.SphereGeometry(0.02, 8, 6), m.metal(0xb9a060), 0, 0, 0.02));
  dr.position.set(dx, U + 0.4, 0.52);
  reg.openable('bedside', dr, { z: 0.26 });
  reg.spot('bedside', dx, U + 0.45, 0.65);
  const shade = m.glow(0xffb06a, 1.6);
  b.cyl(m.ceramic(0x3d5a4a), dx - 0.08, U + 0.56, 0.24, 0.06, 0.2, 12, 0.03);
  b.cyl(shade, dx - 0.08, U + 0.74, 0.24, 0.13, 0.16, 14, 0.08, true);
  reg.lamp({ id: 'bedside', x: dx, y: U + 0.9, z: 0.6, color: 0xffa85a, power: 8, distance: 7, house: true, flicker: 'none', glow: shade, glowStrength: 1.6 });
  b.cyl(m.ceramic(0xe8e2d0), dx + 0.13, U + 0.56, 0.3, 0.04, 0.09, 10);

  // The bed: unmade since the spring.
  const bx0 = 11.18;
  const bx1 = 13.04;
  b.box(wood, bx0 - 0.06, U, 0.08, bx0, U + 1.05, 1.5);
  b.box(wood, bx1, U, 0.08, bx1 + 0.05, U + 0.55, 1.5);
  b.box(wood, bx0, U + 0.2, 0.1, bx1, U + 0.32, 1.48);
  const mattress = hinged(new THREE.BoxGeometry(bx1 - bx0 - 0.04, 0.2, 1.36), m.fabric(0xd9d2c0), (bx0 + bx1) / 2, U + 0.32, 0.11, 0, 0.1, 0.68);
  reg.openable('mattress', mattress, { rx: -0.32 });
  const duvet = m.fabric(0x4a5a7a);
  const cover = new THREE.Group();
  const lump = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), duvet);
    s.position.set(x, y, z);
    s.scale.set(sx, sy, sz);
    s.castShadow = s.receiveShadow = true;
    cover.add(s);
  };
  lump(0.25, 0.22, 0.7, 1.3, 0.22, 1.36);
  lump(0.55, 0.26, 0.95, 0.7, 0.3, 0.8);
  lump(-0.1, 0.25, 0.45, 0.6, 0.26, 0.7);
  mattress.add(cover);
  const pillow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), m.fabric(0xe8e2d0));
  pillow.scale.set(0.46, 0.14, 0.7);
  pillow.castShadow = true;
  const pg = new THREE.Group();
  pg.add(pillow);
  pg.position.set(-0.68, 0.27, 0.55);
  mattress.add(pg);
  reg.rummage.set('pillow', (on) => {
    pg.rotation.z = on ? 0.9 : 0;
    pg.position.y = on ? 0.42 : 0.27;
  });
  reg.spot('pillow', 11.6, U + 0.65, 0.9);
  reg.spot('mattress', 12.3, U + 0.5, 1.4);
  b.rbox(m.fabric(0x5a2a20), 12.2, U, 1.62, 0.4, 0.05, 0.3, 0.02, 0.5);
  b.rbox(m.fabric(0x26324a), 11.5, U, 1.66, 0.3, 0.04, 0.26, 0.02, -0.4);

  // Desk with an old computer, a lava lamp and a swivel chair.
  const kx = 13.38;
  b.box(pine, kx - 0.4, U + 0.7, 0.06, kx + 0.4, U + 0.74, 0.62);
  for (const s of [-1, 1]) b.box(pine, kx + s * 0.37, U, 0.08, kx + s * 0.4, U + 0.7, 0.6);
  const dd = new THREE.Group();
  dd.add(dyn(new THREE.BoxGeometry(0.34, 0.12, 0.5), pine, 0, 0, -0.24));
  dd.add(dyn(new THREE.SphereGeometry(0.018, 8, 6), m.metal(0xb9a060), 0, 0, 0.02));
  dd.position.set(kx + 0.18, U + 0.62, 0.61);
  reg.openable('desk', dd, { z: 0.25 });
  reg.spot('desk', kx, U + 0.75, 0.7);
  b.rbox(m.plastic(0xd8d2be, 0.5), kx - 0.12, U + 0.74, 0.3, 0.4, 0.36, 0.38, 0.03);
  b.plane(m.picture('crt', paintTexture(96, 72, crtScreen), 1.2, 0.2), kx - 0.12, U + 0.93, 0.495, 0.3, 0.24);
  b.box(m.plastic(0xd8d2be, 0.5), kx - 0.32, U + 0.74, 0.52, kx + 0.1, U + 0.765, 0.62);
  const lava = m.glow(0xff5a2a, 2.2);
  b.cyl(m.metal(0x8a8e92), kx + 0.28, U + 0.74, 0.22, 0.05, 0.08, 10, 0.035);
  b.cyl(lava, kx + 0.28, U + 0.82, 0.22, 0.035, 0.2, 10, 0.02);
  reg.lamp({ id: 'lava', x: kx + 0.28, y: U + 0.95, z: 0.5, color: 0xff5a2a, power: 2.2, distance: 4, house: true, flicker: 'candle', glow: lava, glowStrength: 2.2 });
  reg.rest('box', 13.4, kx + 0.05, U + 0.14, 1.0);
  // Sports bag half under the desk.
  b.rbox(m.fabric(0x1c2c4a), kx, U, 0.95, 0.62, 0.26, 0.3, 0.1, 0.15);
  b.rod(m.fabric(0xd9d2c0), kx - 0.2, U + 0.26, 0.95, kx + 0.2, U + 0.26, 1.0, 0.012, 5);

  // Chest of drawers with the piggy bank on top.
  const cx = 14.28;
  b.box(pine, cx - 0.34, U, 0.06, cx + 0.34, U + 0.95, 0.54);
  for (let i = 0; i < 4; i++) {
    b.box(m.t('woodPine', { color: 0xd8c8a8 }), cx - 0.3, U + 0.06 + i * 0.22, 0.54, cx + 0.3, U + 0.25 + i * 0.22, 0.56);
    for (const s of [-1, 1]) b.sphere(m.metal(0xb9a060), cx + s * 0.16, U + 0.155 + i * 0.22, 0.575, 0.018);
  }
  const pig = new THREE.Group();
  const pink = m.ceramic(0xe89aa8);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), pink);
  body.scale.set(1.25, 1, 1);
  body.castShadow = true;
  pig.add(body);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.05, 10), pink);
  snout.rotation.z = Math.PI / 2;
  snout.position.set(0.15, 0.01, 0);
  pig.add(snout);
  for (const [lx, lz] of [
    [-0.07, -0.05],
    [0.07, -0.05],
    [-0.07, 0.05],
    [0.07, 0.05],
  ]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.06, 8), pink);
    leg.position.set(lx, -0.11, lz);
    pig.add(leg);
  }
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.05, 4), pink);
    ear.position.set(0.07, 0.11, s * 0.05);
    pig.add(ear);
  }
  pig.position.set(cx, U + 1.09, 0.3);
  reg.openable('piggy', pig, { rz: -1.5, x: 0.1, y: -0.03 });
  reg.spot('piggy', cx, U + 1.1, 0.35);
  b.cyl(m.plastic(0x1a1a1c), cx - 0.2, U + 0.95, 0.26, 0.05, 0.14, 10);

  // Wardrobe; the door swings open.
  const wx = 15.22;
  b.box(wood, wx - 0.5, U, 0.04, wx + 0.5, U + 2.05, 0.62);
  reg.openable('wardrobe', hinged(new THREE.BoxGeometry(0.49, 1.95, 0.03), m.t('woodDark', { color: 0xb89a80, rough: 0.5 }), wx - 0.49, U + 0.05, 0.64, 0.245, 0.975, 0), { ry: -1.15 });
  b.box(m.t('woodDark', { color: 0xb89a80, rough: 0.5 }), wx + 0.01, U + 0.05, 0.62, wx + 0.49, U + 2.0, 0.65);
  b.sphere(m.metal(0xb9a060), wx + 0.06, U + 1.0, 0.67, 0.02);
  b.box(m.paint(0x1a1410, 0.9), wx - 0.47, U + 0.08, 0.3, wx - 0.02, U + 1.98, 0.62);
  for (let i = 0; i < 4; i++) b.rbox(m.fabric([0x5a2a20, 0x3d4a2c, 0xd9d2c0, 0x26324a][i]), wx - 0.4 + i * 0.1, U + 0.9, 0.42, 0.07, 0.95, 0.32, 0.03);
  reg.spot('wardrobe', wx, U + 1.1, 0.75);
  b.rbox(m.paint(0x7a5a3a, 0.8), wx + 0.1, U + 2.05, 0.3, 0.6, 0.22, 0.4, 0.03);

  // Posters, a scarf, and a paper lantern.
  b.plane(m.picture('poster1', paintTexture(160, 220, (c, w, h) => poster(c, w, h, 0))), 13.5, U + 1.75, 0.012, 0.5, 0.7);
  b.plane(m.picture('poster2', paintTexture(160, 220, (c, w, h) => poster(c, w, h, 1))), 14.3, U + 1.8, 0.012, 0.46, 0.62);
  b.box(m.fabric(0xb23a2a), 10.4, U + 2.05, 0.01, 11.3, U + 2.2, 0.03);
  for (let i = 0; i < 6; i += 2) b.box(m.fabric(0xe8e2d0), 10.4 + i * 0.15, U + 2.05, 0.012, 10.55 + i * 0.15, U + 2.2, 0.032);
  const lantern = m.glow(0xffe6c0, 1.3);
  b.rod(m.paint(0x2a2622), 13.2, U + CEIL, 2.2, 13.2, U + CEIL - 0.25, 2.2, 0.008, 5);
  b.sphere(lantern, 13.2, U + CEIL - 0.45, 2.2, 0.22, 1, 0.9, 1);
  reg.lamp({ id: 'bedroom', x: 13.2, y: U + CEIL - 0.8, z: 2.2, color: 0xffd9a8, power: 11, distance: 9, house: true, flicker: 'none', glow: lantern, glowStrength: 1.3 });
  curtains(b, m, 'bedroom', 0x26324a);
  void DEPTH;
}

// ---- small paintings ------------------------------------------------------------------------

type C2 = CanvasRenderingContext2D;

function clockFace(c: C2, w: number, h: number) {
  c.fillStyle = '#efe9d8';
  c.beginPath();
  c.arc(w / 2, h / 2, w / 2 - 2, 0, 6.283);
  c.fill();
  c.strokeStyle = '#2a2622';
  c.lineWidth = 4;
  c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.283;
    c.fillStyle = '#2a2622';
    c.fillRect(w / 2 + Math.sin(a) * w * 0.38 - 2, h / 2 - Math.cos(a) * h * 0.38 - 2, 4, 4);
  }
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(w / 2, h / 2);
  c.lineTo(w / 2 + w * 0.2, h / 2 - h * 0.1);
  c.moveTo(w / 2, h / 2);
  c.lineTo(w / 2 - w * 0.08, h / 2 - h * 0.3);
  c.stroke();
}

function calendar(c: C2, w: number, h: number) {
  c.fillStyle = '#f2efe6';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#7fa8c8';
  c.fillRect(0, 0, w, h * 0.45);
  c.fillStyle = '#5a8a4a';
  c.beginPath();
  c.moveTo(0, h * 0.45);
  c.lineTo(w * 0.35, h * 0.2);
  c.lineTo(w * 0.6, h * 0.34);
  c.lineTo(w, h * 0.15);
  c.lineTo(w, h * 0.45);
  c.fill();
  c.fillStyle = '#b23a2a';
  c.fillRect(0, h * 0.45, w, h * 0.09);
  c.fillStyle = '#3a3a3a';
  for (let y = 0; y < 5; y++) for (let x = 0; x < 7; x++) c.fillRect(8 + x * 16, h * 0.6 + y * 13, 8, 5);
  c.strokeStyle = '#b23a2a';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(8 + 4 * 16 + 4, h * 0.6 + 2 * 13 + 2, 9, 0, 6.283);
  c.stroke();
}

function menuPoster(c: C2, w: number, h: number) {
  c.fillStyle = '#e8d24a';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#b23a2a';
  c.fillRect(0, 0, w, h * 0.22);
  c.fillStyle = '#fff';
  c.font = 'bold 20px sans-serif';
  c.textAlign = 'center';
  c.fillText('KEBABS', w / 2, h * 0.16);
  c.fillStyle = '#3a2a1a';
  for (let i = 0; i < 9; i++) c.fillRect(10, h * 0.3 + i * 13, 60 + ((i * 37) % 40), 4);
}

function landscape(c: C2, w: number, h: number, i: number) {
  const sky = ['#c9d8e2', '#e2c9a8', '#a8b8c9'][i % 3];
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  c.fillStyle = ['#6a8a5a', '#8a7a4a', '#4a6a7a'][i % 3];
  c.beginPath();
  c.moveTo(0, h * 0.7);
  c.quadraticCurveTo(w * 0.3, h * (0.4 + i * 0.05), w * 0.6, h * 0.62);
  c.quadraticCurveTo(w * 0.8, h * 0.5, w, h * 0.66);
  c.lineTo(w, h);
  c.lineTo(0, h);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.7)';
  c.beginPath();
  c.arc(w * 0.75, h * 0.25, 9, 0, 6.283);
  c.fill();
}

function tellyPicture(c: C2, w: number, h: number) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#6f9fe0');
  g.addColorStop(1, '#2a4a8a');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#3a8a3a';
  c.fillRect(0, h * 0.55, w, h * 0.45);
  c.strokeStyle = 'rgba(255,255,255,0.8)';
  c.lineWidth = 2;
  c.strokeRect(w * 0.1, h * 0.6, w * 0.8, h * 0.5);
  c.beginPath();
  c.arc(w / 2, h * 0.9, 16, 0, 6.283);
  c.stroke();
  c.fillStyle = '#fff';
  c.fillRect(w * 0.42, h * 0.5, 4, 10);
  c.fillRect(w * 0.6, h * 0.62, 4, 10);
  c.fillStyle = '#d9442e';
  c.fillRect(w * 0.3, h * 0.7, 4, 10);
  for (let y = 0; y < h; y += 3) {
    c.fillStyle = 'rgba(0,0,0,0.18)';
    c.fillRect(0, y, w, 1);
  }
}

function crtScreen(c: C2, w: number, h: number) {
  c.fillStyle = '#0a1a0c';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#4aff6a';
  c.font = '9px monospace';
  ['C:\\> pub.exe', 'INSUFFICIENT', 'FUNDS', 'C:\\> _'].forEach((s, i) => c.fillText(s, 5, 14 + i * 12));
}

function dartFace(c: C2, w: number, h: number) {
  const cx = w / 2;
  const cy = h / 2;
  for (let i = 0; i < 20; i++) {
    const a0 = (i / 20) * 6.283 - 0.157;
    const a1 = ((i + 1) / 20) * 6.283 - 0.157;
    c.fillStyle = i % 2 ? '#1a1a1c' : '#e8dfc8';
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, w * 0.46, a0, a1);
    c.fill();
    c.fillStyle = i % 2 ? '#b23a2a' : '#3a7a4a';
    for (const [r0, r1] of [
      [0.42, 0.46],
      [0.25, 0.29],
    ]) {
      c.beginPath();
      c.arc(cx, cy, w * r1, a0, a1);
      c.arc(cx, cy, w * r0, a1, a0, true);
      c.fill();
    }
  }
  c.fillStyle = '#3a7a4a';
  c.beginPath();
  c.arc(cx, cy, w * 0.06, 0, 6.283);
  c.fill();
  c.fillStyle = '#b23a2a';
  c.beginPath();
  c.arc(cx, cy, w * 0.03, 0, 6.283);
  c.fill();
}

function poster(c: C2, w: number, h: number, i: number) {
  if (i === 0) {
    c.fillStyle = '#16121e';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8c23a';
    for (let k = 0; k < 9; k++) {
      c.save();
      c.translate(w / 2, h * 0.42);
      c.rotate((k / 9) * 6.283);
      c.fillRect(-3, -h * 0.34, 6, h * 0.22);
      c.restore();
    }
    c.fillStyle = '#d9442e';
    c.beginPath();
    c.arc(w / 2, h * 0.42, w * 0.2, 0, 6.283);
    c.fill();
    c.fillStyle = '#fff';
    c.font = 'bold 22px sans-serif';
    c.textAlign = 'center';
    c.fillText('THE DREGS', w / 2, h * 0.86);
    c.font = '11px sans-serif';
    c.fillText('LIVE · ONE NIGHT ONLY', w / 2, h * 0.94);
  } else {
    c.fillStyle = '#c9d8c2';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2a4a2a';
    c.fillRect(0, h * 0.62, w, h * 0.38);
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    c.strokeRect(w * 0.2, h * 0.7, w * 0.6, h * 0.4);
    c.fillStyle = '#b23a2a';
    c.font = 'bold 26px sans-serif';
    c.textAlign = 'center';
    c.fillText('UP THE', w / 2, h * 0.28);
    c.fillText('TOWN', w / 2, h * 0.44);
  }
}

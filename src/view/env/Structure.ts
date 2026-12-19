/**
 * The shell of the house: slabs, walls, windows, stairs, doors and roof. It is a terrace with its
 * front wall taken off, so the back wall carries the wallpaper and windows, the cross walls are
 * seen end-on, and the cut edges of floors and walls face the camera.
 */
import * as THREE from 'three';
import { DOORS, PIPE, STAIR, STOREY } from '../../sim/House';
import type { Builder } from './build';
import { CEIL, CELLAR_DOOR, CELLAR_X0, DEPTH, DOOR_H, DOOR_Z0, DOOR_Z1, HATCH, HOUSE_X0, HOUSE_X1, PIPE_WIN, STAIR_Z0, STAIR_Z1, WALL } from './dims';
import type { Mats } from './Materials';
import type { Registry } from './Registry';

interface Hole {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A wall in the x–y plane (facing the camera) with rectangular openings cut out of it. */
function wallZ(b: Builder, mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, holes: Hole[] = []) {
  const hs = holes.filter((h) => h.x1 > x0 && h.x0 < x1 && h.y1 > y0 && h.y0 < y1).sort((a, c) => a.x0 - c.x0);
  let x = x0;
  for (const h of hs) {
    b.box(mat, x, y0, z0, h.x0, y1, z1);
    if (h.y0 > y0) b.box(mat, h.x0, y0, z0, h.x1, h.y0, z1);
    if (h.y1 < y1) b.box(mat, h.x0, h.y1, z0, h.x1, y1, z1);
    x = h.x1;
  }
  b.box(mat, x, y0, z0, x1, y1, z1);
}

/** A cross wall (in the y–z plane) with one doorway. */
function wallX(b: Builder, mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, door: boolean) {
  if (!door) {
    b.box(mat, x0, y0, 0, x1, y1, DEPTH);
    return;
  }
  b.box(mat, x0, y0, 0, x1, y1, DOOR_Z0);
  b.box(mat, x0, y0, DOOR_Z1, x1, y1, DEPTH);
  b.box(mat, x0, y0 + DOOR_H, DOOR_Z0, x1, y1, DOOR_Z1);
}

export const WINDOWS: readonly (Hole & { id: string; frosted?: boolean })[] = [
  { id: 'kitchen', x0: 1.65, x1: 2.95, y0: 1.2, y1: 2.15 },
  { id: 'lounge', x0: 11.1, x1: 12.9, y0: 1.2, y1: 2.2 },
  { id: 'bath', x0: 0.75, x1: 1.65, y0: STOREY + 1.3, y1: STOREY + 2.15, frosted: true },
  { id: 'landing', x0: 7.5, x1: 8.5, y0: STOREY + 1.15, y1: STOREY + 2.2 },
  { id: 'bedroom', x0: 11.6, x1: 13.0, y0: STOREY + 1.2, y1: STOREY + 2.15 },
];

export function buildStructure(b: Builder, m: Mats, reg: Registry) {
  const brick = m.t('brick');
  const cut = m.t('cut', { rough: 0.95 });
  const ceiling = m.t('ceiling', { rough: 0.95 });
  const white = m.wood(0xdedad0, 0.5);
  const top = STOREY * 2 - (STOREY - CEIL); // ceiling of the upper rooms

  // ---- foundations and floors ----------------------------------------------------------------
  // Under the hall and lounge the slab is the cellar's ceiling, with a hole under the stairs for the cellar steps.
  const found = m.t('concrete');
  b.box(found, HOUSE_X0 - 0.3, -0.45, -0.3, CELLAR_X0, -0.02, DEPTH);
  b.box(found, CELLAR_X0, -0.45, -0.3, HATCH.x0, -0.02, DEPTH);
  b.box(found, HATCH.x1, -0.45, -0.3, HOUSE_X1 + 0.3, -0.02, DEPTH);
  b.box(found, HATCH.x0, -0.45, -0.3, HATCH.x1, -0.02, STAIR_Z0);
  b.box(found, HATCH.x0, -0.45, STAIR_Z1, HATCH.x1, -0.02, DEPTH);
  const floor = (mat: THREE.Material, x0: number, x1: number, y: number, z0 = 0, z1 = DEPTH) => b.box(mat, x0, y - 0.02, z0, x1, y, z1);
  floor(m.t('lino', { rough: 0.55 }), 0, 5.5 - WALL / 2, 0);
  const boards = m.t('boards', { rough: 0.6 });
  floor(boards, 5.5 - WALL / 2, HATCH.x0, 0);
  floor(boards, HATCH.x1, 10 + WALL / 2, 0);
  floor(boards, HATCH.x0, HATCH.x1, 0, 0, STAIR_Z0);
  floor(boards, HATCH.x0, HATCH.x1, 0, STAIR_Z1, DEPTH);
  floor(m.t('carpetLounge', { rough: 1 }), 10 + WALL / 2, 16, 0);

  // Upper floor slab, with a hole for the stairwell.
  const wellX0 = STAIR.x0 + 0.55;
  const wellX1 = STAIR.x1;
  const slabY0 = CEIL;
  const slabY1 = STOREY - 0.02;
  b.box(cut, 0, slabY0, 0, wellX0, slabY1, DEPTH);
  b.box(cut, wellX1, slabY0, 0, 16, slabY1, DEPTH);
  b.box(cut, wellX0, slabY0, STAIR_Z1 + 0.06, wellX1, slabY1, DEPTH);
  b.box(cut, wellX0, slabY0, 0, wellX1, slabY1, STAIR_Z0 - 0.04);
  floor(m.t('tileFloor', { rough: 0.35 }), 0, 5.5 - WALL / 2, STOREY);
  floor(m.t('boards', { rough: 0.6 }), 5.5 - WALL / 2, wellX0, STOREY);
  floor(m.t('boards', { rough: 0.6 }), wellX0, wellX1, STOREY, STAIR_Z1 + 0.06, DEPTH);
  floor(m.t('boards', { rough: 0.6 }), wellX1, 10 + WALL / 2, STOREY);
  floor(m.t('boardsDark', { rough: 0.65 }), 10 + WALL / 2, 16, STOREY);
  // Ceiling over the top floor.
  b.box(ceiling, -0.25, top, -0.25, 16.25, top + 0.14, DEPTH);

  // ---- back wall -----------------------------------------------------------------------------
  const holes = WINDOWS.map((w) => ({ x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 }));
  // One storey at a time: the cut-out code needs openings that do not overlap along x.
  wallZ(b, brick, -0.25, 16.25, -0.02, CEIL + 0.1, -0.25, -0.03, holes);
  wallZ(b, brick, -0.25, 16.25, CEIL + 0.1, top, -0.25, -0.03, holes);
  const paper = (name: Parameters<Mats['t']>[0], x0: number, x1: number, y0: number, y1: number, tint?: number) =>
    wallZ(b, m.t(name, { rough: 0.9, color: tint }), x0, x1, y0, y1, -0.03, 0, holes);
  paper('wpKitchen', 0, 5.5 - WALL / 2, 0, CEIL);
  paper('wpHall', 5.5 + WALL / 2, 10 - WALL / 2, 0, CEIL);
  paper('wpLounge', 10 + WALL / 2, 16, 0, CEIL);
  paper('tileWhite', 0, 5.5 - WALL / 2, STOREY, STOREY + 1.25);
  paper('wpBath', 0, 5.5 - WALL / 2, STOREY + 1.25, top);
  paper('wpLanding', 5.5 + WALL / 2, 10 - WALL / 2, STOREY, top);
  paper('wpBedroom', 10 + WALL / 2, 16, STOREY, top);
  // The back wall behind the cross walls and the slab edge.
  b.box(cut, 5.5 - WALL / 2, 0, -0.03, 5.5 + WALL / 2, top, 0);
  b.box(cut, 10 - WALL / 2, 0, -0.03, 10 + WALL / 2, top, 0);

  // ---- windows -------------------------------------------------------------------------------
  for (const w of WINDOWS) {
    const cx = (w.x0 + w.x1) / 2;
    const fw = 0.06;
    b.box(white, w.x0 - fw, w.y0 - fw, -0.1, w.x1 + fw, w.y0, 0.05);
    b.box(white, w.x0 - fw, w.y1, -0.1, w.x1 + fw, w.y1 + fw, 0.03);
    b.box(white, w.x0 - fw, w.y0, -0.1, w.x0, w.y1, 0.03);
    b.box(white, w.x1, w.y0, -0.1, w.x1 + fw, w.y1, 0.03);
    b.box(white, cx - 0.025, w.y0, -0.09, cx + 0.025, w.y1, -0.04);
    b.box(white, w.x0, (w.y0 + w.y1) / 2 + 0.2, -0.09, w.x1, (w.y0 + w.y1) / 2 + 0.24, -0.04);
    b.box(w.frosted ? m.glass(0xdfe8ea, 0.7) : m.glass(0xa9c4d4, 0.16), w.x0, w.y0, -0.075, w.x1, w.y1, -0.065);
    // Sill, deep enough to leave things on.
    b.box(white, w.x0 - 0.1, w.y0 - 0.09, -0.02, w.x1 + 0.1, w.y0 - 0.05, 0.16);
  }

  // ---- cross walls ---------------------------------------------------------------------------
  const side = m.t('plaster', { rough: 0.95 });
  // Outer end walls: brick outside, plaster inside.
  wallX(b, brick, -0.25, -0.04, -0.02, STOREY, true);
  wallX(b, side, -0.04, 0, 0, CEIL, true);
  // Brick only where no plaster covers it (the edge of the floor): two faces in one place flicker.
  b.box(brick, -0.04, CEIL, 0, 0, STOREY, DEPTH);
  wallX(b, brick, 16.04, 16.25, -0.02, top, true);
  wallX(b, side, 16, 16.04, 0, CEIL, true);
  b.box(brick, 16, CEIL, 0, 16.04, STOREY, DEPTH);
  // Upstairs, the garden end has the bathroom's side window in it: the way in from the drainpipe.
  const pw = PIPE_WIN;
  for (const [mat, x0, x1] of [
    [brick, -0.25, -0.04],
    [side, -0.04, 0],
  ] as const) {
    b.box(mat, x0, STOREY, 0, x1, top, pw.z0);
    b.box(mat, x0, STOREY, pw.z1, x1, top, DEPTH);
    b.box(mat, x0, STOREY, pw.z0, x1, pw.y0, pw.z1);
    b.box(mat, x0, pw.y1, pw.z0, x1, top, pw.z1);
  }
  b.box(white, -0.36, pw.y0 - 0.05, pw.z0 - 0.06, 0.04, pw.y0, pw.z1 + 0.06);
  b.box(white, -0.28, pw.y1, pw.z0 - 0.04, 0.02, pw.y1 + 0.05, pw.z1 + 0.04);
  b.box(white, -0.28, pw.y0, pw.z0 - 0.04, 0.02, pw.y1, pw.z0);
  b.box(white, -0.28, pw.y0, pw.z1, 0.02, pw.y1, pw.z1 + 0.04);
  // The sash, pushed right up.
  b.box(white, -0.2, pw.y1 - 0.5, pw.z0, -0.16, pw.y1 - 0.45, pw.z1);
  b.box(m.glass(0xdfe8ea, 0.7), -0.185, pw.y1 - 0.45, pw.z0, -0.175, pw.y1, pw.z1);
  // The drainpipe: cast iron, brackets every so often, a hopper under the gutter.
  const iron = m.paint(0x23262a, 0.55);
  const pz = pw.z1 + 0.12;
  b.rod(iron, -0.32, 0.12, pz, -0.32, top + 0.02, pz, 0.05, 10);
  b.rod(iron, -0.32, 0.12, pz, PIPE.x0 + 0.08, 0.03, pz, 0.05, 10);
  for (let y = 0.6; y < top; y += 1.1) b.box(iron, -0.38, y, pz - 0.07, -0.25, y + 0.05, pz + 0.07);
  b.rbox(iron, -0.32, top - 0.05, pz, 0.2, 0.22, 0.2, 0.03);
  b.box(side, 16, STOREY, 0, 16.04, top, DEPTH);
  for (const x of [5.5, 10]) {
    wallX(b, side, x - WALL / 2, x + WALL / 2, 0, CEIL, true);
    wallX(b, side, x - WALL / 2, x + WALL / 2, STOREY, top, true);
  }

  // Door frames and the leaves themselves (which move, so they are not part of the merged set).
  for (const d of DOORS) {
    if (d.id === 'loo' || d.id === 'pub') continue;
    const y = d.floor * STOREY;
    const t = 0.05;
    const half = d.id === 'back' || d.id === 'front' ? 0.16 : WALL / 2 + 0.02;
    b.box(white, d.x - half, y, DOOR_Z0 - t, d.x + half, y + DOOR_H + t, DOOR_Z0);
    b.box(white, d.x - half, y, DOOR_Z1, d.x + half, y + DOOR_H + t, DOOR_Z1 + t);
    b.box(white, d.x - half, y + DOOR_H, DOOR_Z0, d.x + half, y + DOOR_H + t, DOOR_Z1);
    const outer = d.id === 'back' || d.id === 'front';
    const colour = d.id === 'front' ? 0x7a1f1f : d.id === 'back' ? 0x3d5a4a : d.id === 'coalhole' ? 0x6a5a48 : 0xd9d2c0;
    addDoorLeaf(m, reg, d.id, d.x, y, DOOR_Z0, DOOR_Z1 - DOOR_Z0 - 0.02, DOOR_H - 0.03, colour, outer, d.id === 'back' ? -1 : 1);
  }

  // Skirting along the back wall, room by room.
  for (const y of [0, STOREY]) {
    for (const [x0, x1] of [
      [0, 5.5 - WALL / 2],
      [5.5 + WALL / 2, 10 - WALL / 2],
      [10 + WALL / 2, 16],
    ]) {
      if (y === STOREY && x0 === 0) continue;
      b.box(white, x0, y, 0, x1, y + 0.13, 0.025);
    }
  }
  // Picture rail in the lounge and hall, because of course there is.
  b.box(white, 5.5 + WALL / 2, 2.12, 0, 10 - WALL / 2, 2.16, 0.03);
  b.box(white, 10 + WALL / 2, 2.25, 0, 16, 2.29, 0.03);

  buildStairs(b, m, reg);
  buildRoof(b, m, top);
}

export function addDoorLeaf(m: Mats, reg: Registry, id: string, x: number, y: number, hingeZ: number, width: number, height: number, colour: number, outer: boolean, side: 1 | -1) {
  const leaf = new THREE.Group();
  const mat = m.paint(colour, outer ? 0.4 : 0.55);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.045, height, width), mat);
  body.position.set(0, height / 2, width / 2);
  body.castShadow = body.receiveShadow = true;
  leaf.add(body);
  // Panels, so it reads as a door and not a plank.
  const inset = m.paint(colour === 0xd9d2c0 ? 0xc4bca8 : (colour & 0xfefefe) >> 1, 0.6);
  for (const s of [-1, 1]) {
    for (const [py, ph] of [
      [0.2, 0.75],
      [1.1, 0.75],
    ]) {
      for (const pz of [0.1, width / 2 + 0.03]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.012, ph, width / 2 - 0.13), inset);
        p.position.set(s * 0.024, py + ph / 2, pz + (width / 2 - 0.13) / 2);
        leaf.add(p);
      }
    }
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), m.metal(0xb9a060, 0.3));
    knob.position.set(s * 0.06, 1.0, width - 0.09);
    leaf.add(knob);
  }
  if (id === 'front') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.26), m.metal(0xb9a060, 0.3));
    box.position.set(0, 1.05, width / 2);
    leaf.add(box);
  }
  leaf.position.set(x, y, hingeZ);
  reg.dynamic.add(leaf);
  reg.doors.push({ id, hinge: new THREE.Vector3(x, y, hingeZ), leaf, side });
}

function buildStairs(b: Builder, m: Mats, reg: Registry) {
  const steps = 14;
  const rise = STOREY / steps;
  const going = (STAIR.x1 - STAIR.x0) / steps;
  const wood = m.t('woodDark', { rough: 0.5 });
  const white = m.wood(0xdedad0, 0.5);
  const carpet = m.t('carpetStair', { rough: 1 });
  const z0 = STAIR_Z0;
  const z1 = STAIR_Z1;
  for (let i = 0; i < steps; i++) {
    const x = STAIR.x0 + i * going;
    const y = (i + 1) * rise;
    // Tread, riser, and the carpet runner down the middle held by stair rods.
    b.box(wood, x - 0.02, y - 0.035, z0, x + going + 0.01, y, z1);
    b.box(white, x, y - rise, z0, x + 0.02, y - 0.035, z1);
    b.box(carpet, x - 0.025, y, z0 + 0.2, x + going + 0.005, y + 0.012, z1 - 0.2);
    b.box(carpet, x - 0.027, y - rise + 0.01, z0 + 0.2, x - 0.002, y, z1 - 0.2);
    b.rod(m.metal(0xb9a060, 0.3), x + 0.03, y - rise + 0.035, z0 + 0.16, x + 0.03, y - rise + 0.035, z1 - 0.16, 0.008, 6);
  }
  // Panelled side under the stairs, facing the camera, with the cupboard door in it.
  const shape = new THREE.Shape();
  // The notch in its bottom edge is the doorway to the cellar steps.
  const cd = CELLAR_DOOR;
  shape.moveTo(STAIR.x0 + 0.15, 0);
  shape.lineTo(cd.x0, 0);
  shape.lineTo(cd.x0, cd.h);
  shape.lineTo(cd.x1, cd.h);
  shape.lineTo(cd.x1, 0);
  shape.lineTo(STAIR.x1, 0);
  shape.lineTo(STAIR.x1, STOREY - rise - 0.05);
  shape.lineTo(STAIR.x0 + 0.15, 0);
  const panel = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  b.add(panel, m.wood(0xcfc8b4, 0.6), new THREE.Matrix4().makeTranslation(0, 0, z1 - 0.04));
  // Stringers.
  const len = Math.hypot(STAIR.x1 - STAIR.x0, STOREY);
  const ang = Math.atan2(STOREY, STAIR.x1 - STAIR.x0);
  for (const z of [z0 + 0.02, z1 + 0.02]) {
    b.add(
      new THREE.BoxGeometry(len + 0.1, 0.26, 0.04),
      wood,
      new THREE.Matrix4().compose(new THREE.Vector3((STAIR.x0 + STAIR.x1) / 2, STOREY / 2 + 0.02, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, ang)), new THREE.Vector3(1, 1, 1)),
    );
  }
  // Cupboard door (the broom lives in there).
  b.box(m.wood(0xbdb6a2, 0.6), 7.55, 0.05, z1, 8.25, 1.02, z1 + 0.025);
  b.sphere(m.metal(0xb9a060, 0.3), 8.17, 0.6, z1 + 0.05, 0.025);
  // The cellar door: hung on the right, opening inwards, away from the steps that go down to the left behind it.
  b.box(white, cd.x0 - 0.05, 0, z1, cd.x0, cd.h + 0.05, z1 + 0.02);
  b.box(white, cd.x1, 0, z1, cd.x1 + 0.05, cd.h + 0.05, z1 + 0.02);
  b.box(white, cd.x0 - 0.05, cd.h, z1, cd.x1 + 0.05, cd.h + 0.05, z1 + 0.02);
  const leaf = new THREE.Group();
  const lw = cd.x1 - cd.x0;
  const plank = m.wood(0x7a6a52, 0.7);
  const door = new THREE.Mesh(new THREE.BoxGeometry(lw, cd.h, 0.035), plank);
  door.position.set(-lw / 2, cd.h / 2, 0);
  door.castShadow = door.receiveShadow = true;
  leaf.add(door);
  for (const y of [0.35, cd.h - 0.35]) {
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.06, 0.1, 0.02), m.wood(0x65563f, 0.7));
    ledge.position.set(-lw / 2, y, 0.027);
    leaf.add(ledge);
  }
  const latch = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), m.metal(0x2a2d31, 0.5));
  latch.position.set(-lw + 0.08, 0.95, 0.04);
  leaf.add(latch);
  leaf.position.set(cd.x1, 0, z1 - 0.02);
  reg.dynamic.add(leaf);
  reg.handles.set('cellarDoor', leaf);

  // Banister: newel posts, handrail and spindles on the open side.
  const post = (x: number, y: number, h: number) => {
    b.box(wood, x - 0.055, y, z1 - 0.02, x + 0.055, y + h, z1 + 0.09);
    b.sphere(wood, x, y + h + 0.05, z1 + 0.035, 0.075);
  };
  post(STAIR.x0 - 0.1, 0, 1.12);
  post(STAIR.x1 + 0.06, STOREY, 1.0);
  b.rod(wood, STAIR.x0 - 0.1, 1.02, z1 + 0.035, STAIR.x1 + 0.06, STOREY + 0.95, z1 + 0.035, 0.035, 8);
  for (let i = 0; i < steps; i++) {
    const x = STAIR.x0 + (i + 0.5) * going;
    const y = (i + 1) * rise;
    b.rod(white, x, y, z1 + 0.035, x, y + 0.92 + rise * 0.5, z1 + 0.035, 0.014, 6);
  }
  // Rail round the stairwell on the landing.
  const wx0 = STAIR.x0 + 0.55;
  post(wx0, STOREY, 1.0);
  b.rod(wood, wx0, STOREY + 0.95, z1 + 0.035, wx0, STOREY + 0.95, z0, 0.03, 8);
  for (let z = z0 + 0.1; z < z1; z += 0.16) b.rod(white, wx0, STOREY, z, wx0, STOREY + 0.95, z, 0.014, 6);
}

function buildRoof(b: Builder, m: Mats, top: number) {
  const slate = m.t('slate', { rough: 0.7 });
  const brick = m.t('brick');
  const eaveY = top + 0.14;
  const ridgeY = eaveY + 2.1;
  const ridgeZ = DEPTH / 2 - 0.1;
  const frontZ = DEPTH + 0.35;
  const backZ = -0.6;
  const slope = (z0: number, z1: number) => {
    const run = Math.abs(z1 - z0);
    const len = Math.hypot(run, ridgeY - eaveY);
    const ang = Math.atan2(ridgeY - eaveY, run) * (z1 > z0 ? -1 : 1);
    const g = new THREE.BoxGeometry(17.1, 0.09, len);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 8; i < 16; i++) uv.setXY(i, uv.getX(i) * (17.1 / 2.2), uv.getY(i) * (len / 2.2));
    b.add(g, slate, new THREE.Matrix4().compose(new THREE.Vector3(8, (eaveY + ridgeY) / 2, (z0 + z1) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(ang, 0, 0)), new THREE.Vector3(1, 1, 1)));
  };
  slope(frontZ, ridgeZ);
  slope(backZ, ridgeZ);
  b.rod(m.paint(0x3a3f47, 0.6), -0.55, ridgeY + 0.03, ridgeZ, 16.55, ridgeY + 0.03, ridgeZ, 0.09, 8);
  // Gable ends.
  for (const x of [-0.25, 16]) {
    const s = new THREE.Shape();
    s.moveTo(backZ + 0.35, 0);
    s.lineTo(frontZ - 0.35, 0);
    s.lineTo(ridgeZ, ridgeY - eaveY - 0.12);
    s.lineTo(backZ + 0.35, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: false });
    // The shape is drawn in (z, y); turn it to stand across the house.
    const mtx = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
    mtx.setPosition(x + 0.25, eaveY, 0);
    b.add(g, brick, mtx);
  }
  // Gutter and downpipe along the cut edge.
  b.rod(m.paint(0x2a2d31, 0.5), -0.4, eaveY - 0.02, frontZ - 0.05, 16.4, eaveY - 0.02, frontZ - 0.05, 0.06, 8);
  // Chimney with two pots and a telly aerial.
  b.box(brick, 9.55, ridgeY - 0.5, ridgeZ - 0.35, 10.45, ridgeY + 0.95, ridgeZ + 0.35);
  b.box(m.t('concrete'), 9.5, ridgeY + 0.95, ridgeZ - 0.4, 10.5, ridgeY + 1.02, ridgeZ + 0.4);
  b.cyl(m.paint(0xa8603c, 0.8), 9.8, ridgeY + 1.02, ridgeZ, 0.13, 0.36, 10, 0.1);
  b.cyl(m.paint(0xa8603c, 0.8), 10.2, ridgeY + 1.02, ridgeZ, 0.13, 0.3, 10, 0.1);
  const metal = m.metal(0x9aa0a6, 0.4);
  b.rod(metal, 10.38, ridgeY + 0.6, ridgeZ + 0.3, 10.38, ridgeY + 2.3, ridgeZ + 0.3, 0.015, 6);
  b.rod(metal, 9.9, ridgeY + 2.2, ridgeZ + 0.3, 10.9, ridgeY + 2.2, ridgeZ + 0.3, 0.012, 6);
  for (let i = 0; i < 6; i++) b.rod(metal, 10.0 + i * 0.16, ridgeY + 2.2, ridgeZ + 0.12, 10.0 + i * 0.16, ridgeY + 2.2, ridgeZ + 0.48, 0.008, 5);
}

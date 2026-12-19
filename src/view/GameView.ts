/**
 * Everything you see. It reads the sim and never changes it: where the two of them are, what
 * they are carrying, which traps are laid, and turns that into a lit, moving picture.
 */
import * as THREE from 'three';
import type { QualitySettings } from '../core/Quality';
import { clamp, clamp01, damp, lerp, smoothstep } from '../core/math';
import { CELLAR_STAIR, DOORS, GROUND_MAX, GROUND_MIN, ITEM_SPAWNS, PIPE, POST_X, PUB_DOOR_X, SPOTS, STAIR, STOREY, TROLLEY_END_X, roomAt, type Floor, type ItemKind } from '../sim/House';
import { LAST_ORDERS, POST_VALUE, floorOf, heightOf, linkOf, type Trap, type World } from '../sim/World';
import { CameraRig } from './CameraRig';
import { restState, type CharState, type CharacterRig, type Emote } from './chars/CharacterRig';
import { CUT_Z, DOOR_H, LANES, PIPE_Z, STAIR_Z, STAIR_Z1 } from './env/dims';
import { Lighting } from './env/Lighting';
import { buildSet, type GameSet } from './env/Set';
import { Sky } from './env/Sky';
import { CELL, Particles } from './fx/Particles';
import { disposeProp, makeCoin, makeProp, makePuddle, setBucketFill, type Prop } from './Props';
import { Renderer } from './Renderer';

export type Surface = 'wood' | 'carpet' | 'tile' | 'grass' | 'stone';

export interface CharView {
  rig: CharacterRig;
  state: CharState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  stride: number;
  emote: Emote;
  emoteT: number;
  emoteDur: number;
  /** An empty bucket sitting on the head until this much stun is left. */
  bucket: THREE.Object3D;
  bucketOn: boolean;
  /** Where the director has put them for an ending, overriding the sim. */
  staged: { x: number; y: number; z: number; yaw: number } | null;
  dripT: number;
  headPos: THREE.Vector3;
}

interface ItemView {
  prop: Prop;
  kind: ItemKind;
  spawnX: number;
  lastState: string;
  hop: number;
  hiddenUntil: number;
}

/** A shot the director can ask for instead of following the player. */
export interface Shot {
  x: number;
  y: number;
  height: number;
}

const v = new THREE.Vector3();
const FLOOR_Z: Partial<Record<ItemKind, number>> = { carpet: 2.2, broom: 2.55, rake: 2.55 };

export function surfaceAt(floor: Floor, x: number, onStairs: boolean): Surface {
  if (onStairs) return 'carpet';
  const r = roomAt(floor, x).id;
  if (r === 'kitchen' || r === 'bathroom') return 'tile';
  if (r === 'hall' || r === 'landing') return 'wood';
  if (r === 'lounge' || r === 'bedroom' || r === 'pub') return 'carpet';
  if (r === 'garden') return x > -3.4 ? 'stone' : 'grass';
  return 'stone';
}

export class GameView {
  readonly scene = new THREE.Scene();
  readonly cam = new CameraRig();
  readonly gfx: Renderer;
  readonly set: GameSet;
  readonly sky = new Sky();
  readonly lights: Lighting;
  readonly particles: Particles;
  readonly chars: CharView[] = [];
  /** Which player the camera, the reveal rules and the torch belong to. */
  human = 0;
  t = 0;
  shot: Shot | null = null;
  overview = false;
  /**
   * Small second picture, for traps going off somewhere else. With `who` set it keeps that
   * player in shot, so someone sent down the stairs does not fall out of the bottom of it.
   */
  trapCam = { x: 0, y: 0, left: 0, on: false, who: -1 };
  /** Called with (player, surface, creeping, wet) on each footfall. */
  onStep: (p: number, surface: Surface, creeping: boolean, wet: boolean) => void = () => {};
  dusk = 0;
  private readonly props = new THREE.Group();
  private items = new Map<number, ItemView>();
  private coins = new Map<number, { mesh: THREE.Mesh; t: number; spin: number }>();
  private puddles = new Map<number, THREE.Mesh>();
  private ghosts: { obj: THREE.Object3D; t: number; dur: number; swing: THREE.Object3D | null }[] = [];
  private doorOpen: number[] = [];
  private readonly inset = new THREE.PerspectiveCamera(22, 1.6, 1, 400);
  private width = 1;
  private height = 1;
  private readonly focus = new THREE.Vector3();
  private flash = 0;
  private pint: THREE.Object3D | null = null;
  /** Cuts away everything nearer the camera than the front of the house, while you are below ground. */
  private readonly cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1000);
  private cutZ = 30;
  /** True while the person playing is down in the cellar. */
  private below = false;
  private gloom = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private q: QualitySettings,
  ) {
    this.gfx = new Renderer(canvas, q, this.scene, this.cam.camera);
    this.set = buildSet();
    this.scene.add(this.set.group, this.sky.mesh, this.props);
    this.scene.fog = new THREE.FogExp2(0x000000, 0.006);
    this.lights = new Lighting(this.scene, this.set.reg, q);
    this.particles = new Particles(q.particles);
    this.scene.add(this.particles.points);
    this.doorOpen = this.set.reg.doors.map(() => 0.6);
    // Always one plane, parked out of the way when not wanted, so no shader is rebuilt mid-match.
    this.gfx.renderer.clippingPlanes = [this.cutPlane];
    import('three/examples/jsm/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => {
      const pm = new THREE.PMREMGenerator(this.gfx.renderer);
      this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.28;
      pm.dispose();
    });
  }

  /** Put a character rig in for a player (replacing whatever was there). */
  setCharacter(player: number, rig: CharacterRig) {
    const old = this.chars[player];
    if (old) {
      this.scene.remove(old.rig.root);
      disposeProp(old.bucket);
      // Anything else riding on the old model (something carried, the pint, an umbrella) comes off
      // first: the model frees everything under it when it goes, and these are not its to free.
      for (const iv of this.items.values()) if (iv.prop.root.parent === old.rig.hand) this.props.add(iv.prop.root);
      if (this.pint && this.pint.parent === old.rig.hand) rig.hand.add(this.pint);
      for (let i = this.ghosts.length - 1; i >= 0; i--) {
        if (this.ghosts[i].obj.parent !== old.rig.head) continue;
        disposeProp(this.ghosts[i].obj);
        this.ghosts.splice(i, 1);
      }
      old.rig.dispose();
    }
    const bucket = makeProp('bucket', this.set.mats).root;
    bucket.rotation.x = Math.PI;
    bucket.position.y = 0.13;
    bucket.visible = false;
    rig.head.add(bucket);
    this.scene.add(rig.root);
    this.chars[player] = {
      rig,
      state: old?.state ?? restState(),
      x: old?.x ?? 12,
      y: old?.y ?? 0,
      z: old?.z ?? LANES[player],
      yaw: old?.yaw ?? 0,
      speed: 0,
      stride: 0,
      // A model that finishes loading during an ending takes over the pose, not just the place.
      emote: old?.emote ?? 'none',
      emoteT: old?.emoteT ?? 0,
      emoteDur: old?.emoteDur ?? 0,
      bucket,
      bucketOn: false,
      staged: old?.staged ?? null,
      dripT: 0,
      headPos: new THREE.Vector3(),
    };
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.gfx.resize(w, h);
    this.cam.resize(w / h);
  }

  /** Start of a match: everything back where it was. */
  reset(w: World) {
    // Last match's props are freed, not just unhooked: the game behind the menu restarts for ever.
    for (const it of this.items.values()) disposeProp(it.prop.root);
    this.items.clear();
    for (const c of this.coins.values()) c.mesh.removeFromParent();
    this.coins.clear();
    for (const p of this.puddles.values()) disposeProp(p);
    this.puddles.clear();
    for (const g of this.ghosts) disposeProp(g.obj);
    this.ghosts = [];
    this.particles.clear();
    if (this.pint) disposeProp(this.pint);
    this.pint = null;
    for (const f of this.set.reg.rummage.values()) f(false);
    w.items.forEach((it, i) => {
      const prop = makeProp(it.kind, this.set.mats);
      this.props.add(prop.root);
      this.items.set(it.id, { prop, kind: it.kind, spawnX: ITEM_SPAWNS[i]?.x ?? it.x, lastState: '', hop: 0, hiddenUntil: 0 });
    });
    this.chars.forEach((c, i) => {
      const p = w.players[i];
      c.x = p.x;
      c.y = heightOf(p);
      c.z = LANES[i];
      c.yaw = 0;
      c.staged = null;
      c.emote = 'none';
      c.bucketOn = false;
      c.bucket.visible = false;
      c.state = restState();
    });
    this.shot = null;
    this.trapCam.on = false;
    this.follow(w, 0);
    this.cam.snap();
  }

  // ---- things the director asks for ---------------------------------------------------------

  emote(player: number, e: Emote, dur: number) {
    const c = this.chars[player];
    if (!c) return;
    c.emote = e;
    c.emoteT = 0;
    c.emoteDur = dur;
  }

  bucketOnHead(player: number, on: boolean) {
    const c = this.chars[player];
    if (!c) return;
    c.bucketOn = on;
    c.bucket.visible = on;
  }

  /** Hide the nearest loose item of a kind for a while (it is busy being on someone's head). */
  hideItemNear(w: World, kind: ItemKind, floor: Floor, x: number, seconds: number) {
    let best: ItemView | null = null;
    let bd = 2;
    for (const it of w.items) {
      if (it.kind !== kind || it.state !== 'floor' || it.floor !== floor) continue;
      const d = Math.abs(it.x - x);
      if (d < bd) {
        bd = d;
        best = this.items.get(it.id) ?? null;
      }
    }
    if (best) best.hiddenUntil = this.t + seconds;
  }

  rummaged(spot: string) {
    this.set.reg.rummage.get(spot)?.(true);
  }

  flashWhite(amount: number) {
    this.flash = Math.max(this.flash, amount);
  }

  /** The umbrella doing its one job, over a head, before it is binned. */
  umbrellaUp(player: number) {
    const c = this.chars[player];
    if (!c) return;
    const prop = makeProp('umbrella', this.set.mats);
    prop.parts.open.visible = true;
    prop.root.position.set(0, -0.55, 0);
    c.rig.head.add(prop.root);
    this.ghosts.push({ obj: prop.root, t: 0, dur: 1.1, swing: null });
  }

  /** The Nutcracker going off: leave the club swinging through for a moment. */
  swingClub(x: number, floor: Floor) {
    const prop = makeProp('nutcracker', this.set.mats);
    prop.parts.loose.visible = false;
    prop.parts.rigged.visible = true;
    prop.root.position.set(x, floor * STOREY, 2.15);
    this.props.add(prop.root);
    this.ghosts.push({ obj: prop.root, t: 0, dur: 2.6, swing: prop.parts.swing });
  }

  /** Where a player's head is on screen: x, y in 0…1 from the top left, and whether in view. */
  screenOf(player: number, out: { x: number; y: number; on: boolean }) {
    const c = this.chars[player];
    v.copy(c.headPos).project(this.cam.camera);
    out.x = v.x * 0.5 + 0.5;
    out.y = 0.5 - v.y * 0.5;
    out.on = out.x > 0.02 && out.x < 0.98 && out.y > 0.02 && out.y < 0.98;
    return out;
  }

  project(p: THREE.Vector3, out: { x: number; y: number }) {
    v.copy(p).project(this.cam.camera);
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (0.5 - v.y * 0.5) * this.height;
    return out;
  }

  headOf(player: number): THREE.Vector3 {
    return this.chars[player].headPos;
  }

  // ---- bursts -------------------------------------------------------------------------------

  splash(at: THREE.Vector3, wee: boolean) {
    const floor = Math.floor((at.y + 0.2) / STOREY) * STOREY + 0.02;
    this.particles.burst(at, { cell: CELL.drop, count: 46, color: wee ? 0xe8d23a : 0x9fd0ff, color2: wee ? 0xb8a020 : 0xffffff, size: [0.05, 0.13], life: [0.6, 1.2], speed: [1.2, 3.6], up: 0.9, gravity: 9, floor, bounce: 0.25, jitter: 0.3 });
    this.particles.burst(at, { cell: CELL.puff, count: 8, color: wee ? 0xd9d07a : 0xdfeeff, size: [0.3, 0.6], life: [0.4, 0.8], speed: [0.3, 1], up: 0.6, drag: 2, grow: 2, alpha: 0.5, jitter: 0.3 });
  }

  stars(at: THREE.Vector3, n = 10) {
    this.particles.burst(at, { cell: CELL.star, count: n, color: 0xffe23a, color2: 0xffffff, size: [0.1, 0.22], life: [0.5, 0.9], speed: [1.4, 3.2], up: 0.7, gravity: 5, drag: 1.2 });
    this.particles.burst(at, { cell: CELL.ring, count: 1, color: 0xffffff, size: [0.25, 0.25], life: [0.28, 0.28], speed: [0, 0], grow: 6, alpha: 0.9 });
  }

  dust(at: THREE.Vector3, n = 8) {
    this.particles.burst(at, { cell: CELL.puff, count: n, color: 0xd9cdb8, size: [0.2, 0.42], life: [0.5, 1], speed: [0.4, 1.3], up: 0.25, drag: 2.5, grow: 2.2, alpha: 0.45, jitter: 0.2 });
  }

  sparkle(at: THREE.Vector3, n = 8, color = 0xffe08a) {
    this.particles.burst(at, { cell: CELL.twinkle, count: n, color, color2: 0xffffff, size: [0.08, 0.2], life: [0.4, 0.9], speed: [0.4, 1.5], up: 1, gravity: -0.5, drag: 2, jitter: 0.25 });
  }

  coinSpray(at: THREE.Vector3, n: number) {
    const floor = Math.floor((at.y + 0.2) / STOREY) * STOREY + 0.03;
    this.particles.burst(at, { cell: CELL.dot, count: Math.min(24, n), color: 0xffd23a, color2: 0xe8e8f0, size: [0.07, 0.11], life: [0.7, 1.3], speed: [1.5, 3.4], up: 1.1, gravity: 10, floor, bounce: 0.5 });
  }

  // ---- per frame ----------------------------------------------------------------------------

  /** `dt` is game time (slowed by slow motion); `realDt` is wall-clock time. */
  update(w: World, alpha: number, dt: number, realDt: number) {
    this.t += dt;
    const reg = this.set.reg;

    this.dusk = clamp01(0.05 + 0.95 * (w.t / LAST_ORDERS));
    this.sky.setDusk(this.dusk);
    this.lights.setDusk(this.dusk);
    this.lights.setLightsOut(w.lightsOut > 0);
    (this.scene.fog as THREE.FogExp2).color.copy(this.sky.horizon);

    for (let i = 0; i < 2; i++) this.updateChar(w, i, alpha, dt);
    this.updateDoors(w, dt);
    this.updateItems(w, dt);
    this.updateCoins(w, dt);
    this.updateTraps(w);
    this.updateExtras(w, dt);
    for (const f of reg.animated) f(this.t, dt);

    // Ghosts: props that outlive their sim object for a beat.
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.t += dt;
      if (g.swing) {
        const k = clamp01(g.t / 0.16);
        // Whips through, then swings lazily to rest.
        g.swing.rotation.z = k < 1 ? lerp(1.25, -0.5, k * k) : -0.5 * Math.cos((g.t - 0.16) * 5) * Math.exp(-(g.t - 0.16) * 1.6);
      }
      if (g.t > g.dur) {
        disposeProp(g.obj);
        this.ghosts.splice(i, 1);
      }
    }

    // Below ground, the garden and street in front of the house are cut away, and the earth shows in section.
    const hp = w.players[this.human];
    this.below = !this.shot && !!hp && (hp.where === 'c' || (hp.where === 'd' && heightOf(hp) < -0.5));
    this.cutZ = damp(this.cutZ, this.below ? CUT_Z : 26, this.below ? 7 : 4, realDt);
    this.cutPlane.constant = this.cutZ > 25 ? 1000 : this.cutZ;
    this.gloom = damp(this.gloom, this.below ? 1 : 0, 4, realDt);
    this.lights.gloom = this.gloom * 0.28;

    this.follow(w, realDt);
    this.cam.update(realDt);
    this.sky.update(this.t, this.cam.camera);

    const me = this.chars[this.human];
    this.focus.set(this.cam.want.x, this.below ? -1 : 2, 0);
    const dark = this.lights.darkness;
    this.lights.update(this.t, dt, this.focus, (dark > 0.02 || this.gloom > 0.02) && me ? v.copy(me.headPos).setZ(me.z + 0.6) : null);

    // Particles: simulate, then add this frame's one-offs.
    const fov = THREE.MathUtils.degToRad(this.cam.camera.fov);
    this.particles.update(dt, (this.height * this.gfx.pixelRatio) / (2 * Math.tan(fov / 2)));
    this.statusFx(w, dt);
    this.particles.commit();

    const g = this.gfx.grade.uniforms;
    g.uTime.value = this.t;
    this.flash = damp(this.flash, 0, 9, realDt);
    g.uFlash.value = this.flash;
    // Lights out only blinds you inside the house.
    const mp = w.players[this.human];
    const indoors = mp.x > -0.2 && mp.x < 16.2;
    g.uDark.value = Math.max(dark * (indoors ? 1 : 0.25), this.gloom * 0.4);
    if (me) {
      v.copy(me.headPos).project(this.cam.camera);
      (g.uPool.value as THREE.Vector3).set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, 0.17);
    }
  }

  private updateChar(w: World, i: number, alpha: number, dt: number) {
    const c = this.chars[i];
    if (!c) return;
    const p = w.players[i];
    const s = c.state;
    let tx: number;
    let ty: number;
    let tz: number;
    let tyaw: number;

    if (c.staged) {
      tx = c.staged.x;
      ty = c.staged.y;
      tz = c.staged.z;
      tyaw = c.staged.yaw;
      c.x = tx;
      c.y = ty;
      c.z = tz;
      c.yaw = tyaw;
      s.speed = 0;
      s.action = null;
      s.stunKind = null;
      s.creeping = false;
      s.onStairs = false;
      s.riding = false;
      s.groggy = false;
    } else {
      const jump = Math.abs(p.x - p.prevX) > 0.4;
      const sx = jump ? p.x : lerp(p.prevX, p.x, alpha);
      const tumbling = p.stunKind === 'tumble' && p.stunTotal - p.stun < 1.0;
      if (tumbling) {
        // Down the whole flight, one step at a time, fast.
        const k = smoothstep(0, 1, (p.stunTotal - p.stun) / 1.0);
        tx = lerp(STAIR.x1, STAIR.x0 - 0.45, k);
        ty = clamp((tx - STAIR.x0) / (STAIR.x1 - STAIR.x0), 0, 1) * STOREY;
        tz = lerp(STAIR_Z, LANES[i], smoothstep(0.75, 1, k));
        c.x = tx;
        c.y = ty;
      } else {
        tx = sx;
        c.x = Math.abs(tx - c.x) > 0.3 ? damp(c.x, tx, 9, dt) : tx;
        tz = LANES[i];
        if (p.where === 's') {
          ty = clamp((c.x - STAIR.x0) / (STAIR.x1 - STAIR.x0), 0, 1) * STOREY;
          c.y = ty;
          tz = STAIR_Z;
        } else if (p.where === 'd') {
          ty = (clamp((c.x - CELLAR_STAIR.x0) / (CELLAR_STAIR.x1 - CELLAR_STAIR.x0), 0, 1) - 1) * STOREY;
          // Through the door under the stairs first, then down: no sinking into the hall floor on the way.
          if (c.z > STAIR_Z1 + 0.05 && ty > -1.2) ty = 0;
          c.y = damp(c.y, ty, 22, dt);
          tz = STAIR_Z;
        } else if (p.where === 'p') {
          // Up the pipe to the sill, then over it and down on to the bathroom floor.
          const k = clamp01(p.climb / PIPE.height);
          const over = smoothstep(0.8, 1, k);
          c.x = lerp(PIPE.x0, PIPE.x1, over);
          ty = Math.min(1, k / 0.8) * (STOREY + 0.8) - over * 0.8;
          c.y = damp(c.y, ty, 30, dt);
          tz = PIPE_Z;
        } else {
          // Stood up in the trolley, if that is where they are.
          ty = heightOf(p) + (p.riding ? 0.36 : 0);
          c.y = damp(c.y, ty, 18, dt);
        }
      }
      c.z = damp(c.z, tz, p.where === 'd' ? 16 : 9, dt);

      const a = p.action?.kind;
      if (a === 'search' || a === 'fill' || a === 'wash' || a === 'wee' || a === 'fuse' || a === 'drink' || a === 'answer' || a === 'stopcock') tyaw = Math.PI / 2;
      else tyaw = p.facing > 0 ? 0 : Math.PI;
      // Turn the short way round, through facing the camera.
      let d = tyaw - c.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) > Math.PI - 0.01) d = -Math.abs(d);
      c.yaw += d * Math.min(1, dt * 13);

      const speed = Math.abs(p.vx);
      c.speed = damp(c.speed, speed, 12, dt);
      s.speed = c.speed < 0.05 ? 0 : c.speed;
      s.creeping = p.creeping && p.stun <= 0;
      s.onStairs = linkOf(p) !== undefined;
      s.riding = p.riding;
      s.action = p.action ? p.action.kind : null;
      s.actionT = p.action ? clamp01(p.action.t / p.action.dur) : 0;
      s.stunKind = p.stun > 0 ? p.stunKind : null;
      s.stunT = p.stunTotal - p.stun;
      s.stunTotal = p.stunTotal;
      s.groggy = p.groggy > 0 && p.stun <= 0;
      s.carrying = p.held >= 0;
      s.wet = p.wet > 0;
      s.minging = p.minging;
      s.snapped = p.snapped > 0;

      // Footfalls.
      if (p.stun <= 0 && speed > 0.2 && !p.riding && p.where !== 'p') {
        c.stride += speed * dt;
        const len = p.creeping ? 0.55 : 0.95;
        if (c.stride > len) {
          c.stride -= len;
          const f = floorOf(p);
          this.onStep(i, surfaceAt(f ?? 0, p.x, f === null), p.creeping, p.wet > 0);
          if (p.wet > 0 && f !== null) {
            v.set(c.x, c.y + 0.03, c.z);
            this.particles.burst(v, { cell: CELL.dot, count: 2, color: 0x9fd0ff, size: [0.05, 0.08], life: [0.3, 0.5], speed: [0.3, 0.8], up: 1, gravity: 6 });
          } else if (!p.creeping && f !== null && speed > 3) {
            v.set(c.x - p.facing * 0.2, c.y + 0.05, c.z);
            this.particles.burst(v, { cell: CELL.puff, count: 1, color: 0xd9cdb8, size: [0.12, 0.2], life: [0.3, 0.5], speed: [0.1, 0.3], up: 0.4, drag: 3, grow: 2, alpha: 0.25 });
          }
        }
      }
      if (c.bucketOn && (p.stun <= 0.35 || p.stunKind !== 'bonk')) this.bucketOnHead(i, false);
    }

    if (c.emote !== 'none') {
      c.emoteT += dt;
      if (c.emoteT > c.emoteDur || (!c.staged && p.stun > 0)) c.emote = 'none';
    }
    s.emote = c.emote;
    s.emoteT = c.emoteT;
    s.bucketHead = c.bucketOn;

    c.rig.root.position.set(c.x, c.y, c.z);
    c.rig.root.rotation.y = c.yaw;
    c.rig.update(dt, s);
    c.rig.root.updateMatrixWorld(true);
    c.rig.head.getWorldPosition(c.headPos);
  }

  private updateDoors(w: World, dt: number) {
    const reg = this.set.reg;
    reg.doors.forEach((d, i) => {
      const def = DOORS.find((x) => x.id === d.id);
      if (!def) return;
      // Swings wide for whoever is coming through; sits nearly shut with a bucket on top.
      let near = 0;
      for (const p of w.players) {
        if (floorOf(p) !== def.floor) continue;
        near = Math.max(near, 1 - clamp01((Math.abs(p.x - def.x) - 0.5) / 1.1));
      }
      const trap = w.doorTrap(d.id);
      const rigged = trap?.kind === 'bucket';
      // An outside door stands further open with a bucket on it, so the bucket clears the brickwork.
      const thick = d.id === 'back' || d.id === 'front' || d.id === 'loo';
      const rest = rigged ? (thick ? 0.55 : 0.3) : 0.62;
      const target = lerp(rest, 1.5, rigged ? 0 : near);
      this.doorOpen[i] = damp(this.doorOpen[i], target, near > 0.5 ? 10 : 4, dt);
      d.leaf.rotation.y = d.side * this.doorOpen[i];
    });
  }

  private trapOf(w: World, itemId: number): Trap | undefined {
    return w.traps.find((t) => t.item === itemId);
  }

  private visibleTrap(t: Trap): boolean {
    return t.seen[this.human as 0 | 1] || t.owner === this.human || t.kind === 'glued' || t.kind === 'puddle' || t.kind === 'bin' || t.kind === 'slab' || t.kind === 'crate';
  }

  private updateItems(w: World, dt: number) {
    const reg = this.set.reg;
    for (const it of w.items) {
      const iv = this.items.get(it.id);
      if (!iv) continue;
      const g = iv.prop.root;
      const parts = iv.prop.parts;
      if (it.kind === 'bucket') setBucketFill(iv.prop, it.fill);
      const changed = iv.lastState !== it.state;
      if (changed) {
        if (it.state === 'floor' && iv.lastState !== '') iv.hop = 0.4;
        iv.lastState = it.state;
      }
      if (iv.hop > 0) iv.hop = Math.max(0, iv.hop - dt);
      if (parts.rolled) parts.rolled.visible = it.state !== 'trap';
      if (parts.flat) parts.flat.visible = it.state === 'trap';
      if (parts.loose) parts.loose.visible = it.state !== 'trap';
      if (parts.rigged) parts.rigged.visible = it.state === 'trap';
      if (parts.tube) parts.tube.visible = it.state !== 'trap';
      if (parts.coin) parts.coin.visible = it.state === 'trap';

      if (it.state === 'gone') {
        g.visible = false;
        continue;
      }
      if (it.state === 'held') {
        const c = this.chars[it.heldBy];
        g.visible = !!c && !c.staged;
        if (c && g.parent !== c.rig.hand) c.rig.hand.add(g);
        g.position.set(0, -iv.prop.grip, 0);
        g.rotation.set(0, 0, it.kind === 'carpet' ? Math.PI / 2 : 0);
        g.scale.setScalar(1);
        continue;
      }
      if (g.parent !== this.props) this.props.add(g);
      const fy = it.floor * STOREY;
      g.scale.setScalar(1);
      if (it.state === 'floor') {
        g.visible = this.t >= iv.hiddenUntil;
        const rest = it.x === iv.spawnX ? reg.rests.get(`${it.kind}@${it.x}`) : undefined;
        if (rest) {
          g.position.copy(rest.pos);
          g.rotation.copy(rest.rot);
        } else {
          const long = it.kind === 'broom' || it.kind === 'rake' || it.kind === 'umbrella' || it.kind === 'nutcracker';
          const hop = Math.sin((1 - iv.hop / 0.4) * Math.PI) * (iv.hop > 0 ? 0.25 : 0);
          g.position.set(it.x, fy + hop + (long ? 0.04 : 0.012), FLOOR_Z[it.kind] ?? 2.25 + ((it.id * 37) % 7) * 0.03);
          g.rotation.set(long ? -Math.PI / 2 : 0, ((it.id * 53) % 10) * 0.12 - 0.6, 0);
          if (long) g.position.z = 2.75;
        }
        continue;
      }
      // Laid as a trap.
      const t = this.trapOf(w, it.id);
      if (!t) {
        g.visible = false;
        continue;
      }
      g.visible = this.visibleTrap(t);
      // The trap's own floor: the item still remembers where it was last put down.
      const ty = t.floor * STOREY;
      switch (t.kind) {
        case 'bucket': {
          const d = reg.doors.find((x) => x.id === t.anchor);
          if (d) {
            // On the top edge of the leaf, wherever the door has swung to, leaning on the frame.
            g.position.set(0, DOOR_H - 0.03, 0.72);
            d.leaf.updateWorldMatrix(true, false);
            d.leaf.localToWorld(g.position);
          } else {
            g.position.set(t.x + 0.25, ty + DOOR_H - 0.03, 2.17);
          }
          g.rotation.set(0, 0, (d ? d.side : 1) * 0.14);
          break;
        }
        case 'broom':
          g.position.set(t.x, ty + 0.035, 2.72);
          g.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
          break;
        case 'carpet':
          g.position.set(t.x, ty + 0.012, 2.2);
          g.rotation.set(0, 0, 0);
          break;
        case 'nutcracker':
          g.position.set(t.x, ty, 2.15);
          g.rotation.set(0, 0, 0);
          if (parts.swing) parts.swing.rotation.z = 1.25 + Math.sin(this.t * 1.7) * 0.02;
          break;
        case 'mousetrap': {
          const sp = reg.spots.get(t.anchor);
          if (sp) g.position.set(sp.x + 0.12, sp.y + 0.02, sp.z + 0.1);
          g.rotation.set(0, 0.5, 0);
          g.scale.setScalar(1.6);
          break;
        }
        default:
          g.position.set(t.x, ty + 0.012, 2.25);
          g.rotation.set(0, 0.4, 0);
      }
    }
  }

  private updateCoins(w: World, dt: number) {
    const live = new Set<number>();
    for (const c of w.coins) {
      live.add(c.id);
      let cv = this.coins.get(c.id);
      if (!cv) {
        cv = { mesh: makeCoin(c.value, this.set.mats), t: 0, spin: ((c.id * 71) % 10) / 10 };
        if (c.x === POST_X && c.value === POST_VALUE && c.age < 1) {
          // It came through the letterbox: the coin is taped to a card from somebody's nan.
          const card = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.006, 0.17), this.set.mats.paint(0xf2efe6, 0.8));
          card.position.y = -0.008;
          cv.mesh.add(card);
        }
        this.props.add(cv.mesh);
        this.coins.set(c.id, cv);
      }
      cv.t += dt;
      // Lands with a couple of bounces and a wobble.
      const k = Math.min(1, cv.t / 0.7);
      const bounce = Math.abs(Math.sin(k * Math.PI * 2.5)) * (1 - k) * 0.35;
      cv.mesh.position.set(c.x, c.floor * STOREY + 0.012 + bounce, 2.05 + cv.spin * 0.6);
      cv.mesh.rotation.set((1 - k) * 6 * cv.spin, cv.spin * 6, (1 - k) * 4);
    }
    for (const [id, cv] of this.coins) {
      if (!live.has(id)) {
        cv.mesh.removeFromParent();
        this.coins.delete(id);
      }
    }
  }

  private updateTraps(w: World) {
    const reg = this.set.reg;
    const live = new Set<number>();
    let bin = w.binUsed;
    let crate = w.crateUsed;
    let slab = false;
    for (const t of w.traps) {
      if (t.kind === 'bin') bin = true;
      if (t.kind === 'crate') crate = true;
      if (t.kind === 'slab') slab = true;
      if (t.kind !== 'puddle') continue;
      live.add(t.id);
      let m = this.puddles.get(t.id);
      if (!m) {
        m = makePuddle(t.fill, this.set.mats);
        m.position.set(t.x, t.floor * STOREY + 0.014, 2.2);
        this.props.add(m);
        this.puddles.set(t.id, m);
      }
      const k = t.ttl > 0 ? clamp01(t.ttl / 3) : 1;
      m.scale.setScalar(0.4 + 0.6 * k);
    }
    for (const [id, m] of this.puddles) {
      if (!live.has(id)) {
        disposeProp(m);
        this.puddles.delete(id);
      }
    }
    reg.rummage.get('fixture:bin')?.(bin);
    reg.rummage.get('fixture:slab')?.(slab);
    reg.rummage.get('fixture:crate')?.(crate);
  }

  /** The loose things that are neither items nor traps: the phone, the cellar door, the stopcock, the trolley. */
  private updateExtras(w: World, dt: number) {
    const h = this.set.reg.handles;
    const phone = h.get('phone');
    if (phone) {
      // Two rings and a rest, like they used to.
      const ringing = w.phoneRing > 0 && (this.t * 0.8) % 1 < 0.6;
      const busy = w.players.some((p) => p.action?.kind === 'answer');
      phone.rotation.z = ringing && !busy ? Math.sin(this.t * 60) * 0.09 : 0;
      phone.position.y = 0.72 + (ringing && !busy ? Math.abs(Math.sin(this.t * 60)) * 0.012 : 0);
      phone.visible = !busy;
    }
    const door = h.get('cellarDoor');
    if (door) door.rotation.y = damp(door.rotation.y, w.players.some((p) => p.where === 'd') ? -1.45 : 0, 9, dt);
    const cock = h.get('stopcock');
    if (cock) cock.rotation.z = damp(cock.rotation.z, w.waterOff ? Math.PI * 1.5 : 0, 6, dt);
    const tr = h.get('trolley');
    if (tr) {
      const rider = w.players.find((p) => p.riding);
      const rc = rider ? this.chars[rider.id] : undefined;
      tr.position.x = rc ? rc.x : w.trolleyX;
      if (rider) {
        tr.position.z = LANES[rider.id];
        tr.position.y = Math.abs(Math.sin(this.t * 34)) * 0.012;
        tr.rotation.x = 0;
      } else if (w.trolleyUsed) {
        // It either ran out of road and stopped, or it met something and is lying on its side.
        const crashed = w.trolleyX < TROLLEY_END_X - 0.5;
        tr.rotation.x = damp(tr.rotation.x, crashed ? 1.5 : 0, 9, dt);
        tr.position.y = damp(tr.position.y, crashed ? 0.27 : 0, 9, dt);
        if (crashed) tr.position.x = w.trolleyX + 0.9;
      } else {
        tr.position.set(w.trolleyX, 0, 1.5);
        tr.rotation.x = 0;
      }
    }
  }

  private statusFx(w: World, dt: number) {
    const ps = this.particles;
    const reg = this.set.reg;
    const me = w.players[this.human];
    const mf = floorOf(me);

    for (let i = 0; i < 2; i++) {
      const c = this.chars[i];
      const p = w.players[i];
      if (!c || c.staged) continue;
      const h = c.headPos;
      // Seeing stars (or birds, if it was a proper one).
      if (p.stun > 0 && p.stunKind && p.stunTotal - p.stun > 0.25) {
        const birds = p.stunKind === 'face' || p.stunKind === 'nuts' || p.stunKind === 'tumble';
        const n = birds ? 3 : 4;
        for (let k = 0; k < n; k++) {
          const a = this.t * 4.2 + (k * Math.PI * 2) / n;
          ps.spot(h.x + Math.cos(a) * 0.3, h.y + 0.2 + Math.sin(a * 2) * 0.03, h.z + Math.sin(a) * 0.3, birds ? CELL.bird : CELL.star, birds ? 0.2 : 0.15, birds ? 0xffffff : 0xffe23a, 1, birds ? 0 : a);
        }
      } else if (p.groggy > 0) {
        for (let k = 0; k < 2; k++) {
          const a = this.t * 2.6 + k * Math.PI;
          ps.spot(h.x + Math.cos(a) * 0.26, h.y + 0.18, h.z + Math.sin(a) * 0.26, CELL.star, 0.11, 0xffe23a, 0.8, a);
        }
      }
      c.dripT -= dt;
      if (c.dripT <= 0) {
        c.dripT = 0.09;
        if (p.wet > 0) {
          v.set(c.x, c.y + 0.9 + ((this.t * 7.3) % 0.6), c.z);
          ps.burst(v, { cell: CELL.drop, count: 1, color: p.minging ? 0xe8d23a : 0x9fd0ff, size: [0.05, 0.08], life: [0.5, 0.7], speed: [0.1, 0.4], up: 0, gravity: 7, floor: c.y + 0.02, jitter: 0.35 });
        }
        if (p.minging && (this.t * 10) % 3 < 1) {
          v.set(c.x, c.y + 1.3, c.z);
          ps.burst(v, { cell: CELL.puff, count: 1, color: 0x8fbf3a, size: [0.22, 0.34], life: [1.1, 1.7], speed: [0.1, 0.3], up: 1.6, drag: 0.8, grow: 2.4, alpha: 0.42, jitter: 0.4 });
        }
      }
      if (p.minging) {
        for (let k = 0; k < 3; k++) {
          const a = this.t * (5 + k) + k * 2.1;
          ps.spot(h.x + Math.cos(a) * 0.38, h.y - 0.1 + Math.sin(a * 1.7 + k) * 0.25, h.z + Math.sin(a) * 0.38, CELL.fly, 0.075, 0xffffff);
        }
      }
    }

    // The phone, ringing: rings of sound coming off it, so it can be found from across the house.
    const phoneAt = reg.fixtures.get('phone');
    if (w.phoneRing > 0 && phoneAt) {
      for (let k = 0; k < 2; k++) {
        const ph = (this.t * 1.4 + k * 0.5) % 1;
        ps.spot(phoneAt.x, phoneAt.y + 0.05, phoneAt.z + 0.1, CELL.ring, 0.2 + ph * 0.9, 0xfff2b0, (1 - ph) * 0.8);
      }
    }
    // The place the voice on the phone told you about shines from wherever you are.
    const tip = w.tips[this.human as 0 | 1] ?? -1;
    if (tip >= 0 && !w.searched[tip]) {
      const pos = reg.spots.get(SPOTS[tip].id);
      if (pos) {
        const tw = 0.5 + 0.5 * Math.sin(this.t * 5);
        ps.spot(pos.x, pos.y + 0.2 + tw * 0.06, pos.z + 0.15, CELL.twinkle, 0.3 + tw * 0.14, 0xffd23a, 0.95, this.t * 1.5);
        ps.spot(pos.x, pos.y + 0.2, pos.z + 0.15, CELL.ring, 0.25 + ((this.t * 0.9) % 1) * 0.5, 0xffd23a, 0.6 * (1 - ((this.t * 0.9) % 1)));
      }
    }
    // A glint on places still worth searching, close to you.
    if (mf !== null && w.lightsOut <= 0) {
      for (let i = 0; i < SPOTS.length; i++) {
        const s = SPOTS[i];
        if (w.searched[i] || s.floor !== mf) continue;
        const d = Math.abs(s.x - me.x);
        if (d > 3.4) continue;
        const pos = reg.spots.get(s.id);
        if (!pos) continue;
        const tw = 0.5 + 0.5 * Math.sin(this.t * 3.1 + i * 1.9);
        ps.spot(pos.x, pos.y + 0.12 + tw * 0.05, pos.z + 0.15, CELL.twinkle, 0.1 + tw * 0.1, 0xffe9a0, (1 - d / 3.4) * (0.35 + 0.5 * tw), this.t * 0.8 + i);
      }
    }
    // The faintest tell on traps you have not spotted.
    for (const t of w.traps) {
      if (this.visibleTrap(t) || t.kind === 'mousetrap' || t.floor !== mf) continue;
      const ph = (this.t * 0.31 + t.id * 0.37) % 1;
      if (ph > 0.09) continue;
      const a = Math.sin((ph / 0.09) * Math.PI);
      const y = t.floor * STOREY + (t.kind === 'bucket' ? DOOR_H + 0.15 : t.kind === 'nutcracker' ? 0.2 : 0.06);
      ps.spot(t.x, y, 2.3, CELL.twinkle, 0.13, 0xffffff, a * 0.75, ph * 20);
    }
    // Loose change catches the light.
    for (const c of w.coins) {
      const ph = (this.t * 0.9 + c.id * 0.23) % 1;
      if (ph < 0.2) ps.spot(c.x, c.floor * STOREY + 0.1, 2.4, CELL.twinkle, 0.12, 0xfff2b0, Math.sin((ph / 0.2) * Math.PI) * 0.9, ph * 8);
    }
  }

  /** Aim the main camera. */
  private follow(w: World, dt: number) {
    const want = this.cam.want;
    if (this.shot) {
      want.x = this.shot.x;
      want.y = this.shot.y;
      want.height = this.shot.height;
      return;
    }
    const me = this.chars[this.human];
    const p = w.players[this.human];
    if (!me) return;
    if (this.overview) {
      want.x = clamp(me.x, 4, 22);
      want.y = this.below ? 1.5 : 3.1;
      want.height = this.below ? 12.5 : 11.5;
      return;
    }
    if (this.below) {
      // The cellar and the floor above it: what is coming down the steps matters more than the bedroom.
      want.x = clamp(me.x + (p.stun > 0 ? 0 : p.facing * 0.9), 7.5, 14.5);
      want.y = -0.5;
      want.height = 6.9;
      return;
    }
    const inHouse = me.x > -1.5 && me.x < 17.5;
    const look = p.stun > 0 ? 0 : p.facing * 0.9;
    want.x = clamp(me.x + look, GROUND_MIN + 4.4, GROUND_MAX - 3.6);
    if (inHouse) {
      // Both floors in frame: you need to see what the other one is up to.
      want.y = 2.75;
      want.height = 6.9;
    } else if (me.x >= PUB_DOOR_X - 4) {
      want.y = 2.35;
      want.height = 5.6;
    } else {
      want.y = 2.5;
      want.height = 6.3;
    }
    void dt;
  }

  render(dt: number) {
    this.gfx.render(dt);
    const tc = this.trapCam;
    if (!tc.on) return;
    const sub = tc.who >= 0 ? this.chars[tc.who] : undefined;
    if (sub) {
      const k = 1 - Math.exp(-Math.min(dt, 0.1) * 7);
      tc.x += (sub.x - tc.x) * k;
      tc.y += (sub.y - tc.y) * k;
    }
    // The inset: a plain second view straight to the screen, over the finished picture.
    const r = this.gfx.renderer;
    const w = Math.round(this.width * 0.27);
    const h = Math.round(w * 0.62);
    const x = this.width - w - 22;
    const yTop = 118;
    this.inset.aspect = w / h;
    const height = 3.6;
    const dist = height / (2 * Math.tan(THREE.MathUtils.degToRad(this.inset.fov) / 2));
    this.inset.position.set(tc.x, tc.y + 1.25 + dist * 0.07, 1.7 + dist);
    this.inset.lookAt(tc.x, tc.y + 1.25, 1.6);
    this.inset.updateProjectionMatrix();
    const autoClear = r.autoClear;
    const shadowUpdate = r.shadowMap.autoUpdate;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(null);
    r.setScissorTest(true);
    r.setViewport(x, this.height - yTop - h, w, h);
    r.setScissor(x, this.height - yTop - h, w, h);
    r.clear(true, true, false);
    r.render(this.scene, this.inset);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
    r.autoClear = autoClear;
    r.shadowMap.autoUpdate = shadowUpdate;
  }

  /** Where the trap-cam inset sits, in CSS pixels, so the HUD can frame it. */
  insetRect(): { x: number; y: number; w: number; h: number } {
    const w = Math.round(this.width * 0.27);
    return { x: this.width - w - 22, y: 118, w, h: Math.round(w * 0.62) };
  }

  /** Stand the two of them where an ending needs them. */
  stage(player: number, x: number, y: number, z: number, yaw: number, e: Emote) {
    const c = this.chars[player];
    if (!c) return;
    c.staged = { x, y, z, yaw };
    c.emote = e;
    c.emoteT = 0;
    c.emoteDur = 1e9;
    this.bucketOnHead(player, false);
  }

  /** The prize. */
  givePint(player: number) {
    const c = this.chars[player];
    if (!c) return;
    if (this.pint) disposeProp(this.pint);
    const m = this.set.mats;
    const g = new THREE.Group();
    const beer = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.038, 0.13, 14), m.glow(0xd99a2a, 0.35));
    beer.position.y = 0.065;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.047, 0.03, 14), m.paint(0xfff6e0, 0.9));
    head.position.y = 0.145;
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.041, 0.165, 14, 1, true), m.glass(0xe8f0f0, 0.3));
    glass.position.y = 0.083;
    g.add(beer, head, glass);
    g.position.y = -0.06;
    c.rig.hand.add(g);
    this.pint = g;
  }
}

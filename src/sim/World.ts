/**
 * The whole game, with nothing to look at. No Three.js, no DOM, no Math.random: given the same
 * seed and the same commands it always plays out the same way, which is what lets matches run in
 * tests today and on a server later.
 */
import { Rng } from '../core/rng';
import {
  ANCHORS,
  BAR_X,
  DOORS,
  FIXTURES,
  ITEM_NAMES,
  ITEM_SPAWNS,
  PUB_DOOR_X,
  SPOTS,
  STAIR,
  STOREY,
  floorMax,
  floorMin,
  type Fixture,
  type Floor,
  type ItemKind,
} from './House';

export const DT = 1 / 60;
/** Price of a pint, in pence. */
export const PINT = 580;
/** Loose change hidden each match, in pence. */
export const TOTAL_CHANGE = 950;
export const WARN_TIME = 270;
export const LAST_ORDERS = 300;
export const CLOSING_TIME = 330;

export const RUN_SPEED = 3.5;
export const CREEP_SPEED = 1.35;
export const STAIR_SPEED = 2.3;
const PUSH_SPEED = 5.2;
const PUSH_TIME = 0.28;
const SHOVE_COOLDOWN = 4;
const REACH = 0.65;
const GRACE_AFTER_STUN = 1.6;
/** Seconds of staggering about at half speed after getting back up. */
const GROGGY_TIME = 2.2;
const BLADDER_FILL_TIME = 55;
const LIGHTS_OUT_TIME = 15;
const FUSE_COOLDOWN = 45;

export type Where = 'g' | 'u' | 's';
export type Fill = 'empty' | 'water' | 'wee';
export type TrapKind = 'bucket' | 'broom' | 'carpet' | 'nutcracker' | 'mousetrap' | 'soap' | 'glued' | 'puddle' | 'bin' | 'slab';
/** What put a player on the floor; the view picks the pratfall from this. */
export type StunKind = 'bonk' | 'soaked' | 'weed' | 'face' | 'slip' | 'tumble' | 'nuts' | 'glued' | 'trip' | 'bounced';

export interface Cmd {
  /** -1 left … +1 right. */
  move: number;
  /** +1 up the stairs, -1 down. */
  vert: number;
  creep: boolean;
  /** Held: search, pick up, use a fixture, disarm. */
  interact: boolean;
  /** Held: set the thing you are carrying. */
  use: boolean;
  drop: boolean;
  shove: boolean;
}

export const idleCmd = (): Cmd => ({ move: 0, vert: 0, creep: false, interact: false, use: false, drop: false, shove: false });

export type ActionKind = 'pickup' | 'search' | 'disarm' | 'fill' | 'wee' | 'wash' | 'drink' | 'fuse' | 'arm' | 'set';

export interface Option {
  kind: ActionKind;
  button: 'interact' | 'use';
  /** What the HUD prompt says. */
  label: string;
  dur: number;
  /** Item id, spot index, trap id, fixture index or door index, depending on kind. */
  ref: number;
  /** For `set`: where the trap goes. */
  x: number;
  anchor: string;
}

export interface Action extends Option {
  t: number;
}

export interface Item {
  id: number;
  kind: ItemKind;
  x: number;
  floor: Floor;
  fill: Fill;
  state: 'floor' | 'held' | 'trap' | 'gone';
  heldBy: number;
}

export interface Trap {
  id: number;
  kind: TrapKind;
  /** -1 for hazards nobody set (puddles). */
  owner: number;
  x: number;
  floor: Floor;
  /** Door id, spot id or anchor id it is fixed to, or ''. */
  anchor: string;
  fill: Fill;
  /** Original object, returned to the floor when the trap goes off. -1 if none. */
  item: number;
  /** A broom and a rake are the same trap with a different look. */
  skin: ItemKind | '';
  /** Who can see it. */
  seen: [boolean, boolean];
  /** Whether it can catch each player yet (the setter is safe until they step away). */
  live: [boolean, boolean];
  /** Seconds left for hazards that fade (puddles); 0 = permanent. */
  ttl: number;
}

export interface FloorCoin {
  id: number;
  value: number;
  x: number;
  floor: Floor;
  age: number;
}

export interface Player {
  id: 0 | 1;
  x: number;
  prevX: number;
  where: Where;
  facing: 1 | -1;
  /** Signed speed this step, for the view. */
  vx: number;
  creeping: boolean;
  purse: number[];
  money: number;
  /** Item id, or -1. */
  held: number;
  /** Wearing the cricket box. */
  box: boolean;
  action: Action | null;
  stun: number;
  stunTotal: number;
  stunKind: StunKind | null;
  grace: number;
  /** Still seeing stars: slow on your feet. */
  groggy: number;
  wet: number;
  minging: boolean;
  /** Fingers caught in a mousetrap: no searching, no carrying. */
  snapped: number;
  bladder: number;
  shoveCd: number;
  push: number;
  pushDir: number;
  funded: boolean;
  /** A button must be let go before it starts another action. */
  latchInteract: boolean;
  latchUse: boolean;
}

export type Result = { winner: 0 | 1 } | { winner: null };

export type SimEvent =
  | { type: 'found'; p: number; spot: string; coins: number[]; total: number }
  | { type: 'coin'; p: number; value: number }
  | { type: 'pickup'; p: number; item: ItemKind }
  | { type: 'drop'; p: number; item: ItemKind }
  | { type: 'actionStart'; p: number; kind: ActionKind }
  | { type: 'set'; p: number; kind: TrapKind; fill: Fill; x: number; floor: Floor; anchor: string }
  | {
      type: 'sprung';
      victim: number;
      owner: number;
      kind: TrapKind;
      fill: Fill;
      stunKind: StunKind;
      /** Which object it was, where a trap has more than one look (broom or rake). */
      skin: ItemKind | '';
      x: number;
      floor: Floor;
      anchor: string;
      blocked: '' | 'umbrella' | 'box';
      stun: number;
      dropped: number;
      trapId: number;
    }
  | { type: 'snapped'; p: number; owner: number; spot: string }
  | { type: 'scatter'; p: number; total: number }
  | { type: 'disarm'; p: number; kind: TrapKind }
  | { type: 'spotted'; p: number; trap: number }
  | { type: 'shove'; p: number; target: number }
  | { type: 'filled'; p: number; fill: Fill }
  | { type: 'washed'; p: number }
  | { type: 'drank'; p: number }
  | { type: 'lights'; on: boolean; p: number }
  | { type: 'funded'; p: number }
  | { type: 'bounced'; p: number; reason: 'skint' | 'minging' }
  | { type: 'warning' }
  | { type: 'lastOrders' }
  | { type: 'over'; winner: number | null };

interface TrapStat {
  stun: number;
  drop: number;
  as: StunKind;
}

const BUCKET_STATS: Record<Fill, TrapStat> = {
  empty: { stun: 1.5, drop: 0.2, as: 'bonk' },
  water: { stun: 3, drop: 0.35, as: 'soaked' },
  wee: { stun: 4.5, drop: 0.4, as: 'weed' },
};

const TRAP_STATS: Record<Exclude<TrapKind, 'bucket' | 'mousetrap'>, TrapStat> = {
  broom: { stun: 2, drop: 0.25, as: 'face' },
  carpet: { stun: 2.5, drop: 0.3, as: 'slip' },
  nutcracker: { stun: 5, drop: 0.6, as: 'nuts' },
  soap: { stun: 1.2, drop: 0.15, as: 'slip' },
  glued: { stun: 2.5, drop: 0, as: 'glued' },
  puddle: { stun: 1.0, drop: 0.1, as: 'slip' },
  bin: { stun: 2, drop: 0.25, as: 'trip' },
  slab: { stun: 1.5, drop: 0.2, as: 'trip' },
};
const TUMBLE: TrapStat = { stun: 4, drop: 0.5, as: 'tumble' };
const SNAP_TIME = 6;

const SET_TIME: Partial<Record<ItemKind, number>> = {
  bucket: 1.2,
  broom: 0.8,
  rake: 0.8,
  carpet: 1.0,
  nutcracker: 4,
  mousetrap: 1.0,
  soap: 0.4,
  glue: 1.0,
};

/** Hidden change: adds up to TOTAL_CHANGE. */
const COIN_BAG: readonly number[] = [
  200, 100, 100, 100, 50, 50, 50, 50, 20, 20, 20, 20, 20, 20, 10, 10, 10, 10, 10, 10, 10, 10, 5, 5, 5, 5, 5, 5, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1,
  1, 1,
];

export const fmtMoney = (pence: number) => (pence >= 100 ? `£${(pence / 100).toFixed(2)}` : `${pence}p`);

/** Pockets full of shrapnel slow a run: up to 15% with a whole pint's worth. */
export function loadFactor(p: Player): number {
  const k = Math.min(1, p.money / PINT);
  return 1 - 0.15 * k * k;
}

export const floorOf = (p: Player): Floor | -1 => (p.where === 'g' ? 0 : p.where === 'u' ? 1 : -1);

/** Height above the ground floor, in metres. */
export function heightOf(p: Player): number {
  if (p.where === 'g') return 0;
  if (p.where === 'u') return STOREY;
  return ((p.x - STAIR.x0) / (STAIR.x1 - STAIR.x0)) * STOREY;
}

export class World {
  t = 0;
  readonly rng: Rng;
  readonly players: [Player, Player];
  items: Item[] = [];
  traps: Trap[] = [];
  coins: FloorCoin[] = [];
  /** Coins still hidden in each search spot, by SPOTS index. */
  stash: number[][] = [];
  searched: boolean[] = [];
  fridgeCans = 2;
  lightsOut = 0;
  lightsBy = -1;
  fuseCd = 0;
  binUsed = false;
  slabUsed = false;
  warned = false;
  called = false;
  result: Result | null = null;
  /** Filled during step(); the caller reads and clears it. */
  events: SimEvent[] = [];
  private nextId = 1;
  private tick = 0;

  constructor(seed = 1) {
    this.rng = new Rng(seed);
    // Both start on the sofa, in front of the telly, skint.
    // Who has which end of the sofa changes from match to match.
    const swap = this.rng.next() < 0.5;
    this.players = [this.makePlayer(0, swap ? 12.5 : 11.5, 'g'), this.makePlayer(1, swap ? 11.5 : 12.5, 'g')];
    this.seedItems();
    this.seedCoins();
  }

  private makePlayer(id: 0 | 1, x: number, where: Where): Player {
    return {
      id,
      x,
      prevX: x,
      where,
      facing: 1,
      vx: 0,
      creeping: false,
      purse: [],
      money: 0,
      held: -1,
      box: false,
      action: null,
      stun: 0,
      stunTotal: 0,
      stunKind: null,
      grace: 0,
      groggy: 0,
      wet: 0,
      minging: false,
      snapped: 0,
      bladder: 0.35,
      shoveCd: 0,
      push: 0,
      pushDir: 1,
      funded: false,
      latchInteract: false,
      latchUse: false,
    };
  }

  private seedItems() {
    for (const s of ITEM_SPAWNS) {
      this.items.push({ id: this.nextId++, kind: s.kind, x: s.x, floor: s.floor, fill: 'empty', state: 'floor', heldBy: -1 });
    }
  }

  private seedCoins() {
    this.stash = SPOTS.map(() => []);
    this.searched = SPOTS.map(() => false);
    const bag = [...COIN_BAG];
    // Fisher–Yates with the match seed.
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // A handful of small coins lie in plain sight; everything else is hidden.
    const loose: number[] = [];
    const hidden: number[] = [];
    for (const c of bag) (c <= 10 && loose.length < 7 ? loose : hidden).push(c);
    // About a quarter of the spots are empty every match.
    const live: number[] = [];
    SPOTS.forEach((_, i) => {
      if (this.rng.next() > 0.24) live.push(i);
    });
    while (live.length < 12) {
      const i = this.rng.int(0, SPOTS.length - 1);
      if (!live.includes(i)) live.push(i);
    }
    // Big coins first, each to the currently poorest spot, so no single sofa holds a whole pint.
    hidden.sort((a, b) => b - a);
    const totals = new Map<number, number>(live.map((i) => [i, 0]));
    for (const c of hidden) {
      let pick: number;
      if (c >= 50) {
        const sorted = [...live].sort((a, b) => totals.get(a)! - totals.get(b)!);
        pick = sorted[this.rng.int(0, Math.min(3, sorted.length - 1))];
      } else {
        pick = this.rng.pick(live);
      }
      this.stash[pick].push(c);
      totals.set(pick, totals.get(pick)! + c);
    }
    for (const c of loose) {
      const upstairs = this.rng.next() < 0.35;
      const floor: Floor = upstairs ? 1 : 0;
      const x = upstairs ? this.rng.range(0.8, 15.2) : this.rng.range(-12.5, 36);
      this.coins.push({ id: this.nextId++, value: c, x, floor, age: 10 });
    }
  }

  // -------------------------------------------------------------------------------------------
  // Copying a match: two machines playing the same one need to compare notes, and now and then
  // one of them needs to be handed the other's copy.
  // -------------------------------------------------------------------------------------------

  /** Everything that decides what happens next, as text. Events are not part of it. */
  snapshot(): string {
    return JSON.stringify(this, (key, value) => (key === 'events' ? undefined : value));
  }

  /**
   * Become the match a `snapshot()` was taken from. Throws if the text is not one, and then
   * nothing has changed. The text comes over a network, so only the match's own data fields
   * are taken from it, each only if it has the shape the field already has: never a method,
   * never `__proto__`, never a list where a number belongs.
   */
  restore(state: string) {
    const o = JSON.parse(state) as unknown;
    if (!isRecord(o)) throw new Error('not a saved match');
    const self = this as unknown as Record<string, unknown>;
    const keys = Object.keys(this).filter((k) => k !== 'rng' && k !== 'events');
    for (const k of Object.keys(o)) if (k !== 'rng' && !keys.includes(k)) throw new Error(`not a saved match: ${k}`);
    for (const k of keys) if (!sameShape(self[k], o[k])) throw new Error(`not a saved match: ${k}`);
    const rng = o.rng;
    if (!isRecord(rng) || typeof rng.s !== 'number' || !Number.isInteger(rng.s) || rng.s < 0 || rng.s > 0xffffffff) throw new Error('not a saved match: rng');
    const players = o.players as unknown[];
    if (players.length !== 2) throw new Error('not a saved match: players');
    players.forEach((p, i) => {
      if (!isRecord(p)) throw new Error('not a saved match: players');
      const mine = this.players[i] as unknown as Record<string, unknown>;
      for (const k of Object.keys(p)) if (!Object.hasOwn(mine, k)) throw new Error(`not a saved match: players.${k}`);
      for (const k of Object.keys(mine)) if (k !== 'action' && !sameShape(mine[k], p[k])) throw new Error(`not a saved match: players.${k}`);
      if (p.id !== i || (p.action !== null && !isRecord(p.action))) throw new Error('not a saved match: players');
    });
    for (const list of ['items', 'traps', 'coins', 'stash']) if (!(o[list] as unknown[]).every((e) => isRecord(e) || Array.isArray(e))) throw new Error(`not a saved match: ${list}`);
    // All checked: now take it.
    for (const k of keys) self[k] = o[k];
    this.rng.state = rng.s;
    this.events = [];
  }

  /** A fingerprint of `snapshot()`: two copies of a match that agree give the same number. */
  hash(): number {
    const text = this.snapshot();
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }

  // -------------------------------------------------------------------------------------------
  // Queries the view and the AI share with the rules
  // -------------------------------------------------------------------------------------------

  item(id: number): Item | undefined {
    return id < 0 ? undefined : this.items.find((i) => i.id === id);
  }

  heldItem(p: Player): Item | undefined {
    return this.item(p.held);
  }

  doorTrap(doorId: string): Trap | undefined {
    return this.traps.find((t) => t.anchor === doorId && (t.kind === 'bucket' || t.kind === 'nutcracker'));
  }

  spotTrap(spotId: string): Trap | undefined {
    return this.traps.find((t) => t.kind === 'mousetrap' && t.anchor === spotId);
  }

  /** What holding "interact" would do right now, or null. */
  interactOption(p: Player): Option | null {
    const f = floorOf(p);
    if (f < 0 || p.stun > 0 || p.push > 0) return null;
    const held = this.heldItem(p);

    // Whatever is nearest wins: a trap you can see, something lying about, or somewhere to rummage.
    // Your own traps count as further away, so they do not get in the way of a search next to them.
    let best: Option | null = null;
    let bestD = Infinity;
    for (const t of this.traps) {
      if (t.floor !== f || !t.seen[p.id] || t.kind === 'puddle') continue;
      const d = Math.abs(t.x - p.x);
      if (d > 0.85) continue;
      const score = d + (t.owner === p.id ? 0.6 : -0.3);
      if (score < bestD) {
        bestD = score;
        best = { kind: 'disarm', button: 'interact', label: t.owner === p.id ? `Take back the ${trapName(t)}` : `Disarm the ${trapName(t)}`, dur: t.owner === p.id ? 0.5 : 0.9, ref: t.id, x: t.x, anchor: t.anchor };
      }
    }
    if (p.snapped <= 0) {
      for (const it of this.items) {
        if (it.state !== 'floor' || it.floor !== f) continue;
        const d = Math.abs(it.x - p.x);
        if (d > REACH || d >= bestD) continue;
        if (it.kind === 'box' ? p.box : !!held) continue;
        bestD = d;
        const label = it.kind === 'box' ? 'Put on the cricket box' : `Pick up the ${itemLabel(it)}`;
        best = { kind: 'pickup', button: 'interact', label, dur: 0.18, ref: it.id, x: it.x, anchor: '' };
      }
      for (let i = 0; i < SPOTS.length; i++) {
        const s = SPOTS[i];
        if (this.searched[i] || s.floor !== f) continue;
        const d = Math.abs(s.x - p.x);
        if (d > REACH || d >= bestD) continue;
        bestD = d;
        const known = this.spotTrap(s.id)?.seen[p.id];
        best = { kind: 'search', button: 'interact', label: known ? `Search the ${s.name} (mousetrap in there)` : `Search the ${s.name}`, dur: s.time, ref: i, x: s.x, anchor: s.id };
      }
    }
    if (best) return best;

    // 4. A fixture.
    return this.fixtureOption(p, 'interact');
  }

  private fixtureOption(p: Player, button: 'interact' | 'use'): Option | null {
    const f = floorOf(p);
    const held = this.heldItem(p);
    for (let i = 0; i < FIXTURES.length; i++) {
      const fx = FIXTURES[i];
      if (fx.floor !== f || Math.abs(fx.x - p.x) > 0.75) continue;
      const mk = (kind: ActionKind, label: string, dur: number): Option => ({ kind, button, label, dur, ref: i, x: fx.x, anchor: fx.id });
      const emptyBucket = held?.kind === 'bucket' && held.fill === 'empty';
      switch (fx.kind) {
        case 'sink':
        case 'tap':
        case 'bath':
          // Stinking matters more than a bucket: the pub will not have you. (Space still fills it.)
          if (button === 'interact' && fx.kind !== 'sink' && p.minging) return mk('wash', `Wash off the stink (${fx.name})`, 2.5);
          if (emptyBucket) return mk('fill', `Fill the bucket at the ${fx.name}`, 1.5);
          if (button === 'interact' && fx.kind !== 'sink' && p.wet > 0) return mk('wash', `Rinse off (${fx.name})`, 2.5);
          break;
        case 'toilet':
          if (emptyBucket && p.bladder >= 1) return mk('wee', 'Wee in the bucket', 3);
          break;
        case 'fridge':
          if (button === 'interact' && this.fridgeCans > 0 && p.bladder < 1) return mk('drink', 'Neck the flat lager', 1.2);
          break;
        case 'fuse':
          if (button === 'interact' && this.fuseCd <= 0 && this.lightsOut <= 0) return mk('fuse', 'Flip the fuse', 0.8);
          break;
        case 'bin':
          if (button === 'interact' && !this.binUsed && !this.fixtureTrap(fx)) return mk('arm', 'Tip the wheelie bin across the path', 1.0);
          break;
        case 'slab':
          if (button === 'interact' && !this.slabUsed && !this.fixtureTrap(fx)) return mk('arm', 'Prop up the loose slab', 1.0);
          break;
      }
    }
    return null;
  }

  private fixtureTrap(fx: Fixture): Trap | undefined {
    return this.traps.find((t) => t.anchor === fx.id);
  }

  /** What holding "use" would do with the thing in hand, or null. */
  useOption(p: Player): Option | null {
    const f = floorOf(p);
    if (f < 0 || p.stun > 0 || p.push > 0) return null;
    const held = this.heldItem(p);
    if (!held) return null;
    const dur = SET_TIME[held.kind] ?? 1;
    const mk = (label: string, x: number, anchor: string, ref = held.id): Option => ({ kind: 'set', button: 'use', label, dur, ref, x, anchor });

    if (held.kind === 'bucket' || held.kind === 'nutcracker') {
      // The nearest free place wins: the banister is only a pace from the kitchen door.
      let best: Option | null = null;
      let bestD = Infinity;
      for (const d of DOORS) {
        const dist = Math.abs(d.x - p.x);
        if (!d.trappable || d.floor !== f || dist > 0.75 || dist >= bestD || this.doorTrap(d.id)) continue;
        bestD = dist;
        best = mk(held.kind === 'bucket' ? `Balance the ${itemLabel(held)} on the ${d.name}` : `Rig the Nutcracker on the ${d.name}`, d.x, d.id);
      }
      if (held.kind === 'nutcracker') {
        for (const a of ANCHORS) {
          const dist = Math.abs(a.x - p.x);
          if (a.floor !== f || dist > 0.8 || dist >= bestD || this.traps.some((t) => t.anchor === a.id)) continue;
          bestD = dist;
          best = mk(`Rig the Nutcracker on the ${a.name}`, a.x, a.id);
        }
        return best;
      }
      return best ?? this.fixtureOption(p, 'use');
    }

    if (held.kind === 'mousetrap') {
      for (let i = 0; i < SPOTS.length; i++) {
        const s = SPOTS[i];
        if (s.floor !== f || this.searched[i] || Math.abs(s.x - p.x) > REACH || this.spotTrap(s.id)) continue;
        return mk(`Hide the mousetrap in the ${s.name}`, s.x, s.id);
      }
      return null;
    }

    if (held.kind === 'broom' || held.kind === 'rake' || held.kind === 'carpet' || held.kind === 'soap' || held.kind === 'glue') {
      const fl = f as Floor;
      if (p.x < floorMin(fl) + 0.4 || p.x > Math.min(floorMax(fl) - 0.4, PUB_DOOR_X - 1)) return null;
      if (this.traps.some((t) => t.floor === f && t.kind !== 'mousetrap' && Math.abs(t.x - p.x) < 0.7)) return null;
      const verb: Record<string, string> = {
        broom: 'Lay the broom in wait',
        rake: 'Lay the rake in wait',
        carpet: f === 1 && Math.abs(p.x - STAIR.x1) <= 0.9 ? 'Lay the carpet at the top of the stairs' : 'Lay the carpet runner',
        soap: 'Drop the soap',
        glue: 'Glue a 50p to the floor',
      };
      return mk(verb[held.kind], p.x, '');
    }
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // Step
  // -------------------------------------------------------------------------------------------

  step(cmds: readonly [Cmd, Cmd]) {
    if (this.result) return;
    this.t += DT;
    if (this.lightsOut > 0) {
      this.lightsOut -= DT;
      if (this.lightsOut <= 0) {
        this.lightsOut = 0;
        this.events.push({ type: 'lights', on: true, p: this.lightsBy });
      }
    }
    if (this.fuseCd > 0) this.fuseCd -= DT;
    for (const c of this.coins) c.age += DT;
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];
      if (t.ttl > 0) {
        t.ttl -= DT;
        if (t.ttl <= 0) this.traps.splice(i, 1);
      }
    }

    // Take turns at going first, so neither player wins every photo finish for a coin.
    const first = this.tick++ & 1;
    this.stepPlayer(this.players[first], cmds[first]);
    this.stepPlayer(this.players[1 - first], cmds[1 - first]);

    if (!this.warned && this.t >= WARN_TIME) {
      this.warned = true;
      this.events.push({ type: 'warning' });
    }
    if (!this.called && this.t >= LAST_ORDERS) {
      this.called = true;
      this.events.push({ type: 'lastOrders' });
    }
    if (!this.result && this.t >= CLOSING_TIME) this.finish(null);
  }

  private finish(winner: 0 | 1 | null) {
    this.result = { winner };
    this.events.push({ type: 'over', winner });
  }

  private stepPlayer(p: Player, cmd: Cmd) {
    p.prevX = p.x;
    p.vx = 0;
    if (p.wet > 0) p.wet = Math.max(0, p.wet - DT);
    if (p.snapped > 0) p.snapped = Math.max(0, p.snapped - DT);
    if (p.shoveCd > 0) p.shoveCd -= DT;
    if (p.grace > 0) p.grace -= DT;
    if (p.groggy > 0) p.groggy -= DT;
    p.bladder = Math.min(1, p.bladder + DT / BLADDER_FILL_TIME);
    if (!cmd.interact) p.latchInteract = false;
    if (!cmd.use) p.latchUse = false;

    if (p.stun > 0) {
      p.stun -= DT;
      p.creeping = false;
      if (p.stun <= 0) {
        p.stun = 0;
        p.stunKind = null;
        p.grace = GRACE_AFTER_STUN;
        if (p.stunTotal >= 1.5) p.groggy = GROGGY_TIME;
      }
      return;
    }

    let forced = false;
    let mount = false;
    if (p.push > 0) {
      p.push -= DT;
      forced = true;
      p.creeping = false;
      this.move(p, p.pushDir * PUSH_SPEED * DT);
    } else {
      if (cmd.drop) this.drop(p);
      if (cmd.shove) this.shove(p);
      this.stepAction(p, cmd);
      if (!p.action) mount = this.stepMovement(p, cmd);
      else p.creeping = cmd.creep;
    }

    const f = floorOf(p);
    if (f >= 0) {
      if (p.creeping && !forced) this.lookForTraps(p, f as Floor);
      this.checkTraps(p, f as Floor, forced);
      if (p.stun <= 0) this.collectCoins(p, f as Floor);
    }
    // On to the stairs, unless something on the way to the first step put a stop to that.
    if (mount && p.stun <= 0 && f === floorOf(p)) {
      p.x = f === 0 ? STAIR.x0 + 0.02 : STAIR.x1 - 0.02;
      p.where = 's';
    }
    if (f === 0 && p.stun <= 0) this.checkPub(p);
  }

  /** Returns true if the player is stepping on to the stairs this step. */
  private stepMovement(p: Player, cmd: Cmd): boolean {
    p.creeping = cmd.creep;
    const m = Math.max(-1, Math.min(1, cmd.move));
    if (p.where === 's') {
      const dir = m !== 0 ? m : cmd.vert;
      if (dir !== 0) {
        p.facing = dir > 0 ? 1 : -1;
        this.move(p, dir * STAIR_SPEED * (cmd.creep ? 0.6 : 1) * DT);
      }
      return false;
    }
    // Step on to the stairs: up from the foot, down from the head. The last half pace to the
    // first step is still walked, so a tripwire at the banister or a carpet at the top catches
    // someone taking the stairs as surely as someone walking past them.
    if (cmd.vert > 0 && p.where === 'g' && Math.abs(p.x - STAIR.x0) < 0.6) {
      p.x = STAIR.x0;
      p.facing = 1;
      return true;
    }
    if (cmd.vert < 0 && p.where === 'u' && Math.abs(p.x - STAIR.x1) < 0.6) {
      p.x = STAIR.x1;
      p.facing = -1;
      return true;
    }
    if (m !== 0) {
      p.facing = m > 0 ? 1 : -1;
      this.move(p, m * (cmd.creep ? CREEP_SPEED : RUN_SPEED * loadFactor(p) * (p.groggy > 0 ? 0.55 : 1)) * DT);
    }
    return false;
  }

  private move(p: Player, dx: number) {
    const before = p.x;
    if (p.where === 's') {
      p.x += dx;
      if (p.x <= STAIR.x0) {
        p.x = STAIR.x0 - 0.05;
        p.where = 'g';
      } else if (p.x >= STAIR.x1) {
        p.x = STAIR.x1 + 0.05;
        p.where = 'u';
      }
    } else {
      const f: Floor = p.where === 'g' ? 0 : 1;
      p.x = Math.max(floorMin(f), Math.min(floorMax(f), p.x + dx));
    }
    p.vx = (p.x - before) / DT;
  }

  // ---- actions ------------------------------------------------------------------------------

  private stepAction(p: Player, cmd: Cmd) {
    if (p.action) {
      const a = p.action;
      const held = a.button === 'interact' ? cmd.interact : cmd.use;
      if (!held) {
        p.action = null;
        return;
      }
      a.t += DT;
      if (a.kind === 'search' && a.t >= 0.35) {
        const trap = this.spotTrap(a.anchor);
        if (trap && trap.live[p.id]) {
          this.snap(p, trap);
          return;
        }
      }
      if (a.t >= a.dur) {
        p.action = null;
        if (a.button === 'interact') p.latchInteract = true;
        else p.latchUse = true;
        this.complete(p, a);
      }
      return;
    }
    let opt: Option | null = null;
    if (cmd.interact && !p.latchInteract) opt = this.interactOption(p);
    if (!opt && cmd.use && !p.latchUse) opt = this.useOption(p);
    if (opt) {
      p.action = { ...opt, t: 0 };
      this.events.push({ type: 'actionStart', p: p.id, kind: opt.kind });
    }
  }

  private complete(p: Player, a: Action) {
    const f = floorOf(p) as Floor;
    switch (a.kind) {
      case 'pickup': {
        const it = this.item(a.ref);
        if (!it || it.state !== 'floor') return;
        if (it.kind === 'box') {
          if (p.box) return;
          p.box = true;
          it.state = 'gone';
        } else {
          if (p.held >= 0) return;
          it.state = 'held';
          it.heldBy = p.id;
          p.held = it.id;
        }
        this.events.push({ type: 'pickup', p: p.id, item: it.kind });
        return;
      }
      case 'search': {
        if (this.searched[a.ref]) return;
        this.searched[a.ref] = true;
        const coins = this.stash[a.ref];
        this.stash[a.ref] = [];
        let total = 0;
        for (const c of coins) total += c;
        this.events.push({ type: 'found', p: p.id, spot: SPOTS[a.ref].id, coins, total });
        for (const c of coins) this.give(p, c);
        return;
      }
      case 'disarm': {
        const i = this.traps.findIndex((t) => t.id === a.ref);
        if (i < 0) return;
        const t = this.traps[i];
        this.traps.splice(i, 1);
        this.events.push({ type: 'disarm', p: p.id, kind: t.kind });
        if (t.kind === 'bin') this.binUsed = true;
        if (t.kind === 'slab') this.slabUsed = true;
        const it = this.item(t.item);
        if (it && t.kind !== 'glued') {
          it.fill = t.fill;
          if (p.held < 0 && p.snapped <= 0) {
            it.state = 'held';
            it.heldBy = p.id;
            p.held = it.id;
          } else {
            it.state = 'floor';
            it.heldBy = -1;
            it.x = t.x;
            it.floor = t.floor;
          }
        } else if (it) {
          it.state = 'gone';
        }
        return;
      }
      case 'fill':
      case 'wee': {
        const it = this.heldItem(p);
        if (!it || it.kind !== 'bucket' || it.fill !== 'empty') return;
        if (a.kind === 'wee') {
          if (p.bladder < 1) return;
          p.bladder = 0;
          it.fill = 'wee';
        } else {
          it.fill = 'water';
        }
        this.events.push({ type: 'filled', p: p.id, fill: it.fill });
        return;
      }
      case 'wash':
        p.minging = false;
        p.wet = 0;
        this.events.push({ type: 'washed', p: p.id });
        return;
      case 'drink':
        if (this.fridgeCans <= 0) return;
        this.fridgeCans--;
        p.bladder = 1;
        this.events.push({ type: 'drank', p: p.id });
        return;
      case 'fuse':
        if (this.fuseCd > 0 || this.lightsOut > 0) return;
        this.lightsOut = LIGHTS_OUT_TIME;
        this.lightsBy = p.id;
        this.fuseCd = FUSE_COOLDOWN;
        this.events.push({ type: 'lights', on: false, p: p.id });
        return;
      case 'arm': {
        const fx = FIXTURES[a.ref];
        if (this.fixtureTrap(fx)) return;
        const kind: TrapKind = fx.kind === 'bin' ? 'bin' : 'slab';
        if ((kind === 'bin' && this.binUsed) || (kind === 'slab' && this.slabUsed)) return;
        this.addTrap(p, kind, fx.x, fx.floor, fx.id, 'empty', -1, '');
        return;
      }
      case 'set': {
        const it = this.heldItem(p);
        if (!it || it.id !== a.ref) return;
        // The world may have changed while the player was fiddling: check the spot is still free.
        const again = this.useOption(p);
        if (!again || again.kind !== 'set' || again.anchor !== a.anchor) return;
        const kind: TrapKind =
          it.kind === 'bucket' ? 'bucket' : it.kind === 'rake' || it.kind === 'broom' ? 'broom' : it.kind === 'glue' ? 'glued' : (it.kind as TrapKind);
        it.state = 'trap';
        it.heldBy = -1;
        p.held = -1;
        this.addTrap(p, kind, again.x, f, again.anchor, it.fill, it.id, it.kind);
        return;
      }
    }
  }

  private addTrap(p: Player, kind: TrapKind, x: number, floor: Floor, anchor: string, fill: Fill, item: number, skin: ItemKind | '') {
    const seen: [boolean, boolean] = [false, false];
    const live: [boolean, boolean] = [true, true];
    seen[p.id] = true;
    live[p.id] = false;
    this.traps.push({ id: this.nextId++, kind, owner: p.id, x, floor, anchor, fill, item, skin, seen, live, ttl: 0 });
    this.events.push({ type: 'set', p: p.id, kind, fill, x, floor, anchor });
  }

  private drop(p: Player) {
    const it = this.heldItem(p);
    const f = floorOf(p);
    if (!it || f < 0) return;
    it.state = 'floor';
    it.heldBy = -1;
    it.x = p.x;
    it.floor = f as Floor;
    p.held = -1;
    this.events.push({ type: 'drop', p: p.id, item: it.kind });
  }

  private shove(p: Player) {
    if (p.shoveCd > 0 || p.where === 's') return;
    const o = this.players[1 - p.id];
    if (o.where !== p.where || o.stun > 0 || o.grace > 0 || Math.abs(o.x - p.x) > 1.0) return;
    const dir = o.x === p.x ? p.facing : o.x > p.x ? 1 : -1;
    p.facing = dir;
    p.shoveCd = SHOVE_COOLDOWN;
    p.action = null;
    o.push = PUSH_TIME;
    o.pushDir = dir;
    o.action = null;
    this.events.push({ type: 'shove', p: p.id, target: o.id });
    // A good shove shakes one coin out of their pocket.
    if (o.purse.length > 0) this.scatter(o, 0.0001);
  }

  // ---- traps --------------------------------------------------------------------------------

  /** Creeping shows what is waiting nearby. In the dark you have to be almost on top of it. */
  private lookForTraps(p: Player, f: Floor) {
    const range = this.lightsOut > 0 && this.lightsBy !== p.id ? 0.9 : 2.6;
    for (const t of this.traps) {
      if (t.floor !== f || t.seen[p.id] || Math.abs(t.x - p.x) > range) continue;
      t.seen[p.id] = true;
      this.events.push({ type: 'spotted', p: p.id, trap: t.id });
    }
  }

  private checkTraps(p: Player, f: Floor, forced: boolean) {
    for (const t of this.traps) {
      if (t.floor !== f) continue;
      if (!t.live[p.id]) {
        // The one who set it is safe until they have stepped clear.
        if (Math.abs(p.x - t.x) > 1.2) t.live[p.id] = true;
        continue;
      }
      if (t.kind === 'mousetrap') continue;
      if (p.grace > 0 && !forced) continue;
      if (p.x === p.prevX) continue;
      const crossed = (p.prevX - t.x) * (p.x - t.x) <= 0;
      if (!crossed) continue;
      if (p.creeping && !forced) {
        if (!t.seen[p.id]) {
          t.seen[p.id] = true;
          this.events.push({ type: 'spotted', p: p.id, trap: t.id });
        }
        continue;
      }
      this.spring(t, p);
      return;
    }
    // Traps on the other floor still need their "setter has stepped away" flag kept up to date.
    for (const t of this.traps) if (t.floor !== f && !t.live[p.id]) t.live[p.id] = true;
  }

  private spring(t: Trap, p: Player) {
    let stat: TrapStat;
    let blocked: '' | 'umbrella' | 'box' = '';
    const held = this.heldItem(p);
    if (t.kind === 'bucket') {
      stat = BUCKET_STATS[t.fill];
      if (held?.kind === 'umbrella') {
        blocked = 'umbrella';
        held.state = 'gone';
        held.heldBy = -1;
        p.held = -1;
      }
    } else if (t.kind === 'carpet' && t.floor === 1 && Math.abs(t.x - STAIR.x1) <= 0.9) {
      stat = TUMBLE;
    } else if (t.kind === 'mousetrap') {
      return;
    } else {
      stat = TRAP_STATS[t.kind];
      if (t.kind === 'nutcracker' && p.box) {
        blocked = 'box';
        p.box = false;
      }
    }

    // What is left behind.
    const it = this.item(t.item);
    if (it) {
      if (t.kind === 'nutcracker' || t.kind === 'glued') {
        it.state = 'gone';
      } else {
        it.state = 'floor';
        it.heldBy = -1;
        it.fill = 'empty';
        it.floor = t.floor;
        const slide = t.kind === 'soap' ? this.rng.range(0.8, 1.6) * this.rng.sign() : t.kind === 'bucket' ? this.rng.range(0.5, 0.9) * this.rng.sign() : 0;
        it.x = Math.max(floorMin(t.floor) + 0.2, Math.min(floorMax(t.floor) - 0.2, t.x + slide));
      }
    }
    if (t.kind === 'bin') this.binUsed = true;
    if (t.kind === 'slab') this.slabUsed = true;
    if (t.kind !== 'puddle') this.traps.splice(this.traps.indexOf(t), 1);
    if (t.kind === 'bucket' && t.fill !== 'empty') {
      this.traps.push({ id: this.nextId++, kind: 'puddle', owner: -1, x: t.x, floor: t.floor, anchor: '', fill: t.fill, item: -1, skin: '', seen: [true, true], live: [true, true], ttl: 18 });
    }

    let dropped = 0;
    if (!blocked) {
      if (stat.as === 'tumble') {
        // All the way down, landing in a heap at the foot of the stairs.
        p.where = 'g';
        p.x = STAIR.x0 - 0.45;
      }
      if (t.kind === 'bucket' && t.fill !== 'empty') {
        p.wet = 20;
        if (t.fill === 'wee') p.minging = true;
      }
      dropped = this.knockDown(p, stat.as, stat.stun, stat.drop);
    } else {
      p.grace = 0.8;
    }
    this.events.push({
      type: 'sprung',
      victim: p.id,
      owner: t.owner,
      kind: t.kind,
      fill: t.fill,
      stunKind: stat.as,
      skin: t.skin,
      x: t.x,
      floor: t.floor,
      anchor: t.anchor,
      blocked,
      stun: blocked ? 0 : stat.stun,
      dropped,
      trapId: t.id,
    });
  }

  private snap(p: Player, t: Trap) {
    this.traps.splice(this.traps.indexOf(t), 1);
    const it = this.item(t.item);
    if (it) it.state = 'gone';
    p.action = null;
    p.latchInteract = true;
    p.snapped = SNAP_TIME;
    this.dropHeld(p);
    this.events.push({ type: 'snapped', p: p.id, owner: t.owner, spot: t.anchor });
  }

  /** Stun a player, make them drop what they carry and scatter a share of their change. */
  private knockDown(p: Player, kind: StunKind, stun: number, dropFrac: number): number {
    p.action = null;
    p.push = 0;
    p.stun = stun;
    p.stunTotal = stun;
    p.stunKind = kind;
    this.dropHeld(p);
    return dropFrac > 0 ? this.scatter(p, dropFrac) : 0;
  }

  private dropHeld(p: Player) {
    const it = this.heldItem(p);
    if (!it) return;
    const f: Floor = p.where === 'u' ? 1 : 0;
    it.state = 'floor';
    it.heldBy = -1;
    it.floor = f;
    it.x = Math.max(floorMin(f) + 0.2, Math.min(floorMax(f) - 0.2, p.x + this.rng.range(-0.7, 0.7)));
    p.held = -1;
  }

  private scatter(p: Player, frac: number): number {
    if (p.purse.length === 0) return 0;
    const target = p.money * frac;
    const f: Floor = p.where === 'u' ? 1 : 0;
    let total = 0;
    // Shake coins out at random until enough has gone (always at least one).
    while (p.purse.length > 0 && (total === 0 || total < target)) {
      const i = Math.floor(this.rng.next() * p.purse.length);
      const value = p.purse[i];
      if (total > 0 && total + value > target * 1.5) break;
      p.purse.splice(i, 1);
      total += value;
      const x = Math.max(floorMin(f) + 0.3, Math.min(Math.min(floorMax(f) - 0.3, PUB_DOOR_X - 0.6), p.x + this.rng.range(0.7, 2.6) * this.rng.sign()));
      this.coins.push({ id: this.nextId++, value, x, floor: f, age: 0 });
    }
    p.money -= total;
    // No longer good for a pint: the next time they are, everyone hears about it again.
    if (p.money < PINT) p.funded = false;
    this.events.push({ type: 'scatter', p: p.id, total });
    return total;
  }

  // ---- money --------------------------------------------------------------------------------

  private give(p: Player, value: number) {
    p.purse.push(value);
    p.money += value;
    if (!p.funded && p.money >= PINT) {
      p.funded = true;
      this.events.push({ type: 'funded', p: p.id });
    }
  }

  private collectCoins(p: Player, f: Floor) {
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      if (c.floor !== f || c.age < 0.75 || Math.abs(c.x - p.x) > 0.5) continue;
      this.coins.splice(i, 1);
      this.events.push({ type: 'coin', p: p.id, value: c.value });
      this.give(p, c.value);
    }
  }

  private checkPub(p: Player) {
    if (p.x < PUB_DOOR_X) return;
    const ok = p.money >= PINT && !p.minging;
    if (!ok) {
      // The landlord is having none of it.
      p.x = PUB_DOOR_X - 1.1;
      p.action = null;
      p.push = 0;
      p.stun = 1.4;
      p.stunTotal = 1.4;
      p.stunKind = 'bounced';
      this.events.push({ type: 'bounced', p: p.id, reason: p.minging ? 'minging' : 'skint' });
      return;
    }
    if (p.x >= BAR_X) this.finish(p.id);
  }
}

export function trapName(t: Trap): string {
  switch (t.kind) {
    case 'bucket':
      return t.fill === 'empty' ? 'bucket' : t.fill === 'water' ? 'bucket of water' : 'bucket of wee';
    case 'broom':
      return t.skin === 'rake' ? 'rake' : 'broom';
    case 'carpet':
      return 'carpet runner';
    case 'nutcracker':
      return 'Nutcracker';
    case 'mousetrap':
      return 'mousetrap';
    case 'soap':
      return 'soap';
    case 'glued':
      return 'glued 50p';
    case 'puddle':
      return 'puddle';
    case 'bin':
      return 'wheelie bin';
    case 'slab':
      return 'loose slab';
  }
}

export function itemLabel(it: Item): string {
  if (it.kind === 'bucket') return it.fill === 'empty' ? 'bucket' : it.fill === 'water' ? 'bucket of water' : 'bucket of wee';
  return ITEM_NAMES[it.kind];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Whether a value from a saved match can stand in for the current one: the same kind of thing
 * (number, text, true/false, list, object). A field that may be empty (null) can be either.
 */
function sameShape(now: unknown, then: unknown): boolean {
  // Fields that may be empty (the result, an action, how someone was knocked over) hold either
  // null or an object or a word, never a number, a list or true/false.
  if (now === null || then === null) {
    const other = now === null ? then : now;
    return other === null || isRecord(other) || typeof other === 'string';
  }
  if (Array.isArray(now)) return Array.isArray(then);
  if (isRecord(now)) return isRecord(then);
  if (typeof now === 'number') return typeof then === 'number' && Number.isFinite(then);
  return typeof now === typeof then;
}

/**
 * The computer housemate. It looks at the world, picks one thing to do, and plays it through the
 * same commands a person has, so it cannot do anything a person cannot. It only knows about a
 * trap if the rules have shown it one (by creeping) or if it watched you set it.
 */
import { Rng } from '../core/rng';
import { ANCHORS, BAR_X, DOORS, FIXTURES, SPOTS, STAIR, type Floor } from './House';
import { PINT, floorOf, idleCmd, type Cmd, type Item, type Player, type SimEvent, type Trap, type World } from './World';

export type Difficulty = 'daft' | 'crafty' | 'git';

interface Profile {
  /** Walking pace, as a share of full speed. */
  pace: number;
  /** Seconds of standing about after finishing something. */
  dither: [number, number];
  /** Chance of creeping through any given doorway, just in case. */
  paranoia: number;
  /** Chance of clocking a trap being set when it happens in view. */
  notice: number;
  /** How much it would rather be laying traps than looking for change. */
  keen: number;
  /** Chance of filling a bucket before setting it, and of weeing in it. */
  fill: number;
  wee: number;
  disarms: boolean;
  shoves: boolean;
  fuse: boolean;
}

const PROFILES: Record<Difficulty, Profile> = {
  daft: { pace: 0.74, dither: [2.2, 4.6], paranoia: 0.04, notice: 0.15, keen: 0.45, fill: 0.15, wee: 0, disarms: false, shoves: false, fuse: false },
  crafty: { pace: 0.92, dither: [0.9, 2.0], paranoia: 0.18, notice: 0.55, keen: 0.8, fill: 0.6, wee: 0.4, disarms: true, shoves: true, fuse: false },
  git: { pace: 1, dither: [0.5, 1.3], paranoia: 0.34, notice: 0.85, keen: 0.85, fill: 0.85, wee: 0.8, disarms: true, shoves: true, fuse: true },
};

type Goal =
  | { kind: 'pub' }
  | { kind: 'coin'; id: number }
  | { kind: 'search'; spot: number }
  | { kind: 'fetch'; item: number }
  | { kind: 'place'; item: number; floor: Floor; x: number }
  | { kind: 'fill'; item: number; fixture: number }
  | { kind: 'wash'; fixture: number }
  | { kind: 'fuse' }
  | { kind: 'hunt' };

/** Good places to leave something on the floor, by floor. */
const CHOKE: Record<Floor, readonly number[]> = {
  0: [-2.8, 4.0, 8.9, 11.4, 17.3, 24],
  1: [4.6, 7.0, 11.6],
};

const STAIR_COST = (STAIR.x1 - STAIR.x0) * 1.5;

export function pathDist(af: Floor, ax: number, bf: Floor, bx: number): number {
  if (af === bf) return Math.abs(ax - bx);
  const aEnd = af === 0 ? STAIR.x0 : STAIR.x1;
  const bEnd = bf === 0 ? STAIR.x0 : STAIR.x1;
  return Math.abs(ax - aEnd) + STAIR_COST + Math.abs(bx - bEnd);
}

export class Ai {
  private rng: Rng;
  private prof: Profile;
  private goal: Goal | null = null;
  private thinkT = 0;
  private pause = 0;
  /** Seconds on the current goal, to give up on one that is not working. */
  private goalAge = 0;
  private banned = new Map<string, number>();
  /** Places it thinks you have rigged. */
  private suspects: { floor: Floor; x: number }[] = [];
  private badSpots = new Set<string>();
  private doorMood = new Map<string, boolean>();
  private wantFill: 'no' | 'water' | 'wee' = 'no';
  private fillFor = -1;

  constructor(
    readonly id: 0 | 1,
    readonly difficulty: Difficulty,
    seed: number,
  ) {
    this.rng = new Rng(seed * 7919 + id * 104729 + 17);
    this.prof = PROFILES[difficulty];
  }

  /** Call after every step with that step's events. */
  observe(w: World, events: readonly SimEvent[]) {
    const me = w.players[this.id];
    for (const e of events) {
      if (e.type === 'set' && e.p !== this.id) {
        const f = floorOf(me);
        const inView = w.lightsOut <= 0 && f === e.floor && Math.abs(me.x - e.x) < 8;
        if (inView && this.rng.next() < this.prof.notice) {
          if (e.kind === 'mousetrap') this.badSpots.add(e.anchor);
          else this.suspects.push({ floor: e.floor, x: e.x });
        }
      } else if (e.type === 'sprung' || e.type === 'disarm') {
        // Whatever was there has gone off or been cleared: forget suspicions nobody can confirm.
        if (e.type === 'sprung') this.suspects = this.suspects.filter((s) => !(s.floor === e.floor && Math.abs(s.x - e.x) < 0.5));
      } else if (e.type === 'snapped') {
        this.badSpots.delete(e.spot);
      }
    }
  }

  update(w: World): Cmd {
    const cmd = idleCmd();
    const me = w.players[this.id];
    const you = w.players[1 - this.id];
    if (w.result) return cmd;
    if (me.stun > 0 || me.push > 0) {
      this.goal = null;
      this.pause = 0.25;
      return cmd;
    }
    for (const [k, v] of this.banned) if (w.t > v) this.banned.delete(k);

    if (this.pause > 0) {
      this.pause -= 1 / 60;
      return cmd;
    }

    this.thinkT -= 1 / 60;
    this.goalAge += 1 / 60;
    if (this.goal && this.done(w, me, this.goal)) {
      this.goal = null;
      this.pause = this.rng.range(this.prof.dither[0], this.prof.dither[1]);
      return cmd;
    }
    if (this.goal && this.goalAge > 10) {
      this.banned.set(goalKey(this.goal), w.t + 12);
      this.goal = null;
    }
    // Do not change your mind halfway through rummaging or rigging.
    if (!me.action && (!this.goal || this.thinkT <= 0)) {
      const next = this.choose(w, me, you);
      if (!this.goal || goalKey(next) !== goalKey(this.goal)) this.goalAge = 0;
      this.goal = next;
      this.thinkT = 0.5;
    }
    const g = this.goal;
    if (!g) return cmd;

    // A shove, when you are standing next to something nasty.
    if (this.prof.shoves && me.shoveCd <= 0 && me.where === you.where && me.where !== 's' && Math.abs(you.x - me.x) < 0.95 && you.stun <= 0 && you.grace <= 0) {
      const dir = you.x >= me.x ? 1 : -1;
      const f = floorOf(me) as Floor;
      const trapBeyond = w.traps.some((t) => t.floor === f && t.seen[this.id] && t.kind !== 'mousetrap' && (t.x - you.x) * dir > 0 && Math.abs(t.x - you.x) < 1.5);
      if (trapBeyond || (g.kind === 'hunt' && you.money > 0)) cmd.shove = true;
    } else if (g.kind === 'hunt' && me.shoveCd <= 0 && me.where === you.where && me.where !== 's' && Math.abs(you.x - me.x) < 0.95 && you.money > 0 && you.stun <= 0 && you.grace <= 0) {
      // Even the daft one will scrap for it once there is nothing left to find.
      cmd.shove = true;
    }

    const target = this.targetOf(w, me, you, g);
    if (!target) {
      this.goal = null;
      return cmd;
    }
    const arrived = this.walk(w, me, cmd, target.floor, target.x, g.kind === 'pub' ? 0.05 : 0.22);
    if (arrived) {
      switch (g.kind) {
        case 'search': {
          const o = w.interactOption(me);
          if (o && o.kind === 'search' && o.ref === g.spot) cmd.interact = true;
          else if (!me.action && me.snapped <= 0 && this.goalAge > 2) this.giveUp(w, g);
          break;
        }
        case 'fetch': {
          const o = w.interactOption(me);
          if (o && o.kind === 'pickup' && o.ref === g.item) cmd.interact = true;
          else if (!me.action && me.snapped <= 0 && this.goalAge > 2) this.giveUp(w, g);
          break;
        }
        case 'place':
        case 'fill': {
          const o = w.useOption(me);
          const want = g.kind === 'place' ? 'set' : null;
          if (o && (want ? o.kind === want : o.kind === 'fill' || o.kind === 'wee')) cmd.use = true;
          else if (!me.action && this.goalAge > 2) this.giveUp(w, g);
          break;
        }
        case 'wash':
        case 'fuse': {
          const o = w.interactOption(me);
          if (o && o.kind === g.kind) cmd.interact = true;
          else if (!me.action && this.goalAge > 2) this.giveUp(w, g);
          break;
        }
        default:
          break;
      }
    }
    return cmd;
  }

  private giveUp(w: World, g: Goal) {
    this.banned.set(goalKey(g), w.t + 12);
    this.goal = null;
  }

  // -------------------------------------------------------------------------------------------

  private done(w: World, me: Player, g: Goal): boolean {
    switch (g.kind) {
      case 'pub':
        return me.money < PINT || me.minging;
      case 'coin':
        return !w.coins.some((c) => c.id === g.id);
      case 'search':
        return w.searched[g.spot];
      case 'fetch': {
        const it = w.item(g.item);
        return !it || it.state !== 'floor' || (it.kind === 'box' && me.box);
      }
      case 'place':
        return me.held !== g.item;
      case 'fill': {
        const it = w.item(g.item);
        return me.held !== g.item || !it || it.fill !== 'empty';
      }
      case 'wash':
        return !me.minging;
      case 'fuse':
        return w.lightsOut > 0 || w.fuseCd > 0;
      case 'hunt':
        return false;
    }
  }

  private choose(w: World, me: Player, you: Player): Goal {
    const f: Floor = me.where === 'u' ? 1 : me.where === 'g' ? 0 : this.goal && 'floor' in this.goal ? this.goal.floor : 0;
    const dist = (bf: Floor, bx: number) => pathDist(f, me.x, bf, bx);
    const P = this.prof;
    let best: Goal = { kind: 'hunt' };
    let bestScore = 1;
    const consider = (g: Goal, score: number) => {
      if (this.banned.has(goalKey(g))) return;
      if (score > bestScore) {
        bestScore = score;
        best = g;
      }
    };

    if (me.money >= PINT && !me.minging) return { kind: 'pub' };

    if (me.minging) {
      const bath = FIXTURES.findIndex((x) => x.id === 'bath');
      const tap = FIXTURES.findIndex((x) => x.id === 'tap');
      const pick = dist(1, FIXTURES[bath].x) < dist(0, FIXTURES[tap].x) ? bath : tap;
      consider({ kind: 'wash', fixture: pick }, me.money >= PINT * 0.75 ? 500 : 24);
    }

    for (const c of w.coins) {
      const d = dist(c.floor, c.x);
      if (d > 14) continue;
      consider({ kind: 'coin', id: c.id }, 42 + c.value * 0.12 - d * 3);
    }

    if (me.snapped <= 0) {
      for (let i = 0; i < SPOTS.length; i++) {
        const s = SPOTS[i];
        // Not the one I saw you rig, and not the one I rigged myself.
        if (w.searched[i] || this.badSpots.has(s.id) || w.spotTrap(s.id)?.seen[this.id]) continue;
        // No point both of us having our hands down the same sofa.
        if (you.where !== 's' && (you.where === 'u' ? 1 : 0) === s.floor && Math.abs(you.x - s.x) < 1.2 && Math.abs(you.x - s.x) <= dist(s.floor, s.x)) continue;
        consider({ kind: 'search', spot: i }, 30 - dist(s.floor, s.x) * 1.4 + this.jitter(i, w, 5));
      }
    }

    const held = w.heldItem(me);
    let filling = false;
    if (held) {
      if (held.kind === 'umbrella') {
        // Not a trap: just carry it until something better turns up.
      } else if (held.kind === 'bucket' && held.fill === 'empty' && this.fillPlan(w, me, held) !== 'no') {
        const how = this.wantFill;
        const options = FIXTURES.map((x, i) => ({ x, i })).filter(({ x }) => (how === 'wee' ? x.kind === 'toilet' : x.kind === 'sink' || x.kind === 'tap' || x.kind === 'bath'));
        let pick = -1;
        let pd = 9;
        for (const o of options) {
          const d = dist(o.x.floor, o.x.x);
          if (d < pd) {
            pd = d;
            pick = o.i;
          }
        }
        if (pick >= 0) {
          filling = true;
          consider({ kind: 'fill', item: held.id, fixture: pick }, 46 * P.keen - pd);
        } else this.wantFill = 'no';
      }
      if (!filling && held.kind !== 'umbrella') {
        const where = this.placement(w, me, you, held, f);
        if (where) consider({ kind: 'place', item: held.id, floor: where.floor, x: where.x }, 44 * P.keen - dist(where.floor, where.x) * 0.8);
      }
    } else if (me.snapped <= 0) {
      for (const it of w.items) {
        if (it.state !== 'floor' || it.kind === 'umbrella') continue;
        const d = dist(it.floor, it.x);
        if (it.kind === 'box') {
          if (!me.box && d < 2.5 && P.keen >= 1) consider({ kind: 'fetch', item: it.id }, 34 - d);
          continue;
        }
        if (d > 4.5) continue;
        consider({ kind: 'fetch', item: it.id }, (31 - d * 2.5) * P.keen);
      }
    }

    // You have the money and I do not: get after you.
    if (P.shoves && you.money >= PINT && me.money < PINT) consider({ kind: 'hunt' }, 60);

    if (P.fuse && w.fuseCd <= 0 && w.lightsOut <= 0 && you.money > me.money) {
      const fx = FIXTURES.find((x) => x.kind === 'fuse')!;
      const d = dist(fx.floor, fx.x);
      if (d < 5) consider({ kind: 'fuse' }, 33 - d * 2);
    }
    return best;
  }

  /** Stable per-thing randomness, so the choice does not flicker between two equal spots. */
  private jitter(i: number, w: World, amount: number): number {
    const h = Math.sin((i + 1) * 12.9898 + this.id * 78.233 + Math.floor(w.t / 20) * 3.17) * 43758.5453;
    return (h - Math.floor(h)) * amount;
  }

  private fillPlan(w: World, me: Player, bucket: Item): 'no' | 'water' | 'wee' {
    if (this.fillFor !== bucket.id) {
      this.fillFor = bucket.id;
      const r = this.rng.next();
      this.wantFill = r < this.prof.wee && me.bladder >= 0.75 ? 'wee' : r < this.prof.fill ? 'water' : 'no';
    }
    if (this.wantFill === 'wee' && me.bladder < 1 && w.t > 0) {
      // Not bursting yet: settle for water rather than standing about.
      if (me.bladder < 0.9) this.wantFill = 'water';
    }
    return this.wantFill;
  }

  /** Where to put the thing in hand. */
  private placement(w: World, me: Player, you: Player, held: Item, f: Floor): { floor: Floor; x: number } | null {
    const yf: Floor = you.where === 'u' ? 1 : 0;
    const far = (fl: Floor, x: number) => fl !== yf || Math.abs(x - you.x) > 2.6;
    const dist = (bf: Floor, bx: number) => pathDist(f, me.x, bf, bx);
    const urgent = you.money >= PINT * 0.6;

    if (held.kind === 'bucket' || held.kind === 'nutcracker') {
      let best: { floor: Floor; x: number } | null = null;
      let bs = -Infinity;
      for (const d of DOORS) {
        if (!d.trappable || w.doorTrap(d.id) || !far(d.floor, d.x)) continue;
        // Doors the other one still has to go through score best; the front door most of all late on.
        let s = -dist(d.floor, d.x) * 0.9;
        if (d.id === 'front') s += urgent ? 14 : 2;
        if (d.id === 'lounge' || d.id === 'kitchen') s += 4;
        if (d.id === 'loo') s -= 6;
        if (s > bs) {
          bs = s;
          const side = me.x <= d.x ? -0.35 : 0.35;
          best = { floor: d.floor, x: d.x + side };
        }
      }
      if (held.kind === 'nutcracker') {
        for (const a of ANCHORS) {
          if (w.traps.some((t) => t.anchor === a.id) || !far(a.floor, a.x)) continue;
          const s = -dist(a.floor, a.x) * 0.9 + (a.id === 'banister' ? 5 : -3);
          if (s > bs) {
            bs = s;
            best = { floor: a.floor, x: a.x };
          }
        }
      }
      return best;
    }

    if (held.kind === 'mousetrap') {
      let best: { floor: Floor; x: number } | null = null;
      let bs = -Infinity;
      for (let i = 0; i < SPOTS.length; i++) {
        const s = SPOTS[i];
        if (w.searched[i] || w.spotTrap(s.id) || !far(s.floor, s.x)) continue;
        // One you are likely to reach before I do.
        const score = -dist(s.floor, s.x) - pathDist(yf, you.x, s.floor, s.x) * 0.5;
        if (score > bs) {
          bs = score;
          best = { floor: s.floor, x: s.x };
        }
      }
      return best;
    }

    // Floor traps: the nearest good chokepoint that is out of sight and not already rigged.
    let best: { floor: Floor; x: number } | null = null;
    let bs = -Infinity;
    const points: { floor: Floor; x: number; bonus: number }[] = [];
    for (const fl of [0, 1] as Floor[]) for (const x of CHOKE[fl]) points.push({ floor: fl, x, bonus: 0 });
    if (held.kind === 'carpet') points.push({ floor: 1, x: STAIR.x1 - 0.25, bonus: this.prof.keen >= 1 ? 9 : 0 });
    if (urgent) points.push({ floor: 0, x: 17.2, bonus: 8 });
    for (const pt of points) {
      if (!far(pt.floor, pt.x)) continue;
      if (w.traps.some((t) => t.floor === pt.floor && t.kind !== 'mousetrap' && Math.abs(t.x - pt.x) < 0.9)) continue;
      const s = pt.bonus - dist(pt.floor, pt.x) * 0.9;
      if (s > bs) {
        bs = s;
        best = { floor: pt.floor, x: pt.x };
      }
    }
    return best;
  }

  private targetOf(w: World, me: Player, you: Player, g: Goal): { floor: Floor; x: number } | null {
    switch (g.kind) {
      case 'pub':
        return { floor: 0, x: BAR_X + 0.6 };
      case 'coin': {
        const c = w.coins.find((k) => k.id === g.id);
        return c ? { floor: c.floor, x: c.x } : null;
      }
      case 'search':
        return { floor: SPOTS[g.spot].floor, x: SPOTS[g.spot].x };
      case 'fetch': {
        const it = w.item(g.item);
        return it ? { floor: it.floor, x: it.x } : null;
      }
      case 'place':
        return { floor: g.floor, x: g.x };
      case 'fill':
      case 'wash':
        return { floor: FIXTURES[g.fixture].floor, x: FIXTURES[g.fixture].x };
      case 'fuse': {
        const fx = FIXTURES.find((x) => x.kind === 'fuse')!;
        return { floor: fx.floor, x: fx.x };
      }
      case 'hunt':
        // Nothing left to find: go and bother the other one.
        return { floor: you.where === 'u' ? 1 : 0, x: you.x + (me.x < you.x ? -0.6 : 0.6) };
    }
  }

  /** Steer towards a point, taking the stairs if it is on the other floor. Returns true on arrival. */
  private walk(w: World, me: Player, cmd: Cmd, floor: Floor, x: number, tol: number): boolean {
    const pace = this.prof.pace;
    if (me.where === 's') {
      cmd.move = floor === 1 ? 1 : -1;
      return false;
    }
    const mf: Floor = me.where === 'u' ? 1 : 0;
    let tx = x;
    let needStairs = false;
    if (mf !== floor) {
      tx = mf === 0 ? STAIR.x0 : STAIR.x1;
      needStairs = true;
    }
    const dx = tx - me.x;
    if (needStairs && Math.abs(dx) < 0.3) {
      cmd.vert = mf === 0 ? 1 : -1;
      // The last step to the stairs is still a step: mind anything known to be lying there.
      cmd.creep = this.shouldCreep(w, me, mf, dx >= 0 ? 1 : -1);
      return false;
    }
    if (!needStairs && Math.abs(dx) <= tol) return true;
    const dir = dx > 0 ? 1 : -1;
    cmd.move = dir * pace;
    cmd.creep = this.shouldCreep(w, me, mf, dir);

    // Something nasty right here that I can see: deal with it.
    if (cmd.creep && this.prof.disarms) {
      const o = w.interactOption(me);
      if (o && o.kind === 'disarm') {
        const t = w.traps.find((k) => k.id === o.ref);
        if (t && t.owner !== this.id) {
          cmd.move = 0;
          cmd.interact = true;
        }
      }
    }
    return false;
  }

  private shouldCreep(w: World, me: Player, f: Floor, dir: number): boolean {
    const ahead = (x: number, reach: number) => (x - me.x) * dir > -0.6 && Math.abs(x - me.x) < reach;
    for (const t of w.traps as Trap[]) {
      if (t.floor !== f || !t.seen[this.id] || t.kind === 'mousetrap') continue;
      if (ahead(t.x, 1.0)) return true;
    }
    // Having crept right up to a suspicion, anything real there has shown itself by now.
    this.suspects = this.suspects.filter((s) => !(s.floor === f && Math.abs(s.x - me.x) < 0.25));
    for (const s of this.suspects) if (s.floor === f && ahead(s.x, 1.3)) return true;
    for (const d of DOORS) {
      if (d.floor !== f || !d.trappable) continue;
      const near = Math.abs(d.x - me.x);
      if (near > 2.6) {
        this.doorMood.delete(d.id);
        continue;
      }
      if (!this.doorMood.has(d.id)) this.doorMood.set(d.id, this.rng.next() < this.prof.paranoia);
      if (this.doorMood.get(d.id) && ahead(d.x, 1.2)) return true;
    }
    return false;
  }
}

function goalKey(g: Goal): string {
  switch (g.kind) {
    case 'coin':
      return `coin${g.id}`;
    case 'search':
      return `search${g.spot}`;
    case 'fetch':
      return `fetch${g.item}`;
    case 'place':
      return `place${g.item}:${g.floor}:${Math.round(g.x * 2)}`;
    case 'fill':
      return `fill${g.item}`;
    case 'wash':
      return `wash${g.fixture}`;
    default:
      return g.kind;
  }
}

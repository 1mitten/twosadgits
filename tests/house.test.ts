import { describe, expect, test } from 'vitest';
import { Ai, pathDist, route } from '../src/sim/Ai';
import { CELLAR_STAIR, CHUTE_LANDING_X, FIXTURES, JACKPOT_SPOT, PIPE, POST_X, SPOTS, STAIR, TROLLEY_END_X } from '../src/sim/House';
import { PHONE_RING_TIME, POST_VALUE, World, heightOf, idleCmd, type Player, type SimEvent } from '../src/sim/World';
import { run } from './helpers';

function place(p: Player, x: number, where: Player['where'] = 'g') {
  p.x = x;
  p.prevX = x;
  p.where = where;
}

/** A world with nothing lying about and nothing due to happen, so each test sees only its own subject. */
function quiet(seed = 5): World {
  const w = new World(seed);
  w.coins = [];
  for (const it of w.items) it.state = 'gone';
  const tt = w.timetable as { post: [number, number]; phone: number; cut: number };
  tt.post = [9999, 9999];
  tt.phone = 9999;
  tt.cut = 9999;
  place(w.players[0], 12, 'g');
  place(w.players[1], 30, 'g');
  return w;
}

const fx = (kind: string) => FIXTURES.find((f) => f.kind === kind)!;
const of = <T extends SimEvent['type']>(ev: SimEvent[], type: T) => ev.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('the drainpipe', () => {
  test('goes from the garden to the bathroom, and back', () => {
    const w = quiet();
    const a = w.players[0];
    place(a, PIPE.x0 + 0.3);
    run(w, 0.1, { vert: 1 });
    expect(a.where).toBe('p');
    run(w, 1, { vert: 1 });
    expect(heightOf(a)).toBeGreaterThan(1);
    run(w, 2.5, { vert: 1 });
    expect(a.where).toBe('u');
    expect(a.x).toBeCloseTo(PIPE.x1, 1);
    run(w, 4, { vert: -1 });
    expect(a.where).toBe('g');
    expect(a.x).toBeCloseTo(PIPE.x0, 1);
  });

  test('is quicker than going round by the stairs', () => {
    const w = quiet();
    const a = w.players[0];
    place(a, PIPE.x0);
    let t = 0;
    while (a.where !== 'u' && t < 20) {
      run(w, 1 / 60, { vert: 1 });
      t += 1 / 60;
    }
    const round = (Math.abs(PIPE.x0 - STAIR.x0) + Math.abs(STAIR.x1 - PIPE.x1)) / 3.5 + (STAIR.x1 - STAIR.x0) / 2.3;
    expect(t).toBeLessThan(round * 0.7);
    expect(t).toBeGreaterThan(2);
  });

  test('a shove at the foot shakes the climber off, and the higher the worse', () => {
    const falls = [1, 2.5].map((secs) => {
      const w = quiet();
      const [a, b] = w.players;
      place(a, PIPE.x0);
      a.purse = [100, 100, 50, 50];
      a.money = 300;
      run(w, secs, { vert: 1 });
      expect(a.where).toBe('p');
      place(b, PIPE.x0 - 0.6);
      const ev = run(w, 0.1, {}, { shove: true });
      expect(of(ev, 'fell')).toHaveLength(1);
      expect(a.where).toBe('g');
      expect(a.stunKind).toBe('fall');
      expect(a.money).toBeLessThan(300);
      return a.stunTotal;
    });
    expect(falls[1]).toBeGreaterThan(falls[0]);
  });

  test('can be rattled from the bathroom window too, but not from across the garden', () => {
    const w = quiet();
    const [a, b] = w.players;
    place(a, PIPE.x0);
    run(w, 1, { vert: 1 });
    place(b, -6);
    expect(of(run(w, 0.1, {}, { shove: true }), 'fell')).toHaveLength(0);
    b.shoveCd = 0;
    place(b, PIPE.x1 + 0.4, 'u');
    expect(of(run(w, 0.1, {}, { shove: true }), 'fell')).toHaveLength(1);
  });

  test('wet hands will not grip it', () => {
    const w = quiet();
    const a = w.players[0];
    place(a, PIPE.x0);
    a.wet = 10;
    run(w, 0.5, { vert: 1 });
    expect(a.where).toBe('g');
  });
});

describe('the cellar', () => {
  test('the steps under the stairs go down to it and back up', () => {
    const w = quiet();
    const a = w.players[0];
    place(a, CELLAR_STAIR.x1 + 0.2);
    run(w, 0.6, { vert: -1 });
    expect(a.where).toBe('d');
    expect(heightOf(a)).toBeLessThan(0);
    run(w, 1.5, { vert: -1 });
    expect(a.where).toBe('c');
    run(w, 2.5, { vert: 1 });
    expect(a.where).toBe('g');
    expect(a.x).toBeGreaterThan(CELLAR_STAIR.x1);
  });

  test('pressing up at the foot of the main stairs still means the main stairs', () => {
    const w = quiet();
    const a = w.players[0];
    place(a, STAIR.x0);
    run(w, 0.3, { vert: 1 });
    expect(a.where).toBe('s');
    run(w, 2, { vert: 1 });
    expect(a.where).toBe('u');
  });

  test('the meter always holds the biggest coin', () => {
    const meter = SPOTS.findIndex((s) => s.id === JACKPOT_SPOT);
    for (let seed = 1; seed <= 100; seed++) {
      const w = new World(seed);
      expect(w.stash[meter]).toContain(200);
    }
  });

  test('it is always dark: a trap shows only from right on top of it', () => {
    const w = quiet();
    const [a, b] = w.players;
    place(b, 14, 'c');
    const soap = w.items[0];
    soap.kind = 'soap';
    soap.state = 'held';
    soap.heldBy = 1;
    b.held = soap.id;
    run(w, 1, {}, { use: true });
    const t = w.traps[0];
    expect(t.floor).toBe(-1);
    place(a, 12, 'c');
    run(w, 0.3, { creep: true, move: 1 });
    expect(t.seen[0]).toBe(false);
    run(w, 1, { creep: true, move: 1 });
    expect(t.seen[0]).toBe(true);
  });

  test('the stopcock turns the water off and on again', () => {
    const w = quiet();
    const [a, b] = w.players;
    place(a, fx('stopcock').x, 'c');
    let ev = run(w, 1.4, { interact: true });
    expect(w.waterOff).toBe(true);
    expect(of(ev, 'water')[0].on).toBe(false);
    // Stinking, at the garden hose, and nothing comes out.
    b.minging = true;
    place(b, fx('tap').x);
    run(w, 3, {}, { interact: true });
    expect(b.minging).toBe(true);
    ev = run(w, 1.4, { interact: true });
    expect(w.waterOff).toBe(false);
    run(w, 3, {}, { interact: true });
    expect(b.minging).toBe(false);
  });

  test('the coal chute is a quick way down and there is no way back up it', () => {
    const w = quiet();
    const a = w.players[0];
    w.searched = w.searched.map(() => true);
    place(a, fx('chute').x);
    const ev = run(w, 1, { interact: true });
    expect(of(ev, 'chute')).toHaveLength(1);
    expect(a.where).toBe('c');
    expect(a.x).toBeCloseTo(CHUTE_LANDING_X);
    expect(a.stun).toBeGreaterThan(0);
    run(w, 3, { vert: 1, interact: true });
    expect(a.where).toBe('c');
  });
});

describe('things that happen on their own', () => {
  test('the post drops money on the mat, twice a match', () => {
    const w = new World(9);
    const ev = run(w, 205);
    const posts = of(ev, 'post');
    expect(posts).toHaveLength(2);
    expect(posts[0].x).toBe(POST_X);
    expect(w.coins.filter((c) => c.x === POST_X && c.value === POST_VALUE).length).toBeGreaterThan(0);
  });

  test('the phone rings once, and whoever answers hears where the money is', () => {
    const w = quiet();
    (w.timetable as { phone: number }).phone = 1;
    const a = w.players[0];
    place(a, fx('phone').x);
    let ev = run(w, 1.2);
    expect(of(ev, 'ring')[0].on).toBe(true);
    expect(w.interactOption(a)?.kind).toBe('answer');
    ev = run(w, 3.2, { interact: true });
    const tip = of(ev, 'tip')[0];
    expect(tip.p).toBe(0);
    // The richest place left to look.
    const sums = w.stash.map((c) => c.reduce((s, v) => s + v, 0));
    expect(sums[w.tips[0]]).toBe(Math.max(...sums));
    expect(SPOTS[w.tips[0]].id).toBe(tip.spot);
    expect(w.phoneRing).toBe(0);
  });

  test('left alone, the phone gives up', () => {
    const w = quiet();
    (w.timetable as { phone: number }).phone = 1;
    const ev = run(w, PHONE_RING_TIME + 2);
    expect(of(ev, 'ring').map((e) => e.on)).toEqual([true, false]);
    expect(w.interactOption(w.players[0])?.kind).not.toBe('answer');
  });

  test('the power cut puts everyone in the dark, and it is nobody\'s doing', () => {
    const w = quiet();
    (w.timetable as { cut: number }).cut = 1;
    const ev = run(w, 1.2);
    const out = of(ev, 'lights')[0];
    expect(out.on).toBe(false);
    expect(out.p).toBe(-1);
    expect(w.inTheDark(w.players[0], 0)).toBe(true);
    expect(w.inTheDark(w.players[1], 0)).toBe(true);
    const back = run(w, 20);
    expect(of(back, 'lights')[0].on).toBe(true);
  });
});

describe('the street', () => {
  test('the trolley is quicker than running', () => {
    const w = quiet();
    const [a, b] = w.players;
    place(b, 2);
    place(a, fx('trolley').x);
    run(w, 0.7, { interact: true });
    expect(a.riding).toBe(true);
    expect(w.trolleyUsed).toBe(true);
    const ev = run(w, 2.6);
    expect(a.riding).toBe(false);
    expect(a.x).toBeGreaterThanOrEqual(TROLLEY_END_X);
    expect(of(ev, 'ride').some((e) => !e.on)).toBe(true);
    // Running the same stretch takes over five seconds.
    expect((TROLLEY_END_X - fx('trolley').x) / 3.5).toBeGreaterThan(5);
  });

  test('but it stops for nothing: an armed milk crate is a proper crash', () => {
    const w = quiet();
    const [a, b] = w.players;
    place(b, fx('crate').x);
    run(w, 1, {}, { interact: true });
    expect(w.traps.some((t) => t.kind === 'crate')).toBe(true);
    place(b, 2);
    a.purse = [200, 100, 100, 100, 50, 20, 10];
    a.money = 580;
    place(a, fx('trolley').x);
    run(w, 0.7, { interact: true, creep: true });
    const ev = run(w, 2, { creep: true });
    const hit = of(ev, 'sprung')[0];
    expect(hit.kind).toBe('crate');
    expect(hit.stunKind).toBe('crash');
    expect(a.riding).toBe(false);
    expect(a.stunTotal).toBeGreaterThan(3);
    expect(a.money).toBeLessThan(580);
    expect(w.trolleyX).toBeLessThan(TROLLEY_END_X - 5);
  });

  test('there is only the one trolley', () => {
    const w = quiet();
    const [a, b] = w.players;
    place(a, fx('trolley').x);
    run(w, 4, { interact: true });
    place(b, fx('trolley').x);
    run(w, 1, {}, { interact: true });
    expect(b.riding).toBe(false);
  });
});

describe('the computer player and the new ways round', () => {
  test('knows the pipe is the short way from the garden to the bath, unless its hands are wet', () => {
    const viaPipe = route(0, -2, 1, 1.2);
    expect(viaPipe.link?.id).toBe('pipe');
    expect(route(0, -2, 1, 1.2, false).link?.id).toBe('stairs');
    expect(pathDist(0, -2, 1, 1.2)).toBeLessThan(pathDist(0, -2, 1, 1.2, false));
    // From the lounge the stairs are still the way up.
    expect(route(0, 12, 1, 12).link?.id).toBe('stairs');
    // And the cellar to the bedroom is two flights.
    expect(route(-1, 12, 1, 12).link?.id).toBe('cellar');
  });

  test('can get itself down to the cellar and search the meter', () => {
    const w = quiet();
    const meter = SPOTS.findIndex((s) => s.id === JACKPOT_SPOT);
    w.searched = w.searched.map((_, i) => i !== meter);
    const ai = new Ai(1, 'git', 3);
    place(w.players[1], 13, 'u');
    for (let i = 0; i < 60 * 40 && !w.searched[meter]; i++) {
      w.step([idleCmd(), ai.update(w)]);
      ai.observe(w, w.events);
      w.events = [];
    }
    expect(w.searched[meter]).toBe(true);
    expect(w.players[1].money).toBeGreaterThanOrEqual(200);
  });

  test('stinking with the water off, it goes and turns the water back on, then washes', () => {
    const w = quiet();
    w.searched = w.searched.map(() => true);
    w.waterOff = true;
    const b = w.players[1];
    b.minging = true;
    place(b, 3, 'g');
    const ai = new Ai(1, 'crafty', 3);
    for (let i = 0; i < 60 * 60 && b.minging; i++) {
      w.step([idleCmd(), ai.update(w)]);
      ai.observe(w, w.events);
      w.events = [];
    }
    expect(w.waterOff).toBe(false);
    expect(b.minging).toBe(false);
  });

  test('answers the phone if it can get there in time', () => {
    const w = quiet();
    w.searched = w.searched.map(() => true);
    (w.timetable as { phone: number }).phone = 0.5;
    const ai = new Ai(1, 'git', 3);
    place(w.players[1], 12, 'g');
    let tipped = false;
    for (let i = 0; i < 60 * 16; i++) {
      w.step([idleCmd(), ai.update(w)]);
      if (w.events.some((e) => e.type === 'tip' && e.p === 1)) tipped = true;
      ai.observe(w, w.events);
      w.events = [];
    }
    expect(tipped).toBe(true);
  });
});

describe('copying a match with the new things going on', () => {
  test('a copy taken halfway up the pipe, mid-ride, with the phone ringing and the water off, carries on the same', () => {
    const w = quiet(8);
    const [a, b] = w.players;
    (w.timetable as { phone: number; cut: number; post: [number, number] }).phone = 0.2;
    (w.timetable as { cut: number }).cut = 3;
    (w.timetable as { post: [number, number] }).post = [2, 9999];
    w.waterOff = true;
    place(a, PIPE.x0);
    place(b, fx('trolley').x);
    run(w, 1.2, { vert: 1 }, { interact: true });
    expect(a.where).toBe('p');
    expect(b.riding).toBe(true);
    expect(w.phoneRing).toBeGreaterThan(0);

    const copy = new World(999);
    copy.restore(w.snapshot());
    expect(copy.hash()).toBe(w.hash());
    expect(copy.players[0].climb).toBeCloseTo(a.climb);
    expect(copy.timetable).toEqual(w.timetable);
    for (let i = 0; i < 60 * 8; i++) {
      const cmds = [{ ...idleCmd(), vert: 1, move: i > 200 ? 1 : 0 }, { ...idleCmd(), move: i > 300 ? -1 : 0 }] as [ReturnType<typeof idleCmd>, ReturnType<typeof idleCmd>];
      w.step(cmds);
      copy.step(cmds);
      w.events = [];
      copy.events = [];
    }
    expect(copy.hash()).toBe(w.hash());
    expect(a.where).toBe('u');
    expect(w.lightsOut).toBeGreaterThan(0);
  });
});

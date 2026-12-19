import { describe, expect, test } from 'vitest';
import { BAR_X, PUB_DOOR_X, SPOTS, STAIR, type ItemKind } from '../src/sim/House';
import { CLOSING_TIME, PINT, TOTAL_CHANGE, World, type Fill, type Player, type SimEvent } from '../src/sim/World';
import { run } from './helpers';

/** Put an item of this kind straight into a player's hand. */
function hand(w: World, p: Player, kind: ItemKind, fill: Fill = 'empty') {
  const it = w.items.find((i) => i.kind === kind && i.state === 'floor')!;
  it.state = 'held';
  it.heldBy = p.id;
  it.fill = fill;
  p.held = it.id;
  return it;
}

function place(p: Player, x: number, where: 'g' | 'u' | 'c' = 'g') {
  p.x = x;
  p.prevX = x;
  p.where = where;
}

function pay(p: Player, pence: number) {
  p.purse = [];
  p.money = 0;
  let left = pence;
  for (const c of [200, 100, 50, 20, 10, 5, 2, 1]) while (left >= c) {
    p.purse.push(c);
    p.money += c;
    left -= c;
  }
}

/** A quiet world: no loose coins or hidden traps to muddy a test. */
function fresh(seed = 3) {
  const w = new World(seed);
  w.coins = [];
  place(w.players[0], 4.0);
  place(w.players[1], 8.5);
  return w;
}

const sprung = (ev: SimEvent[]) => ev.filter((e) => e.type === 'sprung') as Extract<SimEvent, { type: 'sprung' }>[];

describe('buckets', () => {
  test('an empty bucket on a door bonks whoever runs through, and shakes coins loose', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'bucket');
    place(a, 5.2);
    pay(b, 300);
    let ev = run(w, 1.4, { use: true });
    expect(ev.some((e) => e.type === 'set' && e.kind === 'bucket')).toBe(true);
    expect(a.held).toBe(-1);
    ev = run(w, 1.5, { move: -1 }, { move: -1 });
    const hit = sprung(ev)[0];
    expect(hit.victim).toBe(1);
    expect(hit.stunKind).toBe('bonk');
    expect(hit.dropped).toBeGreaterThan(0);
    expect(b.money).toBeLessThan(300);
    expect(w.coins.length).toBeGreaterThan(0);
    // The bucket is back on the floor, empty, for anyone to reuse.
    expect(w.items.filter((i) => i.kind === 'bucket' && i.state === 'floor').length).toBe(2);
  });

  test('water soaks and leaves a slippery puddle', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'bucket');
    place(a, 2.3);
    run(w, 1.7, { use: true });
    expect(w.heldItem(a)!.fill).toBe('water');
    place(a, 5.2);
    run(w, 0.1);
    run(w, 1.4, { use: true });
    const ev = run(w, 1.5, { move: -1 }, { move: -1 });
    expect(sprung(ev)[0].stunKind).toBe('soaked');
    expect(b.wet).toBeGreaterThan(0);
    expect(w.traps.some((t) => t.kind === 'puddle')).toBe(true);
  });

  test('wee needs a full bladder, makes the victim minging, and the pub turns them away until they wash', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'bucket');
    place(a, 3.7, 'u');
    a.bladder = 0.2;
    run(w, 3.2, { use: true });
    expect(w.heldItem(a)!.fill).toBe('empty');
    a.bladder = 1;
    run(w, 0.1);
    run(w, 3.2, { use: true });
    expect(w.heldItem(a)!.fill).toBe('wee');
    expect(a.bladder).toBeLessThan(0.1);
    place(a, 5.2, 'u');
    run(w, 0.1);
    run(w, 1.4, { use: true });
    place(b, 6.5, 'u');
    const ev = run(w, 1, { move: -1 }, { move: -1 });
    expect(sprung(ev)[0].stunKind).toBe('weed');
    expect(b.minging).toBe(true);

    // Rich but minging: no entry.
    b.stun = 0;
    b.grace = 0;
    pay(b, PINT + 50);
    place(b, PUB_DOOR_X - 0.5);
    const door = run(w, 0.5, {}, { move: 1 });
    expect(door.some((e) => e.type === 'bounced' && e.reason === 'minging')).toBe(true);
    expect(w.result).toBeNull();

    b.stun = 0;
    place(b, -0.85);
    run(w, 2.7, {}, { interact: true });
    expect(b.minging).toBe(false);
  });

  test('an umbrella takes the hit', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'bucket', 'water');
    place(a, 5.2);
    run(w, 1.4, { use: true });
    hand(w, b, 'umbrella');
    pay(b, 200);
    const ev = run(w, 1.5, { move: -1 }, { move: -1 });
    const hit = sprung(ev)[0];
    expect(hit.blocked).toBe('umbrella');
    expect(b.stun).toBe(0);
    expect(b.money).toBe(200);
    expect(b.held).toBe(-1);
  });
});

describe('seeing and disarming', () => {
  test('creeping does not set a trap off, shows it, and lets you pocket it', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'broom');
    place(a, 7);
    run(w, 1, { use: true });
    expect(w.traps.length).toBe(1);
    expect(w.traps[0].seen).toEqual([true, false]);
    place(a, 2);
    const ev = run(w, 0.6, {}, { move: -1, creep: true });
    expect(sprung(ev).length).toBe(0);
    expect(w.traps[0].seen[1]).toBe(true);
    place(b, 7.2);
    run(w, 1.1, {}, { interact: true });
    expect(w.traps.length).toBe(0);
    expect(w.heldItem(b)!.kind).toBe('broom');
  });

  test('a trap catches the one who set it, once they have stepped away', () => {
    const w = fresh();
    const [a] = w.players;
    place(w.players[1], 14);
    hand(w, a, 'broom');
    place(a, 7);
    run(w, 1, { use: true });
    // Walking off it straight away is safe…
    let ev = run(w, 0.8, { move: -1 });
    expect(sprung(ev).length).toBe(0);
    // …walking back over it is not.
    ev = run(w, 1.5, { move: 1 });
    expect(sprung(ev)[0].victim).toBe(0);
    expect(sprung(ev)[0].stunKind).toBe('face');
  });

  test('a shove sends you into a trap even if you were creeping', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'soap');
    place(a, 7);
    run(w, 0.6, { use: true });
    place(a, 5.8);
    place(b, 6.4);
    pay(b, 100);
    const ev = run(w, 0.5, { shove: true }, { creep: true });
    expect(ev.some((e) => e.type === 'shove')).toBe(true);
    expect(sprung(ev)[0].victim).toBe(1);
    expect(b.money).toBeLessThan(100);
  });
});

describe('the nasty ones', () => {
  test('a carpet at the top of the stairs sends you all the way down', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'carpet');
    place(a, STAIR.x1 - 0.2, 'u');
    run(w, 1.2, { use: true });
    place(a, 3, 'u');
    place(b, 11, 'u');
    pay(b, 400);
    const ev = run(w, 1, {}, { move: -1 });
    const hit = sprung(ev)[0];
    expect(hit.stunKind).toBe('tumble');
    expect(b.where).toBe('g');
    expect(b.x).toBeLessThan(STAIR.x0);
    expect(hit.stun).toBe(4);
  });

  test('the Nutcracker rigs on a door frame, and a cricket box saves you once', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'nutcracker');
    place(a, 9.8);
    run(w, 4.2, { use: true });
    expect(w.traps[0].kind).toBe('nutcracker');
    place(a, 2);
    b.box = true;
    pay(b, 500);
    place(b, 8.5);
    let ev = run(w, 0.8, {}, { move: 1 });
    expect(sprung(ev)[0].blocked).toBe('box');
    expect(b.box).toBe(false);
    expect(b.money).toBe(500);

    // No box this time.
    const w2 = fresh();
    const [c, d] = w2.players;
    hand(w2, c, 'nutcracker');
    place(c, 9.8);
    run(w2, 4.2, { use: true });
    place(c, 2);
    pay(d, 500);
    ev = run(w2, 0.8, {}, { move: 1 });
    expect(sprung(ev)[0].stunKind).toBe('nuts');
    expect(d.stun).toBeGreaterThan(4);
    expect(d.money).toBeLessThan(350);
  });

  test('a mousetrap in a search spot snaps fingers: no searching for a while', () => {
    const w = fresh();
    const [a, b] = w.players;
    const sofa = SPOTS.findIndex((s) => s.id === 'sofa');
    hand(w, a, 'mousetrap');
    place(a, SPOTS[sofa].x);
    run(w, 1.2, { use: true });
    expect(w.spotTrap('sofa')).toBeTruthy();
    place(a, 2);
    place(b, SPOTS[sofa].x);
    const ev = run(w, 1, {}, { interact: true });
    expect(ev.some((e) => e.type === 'snapped' && e.p === 1)).toBe(true);
    expect(w.searched[sofa]).toBe(false);
    expect(b.snapped).toBeGreaterThan(4);
    run(w, 0.2);
    expect(w.interactOption(b)).toBeNull();
  });

  test('a glued 50p wastes your time but costs nothing', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'glue');
    place(a, 7);
    run(w, 1.2, { use: true });
    place(a, 2);
    pay(b, 200);
    const ev = run(w, 1, {}, { move: -1 });
    expect(sprung(ev)[0].stunKind).toBe('glued');
    expect(b.money).toBe(200);
  });
});

describe('money and the pub', () => {
  test('the hidden change always adds up, and no one spot holds a whole pint', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const w = new World(seed);
      let total = 0;
      for (const c of w.coins) total += c.value;
      for (const s of w.stash) {
        let spot = 0;
        for (const c of s) spot += c;
        total += spot;
        expect(spot).toBeLessThan(PINT);
      }
      expect(total).toBe(TOTAL_CHANGE);
    }
  });

  test('searching finds what is there and marks the spot done', () => {
    const w = fresh();
    const [a] = w.players;
    const i = w.stash.findIndex((s, k) => s.length > 0 && SPOTS[k].floor === 0);
    const want = w.stash[i].reduce((x, y) => x + y, 0);
    place(a, SPOTS[i].x);
    const ev = run(w, SPOTS[i].time + 0.2, { interact: true });
    expect(ev.some((e) => e.type === 'found' && e.total === want)).toBe(true);
    expect(a.money).toBe(want);
    expect(w.searched[i]).toBe(true);
  });

  test('skint at the pub door: turned away. Enough for a pint: you win at the bar', () => {
    const w = fresh();
    const [a] = w.players;
    pay(a, PINT - 10);
    place(a, PUB_DOOR_X - 0.5);
    let ev = run(w, 0.5, { move: 1 });
    expect(ev.some((e) => e.type === 'bounced' && e.reason === 'skint')).toBe(true);
    a.stun = 0;
    pay(a, PINT);
    place(a, PUB_DOOR_X - 0.5);
    ev = run(w, 3, { move: 1 });
    expect(w.result).toEqual({ winner: 0 });
    expect(a.x).toBeGreaterThanOrEqual(BAR_X);
  });

  test('nobody at the bar by closing time: nobody wins', () => {
    const w = fresh();
    const ev = run(w, CLOSING_TIME + 1);
    expect(ev.some((e) => e.type === 'warning')).toBe(true);
    expect(ev.some((e) => e.type === 'lastOrders')).toBe(true);
    expect(w.result).toEqual({ winner: null });
  });

  test('a full pocket is a slow pocket', () => {
    const w = fresh();
    const [a, b] = w.players;
    place(a, 20);
    place(b, 20);
    pay(a, PINT);
    run(w, 2, { move: 1 }, { move: 1 });
    expect(b.x - a.x).toBeGreaterThan(0.8);
  });
});

describe('fixtures', () => {
  test('the fuse box puts the lights out, then they come back', () => {
    const w = fresh();
    place(w.players[0], 9.5, 'c');
    let ev = run(w, 1, { interact: true });
    expect(ev.some((e) => e.type === 'lights' && !e.on)).toBe(true);
    expect(w.lightsOut).toBeGreaterThan(10);
    ev = run(w, 15);
    expect(ev.some((e) => e.type === 'lights' && e.on)).toBe(true);
  });

  test('the wheelie bin trips the next runner', () => {
    const w = fresh();
    const [a, b] = w.players;
    place(a, 21.5);
    run(w, 1.2, { interact: true });
    expect(w.traps.some((t) => t.kind === 'bin')).toBe(true);
    place(a, 30);
    place(b, 20);
    const ev = run(w, 1, {}, { move: 1 });
    expect(sprung(ev)[0].stunKind).toBe('trip');
    expect(w.binUsed).toBe(true);
  });
});

describe('getting on the stairs', () => {
  test('a Nutcracker on the banister catches someone hopping on from a step away', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'nutcracker');
    place(a, STAIR.x0 - 0.45);
    run(w, 4.2, { use: true });
    expect(w.traps[0].anchor).toBe('banister');
    place(a, 2);
    // Just outside the tripwire, but close enough to take the stairs in one press.
    place(b, STAIR.x0 - 0.55);
    const ev = run(w, 0.1, {}, { vert: 1 });
    expect(sprung(ev)[0].stunKind).toBe('nuts');
    expect(b.where).toBe('g');
  });

  test('a carpet at the top of the stairs sends someone going down all the way down', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'carpet');
    place(a, STAIR.x1 + 0.3, 'u');
    run(w, 1.2, { use: true });
    place(a, 2, 'u');
    run(w, 0.1);
    place(b, STAIR.x1 + 0.5, 'u');
    const ev = run(w, 0.1, {}, { vert: -1 });
    expect(sprung(ev)[0].stunKind).toBe('tumble');
    expect(b.where).toBe('g');
  });

  test('creeping on to the stairs spots the trap and carries on up', () => {
    const w = fresh();
    const [a, b] = w.players;
    hand(w, a, 'nutcracker');
    place(a, STAIR.x0 - 0.45);
    run(w, 4.2, { use: true });
    place(a, 2);
    place(b, STAIR.x0 - 0.55);
    const ev = run(w, 0.1, {}, { vert: 1, creep: true });
    expect(sprung(ev).length).toBe(0);
    expect(ev.some((e) => e.type === 'spotted' && e.p === 1)).toBe(true);
    expect(b.where).toBe('s');
    expect(w.traps.length).toBe(1);
  });

  test('with nothing in the way, one press puts you on the stairs', () => {
    const w = fresh();
    const b = w.players[1];
    place(b, STAIR.x0 + 0.4);
    run(w, 1 / 60, {}, { vert: 1 });
    expect(b.where).toBe('s');
    run(w, 3, {}, { vert: 1 });
    expect(b.where).toBe('u');
  });
});

describe('fixes from review', () => {
  test('pint money is announced again after it is lost and won back', () => {
    const w = fresh();
    const b = w.players[1];
    const give = (v: number) => w.coins.push({ id: 9000 + w.coins.length, value: v, x: b.x, floor: 0, age: 5 });
    pay(b, 500);
    give(100);
    let ev = run(w, 0.1);
    expect(ev.filter((e) => e.type === 'funded').length).toBe(1);
    // A shove shakes a coin out: no longer enough.
    place(w.players[0], b.x - 0.5);
    run(w, 0.05, { shove: true });
    expect(b.money).toBeLessThan(PINT);
    expect(b.funded).toBe(false);
    w.coins = [];
    run(w, 1.5);
    place(w.players[0], 2);
    pay(b, 500);
    give(100);
    ev = run(w, 0.1);
    expect(ev.filter((e) => e.type === 'funded').length).toBe(1);
  });

  test('stinking of wee, the bath washes you even with an empty bucket in hand', () => {
    const w = fresh();
    const a = w.players[0];
    hand(w, a, 'bucket');
    place(a, 1.2, 'u');
    a.minging = true;
    expect(w.interactOption(a)?.kind).toBe('wash');
    expect(w.useOption(a)?.kind).toBe('fill');
    run(w, 2.6, { interact: true });
    expect(a.minging).toBe(false);
    // Clean again, the same button goes back to filling the bucket.
    run(w, 0.1);
    expect(w.interactOption(a)?.kind).toBe('fill');
  });

  test('the prompt owns up to a mousetrap you know about', () => {
    const w = fresh();
    const [a, b] = w.players;
    const sofa = SPOTS.findIndex((s) => s.id === 'sofa');
    hand(w, a, 'mousetrap');
    place(a, SPOTS[sofa].x);
    run(w, 1.2, { use: true });
    run(w, 0.1);
    expect(w.interactOption(a)?.label).toContain('mousetrap in there');
    place(b, SPOTS[sofa].x);
    expect(w.interactOption(b)?.label).toBe('Search the sofa cushions');
  });

  test('a rake is called a rake when it gets someone', () => {
    const w = fresh();
    const [a] = w.players;
    hand(w, a, 'rake');
    place(a, 7);
    run(w, 1, { use: true });
    place(a, 2);
    const ev = run(w, 1, {}, { move: -1 });
    expect(sprung(ev)[0].skin).toBe('rake');
  });
});

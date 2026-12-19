import { describe, expect, test } from 'vitest';
import { Rng } from '../src/core/rng';
import { Lockstep } from '../src/net/Lockstep';
import { planTrip } from '../src/net/Online';
import { RELAY, ROOM_RE, admit, decodeCmd, delayFor, encodeCmd, forwardable, newRoomCode, parsePeer, parseRoomCode, validCmd, type PeerMsg } from '../src/net/protocol';
import { Ai } from '../src/sim/Ai';
import { World, idleCmd, type Cmd } from '../src/sim/World';

const LONG = 60_000;

/**
 * Two machines and the wire between them. Each side's player is the computer, which presses
 * buttons like anybody else. Time moves a sixtieth of a second per frame; a message takes
 * `latency(frame)` frames to arrive and never overtakes an earlier one, as on a real socket.
 */
class Rig {
  readonly worlds: [World, World];
  readonly locks: [Lockstep, Lockstep];
  readonly bots: [Ai, Ai];
  /** Messages in flight to each side: [frame it arrives, text]. */
  private wire: [[number, string][], [number, string][]] = [[], []];
  frame = 0;
  sent = 0;
  cut = false;

  constructor(
    seed: number,
    delay: number,
    private latency: (frame: number) => number,
  ) {
    this.worlds = [new World(seed), new World(seed)];
    this.bots = [new Ai(0, 'crafty', seed + 11), new Ai(1, 'git', seed + 23)];
    const stand = new Ai(1, 'crafty', seed + 99);
    const mk = (seat: 0 | 1) =>
      new Lockstep(
        this.worlds[seat],
        seat,
        delay,
        (m) => this.post(seat, m),
        seat === 0 ? (w) => stand.update(w) : undefined,
      );
    this.locks = [mk(0), mk(1)];
  }

  private post(from: 0 | 1, m: PeerMsg) {
    if (this.cut) return;
    this.sent++;
    const q = this.wire[1 - from];
    const due = Math.max(this.frame + this.latency(this.frame), q.length ? q[q.length - 1][0] : 0);
    q.push([due, JSON.stringify(m)]);
  }

  /** One frame: deliver what is due, then let each side take up to `steps[side]` steps. */
  tick(steps: [number, number] = [1, 1]) {
    this.frame++;
    for (const side of [0, 1] as const) {
      const q = this.wire[side];
      while (q.length && q[0][0] <= this.frame) {
        const m = parsePeer(q.shift()![1]);
        expect(m).not.toBeNull();
        this.locks[side].receive(m!);
      }
    }
    for (const side of [0, 1] as const) {
      const w = this.worlds[side];
      for (let i = 0; i < steps[side] && !w.result; i++) {
        const ev = this.locks[side].step(() => this.bots[side].update(w));
        if (ev === null) break;
        this.bots[side].observe(w, ev);
      }
      this.locks[side].flush();
    }
  }

  done(): boolean {
    return this.worlds[0].result !== null && this.worlds[1].result !== null;
  }
}

describe('messages', () => {
  test('every command survives the trip', () => {
    for (const move of [-1, 0, 1]) {
      for (const vert of [-1, 0, 1]) {
        for (let bits = 0; bits < 32; bits++) {
          const c: Cmd = { move, vert, creep: !!(bits & 1), interact: !!(bits & 2), use: !!(bits & 4), drop: !!(bits & 8), shove: !!(bits & 16) };
          const n = encodeCmd(c);
          expect(validCmd(n)).toBe(true);
          expect(decodeCmd(n)).toEqual(c);
        }
      }
    }
    expect(validCmd(3)).toBe(false);
    expect(validCmd(12)).toBe(false);
    expect(validCmd(512)).toBe(false);
    expect(validCmd(1.5)).toBe(false);
  });

  test('rubbish from the network is turned away', () => {
    expect(parsePeer('not json')).toBeNull();
    expect(parsePeer('null')).toBeNull();
    expect(parsePeer('{"t":"i","f":-1,"c":[1]}')).toBeNull();
    expect(parsePeer('{"t":"i","f":0,"c":[]}')).toBeNull();
    expect(parsePeer('{"t":"i","f":0,"c":[999]}')).toBeNull();
    expect(parsePeer('{"t":"i","f":0,"c":"x"}')).toBeNull();
    expect(parsePeer('{"t":"start","seed":0,"delay":4,"who":"kev","round":1}')).toBeNull();
    expect(parsePeer('{"t":"start","seed":5,"delay":4,"who":"landlord","round":1}')).toBeNull();
    expect(parsePeer('{"t":"h","k":120,"x":-1}')).toBeNull();
    expect(parsePeer('{"t":"nonsense"}')).toBeNull();
    expect(parsePeer('{"t":"i","f":10,"c":[5,6],"extra":true}')).toEqual({ t: 'i', f: 10, c: [5, 6] });
    expect(parsePeer('{"t":"start","seed":5,"delay":4,"who":"baz","round":2}')).toEqual({ t: 'start', seed: 5, delay: 4, who: 'baz', round: 2 });
  });

  test('room codes are easy to read out and hard to guess', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const code = newRoomCode();
      expect(code).toMatch(ROOM_RE);
      expect(code).toHaveLength(8);
      seen.add(code);
    }
    expect(seen.size).toBe(200);
    expect(parseRoomCode('  https://example.test/game/?join=abcd2345&x=1 ')).toBe('ABCD2345');
    expect(parseRoomCode('abcd2345')).toBe('ABCD2345');
    expect(parseRoomCode('ABCD234O')).toBeNull();
    expect(parseRoomCode('../../etc')).toBeNull();
  });

  test('the relay seats one host and one guest, and passes on only what it should', () => {
    expect(admit('host', { host: false, guest: false })).toBe('ok');
    expect(admit('host', { host: true, guest: false })).toBe('taken');
    expect(admit('guest', { host: false, guest: false })).toBe('nobody');
    expect(admit('guest', { host: true, guest: false })).toBe('ok');
    expect(admit('guest', { host: true, guest: true })).toBe('full');
    expect(forwardable('{"t":"again"}')).toBe(true);
    expect(forwardable(RELAY.left)).toBe(false);
    expect(forwardable('')).toBe(false);
    expect(forwardable(new Uint8Array(4))).toBe(false);
    expect(forwardable('x'.repeat(200_000))).toBe(false);
  });

  test('a slower connection gets a longer delay', () => {
    expect(delayFor(0)).toBe(3);
    expect(delayFor(40)).toBe(4);
    expect(delayFor(150)).toBe(7);
    expect(delayFor(5000)).toBe(20);
    expect(delayFor(80)).toBeGreaterThanOrEqual(delayFor(40));
  });
});

describe('copying a match', () => {
  test('a copy carries on exactly as the original does', () => {
    const a = new World(77);
    const bots = [new Ai(0, 'git', 1), new Ai(1, 'crafty', 2)];
    let b: World | null = null;
    for (let i = 0; i < 9000 && !a.result; i++) {
      if (i === 2500) {
        b = new World(12345);
        b.restore(a.snapshot());
        expect(b.hash()).toBe(a.hash());
      }
      const cmds: [Cmd, Cmd] = [bots[0].update(a), bots[1].update(a)];
      a.step(cmds);
      bots[0].observe(a, a.events);
      bots[1].observe(a, a.events);
      a.events = [];
      if (b) {
        b.step(cmds);
        b.events = [];
        if (i % 500 === 0) expect(b.hash()).toBe(a.hash());
      }
    }
    expect(b).not.toBeNull();
    expect(b!.snapshot()).toBe(a.snapshot());
  });

  test('the fingerprint notices a penny', () => {
    const a = new World(5);
    const b = new World(5);
    expect(a.hash()).toBe(b.hash());
    b.players[1].money += 1;
    expect(a.hash()).not.toBe(b.hash());
  });

  test('something that is not a match is refused and changes nothing', () => {
    const w = new World(5);
    const before = w.snapshot();
    expect(() => w.restore('{"players":[]}')).toThrow();
    expect(() => w.restore('nope')).toThrow();
    expect(w.snapshot()).toBe(before);
  });

  test('a copy cannot reach past the match into the code that runs it', () => {
    const w = new World(5);
    const before = w.snapshot();
    const proto = Object.getPrototypeOf(w);
    const doctored = (extra: string) => before.replace(/^\{/, `{${extra},`);
    // A method, an inherited name, and the object's own prototype.
    expect(() => w.restore(doctored('"step":1'))).toThrow();
    expect(() => w.restore(doctored('"hash":"x"'))).toThrow();
    expect(() => w.restore(doctored('"__proto__":{"step":1}'))).toThrow();
    expect(() => w.restore(doctored('"constructor":{}'))).toThrow();
    // Right names, wrong sort of thing.
    const notList = JSON.parse(before);
    notList.players = { 0: notList.players[0], 1: notList.players[1] };
    expect(() => w.restore(JSON.stringify(notList))).toThrow();
    const stranger = JSON.parse(before);
    stranger.players[0].sneaky = 1;
    expect(() => w.restore(JSON.stringify(stranger))).toThrow();
    expect(() => w.restore(before.replace('"players":[{', '"players":[{"__proto__":{"money":9},'))).toThrow();
    const swapped = JSON.parse(before);
    swapped.players[1].id = 0;
    expect(() => w.restore(JSON.stringify(swapped))).toThrow();
    const nan = JSON.parse(before);
    nan.players[0].money = 'lots';
    expect(() => w.restore(JSON.stringify(nan))).toThrow();
    expect(Object.getPrototypeOf(w)).toBe(proto);
    expect(typeof w.step).toBe('function');
    expect(w.snapshot()).toBe(before);
  });

  test('a copy taken at any moment of a match can be carried on', () => {
    // Stunned players, carried traps, dropped coins: whatever the snapshot holds goes back in.
    const a = new World(31);
    const bots = [new Ai(0, 'git', 3), new Ai(1, 'crafty', 4)];
    let checked = 0;
    let stunned = false;
    for (let i = 0; i < 20_000 && !a.result; i++) {
      a.step([bots[0].update(a), bots[1].update(a)]);
      bots[0].observe(a, a.events);
      bots[1].observe(a, a.events);
      a.events = [];
      const isStunned = a.players.some((p) => p.stunKind !== null);
      if (i % 997 === 0 || (isStunned && !stunned)) {
        const b = new World(1);
        b.restore(a.snapshot());
        expect(b.snapshot()).toBe(a.snapshot());
        checked++;
      }
      stunned ||= isStunned;
    }
    expect(stunned).toBe(true);
    expect(checked).toBeGreaterThan(5);
  }, LONG);
});

describe('planning for the connection', () => {
  test('the delay follows the slower replies but not the single slowest', () => {
    expect(planTrip([])).toBe(200);
    expect(planTrip([30])).toBe(30);
    expect(planTrip([40, 10, 30, 20, 400])).toBe(40);
    expect(planTrip([10, 10, 10, 10, 10])).toBe(10);
    expect(planTrip([90, 80, 70, 60, 50, 40, 30, 20])).toBe(70);
  });
});

describe('two machines, one match', () => {
  test('after a resync the host ignores fingerprints made from the old copy', () => {
    // Two honest machines cannot produce this with today's numbers (the delay is far shorter
    // than the gap between fingerprints), so it is played out by hand against the host.
    const sent: PeerMsg[] = [];
    const host = new Lockstep(new World(9), 0, 3, (m) => sent.push(m));
    host.receive({ t: 'i', f: 3, c: new Array(400).fill(encodeCmd(idleCmd())) });
    const to = (k: number) => {
      while (host.tick < k) expect(host.step(idleCmd)).not.toBeNull();
    };
    const wrong = (k: number) => ((sent.find((m) => m.t === 'h' && m.k === k) as { x: number }).x + 1) >>> 0;
    to(120);
    host.receive({ t: 'h', k: 120, x: wrong(120), e: 0 });
    expect(host.resyncs).toBe(1);
    expect(sent.filter((m) => m.t === 'snap')).toHaveLength(1);
    // Made before the guest took the copy on: dropped, however wrong.
    host.receive({ t: 'h', k: 240, x: 12345, e: 0 });
    to(240);
    expect(host.resyncs).toBe(1);
    // Made after: still checked.
    to(360);
    host.receive({ t: 'h', k: 360, x: wrong(360), e: 1 });
    expect(host.resyncs).toBe(2);
    expect(sent.filter((m) => m.t === 'snap').map((m) => (m as { e: number }).e)).toEqual([1, 2]);
  });

  test(
    'a whole match stays in step over a steady connection',
    () => {
      const rig = new Rig(31, 4, () => 2);
      while (!rig.done() && rig.frame < 30_000) rig.tick();
      expect(rig.done()).toBe(true);
      expect(rig.worlds[0].result).toEqual(rig.worlds[1].result);
      expect(rig.worlds[0].snapshot()).toBe(rig.worlds[1].snapshot());
      expect(rig.locks[0].tick).toBe(rig.locks[1].tick);
      expect(rig.locks[0].resyncs + rig.locks[1].resyncs).toBe(0);
      // Paired commands: about one message a step between the two of them, plus fingerprints.
      expect(rig.sent).toBeLessThan(rig.locks[0].tick * 1.1);
    },
    LONG,
  );

  test(
    'it stays in step when the connection and both machines stutter',
    () => {
      const rng = new Rng(9);
      // Mostly two frames, sometimes a third of a second, and each machine drops and bunches frames.
      const rig = new Rig(58, 5, () => (rng.next() < 0.03 ? rng.int(10, 20) : rng.int(1, 4)));
      let waits = 0;
      while (!rig.done() && rig.frame < 40_000) {
        const before = rig.locks[0].tick;
        rig.tick([rng.next() < 0.1 ? 0 : rng.next() < 0.1 ? 3 : 1, rng.next() < 0.15 ? 0 : rng.next() < 0.15 ? 3 : 1]);
        if (rig.locks[0].tick === before) waits++;
      }
      expect(rig.done()).toBe(true);
      expect(rig.worlds[0].snapshot()).toBe(rig.worlds[1].snapshot());
      expect(rig.locks[0].resyncs + rig.locks[1].resyncs).toBe(0);
      expect(waits).toBeGreaterThan(0);
    },
    LONG,
  );

  test('neither side gets ahead of the commands it holds', () => {
    // A connection far slower than the delay allows for: play is jerky but never wrong.
    const rig = new Rig(7, 3, () => 12);
    for (let i = 0; i < 2000; i++) {
      rig.tick();
      expect(Math.abs(rig.locks[0].tick - rig.locks[1].tick)).toBeLessThanOrEqual(3 + 12);
      expect(rig.locks[0].lead).toBeGreaterThanOrEqual(0);
      expect(rig.locks[1].lead).toBeGreaterThanOrEqual(0);
    }
    expect(rig.locks[0].tick).toBeGreaterThan(300);
    // Let whichever is behind catch up, then the two must be the same match at the same step.
    for (let i = 0; i < 2000 && rig.locks[0].tick !== rig.locks[1].tick; i++) {
      rig.tick(rig.locks[0].tick < rig.locks[1].tick ? [1, 0] : [0, 1]);
    }
    expect(rig.locks[0].tick).toBe(rig.locks[1].tick);
    expect(rig.worlds[1].snapshot()).toBe(rig.worlds[0].snapshot());
  });

  test(
    'a copy that drifts is put right by the host',
    () => {
      const rig = new Rig(44, 4, () => 2);
      let resynced = 0;
      rig.locks[1].onResync = () => resynced++;
      for (let i = 0; i < 700; i++) rig.tick();
      // Something only one machine saw: the guest's copy of the host has moved.
      rig.worlds[1].players[0].x += 0.75;
      // The guest runs ahead of the host, so its fingerprints from the old copy are still on the
      // way when the host's copy is sent: those must not set off another resync.
      for (let i = 0; i < 600; i++) {
        rig.tick([i % 2, 2]);
        expect(rig.locks[1].tick).toBeGreaterThanOrEqual(rig.locks[0].tick - 1);
      }
      expect(resynced).toBe(1);
      expect(rig.locks[0].resyncs).toBe(1);
      while (!rig.done() && rig.frame < 30_000) rig.tick();
      expect(rig.done()).toBe(true);
      expect(rig.worlds[0].snapshot()).toBe(rig.worlds[1].snapshot());
      // Put right once, not for ever.
      expect(rig.locks[0].resyncs).toBe(1);
      expect(resynced).toBe(1);
    },
    LONG,
  );

  test(
    'if the other player leaves, the computer takes their seat and the match can be finished',
    () => {
      const rig = new Rig(12, 4, () => 2);
      for (let i = 0; i < 900; i++) rig.tick();
      const at = rig.locks[0].tick;
      rig.cut = true;
      rig.locks[0].peerLeft();
      while (!rig.worlds[0].result && rig.frame < 30_000) rig.tick([1, 0]);
      expect(rig.worlds[0].result).not.toBeNull();
      expect(rig.locks[0].tick).toBeGreaterThan(at + 100);
    },
    LONG,
  );

  test('without a stand-in, a machine left on its own waits', () => {
    const rig = new Rig(12, 4, () => 2);
    for (let i = 0; i < 300; i++) rig.tick();
    rig.cut = true;
    for (let i = 0; i < 300; i++) rig.tick([0, 1]);
    const stuck = rig.locks[1].tick;
    for (let i = 0; i < 300; i++) rig.tick([0, 1]);
    expect(rig.locks[1].tick).toBe(stuck);
  });
});

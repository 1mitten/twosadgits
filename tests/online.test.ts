/**
 * Two players' ends of an online game, joined through a relay that lives in memory and follows
 * the same rules as the real one (`admit` and `forwardable` from src/net/protocol.ts). Time is
 * fake, so a message can be made to take as long as a test likes.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Online, type LobbyState, type OnlineEvents, type RoundInfo } from '../src/net/Online';
import { RELAY, admit, delayFor, forwardable, type Role } from '../src/net/protocol';

/** How long, in ms, a message from `from` takes to reach the other seat. */
type Latency = (from: Role, text: string) => number;

class Relay {
  rooms = new Map<string, { host: FakeSocket | null; guest: FakeSocket | null }>();
  latency: Latency = () => 1;
  /** Lets a test change what one side says on its way through. */
  rewrite: (from: Role, text: string) => string = (_, t) => t;
  /** When the last message to each socket arrives: a socket never reorders. */
  private due = new Map<FakeSocket, number>();

  deliver(to: FakeSocket, text: string, ms: number) {
    const at = Math.max(performance.now() + ms, this.due.get(to) ?? 0);
    this.due.set(to, at);
    setTimeout(() => to.arrive(text), at - performance.now());
  }

  seat(ws: FakeSocket) {
    const room = this.rooms.get(ws.code) ?? { host: null, guest: null };
    const verdict = admit(ws.role, { host: room.host !== null, guest: room.guest !== null });
    if (verdict !== 'ok') {
      this.deliver(ws, RELAY[verdict], 1);
      setTimeout(() => ws.shut(), 2);
      return;
    }
    this.rooms.set(ws.code, room);
    room[ws.role] = ws;
    this.deliver(ws, RELAY.hi, 1);
    const other = this.other(ws);
    if (other) this.deliver(other, RELAY.join, 1);
  }

  other(ws: FakeSocket): FakeSocket | null {
    const room = this.rooms.get(ws.code);
    if (!room) return null;
    return ws.role === 'host' ? room.guest : room.host;
  }

  fromClient(ws: FakeSocket, text: string) {
    const other = this.other(ws);
    if (other && forwardable(text)) this.deliver(other, this.rewrite(ws.role, text), this.latency(ws.role, text));
  }

  closed(ws: FakeSocket) {
    const room = this.rooms.get(ws.code);
    if (!room || room[ws.role] !== ws) return;
    room[ws.role] = null;
    const other = this.other(ws);
    if (other) this.deliver(other, RELAY.left, 1);
    if (!room.host && !room.guest) this.rooms.delete(ws.code);
  }
}

let relay: Relay;

/** Just enough of a browser WebSocket for Online. */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState = FakeSocket.CONNECTING;
  readonly code: string;
  readonly role: Role;
  private listeners: Record<string, ((e: { data?: unknown }) => void)[]> = {};

  constructor(url: string) {
    const u = new URL(url);
    this.code = u.pathname.split('/').pop()!;
    this.role = u.searchParams.get('role') === 'host' ? 'host' : 'guest';
    setTimeout(() => {
      this.readyState = FakeSocket.OPEN;
      relay.seat(this);
    }, 1);
  }

  addEventListener(kind: string, f: (e: { data?: unknown }) => void) {
    (this.listeners[kind] ??= []).push(f);
  }

  send(text: string) {
    if (this.readyState !== FakeSocket.OPEN) throw new Error('not open');
    relay.fromClient(this, text);
  }

  close() {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    relay.closed(this);
  }

  /** The relay closed it. */
  shut() {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.close();
    for (const f of this.listeners.close ?? []) f({});
  }

  arrive(text: string) {
    if (this.readyState !== FakeSocket.OPEN) return;
    for (const f of this.listeners.message ?? []) f({ data: text });
  }
}

/** One player: their Online, and everything it told them. */
class Player {
  lobby: LobbyState[] = [];
  starts: RoundInfo[] = [];
  left: boolean[] = [];
  asked = 0;
  online: Online;

  constructor(code: string, role: Role, opts: { seed?: number; delay?: number } = {}) {
    const events: OnlineEvents = {
      lobby: (s) => this.lobby.push(s),
      start: (info) => this.starts.push(info),
      peerLeft: (lost) => this.left.push(lost),
      wantsAgain: () => this.asked++,
    };
    this.online = new Online(code, role, events, { hostWho: 'kev', ...opts });
  }

  get now(): LobbyState | undefined {
    return this.lobby[this.lobby.length - 1];
  }
}

const CODE = 'ABCDEFGH';

/** A host and a guest at the door; the guest has not yet said they are ready. */
function pair(opts: { seed?: number; delay?: number } = {}): [Player, Player] {
  const host = new Player(CODE, 'host', opts);
  vi.advanceTimersByTime(20);
  const guest = new Player(CODE, 'guest', opts);
  vi.advanceTimersByTime(20);
  return [host, guest];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { href: 'http://game.test/play/' });
  vi.stubGlobal('WebSocket', FakeSocket);
  relay = new Relay();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('playing a mate online', () => {
  test('both start the same round once the guest is ready', () => {
    const [host, guest] = pair();
    expect(host.now).toEqual({ kind: 'door' });
    expect(guest.now).toEqual({ kind: 'door' });
    // Nothing starts while the guest is still reading the keys.
    vi.advanceTimersByTime(5000);
    expect(host.starts).toHaveLength(0);
    guest.online.ready();
    expect(guest.now).toEqual({ kind: 'joined' });
    vi.advanceTimersByTime(2000);
    expect(host.now).toEqual({ kind: 'joined' });
    expect(host.starts).toHaveLength(1);
    expect(guest.starts).toEqual(host.starts);
    expect(host.starts[0]).toMatchObject({ round: 1, hostWho: 'kev' });
    expect(host.starts[0].seed).toBeGreaterThan(0);
    expect(host.online.seat).toBe(0);
    expect(guest.online.seat).toBe(1);
  });

  test('the delay is planned from the slower replies, not the single slowest', () => {
    // Replies to the host's five pings take 40, 10, 30, 20 and then 400 ms.
    const slow = [40, 10, 30, 20, 400];
    relay.latency = (from, text) => {
      const m = /^\{"t":"pong","n":(\d)\}$/.exec(text);
      return from === 'guest' && m ? slow[Number(m[1]) - 1] : 0;
    };
    const [host, guest] = pair();
    guest.online.ready();
    vi.advanceTimersByTime(3000);
    expect(host.starts).toHaveLength(1);
    expect(host.starts[0].delay).toBe(delayFor(40));
    expect(host.starts[0].delay).not.toBe(delayFor(400));
    expect(guest.starts[0].delay).toBe(host.starts[0].delay);
  });

  test('another round starts only once both have asked', () => {
    const [host, guest] = pair({ seed: 7, delay: 4 });
    guest.online.ready();
    vi.advanceTimersByTime(100);
    expect(host.starts).toHaveLength(1);
    host.online.again();
    vi.advanceTimersByTime(3000);
    expect(guest.asked).toBe(1);
    expect(host.starts).toHaveLength(1);
    expect(guest.starts).toHaveLength(1);
    guest.online.again();
    vi.advanceTimersByTime(3000);
    expect(host.asked).toBe(1);
    expect(host.starts.map((s) => s.round)).toEqual([1, 2]);
    expect(guest.starts).toEqual(host.starts);
    // Asking twice does not count twice.
    host.online.again();
    host.online.again();
    vi.advanceTimersByTime(3000);
    expect(guest.asked).toBe(2);
    expect(host.starts).toHaveLength(2);
  });

  test('a host who gives up at the door is not mistaken for a stale link', () => {
    const [host, guest] = pair();
    host.online.close();
    vi.advanceTimersByTime(100);
    expect(guest.now).toEqual({ kind: 'failed', why: 'left' });
    expect(guest.left).toHaveLength(0);
  });

  test('a guest who goes before the round puts the host back to waiting', () => {
    const [host, guest] = pair();
    guest.online.close();
    vi.advanceTimersByTime(100);
    expect(host.now).toEqual({ kind: 'waiting' });
    // And the next guest gets in.
    const next = new Player(CODE, 'guest');
    vi.advanceTimersByTime(20);
    next.online.ready();
    vi.advanceTimersByTime(2000);
    expect(host.starts).toHaveLength(1);
    expect(next.starts).toEqual(host.starts);
  });

  test('when one copy of the game is older, both players are told', () => {
    // Each side's hello arrives claiming a build the other does not have.
    relay.rewrite = (from, text) => text.replace(/"build":"[^"]*"/, `"build":"${from}-build"`);
    const [host, guest] = pair();
    vi.advanceTimersByTime(1000);
    expect(guest.now).toEqual({ kind: 'failed', why: 'version' });
    expect(host.now).toEqual({ kind: 'failed', why: 'version' });
    expect(host.starts).toHaveLength(0);
  });

  test('a link to a room nobody opened, or one already full, says so', () => {
    const lost = new Player('ZZZZZZZZ', 'guest');
    vi.advanceTimersByTime(20);
    expect(lost.now).toEqual({ kind: 'failed', why: 'nobody' });
    pair();
    const third = new Player(CODE, 'guest');
    vi.advanceTimersByTime(20);
    expect(third.now).toEqual({ kind: 'failed', why: 'full' });
  });

  test('a mate who leaves mid-match is reported once', () => {
    const [host, guest] = pair({ seed: 3, delay: 4 });
    guest.online.ready();
    vi.advanceTimersByTime(100);
    expect(host.starts).toHaveLength(1);
    guest.online.close();
    vi.advanceTimersByTime(100);
    expect(host.left).toEqual([false]);
    expect(host.online.peerHere).toBe(false);
  });
});

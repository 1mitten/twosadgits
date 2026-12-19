/**
 * One player's end of an online match: the connection to the relay, the few words exchanged
 * before a round starts, and the Lockstep that keeps the round itself in step.
 *
 * The host opens a room and sends a link. The guest opens the link. When both are in, the host
 * measures how long a message takes, picks a seed and says "start"; both then build the same
 * match and play it. After a round either may ask for another; the host starts it once both have.
 */
import type { Cmd, World } from '../sim/World';
import { Lockstep } from './Lockstep';
import { PROTOCOL, RELAY, delayFor, parsePeer, type PeerMsg, type Role } from './protocol';

declare const __BUILD__: string | undefined;
/** Which build of the game this is. Two players must have the same one. */
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

export type LobbyState =
  /** Reaching the relay. */
  | { kind: 'connecting' }
  /** Host: the room is open and the link can be sent. */
  | { kind: 'waiting' }
  /** Both are in the room, and the guest has yet to say they are ready. */
  | { kind: 'door' }
  /** Both are ready; the round is about to start. */
  | { kind: 'joined' }
  | { kind: 'failed'; why: FailReason };

/** Why a room could not be joined, or was given up on before anything started. */
export type FailReason = 'unreachable' | 'nobody' | 'full' | 'taken' | 'version' | 'left';

export interface RoundInfo {
  seed: number;
  delay: number;
  /** The housemate the host plays; the guest plays the other. */
  hostWho: 'kev' | 'baz';
  round: number;
}

export interface OnlineEvents {
  lobby(state: LobbyState): void;
  /** Build the match for this round, then call `attach` with it. */
  start(info: RoundInfo): void;
  /** The other player has gone, or the connection has. `lost` if it was the connection. */
  peerLeft(lost: boolean): void;
  /** The other player has asked for another round. */
  wantsAgain(): void;
}

export interface OnlineOptions {
  hostWho: 'kev' | 'baz';
  /** For tests: fixed seed and delay instead of a random seed and a measured delay. */
  seed?: number | null;
  delay?: number | null;
}

/** Where the relay is: beside the game, at `relay/` under whatever address the page is served from. */
export function relayUrl(code: string, role: Role): string {
  const base = new URL('relay/', location.href);
  base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  base.search = '';
  base.hash = '';
  return `${base.href}${code}?role=${role}`;
}

/**
 * The link the host sends: this page, with the room on the end. `origin` puts it at another
 * address for this same server, one the other player can reach.
 */
export function inviteLink(code: string, origin?: string | null): string {
  const u = new URL(location.href);
  if (origin) {
    const o = new URL(origin);
    u.protocol = o.protocol;
    u.hostname = o.hostname;
    // Set even when empty: a host without a port would otherwise keep this page's port.
    u.port = o.port;
  }
  u.search = '';
  u.hash = '';
  u.searchParams.set('join', code);
  return u.href;
}

/** A name that only ever means the computer it is typed on. */
export function isLocalName(hostname: string): boolean {
  return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(hostname);
}

/** Where an invite link made on this page should point. */
export interface LinkPlace {
  /**
   * `here`: this page's own address, which others can already reach (a deployed copy).
   * `public`: a tunnel to this computer from the internet (`npm run share`).
   * `network`: this computer's address on its own network: anyone on the same Wi-Fi.
   * `local`: nothing better was found; the link only works on this computer.
   */
  kind: 'here' | 'public' | 'network' | 'local';
  /** The address to use in place of this page's, if any. */
  origin: string | null;
  /** Other network addresses this computer has, in case the first is the wrong one. */
  others: string[];
}

function httpOrigin(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

/** Read what the local server said about where it can be reached (see server/devRelay.ts). */
export function pickLinkPlace(where: unknown): LinkPlace {
  const local: LinkPlace = { kind: 'local', origin: null, others: [] };
  if (typeof where !== 'object' || where === null) return local;
  const w = where as { public?: unknown; network?: unknown };
  const pub = httpOrigin(w.public);
  if (pub) return { kind: 'public', origin: pub, others: [] };
  const network = Array.isArray(w.network) ? w.network.map(httpOrigin).filter((o): o is string => o !== null) : [];
  if (network.length === 0) return local;
  return { kind: 'network', origin: network[0], others: network.slice(1, 3) };
}

/**
 * A page at localhost makes links that lead the other player back to their own computer.
 * Ask the server this page came from for an address they can reach instead.
 */
export async function findLinkPlace(): Promise<LinkPlace> {
  if (!isLocalName(location.hostname)) return { kind: 'here', origin: null, others: [] };
  try {
    const r = await fetch(new URL('relay/where', location.href), { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return pickLinkPlace(null);
    return pickLinkPlace(await r.json());
  } catch {
    return pickLinkPlace(null);
  }
}

const PINGS = 5;

/**
 * The round trip to plan for, from the ones measured: the slower end, but not the single
 * slowest, so one reply held up by a busy page does not slow the whole round.
 */
export function planTrip(trips: readonly number[]): number {
  if (trips.length === 0) return 200;
  const sorted = trips.slice().sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.75)];
}

export class Online {
  readonly seat: 0 | 1;
  /** The round being played, if one is. */
  lock: Lockstep | null = null;
  round = 0;
  /** Whether the other player is in the room. */
  peerHere = false;
  iWantAgain = false;
  theyWantAgain = false;

  private ws: WebSocket;
  private seated = false;
  private shut = false;
  /** The other player's hello has arrived and was the right version. */
  private greeted = false;
  private saidHello = false;
  private pingSent = new Map<number, number>();
  private trips: number[] = [];
  private pingTimer = 0;
  private keepAlive = 0;
  private starting = false;
  private lastSaid = 0;

  constructor(
    readonly code: string,
    readonly role: Role,
    private readonly events: OnlineEvents,
    private readonly opts: OnlineOptions,
  ) {
    this.seat = role === 'host' ? 0 : 1;
    events.lobby({ kind: 'connecting' });
    const ws = (this.ws = new WebSocket(relayUrl(code, role)));
    ws.addEventListener('message', (e) => {
      if (typeof e.data === 'string') this.heard(e.data);
    });
    ws.addEventListener('close', () => this.dropped());
    ws.addEventListener('error', () => this.dropped());
    // An idle socket gets closed by whatever sits in between; a word now and then keeps it open
    // while the link is being sent, and on the result screen between rounds.
    this.keepAlive = window.setInterval(() => {
      if (this.seated && performance.now() - this.lastSaid > 15_000) this.say({ t: 'ping', n: 0 });
    }, 5_000);
  }

  /** The match for this round has been built: start keeping it in step. */
  attach(world: World, delay: number, stand: (w: World) => Cmd): Lockstep {
    const lock = new Lockstep(world, this.seat, delay, (m) => this.say(m), stand);
    if (!this.peerHere) lock.peerLeft();
    this.lock = lock;
    return lock;
  }

  /** Guest: "I'm in". Nothing starts until the guest has had a chance to read the keys. */
  ready() {
    if (this.role !== 'guest' || !this.seated || this.saidHello) return;
    this.greet();
  }

  /** Ask for another round. The host starts it once both have asked. */
  again() {
    if (this.iWantAgain || !this.peerHere) return;
    this.iWantAgain = true;
    this.say({ t: 'again' });
    this.maybeRestart();
  }

  close() {
    if (this.shut) return;
    this.shut = true;
    window.clearInterval(this.keepAlive);
    window.clearTimeout(this.pingTimer);
    this.lock?.peerLeft();
    try {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'bye' }));
      this.ws.close();
    } catch {
      // Already gone.
    }
  }

  private say(m: PeerMsg) {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(m));
    this.lastSaid = performance.now();
  }

  private heard(text: string) {
    if (this.shut) return;
    if (text.charCodeAt(0) === 33) {
      this.relaySaid(text);
      return;
    }
    const m = parsePeer(text);
    if (!m) return;
    switch (m.t) {
      case 'hello':
        if (m.v !== PROTOCOL || m.build !== BUILD) {
          // Say who we are first, so the other side finds out too instead of just seeing us go.
          if (!this.saidHello) this.say({ t: 'hello', v: PROTOCOL, build: BUILD });
          this.fail('version');
          return;
        }
        if (this.greeted) return;
        this.greeted = true;
        if (this.role === 'host') {
          this.events.lobby({ kind: 'joined' });
          this.measure();
        }
        break;
      case 'ping':
        this.say({ t: 'pong', n: m.n });
        break;
      case 'pong': {
        const at = this.pingSent.get(m.n);
        if (at !== undefined) this.trips.push(performance.now() - at);
        this.pingSent.delete(m.n);
        if (this.starting && this.trips.length >= PINGS) this.startRound();
        break;
      }
      case 'start':
        // Only the host says when, and only for the round after this one.
        if (this.role !== 'guest' || !this.greeted || m.round <= this.round) return;
        this.begin({ seed: m.seed, delay: m.delay, hostWho: m.who, round: m.round });
        break;
      case 'again':
        if (this.theyWantAgain) return;
        this.theyWantAgain = true;
        this.events.wantsAgain();
        this.maybeRestart();
        break;
      case 'bye':
        this.peerGone(false);
        break;
      default:
        this.lock?.receive(m);
    }
  }

  private relaySaid(word: string) {
    switch (word) {
      case RELAY.hi:
        this.seated = true;
        if (this.role === 'host') this.events.lobby({ kind: 'waiting' });
        else {
          // A guest is only seated when the host is in.
          this.peerHere = true;
          this.events.lobby({ kind: 'door' });
        }
        break;
      case RELAY.join:
        // A second visitor after the first has left mid-match is not let into that match.
        if (this.round > 0) return;
        this.peerHere = true;
        this.events.lobby({ kind: 'door' });
        this.greet();
        break;
      case RELAY.left:
        this.peerGone(false);
        break;
      case RELAY.nobody:
      case RELAY.full:
      case RELAY.taken:
        this.fail(word.slice(1) as 'nobody' | 'full' | 'taken');
        break;
      default:
        break;
    }
  }

  private greet() {
    this.saidHello = true;
    this.say({ t: 'hello', v: PROTOCOL, build: BUILD });
    if (this.role === 'guest') this.events.lobby({ kind: 'joined' });
  }

  /** Host: time a few messages there and back, then start. */
  private measure() {
    this.starting = true;
    this.trips = [];
    if (this.opts.delay) {
      this.startRound();
      return;
    }
    for (let i = 1; i <= PINGS; i++) {
      window.setTimeout(() => {
        if (!this.starting) return;
        this.pingSent.set(i, performance.now());
        this.say({ t: 'ping', n: i });
      }, (i - 1) * 60);
    }
    // Do not wait for ever on a reply that is not coming.
    this.pingTimer = window.setTimeout(() => this.startRound(), 1500);
  }

  private startRound() {
    if (!this.starting || this.shut || !this.peerHere) return;
    this.starting = false;
    window.clearTimeout(this.pingTimer);
    const trip = planTrip(this.trips);
    const info: RoundInfo = {
      seed: this.opts.seed ?? (crypto.getRandomValues(new Uint32Array(1))[0] || 1),
      delay: this.opts.delay ?? delayFor(trip),
      hostWho: this.opts.hostWho,
      round: this.round + 1,
    };
    this.say({ t: 'start', seed: info.seed, delay: info.delay, who: info.hostWho, round: info.round });
    this.begin(info);
  }

  private begin(info: RoundInfo) {
    this.round = info.round;
    this.iWantAgain = false;
    this.theyWantAgain = false;
    this.lock = null;
    this.events.start(info);
  }

  private maybeRestart() {
    if (this.role === 'host' && this.iWantAgain && this.theyWantAgain && this.peerHere) this.measure();
  }

  private peerGone(lost: boolean) {
    if (!this.peerHere) return;
    this.peerHere = false;
    this.starting = false;
    window.clearTimeout(this.pingTimer);
    this.lock?.peerLeft();
    if (this.round > 0) {
      this.events.peerLeft(lost);
      return;
    }
    // Nothing had started. A host goes back to waiting; a guest has nobody to wait for.
    this.greeted = false;
    this.saidHello = false;
    if (this.role === 'host') this.events.lobby({ kind: 'waiting' });
    else this.fail('left');
  }

  /** The socket closed without our asking. */
  private dropped() {
    if (this.shut) return;
    if (!this.seated) {
      this.fail('unreachable');
      return;
    }
    const had = this.peerHere || this.round > 0;
    this.shut = true;
    window.clearInterval(this.keepAlive);
    window.clearTimeout(this.pingTimer);
    this.peerHere = false;
    this.lock?.peerLeft();
    if (had) this.events.peerLeft(true);
    else this.events.lobby({ kind: 'failed', why: 'unreachable' });
  }

  private fail(why: FailReason) {
    if (this.shut) return;
    this.close();
    this.events.lobby({ kind: 'failed', why });
  }
}

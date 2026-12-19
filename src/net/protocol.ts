/**
 * What two browsers playing the same match say to each other, and what the relay in between
 * says to them. Kept free of the DOM and of Node so the game, the tests, the development relay
 * and the Cloudflare one can all share it.
 *
 * The relay knows nothing about the game: a room has a host seat and a guest seat, and whatever
 * one says is passed to the other. Its own few words start with "!", which nothing a player
 * sends may start with, so a player cannot fake them.
 */
import type { Cmd } from '../sim/World';

/** Bumped whenever the messages or the rules change in a way two versions could not share. */
export const PROTOCOL = 2;

/** Largest message the relay passes on. A saved match is the biggest thing sent, about 15 kB. */
export const MAX_MESSAGE = 96 * 1024;

/** Letters and digits that cannot be mistaken for one another when read out or typed. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_RE = /^[A-HJKMNP-Z2-9]{6,12}$/;

export type Role = 'host' | 'guest';

/** A room code: 8 characters, about 10^12 possibilities. */
export function newRoomCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let out = '';
  // Bytes above the largest multiple of the alphabet's length are thrown away, so no letter is favoured.
  const limit = 256 - (256 % ALPHABET.length);
  while (out.length < 8) {
    for (const b of random(16)) {
      if (b < limit && out.length < 8) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

/** Pull a room code out of whatever was pasted or typed: a bare code or a whole invite link. */
export function parseRoomCode(text: string): string | null {
  const t = text.trim();
  const fromLink = /[?&]join=([^&#]+)/i.exec(t);
  const code = (fromLink ? fromLink[1] : t).toUpperCase();
  return ROOM_RE.test(code) ? code : null;
}

// ---- the relay's side -----------------------------------------------------------------------

export type Verdict = 'ok' | 'taken' | 'nobody' | 'full';

/** Whether someone asking for a seat gets it. A room exists for as long as its host is in it. */
export function admit(role: Role, seats: { host: boolean; guest: boolean }): Verdict {
  if (role === 'host') return seats.host ? 'taken' : 'ok';
  if (!seats.host) return 'nobody';
  return seats.guest ? 'full' : 'ok';
}

/** Whether the relay passes a message on to the other seat. */
export function forwardable(data: unknown): data is string {
  return typeof data === 'string' && data.length > 0 && data.length <= MAX_MESSAGE && data.charCodeAt(0) !== 33;
}

/** The relay's own words. `hi` is said to whoever just sat down; the rest to whoever is left. */
export const RELAY = {
  hi: '!hi',
  join: '!join',
  left: '!left',
  taken: '!taken',
  nobody: '!nobody',
  full: '!full',
} as const;

// ---- the players' side ----------------------------------------------------------------------

export type PeerMsg =
  /** First thing each side says: which version it is, so two that differ do not try to play. */
  | { t: 'hello'; v: number; build: string }
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  /** Host only. `who` is the housemate the host plays; the guest gets the other. */
  | { t: 'start'; seed: number; delay: number; who: 'kev' | 'baz'; round: number }
  /** Commands for consecutive steps, the first of them for step `f`. */
  | { t: 'i'; f: number; c: number[] }
  /**
   * The sender's fingerprint of the match after `k` steps. `e` counts the host's copies the
   * guest has taken on, so a fingerprint made before the latest one can be told apart.
   */
  | { t: 'h'; k: number; x: number; e: number }
  /** Host only: the match as it stands after `k` steps, for a guest that has drifted. The `e`th such copy. */
  | { t: 'snap'; k: number; s: string; e: number }
  /** "Go again?" after a match. */
  | { t: 'again' }
  | { t: 'bye' };

const int = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Longest run of commands accepted in one message: ten seconds' worth. */
export const MAX_RUN = 600;
/** No match lasts this many steps (closing time is at 19,800). */
export const MAX_TICK = 200_000;

/** Read a message from the other player. Anything malformed is null: it came over a network. */
export function parsePeer(text: string): PeerMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'hello':
      return int(o.v, 0, 1e6) && typeof o.build === 'string' && o.build.length <= 64 ? { t: 'hello', v: o.v, build: o.build } : null;
    case 'ping':
    case 'pong':
      return int(o.n, 0, 1e9) ? { t: o.t, n: o.n } : null;
    case 'start':
      return int(o.seed, 1, 0xffffffff) && int(o.delay, 1, 240) && (o.who === 'kev' || o.who === 'baz') && int(o.round, 1, 1e6) ? { t: 'start', seed: o.seed, delay: o.delay, who: o.who, round: o.round } : null;
    case 'i':
      return int(o.f, 0, MAX_TICK) && Array.isArray(o.c) && o.c.length > 0 && o.c.length <= MAX_RUN && o.c.every(validCmd) ? { t: 'i', f: o.f, c: o.c as number[] } : null;
    case 'h':
      return int(o.k, 0, MAX_TICK) && int(o.x, 0, 0xffffffff) && int(o.e, 0, 1e6) ? { t: 'h', k: o.k, x: o.x, e: o.e } : null;
    case 'snap':
      return int(o.k, 0, MAX_TICK) && typeof o.s === 'string' && int(o.e, 1, 1e6) ? { t: 'snap', k: o.k, s: o.s, e: o.e } : null;
    case 'again':
      return { t: 'again' };
    case 'bye':
      return { t: 'bye' };
    default:
      return null;
  }
}

// ---- commands as small numbers --------------------------------------------------------------

/** One step's command in nine bits. */
export function encodeCmd(c: Cmd): number {
  const move = c.move > 0 ? 2 : c.move < 0 ? 0 : 1;
  const vert = c.vert > 0 ? 2 : c.vert < 0 ? 0 : 1;
  return move | (vert << 2) | (c.creep ? 16 : 0) | (c.interact ? 32 : 0) | (c.use ? 64 : 0) | (c.drop ? 128 : 0) | (c.shove ? 256 : 0);
}

export function decodeCmd(n: number): Cmd {
  return {
    move: (n & 3) - 1,
    vert: ((n >> 2) & 3) - 1,
    creep: (n & 16) !== 0,
    interact: (n & 32) !== 0,
    use: (n & 64) !== 0,
    drop: (n & 128) !== 0,
    shove: (n & 256) !== 0,
  };
}

export function validCmd(n: unknown): n is number {
  return int(n, 0, 511) && (n & 3) !== 3 && ((n >> 2) & 3) !== 3;
}

/**
 * How many steps late a command is applied, from the measured round trip in milliseconds.
 * It has to cover the trip one way, a margin for the trip varying, and the step a command may
 * wait to be sent with the next one. Both sides use the host's figure.
 */
export function delayFor(roundTripMs: number): number {
  const oneWay = Math.max(0, roundTripMs) / 2;
  return Math.max(3, Math.min(20, Math.ceil((oneWay + 25) / (1000 / 60)) + 1));
}

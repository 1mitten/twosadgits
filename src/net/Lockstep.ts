/**
 * Two machines, one match.
 *
 * Both run the same rules from the same seed and swap nothing but button presses. A press is
 * not applied at once: it is booked for a step a few ahead (`delay`), which gives it time to
 * reach the other machine, so both apply it on the same step. Neither machine takes a step
 * until it holds both players' commands for it.
 *
 * Now and then each side sends a fingerprint of its match. If they ever differ the host sends
 * its whole match across and the guest carries on from that.
 *
 * No DOM, no sockets: messages go out through `send` and come in through `receive`, so the
 * tests can put any sort of bad connection in between.
 */
import type { Cmd, SimEvent, World } from '../sim/World';
import { idleCmd } from '../sim/World';
import { MAX_TICK, decodeCmd, encodeCmd, type PeerMsg } from './protocol';

/** Steps between fingerprints: two seconds. */
export const HASH_EVERY = 120;
/** Commands are sent in pairs where possible, which halves the traffic. */
const SEND_EVERY = 2;
const IDLE = encodeCmd(idleCmd());

export class Lockstep {
  /** Steps taken so far, which is also the number of the next one. */
  tick = 0;
  /** Times the two copies were found to differ and the host's was sent across. */
  resyncs = 0;
  /** The other player has gone. `stand` plays their seat once their commands run out. */
  gone = false;
  /** Called on the guest after it has taken on the host's copy of the match. */
  onResync: () => void = () => {};

  private local: number[] = [];
  private remote: number[] = [];
  /** Number of the first step we do not yet hold the other player's command for. */
  private remoteNext: number;
  private localNext: number;
  private out: number[] = [];
  private outFrom: number;
  private held = false;
  private mine = new Map<number, number>();
  private theirs = new Map<number, number>();
  /** Fingerprints up to this step are not compared: a resync has already dealt with them. */
  private settled = 0;
  /**
   * How many times the host has sent its copy across (host), or the guest has taken one on
   * (guest). A fingerprint carries the guest's count when it was made, so the host can ignore
   * one the guest computed from its old copy before the new one arrived.
   */
  private epoch = 0;

  /**
   * @param seat  which player this machine is: 0 for the host, 1 for the guest
   * @param delay steps between pressing a button and it taking effect
   * @param stand plays the other seat if they leave (the computer opponent)
   */
  constructor(
    readonly world: World,
    readonly seat: 0 | 1,
    readonly delay: number,
    private readonly send: (m: PeerMsg) => void,
    private readonly stand?: (w: World) => Cmd,
  ) {
    // Nobody can have pressed anything for the first few steps, so both sides agree on idle.
    for (let i = 0; i < delay; i++) {
      this.local[i] = IDLE;
      this.remote[i] = IDLE;
    }
    this.localNext = delay;
    this.remoteNext = delay;
    this.outFrom = delay;
  }

  /** How many of the other player's commands are waiting to be used. */
  get lead(): number {
    return this.remoteNext - this.tick;
  }

  /**
   * Take one step if both players' commands for it are here. `sample` is asked for this
   * machine's command when one is due. Returns what happened, or null if still waiting.
   */
  step(sample: () => Cmd): SimEvent[] | null {
    if (this.localNext <= this.tick + this.delay) {
      const c = encodeCmd(sample());
      this.local[this.localNext++] = c;
      this.out.push(c);
    }
    let theirs = this.remote[this.tick];
    if (theirs === undefined) {
      if (!this.gone || !this.stand) return null;
      theirs = encodeCmd(this.stand(this.world));
    }
    const a = decodeCmd(this.local[this.tick] ?? IDLE);
    const b = decodeCmd(theirs);
    const w = this.world;
    w.step(this.seat === 0 ? [a, b] : [b, a]);
    const events = w.events;
    w.events = [];
    this.tick++;
    if (!this.gone && this.tick % HASH_EVERY === 0) {
      const x = w.hash();
      this.mine.set(this.tick, x);
      this.send({ t: 'h', k: this.tick, x, e: this.epoch });
      this.compare(this.tick);
    }
    return events;
  }

  /** Send the commands gathered since last time. Call once a frame, after stepping. */
  flush() {
    if (this.out.length === 0 || this.gone) return;
    // A lone command waits one frame for company, and no longer: the other side may need it.
    if (this.out.length < SEND_EVERY && !this.held) {
      this.held = true;
      return;
    }
    this.send({ t: 'i', f: this.outFrom, c: this.out });
    this.outFrom += this.out.length;
    this.out = [];
    this.held = false;
  }

  /** A message from the other player, already checked for shape by `parsePeer`. */
  receive(m: PeerMsg) {
    if (this.gone) return;
    switch (m.t) {
      case 'i': {
        // Messages arrive in order, so a run either carries on from what we hold or repeats it.
        if (m.f > this.remoteNext) return;
        for (let i = this.remoteNext - m.f; i < m.c.length && this.remoteNext < MAX_TICK; i++) this.remote[this.remoteNext++] = m.c[i];
        break;
      }
      case 'h':
        if (m.k <= this.settled || m.e < this.epoch) return;
        this.theirs.set(m.k, m.x);
        this.compare(m.k);
        // Fingerprints for steps we never reach must not pile up.
        if (this.theirs.size > 64) this.theirs.delete(this.theirs.keys().next().value as number);
        break;
      case 'snap':
        if (this.seat === 1) this.adopt(m.k, m.s, m.e);
        break;
      default:
        break;
    }
  }

  /** The other player has left, or the connection has gone. */
  peerLeft() {
    this.gone = true;
    this.out = [];
  }

  private compare(k: number) {
    if (k <= this.settled) return;
    const a = this.mine.get(k);
    const b = this.theirs.get(k);
    if (a === undefined || b === undefined) return;
    this.mine.delete(k);
    this.theirs.delete(k);
    if (a === b) return;
    this.resyncs++;
    // The guest waits to be told; only one copy can be the right one, and it is the host's.
    if (this.seat !== 0) return;
    this.settled = this.tick;
    this.epoch++;
    this.mine.clear();
    this.theirs.clear();
    this.send({ t: 'snap', k: this.tick, s: this.world.snapshot(), e: this.epoch });
  }

  /** Guest: take on the host's copy of the match as it stood after `k` steps. */
  private adopt(k: number, state: string, epoch: number) {
    // The host cannot be further on than the commands we have sent it allow, and copies come in order.
    if (k > this.localNext || k < this.settled || epoch <= this.epoch) return;
    try {
      this.world.restore(state);
    } catch {
      return;
    }
    this.tick = k;
    this.settled = k;
    this.epoch = epoch;
    this.mine.clear();
    this.theirs.clear();
    this.onResync();
  }
}

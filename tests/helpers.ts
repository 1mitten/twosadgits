import { Ai, type Difficulty } from '../src/sim/Ai';
import { World, idleCmd, type Cmd, type SimEvent } from '../src/sim/World';

export interface MatchLog {
  winner: number | null;
  time: number;
  money: [number, number];
  sprung: number;
  set: number;
  events: SimEvent[];
}

/** Two computer players, one whole match, no screen. */
export function runMatch(seed: number, a: Difficulty, b: Difficulty, keepEvents = false): MatchLog {
  const w = new World(seed);
  const ais = [new Ai(0, a, seed), new Ai(1, b, seed)];
  const log: MatchLog = { winner: null, time: 0, money: [0, 0], sprung: 0, set: 0, events: [] };
  let guard = 0;
  while (!w.result && guard++ < 60 * 600) {
    const cmds: [Cmd, Cmd] = [ais[0].update(w), ais[1].update(w)];
    w.step(cmds);
    for (const e of w.events) {
      if (e.type === 'sprung') log.sprung++;
      if (e.type === 'set') log.set++;
    }
    if (keepEvents) log.events.push(...w.events);
    ais[0].observe(w, w.events);
    ais[1].observe(w, w.events);
    w.events = [];
  }
  log.winner = w.result ? w.result.winner : null;
  log.time = w.t;
  log.money = [w.players[0].money, w.players[1].money];
  return log;
}

/** Step a world with fixed commands for a number of seconds. */
export function run(w: World, seconds: number, c0: Partial<Cmd> = {}, c1: Partial<Cmd> = {}): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    w.step([{ ...idleCmd(), ...c0 }, { ...idleCmd(), ...c1 }]);
    out.push(...w.events);
    w.events = [];
  }
  return out;
}

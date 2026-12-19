import { expect, test } from 'vitest';
import type { Difficulty } from '../src/sim/Ai';
import { CLOSING_TIME } from '../src/sim/World';
import { runMatch } from './helpers';

test('the same seed plays out the same way', () => {
  const a = runMatch(4242, 'crafty', 'git');
  const b = runMatch(4242, 'crafty', 'git');
  expect(a).toEqual(b);
});

test('200 matches all finish, and most end with someone at the bar', () => {
  const kinds: Difficulty[] = ['daft', 'crafty', 'git'];
  let decided = 0;
  let traps = 0;
  for (let s = 1; s <= 200; s++) {
    const r = runMatch(s * 31 + 7, kinds[s % 3], kinds[(s * 7) % 3]);
    expect(r.time).toBeLessThanOrEqual(CLOSING_TIME + 0.1);
    if (r.winner !== null) decided++;
    traps += r.sprung;
  }
  expect(decided).toBeGreaterThan(150);
  // Traps are part of every match, not a rarity.
  expect(traps / 200).toBeGreaterThan(1.5);
});

/** Share of decided matches won by `a`, with the starting seats swapped every other match. */
function winRate(a: Difficulty, b: Difficulty, n = 80): number {
  let wa = 0;
  let wb = 0;
  for (let s = 1; s <= n; s++) {
    const flip = s % 2 === 0;
    const r = flip ? runMatch(s * 13 + 5, b, a) : runMatch(s * 13 + 5, a, b);
    if (r.winner === null) continue;
    if ((r.winner === 0) !== flip) wa++;
    else wb++;
  }
  return wa / Math.max(1, wa + wb);
}

test('harder opponents are harder', () => {
  expect(winRate('crafty', 'daft')).toBeGreaterThan(0.65);
  expect(winRate('git', 'daft')).toBeGreaterThan(0.75);
  expect(winRate('git', 'crafty')).toBeGreaterThan(0.55);
});

test('neither end of the sofa is the lucky one', () => {
  let seat0 = 0;
  let seat1 = 0;
  for (let s = 1; s <= 120; s++) {
    const r = runMatch(s * 17 + 3, 'crafty', 'crafty');
    if (r.winner === 0) seat0++;
    else if (r.winner === 1) seat1++;
  }
  expect(Math.abs(seat0 - seat1) / (seat0 + seat1)).toBeLessThan(0.25);
});

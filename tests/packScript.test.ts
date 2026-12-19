import { describe, expect, test } from 'vitest';
import script from '../tools/blender/pack_character.py?raw';
import { CLIPS } from '../src/view/chars/CharacterRig';
import { BONE_ALIASES, FALLBACK, IN_PLACE } from '../src/view/chars/clips';
import { CHARACTER_HEIGHT } from '../src/view/chars/GltfCharacter';

/**
 * tools/blender/pack_character.py cannot import TypeScript, so it carries its own copy of the
 * clip list and friends. These tests are what keeps the two copies the same.
 */
function block(name: string, open: string, close: string): string {
  const start = script.indexOf(`\n${name} = ${open}`);
  expect(start, `${name} not found in pack_character.py`).toBeGreaterThanOrEqual(0);
  const from = start + name.length + 4;
  return script.slice(from, script.indexOf(close, from) + 1);
}

const strings = (text: string) => [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

describe('pack_character.py mirrors the game', () => {
  test('EXPECTED_CLIPS is CLIPS, in the same order', () => {
    expect(strings(block('EXPECTED_CLIPS', '[', ']'))).toEqual([...CLIPS]);
  });

  test('IN_PLACE is the same set', () => {
    expect(strings(block('IN_PLACE', '{', '}')).sort()).toEqual([...IN_PLACE].sort());
  });

  test('FALLBACK is the same table', () => {
    const pairs = [...block('FALLBACK', '{', '}').matchAll(/"([a-z_]+)":\s*"([a-z_]+)"/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(pairs)).toEqual({ ...FALLBACK });
    expect(pairs.length).toBe(Object.keys(FALLBACK).length);
  });

  test('default heights are the same', () => {
    const pairs = [...block('HEIGHTS', '{', '}').matchAll(/"([a-z]+)":\s*([0-9.]+)/g)].map((m) => [m[1], Number(m[2])]);
    expect(Object.fromEntries(pairs)).toEqual({ ...CHARACTER_HEIGHT });
  });

  test('bone aliases are the same', () => {
    expect(strings(block('HEAD_ALIASES', '[', ']'))).toEqual([...BONE_ALIASES.head]);
    expect(strings(block('RIGHT_HAND_ALIASES', '[', ']'))).toEqual([...BONE_ALIASES.rightHand]);
    expect(strings(block('HIPS_ALIASES', '[', ']'))).toEqual([...BONE_ALIASES.hips]);
  });
});

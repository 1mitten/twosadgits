import { describe, expect, test } from 'vitest';
import { CLIPS, restState, type CharState, type ClipName } from '../src/view/chars/CharacterRig';
import {
  FALLBACK,
  IN_PLACE,
  ONE_SHOT,
  asClipName,
  clipFor,
  fadeFor,
  fallbackChain,
  matchBone,
  normBoneName,
  normClipName,
  playbackFor,
  resolveClip,
} from '../src/view/chars/clips';
import type { ActionKind, StunKind } from '../src/sim/World';

const state = (over: Partial<CharState> = {}): CharState => ({ ...restState(), ...over });
const clip = (over: Partial<CharState> = {}) => clipFor(state(over)).clip;

/** Everything going on at once: each test below removes the top layer and checks what shows. */
const BUSY: Partial<CharState> = {
  stunKind: 'bonk',
  emote: 'laugh',
  action: 'search',
  groggy: true,
  onStairs: true,
  creeping: true,
  carrying: true,
  speed: 3,
};

describe('clipFor: priority', () => {
  test('standing still is idle, or carry_idle with something in hand', () => {
    expect(clipFor(state())).toEqual({ clip: 'idle', loop: true, timeScale: 1 });
    expect(clip({ carrying: true })).toBe('carry_idle');
  });

  test('stun beats everything', () => {
    expect(clip(BUSY)).toBe('hit_head');
  });

  test('emote beats action, groggy, stairs and movement', () => {
    expect(clip({ ...BUSY, stunKind: null })).toBe('laugh');
  });

  test('action beats groggy, stairs and movement', () => {
    expect(clip({ ...BUSY, stunKind: null, emote: 'none' })).toBe('search');
  });

  test('groggy beats stairs and movement', () => {
    expect(clip({ ...BUSY, stunKind: null, emote: 'none', action: null })).toBe('groggy');
  });

  test('stairs beat movement', () => {
    expect(clip({ ...BUSY, stunKind: null, emote: 'none', action: null, groggy: false })).toBe('climb');
  });

  test('creeping beats run and walk, but only while moving', () => {
    const rest = { ...BUSY, stunKind: null, emote: 'none', action: null, groggy: false, onStairs: false } as const;
    expect(clip(rest)).toBe('creep');
    expect(clip({ ...rest, speed: 1 })).toBe('creep');
    expect(clip({ ...rest, speed: 0 })).toBe('carry_idle');
    expect(clip({ creeping: true, speed: 0.1 })).toBe('idle');
  });

  test('speed picks idle, walk or run', () => {
    expect(clip({ speed: 0.15 })).toBe('idle');
    expect(clip({ speed: 0.2 })).toBe('walk');
    expect(clip({ speed: 2.4 })).toBe('walk');
    expect(clip({ speed: 2.41 })).toBe('run');
    expect(clip({ speed: 3.5 })).toBe('run');
  });

  test('a signed speed (moving left) counts the same as moving right', () => {
    expect(clip({ speed: -1.4 })).toBe('walk');
    expect(clip({ speed: -3.5 })).toBe('run');
    expect(clipFor(state({ speed: -1.4 })).timeScale).toBeCloseTo(1);
  });

  test('carrying changes the walk and the idle, not the run', () => {
    expect(clip({ carrying: true, speed: 1.4 })).toBe('carry_walk');
    expect(clip({ carrying: true, speed: 3 })).toBe('run');
    expect(clip({ carrying: true, speed: 0 })).toBe('carry_idle');
  });
});

describe('clipFor: mappings', () => {
  test('every stun kind has its clip', () => {
    const want: Record<StunKind, ClipName> = {
      bonk: 'hit_head',
      face: 'hit_face',
      nuts: 'hit_groin',
      slip: 'slip',
      tumble: 'tumble',
      soaked: 'soaked',
      weed: 'soaked',
      trip: 'trip',
      glued: 'glued',
      bounced: 'stunned',
      fall: 'slip',
      crash: 'trip',
    };
    for (const [kind, name] of Object.entries(want) as [StunKind, ClipName][]) {
      expect(clip({ stunKind: kind }), kind).toBe(name);
    }
  });

  test('every emote has its clip; pressed is a slump', () => {
    expect(clip({ emote: 'laugh' })).toBe('laugh');
    expect(clip({ emote: 'cheer' })).toBe('cheer');
    expect(clip({ emote: 'slump' })).toBe('slump');
    expect(clip({ emote: 'drink' })).toBe('drink');
    expect(clip({ emote: 'shove' })).toBe('shove');
    expect(clip({ emote: 'pressed' })).toBe('slump');
    expect(clip({ emote: 'none' })).toBe('idle');
  });

  test('every action has its clip', () => {
    const want: Record<ActionKind, ClipName> = {
      search: 'search',
      set: 'set',
      arm: 'set',
      disarm: 'set',
      fuse: 'set',
      fill: 'set',
      pickup: 'set',
      wee: 'wee',
      wash: 'wash',
      drink: 'drink',
      answer: 'set',
      stopcock: 'set',
      ride: 'set',
      chute: 'search',
    };
    for (const [kind, name] of Object.entries(want) as [ActionKind, ClipName][]) {
      expect(clip({ action: kind }), kind).toBe(name);
    }
  });

  test('clipFor only ever names a real clip', () => {
    const stuns: (StunKind | null)[] = [null, 'bonk', 'soaked', 'weed', 'face', 'slip', 'tumble', 'nuts', 'glued', 'trip', 'bounced'];
    for (const stunKind of stuns) {
      for (const speed of [0, 1, 3]) {
        for (const carrying of [false, true]) {
          expect(CLIPS).toContain(clip({ stunKind, speed, carrying }));
        }
      }
    }
  });
});

describe('clipFor: looping and timing', () => {
  test('hits, slips, tumbles and trips play once; the rest loop', () => {
    for (const kind of ['bonk', 'face', 'nuts', 'slip', 'tumble', 'trip'] as const) {
      expect(clipFor(state({ stunKind: kind })).loop, kind).toBe(false);
    }
    for (const kind of ['soaked', 'weed', 'glued', 'bounced'] as const) {
      expect(clipFor(state({ stunKind: kind })).loop, kind).toBe(true);
    }
    expect(clipFor(state({ speed: 1.4 })).loop).toBe(true);
    expect(clipFor(state({ action: 'search' })).loop).toBe(true);
    expect(clipFor(state({ emote: 'shove' })).loop).toBe(false);
    expect(clipFor(state({ emote: 'laugh' })).loop).toBe(true);
  });

  test('walking clips play at speed over the speed they were animated at', () => {
    expect(clipFor(state({ speed: 1.4 })).timeScale).toBeCloseTo(1);
    expect(clipFor(state({ speed: 2.1 })).timeScale).toBeCloseTo(1.5);
    expect(clipFor(state({ speed: 3.5 })).timeScale).toBeCloseTo(1);
    expect(clipFor(state({ speed: 2.8 })).timeScale).toBeCloseTo(0.8);
    expect(clipFor(state({ speed: 1.35, creeping: true })).timeScale).toBeCloseTo(1.35);
    expect(clipFor(state({ speed: 1.4, carrying: true })).timeScale).toBeCloseTo(1);
  });

  test('the rate is kept within a watchable range', () => {
    expect(clipFor(state({ speed: 0.2 })).timeScale).toBeCloseTo(0.5);
    expect(clipFor(state({ speed: 9, creeping: true })).timeScale).toBeCloseTo(1.8);
  });

  test('clips that do not travel ignore speed', () => {
    expect(clipFor(state({ speed: 3, action: 'search' })).timeScale).toBe(1);
    expect(clipFor(state({ speed: 3, stunKind: 'bonk' })).timeScale).toBe(1);
    expect(clipFor(state({ speed: 3, groggy: true })).timeScale).toBe(1);
  });

  test('on the stairs the climb follows speed and holds still when standing', () => {
    expect(clipFor(state({ onStairs: true, speed: 0 }))).toEqual({ clip: 'climb', loop: true, timeScale: 0 });
    expect(clipFor(state({ onStairs: true, speed: 1.6 })).timeScale).toBeCloseTo(1);
    expect(clipFor(state({ onStairs: true, speed: 2.3 })).timeScale).toBeGreaterThan(1);
  });

  test('hits cut in at once; everything else blends in 0.15 to 0.25 s', () => {
    expect(fadeFor('walk', 'hit_head')).toBe(0);
    expect(fadeFor('idle', 'slip')).toBe(0);
    expect(fadeFor(null, 'idle')).toBe(0);
    for (const [from, to] of [['idle', 'walk'], ['hit_groin', 'idle'], ['run', 'soaked']] as const) {
      expect(fadeFor(from, to)).toBeGreaterThanOrEqual(0.15);
      expect(fadeFor(from, to)).toBeLessThanOrEqual(0.25);
    }
  });
});

describe('fallback chain', () => {
  test('the chains are the documented ones', () => {
    expect(fallbackChain('idle')).toEqual(['idle']);
    expect(fallbackChain('run')).toEqual(['run', 'walk', 'idle']);
    expect(fallbackChain('creep')).toEqual(['creep', 'walk', 'idle']);
    expect(fallbackChain('climb')).toEqual(['climb', 'walk', 'idle']);
    expect(fallbackChain('carry_walk')).toEqual(['carry_walk', 'walk', 'idle']);
    expect(fallbackChain('carry_idle')).toEqual(['carry_idle', 'idle']);
    expect(fallbackChain('hit_head')).toEqual(['hit_head', 'hit_face', 'stunned', 'idle']);
    expect(fallbackChain('hit_groin')).toEqual(['hit_groin', 'stunned', 'idle']);
    expect(fallbackChain('tumble')).toEqual(['tumble', 'slip', 'stunned', 'idle']);
    expect(fallbackChain('soaked')).toEqual(['soaked', 'stunned', 'idle']);
    expect(fallbackChain('trip')).toEqual(['trip', 'slip', 'stunned', 'idle']);
    expect(fallbackChain('glued')).toEqual(['glued', 'search', 'idle']);
    expect(fallbackChain('groggy')).toEqual(['groggy', 'stunned', 'idle']);
    expect(fallbackChain('wee')).toEqual(['wee', 'idle']);
    expect(fallbackChain('wash')).toEqual(['wash', 'idle']);
    expect(fallbackChain('drink')).toEqual(['drink', 'idle']);
    expect(fallbackChain('laugh')).toEqual(['laugh', 'cheer', 'idle']);
    expect(fallbackChain('slump')).toEqual(['slump', 'idle']);
    expect(fallbackChain('shove')).toEqual(['shove', 'idle']);
    expect(fallbackChain('set')).toEqual(['set', 'search', 'idle']);
  });

  test('every clip reaches idle without going round in circles', () => {
    for (const c of CLIPS) {
      const chain = fallbackChain(c);
      expect(chain[0]).toBe(c);
      expect(chain[chain.length - 1], c).toBe('idle');
      expect(new Set(chain).size, c).toBe(chain.length);
    }
    expect(FALLBACK.idle).toBeUndefined();
  });

  test('resolveClip returns the clip itself when the model has it', () => {
    for (const c of CLIPS) expect(resolveClip(c, () => true)).toBe(c);
  });

  test('resolveClip walks the chain to the first clip the model has', () => {
    const having = (...names: ClipName[]) => (c: ClipName) => names.includes(c);
    expect(resolveClip('run', having('idle', 'walk'))).toBe('walk');
    expect(resolveClip('run', having('idle'))).toBe('idle');
    expect(resolveClip('hit_head', having('idle', 'stunned'))).toBe('stunned');
    expect(resolveClip('hit_head', having('idle', 'stunned', 'hit_face'))).toBe('hit_face');
    expect(resolveClip('tumble', having('idle', 'slip'))).toBe('slip');
    expect(resolveClip('glued', having('idle', 'stunned'))).toBe('idle');
    expect(resolveClip('laugh', having('cheer'))).toBe('cheer');
  });

  test('a model with only an idle can play every state', () => {
    for (const c of CLIPS) expect(resolveClip(c, (x) => x === 'idle')).toBe('idle');
  });

  test('resolveClip gives null when nothing on the chain exists', () => {
    expect(resolveClip('run', () => false)).toBeNull();
    expect(resolveClip('idle', (c) => c === 'walk')).toBeNull();
  });

  test('a fallback takes the loop flag and rate of the clip actually played', () => {
    // A run shown with the walk clip must be timed as a (fast) walk.
    expect(playbackFor('walk', 3.5)).toEqual({ loop: true, timeScale: 1.8 });
    // A head hit shown with the looping "stunned" clip must loop, not freeze on its last frame.
    expect(playbackFor('stunned', 0).loop).toBe(true);
    expect(playbackFor('idle', 3.5)).toEqual({ loop: true, timeScale: 1 });
  });

  test('the on-the-spot clips are the travelling ones', () => {
    expect([...IN_PLACE].sort()).toEqual(['carry_walk', 'climb', 'creep', 'run', 'walk']);
    for (const c of ONE_SHOT) expect(IN_PLACE.has(c)).toBe(false);
  });
});

describe('names from files', () => {
  test('clip names are matched whatever Blender did to them', () => {
    expect(asClipName('walk')).toBe('walk');
    expect(asClipName('Walk')).toBe('walk');
    expect(asClipName('Armature|walk')).toBe('walk');
    expect(asClipName('Armature|hit_groin')).toBe('hit_groin');
    expect(asClipName('walk.001')).toBe('walk');
    expect(asClipName('Armature|Carry_Walk.002')).toBe('carry_walk');
    expect(asClipName('Hit Head')).toBe('hit_head');
    expect(asClipName('hit-face')).toBe('hit_face');
    expect(asClipName('idle|Layer0')).toBe('idle');
    expect(asClipName('run_Armature')).toBe('run');
    expect(normClipName(' Armature|Idle.001 ')).toBe('idle');
  });

  test('names the game does not know are refused', () => {
    expect(asClipName('Armature|mixamo.com|Layer0')).toBeNull();
    expect(asClipName('walking')).toBeNull();
    expect(asClipName('')).toBeNull();
  });

  test('bone names lose their prefix, case and separators', () => {
    expect(normBoneName('mixamorig:RightHand')).toBe('righthand');
    expect(normBoneName('mixamorigRightHand')).toBe('righthand');
    expect(normBoneName('mixamorig1:Head')).toBe('head');
    expect(normBoneName('Hand.R')).toBe('handr');
    expect(normBoneName('hand_r')).toBe('handr');
    expect(normBoneName('R_Hand')).toBe('rhand');
  });

  test('the head and right hand are found in the usual rigs', () => {
    const hand = ['righthand', 'hand_r', 'hand.r', 'r_hand', 'handr'];
    const mixamo = ['mixamorigHips', 'mixamorigSpine', 'mixamorigHead', 'mixamorigHeadTop_End', 'mixamorigLeftHand', 'mixamorigRightHand', 'mixamorigRightHandIndex1'];
    expect(matchBone(mixamo, ['head'])).toBe('mixamorigHead');
    expect(matchBone(mixamo, hand)).toBe('mixamorigRightHand');
    expect(matchBone(['spine', 'head', 'hand.L', 'hand.R'], hand)).toBe('hand.R');
    expect(matchBone(['Bip01_Head', 'Bip01_L_Hand', 'Bip01_R_Hand'], hand)).toBe('Bip01_R_Hand');
    expect(matchBone(['Bip01_Head', 'Bip01_L_Hand', 'Bip01_R_Hand'], ['head'])).toBe('Bip01_Head');
    expect(matchBone(['DEF-hand.L', 'DEF-hand.R'], hand)).toBe('DEF-hand.R');
    expect(matchBone(['LeftHand', 'Spine'], hand)).toBeNull();
  });
});

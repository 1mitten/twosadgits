import { CLIPS, type CharState, type ClipName } from './CharacterRig';

/**
 * Which animation clip a character should be playing, and how.
 *
 * Kept free of Three.js on purpose: this is the part of an imported character that can go wrong
 * quietly (the wrong clip, a fallback that never ends), so it is plain data and plain functions
 * that the tests can run without a browser.
 */
export interface ClipChoice {
  clip: ClipName;
  /** False for one-shots, which play once and hold their last frame. */
  loop: boolean;
  /** Playback rate; follows ground speed for the walking clips so feet do not slide. */
  timeScale: number;
}

/** Below this ground speed (m/s) a character counts as standing still. */
export const MOVING_SPEED = 0.15;
/** Above this ground speed (m/s) a walk becomes a run. */
export const RUNNING_SPEED = 2.4;

/**
 * Clips that play once and hold their last frame (flat on the floor, doubled over…) until the
 * state changes. Everything else loops.
 */
export const ONE_SHOT: ReadonlySet<ClipName> = new Set<ClipName>([
  'hit_head',
  'hit_face',
  'hit_groin',
  'slip',
  'tumble',
  'trip',
  'shove',
]);

/** Clips that start on the frame of impact: cut straight to them, a blend would soften the hit. */
export const HIT_CLIPS: ReadonlySet<ClipName> = new Set<ClipName>(['hit_head', 'hit_face', 'hit_groin', 'slip', 'tumble', 'trip']);

/**
 * The ground speed (m/s) each travelling clip is assumed to have been animated at. Playback is
 * sped up or slowed down by actual speed over this, which is what keeps feet planted.
 */
export const CLIP_SPEED: Readonly<Partial<Record<ClipName, number>>> = {
  walk: 1.4,
  carry_walk: 1.4,
  run: 3.5,
  creep: 1.0,
  climb: 1.6,
};

/** Travelling clips: these must be animated on the spot, because the game moves the character. */
export const IN_PLACE: ReadonlySet<ClipName> = new Set<ClipName>(['walk', 'run', 'creep', 'climb', 'carry_walk']);

const MIN_RATE = 0.5;
const MAX_RATE = 1.8;

/**
 * What to play when a clip is not in the file: one step along the chain. Follow it repeatedly
 * and every clip ends at `idle`, so a model with nothing but an idle still works.
 */
export const FALLBACK: Readonly<Partial<Record<ClipName, ClipName>>> = {
  walk: 'idle',
  run: 'walk',
  creep: 'walk',
  climb: 'walk',
  carry_walk: 'walk',
  carry_idle: 'idle',
  search: 'idle',
  set: 'search',
  shove: 'idle',
  hit_head: 'hit_face',
  hit_face: 'stunned',
  hit_groin: 'stunned',
  slip: 'stunned',
  tumble: 'slip',
  soaked: 'stunned',
  trip: 'slip',
  glued: 'search',
  stunned: 'idle',
  groggy: 'stunned',
  wee: 'idle',
  wash: 'idle',
  drink: 'idle',
  laugh: 'cheer',
  cheer: 'idle',
  slump: 'idle',
};

/** The clip itself followed by everything it falls back to, in order. Always ends at `idle`. */
export function fallbackChain(clip: ClipName): ClipName[] {
  const chain: ClipName[] = [clip];
  let next = FALLBACK[clip];
  // The length guard only matters if someone edits FALLBACK into a loop.
  while (next !== undefined && !chain.includes(next) && chain.length <= CLIPS.length) {
    chain.push(next);
    next = FALLBACK[next];
  }
  return chain;
}

/**
 * The first clip along the fallback chain that the model actually has, or null if it has
 * none of them (a model with no usable animation at all).
 */
export function resolveClip(want: ClipName, has: (clip: ClipName) => boolean): ClipName | null {
  for (const c of fallbackChain(want)) if (has(c)) return c;
  return null;
}

/**
 * Loop flag and playback rate for a clip at a given ground speed. Separate from `clipFor`
 * because a fallback changes both: a run played with the walk clip needs the walk's rate, and a
 * missing one-shot that falls back to a looping clip should loop.
 */
export function playbackFor(clip: ClipName, speed: number): { loop: boolean; timeScale: number } {
  const loop = !ONE_SHOT.has(clip);
  const authored = CLIP_SPEED[clip];
  if (authored === undefined) return { loop, timeScale: 1 };
  const v = Math.abs(speed);
  // Standing on the stairs: hold the step rather than climbing on the spot.
  if (clip === 'climb' && v < MOVING_SPEED) return { loop, timeScale: 0 };
  return { loop, timeScale: Math.min(MAX_RATE, Math.max(MIN_RATE, v / authored)) };
}

/** Seconds to blend from one clip to the next. */
export function fadeFor(from: ClipName | null, to: ClipName): number {
  if (from === null || HIT_CLIPS.has(to)) return 0;
  // Getting back up off the floor reads better with a slightly longer blend.
  return HIT_CLIPS.has(from) ? 0.25 : 0.18;
}

function stunClip(kind: NonNullable<CharState['stunKind']>): ClipName {
  switch (kind) {
    case 'bonk':
      return 'hit_head';
    case 'face':
      return 'hit_face';
    case 'nuts':
      return 'hit_groin';
    case 'slip':
      return 'slip';
    case 'tumble':
      return 'tumble';
    case 'soaked':
    case 'weed':
      return 'soaked';
    case 'trip':
      return 'trip';
    case 'glued':
      return 'glued';
    case 'bounced':
      return 'stunned';
    // Off the drainpipe on to your back; out of the trolley on to your face.
    case 'fall':
      return 'slip';
    case 'crash':
      return 'trip';
  }
}

function emoteClip(emote: CharState['emote']): ClipName | null {
  switch (emote) {
    case 'laugh':
    case 'cheer':
    case 'slump':
    case 'drink':
    case 'shove':
      return emote;
    case 'pressed':
      return 'slump';
    case 'none':
      return null;
  }
}

function actionClip(action: NonNullable<CharState['action']>): ClipName {
  switch (action) {
    case 'search':
      return 'search';
    case 'wee':
      return 'wee';
    case 'wash':
      return 'wash';
    case 'drink':
      return 'drink';
    case 'set':
    case 'arm':
    case 'disarm':
    case 'fuse':
    case 'fill':
    case 'pickup':
    case 'answer':
    case 'stopcock':
    case 'ride':
      return 'set';
    case 'chute':
      return 'search';
  }
}

/** The clip a state asks for, before speed and fallbacks are considered. */
function wanted(s: CharState): ClipName {
  // Being knocked over beats everything: you cannot laugh or search while flat on your back.
  if (s.stunKind !== null) return stunClip(s.stunKind);
  // Arms in the air all the way down the street.
  if (s.riding) return 'cheer';
  const emote = emoteClip(s.emote);
  if (emote !== null) return emote;
  if (s.action !== null) return actionClip(s.action);
  if (s.groggy) return 'groggy';
  if (s.onStairs) return 'climb';
  const v = Math.abs(s.speed);
  if (v > MOVING_SPEED) {
    if (s.creeping) return 'creep';
    if (v > RUNNING_SPEED) return 'run';
    return s.carrying ? 'carry_walk' : 'walk';
  }
  return s.carrying ? 'carry_idle' : 'idle';
}

/**
 * Map what the character is doing to the clip that shows it.
 *
 * Priority: knocked over > emote > busy hands > groggy > stairs > moving > standing.
 */
export function clipFor(s: CharState): ClipChoice {
  const clip = wanted(s);
  return { clip, ...playbackFor(clip, s.speed) };
}

/**
 * Reduce an animation name from a file to the bare clip name: lower case, without Blender's
 * "Armature|" prefix or ".001" duplicate suffix, with spaces and dashes as underscores.
 */
export function normClipName(raw: string): string {
  const last = raw.split('|').pop() ?? raw;
  return last
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[._]\d{3,}$/, '')
    .replace(/^armature[._]|[._]armature$/, '');
}

/** The game clip an animation name from a file stands for, or null if it is not one of ours. */
export function asClipName(raw: string): ClipName | null {
  const known = CLIPS as readonly string[];
  // "Armature|walk" and "walk|Layer0" both turn up; the clip name can be any of the parts.
  for (const part of raw.split('|').reverse()) {
    const name = normClipName(part);
    if (known.includes(name)) return name as ClipName;
  }
  return null;
}

/**
 * Reduce a bone name to something comparable: lower case, no "mixamorig"/"mixamorig1:" prefix,
 * no separators. "mixamorig:RightHand", "Right_Hand" and "right.hand" all become "righthand".
 */
export function normBoneName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^mixamorig\d*/, '')
    .replace(/[\s._:|-]+/g, '');
}

/** Names the head and right-hand bones go by in the rigs people are likely to bring. */
export const BONE_ALIASES = {
  head: ['head'],
  rightHand: ['righthand', 'hand_r', 'hand.r', 'r_hand', 'handr'],
  hips: ['hips', 'pelvis', 'hip'],
} as const;

/**
 * Pick the name that matches one of the aliases, comparing normalised names. An exact match
 * wins; failing that a name that ends with an alias ("Bip01_R_Hand", "DEF-hand.R"). Earlier
 * names win ties, so pass them parent-first.
 */
export function matchBone(names: readonly string[], aliases: readonly string[]): string | null {
  const wanted = aliases.map(normBoneName);
  const normed = names.map(normBoneName);
  for (const w of wanted) {
    const i = normed.indexOf(w);
    if (i >= 0) return names[i];
  }
  for (const w of wanted) {
    const i = normed.findIndex((n) => n.endsWith(w));
    if (i >= 0) return names[i];
  }
  return null;
}

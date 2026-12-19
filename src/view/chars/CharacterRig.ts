import type * as THREE from 'three';
import type { ActionKind, StunKind } from '../../sim/World';

/** Which of the two housemates. */
export type Who = 'kev' | 'baz';

/** A short performance played on top of normal movement. */
export type Emote = 'none' | 'laugh' | 'cheer' | 'slump' | 'drink' | 'shove' | 'pressed';

/**
 * Everything a character needs to know to act this frame. The view fills it in from the sim;
 * a rig never reads the sim itself, so the code-built stand-ins and imported models are
 * interchangeable.
 */
export interface CharState {
  /** Ground speed in metres a second (0 when standing). */
  speed: number;
  creeping: boolean;
  onStairs: boolean;
  /** In the shopping trolley. */
  riding: boolean;
  /** What the hands are busy with, and how far through it is (0…1). */
  action: ActionKind | null;
  actionT: number;
  /** What knocked them over, seconds since it happened, and how long it lasts. */
  stunKind: StunKind | null;
  stunT: number;
  stunTotal: number;
  groggy: boolean;
  carrying: boolean;
  wet: boolean;
  minging: boolean;
  /** Fingers in a mousetrap. */
  snapped: boolean;
  /** An empty bucket is sitting on their head. */
  bucketHead: boolean;
  emote: Emote;
  /** Seconds since the emote started. */
  emoteT: number;
}

export const restState = (): CharState => ({
  speed: 0,
  creeping: false,
  onStairs: false,
  riding: false,
  action: null,
  actionT: 0,
  stunKind: null,
  stunT: 0,
  stunTotal: 0,
  groggy: false,
  carrying: false,
  wet: false,
  minging: false,
  snapped: false,
  bucketHead: false,
  emote: 'none',
  emoteT: 0,
});

/**
 * A character the view can place and animate.
 *
 * `root` stands on the floor at its origin and faces +X; the view moves it, turns it (rotation.y)
 * and may tilt or squash it for effect. Height is about 1.7 m.
 */
export interface CharacterRig {
  readonly who: Who;
  readonly root: THREE.Group;
  /** Right hand: carried objects are parented here. */
  readonly hand: THREE.Object3D;
  /** Top of the head: buckets, birds and stars are parented here. */
  readonly head: THREE.Object3D;
  update(dt: number, s: CharState): void;
  dispose(): void;
}

/**
 * Animation clip names an imported model is expected to carry. Missing ones fall back along
 * the listed chain, ending at `idle`.
 */
export const CLIPS = [
  'idle',
  'walk',
  'run',
  'creep',
  'climb',
  'search',
  'set',
  'carry_idle',
  'carry_walk',
  'shove',
  'hit_head',
  'hit_face',
  'hit_groin',
  'slip',
  'tumble',
  'soaked',
  'trip',
  'glued',
  'stunned',
  'groggy',
  'wee',
  'wash',
  'drink',
  'laugh',
  'cheer',
  'slump',
] as const;
export type ClipName = (typeof CLIPS)[number];

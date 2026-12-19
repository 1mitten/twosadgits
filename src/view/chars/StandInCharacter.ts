import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ActionKind, StunKind } from '../../sim/World';
import type { CharacterRig, CharState, Emote, Who } from './CharacterRig';

/**
 * The code-built Kev and Baz: jointed primitives, animated entirely from CharState.
 *
 * How it is put together:
 *  - a small joint tree (pelvis → spine → chest → head, two arms, two legs) under `body`;
 *  - a pose is a flat record of joint angles (see CH), written by plain functions;
 *  - poses are blended channel by channel; discrete changes cross-fade from the last pose;
 *  - after posing, the figure is dropped onto the floor by its lowest point, so crouches,
 *    tiptoes and lying down never need hand-tuned heights;
 *  - hair and tie are little pendulums that follow along afterwards.
 *
 * The house is always seen from +Z, so "towards the camera" is worked out from root.rotation.y.
 */

// ---------------------------------------------------------------------------------------------
// Small maths
// ---------------------------------------------------------------------------------------------

const PI = Math.PI;
const TAU = PI * 2;
const HALF = PI / 2;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const damp = (cur: number, target: number, rate: number, dt: number) => target + (cur - target) * Math.exp(-rate * dt);
const frac = (v: number) => v - Math.floor(v);

/** 0→1 between a and b, eased both ends. */
const sm = (t: number, a: number, b: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
/** 0→1 between a and b, accelerating: things that fall. */
const accel = (t: number, a: number, b: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x;
};
/** 0→1 between a and b, fast then settling. */
const decel = (t: number, a: number, b: number) => {
  const x = 1 - clamp01((t - a) / (b - a));
  return 1 - x * x;
};
/** 0→1 between a and b with an overshoot: things that snap. */
const snap = (t: number, a: number, b: number) => {
  const x = clamp01((t - a) / (b - a)) - 1;
  return 1 + 2.4 * x * x * x + 1.4 * x * x;
};
/** 0→1→0 between a and b. */
const hump = (t: number, a: number, b: number) => Math.sin(PI * clamp01((t - a) / (b - a)));
/** A flick that starts from rest at t0, kicks out and rings down; 0 before t0. */
const flick = (t: number, t0: number, hz: number, decay: number) => (t < t0 ? 0 : Math.exp(-decay * (t - t0)) * Math.sin(TAU * hz * (t - t0)));
/** A boing that starts at 1 at t0 and rings down; 0 before t0. */
const ring = (t: number, t0: number, hz: number, decay: number) => (t < t0 ? 0 : Math.exp(-decay * (t - t0)) * Math.cos(TAU * hz * (t - t0)));

// ---------------------------------------------------------------------------------------------
// Poses
// ---------------------------------------------------------------------------------------------

/**
 * Pose channels. Angles are radians and "flexion positive": every P (pitch) curls the figure
 * up or swings the limb forward, so a foetal ball is all positive numbers.
 *   P  pitch in the side-on plane      A  limb lifted out sideways from the body
 *   T  limb twisted inwards            Y  turned towards the camera
 *   R  leant towards the camera        knee / elbow  bend
 * Sideways channels are camera-relative because the viewer cannot tell left from right.
 */
const CH = [
  // whole figure: offsets happen after it has been stood on the floor; squash is vertical
  'offX', 'offY', 'offZ', 'squash',
  'hipX', 'hipZ', 'pelvisP', 'pelvisY', 'pelvisR',
  'spineP', 'spineY', 'spineR', 'chestP',
  'headP', 'headY', 'headR',
  'armLP', 'armLA', 'armLT', 'elbowL', 'handLP',
  'armRP', 'armRA', 'armRT', 'elbowR', 'handRP',
  'legLP', 'legLA', 'legLT', 'kneeL', 'footL',
  'legRP', 'legRA', 'legRT', 'kneeR', 'footR',
  // face
  'eyeOpen', 'eyeCross', 'pupil', 'lookY', 'lookZ',
  'browTilt', 'browUp',
  'mouthCurve', 'mouthOpen', 'mouthWide', 'teeth', 'tongue',
] as const;
type Ch = (typeof CH)[number];
type Pose = Record<Ch, number>;

function newPose(): Pose {
  const p = {} as Pose;
  for (const k of CH) p[k] = 0;
  return p;
}
function copyPose(dst: Pose, src: Pose): void {
  for (let i = 0; i < CH.length; i++) {
    const k = CH[i];
    dst[k] = src[k];
  }
}
function lerpPose(dst: Pose, src: Pose, w: number): void {
  for (let i = 0; i < CH.length; i++) {
    const k = CH[i];
    dst[k] += (src[k] - dst[k]) * w;
  }
}

/** Body measurements in metres. */
interface Dims {
  thigh: number;
  shin: number;
  /** Ankle joint above the sole. */
  ankle: number;
  /** Hip joints below and either side of the pelvis joint. */
  hipDrop: number;
  hipW: number;
  /** Pelvis → waist joint → chest joint → shoulders / base of the skull. */
  waist: number;
  belly: number;
  shoulderY: number;
  shoulderW: number;
  neckY: number;
  upper: number;
  fore: number;
  /** Head joint to the middle of the head, and the head's half height. */
  headC: number;
  headHalf: number;
  /** Rough radii used to rest the figure on the floor. */
  chestR: number;
  bumR: number;
  /** Derived. */
  leg: number;
  pelvisH: number;
}

function dimsFor(who: Who): Dims {
  const d =
    who === 'kev'
      ? { thigh: 0.41, shin: 0.38, ankle: 0.1, hipDrop: 0.03, hipW: 0.085, waist: 0.07, belly: 0.2, shoulderY: 0.17, shoulderW: 0.195, neckY: 0.245, upper: 0.3, fore: 0.26, headC: 0.175, headHalf: 0.17, chestR: 0.1, bumR: 0.105 }
      : { thigh: 0.33, shin: 0.31, ankle: 0.1, hipDrop: 0.03, hipW: 0.1, waist: 0.07, belly: 0.19, shoulderY: 0.16, shoulderW: 0.245, neckY: 0.255, upper: 0.26, fore: 0.23, headC: 0.175, headHalf: 0.16, chestR: 0.165, bumR: 0.125 };
  const leg = d.thigh + d.shin + d.ankle;
  return { ...d, leg, pelvisH: leg + d.hipDrop };
}

/** What a pose function may read besides its own arguments. */
interface Ctx {
  kev: boolean;
  D: Dims;
  /** Seconds this rig has been alive, plus a per-character offset so the two never sync. */
  time: number;
  /** 0…1: a bucket is over the head. */
  bucket: number;
}

type Key = (p: Pose, c: Ctx, a: number) => void;

const SCRATCH = newPose();

/** Ease `p` towards a key pose (written on top of the standing pose) by weight w. */
function to(p: Pose, c: Ctx, key: Key, w: number, a = 0): void {
  if (w <= 0) return;
  stand(SCRATCH, c);
  key(SCRATCH, c, a);
  if (w >= 1) copyPose(p, SCRATCH);
  else lerpPose(p, SCRATCH, w);
}

// --- pose-writing shorthands -------------------------------------------------------------------

function arms(p: Pose, pitch: number, out: number, twist: number, elbow: number): void {
  p.armLP = p.armRP = pitch;
  p.armLA = p.armRA = out;
  p.armLT = p.armRT = twist;
  p.elbowL = p.elbowR = elbow;
}
function armL(p: Pose, pitch: number, out: number, twist: number, elbow: number): void {
  p.armLP = pitch;
  p.armLA = out;
  p.armLT = twist;
  p.elbowL = elbow;
}
function armR(p: Pose, pitch: number, out: number, twist: number, elbow: number): void {
  p.armRP = pitch;
  p.armRA = out;
  p.armRT = twist;
  p.elbowR = elbow;
}
function legs(p: Pose, pitch: number, knee: number, out = 0, twist = 0): void {
  p.legLP = p.legRP = pitch;
  p.kneeL = p.kneeR = knee;
  p.legLA = p.legRA = out;
  p.legLT = p.legRT = twist;
}
/** Angle the boots so the soles sit at world pitch w (0 = flat, negative = up on the toes). */
function plant(p: Pose, wL = 0, wR = wL): void {
  p.footL = wL + p.pelvisP - p.legLP + p.kneeL;
  p.footR = wR + p.pelvisP - p.legRP + p.kneeR;
}
/** Bend the right elbow so the forearm is level and whatever is in the fist stays upright. */
function levelForearm(p: Pose): void {
  p.elbowR = HALF - p.armRP + p.pelvisP + p.spineP + p.chestP;
}
/** Height of the pelvis joint above the floor when the feet are planted. */
function pelvisHeight(p: Pose, D: Dims): number {
  const tl = p.legLP - p.pelvisP;
  const tr = p.legRP - p.pelvisP;
  const l = D.thigh * Math.cos(tl) + D.shin * Math.cos(tl - p.kneeL);
  const r = D.thigh * Math.cos(tr) + D.shin * Math.cos(tr - p.kneeR);
  return D.hipDrop + D.ankle + Math.max(l, r);
}
/**
 * Two-bone reach: put both hands on a point in the body's side-on plane (x forward, y up,
 * measured from the pelvis joint), given the torso pose already written. `gap` is how far
 * each hand stays from the centre line.
 */
function reach(p: Pose, c: Ctx, x: number, y: number, gap: number): void {
  const D = c.D;
  const a = p.pelvisP;
  const b = a + p.spineP;
  const lean = b + p.chestP;
  const dx = x - (D.waist * Math.sin(a) + D.belly * Math.sin(b) + D.shoulderY * Math.sin(lean));
  const dy = y - (D.waist * Math.cos(a) + D.belly * Math.cos(b) + D.shoulderY * Math.cos(lean));
  const far = Math.hypot(dx, dy);
  const inward = Math.asin(clamp((D.shoulderW - gap) / Math.max(far, 0.2), -0.3, 0.75));
  const u = D.upper * Math.cos(inward);
  const f = (D.fore + 0.075) * Math.cos(inward);
  const d = clamp(far, Math.abs(u - f) + 0.02, u + f - 0.004);
  const aim = Math.atan2(dx, -dy);
  const alpha = Math.acos(clamp((u * u + d * d - f * f) / (2 * u * d), -1, 1));
  const elbow = PI - Math.acos(clamp((u * u + f * f - d * d) / (2 * u * f), -1, 1));
  arms(p, aim - alpha + lean, -inward, 0, elbow);
}
/** The same, for a point fixed to the pelvis (fx forward, fy up in the pelvis's own frame). */
function reachPelvis(p: Pose, c: Ctx, fx: number, fy: number, gap: number): void {
  const a = p.pelvisP;
  reach(p, c, fx * Math.cos(a) + fy * Math.sin(a), -fx * Math.sin(a) + fy * Math.cos(a), gap);
}
function face(p: Pose, eyeOpen: number, browTilt: number, browUp: number, mouthCurve: number, mouthOpen: number, mouthWide = 1): void {
  p.eyeOpen = eyeOpen;
  p.browTilt = browTilt;
  p.browUp = browUp;
  p.mouthCurve = mouthCurve;
  p.mouthOpen = mouthOpen;
  p.mouthWide = mouthWide;
}

// --- the standing pose everything starts from ---------------------------------------------------

function stand(p: Pose, c: Ctx): void {
  for (let i = 0; i < CH.length; i++) p[CH[i]] = 0;
  p.pupil = 1;
  // Cheat the body a little towards the audience, as on a stage.
  p.pelvisY = 0.36;
  p.headY = 0.12;
  if (c.kev) {
    // Lanky slouch, gormless and slack-jawed.
    p.spineP = 0.05;
    p.chestP = 0.1;
    p.headP = -0.07;
    arms(p, 0, 0.06, 0.1, 0.16);
    face(p, 0.9, 0, 0.3, 0, 0.16, 0.7);
  } else {
    // Square-on, arms held off the puffer jacket, permanent scowl.
    p.spineP = 0.03;
    p.chestP = 0.04;
    arms(p, 0, 0.2, 0.15, 0.3);
    legs(p, 0, 0, 0.05);
    face(p, 0.82, 0.75, 0, -0.85, 0, 0.9);
  }
}

const kStand: Key = () => {};

// --- locomotion ---------------------------------------------------------------------------------

function idle(p: Pose, c: Ctx): void {
  stand(p, c);
  const t = c.time;
  const breath = Math.sin(t * 1.7);
  p.chestP -= 0.018 * breath;
  p.headP += 0.012 * breath;
  p.armLA += 0.012 * breath;
  p.armRA += 0.012 * breath;
  // Slow shift of weight from one leg to the other.
  const sway = Math.sin(t * 0.47);
  p.hipZ = 0.022 * sway;
  p.pelvisR = 0.035 * sway;
  p.spineR = -0.045 * sway;
  p.legLA += 0.035 * sway;
  p.legRA -= 0.035 * sway;
  p.kneeL += 0.06 * Math.max(0, sway);
  p.kneeR += 0.06 * Math.max(0, -sway);
  // Now and then: a look round…
  const lookT = frac(t / 7.3);
  const look = hump(lookT, 0.62, 0.86);
  const dir = Math.sin(sm(lookT, 0.62, 0.86) * TAU);
  p.headY += 0.75 * look * dir;
  p.lookZ = 0.9 * look * dir;
  p.spineY = 0.15 * look * dir;
  // …and a scratch: Kev his head, Baz his backside.
  const itchT = frac(t / 11.9 + 0.3);
  const itch = sm(itchT, 0.7, 0.75) * (1 - sm(itchT, 0.9, 0.95));
  const rub = Math.sin(t * 21);
  if (c.kev) {
    p.armLP = mix(p.armLP, 2.55, itch);
    p.armLA = mix(p.armLA, 0.45, itch);
    p.armLT = mix(p.armLT, 0.5, itch);
    p.elbowL = mix(p.elbowL, 2.25 + 0.14 * rub, itch);
    p.headR -= 0.12 * itch;
    p.lookY = 0.6 * itch;
  } else {
    p.armRP = mix(p.armRP, -0.55, itch);
    p.armRT = mix(p.armRT, 0.9, itch);
    p.elbowR = mix(p.elbowR, 0.95 + 0.12 * rub, itch);
    p.pelvisP -= 0.05 * itch;
  }
  plant(p);
}

/**
 * One leg of a gait. th is the leg's phase: 0 is mid-swing (passing under, moving forward),
 * ½π the heel strike, π mid-stance, 1½π the toe-off.
 */
function stride(p: Pose, right: boolean, th: number, swing: number, kneeLift: number, hipLift: number, stanceKnee: number, toe: number, toeBias: number): void {
  const s = Math.sin(th);
  const up = Math.max(0, Math.cos(th));
  const lift = up * up;
  // Hips are relative to the pelvis, so take its lean back out: legs swing about the vertical.
  const hip = swing * s + hipLift * lift + p.pelvisP;
  const knee = stanceKnee + kneeLift * lift;
  // World pitch of the sole: toes up into the heel strike, heel peeling off at the back.
  const sole = toe * s + toeBias - 0.5 * toe * lift;
  const foot = sole + p.pelvisP - hip + knee;
  if (right) {
    p.legRP = hip;
    p.kneeR = knee;
    p.footR = foot;
  } else {
    p.legLP = hip;
    p.kneeL = knee;
    p.footL = foot;
  }
}

function walk(p: Pose, c: Ctx, th: number, stairs: number): void {
  stand(p, c);
  const s = Math.sin(th);
  p.pelvisY = 0.14 - 0.1 * s;
  p.spineY = 0.2 * s;
  p.pelvisP = 0.04 + 0.1 * stairs;
  p.headY = 0.1;
  if (c.kev) {
    // Loose and loping: long arms flapping, head nodding along.
    p.chestP += 0.04 * Math.cos(th * 2);
    p.headP += 0.05 * Math.cos(th * 2 + 0.8);
    armR(p, -0.55 * s, 0.08, 0.1, 0.25 + 0.3 * Math.max(0, -s));
    armL(p, 0.55 * s, 0.08, 0.1, 0.25 + 0.3 * Math.max(0, s));
  } else {
    // A stumpy, rolling stomp.
    p.pelvisR = 0.07 * Math.cos(th);
    p.spineR = -0.09 * Math.cos(th);
    armR(p, -0.38 * s, 0.24, 0.15, 0.4 + 0.15 * Math.max(0, -s));
    armL(p, 0.38 * s, 0.24, 0.15, 0.4 + 0.15 * Math.max(0, s));
  }
  stride(p, true, th, 0.4, 0.95 + 0.6 * stairs, 0.12 + 0.55 * stairs, 0.1, 0.3, -0.06);
  stride(p, false, th + PI, 0.4, 0.95 + 0.6 * stairs, 0.12 + 0.55 * stairs, 0.1, 0.3, -0.06);
}

function run(p: Pose, c: Ctx, th: number, stairs: number): void {
  stand(p, c);
  const s = Math.sin(th);
  p.pelvisY = 0.1 - 0.16 * s;
  p.spineY = 0.34 * s;
  p.pelvisP = 0.14 + 0.08 * stairs;
  p.spineP = 0.22;
  p.chestP = 0.14;
  p.headP = -0.3;
  p.headY = 0.08;
  // Big comic pump: fists to the chin and away behind.
  const reach = c.kev ? 1.25 : 1.05;
  armR(p, 0.1 - reach * s, c.kev ? 0.12 : 0.28, 0.25, 1.55 - 0.45 * s);
  armL(p, 0.1 + reach * s, c.kev ? 0.12 : 0.28, 0.25, 1.55 + 0.45 * s);
  stride(p, true, th, 0.78, 1.75, 0.4 + 0.3 * stairs, 0.28, 0.5, -0.25);
  stride(p, false, th + PI, 0.78, 1.75, 0.4 + 0.3 * stairs, 0.28, 0.5, -0.25);
  // Airborne at full stretch.
  p.offY = 0.12 * s * s;
  p.squash = 0.04 * Math.cos(th * 2);
  face(p, 1.05, c.kev ? -0.2 : 0.6, 0.3, c.kev ? 0 : -0.6, 0.5, 0.8);
}

/** Pantomime-burglar tiptoe. `go` is 0 standing still, 1 on the move. */
function creep(p: Pose, c: Ctx, th: number, go: number): void {
  stand(p, c);
  const s = Math.sin(th);
  p.pelvisY = 0.3;
  p.pelvisP = 0.16;
  p.spineP = 0.3;
  p.chestP = 0.3;
  p.headP = -0.5;
  p.headY = 0.35;
  // Paws up under the chin, bobbing with each step.
  armR(p, 0.95 + 0.12 * s * go, 0.12, 0.35, 2.05 - 0.1 * s * go);
  armL(p, 0.95 - 0.12 * s * go, 0.12, 0.35, 2.05 + 0.1 * s * go);
  p.handLP = p.handRP = 1.15;
  // Hang at the top of each step: that held knee is the whole joke.
  const hold = th - 0.42 * Math.sin(th * 2);
  stride(p, true, hold, 0.34 * go, 1.6 * go, 1.25 * go, 0.42, 0.1 * go, -0.62);
  stride(p, false, hold + PI, 0.34 * go, 1.6 * go, 1.25 * go, 0.42, 0.1 * go, -0.62);
  face(p, 1.25, -0.2, 0.7, 0, 0.12, 0.35);
  p.lookZ = 0.7 * Math.sin(c.time * 2.3);
}

// --- actions ------------------------------------------------------------------------------------

function actSearch(p: Pose, c: Ctx, u: number): void {
  const t = c.time;
  // Bent double, bum in the air.
  p.pelvisY = 0.3;
  p.pelvisP = 0.8;
  p.hipX = -0.12;
  legs(p, 0.94, 0.1, 0.1);
  p.spineP = 0.52;
  p.chestP = 0.4;
  const peek = hump(u, 0.46, 0.6);
  p.headP = 0.15 + 0.12 * Math.sin(t * 5.3) - 0.9 * peek;
  p.headY = 0.2 + 0.9 * peek;
  // Both hands scrabbling.
  const dig = Math.sin(t * 17);
  const dug = Math.cos(t * 17);
  armR(p, 1.95 + 0.4 * dig, 0.12, 0.2, 0.55 - 0.4 * dug);
  armL(p, 1.95 - 0.4 * dig, 0.12, 0.2, 0.55 + 0.4 * dug);
  p.handRP = 0.5 * dug;
  p.handLP = -0.5 * dug;
  p.pelvisR = 0.07 * Math.sin(t * 8.5);
  p.spineY = 0.12 * Math.sin(t * 8.5 + 1);
  face(p, mix(0.75, 1.3, peek), 0.4, 0, c.kev ? 0 : -0.7, 0.1, 0.7);
  p.tongue = c.kev ? 0.8 * (1 - peek) : 0;
  plant(p);
}

function actPickup(p: Pose, _c: Ctx, u: number): void {
  const w = Math.sin(PI * clamp01(u));
  p.pelvisP += 0.6 * w;
  legs(p, 1.25 * w, 1.15 * w, 0.06);
  p.spineP += 0.4 * w;
  p.chestP += 0.2 * w;
  armR(p, 1.5 * w, 0.05, 0.1, 0.2);
  armL(p, -0.5 * w, 0.2, 0, 0.3);
  plant(p);
}

/** Setting or arming a trap: crouched fiddling, tongue out, one guilty look over the shoulder. */
function actSet(p: Pose, c: Ctx, u: number): void {
  const t = c.time;
  const glance = sm(u, 0.4, 0.46) * (1 - sm(u, 0.6, 0.66));
  p.pelvisY = 0.3;
  p.pelvisP = 0.35;
  p.hipX = -0.05;
  legs(p, 1.95, 2.3, 0.14);
  p.legRP = 1.7;
  p.kneeR = 2.25;
  p.spineP = 0.38;
  p.chestP = 0.32;
  p.spineY = 0.3 * glance;
  p.headP = 0.3 - 0.45 * glance;
  p.headY = 0.1 + 1.45 * glance;
  const busy = 1 - glance;
  reach(p, c, 0.4, 0.2 - pelvisHeight(p, c.D), 0.07);
  p.elbowR += 0.16 * busy * Math.sin(t * 14);
  p.elbowL -= 0.16 * busy * Math.sin(t * 14 + 1);
  p.handRP = 0.5 * busy * Math.sin(t * 19);
  p.handLP = 0.5 * busy * Math.cos(t * 23);
  face(p, mix(0.7, 1.5, glance), mix(0.6, -0.3, glance), glance, c.kev ? 0 : -0.5, 0.15, mix(0.8, 0.4, glance));
  p.tongue = busy;
  p.lookZ = glance;
  p.pupil = mix(1, 0.7, glance);
  plant(p, -0.5);
}

/** Leaning as far away as possible, one hand creeping out towards the thing. */
function actDisarm(p: Pose, c: Ctx, u: number): void {
  const t = c.time;
  const reach = sm(u, 0, 0.85);
  p.pelvisY = 0.4;
  p.pelvisP = -0.2;
  p.hipX = -0.16;
  p.spineP = -0.12;
  p.chestP = -0.05;
  // Weight on the bent back leg, front leg stretched out as a prop.
  p.legRP = 0.3;
  p.kneeR = 0.05;
  p.legLP = -0.55;
  p.kneeL = 0.7;
  armR(p, 0.7 + 0.15 * reach, 0.05, 0.1, mix(1.3, 0.12, reach));
  p.handRP = 0.35 + 0.05 * Math.sin(t * 31);
  p.armRP += 0.012 * Math.sin(t * 29);
  // The other arm shields the face.
  armL(p, 2.0, 0.2, 1.0, 2.0);
  p.headY = 0.75;
  p.headP = -0.25;
  p.headR = -0.15;
  face(p, 0.32, -0.7, 0.2, 0, 0.45, 1);
  p.teeth = 1;
  p.lookZ = -0.8;
  plant(p);
}

function actFill(p: Pose, c: Ctx, u: number): void {
  const t = c.time;
  const heavy = sm(u, 0.2, 1);
  p.spineP = 0.22 + 0.1 * heavy;
  p.chestP = 0.12;
  p.headP = 0.32;
  // Bucket held out under the tap in the right hand, sagging as it fills.
  armR(p, 0.85 - 0.25 * heavy, 0.12, 0.05, 0);
  levelForearm(p);
  p.armRP += 0.01 * heavy * Math.sin(t * 27);
  // Left hand on the tap.
  armL(p, 1.55, 0.1, 0.2, 0.5);
  p.handLP = 0.5 * Math.sin(t * 6) * (1 - sm(u, 0.15, 0.3));
  p.kneeL = p.kneeR = 0.1 + 0.12 * heavy;
  p.legLP = p.legRP = 0.06 + 0.06 * heavy;
  plant(p);
  // An impatient foot.
  p.footL += 0.35 * Math.max(0, Math.sin(t * 9.5));
  face(p, 0.8, c.kev ? 0 : 0.7, heavy * 0.4, c.kev ? -0.2 * heavy : -0.9, 0.1, 0.7);
  p.teeth = sm(u, 0.7, 1);
}

function actWash(p: Pose, c: Ctx, u: number): void {
  const t = c.time;
  const rub = Math.sin(t * 20);
  const pits = sm(u, 0.45, 0.55);
  p.pelvisY = 0.45;
  p.spineP = 0.28;
  p.chestP = 0.15;
  p.headP = mix(0.45, -0.15, pits);
  p.kneeL = p.kneeR = 0.2 + 0.12 * Math.sin(t * 10);
  p.legLP = p.legRP = 0.12;
  // First the head, then an armpit.
  armR(p, 2.5, 0.45, 0.6, 2.05 + 0.28 * rub);
  armL(p, 2.5, 0.45, 0.6, 2.05 - 0.28 * rub);
  if (pits > 0) {
    p.armLP = mix(p.armLP, 2.95, pits);
    p.armLA = mix(p.armLA, 0.3, pits);
    p.elbowL = mix(p.elbowL, 0.7, pits);
    p.armRP = mix(p.armRP, 1.35 + 0.12 * rub, pits);
    p.armRA = mix(p.armRA, 0.1, pits);
    p.armRT = mix(p.armRT, 1.35, pits);
    p.elbowR = mix(p.elbowR, 1.95 + 0.2 * rub, pits);
    p.spineR = -0.15 * pits;
  }
  p.spineY = 0.1 * rub;
  face(p, 0.1, -0.4, 0, 0, 0.3 + 0.3 * Math.max(0, Math.sin(t * 7)), 0.5);
  plant(p);
}

function actWee(p: Pose, c: Ctx, u: number): void {
  const t = c.time;
  const shiver = hump(u, 0.82, 0.97);
  const shake = hump(u, 0.93, 1) * Math.abs(Math.sin(t * 17));
  // Back half turned on the audience, hips forward, hands busy in front.
  p.pelvisY = -0.85;
  p.pelvisP = -0.12;
  legs(p, -0.12, 0.04 + 0.3 * shiver + 0.25 * shake, 0.15);
  p.spineP = -0.04;
  p.chestP = 0.1 + 0.15 * shiver;
  reachPelvis(p, c, 0.15, -0.1, 0.04);
  p.armLA += 0.15 * shiver;
  p.armRA += 0.15 * shiver;
  // Nothing to see here: eyes on the ceiling, whistling, nodding along.
  p.headY = 0.75;
  p.headP = -0.42 + 0.07 * Math.sin(t * 4.2) + 0.5 * shiver;
  p.headR = 0.14 * Math.sin(t * 2.1);
  face(p, mix(1, 0.08, shiver), -0.3, mix(0.8, 0, shiver), mix(0, 0.6, shiver), mix(0.42, 0.1, shiver), 0.3);
  p.lookY = 0.9;
  p.spineR = 0.07 * shiver * Math.sin(t * 55);
  p.headR += 0.1 * shiver * Math.sin(t * 47 + 1);
  p.offY = 0;
  plant(p, 0.12 * Math.sin(t * 2.1) * (1 - shiver));
}

/** Neck something held in the right hand. raise 0…1 brings it up, tilt 0…1 empties it. */
function swig(p: Pose, c: Ctx, raise: number, tilt: number): void {
  const t = c.time;
  p.pelvisP = -0.06 - 0.12 * tilt;
  legs(p, -0.06 - 0.1 * tilt, 0.05, 0.08);
  p.spineP = -0.05 - 0.1 * tilt;
  p.chestP = -0.05 * tilt;
  p.headP = mix(p.headP, -0.25 - 0.6 * tilt + 0.035 * tilt * Math.sin(t * 15), raise);
  p.headY = 0.3;
  armR(p, mix(0.5, 1.2 + 0.35 * tilt, raise), 0.4 * raise, 0.55 * raise, mix(1.2, 2.25, raise));
  p.handRP = -0.5 * tilt * raise;
  // Other hand on the hip, elbow out.
  armL(p, -0.25, 0.75, 0.85, 1.75);
  face(p, mix(0.9, 0.08, raise), -0.3, 0.5 * raise, 0, 0.3 * raise, 0.5);
  plant(p);
}

function actDrink(p: Pose, c: Ctx, u: number): void {
  swig(p, c, sm(u, 0, 0.22), sm(u, 0.15, 0.85));
}

function actFuse(p: Pose, c: Ctx, u: number): void {
  const up = snap(u, 0, 0.55);
  const flick = hump(u, 0.66, 0.8);
  const after = sm(u, 0.74, 0.8);
  p.pelvisY = 0.3;
  p.spineP = -0.1 * up;
  p.chestP = -0.06 * up;
  p.headP = -0.5 * up + 0.3 * after;
  armR(p, 2.8 * up - 0.3 * flick, 0.08, 0, 0.2 + 0.5 * flick);
  p.handRP = -0.8 * up + 1.6 * flick;
  armL(p, -0.35 * up, 0.55 * up + 0.2, 0, 0.3);
  p.legLP = -0.2 * up;
  p.kneeL = 0.25 * up;
  face(p, mix(0.75, 1.5, after), mix(0.4, -0.2, after), after, c.kev ? 0 : -0.6, 0.1 + 0.4 * after, 0.6);
  p.tongue = (1 - after) * up;
  p.squash = 0.04 * up;
  // Up on the toes to reach.
  plant(p, -0.42 * up, -0.42 * up);
}

function actionPose(p: Pose, c: Ctx, kind: ActionKind, u: number): void {
  stand(p, c);
  switch (kind) {
    case 'search':
      return actSearch(p, c, u);
    case 'pickup':
      return actPickup(p, c, u);
    case 'set':
    case 'arm':
      return actSet(p, c, u);
    case 'disarm':
      return actDisarm(p, c, u);
    case 'fill':
      return actFill(p, c, u);
    case 'wash':
      return actWash(p, c, u);
    case 'wee':
      return actWee(p, c, u);
    case 'drink':
      return actDrink(p, c, u);
    case 'fuse':
      return actFuse(p, c, u);
  }
}

// --- shared floor poses and getting up -----------------------------------------------------------

/** Flat on the back, feet where they were standing. `a` lifts the legs. */
const kOnBack: Key = (p, c, a) => {
  p.pelvisY = 0.12;
  p.pelvisP = -HALF;
  p.hipX = -c.D.leg * 0.95;
  p.spineP = 0;
  p.chestP = 0;
  p.headP = 0;
  p.headY = 0.25;
  arms(p, 0.15, 1.15, 0, 0.35);
  legs(p, 0.06 + a, 0.05, 0.16);
  p.footL = p.footR = 0.5;
  face(p, 0.12, -0.4, 0, -0.3, 0.45, 0.8);
};

/** Flat on the face, spread-eagled. */
const kOnFace: Key = (p, c) => {
  p.pelvisY = 0;
  p.pelvisP = HALF;
  p.hipX = c.D.leg * 0.95;
  p.spineP = -0.05;
  p.chestP = 0;
  p.headP = -0.3;
  p.headY = 1.0;
  armL(p, 2.9, 0.35, 0, 0.3);
  armR(p, 2.75, 0.5, 0, 0.45);
  legs(p, 0, 0.05, 0.2);
  p.footL = p.footR = -1.2;
  face(p, 0.1, -0.5, 0, -0.5, 0.3, 0.8);
};

/** Sat on the floor, knees up, propped on the hands. */
const kSit: Key = (p, c) => {
  p.pelvisP = -0.22;
  p.hipX = -c.D.leg * 0.6;
  p.spineP = 0.3;
  p.chestP = 0.15;
  p.headP = 0.05;
  arms(p, -0.75, 0.3, 0, 0.12);
  legs(p, 1.95, 1.55, 0.12);
  plant(p);
};

const kCrouch: Key = (p, c) => {
  p.pelvisP = 0.55;
  p.hipX = -c.D.leg * 0.1;
  p.spineP = 0.3;
  p.chestP = 0.2;
  p.headP = -0.3;
  arms(p, 1.0, 0.15, 0.2, 0.7);
  legs(p, 1.95, 2.1, 0.16);
  plant(p);
};

/** Hands and feet on the floor, backside highest: halfway up from lying on the face. */
const kBumUp: Key = (p, c) => {
  p.pelvisP = 1.3;
  p.hipX = c.D.leg * 0.25;
  p.spineP = 0.5;
  p.chestP = 0.35;
  p.headP = -0.4;
  arms(p, 2.5, 0.2, 0, 0.1);
  legs(p, 1.0, 0.25, 0.14);
  plant(p);
};

function riseFromBack(p: Pose, c: Ctx, g: number): void {
  to(p, c, kSit, sm(g, 0, 0.4));
  to(p, c, kCrouch, sm(g, 0.3, 0.7));
  to(p, c, kStand, sm(g, 0.6, 1));
  p.offY += 0.05 * hump(g, 0.6, 0.95);
}
function riseFromFace(p: Pose, c: Ctx, g: number): void {
  to(p, c, kBumUp, sm(g, 0, 0.45));
  to(p, c, kCrouch, sm(g, 0.35, 0.75));
  to(p, c, kStand, sm(g, 0.65, 1));
}

// --- stuns --------------------------------------------------------------------------------------

/** Length of the get-up at the end of a stun. */
const getUpTime = (total: number) => Math.min(0.6, total * 0.4);

const kShock: Key = (p) => {
  p.pelvisY = 0.6;
  p.headY = 0.2;
  p.spineP = -0.06;
  p.chestP = -0.04;
  arms(p, 0.1, 1.25, 0, 0.04);
  p.handLP = p.handRP = -0.5;
  legs(p, 0, 0.03, 0.24);
  face(p, 1.7, -0.3, 1, 0, 0.6, 0.5);
  p.pupil = 0.5;
};

const kBlind: Key = (p, c) => {
  const t = c.time;
  const w = Math.sin(t * 6.2);
  p.pelvisY = 0.45;
  p.pelvisR = 0.13 * w;
  p.spineR = -0.17 * Math.sin(t * 6.2 - 0.7);
  p.spineP = 0.06 + 0.1 * Math.cos(t * 4.3);
  p.hipZ = 0.05 * Math.sin(t * 3.4);
  p.offX = 0.05 * Math.sin(t * 2.9);
  armR(p, 1.35 + 0.3 * Math.sin(t * 5), 0.45, 0, 0.45);
  armL(p, 1.35 - 0.3 * Math.sin(t * 5), 0.45, 0, 0.45);
  p.handLP = p.handRP = -0.6;
  const stepL = Math.max(0, Math.sin(t * 7.4));
  const stepR = Math.max(0, -Math.sin(t * 7.4));
  p.legLP = 0.3 * stepL;
  p.kneeL = 0.55 * stepL + 0.12;
  p.legRP = 0.3 * stepR;
  p.kneeR = 0.55 * stepR + 0.12;
  p.legLA = p.legRA = 0.16;
  plant(p);
};

function stunBonk(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  to(p, c, kShock, 1);
  p.squash = -0.24 * ring(t, 0, 4.5, 6);
  to(p, c, kBlind, sm(t, 0.26, 0.5));
  // Only settles if the bucket has come off; otherwise he carries on groping about.
  to(p, c, kStand, sm(t, total - gu, total) * (1 - c.bucket));
}

/** a = 1 for the disgusting version. */
const kDrenched: Key = (p, _c, a) => {
  p.pelvisY = 0.6;
  p.headY = 0.25;
  p.pelvisP = 0.1;
  p.spineP = 0.18;
  p.chestP = 0.26;
  p.headP = 0.2;
  arms(p, 0.3, 1.05 + 0.15 * a, 0, 0.55);
  p.handLP = p.handRP = -0.6;
  legs(p, 0.42, 0.6, 0.04, 0.35);
  plant(p);
  face(p, 1.7, -0.4, 1, 0, 0.95, 0.6);
  p.pupil = 0.55;
};

const kDrownedRat: Key = (p, c, a) => {
  const t = c.time;
  p.pelvisY = 0.5;
  p.headY = 0.3;
  p.pelvisP = 0.08;
  p.spineP = 0.26 + 0.02 * Math.sin(t * 39);
  p.chestP = 0.4;
  p.headP = 0.42;
  // Arms hang out from the body, dripping; further out if it is not water.
  arms(p, 0.18 + 0.25 * a, 0.55 + 0.6 * a + 0.03 * Math.sin(t * 41), 0, 0.4 + 0.3 * a);
  p.handLP = p.handRP = 1.1 * a + 0.2;
  p.headP -= 0.55 * a;
  p.headY += 0.4 * a;
  p.tongue = 0.6 * a;
  legs(p, 0.3, 0.4, 0.05, 0.3);
  plant(p);
  p.spineR = 0.03 * Math.sin(t * 37);
  p.headR = 0.035 * Math.sin(t * 43);
  face(p, 0.5, -0.8, 0.2, -1, 0, 0.7);
};

function stunSoaked(p: Pose, c: Ctx, t: number, total: number, gu: number, weed: number): void {
  const time = c.time;
  to(p, c, kDrenched, 1, weed);
  p.squash = -0.2 * ring(t, 0, 4, 6);
  to(p, c, kDrownedRat, sm(t, 0.45, 0.8), weed);
  if (weed > 0) {
    // Gagging: a heave from the stomach every second or so.
    const gag = t > 0.9 ? hump(frac((t - 0.9) / 1.25), 0, 0.5) * (1 - sm(t, total - gu - 1.0, total - gu - 0.8)) : 0;
    p.spineP += 0.45 * gag;
    p.chestP += 0.3 * gag;
    p.headP += 0.75 * gag;
    p.offY += 0.02 * gag;
    p.mouthOpen = mix(p.mouthOpen, 1, gag);
    p.tongue = gag;
    p.eyeOpen = mix(p.eyeOpen, 0.1, gag);
    p.mouthWide = mix(p.mouthWide, 0.9, gag);
  }
  // Shake it off like a dog.
  const dog = hump(t, total - gu - 0.85, total - gu + 0.05);
  if (dog > 0) {
    const s = Math.sin(time * 27);
    p.pelvisY += 0.25 * dog * Math.sin(time * 27 - 1);
    p.spineY += 0.5 * dog * s;
    p.headY += 0.75 * dog * Math.sin(time * 27 + 0.9);
    p.headR += 0.2 * dog * s;
    p.armLA += 0.35 * dog;
    p.armRA += 0.35 * dog;
    p.armLP += 0.45 * dog * s;
    p.armRP -= 0.45 * dog * s;
    p.spineP -= 0.15 * dog;
    p.chestP -= 0.15 * dog;
    p.headP -= 0.3 * dog;
    p.eyeOpen = mix(p.eyeOpen, 0.08, dog);
    p.squash += 0.03 * dog * Math.sin(time * 54);
  }
  to(p, c, kStand, sm(t, total - gu, total));
}

const kPlank: Key = (p) => {
  p.pelvisY = 0.3;
  p.headY = 0.2;
  p.headP = -0.9;
  p.spineP = -0.1;
  p.chestP = -0.08;
  arms(p, -0.05, 0.2, 0, 0.02);
  p.handLP = p.handRP = -0.6;
  legs(p, 0, 0, 0.03);
  p.footL = p.footR = 0.15;
  face(p, 0.08, -0.6, 0.3, 0, 0.55, 0.6);
};

const kDazedSit: Key = (p, c) => {
  kSit(p, c, 0);
  const t = c.time;
  p.pelvisY = 0.5;
  p.headY = 0.5;
  p.headR = 0.22 * Math.sin(t * 6.5);
  p.headP = 0.1 + 0.12 * Math.cos(t * 6.5);
  p.spineR = 0.06 * Math.sin(t * 6.5 - 1);
  face(p, 1.15, -0.5, 0.5, -0.2, 0.25, 0.6);
  p.eyeCross = 1;
};

/** Broom handle in the face: stiff as a plank, over backwards, feet left sticking up. */
function stunFace(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const pre = total - gu;
  const k = Math.max(1, 1.0 / pre);
  const tt = t * k;
  to(p, c, kPlank, 1);
  p.offX = -0.05 * decel(tt, 0, 0.1);
  // Falls like a felled tree, pivoting on the heels.
  const fall = accel(tt, 0.1, 0.5);
  p.pelvisP = -HALF * fall;
  p.hipX = -c.D.leg * 0.95 * fall;
  if (tt > 0.5) {
    to(p, c, kOnBack, sm(tt, 0.5, 0.6), 0.5);
    p.legLP += 0.5 * flick(tt, 0.5, 2.4, 4);
    p.legRP += 0.5 * flick(tt, 0.56, 2.4, 4);
    p.squash = -0.3 * ring(tt, 0.5, 5, 9);
    p.offY = 0.08 * hump(tt, 0.5, 0.78);
  }
  const sitAt = Math.max(0.95 / k, pre - 0.4);
  to(p, c, kDazedSit, snap(t, sitAt, sitAt + 0.3));
  const g = (t - pre) / gu;
  if (g > 0) {
    to(p, c, kCrouch, sm(g, 0, 0.6));
    to(p, c, kStand, sm(g, 0.45, 1));
    p.offY += 0.05 * hump(g, 0.5, 0.95);
  }
}

const kSlipKick: Key = (p) => {
  p.pelvisY = 0.25;
  p.pelvisP = -0.6;
  p.hipX = 0.12;
  p.spineP = 0.15;
  p.headP = 0.35;
  p.legRP = 1.55;
  p.legLP = 1.15;
  p.kneeL = p.kneeR = 0.08;
  p.footL = p.footR = 0.3;
  armR(p, 2.75, 0.6, 0, 0.25);
  armL(p, 2.3, 0.7, 0, 0.4);
  face(p, 1.7, -0.3, 1, 0, 1, 0.7);
  p.pupil = 0.55;
};

const kSlipAir: Key = (p, c) => {
  p.pelvisY = 0.2;
  p.pelvisP = -2.2;
  p.hipX = -c.D.leg * 0.45;
  p.spineP = 0.25;
  p.headP = 0.45;
  p.legRP = 0.7;
  p.legLP = 0.3;
  p.kneeL = 0.3;
  p.kneeR = 0.05;
  p.footL = p.footR = 0.4;
  armR(p, 2.95, 0.8, 0, 0.3);
  armL(p, 2.6, 0.9, 0, 0.5);
  face(p, 1.7, -0.3, 1, 0, 1, 0.8);
  p.pupil = 0.55;
};

function stunSlip(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const pre = total - gu;
  const k = Math.max(1, 0.85 / pre);
  const tt = t * k;
  to(p, c, kSlipKick, 1);
  to(p, c, kSlipAir, decel(tt, 0, 0.2));
  to(p, c, kOnBack, accel(tt, 0.26, 0.46), 0.9);
  // Already off the floor on the first frame; up, hang, down.
  p.offY = tt < 0.2 ? mix(0.42, 0.8, decel(tt, 0, 0.2)) : 0.8 * (1 - accel(tt, 0.2, 0.46));
  if (tt > 0.46) {
    p.squash = -0.32 * ring(tt, 0.46, 4.5, 8);
    p.offY += 0.11 * hump(tt, 0.47, 0.75);
    // Legs flop down a beat after the body.
    const flop = sm(tt, 0.55, 0.85);
    p.legLP -= 0.85 * flop - 0.2 * ring(tt, 0.85, 3, 6) * flop;
    p.legRP -= 0.85 * sm(tt, 0.62, 0.92);
  }
  const g = (t - pre) / gu;
  if (g > 0) riseFromBack(p, c, g);
}

const kBall: Key = (p) => {
  p.pelvisY = 0.15;
  p.spineP = 0.75;
  p.chestP = 0.6;
  p.headP = 0.6;
  arms(p, 1.5, 0.15, 0.5, 1.6);
  legs(p, 2.3, 2.4, 0.08);
  p.footL = p.footR = 0.2;
  face(p, 1.6, -0.4, 1, 0, 0.9, 0.6);
};

const kHeap: Key = (p, c) => {
  kOnFace(p, c, 0);
  // One shin left waving in the air.
  p.kneeL = 1.35;
  p.legLA = 0.4;
  p.legRA = 0.3;
  armL(p, 2.4, 0.9, 0, 0.9);
  armR(p, 3.0, 0.4, 0, 0.2);
  face(p, 0.6, -0.5, 0, 0, 0.3, 0.7);
  p.eyeCross = 1;
  p.tongue = 1;
};

/** Down the stairs: a spinning ball, then a heap. The view carries root down the flight. */
function stunTumble(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const rollEnd = Math.min(1.7, (total - gu) * 0.55);
  const turns = Math.max(1, Math.round(rollEnd * 2.1));
  const spin = (turns * TAU + HALF) * (1 - Math.pow(1 - clamp01(t / rollEnd), 1.3));
  to(p, c, kBall, 1);
  p.pelvisP = spin;
  p.hipX = c.D.leg * 0.95 * sm(t, rollEnd * 0.6, rollEnd);
  p.offY = 0.16 * Math.abs(Math.sin(t * 9.5)) * (1 - sm(t, rollEnd - 0.3, rollEnd));
  const open = sm(t, rollEnd - 0.16, rollEnd + 0.04);
  if (open > 0) {
    to(p, c, kHeap, open);
    // Keep the whole turns already spun so the blend does not unwind them.
    p.pelvisP = mix(spin, turns * TAU + HALF, open);
    p.squash = -0.3 * ring(t, rollEnd, 5, 8);
    p.offY += 0.07 * hump(t, rollEnd + 0.02, rollEnd + 0.3);
    p.kneeL += 0.5 * ring(t, rollEnd, 2.2, 2.5);
  }
  const g = (t - (total - gu)) / gu;
  if (g > 0) {
    // Unwind the turns in one go while still flat, where it cannot be seen.
    p.pelvisP -= turns * TAU;
    riseFromFace(p, c, g);
  }
}

const kNutsFreeze: Key = (p) => {
  p.pelvisY = 0.95;
  p.headY = 0.25;
  p.spineP = -0.05;
  p.chestP = -0.05;
  p.headP = -0.1;
  // Knees clamped together, feet apart; arms rigid, fingers spread.
  legs(p, 0.22, 0.5, -0.05, 0.75);
  arms(p, 0.1, 0.55, 0, 0.3);
  p.handLP = p.handRP = -0.7;
  plant(p);
  face(p, 1.8, -0.5, 1, 0, 0.12, 0.3);
  p.pupil = 0.45;
};

const kNutsTiptoe: Key = (p, c) => {
  kNutsFreeze(p, c, 0);
  p.headP = -0.35;
  p.spineP = -0.12;
  p.chestP = -0.1;
  legs(p, 0.1, 0.22, -0.06, 0.8);
  arms(p, 0.2, 0.85, 0, 0.45);
  plant(p, -1.0);
  p.squash = 0.1;
  p.mouthOpen = 0.55;
  p.mouthWide = 0.25;
  p.browUp = 1.2;
};

const kNutsFold: Key = (p, c) => {
  p.pelvisY = 0.95;
  p.headY = 0.3;
  p.pelvisP = 0.4;
  p.spineP = 0.5;
  p.chestP = 0.4;
  p.headP = -0.6;
  legs(p, 1.0, 1.1, -0.05, 0.7);
  // Both hands where it hurts.
  reachPelvis(p, c, 0.1, -0.11, 0.03);
  plant(p);
  p.hipX = -c.D.leg * 0.08;
  face(p, 0.08, -0.9, 0, 0, 0.5, 0.9);
  p.teeth = 1;
};

const kNutsFloor: Key = (p, c) => {
  kNutsFold(p, c, 0);
  // Over sideways like a dropped deckchair, curled round the damage.
  p.pelvisY = 1.25;
  p.pelvisR = -1.5;
  p.pelvisP = 0.2;
  p.spineP = 0.7;
  p.chestP = 0.5;
  p.headP = -0.2;
  p.headY = 0;
  legs(p, 1.7, 1.95, -0.02, 0.2);
  p.footL = p.footR = 0.2;
  reachPelvis(p, c, 0.1, -0.11, 0.03);
  p.hipX = 0;
};

const kBowLegged: Key = (p, c) => {
  p.pelvisY = 0.8;
  p.pelvisP = 0.15;
  p.spineP = 0.25;
  p.chestP = 0.2;
  p.headP = -0.1;
  legs(p, 0.55, 0.75, 0.5, -0.5);
  reachPelvis(p, c, 0.2, -0.08, 0.1);
  plant(p);
  face(p, 0.4, -0.9, 0, -0.6, 0.3, 0.8);
  p.teeth = 1;
};

/** The set piece. Freeze; up on the toes; fold; over sideways; twitch; totter up bow-legged. */
function stunNuts(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const time = c.time;
  const pre = total - gu;
  const k = Math.max(1, 3.4 / pre);
  const tt = t * k;
  to(p, c, kNutsFreeze, 1);
  p.squash = -0.1 * ring(tt, 0, 6, 9);
  // The slow, silent rise.
  const rise = sm(tt, 0.12, 1.05);
  to(p, c, kNutsTiptoe, rise);
  const tremble = rise * (1 - sm(tt, 1.2, 1.4));
  p.spineR += 0.018 * tremble * Math.sin(time * 52);
  p.armLA += 0.03 * tremble * Math.sin(time * 47);
  p.armRA += 0.03 * tremble * Math.sin(time * 49);
  // Fold.
  to(p, c, kNutsFold, snap(tt, 1.15, 1.5));
  p.squash += -0.14 * ring(tt, 1.3, 3.5, 7) * sm(tt, 1.15, 1.3);
  const wobble = sm(tt, 1.5, 1.7) * (1 - sm(tt, 2.3, 2.6));
  p.pelvisR += 0.06 * wobble * Math.sin(time * 5);
  // Topple: slow to start, then all at once.
  const fall = accel(tt, 1.9, 2.75);
  to(p, c, kNutsFloor, fall);
  if (tt > 2.75) {
    p.squash += -0.22 * ring(tt, 2.75, 5, 8);
    p.offY += 0.05 * hump(tt, 2.76, 2.98);
    // Twitch.
    const beat = frac((tt - 2.9) / 0.55);
    const twitch = tt > 2.9 ? hump(beat, 0, 0.3) : 0;
    p.kneeL -= 0.5 * twitch;
    p.legLP -= 0.25 * twitch;
    p.footL += 0.5 * twitch;
    p.headP -= 0.1 * twitch;
    p.spineP += 0.04 * Math.sin(time * 9);
  }
  const g = (t - pre) / gu;
  if (g > 0) {
    to(p, c, kBowLegged, sm(g, 0, 0.75));
    p.offY += 0.03 * hump(g, 0.4, 0.8);
  }
}

const kHeave: Key = (p, c, a) => {
  const t = c.time;
  p.pelvisY = 0.3;
  p.pelvisP = 0.95 - 0.5 * a;
  p.hipX = -c.D.leg * (0.22 + 0.2 * a);
  p.spineP = 0.6 - 0.3 * a;
  p.chestP = 0.4 - 0.2 * a;
  p.headP = -0.3 - 0.5 * a;
  legs(p, 1.95 - 0.75 * a, 1.5 - 0.9 * a, 0.14);
  // Both hands locked on the coin, which is not going anywhere.
  reach(p, c, 0.3 - p.hipX, 0.07 - pelvisHeight(p, c.D), 0.03);
  p.spineR = 0.02 * a * Math.sin(t * 46);
  plant(p);
  face(p, 0.15, 0.8, 0, 0, 0.5, 1);
  p.teeth = 1;
};

const kFlungBack: Key = (p) => {
  p.pelvisY = 0.3;
  p.pelvisP = -0.75;
  p.spineP = 0.3;
  p.chestP = 0.2;
  p.headP = 0.3;
  legs(p, 1.5, 0.35, 0.2);
  p.legLP = 1.2;
  armR(p, 2.3, 0.4, 0, 0.3);
  armL(p, 1.9, 0.6, 0, 0.5);
  p.footL = p.footR = 0.3;
  face(p, 1.7, -0.4, 1, 0, 1, 0.7);
  p.pupil = 0.55;
};

/** Sat down hard, rocked back with the legs in the air by `a`. */
const kOnBackside: Key = (p, c, a) => {
  p.pelvisY = 0.45;
  p.headY = 0.4;
  p.pelvisP = -0.25 - 0.75 * a;
  p.hipX = -c.D.leg * 0.55;
  p.spineP = 0.35;
  p.chestP = 0.2;
  p.headP = 0.15 - 0.3 * a;
  legs(p, 1.28 + 0.1 * a, 0.25, 0.22);
  p.footL = p.footR = 0.35;
  arms(p, mix(-0.7, 1.2, a), 0.4, 0, 0.3);
  face(p, mix(0.9, 1.5, a), -0.5, 0.6, -0.3, 0.3, 0.6);
  p.eyeCross = 0.7 * (1 - a);
};

function stunGlued(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const pre = total - gu;
  const ping = pre * 0.66;
  // Three heaves, each bigger than the last; it lets go at the top of the third.
  const s = (Math.min(t / ping, 1) * 5) / 6;
  const pull = Math.max(0, Math.sin(s * 3 * TAU - HALF)) * (0.35 + 0.65 * s);
  to(p, c, kHeave, 1, pull);
  p.squash = 0.05 * pull;
  if (t < ping) return;
  // It gives without warning: three frames from straining to airborne.
  const f = t - ping;
  to(p, c, kFlungBack, decel(f, 0, 0.05));
  p.squash = 0;
  const land = 0.36;
  if (f > land - 0.08) {
    const rock = 0.5 + 0.5 * ring(f, land, 1.6, 3.5);
    to(p, c, kOnBackside, sm(f, land - 0.08, land + 0.02), f < land ? 1 : rock * (1 - sm(f, land + 0.5, land + 0.9)));
    p.squash = -0.28 * ring(f, land, 5, 8);
  }
  const g = (t - pre) / gu;
  if (g > 0) {
    to(p, c, kCrouch, sm(g, 0, 0.6));
    to(p, c, kStand, sm(g, 0.45, 1));
  }
  p.offX = -0.75 * decel(f, 0, land + 0.2) * (1 - sm(g, 0.1, 0.9));
  p.offY = 0.42 * hump(f, -0.06, land);
}

const kStumble: Key = (p) => {
  p.pelvisY = 0.2;
  p.pelvisP = 0.6;
  p.spineP = 0.2;
  p.headP = -0.6;
  p.legLP = -0.3;
  p.kneeL = 1.5;
  p.legRP = 1.1;
  p.kneeR = 0.5;
  armR(p, 2.3, 0.4, 0, 0.3);
  armL(p, 1.9, 0.5, 0, 0.4);
  face(p, 1.7, -0.3, 1, 0, 1, 0.7);
  p.pupil = 0.55;
};

const kSuperman: Key = (p, c) => {
  p.pelvisY = 0.12;
  p.pelvisP = 1.45;
  p.hipX = c.D.leg * 0.6;
  p.spineP = -0.2;
  p.chestP = -0.1;
  p.headP = -0.75;
  arms(p, 3.05, 0.22, 0, 0.03);
  p.legLP = -0.25;
  p.legRP = -0.05;
  p.kneeL = 0.35;
  p.kneeR = 0.1;
  p.footL = p.footR = -1.1;
  face(p, 1.7, -0.3, 1, 0, 1, 0.7);
  p.pupil = 0.55;
};

function stunTrip(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const pre = total - gu;
  const k = Math.max(1, 0.8 / pre);
  const tt = t * k;
  to(p, c, kStumble, 1);
  to(p, c, kSuperman, decel(tt, 0, 0.2));
  if (tt > 0.3) {
    to(p, c, kOnFace, sm(tt, 0.3, 0.4));
    p.armLP = p.armRP = 3.0;
    p.armLA = p.armRA = 0.25;
    p.elbowL = p.elbowR = 0.05;
    p.squash = -0.3 * ring(tt, 0.36, 5, 8);
    // Heels kick up behind on landing, then flop.
    const kick = Math.max(0, ring(tt, 0.36, 1.5, 4.5));
    p.kneeL += 1.3 * kick;
    p.kneeR += 0.9 * Math.max(0, ring(tt, 0.42, 1.5, 4.5));
  }
  const g = (t - pre) / gu;
  if (g > 0) riseFromFace(p, c, g);
  // Carried forward by the stumble, and a little bounce off the floor.
  p.offX = 0.3 * decel(tt, 0, 0.7) * (1 - sm(g, 0.3, 1));
  p.offY = 0.2 * hump(tt, -0.1, 0.36) + 0.06 * hump(tt, 0.38, 0.62);
}

/** Thrown out of the pub: the view has already put root back outside, so fly in from ahead. */
function stunBounced(p: Pose, c: Ctx, t: number, total: number, gu: number): void {
  const pre = total - gu;
  const land = Math.min(0.42, pre * 0.6);
  to(p, c, kFlungBack, 1);
  p.pelvisP = -0.55 - 0.3 * Math.sin(t * 9);
  p.offX = 0.95 * (1 - t / land);
  p.offY = 0.5 * hump(t, -land * 0.45, land);
  if (t > land - 0.06) {
    const rock = 0.5 + 0.5 * ring(t, land, 1.7, 3.2);
    to(p, c, kOnBackside, sm(t, land - 0.06, land + 0.02), t < land ? 1 : rock * (1 - sm(t, land + 0.45, land + 0.8)));
    p.squash = -0.3 * ring(t, land, 5, 8);
    p.offX = -0.22 * decel(t, land, land + 0.35);
    p.offY = 0.07 * hump(t, land + 0.02, land + 0.26);
  }
  const g = (t - pre) / gu;
  if (g > 0) {
    to(p, c, kCrouch, sm(g, 0, 0.6));
    to(p, c, kStand, sm(g, 0.45, 1));
    p.offX = -0.22 * (1 - sm(g, 0.1, 0.9));
  }
}

function stunPose(p: Pose, c: Ctx, kind: StunKind, t: number, total: number): void {
  stand(p, c);
  const gu = getUpTime(total);
  switch (kind) {
    case 'bonk':
      return stunBonk(p, c, t, total, gu);
    case 'soaked':
      return stunSoaked(p, c, t, total, gu, 0);
    case 'weed':
      return stunSoaked(p, c, t, total, gu, 1);
    case 'face':
      return stunFace(p, c, t, total, gu);
    case 'slip':
      return stunSlip(p, c, t, total, gu);
    case 'tumble':
      return stunTumble(p, c, t, total, gu);
    case 'nuts':
      return stunNuts(p, c, t, total, gu);
    case 'glued':
      return stunGlued(p, c, t, total, gu);
    case 'trip':
      return stunTrip(p, c, t, total, gu);
    case 'bounced':
      return stunBounced(p, c, t, total, gu);
  }
}

// --- emotes -------------------------------------------------------------------------------------

function emoLaugh(p: Pose, c: Ctx, t: number): void {
  const ha = Math.sin(t * 22);
  const on = sm(t, 0, 0.18);
  p.pelvisY = 0.4;
  p.pelvisP = -0.12 * on;
  p.spineP = -0.1 * on + 0.05 * ha;
  p.chestP = 0.06 * ha * on;
  p.headP = -0.4 * on + 0.08 * ha;
  // Point with one hand, hold the belly with the other.
  armR(p, 1.28 * on + 0.06 * ha, 0.05, 0, 0.12);
  p.handRP = -0.1;
  armL(p, 0.35, 0.25, 1.1, 1.55);
  legs(p, -0.1 * on, 0.15 + 0.08 * Math.abs(ha), 0.12);
  p.offY = 0.012 * Math.abs(ha);
  p.squash = 0.03 * ha;
  face(p, 0.08, -0.5, 0.6, 1, 0.85, 1.1);
  plant(p);
}

function emoCheer(p: Pose, _c: Ctx, t: number): void {
  // One jump every 0.7 s: dip, spring, hang, land.
  const j = frac(t / 0.7);
  const dip = hump(j, 0, 0.3) + 0.8 * hump(j, 0.78, 1);
  const air = hump(j, 0.24, 0.8);
  p.pelvisY = 0.6;
  p.headY = 0.2;
  p.headP = -0.3;
  p.spineP = -0.1 + 0.2 * dip;
  p.chestP = -0.08;
  p.pelvisP = 0.25 * dip;
  arms(p, 2.9 - 0.5 * dip, 0.4, 0, 0.45 + 0.5 * dip);
  p.armLP += 0.15 * Math.sin(t * 9);
  p.handLP = p.handRP = 0.6;
  legs(p, 0.85 * dip + 0.5 * air, 1.2 * dip + 0.9 * air, 0.14 + 0.2 * air);
  plant(p, -0.5 * air, -0.5 * air);
  p.offY = 0.3 * Math.sin(PI * clamp01((j - 0.24) / 0.56));
  p.squash = 0.12 * air - 0.14 * dip;
  face(p, 1.2, -0.4, 1, 1, 1, 1.1);
}

function emoSlump(p: Pose, c: Ctx, t: number): void {
  // In with a sigh, then all the air goes out.
  const inhale = hump(t, 0, 0.6);
  const out = sm(t, 0.35, 1.3);
  const breath = Math.sin(c.time * 1.3);
  p.pelvisY = 0.35;
  p.pelvisP = 0.04 * out;
  p.spineP = -0.08 * inhale + 0.3 * out + 0.015 * breath;
  p.chestP = -0.08 * inhale + 0.42 * out;
  p.headP = -0.15 * inhale + 0.6 * out;
  p.headY = 0.25;
  arms(p, 0.3 * out, 0.02, 0.2, 0.08);
  p.handLP = p.handRP = 0.3 * out;
  legs(p, 0.2 * out, 0.3 * out, 0.06);
  plant(p);
  p.squash = 0.03 * inhale - 0.05 * out;
  face(p, mix(0.8, 0.35, out), -0.9, 0, -1, 0.25 * hump(t, 0.4, 1.2), 0.6);
  p.lookY = -0.8 * out;
}

function emoDrink(p: Pose, c: Ctx, t: number): void {
  // A long swig, a contented sway, and round again.
  const u = t % 5.2;
  const raise = sm(u, 0, 0.4) * (1 - sm(u, 2.1, 2.5));
  const tilt = sm(u, 0.3, 1.6) * (1 - sm(u, 2.0, 2.3));
  swig(p, c, raise, tilt);
  const aah = sm(u, 2.3, 2.6) * (1 - sm(u, 4.8, 5.2));
  const sway = Math.sin(c.time * 2.2);
  p.pelvisR = 0.07 * aah * sway;
  p.spineR = 0.08 * aah * Math.sin(c.time * 2.2 - 0.6);
  p.headR = 0.12 * aah * Math.sin(c.time * 2.2 - 1.1);
  p.hipZ = 0.03 * aah * sway;
  p.headP += 0.1 * aah;
  // Pint parked at chest height between swigs.
  p.armRP = mix(p.armRP, 0.55, aah);
  p.armRT = mix(p.armRT, 0.3, aah);
  p.armRA = mix(p.armRA, 0.15, aah);
  if (aah > 0) {
    const keep = p.elbowR;
    levelForearm(p);
    p.elbowR = mix(keep, p.elbowR + 0.25, aah);
    face(p, mix(p.eyeOpen, 0.12, aah), -0.4, 0.6, mix(p.mouthCurve, 1, aah), mix(p.mouthOpen, 0.55 * hump(u, 2.3, 3.4), aah), 1);
  }
}

function emoShove(p: Pose, _c: Ctx, t: number): void {
  const hit = snap(t, 0, 0.11);
  const back = sm(t, 0.26, 0.45);
  const w = hit * (1 - back);
  p.pelvisY = 0.2;
  p.pelvisP = 0.3 * w;
  p.hipX = 0.14 * w;
  p.spineP = 0.2 * w;
  p.chestP = 0.1 * w;
  p.headP = -0.3 * w;
  arms(p, 1.55 * w + 0.4 * (1 - w) * hit, 0.12, 0.1, mix(1.9, 0.08, hit) * (1 - back) + 0.2 * back);
  p.handLP = p.handRP = -1.2 * w;
  p.legRP = 0.75 * w;
  p.kneeR = 0.6 * w;
  p.legLP = -0.3 * w;
  p.kneeL = 0.12 * w;
  plant(p, -0.4 * w, 0);
  face(p, 1, 0.9, 0, -0.6, 0.4, 1);
  p.teeth = 1;
}

/** Hands and face flat against the pub window. */
function emoPressed(p: Pose, c: Ctx, t: number): void {
  const D = c.D;
  const sigh = Math.sin(c.time * 1.1);
  // Slowly sliding down the glass.
  const slide = sm(t, 1, 6);
  p.pelvisY = 0.1;
  p.pelvisP = 0.3;
  p.hipX = -0.08;
  legs(p, 0.42 + 0.1 * slide, 0.12 + 0.35 * slide, 0.08);
  p.spineP = 0.02 * sigh;
  p.chestP = -0.1;
  // Cheek squashed on the pane, eyes rolled to the audience.
  p.headP = -0.2;
  p.headY = 0.55;
  p.headR = 0.25;
  // Palms flat on the glass either side of the face.
  reach(p, c, 0.24 - p.hipX, D.waist + D.belly + D.neckY + 0.3, D.shoulderW + 0.03);
  p.handLP = p.handRP = PI - (p.armRP + p.elbowR - p.pelvisP - p.spineP - p.chestP);
  plant(p);
  face(p, 0.75, -1, 0.3, -1, 0.12, 0.7);
  p.lookZ = 0.8;
  p.lookY = 0.3;
}

function emotePose(p: Pose, c: Ctx, kind: Emote, t: number): void {
  stand(p, c);
  switch (kind) {
    case 'laugh':
      return emoLaugh(p, c, t);
    case 'cheer':
      return emoCheer(p, c, t);
    case 'slump':
      return emoSlump(p, c, t);
    case 'drink':
      return emoDrink(p, c, t);
    case 'shove':
      return emoShove(p, c, t);
    case 'pressed':
      return emoPressed(p, c, t);
    case 'none':
      return;
  }
}

// ---------------------------------------------------------------------------------------------
// Building the figure
// ---------------------------------------------------------------------------------------------

const _col = new THREE.Color();

/** Give a primitive one flat vertex colour and strip it to what merging needs. */
function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  out.deleteAttribute('uv');
  const n = out.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  _col.set(hex);
  for (let i = 0; i < n; i++) {
    col[i * 3] = _col.r;
    col[i * 3 + 1] = _col.g;
    col[i * 3 + 2] = _col.b;
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** An ellipsoid. */
function blob(hex: number, rx: number, ry: number, rz: number, x = 0, y = 0, z = 0, seg = 12): THREE.BufferGeometry {
  return paint(new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7))).scale(rx, ry, rz).translate(x, y, z), hex);
}
/** A capsule hanging from the origin down −Y. */
function limb(hex: number, r: number, len: number, seg = 10): THREE.BufferGeometry {
  return paint(new THREE.CapsuleGeometry(r, len, 4, seg).translate(0, -len / 2, 0), hex);
}
/** A rounded box. */
function slab(hex: number, w: number, h: number, d: number, r: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  return paint(new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z), hex);
}

interface Palette {
  skin: number;
  stubble: number;
  stubbleAmount: number;
  hair: number;
  top: number;
  bottom: number;
  boot: number;
}

const PALETTE: Record<Who, Palette> = {
  kev: { skin: 0xf0d3bd, stubble: 0x8a7565, stubbleAmount: 0.5, hair: 0x3b2417, top: 0xefe7d2, bottom: 0x6a4930, boot: 0x1c1c1f },
  baz: { skin: 0xe3b594, stubble: 0x7a6b60, stubbleAmount: 0.9, hair: 0x6f6257, top: 0x5c6a34, bottom: 0x1f2a45, boot: 0x17171a },
};

const MAROON = 0x6e1828;
const TSHIRT = 0xf3f2ec;

interface Joints {
  pelvis: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  foreL: THREE.Group;
  handL: THREE.Group;
  armR: THREE.Group;
  foreR: THREE.Group;
  handR: THREE.Group;
  legL: THREE.Group;
  shinL: THREE.Group;
  footL: THREE.Group;
  legR: THREE.Group;
  shinR: THREE.Group;
  footR: THREE.Group;
}

/** Joint order for the forward-kinematics pass: parents always come first. */
const J_ORDER = ['pelvis', 'spine', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'] as const;
const J_PARENT = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14] as const;
const J = { pelvis: 0, spine: 1, chest: 2, head: 3, foreL: 5, handL: 6, armL: 4, armR: 7, foreR: 8, handR: 9, shinL: 11, footL: 12, shinR: 14, footR: 15 } as const;

interface Eye {
  white: THREE.Mesh;
  pupil: THREE.Mesh;
  brow: THREE.Mesh;
  /** +1 for the right eye, −1 for the left. */
  side: number;
  r: number;
}

interface Face {
  eyes: Eye[];
  lipL: THREE.Mesh;
  lipR: THREE.Mesh;
  gob: THREE.Mesh;
  teeth: THREE.Mesh;
  tongue: THREE.Mesh;
}

/** A point on the figure that can touch the floor. */
interface Probe {
  joint: number;
  at: THREE.Vector3;
  r: number;
}

/** One swinging segment of hair or tie. */
interface Dangle {
  obj: THREE.Object3D;
  len: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}
interface Strand {
  joint: number;
  anchor: THREE.Vector3;
  /** Where the anchor was last frame, in root space. */
  was: THREE.Vector3;
  segs: Dangle[];
  tie: boolean;
  live: boolean;
  /** Across the flat of the ribbon, in joint space; its length is the half-width. */
  wide: THREE.Vector3;
  /** Half the ribbon's thickness. */
  thin: number;
}

// Scratch objects shared by every rig: update() never allocates.
const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _mi = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _sc = new THREE.Vector3();
const _carry = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const RED = new THREE.Color(0xff3a2a);
const WHITE = new THREE.Color(0xffffff);

class StandIn implements CharacterRig {
  readonly who: Who;
  readonly root = new THREE.Group();
  readonly hand = new THREE.Object3D();
  readonly head = new THREE.Object3D();

  private readonly D: Dims;
  private readonly ctx: Ctx;
  /** Everything visible hangs off this; it carries the offsets and the squash. */
  private readonly body = new THREE.Group();
  private readonly j: Joints;
  private readonly jointList: THREE.Group[];
  private readonly fk: THREE.Matrix4[] = [];
  private readonly probes: Probe[] = [];
  private readonly strands: Strand[] = [];
  private face!: Face;

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly cloth: THREE.MeshStandardMaterial;
  private readonly skin: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly handMat: THREE.MeshStandardMaterial;

  // Poses, all reused.
  private readonly pIdle = newPose();
  private readonly pA = newPose();
  private readonly pB = newPose();
  private readonly out = newPose();
  private readonly last = newPose();
  private readonly from = newPose();

  // Animation state.
  private phase = 0;
  private camF = 1;
  private speedS = 0;
  private goW = 0;
  private creepW = 0;
  private stairW = 0;
  private groggyW = 0;
  private carryW = 0;
  private wetW = 0;
  private mingW = 0;
  private snapW = 0;
  private bucketW = 0;
  private wetShown = -1;
  private snapShown = -1;
  private fadeT = 1;
  private fadeDur = 0;
  private started = false;
  private prevAction: ActionKind | null = null;
  private prevEmote: Emote = 'none';
  private prevStun: StunKind | null = null;
  private prevStunT = 0;

  constructor(who: Who) {
    this.who = who;
    this.root.name = `${who}-standin`;
    this.body.name = 'body';
    this.root.add(this.body);
    this.D = dimsFor(who);
    this.ctx = { kev: who === 'kev', D: this.D, time: who === 'kev' ? 0 : 3.7, bucket: 0 };

    this.cloth = this.material(0.92);
    this.skin = this.material(0.62);
    this.hairMat = this.material(0.7);
    this.handMat = this.material(0.62);

    this.j = this.buildSkeleton();
    this.jointList = J_ORDER.map((n) => this.j[n]);
    for (let i = 0; i < this.jointList.length; i++) this.fk.push(new THREE.Matrix4());
    this.dress();
    this.buildProbes();

    this.hand.name = `${who}-hand-anchor`;
    this.head.name = `${who}-head-anchor`;
    // Palm of the right fist; +Y comes out of the thumb side, so it points up when the
    // forearm is level.
    this.hand.position.set(0.012, -0.075, 0);
    this.hand.rotation.z = -HALF;
    this.j.handR.add(this.hand);
    this.head.position.set(0.015, this.D.headC + this.D.headHalf, 0);
    this.j.head.add(this.head);

    // Start settled in the standing pose.
    stand(this.out, this.ctx);
    copyPose(this.last, this.out);
    this.applyPose(this.out, 0);
  }

  // --- construction ---------------------------------------------------------------------------

  private material(roughness: number, hex = 0xffffff, vertexColors = true, metalness = 0): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, vertexColors });
    this.mats.push(m);
    return m;
  }

  /** Merge painted pieces into one shadow-casting mesh under `parent`. */
  private mesh(parent: THREE.Object3D, material: THREE.Material, ...parts: THREE.BufferGeometry[]): THREE.Mesh {
    let geo: THREE.BufferGeometry;
    if (parts.length === 1) {
      geo = parts[0];
    } else {
      const merged = mergeGeometries(parts);
      if (merged === null) throw new Error('stand-in: geometry merge failed');
      for (const g of parts) g.dispose();
      geo = merged;
    }
    this.geos.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private buildSkeleton(): Joints {
    const D = this.D;
    const g = (parent: THREE.Object3D, name: string, x: number, y: number, z: number, order: THREE.EulerOrder): THREE.Group => {
      const o = new THREE.Group();
      o.name = name;
      o.position.set(x, y, z);
      o.rotation.order = order;
      parent.add(o);
      return o;
    };
    // The character's right is +Z (it faces +X).
    const pelvis = g(this.body, 'pelvis', 0, D.pelvisH, 0, 'YZX');
    const spine = g(pelvis, 'spine', 0, D.waist, 0, 'YZX');
    const chest = g(spine, 'chest', 0, D.belly, 0, 'YZX');
    const head = g(chest, 'head', 0, D.neckY, 0, 'YZX');
    const armL = g(chest, 'armL', 0, D.shoulderY, -D.shoulderW, 'ZXY');
    const foreL = g(armL, 'foreL', 0, -D.upper, 0, 'ZXY');
    const handL = g(foreL, 'handL', 0, -D.fore, 0, 'ZXY');
    const armR = g(chest, 'armR', 0, D.shoulderY, D.shoulderW, 'ZXY');
    const foreR = g(armR, 'foreR', 0, -D.upper, 0, 'ZXY');
    const handR = g(foreR, 'handR', 0, -D.fore, 0, 'ZXY');
    const legL = g(pelvis, 'legL', 0, -D.hipDrop, -D.hipW, 'ZXY');
    const shinL = g(legL, 'shinL', 0, -D.thigh, 0, 'ZXY');
    const footL = g(shinL, 'footL', 0, -D.shin, 0, 'ZXY');
    const legR = g(pelvis, 'legR', 0, -D.hipDrop, D.hipW, 'ZXY');
    const shinR = g(legR, 'shinR', 0, -D.thigh, 0, 'ZXY');
    const footR = g(shinR, 'footR', 0, -D.shin, 0, 'ZXY');
    return { pelvis, spine, chest, head, armL, foreL, handL, armR, foreR, handR, legL, shinL, footL, legR, shinR, footR };
  }

  private dress(): void {
    const D = this.D;
    const j = this.j;
    const P = PALETTE[this.who];
    const kev = this.ctx.kev;
    const boots = this.material(0.4);

    // Legs and boots, the same recipe for both.
    const thighR = kev ? 0.068 : 0.085;
    const shinR = kev ? 0.055 : 0.068;
    const turnUp = kev ? 0x7b573a : 0x2b3a5e;
    for (const side of [-1, 1]) {
      const leg = side < 0 ? j.legL : j.legR;
      const shin = side < 0 ? j.shinL : j.shinR;
      const foot = side < 0 ? j.footL : j.footR;
      this.mesh(leg, this.cloth, limb(P.bottom, thighR, D.thigh));
      this.mesh(shin, this.cloth, limb(P.bottom, shinR, D.shin - 0.05), paint(new THREE.CylinderGeometry(shinR + 0.012, shinR + 0.014, 0.06, 10).translate(0, -D.shin + 0.085, 0), turnUp));
      this.mesh(
        foot,
        boots,
        slab(0x0c0c0d, 0.3, 0.045, 0.135, 0.018, 0.055, -D.ankle + 0.0225, 0),
        slab(P.boot, 0.27, 0.09, 0.122, 0.042, 0.055, -D.ankle + 0.075, 0),
        paint(new THREE.CapsuleGeometry(0.062, 0.07, 3, 10).translate(-0.012, 0.0, 0), P.boot),
      );
    }

    // Hands: big mitts with a thumb.
    for (const side of [-1, 1]) {
      const hand = side < 0 ? j.handL : j.handR;
      this.mesh(hand, side < 0 ? this.skin : this.handMat, slab(P.skin, 0.085, 0.125, 0.052, 0.024, 0.005, -0.07, 0), blob(P.skin, 0.022, 0.036, 0.02, 0.05, -0.05, -side * 0.012, 8));
    }

    if (kev) this.dressKev(P);
    else this.dressBaz(P);
    this.buildHead(P);
  }

  private dressKev(P: Palette): void {
    const D = this.D;
    const j = this.j;
    this.mesh(j.pelvis, this.cloth, blob(P.bottom, 0.1, 0.115, 0.148, 0, -0.01, 0), slab(0x2a1d14, 0.2, 0.03, 0.3, 0.012, 0, 0.065, 0));
    // Shirt: untucked tails over a narrow belly, wider across the shoulders.
    this.mesh(j.spine, this.cloth, paint(new THREE.CapsuleGeometry(0.1, 0.14, 4, 12).scale(0.9, 1, 1.32).translate(0, 0.085, 0), P.top));
    this.mesh(
      j.chest,
      this.cloth,
      slab(P.top, 0.19, 0.25, 0.37, 0.085, 0, 0.095, 0),
      blob(P.top, 0.062, 0.06, 0.062, 0, D.shoulderY - 0.005, D.shoulderW - 0.01, 10),
      blob(P.top, 0.062, 0.06, 0.062, 0, D.shoulderY - 0.005, -D.shoulderW + 0.01, 10),
      paint(new THREE.CylinderGeometry(0.058, 0.066, 0.045, 12).translate(0.004, 0.222, 0), P.top),
      paint(new THREE.CylinderGeometry(0.043, 0.046, 0.09, 10).translate(0.004, 0.25, 0), P.skin),
      // The knot, pulled well down.
      slab(MAROON, 0.03, 0.04, 0.042, 0.012, 0.094, 0.168, 0),
      slab(MAROON, 0.016, 0.05, 0.03, 0.006, 0.082, 0.2, 0.014),
      slab(MAROON, 0.016, 0.05, 0.03, 0.006, 0.082, 0.2, -0.014),
    );
    for (const side of [-1, 1]) {
      const arm = side < 0 ? j.armL : j.armR;
      const fore = side < 0 ? j.foreL : j.foreR;
      this.mesh(arm, this.cloth, limb(P.top, 0.045, D.upper));
      this.mesh(fore, this.cloth, limb(P.top, 0.04, D.fore - 0.03), paint(new THREE.CylinderGeometry(0.044, 0.046, 0.05, 10).translate(0, -D.fore + 0.03, 0), 0xe2d8bf));
    }

    // Tie blade: a pendulum from the knot.
    const blade = new THREE.Object3D();
    j.chest.add(blade);
    const len = 0.31;
    const shape = paint(new THREE.CylinderGeometry(0.036, 0.02, len, 4, 1).rotateY(PI / 4).scale(1, 1, 0.22).rotateY(HALF).translate(0, -len / 2, 0), MAROON);
    const tip = paint(new THREE.ConeGeometry(0.036, 0.04, 4, 1).rotateY(PI / 4).scale(1, 1, 0.22).rotateY(HALF).rotateX(PI).translate(0, -len - 0.02, 0), MAROON);
    this.mesh(blade, this.cloth, shape, tip);
    this.strands.push({ joint: J.chest, anchor: new THREE.Vector3(0.106, 0.155, 0), segs: [{ obj: blade, len, pos: new THREE.Vector3(), vel: new THREE.Vector3() }], tie: true, was: new THREE.Vector3(), live: false, wide: new THREE.Vector3(0, 0, 0.026), thin: 0.008 });
  }

  private dressBaz(P: Palette): void {
    const D = this.D;
    const j = this.j;
    const dark = 0x4e5b2b;
    this.mesh(j.pelvis, this.cloth, blob(P.bottom, 0.125, 0.125, 0.172, 0, -0.01, 0));
    // The puffer: stacked quilted rolls, open down the front over a white T-shirt.
    this.mesh(
      j.spine,
      this.cloth,
      blob(P.top, 0.172, 0.07, 0.222, 0, 0.0, 0, 14),
      blob(P.top, 0.178, 0.068, 0.228, 0, 0.1, 0, 14),
      blob(dark, 0.166, 0.02, 0.216, 0, 0.05, 0, 14),
    );
    this.mesh(
      j.chest,
      this.cloth,
      blob(P.top, 0.18, 0.07, 0.232, 0, 0.012, 0, 14),
      blob(P.top, 0.172, 0.075, 0.238, 0, 0.115, 0, 14),
      blob(dark, 0.168, 0.02, 0.222, 0, 0.062, 0, 14),
      blob(dark, 0.17, 0.02, 0.22, 0, -0.045, 0, 14),
      blob(TSHIRT, 0.15, 0.075, 0.05, 0.03, 0.125, 0, 10),
      // Stand-up collar and a stub of neck.
      paint(new THREE.TorusGeometry(0.092, 0.036, 8, 14).rotateX(HALF).scale(1, 1.2, 1.05).translate(-0.012, 0.19, 0), P.top),
      paint(new THREE.CylinderGeometry(0.06, 0.066, 0.1, 10).translate(0.004, 0.2, 0), P.skin),
    );
    for (const side of [-1, 1]) {
      const arm = side < 0 ? j.armL : j.armR;
      const fore = side < 0 ? j.foreL : j.foreR;
      this.mesh(arm, this.cloth, blob(P.top, 0.078, 0.09, 0.078, 0, -0.035, 0, 10), blob(P.top, 0.07, 0.08, 0.07, 0, -0.17, 0, 10), blob(dark, 0.064, 0.02, 0.064, 0, -0.105, 0, 10));
      this.mesh(
        fore,
        this.cloth,
        blob(P.top, 0.066, 0.075, 0.066, 0, -0.035, 0, 10),
        blob(P.top, 0.06, 0.07, 0.06, 0, -0.14, 0, 10),
        blob(dark, 0.055, 0.018, 0.055, 0, -0.09, 0, 10),
        paint(new THREE.CylinderGeometry(0.046, 0.046, 0.04, 10).translate(0, -D.fore + 0.02, 0), dark),
      );
    }
  }

  private buildHead(P: Palette): void {
    const D = this.D;
    const kev = this.ctx.kev;
    const skull = new THREE.Group();
    skull.name = 'skull';
    skull.position.set(0.015, D.headC, 0);
    this.j.head.add(skull);

    // Cranium and jaw as two ellipsoids: Kev long and narrow, Baz a cannonball.
    const cr = kev ? { x: 0.124, y: 0.15, z: 0.114, cy: 0.02 } : { x: 0.14, y: 0.148, z: 0.136, cy: 0.012 };
    const jw = kev ? { x: 0.098, y: 0.105, z: 0.09, cx: 0.018, cy: -0.068 } : { x: 0.128, y: 0.102, z: 0.126, cx: 0.014, cy: -0.058 };
    const cranium = blob(P.skin, cr.x, cr.y, cr.z, 0, cr.cy, 0, 20);
    const jaw = blob(P.skin, jw.x, jw.y, jw.z, jw.cx, jw.cy, 0, 20);
    // Stubble: tint the lower front of the head.
    const stub = new THREE.Color(P.stubble);
    for (const g of [cranium, jaw]) {
      const pos = g.getAttribute('position');
      const col = g.getAttribute('color');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const low = sm(-y, kev ? 0.035 : 0.01, kev ? 0.085 : 0.06);
        const front = sm(x, -0.07, 0.0);
        const w = low * front * P.stubbleAmount;
        _col.setRGB(col.getX(i), col.getY(i), col.getZ(i)).lerp(stub, w);
        col.setXYZ(i, _col.r, _col.g, _col.b);
      }
    }
    const nose = kev ? blob(0xe9c3ab, 0.046, 0.036, 0.03, cr.x + 0.012, -0.03, 0, 10) : blob(0xdba888, 0.04, 0.034, 0.036, cr.x + 0.004, -0.022, 0, 10);
    const earY = -0.01;
    const headMat = kev ? this.skin : this.material(0.3);
    this.mesh(skull, headMat, cranium, jaw, nose, blob(P.skin, 0.022, 0.04, 0.014, -0.015, earY, cr.z, 8), blob(P.skin, 0.022, 0.04, 0.014, -0.015, earY, -cr.z, 8));

    // Eyes sit well round the sides so one always shows in profile.
    const az = kev ? 0.6 : 0.56;
    const eyeY = cr.cy + (kev ? 0.022 : 0.03);
    const er = kev ? 0.037 : 0.031;
    const whiteMat = this.material(0.3, 0xf8f5ec, false);
    const darkMat = this.material(0.35, 0x17100e, false);
    const browMat = this.material(0.8, kev ? 0x2e1c12 : 0x4d433b, false);
    const eyes: Eye[] = [];
    for (const side of [1, -1]) {
      const anchor = new THREE.Group();
      const k = Math.sqrt(1 - ((eyeY - cr.cy) / cr.y) ** 2) * 0.93;
      anchor.position.set(cr.x * Math.cos(az) * k, eyeY, side * cr.z * Math.sin(az) * k);
      anchor.rotation.y = -side * az;
      skull.add(anchor);
      const white = this.mesh(anchor, whiteMat, new THREE.SphereGeometry(1, 12, 9).scale(er * 0.55, er * 1.12, er));
      const pupil = this.mesh(anchor, darkMat, new THREE.SphereGeometry(1, 10, 7).scale(er * 0.3, er * 0.52, er * 0.5));
      const brow = this.mesh(anchor, browMat, new RoundedBoxGeometry(0.016, kev ? 0.014 : 0.02, er * 2.3, 1, 0.006));
      eyes.push({ white, pupil, brow, side, r: er });
    }

    // Mouth: two lip halves that hinge at the middle, a dark gob, teeth and a tongue.
    const mouth = new THREE.Group();
    const my = jw.cy - (kev ? 0.03 : 0.022);
    mouth.position.set(jw.cx + jw.x * Math.sqrt(1 - ((my - jw.cy) / jw.y) ** 2) * 0.985, my, 0);
    skull.add(mouth);
    const lipMat = this.material(0.6, kev ? 0x5a2d28 : 0x3d2622, false);
    const mw = kev ? 0.036 : 0.044;
    const lipR = this.mesh(mouth, lipMat, new THREE.CapsuleGeometry(0.0065, mw, 3, 6).rotateX(HALF).translate(0, 0, mw / 2));
    const lipL = this.mesh(mouth, lipMat, new THREE.CapsuleGeometry(0.0065, mw, 3, 6).rotateX(HALF).translate(0, 0, -mw / 2));
    lipR.rotation.order = 'YXZ';
    lipL.rotation.order = 'YXZ';
    const gob = this.mesh(mouth, darkMat, new THREE.SphereGeometry(1, 10, 8).scale(0.016, 0.03, 0.03));
    const teeth = this.mesh(mouth, whiteMat, new RoundedBoxGeometry(0.012, 0.02, 0.05, 1, 0.005).translate(0.01, 0, 0));
    const tongue = this.mesh(mouth, this.material(0.5, 0xe0707a, false), new THREE.SphereGeometry(1, 8, 6).scale(0.02, 0.009, 0.015).translate(0.012, -0.012, 0.006));
    this.face = { eyes, lipL, lipR, gob, teeth, tongue };

    if (kev) this.buildHair(P, skull, cr);
    else this.buildGlasses(skull, cr, az, eyeY, er);
  }

  private buildHair(P: Palette, skull: THREE.Group, cr: { x: number; y: number; z: number; cy: number }): void {
    // A cap in two lobes, so there is a dip down the middle for the parting.
    const lobe = (z: number) =>
      paint(
        new THREE.SphereGeometry(1, 12, 7, 0, TAU, 0, PI * 0.56)
          .scale(cr.x + 0.014, cr.y + 0.026, cr.z * 0.88)
          .rotateZ(0.52)
          .translate(-0.008, cr.cy - 0.004, z),
        P.hair,
      );
    this.mesh(skull, this.hairMat, lobe(0.023), lobe(-0.023));

    // Curtains: one down each side of the face, one down the back, each two segments.
    const headJoint = this.j.head;
    const off = skull.position;
    const curtain = (ax: number, ay: number, az: number, w: number, d: number, len: number) => {
      const segs: Dangle[] = [];
      for (let i = 0; i < 2; i++) {
        const obj = new THREE.Object3D();
        headJoint.add(obj);
        const taper = i === 0 ? 1 : 0.9;
        this.mesh(obj, this.hairMat, slab(P.hair, w * taper, len + 0.035, d * taper, Math.min(w, d) * 0.45 * taper, 0, -len / 2, 0));
        segs.push({ obj, len, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
      }
      const wide = w > d ? new THREE.Vector3(w / 2, 0, 0) : new THREE.Vector3(0, 0, d / 2);
      this.strands.push({ joint: J.head, anchor: new THREE.Vector3(ax + off.x, ay + off.y, az + off.z), segs, tie: false, was: new THREE.Vector3(), live: false, wide, thin: Math.min(w, d) / 2 });
    };
    curtain(-0.02, 0.035, cr.z + 0.012, 0.12, 0.036, 0.2);
    curtain(-0.02, 0.035, -cr.z - 0.012, 0.12, 0.036, 0.2);
    curtain(-cr.x + 0.012, 0.02, 0, 0.042, 0.2, 0.22);
  }

  private buildGlasses(skull: THREE.Group, cr: { x: number; y: number; z: number; cy: number }, az: number, eyeY: number, er: number): void {
    const frame = 0x1d1a18;
    const parts: THREE.BufferGeometry[] = [];
    const ringR = er * 1.32;
    for (const side of [1, -1]) {
      const cx = cr.x * Math.cos(az) + 0.012;
      const cz = side * (cr.z * Math.sin(az) + 0.008);
      parts.push(paint(new THREE.TorusGeometry(ringR, 0.006, 6, 16).rotateY(HALF - side * az).translate(cx, eyeY, cz), frame));
      // Arm back to the ear.
      parts.push(slab(frame, 0.1, 0.008, 0.006, 0.002, cx - 0.062, eyeY + 0.006, side * (cr.z + 0.004)));
    }
    parts.push(slab(frame, 0.008, 0.008, 0.07, 0.003, cr.x + 0.012, eyeY + 0.006, 0));
    this.mesh(skull, this.material(0.35, 0xffffff, true, 0.5), ...parts);
  }

  private buildProbes(): void {
    const D = this.D;
    const add = (joint: number, x: number, y: number, z: number, r: number) => this.probes.push({ joint, at: new THREE.Vector3(x, y, z), r });
    for (const f of [J.footL, J.footR]) {
      // The four corners of the sole, the toe cap and the ankle.
      for (const z of [-0.058, 0.058]) {
        add(f, 0.195, -D.ankle + 0.01, z, 0.01);
        add(f, -0.085, -D.ankle + 0.01, z, 0.01);
      }
      add(f, 0.13, -D.ankle + 0.06, 0, 0.062);
      add(f, -0.012, 0.03, 0, 0.066);
    }
    for (const k of [J.shinL, J.shinR]) add(k, 0, 0, 0, this.ctx.kev ? 0.066 : 0.08);
    add(J.pelvis, 0, -0.01, 0, D.bumR);
    add(J.spine, 0, 0.09, 0, D.chestR);
    add(J.chest, 0, 0.1, 0, D.chestR);
    add(J.chest, 0, D.shoulderY, D.shoulderW, 0.06);
    add(J.chest, 0, D.shoulderY, -D.shoulderW, 0.06);
    // Skull: the crown (hair and all), the face and the jaw.
    if (this.ctx.kev) {
      add(J.head, -0.015, D.headC + 0.06, 0, 0.137);
      add(J.head, 0.025, D.headC - 0.01, 0, 0.122);
      add(J.head, 0.033, D.headC - 0.075, 0, 0.1);
    } else {
      add(J.head, 0.015, D.headC + 0.012, 0, 0.148);
      add(J.head, 0.029, D.headC - 0.04, 0, 0.126);
    }
    for (const e of [J.foreL, J.foreR]) add(e, 0, 0, 0, 0.045);
    for (const h of [J.handL, J.handR]) add(h, 0, -0.08, 0, 0.035);
  }

  // --- per frame ------------------------------------------------------------------------------

  update(dt: number, s: CharState): void {
    const d = clamp(dt, 0, 0.1);
    const c = this.ctx;
    c.time += d;

    // Which side the audience is on, eased so a turn-round does not pop.
    const camTarget = clamp(Math.cos(this.root.rotation.y) * 4, -1, 1);
    this.camF = this.started ? damp(this.camF, camTarget, 12, d) : camTarget;

    const speed = Math.abs(s.speed);
    const first = !this.started;
    // On the very first frame everything starts where it is, with no easing in.
    const e = first ? 1e3 : d;
    this.speedS = damp(this.speedS, speed, 10, e);
    this.goW = damp(this.goW, sm(this.speedS, 0.05, 0.7), 12, e);
    this.creepW = damp(this.creepW, s.creeping ? 1 : 0, 9, e);
    this.stairW = damp(this.stairW, s.onStairs ? 1 : 0, 9, e);
    this.groggyW = damp(this.groggyW, s.groggy ? 1 : 0, 6, e);
    this.carryW = damp(this.carryW, s.carrying ? 1 : 0, 10, e);
    this.wetW = damp(this.wetW, s.wet ? 1 : 0, 4, e);
    this.mingW = damp(this.mingW, s.minging ? 1 : 0, 4, e);
    this.snapW = damp(this.snapW, s.snapped ? 1 : 0, 10, e);
    this.bucketW = damp(this.bucketW, s.bucketHead ? 1 : 0, 8, e);
    c.bucket = this.bucketW;

    const p = this.out;
    this.locomotion(p, speed, d);
    if (s.action !== null) actionPose(p, c, s.action, clamp01(s.actionT));
    if (s.emote !== 'none') emotePose(p, c, s.emote, Math.max(0, s.emoteT));
    if (s.stunKind !== null) stunPose(p, c, s.stunKind, Math.max(0, s.stunT), s.stunTotal > 0 ? s.stunTotal : 1.5);

    // A change of act cross-fades from wherever the figure was; a hit lands on the instant.
    if (!first) {
      const hit = s.stunKind !== null && (s.stunKind !== this.prevStun || s.stunT < this.prevStunT - 0.05);
      if (hit) {
        this.fadeT = this.fadeDur = 0;
      } else if (s.stunKind !== this.prevStun) {
        this.startFade(0.22);
      } else if (s.action !== this.prevAction) {
        this.startFade(s.action === 'pickup' || this.prevAction === 'pickup' ? 0.06 : 0.16);
      } else if (s.emote !== this.prevEmote) {
        this.startFade(s.emote === 'shove' ? 0.04 : 0.18);
      }
    }
    this.prevAction = s.action;
    this.prevEmote = s.emote;
    this.prevStun = s.stunKind;
    this.prevStunT = s.stunT;
    if (this.fadeT < this.fadeDur) {
      this.fadeT += d;
      const w = sm(this.fadeT, 0, this.fadeDur);
      copyPose(this.pA, this.from);
      lerpPose(this.pA, p, w);
      copyPose(p, this.pA);
    }
    copyPose(this.last, p);
    this.started = true;

    this.applyPose(p, d);
    this.applyStatus(s);
  }

  private startFade(dur: number): void {
    copyPose(this.from, this.last);
    this.fadeT = 0;
    this.fadeDur = dur;
  }

  /** Idle, walk, run and creep blended by speed, with the carried-over conditions on top. */
  private locomotion(p: Pose, speed: number, d: number): void {
    const c = this.ctx;
    const D = this.D;
    const go = this.goW;
    const runAmt = sm(this.speedS, 1.7, 3.1);
    const creepW = this.creepW;
    const stairs = this.stairW;

    // Stride phase advances with distance covered, so planted feet stay put.
    const strideLen = mix(D.leg * mix(1.55, 3.2, runAmt) * (1 - 0.35 * stairs), D.leg * 1.25, creepW);
    this.phase = frac(this.phase + (speed * d) / strideLen);
    const th = this.phase * TAU;

    idle(p, c);
    if (go > 0.001) {
      walk(this.pA, c, th, stairs);
      if (runAmt > 0.001) {
        run(this.pB, c, th, stairs);
        lerpPose(this.pA, this.pB, runAmt);
      }
      lerpPose(p, this.pA, go);
    }
    if (creepW > 0.001) {
      creep(this.pA, c, th, go);
      lerpPose(p, this.pA, creepW);
    }

    const t = c.time;
    // Blink.
    const blink = hump(frac(t / 3.7), 0.0, 0.035);
    p.eyeOpen *= 1 - 0.92 * blink;

    const wet = this.wetW;
    if (wet > 0.001) {
      // Drippy and sorry for himself.
      p.chestP += 0.12 * wet;
      p.headP += 0.14 * wet;
      p.armLA += 0.14 * wet;
      p.armRA += 0.14 * wet;
      p.elbowL += 0.12 * wet;
      p.elbowR += 0.12 * wet;
      p.spineR += 0.012 * wet * Math.sin(t * 38);
      p.mouthCurve = mix(p.mouthCurve, -0.9, wet);
      p.browTilt = mix(p.browTilt, -0.6, wet * 0.7);
    }
    const ming = this.mingW;
    if (ming > 0.001) {
      // Trying not to breathe through the nose.
      p.browTilt = mix(p.browTilt, 0.9, ming);
      p.eyeOpen = mix(p.eyeOpen, 0.5, ming);
      p.mouthCurve = mix(p.mouthCurve, -0.8, ming);
      p.mouthWide = mix(p.mouthWide, 0.4, ming);
      p.mouthOpen = mix(p.mouthOpen, 0, ming);
      p.headP -= 0.08 * ming;
      p.armLA += 0.12 * ming;
      p.armRA += 0.12 * ming;
    }
    const groggy = this.groggyW;
    if (groggy > 0.001) {
      const a = Math.sin(t * 3.1);
      const b = Math.cos(t * 2.3);
      p.pelvisR += 0.14 * groggy * a;
      p.spineR += 0.2 * groggy * Math.sin(t * 3.1 - 0.9);
      p.spineP += groggy * (0.14 + 0.1 * b);
      p.headR += 0.38 * groggy * Math.sin(t * 2.7);
      p.headP += groggy * (0.2 + 0.22 * Math.cos(t * 2.7));
      p.hipZ += 0.06 * groggy * a;
      p.offX += 0.05 * groggy * b;
      p.armLA += groggy * (0.22 + 0.15 * a);
      p.armRA += groggy * (0.22 - 0.15 * a);
      p.armLP += 0.2 * groggy * b;
      p.armRP -= 0.2 * groggy * b;
      p.elbowL = mix(p.elbowL, 0.25, groggy);
      p.elbowR = mix(p.elbowR, 0.25, groggy);
      p.legLA += 0.12 * groggy;
      p.legRA += 0.12 * groggy;
      p.kneeL += 0.2 * groggy;
      p.kneeR += 0.2 * groggy;
      p.footL += 0.2 * groggy;
      p.footR += 0.2 * groggy;
      p.eyeOpen = mix(p.eyeOpen, 0.55, groggy);
      p.eyeCross = mix(p.eyeCross, 0.8, groggy);
      p.mouthOpen = mix(p.mouthOpen, 0.35, groggy);
      p.browTilt = mix(p.browTilt, -0.6, groggy);
    }
    const bucket = this.bucketW;
    if (bucket > 0.001) {
      // Can't see a thing: feel the way forward.
      const grope = Math.sin(t * 4.6);
      p.armLP = mix(p.armLP, 1.3 + 0.3 * grope, bucket);
      p.armRP = mix(p.armRP, 1.3 - 0.3 * grope, bucket);
      p.armLA = mix(p.armLA, 0.4, bucket);
      p.armRA = mix(p.armRA, 0.4, bucket);
      p.elbowL = mix(p.elbowL, 0.45, bucket);
      p.elbowR = mix(p.elbowR, 0.45, bucket);
      p.handLP = p.handRP = -0.6 * bucket;
      p.spineP -= 0.08 * bucket;
      p.spineR += 0.06 * bucket * Math.sin(t * 3.3);
    }
    const carry = this.carryW;
    if (carry > 0.001) {
      const keepP = p.armRP;
      const keepE = p.elbowR;
      p.armRP = 0.42 + 0.05 * Math.sin(th * 2) * go;
      levelForearm(p);
      p.armRP = mix(keepP, p.armRP, carry);
      p.elbowR = mix(keepE, p.elbowR, carry);
      p.armRA = mix(p.armRA, 0.12, carry);
      p.armRT = mix(p.armRT, 0.12, carry);
      p.handRP = mix(p.handRP, 0, carry);
    }
    const snapped = this.snapW;
    if (snapped > 0.001) {
      // Hand held up out of harm's way, hopping from foot to foot.
      p.armRP = mix(p.armRP, 1.05, snapped);
      p.armRA = mix(p.armRA, 0.3, snapped);
      p.armRT = mix(p.armRT, 0.2, snapped);
      p.elbowR = mix(p.elbowR, 1.95 + 0.12 * Math.sin(t * 24), snapped);
      p.handRP = mix(p.handRP, -0.3, snapped);
      const still = snapped * (1 - go);
      const hop = Math.sin(t * 7);
      p.offY += 0.05 * still * Math.abs(hop);
      p.legLP += 0.5 * still * Math.max(0, hop);
      p.kneeL += 1.0 * still * Math.max(0, hop);
      p.legRP += 0.5 * still * Math.max(0, -hop);
      p.kneeR += 1.0 * still * Math.max(0, -hop);
      p.spineP += 0.12 * snapped;
      p.headP -= 0.15 * snapped;
      p.eyeOpen = mix(p.eyeOpen, 0.25, snapped);
      p.browTilt = mix(p.browTilt, -0.8, snapped);
      p.mouthOpen = mix(p.mouthOpen, 0.45, snapped);
      p.mouthWide = mix(p.mouthWide, 1, snapped);
      p.teeth = mix(p.teeth, 1, snapped);
    }
  }

  /** Put a pose on the joints, stand the result on the floor, then let hair and tie follow. */
  private applyPose(p: Pose, dt: number): void {
    const j = this.j;
    const D = this.D;
    const cam = this.camF;

    j.pelvis.position.set(p.hipX, D.pelvisH, p.hipZ * cam);
    j.pelvis.rotation.set(p.pelvisR * cam, -p.pelvisY * cam, -p.pelvisP);
    j.spine.rotation.set(p.spineR * cam, -p.spineY * cam, -p.spineP);
    j.chest.rotation.z = -p.chestP;
    j.head.rotation.set(p.headR * cam, -p.headY * cam, -p.headP);
    j.armR.rotation.set(-p.armRA, p.armRT, p.armRP);
    j.armL.rotation.set(p.armLA, -p.armLT, p.armLP);
    j.foreR.rotation.z = p.elbowR;
    j.foreL.rotation.z = p.elbowL;
    j.handR.rotation.z = p.handRP;
    j.handL.rotation.z = p.handLP;
    j.legR.rotation.set(-p.legRA, p.legRT, p.legRP);
    j.legL.rotation.set(p.legLA, -p.legLT, p.legLP);
    j.shinR.rotation.z = -p.kneeR;
    j.shinL.rotation.z = -p.kneeL;
    j.footR.rotation.z = p.footR;
    j.footL.rotation.z = p.footL;

    // Forward kinematics in body space.
    const list = this.jointList;
    const fk = this.fk;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      o.updateMatrix();
      const parent = J_PARENT[i];
      if (parent < 0) fk[i].copy(o.matrix);
      else fk[i].multiplyMatrices(fk[parent], o.matrix);
    }

    // Rest the lowest point on the floor.
    let low = Infinity;
    for (let i = 0; i < this.probes.length; i++) {
      const pr = this.probes[i];
      const y = _v.copy(pr.at).applyMatrix4(fk[pr.joint]).y - pr.r;
      if (y < low) low = y;
    }
    const sy = clamp(1 + p.squash, 0.5, 1.5);
    const sxz = 1 / Math.sqrt(sy);
    this.body.scale.set(sxz, sy, sxz);
    this.body.position.set(p.offX, p.offY - low * sy, p.offZ * cam);
    this.body.updateMatrix();

    this.applyFace(p);
    this.swing(dt);
  }

  private applyFace(p: Pose): void {
    const f = this.face;
    const cam = this.camF;
    const open = clamp(p.eyeOpen, 0.06, 1.9);
    const shut = 1 - clamp01((open - 0.1) / 0.3);
    for (let i = 0; i < f.eyes.length; i++) {
      const e = f.eyes[i];
      e.white.scale.set(1, open, 0.85 + 0.15 * Math.min(open, 1.5));
      // A shut eye is a dark dash.
      const size = clamp(p.pupil, 0.3, 1.5);
      e.pupil.scale.set(1, mix(Math.min(1, open * 1.1) * size, 0.26, shut), mix(size, 1.9, shut));
      const look = 1 - shut;
      e.pupil.position.set(e.r * 0.36, e.r * 0.4 * p.lookY * look * Math.min(1, open), e.r * (-e.side * (0.16 + 0.42 * p.eyeCross) + 0.42 * p.lookZ * cam) * look);
      e.brow.position.set(e.r * 0.42, e.r * (1.3 + 0.45 * clamp(p.browUp, -0.5, 1.5) + 0.25 * Math.max(0, open - 1)), 0);
      e.brow.rotation.x = -e.side * clamp(p.browTilt, -1.2, 1.2) * 0.5;
    }
    const curve = clamp(p.mouthCurve, -1.2, 1.2) * 0.7;
    const wide = clamp(p.mouthWide, 0.2, 1.3);
    f.lipR.rotation.set(-curve, -0.75, 0);
    f.lipL.rotation.set(curve, 0.75, 0);
    f.lipR.scale.z = f.lipL.scale.z = wide;
    const gape = clamp01(p.mouthOpen);
    f.gob.visible = gape > 0.04;
    f.gob.scale.set(1, gape, 0.45 + 0.55 * wide);
    const teeth = clamp01(p.teeth);
    f.teeth.visible = teeth > 0.05 && gape > 0.04;
    f.teeth.scale.set(1, teeth * Math.min(1, gape * 2.2), 0.5 + 0.5 * wide);
    const tongue = clamp01(p.tongue);
    f.tongue.visible = tongue > 0.05;
    f.tongue.scale.setScalar(Math.max(0.05, tongue));
  }

  /** Hair and tie: short pendulum chains simulated in root space and dragged by their anchors. */
  private swing(dt: number): void {
    if (this.strands.length === 0) return;
    const D = this.D;
    const fk = this.fk;
    const bodyM = this.body.matrix;
    const drag = this.speedS * 2.2;
    // Things hair must not pass through: the skull and the top of the back.
    const headC = _a.set(0.015, D.headC, 0).applyMatrix4(fk[J.head]).applyMatrix4(bodyM);
    const chestC = _b.set(0, 0.08, 0).applyMatrix4(fk[J.chest]).applyMatrix4(bodyM);

    for (let si = 0; si < this.strands.length; si++) {
      const st = this.strands[si];
      _m.multiplyMatrices(bodyM, fk[st.joint]);
      _mi.copy(_m).invert();
      _q.setFromRotationMatrix(fk[st.joint]);
      _qi.copy(_q).invert();
      const start = _sc.copy(st.anchor).applyMatrix4(_m);
      // Carried part of the way by whatever it hangs from, so a lunge trails it without
      // leaving it behind altogether.
      const carry = st.live ? _carry.copy(start).sub(st.was).multiplyScalar(st.tie ? 0.35 : 0.6) : _carry.set(0, 0, 0);
      st.was.copy(start);
      // How far its middle must stay off the floor: more when the ribbon is up on its edge.
      const edge = Math.abs(_d.copy(st.wide).applyQuaternion(_q).y);
      const floor = 0.012 + Math.max(st.thin, edge);
      for (let i = 0; i < st.segs.length; i++) {
        const sg = st.segs[i];
        // Where it would hang if it were stiff: straight down the parent's own −Y.
        const rest = _v.set(0, -sg.len, 0).applyQuaternion(_q).add(start);
        if (!st.live || dt <= 0) {
          if (!st.live) {
            sg.pos.copy(rest);
            sg.vel.set(0, 0, 0);
          }
        } else {
          // Roots follow the head closely; ends are left to trail.
          const stiff = st.tie ? 10 : i === 0 ? 42 : 18;
          const ax = (rest.x - sg.pos.x) * stiff - drag;
          const ay = (rest.y - sg.pos.y) * stiff - 9.8 * 2.2;
          const az = (rest.z - sg.pos.z) * stiff;
          const keep = Math.exp(-7 * dt);
          sg.vel.x = (sg.vel.x + ax * dt) * keep;
          sg.vel.y = (sg.vel.y + ay * dt) * keep;
          sg.vel.z = (sg.vel.z + az * dt) * keep;
          const before = _d.copy(sg.pos);
          sg.pos.addScaledVector(sg.vel, dt).add(carry);
          this.constrain(st, sg, start, headC, chestC, floor);
          // Velocity is whatever actually happened, capped so a teleport cannot explode it.
          sg.vel.copy(sg.pos).sub(before).sub(carry).divideScalar(dt);
          const sp = sg.vel.length();
          if (sp > 4) sg.vel.multiplyScalar(4 / sp);
        }
        // Aim the segment from its start at the simulated tip, in the parent joint's space.
        const dir = _v.copy(sg.pos).sub(start);
        if (dir.lengthSq() < 1e-8) dir.set(0, -1, 0);
        dir.normalize().applyQuaternion(_qi);
        sg.obj.quaternion.setFromUnitVectors(DOWN, dir);
        sg.obj.position.copy(start).applyMatrix4(_mi);
        start.copy(sg.pos);
      }
      st.live = true;
    }
  }

  private constrain(st: Strand, sg: Dangle, start: THREE.Vector3, headC: THREE.Vector3, chestC: THREE.Vector3, floor: number): void {
    const pos = sg.pos;
    if (st.tie) {
      // The tie lies on the shirt front: keep it out of the chest, in chest space.
      pos.applyMatrix4(_mi);
      if (pos.x < 0.112) pos.x = 0.112;
      pos.z = clamp(pos.z, -0.1, 0.1);
      pos.applyMatrix4(_m);
    } else {
      this.pushOut(pos, headC, 0.122);
      this.pushOut(pos, chestC, 0.135);
    }
    // Fixed length.
    const dir = pos.sub(start);
    const len = dir.length();
    if (len < 1e-6) dir.set(0, -sg.len, 0);
    else dir.multiplyScalar(sg.len / len);
    pos.add(start);
    // The floor has the last word: the end slides along it rather than through it.
    if (pos.y < floor) {
      const dy = floor - start.y;
      pos.y = floor;
      if (Math.abs(dy) < sg.len) {
        const flat = Math.sqrt(sg.len * sg.len - dy * dy);
        const dx = pos.x - start.x;
        const dz = pos.z - start.z;
        const now = Math.sqrt(dx * dx + dz * dz);
        if (now > 1e-5) {
          pos.x = start.x + (dx * flat) / now;
          pos.z = start.z + (dz * flat) / now;
        } else {
          pos.x = start.x - flat;
        }
      }
    }
  }

  private pushOut(pos: THREE.Vector3, centre: THREE.Vector3, r: number): void {
    const dx = pos.x - centre.x;
    const dy = pos.y - centre.y;
    const dz = pos.z - centre.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r * r || d2 < 1e-10) return;
    const k = r / Math.sqrt(d2);
    pos.set(centre.x + dx * k, centre.y + dy * k, centre.z + dz * k);
  }

  /** Wet clothes go dark; a trapped hand swells, throbs and glows. */
  private applyStatus(s: CharState): void {
    const wet = this.wetW;
    if (Math.abs(wet - this.wetShown) > 0.004) {
      this.wetShown = wet;
      const k = mix(1, 0.6, wet);
      this.cloth.color.setRGB(k, k, mix(1, 0.66, wet));
      this.cloth.roughness = mix(0.92, 0.55, wet);
      this.hairMat.color.setRGB(mix(1, 0.62, wet), mix(1, 0.62, wet), mix(1, 0.66, wet));
      this.hairMat.roughness = mix(0.7, 0.35, wet);
    }
    const snapped = this.snapW;
    const t = this.ctx.time;
    // lub-dub
    const beat = Math.pow(Math.max(0, Math.sin(t * 9)), 6) + 0.5 * Math.pow(Math.max(0, Math.sin(t * 9 - 1.1)), 6);
    const throb = snapped * (0.3 + 0.35 * beat);
    if (snapped > 0.001 || this.snapShown !== 0) {
      this.snapShown = snapped > 0.001 ? 1 : 0;
      this.j.handR.scale.setScalar(1 + throb);
      this.handMat.color.copy(WHITE).lerp(RED, snapped * (0.55 + 0.3 * beat));
      this.handMat.emissive.setRGB(0.5 * throb * (s.snapped ? 1 : snapped), 0, 0);
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
    this.root.removeFromParent();
  }
}

/** Build the code-made Kev or Baz. */
export function createStandIn(who: Who): CharacterRig {
  return new StandIn(who);
}

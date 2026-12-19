import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { CharacterRig, CharState, ClipName, Who } from './CharacterRig';
import { BONE_ALIASES, IN_PLACE, asClipName, clipFor, fadeFor, matchBone, playbackFor, resolveClip } from './clips';

// The clip logic lives in clips.ts so tests can reach it without Three.js; it is re-exported
// here because this is where callers look for it.
export {
  CLIP_SPEED,
  FALLBACK,
  HIT_CLIPS,
  IN_PLACE,
  ONE_SHOT,
  asClipName,
  clipFor,
  fadeFor,
  fallbackChain,
  normBoneName,
  normClipName,
  playbackFor,
  resolveClip,
  type ClipChoice,
} from './clips';

/** Standing height in metres each model is scaled to, whatever size it was made at. */
export const CHARACTER_HEIGHT: Readonly<Record<Who, number>> = { kev: 1.7, baz: 1.62 };

/** Where things go when the model has no bone to hang them on (root space, facing +X). */
const FALLBACK_HAND = new THREE.Vector3(0.25, 0.9, 0.2);

/** The first four bytes of every .glb file: "glTF". */
const GLB_MAGIC = 0x46546c67;

let sharedLoader: GLTFLoader | null = null;

/**
 * One loader for both characters. Meshopt is wired in because its decoder is a single
 * self-contained module; Draco is deliberately not, because it needs decoder files hosted
 * beside the game. A Draco-compressed file fails to parse and the stand-in is used.
 */
function loader(): GLTFLoader {
  if (sharedLoader === null) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

/** Dev servers and static hosts answer a missing file with the index page and a 200. */
function isHtml(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').toLowerCase().includes('text/html');
}

/**
 * Cheap check that a model has been dropped in, so the usual case (no model yet) costs one
 * tiny request and prints nothing.
 */
async function looksPresent(url: string): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'HEAD' });
  } catch {
    return false;
  }
  // A few hosts refuse HEAD outright. That says nothing about the file, so let the GET decide.
  if (res.status === 405 || res.status === 501) return true;
  return res.ok && !isHtml(res);
}

/**
 * Load `characters/<who>.glb` if the owner has put one there.
 *
 * Resolves to null when there is no file (silently) or when the file cannot be used (with one
 * warning); the caller then keeps the code-built stand-in. It never rejects.
 */
export async function loadGltfCharacter(who: Who, baseUrl?: string): Promise<CharacterRig | null> {
  const base = baseUrl ?? import.meta.env.BASE_URL;
  const url = `${base.endsWith('/') ? base : `${base}/`}characters/${who}.glb`;
  if (!(await looksPresent(url))) return null;
  try {
    const res = await fetch(url);
    if (!res.ok || isHtml(res)) return null;
    const data = await res.arrayBuffer();
    const head = new DataView(data);
    if (data.byteLength < 12 || head.getUint32(0, true) !== GLB_MAGIC) {
      // An index page served without a content type is still "no model", not a broken one.
      if (data.byteLength > 0 && head.getUint8(0) === 0x3c) return null;
      throw new Error('it is not a binary glTF (.glb) file');
    }
    const gltf = await loader().parseAsync(data, THREE.LoaderUtils.extractUrlBase(url));
    return new GltfCharacter(who, gltf);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    const hint = /draco/i.test(why) ? ' Export it again without Draco compression (see docs/characters.md).' : '';
    console.warn(`[characters] ${url} could not be used, so the stand-in ${who} stays: ${why}.${hint}`);
    return null;
  }
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * Bounding box of the model as it is actually drawn in its rest pose. Skinned vertices are run
 * through their bones rather than read raw, because rigs converted from FBX often store the
 * mesh in centimetres and shrink it with the armature: the raw numbers can be 100 times out.
 */
function measure(model: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  // updateMatrixWorld (not updateWorldMatrix) so skinned meshes refresh their bind inverse.
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    if (pos === undefined) return;
    for (let i = 0; i < pos.count; i++) {
      mesh.getVertexPosition(i, _v);
      box.expandByPoint(_v.applyMatrix4(mesh.matrixWorld));
    }
  });
  return box;
}

/** Find a node by any of its usual names, nearest the top of the hierarchy first. */
function findNode(model: THREE.Object3D, aliases: readonly string[]): THREE.Object3D | null {
  const nodes: THREE.Object3D[] = [];
  model.traverse((o) => {
    // Meshes are sometimes called "Head" too; a bone of that name is what we are after.
    if (o.name !== '' && !(o as THREE.Mesh).isMesh) nodes.push(o);
  });
  const bones = nodes.filter((o) => (o as THREE.Bone).isBone);
  for (const pool of [bones, nodes]) {
    const name = matchBone(
      pool.map((o) => o.name),
      aliases,
    );
    if (name !== null) return pool.find((o) => o.name === name) ?? null;
  }
  return null;
}

/**
 * Hang `anchor` on `bone` so that right now it sits at `at` (world space), upright and at
 * scale 1. Undoing the bone's own scale and rotation here is what lets the game parent a
 * 30 cm bucket to it and get a 30 cm bucket, whatever units the rig was built in.
 */
function attach(anchor: THREE.Object3D, bone: THREE.Object3D, at: THREE.Vector3): void {
  bone.updateWorldMatrix(true, false);
  const local = new THREE.Matrix4().copy(bone.matrixWorld).invert();
  local.multiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z));
  local.decompose(anchor.position, anchor.quaternion, anchor.scale);
  bone.add(anchor);
}

/**
 * Roughly the middle of the palm. The hand bone itself sits at the wrist, which would leave
 * carried things hanging off the cuff.
 */
function palmPoint(hand: THREE.Object3D, height: number): THREE.Vector3 {
  const wrist = hand.getWorldPosition(new THREE.Vector3());
  const fingers = hand.children.filter((c) => (c as THREE.Bone).isBone);
  const middle = fingers.find((c) => /middle/i.test(c.name));
  if (middle !== undefined) return wrist.lerp(middle.getWorldPosition(new THREE.Vector3()), 0.6);
  if (fingers.length > 0) {
    const knuckles = new THREE.Vector3();
    for (const f of fingers) knuckles.add(f.getWorldPosition(_v));
    return wrist.lerp(knuckles.divideScalar(fingers.length), 0.6);
  }
  // No finger bones: carry on a little way past the wrist, in the direction the forearm points.
  if (hand.parent !== null) {
    const along = wrist.clone().sub(hand.parent.getWorldPosition(_v));
    if (along.lengthSq() > 1e-10) return wrist.addScaledVector(along.normalize(), 0.045 * height);
  }
  return wrist;
}

/**
 * Take the travel out of a walking clip so it plays on the spot: the game moves the
 * character, and a clip that also moves it makes it drift forward and snap back every loop.
 * Only the steady drift from first frame to last is removed (along the ground, and upwards
 * for a stair climb), so the bob and sway of the hips survive, and a clip that was already in
 * place is left as it was. tools/blender/pack_character.py does the same on export; this is
 * for files that did not come through it.
 */
function stripRootMotion(clip: THREE.AnimationClip, hips: THREE.Object3D): void {
  const name = `${hips.name !== '' ? hips.name : hips.uuid}.position`;
  const track = clip.tracks.find((t) => t.name === name);
  if (track === undefined) return;
  const { times, values } = track;
  const n = times.length;
  // Cubic-spline tracks carry tangents beside each value; leave those alone.
  if (n < 2 || values.length !== n * 3) return;
  const span = times[n - 1] - times[0];
  if (!(span > 0)) return;
  const last = (n - 1) * 3;
  for (let axis = 0; axis < 3; axis++) {
    const drift = values[last + axis] - values[axis];
    for (let i = 0; i < n; i++) values[i * 3 + axis] -= (drift * (times[i] - times[0])) / span;
  }
}

/**
 * A character loaded from a .glb, wrapped so the view can treat it exactly like a stand-in.
 *
 * The file can be any size and is expected to face +Z, which is what Blender's glTF exporter
 * produces for a model facing the front view. It is fitted once, at load, in its rest pose:
 * scaled to the character's height, feet put on y = 0, hips over the origin, and turned to
 * face +X.
 */
export class GltfCharacter implements CharacterRig {
  readonly who: Who;
  readonly root = new THREE.Group();
  readonly head = new THREE.Object3D();
  readonly hand = new THREE.Object3D();
  /** The game clips this file really has; anything else plays through a fallback. */
  readonly clips: readonly ClipName[];
  /** Things the owner may want to know about the file (missing bones, no animation…). */
  readonly notes: readonly string[];

  private readonly model: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly found = new Map<ClipName, THREE.AnimationClip>();
  private readonly actions = new Map<ClipName, THREE.AnimationAction>();
  /** Every node from just under `root` down to the hand bone, used to keep the hand level. */
  private readonly handChain: THREE.Object3D[] = [];
  private current: { clip: ClipName; action: THREE.AnimationAction } | null = null;
  private lastStunT = 0;
  private lastEmoteT = 0;

  constructor(who: Who, gltf: Pick<GLTF, 'scene' | 'animations'>) {
    this.who = who;
    const height = CHARACTER_HEIGHT[who];
    const notes: string[] = [];
    const model = gltf.scene;
    this.model = model;
    this.root.name = `${who}-model`;
    this.head.name = `${who}-head-anchor`;
    this.hand.name = `${who}-hand-anchor`;

    // Exports sometimes carry the scene's camera and lamp along; they must not light the house.
    const strays: THREE.Object3D[] = [];
    model.traverse((o) => {
      if ((o as THREE.Camera).isCamera || (o as THREE.Light).isLight) strays.push(o);
    });
    for (const o of strays) o.removeFromParent();

    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // A skinned mesh is culled by its rest-pose bounds, so it would vanish mid-tumble.
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const std = m as THREE.MeshStandardMaterial;
        // Materials stay as authored, but reflections must not outshine the room's lighting.
        if (std.isMeshStandardMaterial) std.envMapIntensity = 1;
      }
    });

    // Fit: measure the rest pose, before any clip has moved a bone.
    const box = measure(model);
    const tall = box.max.y - box.min.y;
    if (box.isEmpty() || !(tall > 1e-6)) throw new Error('there is no visible mesh in it');
    const k = height / tall;
    const hips = findNode(model, BONE_ALIASES.hips);
    const centre = hips !== null ? hips.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
    // A stray "hips" far from the body would shove the model off its spot; trust the box then.
    if (!box.containsPoint(centre)) box.getCenter(centre);

    const fit = new THREE.Group();
    fit.name = 'fit';
    fit.scale.setScalar(k);
    // glTF's front is +Z; the game's is +X. A quarter turn about Y takes (x, y, z) to (z, y, -x).
    fit.rotation.y = Math.PI / 2;
    fit.position.set(-k * centre.z, -k * box.min.y, k * centre.x);
    fit.add(model);
    this.root.add(fit);
    this.root.updateMatrixWorld(true);

    // Head: on top of the head (the rest-pose box ends there), straight above the head bone.
    const headBone = findNode(model, BONE_ALIASES.head);
    if (headBone !== null) {
      const at = headBone.getWorldPosition(new THREE.Vector3());
      // Clamped in case something else is the highest point (an arm raised in the rest pose).
      at.y += THREE.MathUtils.clamp(height - at.y, 0.05 * height, 0.45 * height);
      attach(this.head, headBone, at);
    } else {
      this.head.position.set(0, height, 0);
      this.root.add(this.head);
      notes.push('no "Head" bone, so things on the head will not follow it');
    }

    const handBone = findNode(model, BONE_ALIASES.rightHand);
    if (handBone !== null) {
      attach(this.hand, handBone, palmPoint(handBone, height));
      for (let o: THREE.Object3D | null = handBone; o !== null && o !== this.root; o = o.parent) this.handChain.unshift(o);
    } else {
      this.hand.position.copy(FALLBACK_HAND);
      this.root.add(this.hand);
      notes.push('no "RightHand" bone, so carried things will float beside the body');
    }

    const unknown: string[] = [];
    for (const clip of gltf.animations) {
      const name = asClipName(clip.name);
      if (name === null) unknown.push(clip.name);
      else if (!this.found.has(name)) this.found.set(name, clip);
    }
    if (hips !== null) {
      for (const [name, clip] of this.found) if (IN_PLACE.has(name)) stripRootMotion(clip, hips);
    }
    this.clips = [...this.found.keys()];
    if (this.found.size === 0) notes.push('no animation with a name the game knows, so it will stand like a statue');
    if (unknown.length > 0) notes.push(`animations ignored because of their names: ${unknown.join(', ')}`);
    this.notes = notes;
    this.mixer = new THREE.AnimationMixer(model);

    if (notes.length > 0) console.warn(`[characters] ${who}.glb loaded, but: ${notes.join('; ')}. See docs/characters.md.`);
  }

  update(dt: number, s: CharState): void {
    const want = clipFor(s);
    const clip = resolveClip(want.clip, (c) => this.found.has(c));
    if (clip !== null) {
      // A fallback has its own rate and loop flag: a run shown with the walk clip must be
      // timed as a walk, and a missing one-shot that lands on a looping clip should loop.
      const { loop, timeScale } = clip === want.clip ? want : playbackFor(clip, s.speed);
      // Hit twice the same way: the clock going backwards is the only sign of the second hit.
      const again = !loop && (s.stunKind !== null ? s.stunT < this.lastStunT : s.emote !== 'none' && s.emoteT < this.lastEmoteT);
      if (this.current === null || this.current.clip !== clip || again) this.play(clip, loop);
      if (this.current !== null) this.current.action.timeScale = timeScale;
      this.mixer.update(dt);
    }
    this.lastStunT = s.stunT;
    this.lastEmoteT = s.emoteT;
    this.levelHand();
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.actions.clear();
    this.current = null;
    this.root.removeFromParent();

    // Collected first: materials, textures and skeletons are shared between meshes.
    const materials = new Set<THREE.Material>();
    const skeletons = new Set<THREE.Skeleton>();
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) skeletons.add((mesh as THREE.SkinnedMesh).skeleton);
    });
    const textures = new Set<THREE.Texture>();
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) textures.add(value);
      m.dispose();
    }
    for (const t of textures) {
      t.dispose();
      // Decoded bitmaps are held outside the JS heap until closed.
      const image: unknown = t.source.data;
      if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
    }
    for (const sk of skeletons) sk.dispose();
  }

  private play(clip: ClipName, loop: boolean): void {
    const next = this.actionFor(clip);
    const prev = this.current !== null ? this.current.action : null;
    const fade = fadeFor(this.current !== null ? this.current.clip : null, clip);
    // Anything still fading out from an earlier switch would muddy the new blend.
    for (const a of this.actions.values()) if (a !== prev && a !== next) a.stop();
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = !loop;
    next.setEffectiveWeight(1);
    next.play();
    if (prev !== null && prev !== next) {
      if (fade > 0) prev.crossFadeTo(next, fade, false);
      else prev.stop();
    }
    this.current = { clip, action: next };
  }

  private actionFor(clip: ClipName): THREE.AnimationAction {
    let action = this.actions.get(clip);
    if (action === undefined) {
      // `found` is checked by resolveClip before a clip gets this far.
      action = this.mixer.clipAction(this.found.get(clip)!);
      this.actions.set(clip, action);
    }
    return action;
  }

  /**
   * Keep whatever is in the hand upright relative to the body. Stock animations twist the
   * wrist every which way, and a full bucket carried at the angle of the palm looks wrong;
   * following the hand's position but not its rotation is the dependable choice.
   */
  private levelHand(): void {
    if (this.handChain.length === 0) return;
    _q.identity();
    for (const o of this.handChain) _q.multiply(o.quaternion);
    this.hand.quaternion.copy(_q).invert();
  }
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { restState, type CharState } from '../src/view/chars/CharacterRig';
import { GltfCharacter, loadGltfCharacter } from '../src/view/chars/GltfCharacter';
import { stickFigureGlb } from './stickFigure';

async function build(who: 'kev' | 'baz', opts?: { clips?: boolean }) {
  const gltf = await new GLTFLoader().parseAsync(stickFigureGlb(opts), '');
  return new GltfCharacter(who, gltf);
}

const state = (over: Partial<CharState> = {}): CharState => ({ ...restState(), ...over });

/** World-space corners of the drawn (skinned) mesh. */
function drawnPoints(rig: GltfCharacter): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  rig.root.updateMatrixWorld(true);
  rig.root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
      pts.push(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld));
    }
  });
  return pts;
}

const worldOf = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  o.matrixWorld.decompose(p, q, s);
  return { p, q, s };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GltfCharacter: fitting the model', () => {
  test('feet on the floor, right height, facing +X, right hand towards +Z', async () => {
    const rig = await build('kev');
    const [footL, footR, top, nose, hand] = drawnPoints(rig);
    const k = 1.7 / 1.8;
    expect(footL.y).toBeCloseTo(0, 5);
    expect(footR.y).toBeCloseTo(0, 5);
    expect(top.y).toBeCloseTo(1.7, 5);
    expect(top.x).toBeCloseTo(0, 5);
    expect(top.z).toBeCloseTo(0, 5);
    // The nose was 15 cm along +Z in the file: it must now point along +X.
    expect(nose.x).toBeCloseTo(0.15 * k, 5);
    expect(nose.z).toBeCloseTo(0, 5);
    // The right hand was at -X in the file (the character's right when facing +Z).
    expect(hand.z).toBeCloseTo(0.6 * k, 5);
    expect(hand.x).toBeCloseTo(0, 5);
  });

  test('Baz is scaled to his own height', async () => {
    const rig = await build('baz');
    const ys = drawnPoints(rig).map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(0, 5);
    expect(Math.max(...ys)).toBeCloseTo(1.62, 5);
  });

  test('meshes cast and receive shadows and are never culled', async () => {
    const rig = await build('kev');
    let meshes = 0;
    rig.root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      meshes++;
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(true);
      expect(mesh.frustumCulled).toBe(false);
    });
    expect(meshes).toBe(1);
  });

  test('the head anchor is on top of the head, upright and in metres', async () => {
    const rig = await build('kev');
    const { p, q, s } = worldOf(rig.head);
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.y).toBeCloseTo(1.7, 5);
    expect(p.z).toBeCloseTo(0, 5);
    expect(s.x).toBeCloseTo(1, 5);
    expect(s.y).toBeCloseTo(1, 5);
    expect(s.z).toBeCloseTo(1, 5);
    expect(Math.abs(q.w)).toBeCloseTo(1, 5);
    expect(rig.head.parent?.name).toBe('mixamorigHead');
  });

  test('the hand anchor is just past the wrist, upright and in metres', async () => {
    const rig = await build('kev');
    const { p, q, s } = worldOf(rig.hand);
    const k = 1.7 / 1.8;
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.y).toBeCloseTo(1.0 * k, 5);
    expect(p.z).toBeCloseTo(0.55 * k + 0.045 * 1.7, 5);
    expect(s.x).toBeCloseTo(1, 5);
    expect(s.y).toBeCloseTo(1, 5);
    expect(s.z).toBeCloseTo(1, 5);
    expect(Math.abs(q.w)).toBeCloseTo(1, 5);
    expect(rig.hand.parent?.name).toBe('mixamorigRightHand');
  });

  test('clips are recognised by name, the rest are reported once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rig = await build('kev');
    expect([...rig.clips].sort()).toEqual(['idle', 'walk']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('mixamo.com');
  });
});

describe('GltfCharacter: animation', () => {
  test('a walk that travels is played on the spot, keeping its sway', async () => {
    const rig = await build('kev');
    const hips = rig.root.getObjectByName('mixamorigHips')!;
    const walking = state({ speed: 1.4 });
    rig.update(0, walking);
    expect(hips.position.z).toBeCloseTo(0, 4);
    rig.update(0.5, walking);
    expect(hips.position.z).toBeCloseTo(0, 4);
    expect(hips.position.x).toBeCloseTo(5, 4);
    expect(hips.position.y).toBeCloseTo(102, 4);
    rig.update(0.45, walking);
    expect(hips.position.z).toBeCloseTo(0, 4);
  });

  test('walking faster plays the clip faster', async () => {
    const rig = await build('kev');
    const hips = rig.root.getObjectByName('mixamorigHips')!;
    const fast = state({ speed: 2.1 });
    rig.update(0, fast);
    // 1.5 times the rate: a third of a second reaches the half-way key.
    rig.update(1 / 3, fast);
    expect(hips.position.x).toBeCloseTo(5, 3);
  });

  test('the head anchor follows the head, the hand anchor stays level', async () => {
    const rig = await build('kev');
    rig.update(0, state());
    rig.update(0.999, state());
    const head = worldOf(rig.head);
    const hand = worldOf(rig.hand);
    // The head has nodded about 60 degrees; whatever sits on it tips with it.
    expect(2 * Math.acos(Math.min(1, Math.abs(head.q.w)))).toBeGreaterThan(0.9);
    // The wrist has turned 90 degrees; what it carries has not.
    expect(Math.abs(hand.q.w)).toBeCloseTo(1, 5);
    expect(hand.s.x).toBeCloseTo(1, 5);
  });

  test('the hand stays level when the view turns the whole character', async () => {
    const rig = await build('kev');
    rig.root.rotation.y = Math.PI;
    rig.root.position.set(3, 0, 1);
    rig.update(0.5, state());
    const hand = worldOf(rig.hand);
    const root = worldOf(rig.root);
    expect(Math.abs(hand.q.dot(root.q))).toBeCloseTo(1, 5);
  });

  test('states with no clip of their own fall back without complaint', async () => {
    const rig = await build('kev');
    const states: Partial<CharState>[] = [
      { stunKind: 'bonk', stunT: 0, stunTotal: 2 },
      { stunKind: 'bonk', stunT: 0.5, stunTotal: 2 },
      { stunKind: 'bonk', stunT: 0, stunTotal: 2 },
      { emote: 'shove' },
      { action: 'wee', actionT: 0.3 },
      { groggy: true, speed: 1.9 },
      { onStairs: true, speed: 2.3 },
      { speed: 3.5 },
      { speed: 1.35, creeping: true },
      { carrying: true },
      {},
    ];
    for (const s of states) {
      for (let i = 0; i < 20; i++) rig.update(1 / 60, state(s));
    }
    for (const p of drawnPoints(rig)) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
  });

  test('a model with no animation still loads and stands there', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rig = await build('kev', { clips: false });
    expect(rig.clips).toEqual([]);
    rig.update(1 / 60, state({ speed: 2 }));
    expect(Math.max(...drawnPoints(rig).map((p) => p.y))).toBeCloseTo(1.7, 5);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('dispose releases everything and detaches the model', async () => {
    const rig = await build('kev');
    const scene = new THREE.Scene();
    scene.add(rig.root);
    rig.update(0.1, state());
    let disposed = 0;
    rig.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.addEventListener('dispose', () => disposed++);
    });
    rig.dispose();
    expect(disposed).toBe(1);
    expect(rig.root.parent).toBeNull();
  });
});

describe('loadGltfCharacter', () => {
  const reply = (status: number, type: string, body?: ArrayBuffer | string) => new Response(body ?? null, { status, headers: { 'content-type': type } });

  test('no file (404) means null and not a word in the console', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply(404, 'text/plain'));
    vi.stubGlobal('fetch', fetchMock);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadGltfCharacter('kev', '/')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual(['/characters/kev.glb', { method: 'HEAD' }]);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  test('the index page served in place of a missing file means null, quietly', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply(200, 'text/html; charset=utf-8'));
    vi.stubGlobal('fetch', fetchMock);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadGltfCharacter('baz', './')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('./characters/baz.glb');
    expect(warn).not.toHaveBeenCalled();
  });

  test('a network failure means null, quietly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadGltfCharacter('kev', '/')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  test('a real file is loaded and fitted', async () => {
    const glb = stickFigureGlb();
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'HEAD' ? reply(200, 'model/gltf-binary') : reply(200, 'model/gltf-binary', glb))));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rig = await loadGltfCharacter('baz', '/game');
    expect(rig).not.toBeNull();
    expect(rig!.who).toBe('baz');
    rig!.update(1 / 60, state());
    rig!.dispose();
  });

  test('a host that refuses HEAD still gets its file loaded', async () => {
    const glb = stickFigureGlb();
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'HEAD' ? reply(405, 'text/plain') : reply(200, 'application/octet-stream', glb))));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadGltfCharacter('kev', '/')).not.toBeNull();
  });

  test('a file that is not a model means null and exactly one warning', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'HEAD' ? reply(200, 'model/gltf-binary') : reply(200, 'model/gltf-binary', 'this is not a model at all'))));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadGltfCharacter('kev', '/')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });

  test('a truncated model means null and exactly one warning', async () => {
    const glb = stickFigureGlb().slice(0, 200);
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'HEAD' ? reply(200, 'model/gltf-binary') : reply(200, 'model/gltf-binary', glb))));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadGltfCharacter('kev', '/')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });
});

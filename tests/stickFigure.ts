import * as THREE from 'three';

/**
 * A stick figure built the awkward way real rigs often are: the mesh is in centimetres and the
 * armature shrinks it by 100. 1.8 m tall, facing +Z, nose 15 cm out in front, right hand out
 * to its right (-X). No textures, so it parses in plain Node with no DOM.
 */
export function stickFigureGlb(opts: { clips?: boolean } = {}): ArrayBuffer {
  const chunks: { bytes: Uint8Array }[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let offset = 0;
  const add = (data: Float32Array | Uint8Array | Uint16Array, type: string, componentType: number, count: number, extra: object = {}) => {
    const bytes = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length });
    accessors.push({ bufferView: views.length - 1, componentType, count, type, ...extra });
    chunks.push({ bytes: padded });
    offset += padded.length;
    return accessors.length - 1;
  };
  const FLOAT = 5126;

  // feet, top of head, nose, right hand
  const positions = new Float32Array([-10, 0, 0, 10, 0, 0, 0, 180, 0, 0, 160, 15, -60, 100, 0]);
  const POSITION = add(positions, 'VEC3', FLOAT, 5, { min: [-60, 0, 0], max: [10, 180, 15] });
  const JOINTS = add(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]), 'VEC4', 5121, 5);
  const WEIGHTS = add(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 'VEC4', FLOAT, 5);
  const INDICES = add(new Uint16Array([0, 1, 2, 2, 3, 4]), 'SCALAR', 5123, 6);

  // Inverse bind matrices for hips, head, right hand, with the armature's 0.01 folded in.
  const shrink = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01);
  const joint = (x: number, y: number, z: number) => shrink.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).invert().multiply(shrink);
  const ibm = new Float32Array([...joint(0, 100, 0).elements, ...joint(0, 150, 0).elements, ...joint(-55, 100, 0).elements]);
  const IBM = add(ibm, 'MAT4', FLOAT, 3);

  const animations: object[] = [];
  if (opts.clips !== false) {
    // A walk that travels a metre forward (local +Z, in centimetres) with a 5 cm sway.
    const walkT = add(new Float32Array([0, 0.5, 1]), 'SCALAR', FLOAT, 3, { min: [0], max: [1] });
    const walkV = add(new Float32Array([0, 100, 0, 5, 102, 50, 0, 100, 100]), 'VEC3', FLOAT, 3);
    const idleT = add(new Float32Array([0, 1]), 'SCALAR', FLOAT, 2, { min: [0], max: [1] });
    const nod = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 3);
    const twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const idleHead = add(new Float32Array([0, 0, 0, 1, ...nod.toArray()]), 'VEC4', FLOAT, 2);
    const idleHand = add(new Float32Array([0, 0, 0, 1, ...twist.toArray()]), 'VEC4', FLOAT, 2);
    animations.push(
      {
        name: 'Armature|walk',
        channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }],
        samplers: [{ input: walkT, output: walkV, interpolation: 'LINEAR' }],
      },
      {
        name: 'Idle.001',
        channels: [
          { sampler: 0, target: { node: 2, path: 'rotation' } },
          { sampler: 1, target: { node: 3, path: 'rotation' } },
        ],
        samplers: [
          { input: idleT, output: idleHead, interpolation: 'LINEAR' },
          { input: idleT, output: idleHand, interpolation: 'LINEAR' },
        ],
      },
      { name: 'mixamo.com', channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }], samplers: [{ input: idleT, output: idleHead }] },
    );
  }

  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 4] }],
    nodes: [
      { name: 'Armature', scale: [0.01, 0.01, 0.01], children: [1] },
      { name: 'mixamorig:Hips', translation: [0, 100, 0], children: [2, 3] },
      { name: 'mixamorig:Head', translation: [0, 50, 0] },
      { name: 'mixamorig:RightHand', translation: [-55, 0, 0] },
      { name: 'Body', mesh: 0, skin: 0 },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION, JOINTS_0: JOINTS, WEIGHTS_0: WEIGHTS }, indices: INDICES }] }],
    skins: [{ joints: [1, 2, 3], inverseBindMatrices: IBM, skeleton: 1 }],
    ...(animations.length > 0 ? { animations } : {}),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };

  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(text.length / 4) * 4;
  const out = new ArrayBuffer(12 + 8 + jsonLen + 8 + offset);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.byteLength, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  u8.fill(0x20, 20, 20 + jsonLen);
  u8.set(text, 20);
  dv.setUint32(20 + jsonLen, offset, true);
  dv.setUint32(24 + jsonLen, 0x004e4942, true);
  let at = 28 + jsonLen;
  for (const c of chunks) {
    u8.set(c.bytes, at);
    at += c.bytes.length;
  }
  return out;
}

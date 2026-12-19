import * as THREE from 'three';
import { QUALITY, isQualityName } from './core/Quality';
import { CameraRig } from './view/CameraRig';
import { Lighting } from './view/env/Lighting';
import { buildSet } from './view/env/Set';
import { Sky } from './view/env/Sky';
import { Renderer } from './view/Renderer';

// Temporary viewer while the set is being built.
const params = new URLSearchParams(location.search);
const qn = params.get('quality');
const q = QUALITY[isQualityName(qn) ? qn : 'high'];
const canvas = document.getElementById('game') as HTMLCanvasElement;
const scene = new THREE.Scene();
const rig = new CameraRig();
const gfx = new Renderer(canvas, q, scene, rig.camera);
const set = buildSet();
scene.add(set.group);
import('three/examples/jsm/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => {
  const pm = new THREE.PMREMGenerator(gfx.renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.28;
});
const sky = new Sky();
scene.add(sky.mesh);
const lights = new Lighting(scene, set.reg, q);
for (const d of set.reg.doors) d.leaf.rotation.y = d.side * 0.6;
if (params.has('noao') && gfx.ao) gfx.ao.enabled = false;
if (params.has('nobloom')) gfx.bloom.enabled = false;
if (params.has('rummage')) for (const f of set.reg.rummage.values()) f(true);
scene.fog = new THREE.FogExp2(0x000000, 0.006);
const dusk = Number(params.get('dusk') ?? 0);
rig.want.x = Number(params.get('x') ?? 8);
rig.want.y = Number(params.get('y') ?? 2.75);
rig.want.height = Number(params.get('h') ?? 6.9);
rig.snap();
const resize = () => {
  gfx.resize(window.innerWidth, window.innerHeight);
  rig.resize(window.innerWidth / window.innerHeight);
};
window.addEventListener('resize', resize);
resize();
let t = 0;
const frame = () => {
  t += 1 / 60;
  sky.setDusk(dusk);
  lights.setDusk(dusk);
  (scene.fog as THREE.FogExp2).color.copy(sky.horizon);
  rig.update(1 / 60);
  sky.update(t, rig.camera);
  lights.update(t, 1 / 60, new THREE.Vector3(rig.want.x, 0, 0), null);
  gfx.grade.uniforms.uTime.value = t;
  gfx.render(1 / 60);
  (window as unknown as { __frames: number }).__frames = ((window as unknown as { __frames: number }).__frames || 0) + 1;
  requestAnimationFrame(frame);
};
frame();

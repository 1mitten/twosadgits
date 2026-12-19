import * as THREE from 'three';

/**
 * Dusk over the rooftops. One number drives the lot: 0 is golden hour, 1 is full night. The sun
 * goes down behind the house, so the sky is at its brightest low on the horizon at the back.
 */
export class Sky {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  /** Colour of the sky at the horizon right now; fog and ambient light borrow it. */
  readonly horizon = new THREE.Color();
  readonly zenith = new THREE.Color();

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(-0.35, 0.08, -1).normalize() },
        uStars: { value: 0 },
        uCloud: { value: new THREE.Color() },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = modelViewMatrix * vec4(position, 0.0);
          gl_Position = projectionMatrix * vec4(p.xyz, 1.0);
          gl_Position.z = gl_Position.w;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uZenith, uHorizon, uGlow, uCloud, uSunDir;
        uniform float uStars, uTime;
        varying vec3 vDir;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
          return s;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          float t = pow(smoothstep(-0.05, 0.75, h), 0.55);
          vec3 col = mix(uHorizon, uZenith, t);
          // The glow where the sun went down.
          float s = max(dot(normalize(vec3(d.x, d.y * 2.2, d.z)), normalize(vec3(uSunDir.x, uSunDir.y * 2.2, uSunDir.z))), 0.0);
          col += uGlow * (pow(s, 6.0) * 0.55 + pow(s, 60.0) * 1.2) * smoothstep(-0.08, 0.1, d.y + 0.05);
          // Long streaky clouds catching the last light from below.
          vec2 cp = vec2(atan(d.x, -d.z) * 2.2, d.y * 9.0);
          float c = fbm(cp * vec2(1.0, 2.6) + vec2(uTime * 0.004, 0.0));
          float band = smoothstep(0.52, 0.78, c) * smoothstep(0.02, 0.2, d.y) * (1.0 - smoothstep(0.35, 0.8, d.y));
          col = mix(col, uCloud + uGlow * pow(s, 3.0) * 0.6, band * 0.75);
          // Stars.
          vec2 sp = vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0))) * 90.0;
          vec2 cell = floor(sp);
          float star = step(0.985, hash(cell)) * smoothstep(0.35, 0.0, length(fract(sp) - 0.5));
          star *= 0.6 + 0.4 * sin(uTime * (1.0 + hash(cell + 3.0) * 3.0) + hash(cell) * 6.28);
          col += vec3(0.9, 0.95, 1.0) * star * uStars * smoothstep(0.05, 0.3, d.y) * (1.0 - band);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.setDusk(0);
  }

  setDusk(k: number) {
    const u = this.mat.uniforms;
    const zen = ramp(k, [0x41669c, 0x2c3f7a, 0x141d45, 0x060918]);
    const hor = ramp(k, [0xf7b56a, 0xe8794a, 0x6a3a5e, 0x141a36]);
    const glow = ramp(k, [0xffd88a, 0xff8a3a, 0x8a3050, 0x05060c]);
    const cloud = ramp(k, [0xb98a92, 0x8a4a5e, 0x2c2748, 0x0b0e1e]);
    (u.uZenith.value as THREE.Color).copy(zen);
    (u.uHorizon.value as THREE.Color).copy(hor);
    (u.uGlow.value as THREE.Color).copy(glow);
    (u.uCloud.value as THREE.Color).copy(cloud);
    u.uStars.value = THREE.MathUtils.smoothstep(k, 0.45, 0.9);
    this.horizon.copy(hor);
    this.zenith.copy(zen);
  }

  update(t: number, camera: THREE.Camera) {
    this.mat.uniforms.uTime.value = t;
    this.mesh.position.copy(camera.position);
  }
}

const a = new THREE.Color();
const b = new THREE.Color();
/** Blend along a list of colours, k in 0…1. */
export function ramp(k: number, stops: readonly number[]): THREE.Color {
  const f = Math.max(0, Math.min(0.9999, k)) * (stops.length - 1);
  const i = Math.floor(f);
  return a
    .setHex(stops[i])
    .lerp(b.setHex(stops[i + 1]), f - i)
    .clone();
}

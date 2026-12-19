import * as THREE from 'three';

/**
 * The last look pass, in linear light before tone mapping: tilt-shift blur (sharp in a band
 * across the middle, soft above and below, which is what makes the house read as a miniature),
 * vignette, a colour grade, a white impact flash and film grain.
 */
export const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uAspect: { value: 1 },
    uTime: { value: 0 },
    /** Centre of the sharp band, 0 (bottom) … 1 (top). */
    uFocus: { value: 0.5 },
    uBand: { value: 0.39 },
    uBlur: { value: 0.012 },
    uVignette: { value: 0.5 },
    uGrain: { value: 0.035 },
    uSaturation: { value: 1.08 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uFlash: { value: 0 },
    /** 0 = normal, 1 = everything outside the pool of light is black (lights out). */
    uDark: { value: 0 },
    uPool: { value: new THREE.Vector3(0.5, 0.5, 0.2) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uAspect, uTime, uFocus, uBand, uBlur, uVignette, uGrain, uSaturation, uFlash, uDark;
    uniform vec3 uTint;
    uniform vec3 uPool;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      float away = abs(vUv.y - uFocus);
      float amount = smoothstep(uBand, uBand + 0.22, away) * uBlur;
      vec3 col = vec3(0.0);
      float total = 0.0;
      // Golden-angle disc, 12 taps.
      for (int i = 0; i < 12; i++) {
        float fi = float(i);
        float r = sqrt((fi + 0.5) / 12.0);
        float a = fi * 2.39996323;
        vec2 o = vec2(cos(a) / uAspect, sin(a)) * r * amount;
        col += texture2D(tDiffuse, vUv + o).rgb;
        total += 1.0;
      }
      col /= total;

      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSaturation) * uTint;

      vec2 q = vUv - 0.5;
      q.x *= uAspect * 0.75;
      col *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q) * 1.25);

      if (uDark > 0.0) {
        vec2 d = vUv - uPool.xy;
        d.x *= uAspect;
        float pool = 1.0 - smoothstep(uPool.z * 0.55, uPool.z, length(d));
        col *= mix(1.0, 0.06 + 0.94 * pool, uDark);
      }

      col += uFlash;
      col += (hash(vUv * vec2(1920.0, 1080.0) + uTime * 60.0) - 0.5) * uGrain * (0.4 + l);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

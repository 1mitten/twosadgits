import * as THREE from 'three';
import type { CharState, CharacterRig, Who } from './CharacterRig';

/** The plainest possible figure: used only if the proper stand-in cannot be built. */
export function createBlockCharacter(who: Who): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const h = who === 'kev' ? 1.78 : 1.62;
  const mat = new THREE.MeshStandardMaterial({ color: who === 'kev' ? 0xd9d2c0 : 0x5a6a3a, roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xe8b89a, roughness: 0.7 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(who === 'kev' ? 0.2 : 0.26, h - 0.85, 6, 12), mat);
  torso.position.y = (h - 0.25) / 2;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), skin);
  skull.position.y = h - 0.17;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), skin);
  nose.position.set(0.17, h - 0.18, 0);
  for (const m of [torso, skull, nose]) {
    m.castShadow = true;
    body.add(m);
  }
  const hand = new THREE.Object3D();
  hand.position.set(0.3, h * 0.55, 0.22);
  const head = new THREE.Object3D();
  head.position.set(0, h, 0);
  body.add(hand, head);
  let t = 0;
  return {
    who,
    root,
    hand,
    head,
    update(dt: number, s: CharState) {
      t += dt * (1 + s.speed * 2);
      const down = s.stunKind ? Math.min(1, s.stunT * 6) * Math.min(1, (s.stunTotal - s.stunT) * 3) : 0;
      body.rotation.z = -down * 1.45;
      body.position.y = Math.abs(Math.sin(t * 5)) * (s.speed > 0 ? 0.05 : 0.01) + down * 0.2;
      body.rotation.x = s.action ? Math.sin(t * 9) * 0.08 : 0;
    },
    dispose() {
      torso.geometry.dispose();
      skull.geometry.dispose();
      nose.geometry.dispose();
      mat.dispose();
      skin.dispose();
    },
  };
}

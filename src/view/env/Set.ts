import * as THREE from 'three';
import { Builder } from './build';
import { Mats } from './Materials';
import { makeTextures } from './ProceduralTextures';
import { Registry } from './Registry';
import { buildInteriors } from './Interiors';
import { buildOutdoors } from './Outdoors';
import { buildCellar } from './Cellar';
import { buildStructure } from './Structure';

export interface GameSet {
  group: THREE.Group;
  reg: Registry;
  mats: Mats;
}

/** Build the whole world: house, garden, street and pub. */
export function buildSet(): GameSet {
  const mats = new Mats(makeTextures());
  const reg = new Registry();
  const group = new THREE.Group();
  const b = new Builder();
  buildStructure(b, mats, reg);
  buildInteriors(b, mats, reg);
  buildOutdoors(b, mats, reg);
  buildCellar(b, mats, reg);
  group.add(b.finish('house'));
  group.add(reg.dynamic);
  return { group, reg, mats };
}

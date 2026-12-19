/**
 * The house, garden, street and pub as plain data. Everything is laid out along one axis (x, in
 * metres, left to right) on three floors: the cellar, the ground and upstairs. The view builds the 3D set from the same numbers, so a
 * sofa that can be searched in the sim is the sofa you see.
 */

/** -1 is the cellar, 0 the ground (house, garden, street and pub), 1 upstairs. */
export type Floor = -1 | 0 | 1;

/** Height of one storey, floor to floor. */
export const STOREY = 2.9;

export const GROUND_MIN = -13.8;
export const GROUND_MAX = 45.6;
export const UPPER_MIN = 0.35;
export const UPPER_MAX = 15.65;
export const CELLAR_MIN = 5.85;
export const CELLAR_MAX = 15.65;

/** The stairs rise to the right: foot on the ground floor at x0, head on the upper floor at x1. */
export const STAIR = { x0: 6.3, x1: 9.5 } as const;

/** The cellar steps run under the stairs: foot in the cellar at x0, head in the hall at x1. */
export const CELLAR_STAIR = { x0: 6.4, x1: 8.9 } as const;

/**
 * The drainpipe up the back wall: foot in the garden at x0, and at the top you climb in through
 * the bathroom window to x1. `height` is the metres of climbing.
 */
export const PIPE = { x0: -0.6, x1: 0.5, height: 3.6 } as const;

/** A way between two floors. The player's `where` is `on` while they are on it. */
export interface Link {
  id: 'stairs' | 'cellar' | 'pipe';
  on: 's' | 'd' | 'p';
  lo: { floor: Floor; x: number };
  hi: { floor: Floor; x: number };
}

export const LINKS: readonly Link[] = [
  { id: 'stairs', on: 's', lo: { floor: 0, x: STAIR.x0 }, hi: { floor: 1, x: STAIR.x1 } },
  { id: 'cellar', on: 'd', lo: { floor: -1, x: CELLAR_STAIR.x0 }, hi: { floor: 0, x: CELLAR_STAIR.x1 } },
  { id: 'pipe', on: 'p', lo: { floor: 0, x: PIPE.x0 }, hi: { floor: 1, x: PIPE.x1 } },
];

export const PUB_DOOR_X = 40;
export const BAR_X = 43.6;

export type RoomId = 'garden' | 'kitchen' | 'hall' | 'lounge' | 'front' | 'street' | 'pub' | 'bathroom' | 'landing' | 'bedroom' | 'cellar' | 'coalhole';

export interface Room {
  id: RoomId;
  name: string;
  floor: Floor;
  x0: number;
  x1: number;
  indoor: boolean;
}

export const ROOMS: readonly Room[] = [
  { id: 'garden', name: 'Back garden', floor: 0, x0: -14, x1: 0, indoor: false },
  { id: 'kitchen', name: 'Kitchen', floor: 0, x0: 0, x1: 5.5, indoor: true },
  { id: 'hall', name: 'Hall', floor: 0, x0: 5.5, x1: 10, indoor: true },
  { id: 'lounge', name: 'Lounge', floor: 0, x0: 10, x1: 16, indoor: true },
  { id: 'front', name: 'Front step', floor: 0, x0: 16, x1: 18.5, indoor: false },
  { id: 'street', name: 'The street', floor: 0, x0: 18.5, x1: 40, indoor: false },
  { id: 'pub', name: 'The Legless Arms', floor: 0, x0: 40, x1: 46, indoor: true },
  { id: 'bathroom', name: 'Bathroom', floor: 1, x0: 0, x1: 5.5, indoor: true },
  { id: 'landing', name: 'Landing', floor: 1, x0: 5.5, x1: 10, indoor: true },
  { id: 'bedroom', name: 'Bedroom', floor: 1, x0: 10, x1: 16, indoor: true },
  { id: 'cellar', name: 'Cellar', floor: -1, x0: 5.5, x1: 11.5, indoor: true },
  { id: 'coalhole', name: 'Coal hole', floor: -1, x0: 11.5, x1: 16, indoor: true },
];

export function roomAt(floor: Floor, x: number): Room {
  for (const r of ROOMS) if (r.floor === floor && x >= r.x0 && x < r.x1) return r;
  if (floor === -1) return x < 11.5 ? ROOMS[10] : ROOMS[11];
  return floor === 0 ? (x < 0 ? ROOMS[0] : ROOMS[6]) : x < 5.5 ? ROOMS[7] : ROOMS[9];
}

export interface Door {
  id: string;
  name: string;
  floor: Floor;
  x: number;
  /** Buckets and the Nutcracker can be rigged here. */
  trappable: boolean;
}

export const DOORS: readonly Door[] = [
  { id: 'loo', name: 'outside loo door', floor: 0, x: -12.3, trappable: true },
  { id: 'back', name: 'back door', floor: 0, x: 0, trappable: true },
  { id: 'kitchen', name: 'kitchen door', floor: 0, x: 5.5, trappable: true },
  { id: 'lounge', name: 'lounge door', floor: 0, x: 10, trappable: true },
  { id: 'front', name: 'front door', floor: 0, x: 16, trappable: true },
  { id: 'pub', name: 'pub door', floor: 0, x: PUB_DOOR_X, trappable: false },
  { id: 'bathroom', name: 'bathroom door', floor: 1, x: 5.5, trappable: true },
  { id: 'bedroom', name: 'bedroom door', floor: 1, x: 10, trappable: true },
  { id: 'coalhole', name: 'coal hole door', floor: -1, x: 11.5, trappable: true },
];

export interface Spot {
  id: string;
  name: string;
  floor: Floor;
  x: number;
  /** Seconds of rummaging. */
  time: number;
}

/** Places loose change can be hiding. */
export const SPOTS: readonly Spot[] = [
  { id: 'compost', name: 'compost bin', floor: 0, x: -11.4, time: 3.3 },
  { id: 'shedshelf', name: 'shed shelf', floor: 0, x: -9.7, time: 2.4 },
  { id: 'toolbox', name: 'toolbox', floor: 0, x: -8.85, time: 2.4 },
  { id: 'wellies', name: 'old wellies', floor: 0, x: -7.95, time: 2.1 },
  { id: 'birdtable', name: 'bird table', floor: 0, x: -5.4, time: 1.8 },
  { id: 'gnome', name: 'garden gnome', floor: 0, x: -3.4, time: 1.8 },
  { id: 'plantpot', name: 'plant pot', floor: 0, x: -2, time: 2.1 },
  { id: 'biscuits', name: 'biscuit tin', floor: 0, x: 1.5, time: 2 },
  { id: 'oven', name: 'oven', floor: 0, x: 2.95, time: 2.4 },
  { id: 'washer', name: 'washing machine', floor: 0, x: 3.7, time: 3.3 },
  { id: 'drawer', name: 'cutlery drawer', floor: 0, x: 4.7, time: 2.2 },
  { id: 'coats', name: 'coat pockets', floor: 0, x: 5.95, time: 2.7 },
  { id: 'hoover', name: 'hoover bag', floor: 0, x: 7.9, time: 3.6 },
  { id: 'shoes', name: 'shoe rack', floor: 0, x: 9.55, time: 2.1 },
  { id: 'records', name: 'record player', floor: 0, x: 10.75, time: 2.1 },
  { id: 'sofa', name: 'sofa cushions', floor: 0, x: 12, time: 3.3 },
  { id: 'ashtray', name: 'jar on the mantelpiece', floor: 0, x: 13.25, time: 1.8 },
  { id: 'armchair', name: 'armchair', floor: 0, x: 14.25, time: 2.7 },
  { id: 'telly', name: 'telly cabinet', floor: 0, x: 15.2, time: 2.4 },
  { id: 'doormat', name: 'doormat', floor: 0, x: 16.7, time: 1.5 },
  { id: 'recycling', name: 'recycling box', floor: 0, x: 18.3, time: 2.4 },
  { id: 'drain', name: 'drain grate', floor: 0, x: 24.3, time: 3.3 },
  { id: 'phonebox', name: 'phone box coin return', floor: 0, x: 27, time: 1.8 },
  { id: 'tub', name: 'flower tub', floor: 0, x: 35.2, time: 2.1 },
  { id: 'bench', name: 'pub bench', floor: 0, x: 37, time: 2.1 },
  { id: 'bathpanel', name: 'bath panel', floor: 1, x: 0.45, time: 3 },
  { id: 'cabinet', name: 'bathroom cabinet', floor: 1, x: 2.55, time: 2.1 },
  { id: 'laundry', name: 'laundry basket', floor: 1, x: 4.7, time: 3 },
  { id: 'airing', name: 'airing cupboard', floor: 1, x: 6.05, time: 2.7 },
  { id: 'fern', name: 'dead fern', floor: 1, x: 7.2, time: 1.8 },
  { id: 'bookshelf', name: 'bookshelf', floor: 1, x: 8.5, time: 2.4 },
  { id: 'bedside', name: 'bedside drawer', floor: 1, x: 10.85, time: 2 },
  { id: 'pillow', name: 'pillowcase', floor: 1, x: 11.6, time: 1.8 },
  { id: 'mattress', name: 'under the mattress', floor: 1, x: 12.3, time: 3.6 },
  { id: 'desk', name: 'desk drawer', floor: 1, x: 13.35, time: 2.1 },
  { id: 'piggy', name: 'piggy bank', floor: 1, x: 14.3, time: 1.8 },
  { id: 'wardrobe', name: 'wardrobe', floor: 1, x: 15.2, time: 3 },
  { id: 'paint', name: 'old paint tins', floor: -1, x: 7.3, time: 2.1 },
  { id: 'trunk', name: 'mouldy trunk', floor: -1, x: 8.3, time: 3.3 },
  { id: 'meter', name: 'coin meter', floor: -1, x: 12.6, time: 4.2 },
  { id: 'coal', name: 'coal heap', floor: -1, x: 14.3, time: 3.6 },
];

/** The meter always has the biggest coin in it: the reason to go down there at all. */
export const JACKPOT_SPOT = 'meter';

export type FixtureKind = 'sink' | 'tap' | 'bath' | 'toilet' | 'fridge' | 'fuse' | 'bin' | 'slab' | 'crate' | 'stopcock' | 'chute' | 'phone' | 'trolley';

export interface Fixture {
  id: string;
  kind: FixtureKind;
  name: string;
  floor: Floor;
  x: number;
}

/** Things you use where they stand. */
export const FIXTURES: readonly Fixture[] = [
  { id: 'outloo', kind: 'toilet', name: 'outside loo', floor: 0, x: -13.1 },
  { id: 'tap', kind: 'tap', name: 'garden hose', floor: 0, x: -0.85 },
  { id: 'fridge', kind: 'fridge', name: 'fridge', floor: 0, x: 0.7 },
  { id: 'sink', kind: 'sink', name: 'kitchen sink', floor: 0, x: 2.3 },
  { id: 'phone', kind: 'phone', name: 'phone', floor: 0, x: 6.85 },
  { id: 'chute', kind: 'chute', name: 'coal chute', floor: 0, x: 17.55 },
  { id: 'trolley', kind: 'trolley', name: 'shopping trolley', floor: 0, x: 20.2 },
  { id: 'bin', kind: 'bin', name: 'wheelie bin', floor: 0, x: 21.5 },
  { id: 'crate', kind: 'crate', name: 'milk crate', floor: 0, x: 25.7 },
  { id: 'slab', kind: 'slab', name: 'loose paving slab', floor: 0, x: 32 },
  { id: 'bath', kind: 'bath', name: 'bath', floor: 1, x: 1.2 },
  { id: 'toilet', kind: 'toilet', name: 'toilet', floor: 1, x: 3.7 },
  { id: 'fuse', kind: 'fuse', name: 'fuse box', floor: -1, x: 9.5 },
  { id: 'stopcock', kind: 'stopcock', name: 'stopcock', floor: -1, x: 10.7 },
];

/** Where the coal chute drops you, and where the trolley runs out of road. */
export const CHUTE_LANDING_X = 15.0;
export const TROLLEY_END_X = 38.2;
/** Where the post lands: on the mat inside the front door. */
export const POST_X = 15.45;

export type ItemKind = 'bucket' | 'broom' | 'rake' | 'carpet' | 'nutcracker' | 'mousetrap' | 'soap' | 'glue' | 'umbrella' | 'box';

export interface ItemSpawn {
  kind: ItemKind;
  floor: Floor;
  x: number;
}

/** Where the holdable objects start each match. */
export const ITEM_SPAWNS: readonly ItemSpawn[] = [
  { kind: 'nutcracker', floor: 0, x: -9.05 },
  { kind: 'bucket', floor: 0, x: -8.45 },
  { kind: 'rake', floor: 0, x: -6.2 },
  { kind: 'soap', floor: 0, x: 2.85 },
  { kind: 'bucket', floor: 0, x: 3.15 },
  { kind: 'mousetrap', floor: 0, x: 4.2 },
  { kind: 'glue', floor: 0, x: 5.1 },
  { kind: 'broom', floor: 0, x: 7.3 },
  { kind: 'umbrella', floor: 0, x: 8.4 },
  { kind: 'carpet', floor: 0, x: 10.9 },
  { kind: 'soap', floor: 1, x: 3.05 },
  { kind: 'mousetrap', floor: 1, x: 6.6 },
  { kind: 'carpet', floor: 1, x: 7.5 },
  { kind: 'box', floor: 1, x: 13.4 },
];

/** Extra places the Nutcracker can be rigged, besides door frames. */
export const ANCHORS: readonly { id: string; name: string; floor: Floor; x: number }[] = [
  { id: 'line', name: 'washing line', floor: 0, x: -4.6 },
  { id: 'banister', name: 'banister', floor: 0, x: STAIR.x0 - 0.45 },
  { id: 'lamppost', name: 'lamp post', floor: 0, x: 29.6 },
];

export const floorMin = (f: Floor) => (f === 0 ? GROUND_MIN : f === 1 ? UPPER_MIN : CELLAR_MIN);
export const floorMax = (f: Floor) => (f === 0 ? GROUND_MAX : f === 1 ? UPPER_MAX : CELLAR_MAX);

export const ITEM_NAMES: Record<ItemKind, string> = {
  bucket: 'bucket',
  broom: 'broom',
  rake: 'garden rake',
  carpet: 'carpet runner',
  nutcracker: 'golf club and string',
  mousetrap: 'mousetrap',
  soap: 'bar of soap',
  glue: 'superglue and a 50p',
  umbrella: 'umbrella',
  box: 'cricket box',
};

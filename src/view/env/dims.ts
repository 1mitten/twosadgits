/** Shared measurements for the set, in metres. x runs left to right, y up, z towards the camera. */

/** Room depth: back wall at z = 0, the cut-away front at z = DEPTH. */
export const DEPTH = 3.4;
/** Clear height of a room; the rest of the storey is floor structure. */
export const CEIL = 2.55;
export const WALL = 0.16;
/** Depth each player walks at, so they can pass each other. */
export const LANES = [2.42, 1.95] as const;
/** The staircase hugs the back wall. */
export const STAIR_Z0 = 0.14;
export const STAIR_Z1 = 1.3;
export const STAIR_Z = (STAIR_Z0 + STAIR_Z1) / 2;
/** Door openings in the cross walls. */
export const DOOR_Z0 = 1.62;
export const DOOR_Z1 = 2.72;
export const DOOR_H = 2.05;
/** The cellar: its floor, the underside of the house slab above it, and how far it runs under the house. */
export const CELLAR_Y = -2.9;
export const CELLAR_CEIL = -0.45;
export const CELLAR_X0 = 5.42;
export const CELLAR_X1 = 16.3;
/** The hole in the hall floor, under the stairs, that the cellar steps come up through. */
export const HATCH = { x0: 7.0, x1: 9.0 } as const;
/** The door to the cellar steps, in the panelling under the stairs. */
export const CELLAR_DOOR = { x0: 8.55, x1: 9.25, h: 1.8 } as const;
/** The bathroom's side window, in the end wall above the back door, and the depth you climb at to reach it. */
export const PIPE_WIN = { z0: 2.62, z1: 3.2, y0: 2.9 + 0.85, y1: 2.9 + 1.95 } as const;
export const PIPE_Z = 2.95;
/** Everything nearer the camera than this is cut away when you are below ground. */
export const CUT_Z = DEPTH + 0.005;
export const HOUSE_X0 = 0;
export const HOUSE_X1 = 16;

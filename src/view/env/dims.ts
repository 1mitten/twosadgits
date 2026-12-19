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
export const HOUSE_X0 = 0;
export const HOUSE_X1 = 16;

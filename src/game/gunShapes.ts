// The parts of the first-person guns that the hands hold, side on ([z, y, corner radius]) the way
// gunParts' `side` draws them: Weapon.ts draws them, and handPoses.ts closes the hands round them.
// Kept apart from both so the hand-building worker can use them without the rest of the game.
type P = [number, number] | [number, number, number];

/** The rifle's pistol grip (body space) and its width. */
export const RIFLE_GRIP: P[] = [
  [0.058, -0.104], [0.108, -0.104], [0.12, -0.113, 0.008], [0.114, -0.128, 0.006], [0.124, -0.168, 0.02], [0.143, -0.204, 0.008],
  [0.138, -0.213, 0.005], [0.095, -0.207, 0.006], [0.087, -0.19, 0.012], [0.077, -0.155, 0.006], [0.082, -0.148, 0.004],
  [0.071, -0.139, 0.006], [0.062, -0.115, 0.004],
];
export const RIFLE_GRIP_W = 0.032;

/** The rifle's handguard: an eight-sided tube along z, flat on top (body space). */
export const HANDGUARD = { y: -0.058, apothem: 0.0314, z0: -0.445, z1: -0.156 };

/**
 * The pistol's frame (traced from a side view of the UDP Compact): a deep dust cover under the
 * slide, flush with its nose; a trigger guard squared off and raked at the front; and the grip, raked
 * back under the slide's rear, a short tang over the web of the hand and a swell in the back strap.
 * Its base plate is the magazine's.
 */
export const PISTOL_FRAME: P[] = [
  [-0.1137, -0.0335], [0.0585, -0.0335], [0.0675, -0.0465, 0.002], [0.0505, -0.0585, 0.007], [0.0526, -0.0812, 0.025], [0.0676, -0.1285, 0.002],
  [0.0189, -0.1285, 0.002], [0.0042, -0.0757, 0.004], [-0.0506, -0.0757, 0.004], [-0.0585, -0.0487, 0.0015], [-0.1137, -0.0487, 0.0015],
];
/** The trigger guard's opening, through the frame. */
export const PISTOL_GUARD: P[] = [[-0.0016, -0.0495], [-0.0012, -0.0733, 0.004], [-0.0482, -0.0733, 0.002], [-0.0538, -0.0495, 0.001]];
/** The grip's stippled sides (they stand a little proud of the frame), and their width. */
export const PISTOL_PANELS: P[] = [[0.0055, -0.0525, 0.005], [0.0405, -0.0545, 0.012], [0.0475, -0.0812, 0.02], [0.0605, -0.1225, 0.004], [0.0235, -0.1225, 0.004], [0.0125, -0.0812, 0.01]];
export const PISTOL_PANELS_W = 0.0285;

/**
 * The pistol's slide: half its width, its bottom and top (y), its nose and back face (z), how far
 * back it locks when the magazine runs empty, and its full travel, as far as the hand racks it.
 */
export const PISTOL_SLIDE = { halfWidth: 0.0136, y0: -0.0335, y1: -0.0075, nose: -0.1145, rear: 0.0575, lock: 0.024, travel: 0.042 };

/**
 * The pistol's magazine where it sits in the grip: its origin, the grip's rake (it is turned this
 * much about x), and its steel body side on (magazine space) and half that body's width.
 */
export const PISTOL_MAG = {
  at: [0, -0.0795, 0.029] as [number, number, number],
  rake: -0.28,
  body: [[-0.017, 0.04], [0.017, 0.04], [0.017, -0.0559], [-0.017, -0.0461]] as P[],
  halfWidth: 0.012,
};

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

/** The rifle's lower receiver side on (body space) and its width. */
export const RIFLE_LOWER: P[] = [[-0.096, -0.0675], [0.132, -0.0675], [0.132, -0.084, 0.004], [0.118, -0.1, 0.006], [0.07, -0.112], [-0.096, -0.112, 0.003]];
export const RIFLE_LOWER_W = 0.032;
/** Its trigger guard, the opening through it, and its width. */
export const RIFLE_GUARD: P[] = [[-0.022, -0.108], [0.074, -0.108], [0.074, -0.124, 0.004], [0.066, -0.1375, 0.005], [-0.022, -0.1375, 0.003]];
export const RIFLE_GUARD_HOLE: P[] = [[-0.013, -0.1135], [0.064, -0.1135], [0.064, -0.124, 0.006], [0.058, -0.131, 0.004], [-0.013, -0.131, 0.003]];
export const RIFLE_GUARD_W = 0.012;
/** The rifle's trigger, curved, its face forward, and its width. */
export const RIFLE_TRIGGER: P[] = [[0.028, -0.108], [0.037, -0.108], [0.0365, -0.119, 0.005], [0.03, -0.1285, 0.003], [0.0265, -0.128], [0.0305, -0.119, 0.005]];
export const RIFLE_TRIGGER_W = 0.005;

/**
 * The rifle's handguard, after the FAL's: a deep lower half under the barrel from `z0` to `z1`, and
 * a slim upper cover over the barrel and the gas tube that runs on out to the gas block (to its own
 * `z0`), body space. Each half's cross-section is a rounded rectangle: half its width, its bottom and
 * top (y, from the barrel's axis at `y`) and the radius of its corners.
 */
export const HANDGUARD = {
  y: -0.047, // the barrel's axis: a third of the way down the upper receiver
  z0: -0.454,
  z1: -0.15, // up to the receiver's front
  lower: { halfW: 0.026, y0: -0.044, y1: 0.003, r: 0.012 },
  upper: { halfW: 0.0205, y0: 0, y1: 0.024, r: 0.01, z0: -0.495 },
};

/**
 * The pistol's frame (traced from a side view of the UDP Compact): a deep dust cover under the
 * slide, flush with its nose; a trigger guard squared off and raked at the front; and the grip, raked
 * back under the slide's rear, a short tang over the web of the hand and a swell in the back strap.
 * Its base plate is the magazine's.
 */
export const PISTOL_FRAME: P[] = [
  [-0.1137, -0.0335, 0.0015], [0.0585, -0.0335], [0.0675, -0.0465, 0.004], [0.0505, -0.0585, 0.007], [0.0526, -0.0812, 0.025], [0.0676, -0.1285, 0.004],
  [0.0189, -0.1285, 0.004], [0.0042, -0.0757, 0.004], [-0.0506, -0.0757, 0.012], [-0.0585, -0.0487, 0.003], [-0.1137, -0.0487, 0.002],
];
/** The trigger guard's opening, through the frame. */
export const PISTOL_GUARD: P[] = [[-0.0016, -0.0495, 0.0015], [-0.0012, -0.0733, 0.005], [-0.0482, -0.0733, 0.0095], [-0.0538, -0.0495, 0.003]];
/** The pistol's trigger: a curved shoe, its face forward, and its width. */
export const PISTOL_TRIGGER: P[] = [[-0.0215, -0.0485], [-0.0135, -0.0485], [-0.0145, -0.058, 0.004], [-0.0195, -0.069, 0.003], [-0.0238, -0.0713, 0.0012], [-0.0256, -0.0698, 0.001], [-0.0208, -0.0595, 0.006]];
export const PISTOL_TRIGGER_W = 0.006;
/** The pistol frame's width. */
export const PISTOL_FRAME_W = 0.027;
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

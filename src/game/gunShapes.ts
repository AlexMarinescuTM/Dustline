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

/** The rifle's trigger frame side on (body space, under the receiver's back, behind the magazine well) and its width. */
export const RIFLE_LOWER: P[] = [[-0.031, -0.0675], [0.135, -0.0675], [0.135, -0.088, 0.004], [0.118, -0.1, 0.006], [0.07, -0.112], [-0.031, -0.112, 0.003]];
export const RIFLE_LOWER_W = 0.032;
/** Its trigger guard, the opening through it, and its width. */
export const RIFLE_GUARD: P[] = [[-0.022, -0.108], [0.074, -0.108], [0.074, -0.124, 0.004], [0.066, -0.1375, 0.005], [-0.022, -0.1375, 0.003]];
export const RIFLE_GUARD_HOLE: P[] = [[-0.013, -0.1135], [0.064, -0.1135], [0.064, -0.124, 0.006], [0.058, -0.131, 0.004], [-0.013, -0.131, 0.003]];
export const RIFLE_GUARD_W = 0.012;
/** The rifle's trigger, curved, its face forward, and its width. */
export const RIFLE_TRIGGER: P[] = [[0.028, -0.108], [0.037, -0.108], [0.0365, -0.119, 0.005], [0.03, -0.1285, 0.003], [0.0265, -0.128], [0.0305, -0.119, 0.005]];
export const RIFLE_TRIGGER_W = 0.005;

/**
 * The rifle's charging handle, on the left of the receiver at the front of its slot (body space): a
 * stub out of the slot to a hinge, and the knob on it, a lever that folds forward flat against the
 * receiver and swings out square to it to be grabbed (`length` out from the hinge, `height`,
 * `thick` along the gun, the end rounded to `end`'s radius).
 */
export const RIFLE_CHARGER = {
  y: -0.044,
  z: -0.108, // far enough back that the folded knob clears the handguard
  hingeX: -0.025,
  knob: { length: 0.022, height: 0.009, thick: 0.007, end: 0.0052 },
  folded: -Math.PI / 2, // the knob's turn about the vertical when folded forward (0: out, square to the receiver)
};

/**
 * The rifle's handguard: a deep half under the barrel from `z0` to `z1` (body space), the barrel
 * bare above it. Its cross-section is a rounded rectangle: half its width, its bottom and top (y,
 * from the barrel's axis at `y`) and the radius of its corners.
 */
export const HANDGUARD = {
  y: -0.047, // the barrel's axis: a third of the way down the upper receiver
  z0: -0.43,
  z1: -0.14, // up to the receiver's front
  lower: { halfW: 0.026, y0: -0.044, y1: 0, r: 0.012 }, // its top at the barrel's axis: the barrel's upper half shows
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

/** The sniper rifle's bore height (gun space: the scope's axis is y = 0, 70 mm above the bore). */
export const SNIPER_BORE = -0.07;
/**
 * The sniper rifle's grip, inside the thumbhole stock, side on (stippled panels on both sides): raked
 * a little, between the trigger guard and the thumbhole, and its width across the panels.
 */
export const SNIPER_GRIP: P[] = [
  [0.145, SNIPER_BORE - 0.074, 0.01], [0.199, SNIPER_BORE - 0.046, 0.012], [0.213, SNIPER_BORE - 0.125, 0.008],
  [0.222, SNIPER_BORE - 0.158, 0.008], [0.176, SNIPER_BORE - 0.164, 0.008],
];
export const SNIPER_GRIP_W = 0.042;
const SB = SNIPER_BORE;
/**
 * The stock's full outline side on (the fore-end, the butt and the cheek piece are laid over it), its
 * width, and the thumbhole cut through it behind the grip. Behind the action its top dips below the
 * bolt, which slides back over it when opened, and rises to the comb behind the bolt's reach.
 */
export const SNIPER_STOCK: P[] = [
  [-0.445, SB + 0.004, 0.006], [-0.12, SB + 0.004], [-0.114, SB - 0.004], [0.104, SB - 0.004], [0.116, SB - 0.018, 0.004], [0.255, SB - 0.018, 0.008],
  [0.274, SB + 0.004, 0.008], [0.462, SB + 0.004, 0.006], [0.462, SB - 0.142, 0.008], [0.3, SB - 0.137, 0.035], [0.226, SB - 0.162, 0.012], [0.172, SB - 0.17, 0.01],
  [0.138, SB - 0.07, 0.016], [0.06, SB - 0.062, 0.004], [-0.07, SB - 0.062, 0.004], [-0.125, SB - 0.057, 0.012], [-0.445, SB - 0.05, 0.008],
];
export const SNIPER_STOCK_W = 0.036;
export const SNIPER_THUMBHOLE: P[] = [[0.207, SB - 0.036, 0.012], [0.268, SB - 0.036, 0.018], [0.286, SB - 0.108, 0.02], [0.218, SB - 0.128, 0.012]];
/** The trigger guard (its outline and the opening through it) and its width; the trigger and its width. */
export const SNIPER_GUARD: P[] = [[0.042, SB - 0.058, 0.004], [0.142, SB - 0.064, 0.006], [0.138, SB - 0.106, 0.016], [0.06, SB - 0.11, 0.018], [0.044, SB - 0.09, 0.012]];
export const SNIPER_GUARD_HOLE: P[] = [[0.058, SB - 0.066, 0.006], [0.128, SB - 0.069, 0.008], [0.124, SB - 0.097, 0.012], [0.068, SB - 0.1, 0.012], [0.058, SB - 0.088, 0.006]];
export const SNIPER_GUARD_W = 0.016;
// (the trigger hangs from its pivot at the top and curls forward, towards the muzzle, at its tip)
export const SNIPER_TRIGGER: P[] = [[0.104, SB - 0.076, 0.004], [0.09, SB - 0.095, 0.002], [0.086, SB - 0.092, 0.004], [0.098, SB - 0.074, 0.003], [0.096, SB - 0.064], [0.11, SB - 0.064]];
export const SNIPER_TRIGGER_W = 0.006;
/** Its fore-end: from its front (z0) back to the action (z1), and half its width; and its outline side on. */
export const SNIPER_FORE = { z0: -0.445, z1: -0.12, halfW: 0.03 };
export const SNIPER_FORE_SHAPE: P[] = [[SNIPER_FORE.z0, SB + 0.004, 0.006], [SNIPER_FORE.z1, SB + 0.004, 0.004], [SNIPER_FORE.z1, SB - 0.058, 0.01], [SNIPER_FORE.z0, SB - 0.05, 0.012]];
/** Its magazine: the middle of its length (z), its length, how far it reaches down from its top, half its width. */
export const SNIPER_MAG = { z: -0.005, len: 0.095, depth: 0.075, halfW: 0.0115 };
/**
 * Its bolt: the handle's root (z, at the back of the bolt), its knob's centre and radius (bolt space:
 * the bore is the origin), how far it lifts (radians about the bore) and how far back it slides.
 */
export const SNIPER_BOLT = { handle: { z: 0.078, knob: [0.047, -0.021, 0.09] as [number, number, number], r: 0.0105 }, lift: Math.PI / 3, travel: 0.115 };

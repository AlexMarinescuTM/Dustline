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

// ---- The MP5A3 (mp5Model.ts) ------------------------------------------------------------------
// The MP5 is the Blender model's (dustline_blender/weapons/scripts/mp5_model.py), loaded as it is:
// these are its outlines for the hands, read off that script (mm there, metres here). Its body space
// is the .glb's: the bore is the z axis, the receiver's back is z = 0, the muzzle points -z.

/** The pistol grip (walnut, raked back 20°) side on, from its top front down and round, and its width. */
export const MP5_GRIP: P[] = [
  [-0.0802, -0.0603], [-0.0773, -0.0678], [-0.075, -0.0712], [-0.0724, -0.0745], [-0.0705, -0.0781], [-0.0697, -0.082], [-0.0694, -0.0862],
  [-0.0686, -0.0902], [-0.0672, -0.0939], [-0.0657, -0.0976], [-0.0643, -0.1014], [-0.0629, -0.1051], [-0.0614, -0.1088], [-0.0598, -0.1125],
  [-0.0572, -0.1158], [-0.0548, -0.1192], [-0.0533, -0.1229], [-0.0527, -0.1269], [-0.0524, -0.1311], [-0.0513, -0.1349], [-0.0499, -0.1387],
  [-0.0427, -0.1409], [-0.0296, -0.1361], [-0.0145, -0.1306], [-0.0095, -0.124], [-0.0109, -0.1202], [-0.0122, -0.1165], [-0.0135, -0.1127],
  [-0.0143, -0.1087], [-0.0151, -0.1047], [-0.0159, -0.1008], [-0.0167, -0.0968], [-0.0176, -0.0929], [-0.0186, -0.089], [-0.0196, -0.0851],
  [-0.0207, -0.0812], [-0.0219, -0.0774], [-0.0231, -0.0736], [-0.0244, -0.0698], [-0.0258, -0.0661], [-0.0273, -0.0624], [-0.0289, -0.0587],
  [-0.0305, -0.055], [-0.0322, -0.0514], [-0.0358, -0.0442],
];
export const MP5_GRIP_W = 0.0295;
/** The trigger housing under the receiver (polymer), from the grip forward to the magazine well, and its width. */
export const MP5_LOWER: P[] = [
  [-0.004, -0.023], [-0.004, -0.031], [-0.008, -0.04], [-0.016, -0.0465], [-0.03, -0.049], [-0.101, -0.049], [-0.15, -0.049], [-0.176, -0.047],
  [-0.186, -0.041], [-0.188, -0.031], [-0.188, -0.023],
];
export const MP5_LOWER_W = 0.03;
/** Its trigger guard, the opening through it, and its width. */
export const MP5_GUARD: P[] = [
  [-0.073, -0.047], [-0.151, -0.047], [-0.151, -0.057], [-0.1498, -0.0631], [-0.1463, -0.0683], [-0.1411, -0.0718], [-0.135, -0.073],
  [-0.087, -0.074], [-0.0816, -0.0729], [-0.0771, -0.0699], [-0.0741, -0.0654],
];
export const MP5_GUARD_HOLE: P[] = [
  [-0.08, -0.046], [-0.144, -0.046], [-0.144, -0.0555], [-0.1432, -0.0597], [-0.1408, -0.0633], [-0.1372, -0.0657], [-0.133, -0.0665],
  [-0.089, -0.0675], [-0.0856, -0.0668], [-0.0826, -0.0649], [-0.0807, -0.0619],
];
export const MP5_GUARD_W = 0.011;
/** The trigger (its face forward), and its width. */
export const MP5_TRIGGER: P[] = [[-0.103, -0.046], [-0.11, -0.046], [-0.1095, -0.053], [-0.1075, -0.06], [-0.1035, -0.0645], [-0.1005, -0.065], [-0.1025, -0.06], [-0.1045, -0.053]];
export const MP5_TRIGGER_W = 0.0064;
/**
 * The slim handguard round the barrel, under the cocking lever tube: a rounded box across (x, y), from
 * z0 to z1 (it widens a little forward: halfW is its middle's), and the tube over it (its axis' height, radius).
 */
export const MP5_HANDGUARD = { z0: -0.38, z1: -0.25, halfW: 0.0195, y0: -0.0205, y1: 0.016, r: 0.012, tubeY: 0.02, tubeR: 0.011 };
/**
 * The curved magazine: where its floor plate's middle is, the way up the magazine from there (it is
 * raked forward at the foot) and its size across (width, front to back).
 */
export const MP5_MAG = { foot: [0, -0.211, -0.27] as [number, number, number], up: [0, 0.87, 0.49] as [number, number, number], halfW: 0.0125, depth: 0.037 };
/**
 * The cocking handle, folded forward in its slot on the left of the tube at 45°: the knob's middle,
 * which way it sticks out, its length and radius, and how far back the handle travels to cock.
 */
export const MP5_CHARGER = { knob: [-0.0191, 0.0391, -0.376] as [number, number, number], out: [-0.7071, 0.7071, 0] as [number, number, number], length: 0.018, r: 0.0048, travel: 0.105 };
/** The sight line's height over the bore, and the rear sight's aperture (z): the eye sits behind it aiming. */
export const MP5_SIGHT = { y: 0.04, rear: -0.0148 };

// ---- The Remington 870 (shotgunModel.ts) ------------------------------------------------------
// The 870 is the Blender model's (dustline_blender/weapons/scripts/remington_870_model.py), loaded
// as it is: these are its outlines for the hands, sliced through its middle (x = 0) off the .blend
// (metres). Its body space is the .glb's: the bore is the z axis, the receiver's back is z = 0, the
// muzzle points -z; the stock runs back (+z) from the receiver.

/** The stock's wrist and pistol grip side on (walnut): its top from the receiver back, the grip's front down to the cap, and its width. */
export const SG_GRIP: P[] = [
  [0.14, -0.0268], [0.0994, -0.0231], [0.0694, -0.0248], [0.0534, -0.0225], [0.0374, -0.0171], [0.0214, -0.0106], [0.0054, -0.0022],
  [-0.0066, 0.0018], [-0.0066, -0.044], [0.0054, -0.047], [0.0154, -0.0505], [0.0254, -0.0556], [0.0334, -0.0612], [0.0394, -0.067],
  [0.0454, -0.0742], [0.0514, -0.0825], [0.0567, -0.0919], [0.0809, -0.0878], [0.0914, -0.085], [0.1114, -0.0867], [0.14, -0.0945],
];
export const SG_GRIP_W = 0.034;
/** The receiver's lower part and the trigger plate in it, round the trigger (the guard is apart), and its width. */
export const SG_LOWER: P[] = [[0.0, -0.032], [-0.19, -0.032], [-0.19, -0.0475], [-0.1, -0.0475], [-0.1, -0.046], [0.0, -0.046]];
export const SG_LOWER_W = 0.036;
/** The trigger guard (alloy, with its long front sweep), the opening through it, and its width. */
export const SG_GUARD: P[] = [
  [-0.1125, -0.0466], [-0.1051, -0.0492], [-0.0948, -0.0528], [-0.0814, -0.058], [-0.0674, -0.0638], [-0.0535, -0.0692], [-0.0411, -0.0725],
  [-0.0321, -0.0733], [-0.0233, -0.0727], [-0.0153, -0.0707], [-0.0093, -0.0672], [-0.0052, -0.0626], [-0.0029, -0.057], [-0.0024, -0.0514],
  [-0.0032, -0.046],
];
export const SG_GUARD_HOLE: P[] = [
  [-0.0153, -0.044], [-0.0154, -0.0526], [-0.017, -0.0593], [-0.0225, -0.0646], [-0.0298, -0.0664], [-0.0389, -0.0663], [-0.0471, -0.0644],
  [-0.0542, -0.0608], [-0.0599, -0.0564], [-0.0638, -0.0517], [-0.066, -0.0472], [-0.0666, -0.044],
];
export const SG_GUARD_W = 0.0112;
/** The trigger (its face forward, curved), and its width. */
export const SG_TRIGGER: P[] = [
  [-0.0183, -0.0477], [-0.0195, -0.0463], [-0.0228, -0.046], [-0.0252, -0.0468], [-0.0259, -0.0485], [-0.0258, -0.0519], [-0.0251, -0.0556],
  [-0.0238, -0.0593], [-0.0219, -0.0625], [-0.0197, -0.0647], [-0.0178, -0.0656], [-0.0165, -0.0649], [-0.0169, -0.0625], [-0.0178, -0.0589],
  [-0.0185, -0.0549], [-0.0186, -0.05],
];
export const SG_TRIGGER_W = 0.006;
/**
 * The walnut fore-end on the action bars, the pump's handle (rounded nearly round across): from its
 * front (z0) back (z1) with the action closed, half its width, its bottom and top (y). The magazine
 * tube runs through it under the barrel; it slides back `travel` when the pump is worked.
 */
export const SG_FORE = { z0: -0.4546, z1: -0.2776, halfW: 0.023, y0: -0.057, y1: -0.005, r: 0.019, travel: 0.086 };
/** The receiver: half its width, its top and bottom (y), from its front (z) to its back (0); the loading port under it (z0..z1). */
export const SG_RECEIVER = { halfW: 0.018, y0: -0.0475, y1: 0.0125, front: -0.1896, port: { z0: -0.0996, z1: -0.0182 } };
/** The sight line's height over the bore: through the beads' middles, along the vent rib (the front bead's middle; the mid bead's top touches it). */
export const SG_SIGHT = { y: 0.0178 };
/** A 12 gauge shell (2¾ in, fired from the tube): its length, its hull's and its brass head's radius, and the brass head's height. */
export const SG_SHELL = { len: 0.068, r: 0.0102, rimR: 0.0112, brass: 0.016 };

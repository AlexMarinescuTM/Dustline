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

/** The pistol's frame. */
export const PISTOL_FRAME: P[] = [
  [-0.125, -0.0378], [0.056, -0.0378], [0.07, -0.043, 0.005], [0.062, -0.05, 0.004], [0.0745, -0.14, 0.01], [0.072, -0.146, 0.004],
  [0.031, -0.156, 0.004], [0.012, -0.095, 0.008], [0.0, -0.087, 0.003], [-0.05, -0.087, 0.006], [-0.053, -0.062, 0.003],
  [-0.07, -0.058], [-0.125, -0.058, 0.003],
];
/** The pistol grip's stippled panels, and their width. */
export const PISTOL_PANELS: P[] = [[0.05, -0.058, 0.004], [0.066, -0.136, 0.006], [0.035, -0.146, 0.006], [0.016, -0.09, 0.006], [0.014, -0.066, 0.004]];
export const PISTOL_PANELS_W = 0.0305;

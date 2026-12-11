// The rifle's model: a 7.62 mm battle rifle at its real size (1090 mm long, a 21" barrel): one tall
// slab-sided receiver under a top cover with a rail on it, a charging handle on its left, a fixed
// stock, a long handguard and the gas block with its front sight far out on the barrel, a 20-round
// steel magazine, and a holographic sight on the rail. The first-person view (Weapon.ts) builds
// it and adds the hands and the moving parts' motion; every soldier (Soldier.ts) carries the same
// model, merged into one shared shape per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartBuilder, type V3 } from './parts';
import { along, lathe, picatinny, rbox, side, withSurface, type P2 } from './gunParts';
import { bake, box, cylX, cylY, cylZ, ORIGIN, type Materials } from './viewParts';
import {
  HANDGUARD, RIFLE_CHARGER, RIFLE_GRIP, RIFLE_GRIP_W, RIFLE_GUARD, RIFLE_GUARD_HOLE, RIFLE_GUARD_W, RIFLE_LOWER, RIFLE_LOWER_W, RIFLE_TRIGGER, RIFLE_TRIGGER_W,
} from './gunShapes';

export const SIGHT_H = 0.05; // how far the rifle's rail sits below the sight line
/** The body's height in the gun's frame: it hangs below the sight so it blocks less of the view when aiming. */
export const RIFLE_BODY_Y = -(SIGHT_H - 0.02);
/**
 * The bolt carrier seen through the ejection port (body space): `at` its place, `front` its front
 * edge when it is home, `rear` the port's rear edge. Its part is BOLT_LEN long along +z.
 */
export const BOLT = { at: [0.0178, -0.047, 0] as V3, front: -0.108, rear: -0.039 };
export const BOLT_LEN = 0.04;
export const RIFLE_MAG_AT: V3 = [0, -0.068, -0.075]; // where the magazine sits (body space): its top up inside the receiver
export const RIFLE_MUZZLE: V3 = [0, HANDGUARD.y, -0.688]; // the muzzle, the flash hider's end (body space)
export const RIFLE_EJECT: V3 = [0.02, -0.047, -0.075]; // where a spent case leaves the port, right over the magazine (body space)
export const RIFLE_SIGHT_Z = -0.03; // the holographic sight's window, its middle (z, gun space); its front glass is 20 mm in front

/** The rifle's materials (the first-person view also has the hands', the pistol's and the rounds'). */
export type RifleMaterials = Pick<Materials, 'metal' | 'steel' | 'polymer' | 'dark' | 'grip'>;

/** The rifle's materials, new each call: the view makes one set, and each soldier its own (a hit's flash tints them). */
export function rifleMaterials(): Record<keyof RifleMaterials, THREE.MeshStandardMaterial> {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  return {
    metal: withSurface(std({ color: 0x3a3d42, roughness: 0.42, metalness: 0.4 }), 'anodized', 0.2),
    steel: withSurface(std({ color: 0x4a4c50, roughness: 0.36, metalness: 0.65 }), 'steel', 0.25),
    polymer: withSurface(std({ color: 0x8c7b56, roughness: 0.74 }), 'polymer', 0.3),
    dark: withSurface(std({ color: 0x1e1f21, roughness: 0.76 }), 'polymer', 0.3),
    grip: withSurface(std({ color: 0x857557, roughness: 0.92 }), 'stipple', 0.8),
  };
}

/** What the rounds on top of the magazine are made of (the first-person view's; the soldiers' rifles have none). */
export interface RoundMaterials {
  brass: THREE.Material;
  copper: THREE.Material;
}

export interface RifleParts {
  gun: THREE.Group; // the whole rifle; its origin is on the sight line
  body: THREE.Group; // everything but the sight (body space: the hand shapes' and the points above)
  bolt: THREE.Group; // the bolt carrier, home
  puller: THREE.Group; // the charging handle, home
  knob: THREE.Group; // its knob, folded (turned about y: RIFLE_CHARGER.folded folded, 0 out)
  mag: THREE.Group;
  rounds: THREE.Group | null; // the rounds showing on top of the magazine (named 'round'), if made
}

/** Builds the rifle with every part at rest. */
export function buildRifleParts(mats: RifleMaterials, roundMats?: RoundMaterials): RifleParts {
  const { metal, steel, polymer, dark } = mats;
  const gun = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = RIFLE_BODY_Y;
  gun.add(body);
  const b = new PartBuilder();

  // The receiver: one tall slab, its magazine well under it; a top cover over it with the rail on
  // it, stepped down in front of the cover; the ejection port on the right right over the magazine
  // (the cases leave from straight above where the magazine locks in) with the bolt carrier in it;
  // the charging handle's slot along the left
  b.add(side([[-0.14, -0.031, 0.003], [0.135, -0.031], [0.135, -0.0675], [-0.031, -0.0675], [-0.031, -0.118, 0.002], [-0.121, -0.118, 0.002], [-0.121, -0.08, 0.006], [-0.14, -0.077, 0.004]], 0.036, { bevel: 0.0022 }), metal, ORIGIN);
  b.add(rbox(0.034, 0.011, 0.257, 0.003), metal, [0, -0.0265, 0.0065]); // top cover
  picatinny(b, metal, -0.0168, -0.115, 0.13, 0.022, 0.01, 0.0048, 0.011);
  for (const x of [-1, 1]) b.add(rbox(0.0008, 0.0012, 0.262, 0.0003), dark, [x * 0.0181, -0.035, -0.003]); // the cover's seam
  b.add(rbox(0.001, 0.021, 0.072, 0.0004), dark, [0.0183, -0.047, RIFLE_EJECT[2]]); // ejection port
  b.add(rbox(0.001, 0.007, 0.083, 0.0006), dark, [-0.0183, -0.045, -0.0755]); // charging handle slot
  b.add(rbox(0.03, 0.001, 0.082, 0.0003), dark, [0, -0.1182, RIFLE_EJECT[2]]); // the well's opening
  b.add(rbox(0.016, 0.016, 0.004, 0.0012), steel, [0, -0.121, -0.0258], [0.15, 0, 0]); // magazine release paddle
  // The front of the receiver round the barrel's shoulder
  b.add(lathe([[-0.15, 0], [-0.15, 0.0152], [-0.14, 0.0165], [-0.14, 0]], 20), metal, [0, HANDGUARD.y, 0]);
  // The trigger frame under the receiver's back: the trigger guard (cut through), pins, the
  // selector on the left, the takedown lever at the back
  b.add(side(RIFLE_LOWER, RIFLE_LOWER_W, { bevel: 0.002 }), metal, ORIGIN);
  b.add(
    // (the opening's outline is given the other way round: three.js only turns a hole's walls to
    // face into it when it runs against the outline, and both run clockwise, so its walls faced into
    // the metal and were culled: you saw through them from inside the guard or from below)
    side(RIFLE_GUARD, RIFLE_GUARD_W, { bevel: 0.0015, holes: [[...RIFLE_GUARD_HOLE].reverse()] }),
    metal,
    ORIGIN,
  );
  b.add(side(RIFLE_TRIGGER, RIFLE_TRIGGER_W, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  b.add(cylX(0.0036, 0.0375), steel, [0, -0.074, -0.022]); // the pivot pin the receiver opens on
  for (const [z, y] of [[0.033, -0.097], [0.063, -0.093]]) b.add(cylX(0.0028, 0.0335), steel, [0, y, z]); // pins
  b.add(cylX(0.0055, 0.036), steel, [0, -0.085, 0.08]); // selector
  b.add(rbox(0.003, 0.0055, 0.026, 0.0012), steel, [-0.0185, -0.081, 0.071], [-0.35, 0, 0]);
  b.add(rbox(0.003, 0.006, 0.024, 0.0015), steel, [-0.0185, -0.077, 0.118], [0.3, 0, 0]); // takedown lever
  b.add(cylX(0.004, 0.0385), steel, [0, -0.074, 0.126]);
  // Pistol grip: finger ridge at the front, a backstrap that fills the hand, stippled
  b.add(
    side(RIFLE_GRIP, RIFLE_GRIP_W, { bevel: 0.006, segments: 4 }),
    mats.grip,
    ORIGIN,
  );
  // Fixed stock, straight back from the receiver and deepening to the butt, with a steel collar
  // where it meets the receiver and a butt plate
  b.add(side([[0.133, -0.042, 0.004], [0.39, -0.048, 0.012], [0.392, -0.168, 0.008], [0.36, -0.168, 0.01], [0.2, -0.106, 0.04], [0.133, -0.09, 0.004]], 0.042, { bevel: 0.005, segments: 4 }), polymer, ORIGIN);
  b.add(rbox(0.04, 0.05, 0.006, 0.002), metal, [0, -0.066, 0.137]);
  b.add(side([[0.388, -0.044, 0.004], [0.403, -0.043, 0.004], [0.405, -0.1], [0.403, -0.172, 0.004], [0.388, -0.171, 0.003]], 0.046, { bevel: 0.003 }), dark, ORIGIN);
  b.add(cylX(0.0045, 0.047, 14), steel, [0, -0.152, 0.32]); // sling swivel's pin
  // Handguard: a deep half under the barrel from the receiver's front, ribbed across its sides for
  // the fingers, with a band round its front end; the barrel bare above it
  const { y: HG_Y, z0: HG_Z0, z1: HG_Z1, lower: HL } = HANDGUARD;
  const section = (h: typeof HL, grow = 0): P2[] => [
    [-h.halfW - grow, HG_Y + h.y0 - grow, h.r + grow], [h.halfW + grow, HG_Y + h.y0 - grow, h.r + grow],
    [h.halfW + grow, HG_Y + h.y1 + grow, h.r + grow], [-h.halfW - grow, HG_Y + h.y1 + grow, h.r + grow],
  ];
  b.add(along(section(HL), HG_Z0, HG_Z1, { bevel: 0.003, segments: 3 }), polymer, ORIGIN);
  const RIB = 0.022; // the ribs' spacing
  for (let z = HG_Z0 + 0.03; z < HG_Z1 - 0.025; z += RIB) {
    for (const x of [-1, 1]) b.add(rbox(0.004, 0.03, 0.0075, 0.0015), polymer, [x * (HL.halfW - 0.0012), HG_Y - 0.021, z]);
  }
  b.add(along(section(HL, 0.0015), HG_Z0 - 0.003, HG_Z0 + 0.006, { bevel: 0.0012 }), metal, ORIGIN); // the band at its front
  // The 21" barrel, stepped down towards the muzzle, out of the handguard to the gas block (the gas
  // regulator in front of it on top, the front sight between protecting ears) and a long slotted
  // flash hider
  b.add(lathe([[-0.668, 0], [-0.668, 0.0088], [-0.52, 0.0088], [-0.52, 0.0098], [-0.44, 0.0105], [-0.24, 0.0118], [-0.15, 0.0125], [-0.15, 0]], 20), steel, [0, HG_Y, 0]);
  b.add(rbox(0.026, 0.036, 0.04, 0.004), metal, [0, HG_Y + 0.006, -0.49]); // gas block
  b.add(lathe([[-0.53, 0], [-0.53, 0.0072], [-0.527, 0.0084], [-0.51, 0.0084], [-0.51, 0]], 16), steel, [0, HG_Y + 0.018, 0]); // gas regulator
  b.add(rbox(0.02, 0.012, 0.022, 0.002), metal, [0, HG_Y + 0.029, -0.494]); // front sight base
  for (const x of [-1, 1]) b.add(rbox(0.0032, 0.022, 0.016, 0.0012), metal, [x * 0.0085, HG_Y + 0.044, -0.494]); // ears
  b.add(rbox(0.0024, 0.018, 0.0024, 0.0006), steel, [0, HG_Y + 0.042, -0.494]); // front sight post
  b.add(lathe([[-0.688, 0], [-0.688, 0.0105], [-0.686, 0.0115], [-0.628, 0.0115], [-0.622, 0.0098], [-0.618, 0.0098], [-0.618, 0]], 20), steel, [0, HG_Y, 0]); // flash hider
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    b.add(rbox(0.0032, 0.0016, 0.042, 0.0006), dark, [Math.cos(a) * 0.0112, HG_Y + Math.sin(a) * 0.0112, -0.656], [0, 0, a - Math.PI / 2]); // its slots
  }
  b.add(new THREE.CircleGeometry(0.0085, 20).rotateY(Math.PI), dark, [0, HG_Y, -0.6882]); // its open end
  bake(b, body);

  // The bolt carrier in the port: locked back when the magazine runs dry, picked up by the
  // charging handle on a reload, back and forth with every shot
  const bolt = new THREE.Group();
  const bb = new PartBuilder();
  bb.add(box(0.0012, 0.013, BOLT_LEN), steel, [0, 0, BOLT_LEN / 2]);
  bb.add(box(0.0014, 0.0022, BOLT_LEN), dark, [0.0001, 0.0028, BOLT_LEN / 2]); // a groove along it
  bake(bb, bolt);
  bolt.position.set(...BOLT.at);
  bolt.position.z = BOLT.front; // home (Weapon.ts moves it back with each shot)
  bolt.scale.z = (BOLT.rear - BOLT.front) / BOLT_LEN;
  body.add(bolt);

  // Charging handle, on the left at the front of its slot: a stub out of the slot to a hinge, and a
  // knob that lies folded forward along the receiver and swings out to be grabbed (it stays put when
  // the gun fires, and is pulled back on a reload from empty)
  const { y: CY, z: CZ, hingeX: HX, knob: K } = RIFLE_CHARGER;
  const puller = new THREE.Group();
  const cb = new PartBuilder();
  cb.add(rbox(-HX - 0.017, 0.007, 0.012, 0.0015), steel, [(HX - 0.019) / 2, CY, CZ]);
  cb.add(cylY(0.0042, 0.0095, 14), steel, [HX, CY, CZ]); // the hinge
  bake(cb, puller);
  const knob = new THREE.Group();
  const kb = new PartBuilder();
  kb.add(rbox(K.length - K.end, K.height, K.thick, 0.002), steel, [-(K.length - K.end) / 2, 0, 0]);
  kb.add(cylY(K.end, K.height + 0.002, 16), steel, [-K.length + K.end, 0, 0]); // its rounded end
  bake(kb, knob);
  knob.position.set(HX, CY, CZ);
  knob.rotation.y = RIFLE_CHARGER.folded;
  puller.add(knob);
  body.add(puller);

  // Magazine: steel, nearly straight, curving a little forward at the bottom, a raised panel
  // stamped in each side, feed lips at the top and a floor plate across its foot
  const mag = new THREE.Group();
  mag.position.set(...RIFLE_MAG_AT);
  const mb = new PartBuilder();
  const FOOT0: [number, number] = [0.026, -0.178], FOOT1: [number, number] = [-0.056, -0.1717]; // its foot, back to front
  mb.add(side([[0.039, 0.008, 0.002], [0.038, -0.07, 0.06], [FOOT0[0], FOOT0[1], 0.004], [FOOT1[0], FOOT1[1], 0.004], [-0.045, -0.07, 0.06], [-0.041, 0.008, 0.002]], 0.028, { bevel: 0.003, segments: 3 }), dark, ORIGIN);
  mb.add(rbox(0.0296, 0.125, 0.05, 0.005), dark, [0, -0.088, -0.011], [0.077, 0, 0]); // the side panels
  {
    // the floor plate: along the foot (u), from 1 mm up inside it to 4 mm below it (n)
    const fl = Math.hypot(FOOT1[0] - FOOT0[0], FOOT1[1] - FOOT0[1]);
    const u = [(FOOT1[0] - FOOT0[0]) / fl, (FOOT1[1] - FOOT0[1]) / fl], n = [-u[1], u[0]]; // n points down, out of the foot
    const at = (f: [number, number], along: number, out: number, r: number): P2 => [f[0] + u[0] * along + n[0] * out, f[1] + u[1] * along + n[1] * out, r];
    mb.add(side([at(FOOT0, -0.003, -0.001, 0.0015), at(FOOT1, 0.004, -0.001, 0.0015), at(FOOT1, 0.004, 0.004, 0.002), at(FOOT0, -0.003, 0.004, 0.002)], 0.031, { bevel: 0.0015, segments: 2 }), metal, ORIGIN);
  }
  for (const x of [-0.0125, 0.0125]) mb.add(rbox(0.0025, 0.005, 0.06, 0.0008), dark, [x, 0.0095, -0.004]); // feed lips
  bake(mb, mag);
  body.add(mag);
  // The rounds on top: 7.62 mm, brass cases and copper bullets pointing forward, the top one held
  // by the lips and the next below it to the other side (the first-person view only; hidden in a
  // magazine dropped empty)
  let rounds: THREE.Group | null = null;
  if (roundMats) {
    rounds = new THREE.Group();
    rounds.name = 'round';
    const rb = new PartBuilder();
    const caseP: [number, number][] = [[-0.0512, 0], [-0.0512, 0.00435], [-0.0465, 0.0044], [-0.0435, 0.00577], [-0.0024, 0.00597], [-0.0022, 0.005], [-0.0014, 0.005], [-0.0012, 0.00597], [0, 0.00597], [0, 0]];
    const bulletP: [number, number][] = [[-0.0711, 0], [-0.069, 0.0012], [-0.064, 0.0028], [-0.0575, 0.0039], [-0.0512, 0.0039], [-0.0512, 0]];
    for (const [x, y] of [[0.005, 0.0105], [-0.005, 0.0045]]) {
      rb.add(lathe(caseP, 16), roundMats.brass, [x, y, 0.035]);
      rb.add(lathe(bulletP, 16, true), roundMats.copper, [x, y, 0.035]);
    }
    bake(rb, rounds);
    mag.add(rounds);
  }

  // Holographic sight: a box on the rail with a square window on the sight line (y = 0), framed by
  // a hood; under the window its body holds the battery and the laser, buttons at its back,
  // adjusters on its right, a quick-release lever on its left
  const sz = RIFLE_SIGHT_Z;
  const sb = new PartBuilder();
  const WX = 0.015, WY = 0.0115, HOOD = 0.0032; // half the window's width and height, the hood's wall
  const hood: P2[] = [[-WX - HOOD, -0.017, 0.002], [WX + HOOD, -0.017, 0.002], [WX + HOOD, WY + HOOD, 0.005], [-WX - HOOD, WY + HOOD, 0.005]];
  const glass: P2[] = [[-WX, -WY, 0.0015], [WX, -WY, 0.0015], [WX, WY, 0.003], [-WX, WY, 0.003]];
  sb.add(along(hood, sz - 0.022, sz + 0.02, { bevel: 0.0015, holes: [glass] }), metal, ORIGIN);
  sb.add(rbox(0.034, 0.022, 0.096, 0.003), metal, [0, -0.027, sz + 0.012]); // body
  sb.add(rbox(0.035, 0.004, 0.06, 0.0012), dark, [0, -0.0195, sz + 0.034]); // its top, behind the window
  for (const x of [-0.008, 0.008]) sb.add(cylZ(0.0035, 0.003, 14), dark, [x, -0.027, sz + 0.0605]); // buttons
  sb.add(cylX(0.005, 0.004, 14), metal, [0.019, -0.027, sz + 0.03]); // windage
  sb.add(cylY(0.005, 0.004, 14), metal, [0, -0.0155, sz + 0.05]); // elevation
  sb.add(rbox(0.032, 0.008, 0.07, 0.0015), metal, [0, -0.0425, sz + 0.012]); // clamp on the rail
  sb.add(rbox(0.004, 0.007, 0.03, 0.0015), steel, [-0.0175, -0.0425, sz + 0.02]); // quick-release lever
  sb.add(cylX(0.004, 0.004), steel, [0.0175, -0.0425, sz + 0.02]); // cross-bolt nut
  bake(sb, gun);

  return { gun, body, bolt, puller, knob, mag, rounds };
}

let shared: Map<keyof RifleMaterials, THREE.BufferGeometry> | null = null;

/**
 * The whole rifle at rest, merged into one shape per material (body space), for the soldiers: made
 * the first time it's wanted and shared by every soldier, so it is never disposed.
 */
export function rifleGeometry(): ReadonlyMap<keyof RifleMaterials, THREE.BufferGeometry> {
  if (shared) return shared;
  const mats = rifleMaterials();
  const key = new Map(Object.entries(mats).map(([k, m]) => [m as THREE.Material, k as keyof RifleMaterials]));
  const { gun, body } = buildRifleParts(mats);
  gun.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const lists = new Map<keyof RifleMaterials, THREE.BufferGeometry[]>();
  gun.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const k = key.get(o.material as THREE.Material)!;
    const list = lists.get(k) ?? [];
    list.push(o.geometry.clone().applyMatrix4(o.matrixWorld.clone().premultiply(toBody)));
    lists.set(k, list);
    o.geometry.dispose();
  });
  for (const m of Object.values(mats)) m.dispose();
  shared = new Map();
  for (const [k, list] of lists) {
    const geo = mergeGeometries(list);
    if (!geo) throw new Error(`rifleGeometry: the ${k} parts don't merge`);
    for (const g of list) g.dispose();
    shared.set(k, geo);
  }
  return shared;
}

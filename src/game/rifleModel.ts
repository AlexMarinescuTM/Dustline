// The rifle's model: an M4's receivers at their real size, with a 17.4" barrel under a FAL-style
// handguard, and a holographic sight. The first-person view (Weapon.ts) builds
// it and adds the hands and the moving parts' motion; every soldier (Soldier.ts) carries the same
// model, merged into one shared shape per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartBuilder, type V3 } from './parts';
import { along, lathe, picatinny, rbox, side, withSurface, type P2 } from './gunParts';
import { bake, box, cylX, cylY, cylZ, ORIGIN, type Materials } from './viewParts';
import {
  HANDGUARD, RIFLE_GRIP, RIFLE_GRIP_W, RIFLE_GUARD, RIFLE_GUARD_HOLE, RIFLE_GUARD_W, RIFLE_LOWER, RIFLE_LOWER_W, RIFLE_TRIGGER, RIFLE_TRIGGER_W,
} from './gunShapes';

export const SIGHT_H = 0.05; // how far the rifle's rail sits below the sight line
/** The body's height in the gun's frame: it hangs below the sight so it blocks less of the view when aiming. */
export const RIFLE_BODY_Y = -(SIGHT_H - 0.02);
/**
 * The bolt carrier seen through the ejection port (body space): `at` its place, `front` its front
 * edge when it is home, `rear` the port's rear edge. Its part is BOLT_LEN long along +z.
 */
export const BOLT = { at: [0.0178, -0.047, 0] as V3, front: -0.09, rear: -0.0345 };
export const BOLT_LEN = 0.04;
export const RIFLE_MAG_AT: V3 = [0, -0.13, -0.065]; // where the magazine sits (body space)
export const RIFLE_MUZZLE: V3 = [0, HANDGUARD.y, -0.614]; // the muzzle (body space)
export const RIFLE_EJECT: V3 = [0.02, -0.048, -0.065]; // where a spent case leaves the port, right over the magazine (body space)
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

  // Upper receiver: flat-top with a Picatinny rail along it. On the right: the ejection port right
  // over the magazine well (the cases leave from straight above where the magazine locks in), with
  // the bolt carrier showing, the brass deflector behind it and the forward assist.
  b.add(side([[0.15, -0.07], [0.15, -0.021, 0.004], [-0.15, -0.021], [-0.15, -0.07]], 0.034, { bevel: 0.0025 }), metal, ORIGIN);
  picatinny(b, metal, -0.0168, -0.15, 0.15, 0.022, 0.01, 0.0048, 0.011);
  b.add(rbox(0.001, 0.022, 0.064, 0.0004), dark, [0.0173, -0.048, RIFLE_EJECT[2]]); // ejection port
  b.add(rbox(0.01, 0.022, 0.02, 0.003), metal, [0.0195, -0.04, -0.019]); // brass deflector
  b.add(rbox(0.012, 0.016, 0.034, 0.004), metal, [0.018, -0.036, 0.02]); // forward assist housing
  b.add(lathe([[0.037, 0], [0.037, 0.0062], [0.041, 0.0066], [0.043, 0.0055], [0.043, 0]], 16), steel, [0.019, -0.036, 0]);
  // Lower receiver: the body, the flared magazine well, the trigger guard (cut through), pins
  b.add(
    side(RIFLE_LOWER, RIFLE_LOWER_W, { bevel: 0.002 }),
    metal,
    ORIGIN,
  );
  b.add(
    side([[-0.108, -0.078], [-0.022, -0.078], [-0.021, -0.141, 0.003], [-0.112, -0.141, 0.003], [-0.115, -0.133, 0.002], [-0.108, -0.125, 0.004]], 0.036, { bevel: 0.0025 }),
    metal,
    ORIGIN,
  );
  b.add(rbox(0.028, 0.001, 0.07, 0.0003), dark, [0, -0.1412, -0.065]); // the well's opening
  b.add(
    // (the opening's outline is given the other way round: three.js only turns a hole's walls to
    // face into it when it runs against the outline, and both run clockwise, so its walls faced into
    // the metal and were culled: you saw through them from inside the guard or from below)
    side(RIFLE_GUARD, RIFLE_GUARD_W, { bevel: 0.0015, holes: [[...RIFLE_GUARD_HOLE].reverse()] }),
    metal,
    ORIGIN,
  );
  b.add(side(RIFLE_TRIGGER, RIFLE_TRIGGER_W, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  for (const [z, y] of [[-0.088, -0.074], [0.122, -0.074], [0.033, -0.104], [0.063, -0.098]]) b.add(cylX(0.0028, 0.0335), steel, [0, y, z]); // pins
  b.add(cylX(0.0055, 0.036), steel, [0, -0.085, 0.08]); // selector
  b.add(rbox(0.003, 0.0055, 0.026, 0.0012), steel, [-0.0185, -0.081, 0.071], [-0.35, 0, 0]);
  b.add(rbox(0.003, 0.005, 0.014, 0.001), steel, [0.0185, -0.083, 0.086], [-0.35, 0, 0]);
  b.add(cylX(0.005, 0.006), steel, [0.0185, -0.099, -0.02]); // magazine release
  // Bolt catch (holds the bolt back when the magazine runs dry)
  b.add(side([[-0.044, -0.072, 0.002], [-0.029, -0.072, 0.002], [-0.026, -0.092, 0.003], [-0.04, -0.094, 0.003]], 0.004, { bevel: 0.001 }), metal, [-0.0175, 0, 0]);
  // Pistol grip: finger ridge at the front, a backstrap that fills the hand, stippled
  b.add(
    side(RIFLE_GRIP, RIFLE_GRIP_W, { bevel: 0.006, segments: 4 }),
    mats.grip,
    ORIGIN,
  );
  // Collapsible stock on a buffer tube: castle nut and end plate, a sling slot through the stock,
  // a rubber butt pad and the adjustment lever underneath. The stock is two clicks out, so the gun is
  // about as long as a real M4 (0.76 m closed, 0.84 m open)
  const ST = -0.055; // how much shorter than fully out
  const back = ([z, y, ...r]: P2): P2 => [z + ST, y, ...r] as P2;
  b.add(lathe([[0.128, 0], [0.128, 0.0155], [0.395 + ST, 0.0155], [0.395 + ST, 0]], 24), metal, [0, -0.06, 0]);
  b.add(lathe([[0.134, 0], [0.134, 0.0185], [0.1365, 0.0195], [0.1455, 0.0195], [0.148, 0.0178], [0.148, 0]], 24), metal, [0, -0.06, 0]);
  b.add(rbox(0.034, 0.034, 0.004, 0.0012), metal, [0, -0.072, 0.131]);
  b.add(
    side(
      ([[0.222, -0.036, 0.004], [0.3, -0.031], [0.392, -0.027, 0.006], [0.398, -0.03], [0.398, -0.142], [0.37, -0.142, 0.008], [0.3, -0.1, 0.01], [0.245, -0.086, 0.008], [0.222, -0.08, 0.004]] as P2[]).map(back),
      0.046,
      { bevel: 0.004, holes: [[[0.35 + ST, -0.112, 0.0039], [0.38 + ST, -0.112, 0.0039], [0.38 + ST, -0.104, 0.0039], [0.35 + ST, -0.104, 0.0039]]] },
    ),
    polymer,
    ORIGIN,
  );
  b.add(side(([[0.396, -0.025, 0.002], [0.414, -0.024, 0.006], [0.418, -0.08], [0.416, -0.143, 0.006], [0.396, -0.146, 0.002]] as P2[]).map(back), 0.05, { bevel: 0.003 }), dark, ORIGIN);
  b.add(rbox(0.012, 0.007, 0.03, 0.002), dark, [0, -0.088, 0.25 + ST]);
  // Handguard, after the FAL's: a deep lower half under the barrel, ribbed across its sides for the
  // fingers, with a band round its front end, and a slim upper cover over the barrel that runs on
  // out to the gas block, hiding the gas tube, vented along its sides
  const { y: HG_Y, z0: HG_Z0, z1: HG_Z1, lower: HL, upper: HU } = HANDGUARD;
  const section = (h: typeof HL, grow = 0): P2[] => [
    [-h.halfW - grow, HG_Y + h.y0 - grow, h.r + grow], [h.halfW + grow, HG_Y + h.y0 - grow, h.r + grow],
    [h.halfW + grow, HG_Y + h.y1 + grow, h.r + grow], [-h.halfW - grow, HG_Y + h.y1 + grow, h.r + grow],
  ];
  b.add(along(section(HL), HG_Z0, HG_Z1, { bevel: 0.003, segments: 3 }), polymer, ORIGIN);
  b.add(along(section(HU), HU.z0, HG_Z1, { bevel: 0.002 }), metal, ORIGIN);
  const RIB = 0.022; // the ribs' spacing
  for (let z = HG_Z0 + 0.03; z < HG_Z1 - 0.025; z += RIB) {
    for (const x of [-1, 1]) b.add(rbox(0.004, 0.03, 0.0075, 0.0015), polymer, [x * (HL.halfW - 0.0012), HG_Y - 0.021, z]);
  }
  for (let z = HU.z0 + 0.02; z < HG_Z1 - 0.03; z += 0.036) {
    for (const x of [-1, 1]) b.add(rbox(0.0012, 0.006, 0.022, 0.0006), dark, [x * HU.halfW, HG_Y + 0.013, z]); // vents
  }
  b.add(along(section(HL, 0.0015), HG_Z0 - 0.003, HG_Z0 + 0.006, { bevel: 0.0012 }), metal, ORIGIN); // the band at its front
  // A 17.4" barrel (an M4's 14.5" and a fifth), out of the handguard to a gas block with its tube
  // back under the upper cover, and a three-prong flash hider
  const ADD = -0.074; // the barrel's extra length
  b.add(lathe([[-0.488 + ADD, 0], [-0.488 + ADD, 0.0098], [-0.445 + ADD, 0.0098], [-0.445 + ADD, 0.0108], [-0.41 + ADD, 0.0108], [-0.4, 0.0116], [-0.16, 0.0122], [-0.16, 0]], 20), steel, [0, HG_Y, 0]);
  b.add(cylZ(0.0028, 0.346, 10), steel, [0, HG_Y + 0.0165, -0.333]);
  b.add(rbox(0.024, 0.028, 0.022, 0.003), metal, [0, HG_Y + 0.004, -0.432 + ADD]);
  b.add(cylY(0.0028, 0.002, 10), dark, [0, HG_Y - 0.0101, -0.432 + ADD]); // set screw
  b.add(lathe([[-0.504 + ADD, 0], [-0.504 + ADD, 0.0142], [-0.502 + ADD, 0.0152], [-0.492 + ADD, 0.0152], [-0.49 + ADD, 0.0135], [-0.486 + ADD, 0.0135], [-0.486 + ADD, 0]], 20), steel, [0, HG_Y, 0]);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    b.add(rbox(0.0055, 0.0075, 0.036, 0.0015), steel, [Math.cos(a) * 0.0105, HG_Y + Math.sin(a) * 0.0105, -0.522 + ADD], [0, 0, a]);
  }
  b.add(new THREE.CircleGeometry(0.0062, 16).rotateY(Math.PI), dark, [0, HG_Y, -0.5045 + ADD]); // bore
  bake(b, body);

  // The bolt carrier in the port: locked back when the magazine runs dry, picked up by the
  // charging handle on a reload, back and forth with every shot
  const bolt = new THREE.Group();
  const bb = new PartBuilder();
  bb.add(box(0.0012, 0.013, BOLT_LEN), steel, [0, 0, BOLT_LEN / 2]);
  bb.add(box(0.0014, 0.0022, BOLT_LEN), dark, [0.0001, 0.0028, BOLT_LEN / 2]); // the cam pin's track
  bake(bb, bolt);
  bolt.position.set(...BOLT.at);
  bolt.position.z = BOLT.front; // home (Weapon.ts moves it back with each shot)
  bolt.scale.z = (BOLT.rear - BOLT.front) / BOLT_LEN;
  body.add(bolt);

  // Charging handle (moves when the bolt is pulled back)
  const puller = new THREE.Group();
  const cb = new PartBuilder();
  cb.add(rbox(0.02, 0.009, 0.04, 0.0015), metal, [0, -0.0235, 0.165]);
  cb.add(side([[0.172, -0.0285, 0.002], [0.172, -0.019, 0.002], [0.19, -0.019, 0.004], [0.19, -0.0285, 0.003]], 0.04, { bevel: 0.0015 }), metal, ORIGIN);
  cb.add(rbox(0.006, 0.006, 0.014, 0.0015), metal, [-0.021, -0.0225, 0.181]); // latch
  bake(cb, puller);
  body.add(puller);

  // Magazine: polymer, curved, its edges well rounded, with grip ribs low on its sides, feed lips at
  // the top and a base plate fitted flat under its foot (a lip proud at the front)
  const mag = new THREE.Group();
  mag.position.set(...RIFLE_MAG_AT);
  const mb = new PartBuilder();
  const FOOT0: [number, number] = [0.012, -0.132], FOOT1: [number, number] = [-0.054, -0.114]; // its foot, back to front
  mb.add(side([[0.033, 0.008, 0.002], [0.034, -0.05, 0.03], [FOOT0[0], FOOT0[1], 0.007], [FOOT1[0], FOOT1[1], 0.007], [-0.04, -0.045, 0.03], [-0.034, 0.008, 0.002]], 0.026, { bevel: 0.006, segments: 5 }), dark, ORIGIN);
  for (const s of [-0.018, -0.006, 0.006, 0.018]) {
    mb.add(rbox(0.0275, 0.0028, 0.046, 0.0012), dark, [0, -0.093 - 0.966 * s, -0.012 - 0.257 * s], [0.26, 0, 0]);
  }
  {
    // the base plate: along the foot (u), from 2 mm up inside it to 8 mm below it (n)
    const fl = Math.hypot(FOOT1[0] - FOOT0[0], FOOT1[1] - FOOT0[1]);
    const u = [(FOOT1[0] - FOOT0[0]) / fl, (FOOT1[1] - FOOT0[1]) / fl], n = [-u[1], u[0]]; // n points down, out of the foot
    const at = (f: [number, number], along: number, out: number, r: number): P2 => [f[0] + u[0] * along + n[0] * out, f[1] + u[1] * along + n[1] * out, r];
    mb.add(side([at(FOOT0, -0.003, -0.002, 0.002), at(FOOT1, 0.006, -0.002, 0.002), at(FOOT1, 0.006, 0.008, 0.003), at(FOOT0, -0.003, 0.008, 0.003)], 0.03, { bevel: 0.003, segments: 3 }), dark, ORIGIN);
  }
  for (const x of [-0.0105, 0.0105]) mb.add(rbox(0.003, 0.0065, 0.026, 0.001), dark, [x, 0.009, 0.012]); // feed lips, down into the rounded top edge
  bake(mb, mag);
  body.add(mag);
  // The rounds on top: 5.56 mm, brass cases and copper bullets pointing forward, the top one held
  // by the lips and the next below it to the other side (the first-person view only; hidden in a
  // magazine dropped empty)
  let rounds: THREE.Group | null = null;
  if (roundMats) {
    rounds = new THREE.Group();
    rounds.name = 'round';
    const rb = new PartBuilder();
    const caseP: [number, number][] = [[-0.0447, 0], [-0.0447, 0.0032], [-0.0395, 0.0032], [-0.036, 0.00455], [-0.0024, 0.0048], [-0.0022, 0.0042], [-0.0014, 0.0042], [-0.0012, 0.0048], [0, 0.0048], [0, 0]];
    const bulletP: [number, number][] = [[-0.0574, 0], [-0.056, 0.001], [-0.052, 0.0022], [-0.0475, 0.00285], [-0.0447, 0.00285], [-0.0447, 0]];
    for (const [x, y] of [[0.004, 0.0088], [-0.004, 0.0048]]) {
      rb.add(lathe(caseP, 16), roundMats.brass, [x, y, 0.028]);
      rb.add(lathe(bulletP, 16, true), roundMats.copper, [x, y, 0.028]);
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

  return { gun, body, bolt, puller, mag, rounds };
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

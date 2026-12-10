// The rifle's model: an M4 at its real size, with a red dot. The first-person view (Weapon.ts) builds
// it and adds the hands and the moving parts' motion; every soldier (Soldier.ts) carries the same
// model, merged into one shared shape per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartBuilder, type V3 } from './parts';
import { lathe, picatinny, rbox, side, slottedPanel, withSurface, type P2 } from './gunParts';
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
export const BOLT = { at: [0.0178, -0.047, 0] as V3, front: -0.035, rear: 0.0205 };
export const BOLT_LEN = 0.04;
export const RIFLE_MAG_AT: V3 = [0, -0.13, -0.065]; // where the magazine sits (body space)
export const RIFLE_MUZZLE: V3 = [0, -0.058, -0.54]; // the muzzle (body space)
export const RIFLE_EJECT: V3 = [0.02, -0.048, -0.01]; // where a spent case leaves the port (body space)
export const RIFLE_SIGHT_Z = -0.03; // the red dot's middle (z, gun space); its lens is 24 mm in front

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

export interface RifleParts {
  gun: THREE.Group; // the whole rifle; its origin is on the sight line
  body: THREE.Group; // everything but the sight (body space: the hand shapes' and the points above)
  bolt: THREE.Group; // the bolt carrier, home
  puller: THREE.Group; // the charging handle, home
  mag: THREE.Group;
}

/** Builds the rifle with every part at rest. */
export function buildRifleParts(mats: RifleMaterials): RifleParts {
  const { metal, steel, polymer, dark } = mats;
  const gun = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = RIFLE_BODY_Y;
  gun.add(body);
  const b = new PartBuilder();

  // Upper receiver: flat-top with a full-length Picatinny rail. On the right: the ejection port
  // with the bolt carrier showing, the brass deflector and the forward assist.
  b.add(side([[0.15, -0.07], [0.15, -0.021, 0.004], [-0.15, -0.021], [-0.15, -0.07]], 0.034, { bevel: 0.0025 }), metal, ORIGIN);
  picatinny(b, metal, -0.0168, -0.41, 0.15, 0.022, 0.01, 0.0048, 0.011);
  b.add(rbox(0.001, 0.022, 0.064, 0.0004), dark, [0.0173, -0.048, -0.01]); // ejection port
  b.add(rbox(0.01, 0.022, 0.02, 0.003), metal, [0.0195, -0.04, 0.045]); // brass deflector
  b.add(rbox(0.012, 0.016, 0.034, 0.004), metal, [0.018, -0.036, 0.076]); // forward assist housing
  b.add(lathe([[0.093, 0], [0.093, 0.0062], [0.097, 0.0066], [0.099, 0.0055], [0.099, 0]], 16), steel, [0.019, -0.036, 0]);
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
    side(RIFLE_GUARD, RIFLE_GUARD_W, { bevel: 0.0015, holes: [RIFLE_GUARD_HOLE] }),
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
  // Free-floating handguard: an eight-sided tube with M-LOK slots cut through it (the barrel
  // shows through them), on a barrel nut
  const { y: HG_Y, apothem: HG_A } = HANDGUARD, HG_T = 0.0025;
  const faceW = 2 * HG_A * Math.tan(Math.PI / 8) + 0.0004;
  const mlok: [number, number][] = [];
  for (let z = -0.4; z < -0.19; z += 0.05) mlok.push([z, z + 0.032]);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4; // 0: the top face, then round to the left
    const slots = k === 0 || k === 1 || k === 7 ? [] : mlok;
    b.add(slottedPanel(faceW, HANDGUARD.z0, HANDGUARD.z1, HG_T, slots, 0.0072), polymer, [-Math.sin(a) * HG_A, HG_Y + Math.cos(a) * HG_A, 0], [0, 0, a]);
  }
  b.add(lathe([[-0.162, 0], [-0.162, 0.0265], [-0.16, 0.0285], [-0.15, 0.0285], [-0.148, 0.0265], [-0.148, 0]], 24), metal, [0, HG_Y, 0]); // barrel nut
  // Folded front sight on the rail
  b.add(rbox(0.024, 0.006, 0.03, 0.0015), metal, [0, -0.0138, -0.39]);
  b.add(rbox(0.016, 0.004, 0.028, 0.0015), metal, [0, -0.0095, -0.392]);
  // A 14.5" barrel (through the handguard, as an M4's), gas tube and low-profile gas block, three-prong flash hider
  b.add(lathe([[-0.488, 0], [-0.488, 0.0098], [-0.445, 0.0098], [-0.445, 0.0108], [-0.41, 0.0108], [-0.3, 0.0116], [-0.16, 0.0122], [-0.16, 0]], 20), steel, [0, HG_Y, 0]);
  b.add(cylZ(0.0028, 0.27, 10), steel, [0, HG_Y + 0.0165, -0.295]);
  b.add(rbox(0.024, 0.028, 0.022, 0.003), metal, [0, HG_Y + 0.004, -0.432]);
  b.add(cylY(0.0028, 0.002, 10), dark, [0, HG_Y - 0.0101, -0.432]); // set screw
  b.add(lathe([[-0.504, 0], [-0.504, 0.0142], [-0.502, 0.0152], [-0.492, 0.0152], [-0.49, 0.0135], [-0.486, 0.0135], [-0.486, 0]], 20), steel, [0, HG_Y, 0]);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    b.add(rbox(0.0055, 0.0075, 0.036, 0.0015), steel, [Math.cos(a) * 0.0105, HG_Y + Math.sin(a) * 0.0105, -0.522], [0, 0, a]);
  }
  b.add(new THREE.CircleGeometry(0.0062, 16).rotateY(Math.PI), dark, [0, HG_Y, -0.5045]); // bore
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

  // Magazine: polymer, curved, with grip ribs low on its sides and a base plate
  const mag = new THREE.Group();
  mag.position.set(...RIFLE_MAG_AT);
  const mb = new PartBuilder();
  mb.add(side([[0.033, 0.008], [0.034, -0.05, 0.03], [0.012, -0.132, 0.004], [-0.054, -0.114, 0.004], [-0.04, -0.045, 0.03], [-0.034, 0.008]], 0.026, { bevel: 0.002 }), dark, ORIGIN);
  for (const s of [-0.018, -0.006, 0.006, 0.018]) {
    mb.add(rbox(0.0285, 0.0028, 0.046, 0.001), dark, [0, -0.093 - 0.966 * s, -0.012 - 0.257 * s], [0.26, 0, 0]);
  }
  mb.add(rbox(0.031, 0.012, 0.074, 0.003), dark, [0, -0.133, -0.026], [0.32, 0, 0]);
  bake(mb, mag);
  body.add(mag);

  // Red-dot sight: a tube centred on the sight line (y = 0), with a flared objective bell and a
  // rear ring, capped turrets, and a mount clamped to the rail (throw lever on the left). About 46 mm
  // across, as a real compact red dot
  const sz = RIFLE_SIGHT_Z;
  const sb = new PartBuilder();
  sb.add(
    lathe(
      [
        [sz - 0.03, 0.019], [sz - 0.03, 0.0232], [sz - 0.027, 0.0236], [sz - 0.021, 0.0236], [sz - 0.018, 0.022], [sz + 0.02, 0.022],
        [sz + 0.023, 0.0232], [sz + 0.028, 0.0232], [sz + 0.03, 0.0217], [sz + 0.03, 0.019], [sz - 0.03, 0.019],
      ],
      32,
    ),
    metal,
    ORIGIN,
  );
  const turret = (): [number, number][] => [[0.019, 0], [0.019, 0.0077], [0.024, 0.0077], [0.0252, 0.0069], [0.0292, 0.0069], [0.03, 0.006], [0.03, 0]];
  sb.add(lathe(turret(), 20, false, 'y'), metal, [0, 0, sz + 0.004]); // elevation
  sb.add(lathe(turret(), 20, false, 'x'), metal, [0, 0, sz + 0.004]); // windage
  sb.add(rbox(0.02, 0.022, 0.036, 0.002), metal, [0, -0.033, sz]); // mount
  sb.add(rbox(0.032, 0.008, 0.044, 0.0015), metal, [0, -0.0425, sz]);
  sb.add(rbox(0.004, 0.006, 0.03, 0.0015), steel, [-0.0175, -0.0425, sz]); // throw lever
  sb.add(cylX(0.004, 0.004), steel, [0.0175, -0.0425, sz]); // cross-bolt nut
  bake(sb, gun);

  return { gun, body, bolt, puller, mag };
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

// The sniper rifle's model: an Accuracy International Arctic Warfare (AWP), chambered for .338
// Lapua Magnum, at its real size (1230 mm long, a 27" barrel): a round steel action bedded in a
// black aluminium chassis that runs the gun's length, two olive polymer halves bolted to it that make
// the thumbhole stock (a deep fore-end, a butt level with the bore with a flat cheek pad on it,
// spacers and a rubber pad), a big aluminium trigger guard, a 5-round detachable box magazine, a heavy barrel with a
// muzzle brake and a long scope (56 mm objective, 34 mm tube) in two tall rings on a rail. The first-person view (Weapon.ts) builds it and adds the hands and the moving
// parts' motion; soldiers who carry it (Soldier.ts) share one merged copy.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartBuilder, type V3 } from './parts';
import { lathe, picatinny, rbox, side, withSurface, type P2 } from './gunParts';
import { bake, box, cylX, cylY, cylZ, ORIGIN } from './viewParts';
import {
  SNIPER_BORE as B, SNIPER_BOLT, SNIPER_FORE, SNIPER_FORE_SHAPE, SNIPER_GRIP, SNIPER_GRIP_W, SNIPER_GUARD, SNIPER_GUARD_HOLE, SNIPER_GUARD_W, SNIPER_MAG,
  SNIPER_STOCK, SNIPER_STOCK_W, SNIPER_THUMBHOLE, SNIPER_TRIGGER, SNIPER_TRIGGER_W,
} from './gunShapes';
import type { RoundMaterials } from './rifleModel';

/** The scope: its eyepiece's back face (z, gun space; the sight line is y = 0) and the rear lens's radius. */
export const SCOPE = { eyeZ: 0.17, lensR: 0.0175, objectiveZ: -0.285, tubeR: 0.017 };
export const SNIPER_MUZZLE: V3 = [0, B, -0.905]; // the muzzle brake's end
export const SNIPER_EJECT: V3 = [0.018, B + 0.008, -0.004]; // where a spent case leaves the port
export const SNIPER_MAG_AT: V3 = [0, B - 0.016, SNIPER_MAG.z]; // where the magazine sits: its top up in the action

/** The sniper rifle's materials. */
export interface SniperMaterials {
  metal: THREE.Material; // black anodised aluminium: chassis, trigger guard, rail, rings, the scope
  steel: THREE.Material; // the action, barrel, bolt, small parts
  polymer: THREE.Material; // the olive stock halves
  dark: THREE.Material; // black rubber and polymer, slots and openings
  grip: THREE.Material; // the stock's stippled grip panels (olive)
  glass: THREE.Material; // the objective lens, a dark coated glass
}

/** The sniper rifle's materials, new each call: the view makes one set, and each soldier its own (a hit's flash tints them). */
export function sniperMaterials(): Record<keyof SniperMaterials, THREE.MeshStandardMaterial> {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  return {
    metal: withSurface(std({ color: 0x26282b, roughness: 0.45, metalness: 0.45 }), 'anodized', 0.2),
    steel: withSurface(std({ color: 0x404247, roughness: 0.34, metalness: 0.7 }), 'steel', 0.25),
    polymer: withSurface(std({ color: 0x3b4430, roughness: 0.82 }), 'polymer', 0.35),
    dark: withSurface(std({ color: 0x18191a, roughness: 0.8 }), 'polymer', 0.3),
    grip: withSurface(std({ color: 0x343c2a, roughness: 0.93 }), 'stipple', 0.8),
    glass: std({ color: 0x0c1824, roughness: 0.05, metalness: 0.9 }),
  };
}

export interface SniperParts {
  gun: THREE.Group; // the whole rifle; its origin is on the scope's axis
  bolt: THREE.Group; // the bolt with its handle, closed (turns about the bore and slides back along z)
  mag: THREE.Group;
  rounds: THREE.Group | null; // the round showing on top of the magazine (named 'round'), if made
  eyepiece: THREE.Object3D; // the scope's rear lens (Weapon.ts puts the magnified picture on it)
}

/**
 * The receiver's wall round the ejection port (bore space, from z = 0 back to `len`): a ring from
 * 55° above the right side round over the top, the left and the bottom to 10° below the right side,
 * the port's opening between. With `inner`, only a thin blackened lining inside it.
 */
function receiverWall(len: number, inner?: number): THREE.BufferGeometry {
  const R = inner ?? 0.0185, r = inner ? inner - 0.0006 : 0.0164;
  const [a0, a1] = [(55 * Math.PI) / 180, (350 * Math.PI) / 180];
  const s = new THREE.Shape();
  s.absarc(0, 0, R, a0, a1, false);
  s.absarc(0, 0, r, a1, a0, true);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: 28 });
  const out = toCreasedNormals(geo, 0.6);
  geo.dispose();
  return out;
}

/** Builds the sniper rifle with every part at rest. */
export function buildSniperParts(mats: SniperMaterials, roundMats?: RoundMaterials): SniperParts {
  const { metal, steel, polymer, dark } = mats;
  const gun = new THREE.Group();
  const b = new PartBuilder();

  // --- The stock: two olive halves on a black chassis ---
  // The full outline, slim as the grip (the thumbhole cut through it behind the grip); the fore-end
  // and the butt are thicker pieces laid over it
  b.add(side(SNIPER_STOCK as P2[], SNIPER_STOCK_W, { bevel: 0.004, segments: 3, holes: [[...SNIPER_THUMBHOLE].reverse() as P2[]] }), polymer, ORIGIN);
  // The fore-end: deep and wide round the floated barrel, rounded underneath, with a channel along
  // its top the barrel sits in (the barrel never touches it)
  const { z0: FZ0, z1: FZ1, halfW: FW } = SNIPER_FORE;
  b.add(side(SNIPER_FORE_SHAPE as P2[], 2 * FW, { bevel: 0.007, segments: 4 }), polymer, ORIGIN);
  b.add(rbox(0.026, 0.004, FZ1 - FZ0 - 0.01, 0.0015), dark, [0, B + 0.0045, (FZ0 + FZ1) / 2]); // the barrel channel
  // Grooves along its sides for the fingers
  for (const x of [-1, 1]) for (const y of [B - 0.018, B - 0.034]) b.add(rbox(0.0012, 0.004, 0.2, 0.0006), dark, [x * (FW + 0.0002), y, -0.26]);
  // The butt: thicker than the grip, from the thumbhole back, its top level with the bore; the pad
  // on spacers at its end
  b.add(side([[0.266, B + 0.004, 0.006], [0.455, B + 0.004, 0.004], [0.455, B - 0.141, 0.006], [0.3, B - 0.136, 0.03], [0.26, B - 0.125, 0.02], [0.29, B - 0.06, 0.03]], 0.046, { bevel: 0.006, segments: 4 }), polymer, ORIGIN);
  b.add(side([[0.455, B + 0.002, 0.003], [0.468, B + 0.002, 0.002], [0.468, B - 0.14, 0.002], [0.455, B - 0.14, 0.004]], 0.044, { bevel: 0.002 }), metal, ORIGIN); // spacers
  b.add(side([[0.468, B + 0.004, 0.004], [0.488, B + 0.006, 0.006], [0.49, B - 0.065, 0.03], [0.488, B - 0.142, 0.008], [0.468, B - 0.141, 0.004]], 0.047, { bevel: 0.004, segments: 3 }), dark, ORIGIN); // the rubber pad
  for (let i = 0; i < 6; i++) b.add(rbox(0.048, 0.0016, 0.004, 0.0006), dark, [0, B - 0.008 - i * 0.025, 0.486]); // its ribs
  // The cheek pad: a flat black pad lying on the butt's top, behind the bolt's reach
  b.add(side([[0.275, B + 0.013, 0.004], [0.44, B + 0.013, 0.004], [0.44, B + 0.002, 0.002], [0.275, B + 0.002, 0.002]], 0.042, { bevel: 0.003, segments: 2 }), dark, ORIGIN);
  // Grip panels, stippled, on both sides of the grip; a palm swell on the right
  b.add(side(SNIPER_GRIP, SNIPER_GRIP_W, { bevel: 0.005, segments: 3 }), mats.grip, ORIGIN);
  // The black chassis showing along the fore-end's top edge (along the action the stock sits a little
  // lower, so the receiver's side and its ejection port show above it)
  b.add(rbox(0.052, 0.007, 0.325, 0.002), metal, [0, B + 0.006, -0.2825]);
  b.add(rbox(0.03, 0.016, 0.12, 0.003), metal, [0, B - 0.064, -0.005]); // the magazine well's collar under the stock
  for (const z of [-0.105, 0.085]) for (const x of [-1, 1]) b.add(cylX(0.0038, 0.004, 12), steel, [x * 0.0195, B - 0.04, z]); // the screws that hold the halves
  // Sling studs: under the fore-end's front and the butt
  b.add(cylY(0.0045, 0.012, 12), steel, [0, B - 0.064, -0.43]);
  b.add(cylY(0.0045, 0.012, 12), steel, [0, B - 0.146, 0.41]);

  // --- The action ---
  // A round receiver over the chassis, the ejection port cut through its upper right side (the bolt
  // shows in it, and the round on the magazine when the bolt is open), the bolt shroud and cocking
  // piece behind it, the rail screwed along its top
  const [P0, P1] = [-0.051, 0.043]; // the port's front and back
  b.add(lathe([[-0.118, 0], [-0.118, 0.0175], [-0.112, 0.0185], [P0, 0.0185], [P0, 0]], 28), steel, [0, B, 0]);
  b.add(lathe([[P1, 0], [P1, 0.0185], [0.096, 0.0185], [0.1, 0.0175], [0.1, 0]], 28), steel, [0, B, 0]);
  b.add(receiverWall(P1 - P0), steel, [0, B, P0]); // round the port: the wall, open from 10° below the side to 55° above it
  b.add(receiverWall(P1 - P0, 0.0164), dark, [0, B, P0]); // its blackened inside
  b.add(box(0.031, 0.001, P1 - P0), dark, [0, B - 0.0035, (P0 + P1) / 2]); // the floor under the bolt, over the magazine well
  b.add(rbox(0.0012, 0.006, 0.05, 0.002), dark, [0.0182, B - 0.004, 0.072]); // the bolt handle's slot, down at the back
  picatinny(b, metal, B + 0.0285, -0.14, 0.095, 0.021, 0.01, 0.0048, 0.01);
  b.add(rbox(0.021, 0.006, 0.235, 0.002), metal, [0, B + 0.019, -0.0225]); // the rail's base on the receiver
  // The bolt release on the left, the safety behind the bolt handle
  b.add(rbox(0.003, 0.006, 0.018, 0.0012), steel, [-0.0195, B + 0.002, 0.08]);
  b.add(rbox(0.004, 0.007, 0.012, 0.0015), steel, [0.016, B - 0.012, 0.112]);
  // The barrel: 27", heavy and tapering, out of the receiver's front ring over the fore-end, and a
  // muzzle brake with three ports either side
  b.add(lathe([[-0.835, 0], [-0.835, 0.0108], [-0.7, 0.0112], [-0.4, 0.0128], [-0.17, 0.0142], [-0.125, 0.0146], [-0.12, 0.0158], [-0.115, 0.0158], [-0.115, 0]], 24), steel, [0, B, 0]);
  b.add(lathe([[-0.905, 0], [-0.905, 0.0122], [-0.902, 0.0134], [-0.84, 0.0134], [-0.836, 0.012], [-0.83, 0.012], [-0.83, 0]], 24), metal, [0, B, 0]);
  for (let i = 0; i < 3; i++) {
    const z = -0.852 - i * 0.017;
    b.add(rbox(0.0275, 0.009, 0.0085, 0.0015), dark, [0, B, z]);
  }
  b.add(new THREE.CircleGeometry(0.0055, 16).rotateY(Math.PI), dark, [0, B, -0.9052]); // the bore

  // --- The trigger group ---
  // A big trigger guard (room for a gloved finger), the magazine release paddle at its front, the trigger
  b.add(side(SNIPER_GUARD as P2[], SNIPER_GUARD_W, { bevel: 0.002, holes: [[...SNIPER_GUARD_HOLE].reverse() as P2[]] }), metal, ORIGIN);
  b.add(side(SNIPER_TRIGGER as P2[], SNIPER_TRIGGER_W, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  b.add(rbox(0.014, 0.012, 0.005, 0.0015), steel, [0, B - 0.07, 0.048], [-0.4, 0, 0]); // magazine release

  // --- The scope ---
  // Two tall rings on the rail (the scope sits 70 mm over the bore); a 34 mm tube, the turret block in the middle (elevation on top, windage on
  // the right, parallax and the reticle's light on the left), a 56 mm objective bell and a sunshade at
  // the front, the power ring and the eyepiece at the back. The rear lens is its own part (Weapon.ts
  // shows the magnified picture on it)
  const T = SCOPE.tubeR;
  for (const z of [-0.085, 0.055]) {
    b.add(lathe([[z - 0.0085, 0], [z - 0.0085, T + 0.004], [z + 0.0085, T + 0.004], [z + 0.0085, 0]], 28), metal, ORIGIN); // ring
    const baseTop = -T + 0.002, baseBottom = B + 0.0345; // from inside the ring down to the clamp
    b.add(rbox(0.024, baseTop - baseBottom, 0.017, 0.002), metal, [0, (baseTop + baseBottom) / 2, z]); // its base
    b.add(rbox(0.032, 0.006, 0.02, 0.002), metal, [0, B + 0.0315, z]); // clamped on the rail
    b.add(cylX(0.004, 0.036, 12), steel, [0, B + 0.03, z]); // the cross bolt
    for (const x of [-1, 1]) b.add(cylX(0.0024, 0.006, 10), steel, [x * (T + 0.003), 0.012, z]); // the cap's screws
  }
  b.add(lathe([[-0.19, 0], [-0.19, T], [0.09, T], [0.09, 0]], 32), metal, ORIGIN); // tube
  b.add(rbox(0.04, 0.036, 0.06, 0.006), metal, [0, 0, -0.012]); // turret block
  b.add(cylY(0.0145, 0.026, 28), metal, [0, 0.028, -0.012]); // elevation turret
  b.add(cylY(0.0105, 0.008, 24), steel, [0, 0.044, -0.012]); // its cap
  b.add(cylX(0.0135, 0.022, 28), metal, [0.028, 0, -0.012]); // windage
  b.add(cylX(0.0105, 0.016, 24), metal, [-0.026, 0, -0.012]); // parallax
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    b.add(box(0.0016, 0.022, 0.0016), dark, [Math.cos(a) * 0.0147, 0.028, -0.012 + Math.sin(a) * 0.0147]); // the elevation knob's grooves
    b.add(box(0.018, 0.0016, 0.0016), dark, [0.029, Math.cos(a) * 0.0137, -0.012 + Math.sin(a) * 0.0137]); // the windage knob's
  }
  // The objective bell, flaring to the 56 mm lens, and a short sunshade on it
  b.add(lathe([[-0.255, 0], [-0.255, 0.031], [-0.235, 0.031], [-0.225, 0.0295], [-0.19, T + 0.0005], [-0.185, T], [-0.185, 0]], 36, true), metal, ORIGIN);
  b.add(lathe([[SCOPE.objectiveZ, 0], [SCOPE.objectiveZ, 0.0318], [-0.255, 0.0318], [-0.255, 0]], 36), metal, ORIGIN);
  b.add(new THREE.RingGeometry(0.0285, 0.0318, 36).rotateY(Math.PI), dark, [0, 0, SCOPE.objectiveZ - 0.0002]); // the shade's inside edge
  b.add(new THREE.CircleGeometry(0.0285, 36).rotateY(Math.PI), mats.glass, [0, 0, SCOPE.objectiveZ + 0.01]); // the objective lens, set back in the shade
  // The power ring (ribbed, with its throw lever) and the eyepiece, flaring to the rear lens
  b.add(lathe([[0.09, 0], [0.09, T + 0.0015], [0.118, T + 0.0015], [0.118, 0]], 32), metal, ORIGIN);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.add(box(0.002, 0.002, 0.024), dark, [Math.cos(a) * (T + 0.0018), Math.sin(a) * (T + 0.0018), 0.104]);
  }
  b.add(rbox(0.005, 0.014, 0.008, 0.002), metal, [0.022, 0.006, 0.104], [0, 0, -0.5]); // throw lever
  b.add(lathe([[0.118, 0], [0.118, T], [0.13, 0.0205], [SCOPE.eyeZ - 0.004, 0.022], [SCOPE.eyeZ, 0.0215], [SCOPE.eyeZ, SCOPE.lensR]], 32, true), metal, ORIGIN); // open at the back: the rear lens sits in it
  b.add(lathe([[SCOPE.eyeZ - 0.02, 0], [SCOPE.eyeZ - 0.02, 0.0226], [SCOPE.eyeZ - 0.008, 0.0226], [SCOPE.eyeZ - 0.008, 0]], 32), dark, ORIGIN); // the eyepiece's rubber ring
  b.add(new THREE.RingGeometry(SCOPE.lensR, 0.0214, 36), dark, [0, 0, SCOPE.eyeZ + 0.0002]); // round the rear lens
  bake(b, gun);

  // The rear lens: dark glass until Weapon.ts puts the magnified picture on it
  const eyepiece = new THREE.Mesh(new THREE.CircleGeometry(SCOPE.lensR, 40), mats.glass);
  eyepiece.position.set(0, 0, SCOPE.eyeZ - 0.001);
  gun.add(eyepiece);

  // --- The bolt: a fluted body in the action, the handle down on the right with a big round knob,
  // and the shroud and cocking piece behind the receiver. It turns 60° up about the bore and slides
  // back 115 mm (a long action, for the .338's long round)
  const bolt = new THREE.Group();
  bolt.position.set(0, B, 0);
  const bb = new PartBuilder();
  bb.add(cylZ(0.0098, 0.194, 20), steel, [0, 0, 0.003]); // the body, seen through the port, out to the shroud (it shows behind the receiver when opened)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    bb.add(box(0.002, 0.003, 0.07), dark, [Math.cos(a) * 0.0094, Math.sin(a) * 0.0094, -0.04]); // flutes
  }
  bb.add(lathe([[0.1, 0], [0.1, 0.0158], [0.126, 0.0146], [0.135, 0.011], [0.135, 0]], 24, true), steel, ORIGIN); // shroud
  bb.add(rbox(0.006, 0.008, 0.014, 0.002), steel, [0, -0.004, 0.139]); // cocking piece
  const { handle: H } = SNIPER_BOLT;
  // The handle: from the bolt's back end out to the right and down, the knob on its end
  const root = new THREE.Vector3(0.012, 0, H.z), tip = new THREE.Vector3(...H.knob);
  const arm = new THREE.CylinderGeometry(0.0042, 0.0052, root.distanceTo(tip), 12);
  arm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(root).normalize()));
  bb.add(arm, steel, [(root.x + tip.x) / 2, (root.y + tip.y) / 2, (root.z + tip.z) / 2]);
  bb.add(cylX(0.009, 0.014, 16), steel, [0.008, 0, H.z]); // its root on the bolt
  bb.add(new THREE.SphereGeometry(H.r, 20, 14), dark, H.knob); // the knob
  bake(bb, bolt);
  gun.add(bolt);

  // --- The magazine: a steel box for 5 rounds, its floor plate flush with the chassis' bottom, the
  // front a little proud for the fingers
  const mag = new THREE.Group();
  mag.position.set(...SNIPER_MAG_AT);
  const mb = new PartBuilder();
  const { len: ML, depth: MD, halfW: MW } = SNIPER_MAG;
  mb.add(side([[-ML / 2, 0.004, 0.002], [ML / 2, 0.004, 0.002], [ML / 2, -MD, 0.004], [-ML / 2, -MD, 0.004]], 2 * MW, { bevel: 0.002 }), steel, ORIGIN);
  mb.add(rbox(2 * MW + 0.004, 0.009, ML + 0.008, 0.003), dark, [0, -MD - 0.003, 0.002]); // floor plate
  for (const x of [-MW + 0.002, MW - 0.002]) mb.add(rbox(0.002, 0.004, ML * 0.7, 0.0008), steel, [x, 0.006, 0.006]); // feed lips
  for (let i = 0; i < 3; i++) mb.add(rbox(0.0004, 0.01, 0.06, 0.002), dark, [MW + 0.0001, -0.022 - i * 0.016, 0]); // pressed ribs
  bake(mb, mag);
  gun.add(mag);
  let rounds: THREE.Group | null = null;
  if (roundMats) {
    // The top round: a .338 Lapua Magnum, its long bottlenecked brass case and copper bullet pointing forward
    rounds = new THREE.Group();
    rounds.name = 'round';
    const rb = new PartBuilder();
    rb.add(lathe([[-0.0694, 0], [-0.0694, 0.0055], [-0.0628, 0.0059], [-0.058, 0.0074], [-0.0045, 0.0074], [-0.003, 0.0063], [-0.0015, 0.0063], [-0.0012, 0.0074], [0, 0.0074], [0, 0]], 18), roundMats.brass, [0, 0.0045, 0.046]);
    rb.add(lathe([[-0.0935, 0], [-0.0905, 0.0016], [-0.084, 0.0034], [-0.076, 0.0043], [-0.0694, 0.0043], [-0.0694, 0]], 18, true), roundMats.copper, [0, 0.0045, 0.046]);
    bake(rb, rounds);
    mag.add(rounds);
  }

  return { gun, bolt, mag, rounds, eyepiece };
}

let shared: Map<keyof SniperMaterials, THREE.BufferGeometry> | null = null;

/**
 * The whole sniper rifle at rest, merged into one shape per material (gun space), for the
 * soldiers: made the first time it's wanted and shared by every soldier, so it is never disposed.
 */
export function sniperGeometry(): ReadonlyMap<keyof SniperMaterials, THREE.BufferGeometry> {
  if (shared) return shared;
  const mats = sniperMaterials();
  const key = new Map(Object.entries(mats).map(([k, m]) => [m as THREE.Material, k as keyof SniperMaterials]));
  const { gun } = buildSniperParts(mats);
  gun.updateMatrixWorld(true);
  const lists = new Map<keyof SniperMaterials, THREE.BufferGeometry[]>();
  gun.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const k = key.get(o.material as THREE.Material)!;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    // Merged shapes must share their attributes: keep position, normal and uv only
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    const list = lists.get(k) ?? [];
    list.push(g.index ? g.toNonIndexed() : g);
    lists.set(k, list);
  });
  for (const m of Object.values(mats)) m.dispose();
  shared = new Map();
  for (const [k, list] of lists) {
    const geo = mergeGeometries(list);
    if (!geo) throw new Error(`sniperGeometry: the ${k} parts don't merge`);
    for (const g of list) g.dispose();
    shared.set(k, geo);
  }
  return shared;
}

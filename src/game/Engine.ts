// The game client: rendering, input, local movement/shooting and server message handling.
import * as THREE from 'three';
import {
  ADS_SPEED,
  CROUCH_EYE_HEIGHT,
  CROUCH_SPEED,
  CROUCH_SPREAD,
  EYE_HEIGHT,
  GRENADE,
  INPUT_RATE,
  JUMP_SPEED,
  LEAN_DROP,
  LEAN_OFFSET,
  LEAN_ROLL,
  LEAN_TIME,
  MAX_HP,
  MAX_PLAYERS,
  PISTOL,
  RESPAWN_TIME,
  MP5,
  RIFLE,
  SHOTGUN,
  SCOPE_ZOOMS,
  SNIPER,
  SPRINT_SPEED,
  WALK_SPEED,
  WEAPON_SWITCH_TIME,
  WEAPONS,
  carried,
  DEFAULT_PRIMARY,
  impactOf,
  reloadPlan,
  rightOf,
  pelletDirs,
  shellReloadTime,
  shellsLoaded,
  shellStages,
  fullLoad,
  type PrimaryId,
  type ThrowStyle,
  type WeaponId,
} from '../../shared/constants';
import { BOLT_DELAY, BOLT_EJECT, BOLT_TIME, RELOAD_BOLT } from './boltCycle';
import { keepCarry, throwOrigin, throwVelocity } from '../../shared/grenade';
import { ARENA, MAP_BOXES, type BoxKind } from '../../shared/map';
import { angleDiff, applySpread, clamp, dirFromYawPitch, lerp, yawTowards, type Vec3 } from '../../shared/math';
import { leanLimit, lineOfSight, raycastWorld, rayPlayer, stepBody, type Body } from '../../shared/physics';
import type { Phase, PlayerSnapshot, ServerMsg, Standing } from '../../shared/protocol';
import { GameAudio } from './Audio';
import { isToggleAction, mouseCode, type Action, type Bindings, type ToggleAction, type Toggles } from './controls';
import { Effects } from './Effects';
import type { DebrisKind } from './debris';
import { FLASH_LIFE, MuzzleLight } from './muzzleFlash';
import { ServerClock } from './interp';
import { parseFov, verticalFov, zoomedFov } from './fov';
import { FrameLoop, FrameStats, type GraphicsSettings } from './graphics';
import { Grenades } from './grenades';
import { PIN_PULL_FROM, READY_TIME, type GrenadeStage } from './grenadeView';
import type { HitmarkerSettings } from './hitmarker';
import type { Network } from './Network';
import { SHADOW_MAP_TYPE } from './softShadows';
import { sampleLooks, Soldier } from './Soldier';
import { faceTextures } from './faceTextures';
import { sunVisibility } from './sunlight';
import { reflections } from './reflections';
import { impactSoundPoint, surfaceAt, type Surface } from './surfaces';
import { SIGHTS_UP, Weapon } from './Weapon';
import { spring } from './footwork';
import { SPRINT_FIRE_READY, ViewMotion } from './viewMotion';
import { buildWorld, SUN_DIR, tickSky } from './World';
import { BarrelHeat } from './barrelHeat';
import { FINE_SHADOW_LAYER, type ShadowCascade } from './shadowCascade';
import { FilmOverlay, useGrade } from './grade';
import { releaseScene } from './sceneResources';
import { clearOffscreenMarks, PostFx, postFxSupported } from './postFx';
import type { DamageIndicator, HudPlayer, HudState, KillFeedItem, XpPopup } from './hud';
import { addXp, loadProgress } from './progress';
import { rankFor } from '../../shared/rank';

// The first-person gun is drawn with its own camera, always at these (vertical) FOVs, so it
// looks the same and its sights stay lined up whatever field of view the player picks.
const VIEWMODEL_FOV = 75;
// The join screen's view: circling the arena this high (m), this fast (rad/s)
const OVERVIEW_HEIGHT = 16;
const OVERVIEW_TURN = 0.05;
const VIEWMODEL_ADS_FOV = 50;
/** How much aiming down sights magnifies the view: as much as 75° → 50° vertical always did. */
const ADS_ZOOM = Math.tan((VIEWMODEL_FOV * Math.PI) / 360) / Math.tan((VIEWMODEL_ADS_FOV * Math.PI) / 360);
/** How long (s) XP just earned shows by the crosshair, and a promotion is announced. */
const XP_POPUP = 1.6;
const PROMOTED = 4;
const MOUSE_BASE = 0.0022; // radians per pixel at sensitivity 1
const MAX_RECOIL_PITCH = 0.22; // radians: how far recoil (and a flinch when hit) can push the view up
/** Blood closer than this to the camera (m) is only a few drops: you being hit, or point-blank. */
const BLOOD_NEAR = 1.5;
/**
 * Your own body stands this far behind the camera (m), and up to OWN_BODY_TIP further as you look
 * straight down, as if your head tipped forward on your neck. Your eyes are then over the front of
 * your chest rig, so you see it, your legs and your boots rather than the inside of your collar.
 */
const OWN_BODY_BACK = 0.06;
const OWN_BODY_TIP = 0.28;
/**
 * The sniper scope's sway: the reticle drifts in a slow figure of your breathing and pulse, this
 * much (radians) standing still; less crouched, much more moving or out of breath. Holding your
 * breath (the sprint key, while scoped) all but stills it for up to BREATH_HOLD seconds; after that
 * you gasp (it sways harder) until your breath is back (BREATH_BACK seconds to refill).
 */
const SWAY = 0.0035;
const BREATH_HOLD = 4;
const BREATH_BACK = 5;
/** s: the least time between two zoom steps of the mouse wheel (a trackpad sends many events for one swipe). */
const WHEEL_STEP = 0.15;
/** A grenade taken out for a quick throw comes up faster than a weapon switch (s). */
const QUICK_DRAW = 0.25;
/** What a grenade bouncing off each thing sounds like it hit. */
const BOUNCE_SURFACE: Record<BoxKind | 'ground', Surface> = {
  ground: 'sand',
  sandbag: 'sand',
  container: 'metal',
  crate: 'wood',
  concrete: 'stone',
  barrier: 'stone',
  wall: 'masonry',
};
const round3 = (v: number) => Math.round(v * 1000) / 1000;
/**
 * The gun pulls back from a wall or obstacle in front of you (updateWallBlock): it starts to come
 * back and up when the wall is `reach` metres from your eyes along your aim, and is fully raised
 * at `raised`. About as far as each muzzle is from your eyes; standing against a wall (0.4 m, your
 * body's radius) has either gun raised.
 */
const WALL_REACH: Record<WeaponId, { reach: number; raised: number }> = {
  rifle: { reach: 1.0, raised: 0.45 }, // the battle rifle's muzzle, 1.09 m long
  pistol: { reach: 0.62, raised: 0.38 },
  sniper: { reach: 1.25, raised: 0.5 }, // the sniper rifle's brake, 1.15 m out
  mp5: { reach: 0.75, raised: 0.4 }, // the MP5's muzzle, under half a metre in front of the sights
  shotgun: { reach: 1.1, raised: 0.5 }, // the 870's muzzle, a metre out with its 26 in barrel
};
/** Raised this far (0..1) or more, the gun can't fire or aim down sights. */
const WALL_BLOCKED = 0.75;

interface GunAmmo {
  ammo: number; // rounds in the magazine
  reserve: number;
}
const fullLoadout = (): Record<WeaponId, GunAmmo> => ({
  rifle: { ammo: RIFLE.magSize, reserve: RIFLE.reserveAmmo },
  pistol: { ammo: PISTOL.magSize, reserve: PISTOL.reserveAmmo },
  sniper: { ammo: SNIPER.magSize, reserve: SNIPER.reserveAmmo },
  mp5: { ammo: MP5.magSize, reserve: MP5.reserveAmmo },
  shotgun: { ammo: fullLoad(SHOTGUN), reserve: SHOTGUN.reserveAmmo }, // the tube and the chamber
});
const coldBarrels = (): Record<WeaponId, BarrelHeat> => ({ rifle: new BarrelHeat(), pistol: new BarrelHeat(), sniper: new BarrelHeat(), mp5: new BarrelHeat(), shotgun: new BarrelHeat() });
const WEAPON_IDS: readonly WeaponId[] = ['rifle', 'pistol', 'sniper', 'mp5', 'shotgun'];
/** The old magazine each gun drops (debris.ts; the shotgun drops none: it is loaded a shell at a time). */
const MAG_DEBRIS: Record<WeaponId, DebrisKind> = { rifle: 'rifleMag', pistol: 'pistolMag', sniper: 'sniperMag', mp5: 'mp5Mag', shotgun: 'shotgun' };
/** A spent case's speed out of the port (m/s): the 9 mm guns' slower, the magnum's and the shotgun's hull slower still (worked by hand). */
const casingSpeed = (w: WeaponId) =>
  w === 'pistol' || w === 'mp5' ? 2.4 + Math.random() * 1 : w === 'sniper' || w === 'shotgun' ? 2.2 + Math.random() * 0.8 : 3 + Math.random() * 1.2;
/** Of a shotgun shot's pellets, this many draw a tracer, and this many make their impact's sound: the rest show only where they struck. */
const PELLET_TRACERS = 3;
const PELLET_SOUNDS = 3;
/** In each shell of a shell-at-a-time reload, the shell clicks into the tube this far through it (Weapon.ts' `shell` stage). */
const SHELL_SEATED = 0.74;

export interface EngineOptions {
  sensitivity: number;
  volume: number;
  /** Horizontal field of view on a 16:9 screen, in degrees (src/game/fov.ts). */
  fov: number;
  bindings: Bindings;
  /** Sprint, crouch and aim: toggle (true) or hold (false). */
  toggles: Toggles;
  /** VSync and the FPS / frame time counters (src/game/graphics.ts). */
  graphics: GraphicsSettings;
  /** Hitmarker options (src/game/hitmarker.ts): the engine plays the tick, the HUD draws the X. */
  hitmarker: HitmarkerSettings;
  /** The loadout's primary weapon (the menu's Loadout screen): what you spawn with. */
  primary?: PrimaryId;
}

export class Engine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(60, 1, 0.05, 1200); // FOV set from the player's setting below
  /** Vertical FOVs of the world camera: hip fire (the player's setting) and aiming down sights. */
  private baseFov: number;
  private adsFov: number;
  private sky: THREE.Mesh;
  private shadowCascade: ShadowCascade | null; // the sun's fine shadow map, which follows you
  private weapon: Weapon;
  private effects: Effects;
  private audio: GameAudio;
  private muzzleLight: MuzzleLight; // one shadow-casting light, shared by every shot near you and the grenade blasts
  private sunlight = 1; // how much sun reaches the first-person gun and hands (0 = in shadow)
  private ownFlashUntil = 0; // your own shot's flash has the light until then
  private soldiers = new Map<string, Soldier>();
  private spareSoldiers: Soldier[] = [];
  /** The server's clock, to draw the other soldiers at an even pace (see interp.ts) */
  private clock = new ServerClock();
  /** The server time the others are drawn at this frame (null until the first state) */
  private viewTime: number | null = null;
  private players = new Map<string, PlayerSnapshot>();
  // Your own body, seen when you look down: made from the first state message (it has your name
  // and colour), and held by ownRig a little behind the camera (updateOwnBody)
  private ownBody: Soldier | null = null;
  private ownRig = new THREE.Group();

  // Local player
  private body: Body = { pos: [0, 0, 0], vel: [0, 0, 0], onGround: true };
  private yaw = 0;
  private pitch = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private bloom = 0;
  private alive = false;
  /**
   * You asked to join the match (the join screen's button): until then you wait outside it, watching
   * from above, and the server doesn't spawn you. `spawnedOnce`: you have spawned at least once.
   */
  private deployed = false;
  private spawnedOnce = false;
  private hp = MAX_HP;
  private shielded = false;
  private spawnSeq = 0;
  private weaponId: WeaponId = 'rifle';
  /** The primary weapon you carry this life (the server's word at the spawn), and the loadout's for the next one. */
  private primary: PrimaryId = DEFAULT_PRIMARY;
  private loadout: PrimaryId = DEFAULT_PRIMARY;
  // The sniper rifle: the scope wanted (each press of aim steps hip → 4× → 8× → hip) and its zoom;
  // the bolt worked after a shot (when that shot was fired; the case flies out once the bolt is
  // back); a reload asked for meanwhile waits for it. `spentCase`: the last round's case is still
  // in the chamber (from empty there is no bolt cycle: the reload's bolt throws it out)
  private scopeWanted = false;
  private zoomIdx = 0;
  private zoomedAt = -99; // when the wheel last changed the zoom
  private boltAt = -99;
  private boltEjected = true;
  // A bolt or pump put away before it was worked through (a weapon switch, or a grenade taken out):
  // it is worked once that gun is back up, and the gun can't fire until it is. `ejected`: its case
  // is already out
  private unworked: Partial<Record<WeaponId, { ejected: boolean }>> = {};
  private reloadQueued = false;
  private spentCase = false;
  // The scope's sway, and your breath held to still it (seconds of it left; out of breath: gasping)
  private breath = BREATH_HOLD;
  private gasping = false;
  private swayAmp = SWAY;
  private swayYaw = 0;
  private swayPitch = 0;
  /** Your guns' barrel heat (barrelHeat.ts): each cools while put away; the one in hand smokes. */
  private barrels: Record<WeaponId, BarrelHeat> = coldBarrels();
  /** Other soldiers' barrel heat, and the gun they last fired. */
  private remoteBarrels = new Map<string, { heat: BarrelHeat; weapon: WeaponId }>();
  private guns = fullLoadout();
  private switchedAt = -99; // when the current weapon was drawn
  private reloading = false;
  private reloadStart = 0;
  private reloadJob = reloadPlan(WEAPONS.rifle, 1); // the reload in progress: its length and the gun's capacity after it
  private shellsLoaded = 0; // a shell-at-a-time reload: the shells it has put in so far
  private shotAfterReload = false; // ...and fire was pressed to stop it: the shot goes as soon as it ends
  // The grenade: in hand instead of the gun (nadeOut), how many are left, and the throw under way.
  // Fire throws it far, aim lobs it close: pressing draws the pin, letting go throws.
  private nades: number = GRENADE.count;
  private nadeOut = false;
  private nadeStage: GrenadeStage = 'idle';
  private nadeStageAt = 0;
  private nadeStyle: ThrowStyle = 'far';
  private nadeHeld = false; // the throw's button is held
  private nadeArmed = false; // a throw button was pressed: the pin comes out once the grenade is up
  private nadeKey: Action | null = null; // ... which button that is
  private nadeQuick = false; // a quick throw: back to the gun after it
  private nadeReleased = false; // this throw's grenade has left the hand
  private drawTime = WEAPON_SWITCH_TIME; // how long what is in hand takes to come up
  private grenades: Grenades; // grenades in the world
  private shake = 0; // the camera shaking from a blast close by (0-1)
  private nextFireAt = 0;
  private lastShotAt = -1;
  private triggerFresh = true;
  private firedWith: WeaponId | null = null; // the gun that fired during this pull of the trigger (its reset clicks as you let go)
  private adsT = 0; // gameplay blend for spread, speed and recoil
  private sight = { x: 0, v: 0 }; // visual blend shared by the hands and field of view
  private sprinting = false;
  private crouching = false; // crouched right now (what the server uses for the hitbox)
  private crouchT = 0; // gameplay blend for movement, spread and sway
  /** -1 (fully left) .. 1 (fully right): how far you lean now, eased (the server's hitbox uses it too) */
  private lean = 0;
  private leanLast = 0; // the lean key pressed last (-1 left, 1 right): it wins while both are held
  /** 0 .. 1: how far a wall or obstacle in front has pushed the gun back and up (1: fully raised) */
  private wallBlock = 0;
  private actionFor = new Map<string, Action>(); // key or mouse button -> action
  private held = new Set<Action>();
  private toggled = new Set<ToggleAction>(); // sprint / crouch / aim switched on, for those set to toggle
  /** Set by a weapon switch: aiming waits for a new press of the aim key, so the new gun comes up at the hip. */
  private aimNeedsPress = false;
  private locked = false;
  private showScores = false;
  private lookDX = 0;
  private lookDY = 0;
  private motion = new ViewMotion();
  private leanSpring = { x: 0, v: 0 };
  private crouchSpring = { x: 0, v: 0 };
  private deathEye = new THREE.Vector3();
  private deathRoll = 0;
  private airTime = 0;

  // Match state
  private phase: Phase = 'playing';
  private timeLeft = 0;
  private killFeed: KillFeedItem[] = [];
  private uid = 0;
  private hitMarker: HudState['hitMarker'] = null;
  private killPopup: HudState['killPopup'] = null;
  // When the hit marker and kill popup are taken off the screen (their CSS fade-outs last 0.3 s,
  // 0.6 s for a kill, and 1.8 s). Removing them, rather than leaving them faded out, means a
  // browser that replays or skips the fade can't leave them showing.
  private hitMarkerUntil = 0;
  private killPopupUntil = 0;
  // Your rank (progress.ts): XP just earned, shown by the crosshair for XP_POPUP seconds each; a
  // promotion, shown for PROMOTED seconds; and the XP earned this match
  private rank = rankFor(loadProgress().xp);
  private xpPopups: (XpPopup & { time: number })[] = [];
  private promoted: HudState['xp']['promoted'] = null;
  private promotedUntil = 0;
  private matchXp = 0;
  private damageSources: { key: number; from: Vec3; time: number }[] = [];
  private lastDamageAt = -99;
  private deathAt = 0;
  private killedBy: HudState['killedBy'] = null;
  private killerId: string | null = null;
  private matchEnd: { winner: string | null; standings: Standing[]; restartAt: number } | null = null;

  private now = 0;
  private lastFrame = 0;
  private lastInput = 0;
  private lastHud = 0;
  /** The last HUD state sent, as text: an unchanged one isn't sent again (emitHud). */
  private hudSent = '';
  /** The players as last sent to the HUD, and as text: the same array is sent until they change, so the scoreboard needn't redraw. */
  private hudPlayers: HudPlayer[] = [];
  private hudPlayersText = '';
  private loop: FrameLoop;
  private frameStats = new FrameStats();
  private disposed = false;
  private film = new FilmOverlay();
  /** Ambient occlusion, motion blur and bloom (postFx.ts), when any is on in the graphics settings. */
  private post: PostFx | null = null;
  /** Without the post effects: a tiny off-screen picture, bound to compile the world's shaders as the scope's picture draws them (compileShaders). */
  private offscreenProbe: THREE.WebGLRenderTarget | null = null;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private seg = new THREE.Line3();

  constructor(
    private container: HTMLElement,
    private net: Network,
    private myId: string,
    private killLimit: number,
    private opts: EngineOptions,
    private onHud: (h: HudState) => void,
  ) {
    // With the post effects on, the frame is multisampled in their off-screen picture, so the
    // canvas itself needn't be
    const wantPost = opts.graphics.ambientOcclusion || opts.graphics.bloom || opts.graphics.motionBlur;
    this.renderer = new THREE.WebGLRenderer({ antialias: !wantPost, powerPreference: 'high-performance' });
    try {
      // The full-resolution post target multiplies pixel cost. Use a slightly lower cap when those
      // effects are active; the no-post path keeps the sharper cap.
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, wantPost ? 1.25 : 1.5));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = SHADOW_MAP_TYPE; // contact-hardening soft shadows (softShadows.ts)
      useGrade(this.renderer); // filmic tone mapping with a dusty colour grade (grade.ts)
      this.renderer.toneMappingExposure = 1.05;
      this.renderer.autoClear = false;
      this.renderer.domElement.className = 'game-canvas';
      container.appendChild(this.renderer.domElement);

      for (const [action, code] of Object.entries(opts.bindings) as [Action, string][]) {
        if (code) this.actionFor.set(code, action);
      }

      this.loadout = opts.primary ?? DEFAULT_PRIMARY;
      this.camera.rotation.order = 'YXZ';
      this.scene.add(this.camera, this.ownRig);
      const world = buildWorld(this.scene, this.renderer);
      this.camera.layers.enable(FINE_SHADOW_LAYER); // the small things that cast only in the fine shadow map (shadowCascade.ts)
      if (wantPost && postFxSupported(this.renderer)) {
        this.post = new PostFx(this.renderer, this.scene, this.camera, {
          ao: opts.graphics.ambientOcclusion,
          bloom: opts.graphics.bloom,
          motionBlur: opts.graphics.motionBlur,
        });
      }
      this.sky = world.sky;
      this.shadowCascade = world.cascade;
      this.muzzleLight = new MuzzleLight(this.scene);
      this.baseFov = verticalFov(parseFov(opts.fov));
      this.adsFov = zoomedFov(this.baseFov, ADS_ZOOM);
      this.camera.fov = this.baseFov;
      this.weapon = new Weapon(VIEWMODEL_FOV, 1);
      this.weapon.visible = false;
      this.weapon.setEnvironment(world.environment);
      this.effects = new Effects(this.scene);
      this.effects.debris.onImpact = this.onDebrisImpact;
      this.audio = new GameAudio(opts.volume);
      this.audio.occluded = (a, b) => !lineOfSight(a, b, MAP_BOXES);
      this.audio.reflect = (a, b, max) => reflections(a, b, MAP_BOXES, max);
      this.grenades = new Grenades(this.scene);
      this.grenades.onBounce = (b) => this.audio.grenadeBounce(b.pos, b.speed, BOUNCE_SURFACE[b.kind]);
      this.resize();
      // Compile every shader now, while the match loads. three.js compiles a material the first time
      // it is drawn, so a wall first coming into view, the first shot, the first blood or switching
      // to the pistol each stalled a frame mid-match (up to ~20 ms here, longer where shaders compile
      // slowly, as on Windows). This covers hidden objects and the pooled soldiers too.
      // Shadow shaders aren't covered: a first, dark flash over the whole map does those.
      // They're compiled for the picture the frame is really drawn into (compileShaders).
      this.compileShaders(this.scene);
      this.warmUpSoldiers();
      // The first-person view is drawn once instead (clipped to nothing), as it's seen: compiled
      // while hidden (until you spawn), its shaders lacked the gun's flash light, and your first shot
      // compiled the flame again (9-14 ms here). It also makes the sniper scope's picture, so the
      // first look through it doesn't stall either.
      this.renderer.setRenderTarget(this.post?.target ?? null);
      this.weapon.warmUp(this.renderer);
      this.renderer.setRenderTarget(null);
      this.post?.warmUp(); // the post effects' own passes (the scope blur's too), drawn once
      this.muzzleLight.warmUp(this.camera.position, 400);

      document.addEventListener('visibilitychange', this.resetFrames);
      document.addEventListener('keydown', this.onKeyDown);
      document.addEventListener('keyup', this.onKeyUp);
      document.addEventListener('mousemove', this.onMouseMove);
      document.addEventListener('mousedown', this.onMouseDown);
      document.addEventListener('mouseup', this.onMouseUp);
      document.addEventListener('pointerlockchange', this.onLockChange);
      document.addEventListener('contextmenu', this.onContextMenu);
      document.addEventListener('wheel', this.onWheel, { passive: false });
      window.addEventListener('resize', this.onResize);
      window.addEventListener('blur', this.onBlur);

      net.setHandler((m) => this.onMessage(m));
      this.lastFrame = performance.now() / 1000;
      this.loop = new FrameLoop(this.frame, opts.graphics.vsync, this.renderer.getContext() as WebGL2RenderingContext);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Called from a click: grabs the mouse and unlocks audio (not on the join screen: only its button joins). */
  lock() {
    this.audio.resume();
    if (this.locked || !this.deployed) return;
    try {
      const r: Promise<void> | undefined = this.renderer.domElement.requestPointerLock();
      r?.catch(() => {});
    } catch {
      /* browser refused (e.g. clicked too soon after Esc) */
    }
  }

  /**
   * A new loadout (the join screen, the pause screen): its primary weapon comes with your next
   * spawn. Before you have spawned (on the join screen) that is the one you deploy with.
   */
  setLoadout(primary: PrimaryId) {
    this.loadout = primary;
    this.net.send({ t: 'loadout', primary });
    this.emitHud();
  }

  /** The join screen's button: into the match. The server spawns you on its next tick; the mouse is grabbed now (it needs this click). */
  deploy() {
    if (this.deployed) return;
    this.deployed = true;
    this.net.send({ t: 'deploy' });
    this.lock();
    this.emitHud();
  }

  private resetFrames = () => this.frameStats.reset();

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loop?.stop();
    document.removeEventListener('visibilitychange', this.resetFrames);
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.onBlur);
    this.net.setHandler(null);
    if (document.pointerLockElement) document.exitPointerLock();
    this.audio?.close();
    for (const soldier of this.soldiers.values()) soldier.dispose();
    this.soldiers.clear();
    for (const soldier of this.spareSoldiers) soldier.dispose();
    this.spareSoldiers.length = 0;
    this.ownBody?.dispose();
    this.weapon?.dispose();
    releaseScene(this.scene);
    clearOffscreenMarks();
    this.film.dispose();
    this.post?.dispose();
    this.offscreenProbe?.dispose();
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ---- Input ------------------------------------------------------------------
  private onKeyDown = (e: KeyboardEvent) => {
    const action = this.actionFor.get(e.code);
    if (action === 'scoreboard') {
      // The scoreboard also works on the pause screen
      e.preventDefault();
      this.press(action, e.repeat);
      return;
    }
    if (!this.locked) return;
    // Keep the page from scrolling or moving focus while playing
    if (action || e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    if (action) this.press(action, e.repeat);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const action = this.actionFor.get(e.code);
    if (action) this.release(action);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.locked) return;
    const dx = clamp(e.movementX, -250, 250);
    const dy = clamp(e.movementY, -250, 250);
    // Hip-fire turning speed doesn't depend on the FOV setting; aiming down sights slows it
    // down as much as the view zooms in
    // ...and looking through the sniper's scope, as much as it magnifies
    const zoom = 1 + (SCOPE_ZOOMS[this.zoomIdx] - 1) * this.weapon.scoped;
    const sens = (MOUSE_BASE * this.opts.sensitivity * (this.camera.fov / this.baseFov)) / zoom;
    this.yaw -= dx * sens;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.pitch = clamp(this.pitch - dy * sens, -1.45, 1.45);
    this.lookDX += dx;
    this.lookDY += dy;
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.locked) return;
    const action = this.actionFor.get(mouseCode(e.button));
    if (!action) return;
    e.preventDefault(); // e.g. the back/forward buttons would otherwise navigate away
    this.press(action, false);
  };

  private onMouseUp = (e: MouseEvent) => {
    const action = this.actionFor.get(mouseCode(e.button));
    if (!action) return;
    if (this.locked) e.preventDefault();
    this.release(action);
  };

  private press(action: Action, repeat: boolean) {
    if (repeat) return; // held keys auto-repeat
    this.held.add(action);
    // With a grenade in hand, fire throws it far and aim lobs it close (letting go throws)
    if (this.nadeOut && (action === 'fire' || action === 'aim')) {
      this.holdThrow(action, action === 'fire' ? 'far' : 'near');
      return;
    }
    // The sniper rifle's aim button goes up to the scope and back down, whatever the aim setting
    // (the mouse wheel changes the zoom, onWheel); the sprint key holds your breath while you look
    // through the scope (it doesn't toggle a sprint)
    if (action === 'aim' && this.weaponId === 'sniper') {
      this.toggleScope();
      return;
    }
    if (action === 'sprint' && this.weaponId === 'sniper' && this.adsHeld) return;
    if (isToggleAction(action) && this.opts.toggles[action] && !this.toggled.delete(action)) this.toggled.add(action);
    switch (action) {
      case 'aim':
        this.aimNeedsPress = false; // a new press aims again, even during the switch (it waits it out)
        break;
      case 'fire':
        this.triggerFresh = true; // a new press is a new trigger pull, even if we missed the last release
        this.firedWith = null;
        break;
      case 'leanLeft':
        this.leanLast = -1;
        break;
      case 'leanRight':
        this.leanLast = 1;
        break;
      case 'reload':
        this.startReload();
        break;
      case 'rifle': // the primary weapon's key (its id predates the loadout)
        this.switchWeapon(this.primary);
        break;
      case 'pistol':
        this.switchWeapon('pistol');
        break;
      case 'switchWeapon':
        // From the grenade, back to the gun you had
        this.switchWeapon(this.nadeOut ? this.weaponId : this.weaponId === this.primary ? 'pistol' : this.primary);
        break;
      case 'grenade':
        this.selectGrenade(false);
        break;
      case 'throwGrenade':
        // Out, pin drawn while held, thrown far when let go, then back to the gun
        if (!this.nadeOut) this.selectGrenade(true);
        if (this.nadeOut) this.holdThrow(action, 'far');
        break;
      case 'scoreboard':
        this.showScores = true;
        this.emitHud();
        break;
    }
  }

  private release(action: Action) {
    this.held.delete(action);
    if (action === this.nadeKey) {
      this.nadeHeld = false;
      this.nadeKey = null;
    }
    if (action === 'fire') {
      this.triggerFresh = true;
      // Let go after firing, the trigger resets with a click (not after a dry fire, nor once the gun is put away)
      if (this.firedWith && this.firedWith === this.weaponId && this.alive && !this.switching && !this.nadeOut) this.audio.triggerReset(this.firedWith);
      this.firedWith = null;
    } else if (action === 'scoreboard' && this.showScores) {
      this.showScores = false;
      this.emitHud();
    }
  }

  private get fireHeld() {
    return this.held.has('fire');
  }
  /** Aiming down sights is wanted (it still waits out sprinting, reloads and weapon switches). */
  private get adsHeld() {
    if (this.weaponId === 'sniper') return !this.aimNeedsPress && this.scopeWanted;
    return !this.aimNeedsPress && this.isOn('aim');
  }

  /** The sniper rifle's aim button: up to the scope (at the zoom last picked this life), or back down to the hip. */
  private toggleScope() {
    if (this.aimNeedsPress) {
      this.aimNeedsPress = false; // a new press after a switch: up to the scope
      this.scopeWanted = false;
    }
    this.scopeWanted = !this.scopeWanted;
    if (this.alive) this.audio.scopeClick();
    this.emitHud();
  }

  /** The mouse wheel while looking through the sniper rifle's scope: up zooms in (to 8×), down zooms out (to 4×). */
  private onWheel = (e: WheelEvent) => {
    if (!this.locked || !this.alive || this.weaponId !== 'sniper' || !this.adsHeld) return;
    e.preventDefault();
    if (e.deltaY === 0 || this.now - this.zoomedAt < WHEEL_STEP) return;
    const idx = Math.min(SCOPE_ZOOMS.length - 1, Math.max(0, this.zoomIdx + (e.deltaY < 0 ? 1 : -1)));
    if (idx === this.zoomIdx) return;
    this.zoomIdx = idx;
    this.zoomedAt = this.now;
    this.audio.scopeClick();
    this.emitHud();
  };

  /** The action worked by hand after a shot: the sniper rifle's bolt, or the shotgun's pump (its delay after the shot, its length, and where the case comes out). */
  private get handAction() {
    return this.weaponId === 'shotgun' ? SHOTGUN.action : { delay: BOLT_DELAY, time: BOLT_TIME, eject: BOLT_EJECT };
  }
  /** The sniper rifle's bolt (or the shotgun's pump) is being worked: how far through (0..1), else null. */
  private get boltProgress(): number | null {
    const a = this.handAction;
    const u = (this.now - this.boltAt - a.delay) / a.time;
    return u >= 0 && u <= 1 ? u : null;
  }
  /** From the shot until the bolt is closed again (or the pump pushed home). */
  private get boltCycling() {
    const a = this.handAction;
    return this.now - this.boltAt < a.delay + a.time;
  }
  /** Sprint, crouch or aim is on: its key is held, or it was toggled on. */
  private isOn(a: ToggleAction) {
    return this.opts.toggles[a] ? this.toggled.has(a) : this.held.has(a);
  }
  /** Eye height above the feet, lowered smoothly while crouching. */
  private get eye() {
    return lerp(EYE_HEIGHT, CROUCH_EYE_HEIGHT, this.crouchSpring.x);
  }
  /** The view's yaw, recoil included: what the server is sent, and what a lean goes sideways from. */
  private get viewYaw() {
    return this.yaw + this.recoilYaw;
  }
  /** Where your eyes are (without the view bob): out to the side, and a little lower, when leaning. */
  private eyePos(): Vec3 {
    const p = this.body.pos;
    const [rx, rz] = rightOf(this.viewYaw);
    const side = this.lean * LEAN_OFFSET;
    return [p[0] + rx * side, p[1] + this.eye - LEAN_DROP * this.lean * this.lean, p[2] + rz * side];
  }
  /** The gun is raised against a wall: it can't fire or aim. */
  private get wallBlocked() {
    return this.wallBlock >= WALL_BLOCKED;
  }

  private onLockChange = () => {
    this.locked = document.pointerLockElement === this.renderer.domElement;
    if (!this.locked) this.onBlur();
    this.emitHud();
  };

  private onBlur = () => {
    this.held.clear();
    // The scoreboard key's keyup goes to the other window, so close the scoreboard here
    if (this.showScores) {
      this.showScores = false;
      this.emitHud();
    }
  };

  private onContextMenu = (e: Event) => e.preventDefault();
  private onResize = () => this.resize();

  private resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    const px = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post?.setSize(px.x, px.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.weapon.setFov(lerp(VIEWMODEL_FOV, VIEWMODEL_ADS_FOV, this.sight.x), w / h);
    this.updatePointScale();
  }

  private updatePointScale() {
    const h = this.renderer.domElement.height; // device pixels
    this.effects.setPointScale(h / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
  }

  // ---- Main loop ----------------------------------------------------------------
  private frame = () => {
    if (this.disposed) return;
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0, now - this.lastFrame));
    this.lastFrame = now;
    this.now = now;
    if (!document.hidden && (this.opts.graphics.showFps || this.opts.graphics.showFrameTime)) this.frameStats.frame(now);

    this.updateMovement(dt);
    this.updateLean(dt);
    this.updateOwnBody(dt);
    const gunUp = this.motion.sprint < SPRINT_FIRE_READY;
    const b = this.body;
    this.motion.step(dt, {
      ads: this.sight.x,
      speed: Math.hypot(b.vel[0], b.vel[2]),
      onGround: b.onGround,
      stridePhase: this.ownBody?.stridePhase,
      sprinting: this.sprinting,
      lookDX: this.lookDX,
      lookDY: this.lookDY,
    });
    // Camera before gun: shots read the camera to place the muzzle, so it must already
    // be at this frame's position (otherwise tracers start where the gun was last frame)
    this.updateCamera(dt);
    this.updateListener();
    this.audio.updateAmbience(this.deployed && this.phase === 'playing' && !document.hidden);
    this.updateWallBlock(dt);
    this.weapon.prepareDraw(this.weaponId, (now - this.switchedAt) / this.drawTime);
    this.updateGun(dt, gunUp);
    this.updateZoom();
    this.grenades.update(dt);
    this.updateGrenade();
    this.viewTime = this.clock.ready ? this.clock.renderTime(now) : null;
    for (const s of this.soldiers.values()) {
      s.renderTime = this.viewTime;
      s.update(dt);
      if (s.footfall) this.audio.footstep(surfaceAt(s.position, [0, 1, 0]), s.footfall, s.position);
    }
    this.effects.update(dt);
    this.muzzleLight.update(dt, this.camera.position);
    this.weapon.update(dt, {
      ads: this.sight.x,
      motion: this.motion,
      reload: this.reloading && !this.nadeOut ? (now - this.reloadStart) / this.reloadJob.time : null,
      reloadEmpty: this.reloading && !this.reloadJob.tactical,
      reloadTime: this.reloadJob.time,
      empty: this.gun.ammo === 0,
      draw: (now - this.switchedAt) / this.drawTime,
      grenade: this.nadeOut ? { stage: this.nadeStage, t: this.nadeProgress, style: this.nadeStyle } : null,
      wall: this.wallBlock,
      lean: this.lean,
      bolt: this.weaponId === 'sniper' && !this.nadeOut ? this.boltProgress : null,
      pump: this.weaponId === 'shotgun' && !this.nadeOut ? this.boltProgress : null,
      shells: this.reloading && this.reloadJob.shells > 0 && this.stats.shells ? { ...this.stats.shells, count: this.reloadJob.shells } : null,
    });
    this.lookDX = this.lookDY = 0;
    this.updateBarrelSmoke(dt);
    // Use the higher-detail view for the scope, which shares the world's shadows.
    const magnification = this.alive && this.weapon.scoped > 0 ? SCOPE_ZOOMS[this.zoomIdx] :
      Math.tan(this.baseFov * Math.PI / 360) / Math.tan(this.camera.fov * Math.PI / 360);
    for (const s of this.soldiers.values()) s.viewFrom(this.camera.position, magnification);
    const dropped = this.weapon.takeMagDrop();
    if (dropped) this.dropMagazine(dropped);
    if (this.alive) this.updateSunlight(dt);

    const inputInterval = 1 / INPUT_RATE;
    if (this.alive && this.phase === 'playing' && now - this.lastInput >= inputInterval) {
      // Step the schedule instead of resetting it to `now`: with normal frame jitter a reset
      // made 60 Hz screens send only ~20-25 times a second. Re-sync if we fell far behind.
      this.lastInput = now - this.lastInput > 2 * inputInterval ? now : this.lastInput + inputInterval;
      this.net.send({
        t: 'input',
        pos: [b.pos[0], b.pos[1], b.pos[2]],
        yaw: this.viewYaw,
        pitch: this.pitch + this.recoilPitch,
        crouch: this.crouching,
        lean: Math.round(this.lean * 1000) / 1000,
        ...(this.weapon.scoped > 0.5 ? { scoped: true } : {}),
        seq: this.spawnSeq,
      });
    }
    if (now - this.lastHud > 0.05) this.emitHud();

    this.sky.position.copy(this.camera.position);
    tickSky(this.sky, now); // the clouds drift
    this.shadowCascade?.update(this.camera);
    const post = this.post;
    // The sniper scope's magnified picture, for its lens (Weapon.renderScope), before the frame
    const scoped = this.alive && this.weapon.scoped > 0;
    if (scoped) this.weapon.renderScope(this.renderer, this.scene, this.camera, this.baseFov, SCOPE_ZOOMS[this.zoomIdx]);
    if (post) post.begin(); // into the off-screen picture (postFx.ts)
    else this.renderer.clear();
    // The scope's picture has just drawn the sun's shadow maps, from the same place (the fine
    // cascade was moved first): the frame uses them as they are instead of drawing them again
    if (scoped) this.renderer.shadowMap.autoUpdate = false;
    this.renderer.render(this.scene, this.camera);
    this.renderer.shadowMap.autoUpdate = true; // the gun's own light draws its map
    post?.applyAo(); // the world's creases, before the gun and hands
    post?.applyMotionBlur(dt); // the world smeared by the camera's motion, before the gun and hands
    if (this.alive && this.weapon.scoped > 0) post?.blurWorld(this.weapon.scoped); // the world round the scope, out of focus
    if (this.alive) {
      this.renderer.clearDepth();
      this.renderer.render(this.weapon.scene, this.weapon.camera);
    }
    if (post) post.end(); // bloom, tone mapping, grain and vignette onto the screen
    else this.film.render(this.renderer, this.renderer.domElement.width, this.renderer.domElement.height); // grain and vignette over it all
  };

  /** Compile each look, including hidden weapons and effects, and pool the ready rigs. */
  private warmUpSoldiers() {
    const group = new THREE.Group();
    const samples = sampleLooks().map((name) => new Soldier(name, 0xffffff));
    for (const s of samples) group.add(s.root);
    const hidden: THREE.Object3D[] = [];
    group.traverse((object) => {
      if (!object.visible) hidden.push(object);
      object.visible = true;
    });
    this.scene.add(group);
    this.compileShaders(group, this.scene);
    this.scene.remove(group);
    for (const object of hidden) object.visible = false;
    // Their shared textures to the graphics card now too, else the first soldier drawn sends them all
    // (the face's, the cloth's, the rifle's): these, and the face's own that only its shader reads
    const shared = new Set<THREE.Texture>();
    const keep = (t: unknown) => {
      if (t instanceof THREE.Texture && t.userData.shared) shared.add(t);
    };
    group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.bumpMap, m.alphaMap]) keep(t);
    });
    const face = faceTextures();
    for (const t of [face.tint, face.surface, face.pores, face.strands, face.lashes, face.brows, ...face.hair, ...face.eyes]) keep(t);
    for (const t of shared) this.renderer.initTexture(t);
    group.clear();
    this.spareSoldiers.push(...samples);
  }

  /**
   * Compiles the shaders of `root` (in `scene`, for its lights) now instead of when first drawn.
   * three.js builds a different shader for a picture drawn off screen (linear colour, no tone
   * mapping) than for the screen, so they're compiled for where the frame is really drawn: the
   * post effects' picture when they're on, else the screen, and then also off screen, as the
   * sniper scope's picture draws the world.
   */
  private compileShaders(root: THREE.Object3D, scene?: THREE.Scene) {
    const r = this.renderer;
    const was = r.getRenderTarget();
    r.setRenderTarget(this.post?.target ?? null);
    r.compile(root, this.camera, scene);
    if (!this.post) {
      this.offscreenProbe ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
      r.setRenderTarget(this.offscreenProbe);
      r.compile(root, this.camera, scene);
    }
    r.setRenderTarget(was);
  }

  /**
   * Shade on the first-person gun and hands. They are drawn in their own scene, so the world's
   * shadows can't fall on them: test points on them against the level for sunlight instead, and
   * light them to match. Eased, so walking into a shadow darkens them quickly but not abruptly.
   */
  private updateSunlight(dt: number) {
    this.camera.updateMatrixWorld();
    const target = sunVisibility(this.weapon.getSunProbes(this.camera));
    this.sunlight += (target - this.sunlight) * (1 - Math.exp(-dt * 12));
    this.weapon.setSunlight(this.sunlight, SUN_DIR, this.camera);
  }

  /** Your ears follow the camera: where sounds are heard from (Audio.ts). */
  private updateListener() {
    const c = this.camera;
    c.updateMatrixWorld();
    const f = this.tmp.set(0, 0, -1).applyQuaternion(c.quaternion);
    const up = this.tmp2.set(0, 1, 0).applyQuaternion(c.quaternion);
    this.audio.setListener([c.position.x, c.position.y, c.position.z], [f.x, f.y, f.z], [up.x, up.y, up.z]);
  }

  /** Your own body: where you are, facing where you look, a little behind the camera (OWN_BODY_BACK). */
  private updateOwnBody(dt: number) {
    if (!this.ownBody) return;
    const yaw = this.yaw + this.recoilYaw;
    const pitch = this.pitch + this.recoilPitch;
    // The rig, not the body, is moved back, so looking down doesn't read as walking backwards
    const back = OWN_BODY_BACK + OWN_BODY_TIP * Math.sin(Math.max(0, -pitch));
    this.ownRig.position.set(Math.sin(yaw) * back, 0, Math.cos(yaw) * back);
    this.ownBody.follow(dt, this.alive, this.body.pos, yaw, pitch, this.crouching, this.lean, this.body.onGround);
    if (this.alive && this.ownBody.footfall) this.audio.footstep(surfaceAt(this.body.pos, [0, 1, 0]), this.ownBody.footfall);
  }

  /**
   * Leaning: while a lean key is held (the last one pressed, if both are), the view eases out to
   * that side from the hips, LEAN_OFFSET at most, tilting a little (updateCamera). It goes no
   * further than a wall beside you allows (leanLimit, as the server checks too), so a lean can't
   * see through one. Sprinting, pausing and dying end it.
   */
  private updateLean(dt: number) {
    const left = this.held.has('leanLeft');
    const right = this.held.has('leanRight');
    let want = left && right ? this.leanLast : left ? -1 : right ? 1 : 0;
    if (!this.alive || this.phase !== 'playing' || !this.locked || this.sprinting) want = 0;
    if (!this.alive) {
      this.lean = this.leanSpring.x = this.leanSpring.v = 0;
      return;
    }
    const yaw = this.viewYaw;
    if (want !== 0) want *= leanLimit(this.body.pos, this.crouching, yaw, want, MAP_BOXES);
    spring(this.leanSpring, want, LEAN_TIME * 0.29, dt);
    this.lean = this.leanSpring.x;
    if (Math.abs(this.lean) < 1e-3 && want === 0) this.lean = 0;
    // Turning or moving towards a wall while leaning: the lean gives way at once
    if (this.lean !== 0) {
      const limit = leanLimit(this.body.pos, this.crouching, yaw, this.lean, MAP_BOXES);
      this.lean = Math.sign(this.lean) * Math.min(Math.abs(this.lean), limit);
    }
    if (this.lean !== this.leanSpring.x) {
      this.leanSpring.x = this.lean;
      this.leanSpring.v = 0;
    }
  }

  /**
   * Anti-clipping: how far a wall or obstacle in front of you pushes the gun back and up. Rays go
   * from your eyes along your aim, and from where the barrel is at the hip, against the level
   * (not other players: point-blank fights still work). The closer the wall, the further the gun
   * comes back (Weapon.update); fully raised (WALL_BLOCKED), it can't fire or aim until you step
   * back, or lean out past the wall's edge.
   */
  private updateWallBlock(dt: number) {
    let target = 0;
    if (this.alive) {
      const { reach, raised } = WALL_REACH[this.weaponId];
      const dir = dirFromYawPitch(this.viewYaw, this.pitch + this.recoilPitch);
      const eye = this.eyePos();
      // The barrel at the hip is low and to the right of the eyes; aimed, it is in front of them
      const hip = 1 - this.adsT;
      const [rx, rz] = rightOf(this.viewYaw);
      const barrel: Vec3 = [eye[0] + rx * 0.16 * hip, eye[1] - 0.14 * hip, eye[2] + rz * 0.16 * hip];
      let near = reach;
      for (const o of [eye, barrel]) near = Math.min(near, raycastWorld(o, dir, reach, MAP_BOXES)?.t ?? reach);
      target = clamp((reach - near) / (reach - raised), 0, 1);
    }
    this.wallBlock += (target - this.wallBlock) * (1 - Math.exp(-dt * 12));
    if (!this.alive || (target === 0 && this.wallBlock < 1e-3)) this.wallBlock = target;
  }

  private updateMovement(dt: number) {
    const b = this.body;
    const canMove = this.alive && this.phase === 'playing' && this.locked;
    let f = 0;
    let s = 0;
    if (canMove) {
      if (this.held.has('forward')) f += 1;
      if (this.held.has('back')) f -= 1;
      if (this.held.has('right')) s += 1;
      if (this.held.has('left')) s -= 1;
    }
    // A held crouch ends on the pause screen (its key is let go); a toggled one stays until pressed again
    this.crouching =
      this.alive && this.phase === 'playing' && (this.locked || this.opts.toggles.crouch) && this.isOn('crouch');
    if (this.alive) {
      spring(this.crouchSpring, this.crouching ? 1 : 0, 0.06, dt);
      this.crouchT += ((this.crouching ? 1 : 0) - this.crouchT) * (1 - Math.exp(-dt * 14));
    }
    const wasSprinting = this.sprinting;
    this.sprinting = canMove && f > 0 && this.isOn('sprint') && !this.adsHeld && !this.fireHeld && !this.crouching;
    // A toggled sprint ends with the sprint itself (stopping, aiming, firing, crouching, pausing, dying),
    // so the next sprint needs a new press. A press while standing still waits until you move forward.
    if (wasSprinting && !this.sprinting) this.toggled.delete('sprint');
    const speed =
      this.crouchT > 0.5 ? CROUCH_SPEED : this.adsT > 0.5 ? ADS_SPEED : this.sprinting ? SPRINT_SPEED : WALK_SPEED;

    let wx = -Math.sin(this.yaw) * f + Math.cos(this.yaw) * s;
    let wz = -Math.cos(this.yaw) * f - Math.sin(this.yaw) * s;
    const len = Math.hypot(wx, wz);
    if (len > 0) {
      wx = (wx / len) * speed;
      wz = (wz / len) * speed;
    }
    const k = 1 - Math.exp(-dt * (b.onGround ? 14 : 2.5));
    b.vel[0] += (wx - b.vel[0]) * k;
    b.vel[2] += (wz - b.vel[2]) * k;
    if (canMove && this.held.has('jump') && b.onGround) {
      b.vel[1] = JUMP_SPEED;
      b.onGround = false;
    }
    if (!this.alive) return;

    stepBody(b, dt, MAP_BOXES);

    if (!b.onGround) this.airTime += dt;
    else {
      if (this.airTime > 0.3) this.audio.jumpLand(surfaceAt(b.pos, [0, 1, 0]));
      this.airTime = 0;
    }
  }

  private get stats() {
    return WEAPONS[this.weaponId];
  }
  private get gun() {
    return this.guns[this.weaponId];
  }
  /** True while the weapon is still being raised after a switch. */
  private get switching() {
    return this.now - this.switchedAt < WEAPON_SWITCH_TIME;
  }

  private switchWeapon(id: WeaponId) {
    if (!this.alive) return;
    if (this.nadeOut) {
      if (this.nadeStage !== 'idle') return; // the pin is out: the grenade has to be thrown
      this.nadeOut = false;
    } else if (id === this.weaponId) return;
    const cycling = this.boltCycling;
    this.putActionAway();
    this.weaponId = id;
    if (this.reloading || cycling) {
      this.reloading = false; // putting a gun away cancels its reload (and stops its bolt or pump: putActionAway)
      this.audio.cancelReload();
    }
    this.reloadQueued = false;
    this.scopeWanted = false;
    this.switchedAt = this.now;
    this.drawTime = WEAPON_SWITCH_TIME;
    this.takeActionUp();
    // The aim ends with the gun that was aimed: the new gun comes up at the hip. A held aim key
    // needs a new press, and a toggled aim is switched off.
    this.toggled.delete('aim');
    this.aimNeedsPress = true;
    this.weapon.holster();
    this.audio.weaponSwitch();
    this.emitHud();
  }

  /** Takes a grenade in hand. `quick`: a quick throw, up faster and back to the gun after. */
  private selectGrenade(quick: boolean) {
    if (!this.alive || this.phase !== 'playing' || this.nadeOut || this.nades <= 0) return;
    if (this.reloading || this.boltCycling) {
      this.reloading = false; // putting the gun away cancels its reload (and stops its bolt or pump)
      this.audio.cancelReload();
    }
    this.putActionAway();
    this.reloadQueued = false;
    this.weapon.holster();
    this.nadeOut = true;
    this.nadeQuick = quick;
    this.setNadeStage('idle');
    this.nadeHeld = false;
    this.nadeKey = null;
    this.switchedAt = this.now;
    this.drawTime = quick ? QUICK_DRAW : WEAPON_SWITCH_TIME;
    // As with a weapon switch, the aim ends: the gun that comes back after comes up at the hip
    this.toggled.delete('aim');
    this.aimNeedsPress = true;
    this.audio.weaponSwitch(true);
    this.emitHud();
  }

  /** The gun comes back up after the grenade. */
  private putGrenadeAway() {
    this.nadeOut = false;
    this.setNadeStage('idle');
    this.nadeHeld = false;
    this.nadeKey = null;
    this.switchedAt = this.now;
    this.drawTime = WEAPON_SWITCH_TIME;
    this.takeActionUp();
    this.audio.weaponSwitch();
    this.emitHud();
  }

  /** The gun is put away: a bolt or pump not yet worked through is left to be worked when it comes back (unworked). */
  private putActionAway() {
    if ((this.weaponId === 'sniper' || this.weaponId === 'shotgun') && this.boltCycling) this.unworked[this.weaponId] = { ejected: this.boltEjected };
    this.boltAt = -99;
  }

  /**
   * The gun comes up (switchedAt, over drawTime): a bolt or pump it was put away with is worked
   * from the start once it is up, throwing the case out if it is still in, and it can't fire until
   * that is done. So a switch never skips the bolt or the pump.
   */
  private takeActionUp() {
    const left = this.unworked[this.weaponId];
    if (!left) return;
    delete this.unworked[this.weaponId];
    const a = this.handAction;
    const up = this.switchedAt + this.drawTime;
    this.boltAt = up - a.delay;
    this.boltEjected = left.ejected;
    const delay = Math.max(0, up - this.now);
    if (this.weaponId === 'shotgun') this.audio.pump(a.time, delay);
    else this.audio.boltCycle(a.time, delay);
  }

  private setNadeStage(stage: GrenadeStage) {
    this.nadeStage = stage;
    this.nadeStageAt = this.now;
    this.nadeArmed = false;
  }

  /**
   * How far through its stage the grenade throw is (0-1; the pin and the throw are timed, and held
   * ready the hands settle into the throw's stance over READY_TIME, then stay there).
   */
  private get nadeProgress() {
    const age = this.now - this.nadeStageAt;
    switch (this.nadeStage) {
      case 'pin':
        return age / GRENADE.pinTime;
      case 'ready':
        return Math.min(1, age / READY_TIME);
      case 'throw':
        return age / GRENADE.throwTime;
      default:
        return 0;
    }
  }

  /**
   * A throw button pressed with the grenade in hand (`style`: far for fire, near for aim). The pin
   * is drawn once the grenade is up, even if the button was only tapped, and letting go throws.
   * Once a throw is under way, the other button does nothing; pressing the same one again (after a
   * pause, say) takes up the throw.
   */
  private holdThrow(key: Action, style: ThrowStyle) {
    if (this.nadeStage === 'throw') return;
    if (this.nadeStage === 'idle' && !this.nadeArmed) {
      this.nadeStyle = style;
      this.nadeArmed = true;
    } else if (style !== this.nadeStyle) return;
    this.nadeHeld = true;
    this.nadeKey = key;
  }

  /** The grenade in hand: the pin drawn, held ready, the throw, then the next grenade or back to the gun. */
  private updateGrenade() {
    if (!this.nadeOut) return;
    const now = this.now;
    const age = now - this.nadeStageAt;
    const canAct = this.alive && this.phase === 'playing' && this.locked;
    switch (this.nadeStage) {
      case 'idle':
        if (this.nadeArmed && canAct && now - this.switchedAt >= this.drawTime) {
          this.setNadeStage('pin');
          this.audio.pinPull(GRENADE.pinTime * PIN_PULL_FROM); // as the left hand draws it
        }
        break;
      case 'pin':
        if (age >= GRENADE.pinTime) this.setNadeStage('ready');
        break;
      case 'ready':
        if (!this.nadeHeld && canAct) {
          this.setNadeStage('throw');
          this.nadeReleased = false;
          this.audio.throwSwish(this.nadeStyle);
        }
        break;
      case 'throw':
        if (!this.nadeReleased && age >= GRENADE.throwTime * GRENADE.releaseAt) {
          this.nadeReleased = true;
          this.throwGrenade();
        }
        if (age >= GRENADE.throwTime) {
          if (this.nades > 0 && !this.nadeQuick) {
            // The next grenade comes up
            this.setNadeStage('idle');
            this.switchedAt = now;
            this.drawTime = WEAPON_SWITCH_TIME;
            this.audio.weaponSwitch(true);
          } else this.putGrenadeAway();
        }
        break;
    }
  }

  /**
   * The grenade leaves the hand: the server is told, and it is shown flying at once from the same
   * numbers the server will use (shared/grenade.ts). Its lever springs off.
   */
  private throwGrenade() {
    this.camera.updateMatrixWorld();
    const { pos: hand, quat } = this.weapon.grenadeRelease(this.camera, this.nadeStyle);
    const origin: Vec3 = [hand.x, hand.y, hand.z];
    const dir = dirFromYawPitch(this.viewYaw, this.pitch + this.recoilPitch);
    const carry = keepCarry(this.body.vel);
    const style = this.nadeStyle;
    this.net.send({ t: 'throw', style, origin, dir, carry, seq: this.spawnSeq });
    this.nades--;
    const eye = this.eyePos();
    const fromHand = Math.hypot(origin[0] - eye[0], origin[1] - eye[1], origin[2] - eye[2]) < 1;
    const start = throwOrigin(eye, fromHand ? origin : eye, MAP_BOXES).map(round3) as Vec3;
    const vel = throwVelocity(style, dir, carry).map(round3) as Vec3;
    this.grenades.predict(this.myId, start, vel, quat);
    this.flySpoon(start, vel);
    this.audio.spoonRelease(null);
    this.emitHud();
  }

  /** A thrown grenade's lever flying off, from `at`; the grenade is going at `vel`. */
  private flySpoon(at: Vec3, vel: Vec3) {
    const v = new THREE.Vector3(vel[0] * 0.35 + (Math.random() - 0.5) * 2, vel[1] * 0.35 + 2 + Math.random() * 1.5, vel[2] * 0.35 + (Math.random() - 0.5) * 2);
    const spin = new THREE.Vector3((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40);
    this.effects.debris.spawn('spoon', new THREE.Vector3(...at), v, new THREE.Quaternion().random(), spin);
  }

  private updateGun(dt: number, gunUp: boolean) {
    const now = this.now;
    const w = this.stats;
    const gun = this.gun;
    if (this.reloading && this.reloadJob.shells > 0 && w.shells) {
      // A shell at a time (shellStages): each counts once it clicks into the tube, and from empty the
      // first once the pump has chambered it (shellsLoaded). Firing stops the reload after the shell
      // in hand (from empty, not before the first is chambered).
      const t = now - this.reloadStart;
      const steps = shellStages(w.shells, this.reloadJob.shells, this.reloadJob.tactical);
      const shells = steps.filter((s) => s.stage === 'shell');
      if (this.fireHeld && this.triggerFresh) {
        this.stopShells(Math.max(1, shells.filter((s) => t >= s.start).length));
        this.shotAfterReload = true; // (a click: kept, even if let go before the reload ends)
      }
      const due = shellsLoaded(steps, t, SHELL_SEATED);
      while (this.shellsLoaded < due && gun.reserve > 0) {
        gun.ammo++;
        gun.reserve--;
        this.shellsLoaded++;
      }
      if (t >= this.reloadJob.time) this.reloading = false;
    } else if (this.reloading && now - this.reloadStart >= this.reloadJob.time) {
      const take = Math.min(this.reloadJob.capacity - gun.ammo, gun.reserve);
      gun.ammo += take;
      gun.reserve -= take;
      this.reloading = false;
    }
    if (this.weaponId === 'shotgun') {
      // The pump drawn back throws the spent hull out; a reload asked for meanwhile starts once it is home
      const u = this.boltProgress;
      if (!this.boltEjected && u !== null && u >= SHOTGUN.action.eject) {
        this.boltEjected = true;
        this.ejectCasing();
      }
      if (this.reloadQueued && !this.boltCycling) {
        this.reloadQueued = false;
        this.startReload();
      }
    }
    if (this.weaponId === 'sniper') {
      // The bolt drawn back throws the spent case out: after a shot, or in a reload from empty
      // (the last round's case stayed in the chamber)
      const u = this.boltProgress;
      if (!this.boltEjected && u !== null && u >= BOLT_EJECT) {
        this.boltEjected = true;
        this.ejectCasing();
      }
      const r = this.reloading && !this.reloadJob.tactical ? (now - this.reloadStart) / this.reloadJob.time : null;
      if (this.spentCase && r !== null && r >= RELOAD_BOLT[0] + BOLT_EJECT * (RELOAD_BOLT[1] - RELOAD_BOLT[0])) {
        this.spentCase = false;
        this.ejectCasing();
      }
      // A reload asked for while the bolt was being worked starts once it is closed
      if (this.reloadQueued && !this.boltCycling) {
        this.reloadQueued = false;
        this.startReload();
      }
    }
    // The bolt or pump must be worked through first: after a shot fireInterval covers that, but not
    // when the gun was put away half-worked and its action is worked as it comes back (takeActionUp)
    const handWorking = (this.weaponId === 'sniper' || this.weaponId === 'shotgun') && this.boltCycling;
    const canShoot = this.alive && this.phase === 'playing' && this.locked && !this.reloading && !this.switching && !this.nadeOut && !this.wallBlocked && !handWorking;
    // Firing ends a sprint, and the first shot waits until the gun is up out of the sprint carry
    // (about 0.11 s): a shot never leaves the gun while it is still turned for running. A click
    // in that time is kept, so the shot comes as soon as the gun is up.
    // Semi-automatic weapons need a fresh click for every shot
    if ((this.fireHeld || this.shotAfterReload) && canShoot && gunUp && now >= this.nextFireAt && (w.auto || this.triggerFresh)) {
      if (gun.ammo > 0) {
        this.shoot(now);
        if (!w.auto) this.triggerFresh = false;
      } else if (this.triggerFresh) {
        this.triggerFresh = false;
        this.audio.dryFire(this.weaponId);
        this.startReload();
      }
    }
    if (!this.reloading) this.shotAfterReload = false; // (fired, or the gun couldn't fire the moment the reload ended)
    // Recoil recovers once you stop shooting
    if (now - this.lastShotAt > 0.15) {
      const d = Math.exp(-dt * 6);
      this.recoilPitch *= d;
      this.recoilYaw *= d;
    }
    this.bloom *= Math.exp(-dt * 4);
    // (the sniper rifle comes off the eye while its bolt is worked, and back up to the scope after)
    const boltOff = this.weaponId === 'sniper' && this.boltCycling;
    const adsTarget = this.adsHeld && this.alive && !this.reloading && !this.sprinting && !this.switching && !this.nadeOut && !this.wallBlocked && !boltOff ? 1 : 0;
    const rate = this.stats.adsRate ?? 14;
    this.adsT += (adsTarget - this.adsT) * (1 - Math.exp(-dt * rate));
    // Match the time the sight crosses SIGHTS_UP, with a gentler start and finish.
    spring(this.sight, adsTarget, 0.63 / rate, dt);
  }

  private startReload() {
    const gun = this.gun;
    const plan = reloadPlan(this.stats, gun.ammo, gun.reserve);
    // A full magazine plus the chambered round can't take more
    if (!this.alive || this.nadeOut || this.reloading || this.switching || gun.ammo >= plan.capacity || gun.reserve <= 0) return;
    if ((this.weaponId === 'sniper' || this.weaponId === 'shotgun') && this.boltCycling) {
      this.reloadQueued = true; // once the bolt is closed (the pump pushed home)
      return;
    }
    this.reloading = true;
    this.reloadStart = this.now;
    this.reloadJob = plan;
    this.shellsLoaded = 0;
    if (plan.shells > 0 && this.stats.shells) this.audio.shellReload(this.stats.shells, plan.shells, !plan.tactical, 0);
    else this.audio.reload(plan.time, !plan.tactical, this.weaponId);
  }

  /**
   * Cuts a shell-at-a-time reload short (the trigger was pulled): it loads no more than `shells`
   * (the one in hand, at least), then the gun comes down (from empty, after the pump has chambered
   * the first). Past that point it ends at once.
   */
  private stopShells(shells: number) {
    const s = this.stats.shells;
    const job = this.reloadJob;
    if (!s || shells >= job.shells) return;
    job.shells = shells;
    job.time = shellReloadTime(s, shells, job.tactical);
    this.audio.cancelReload();
    this.audio.shellReload(s, shells, !job.tactical, this.now - this.reloadStart);
  }

  private currentSpread() {
    const b = this.body;
    const hs = Math.hypot(b.vel[0], b.vel[2]);
    const w = this.stats;
    let s = lerp(w.hipSpread, w.adsSpread, this.adsT);
    s += w.moveSpread * Math.min(1, hs / WALK_SPEED) * (1 - 0.75 * this.adsT);
    if (!b.onGround) s += w.airSpread;
    s += this.bloom * (1 - 0.6 * this.adsT);
    return s * lerp(1, CROUCH_SPREAD, this.crouchT);
  }

  /**
   * Hot barrels cool, and smoke rises from them (barrelHeat.ts): from your gun in hand (fainter
   * when aiming, so it doesn't hide the target) and from other soldiers' within 45 m.
   */
  private updateBarrelSmoke(dt: number) {
    for (const w of WEAPON_IDS) this.barrels[w].cool(dt, w);
    const own = this.barrels[this.weaponId];
    const n = own.wisps(dt);
    // Only with the gun up: not while a grenade is out or the gun is still being drawn
    if (n && this.alive && !this.nadeOut && this.now - this.switchedAt >= this.drawTime) {
      const at = this.muzzleWorld();
      const fade = 1 - 0.65 * this.adsT;
      for (let i = 0; i < n; i++) this.effects.barrelWisp(at, own.smoke, true, fade);
    }
    for (const [id, rb] of this.remoteBarrels) {
      rb.heat.cool(dt, rb.weapon);
      const s = this.soldiers.get(id);
      if (!s || rb.heat.heat === 0) {
        if (rb.heat.heat === 0) this.remoteBarrels.delete(id);
        continue;
      }
      const k = rb.heat.wisps(dt);
      if (!k) continue;
      const at = s.getMuzzleWorld();
      if (at.distanceTo(this.camera.position) > 45) continue;
      for (let i = 0; i < k; i++) this.effects.barrelWisp(at, rb.heat.smoke, false);
    }
  }

  private muzzleWorld() {
    this.camera.updateMatrixWorld();
    return this.weapon.getMuzzleWorld(this.camera);
  }

  /** A spent casing flies out of your gun, carried along with your own movement. */
  private ejectCasing() {
    this.camera.updateMatrixWorld();
    const e = this.weapon.getEjection(this.camera);
    const speed = casingSpeed(this.weaponId);
    const vel = e.dir.multiplyScalar(speed).add(new THREE.Vector3(this.body.vel[0], this.body.vel[1], this.body.vel[2]));
    this.effects.debris.spawn(this.weaponId, e.pos, vel, e.quat);
  }

  /** The old magazine of a reload falls to the ground by your feet (out of view unless you look down). */
  private dropMagazine(id: WeaponId) {
    const yaw = this.yaw;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const pos = this.camera.position.clone().addScaledVector(fwd, 0.3).addScaledVector(right, -0.08);
    pos.y -= 0.6;
    const vel = new THREE.Vector3(this.body.vel[0], Math.min(0, this.body.vel[1]) - 0.4, this.body.vel[2]).addScaledVector(fwd, 0.3);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, yaw, 0.2, 'YXZ'));
    const spin = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6);
    this.effects.debris.spawn(MAG_DEBRIS[id], pos, vel, quat, spin);
  }

  /** Clinks and thuds of casings, magazines and grenade levers landing, by what they land on. */
  private onDebrisImpact = (kind: DebrisKind, contact: Vec3, normal: Vec3, speed: number) => {
    const surface = surfaceAt(contact, normal);
    const at = impactSoundPoint(contact, normal);
    if (kind === 'rifleMag' || kind === 'pistolMag' || kind === 'sniperMag' || kind === 'mp5Mag') this.audio.magDrop(at, surface, speed, kind);
    else if (kind === 'spoon') this.audio.spoonLand(at, surface);
    else this.audio.casing(at, kind, surface, speed);
  };

  /** A bullet hitting the level: particles and a hole, and the sound of what it hit (surfaces.ts). `dir`: the way it was going. `sound`: heard (one shotgun shell's pellets: only a few). */
  private bulletImpact(end: Vec3, normal: Vec3, dir?: Vec3, sound = true) {
    const surface = surfaceAt(end, normal);
    this.effects.impact(end, normal, surface, dir);
    if (sound) this.audio.impact(surface, impactSoundPoint(end, normal));
  }

  private shoot(now: number) {
    const w = this.stats;
    this.nextFireAt = (now - this.nextFireAt < 0.05 ? this.nextFireAt : now) + w.fireInterval;
    this.lastShotAt = now;
    this.firedWith = this.weaponId;
    this.gun.ammo--;

    // (through the sniper's scope, where its sway has the reticle)
    const aim = dirFromYawPitch(this.viewYaw + this.swayYaw, this.pitch + this.recoilPitch + this.swayPitch);
    const dir = applySpread(aim, this.currentSpread());
    const origin = this.eyePos(); // the bullet leaves from your eyes, out to the side when leaning
    // A shotgun's pellets: their pattern from a seed the server is sent too, so both see the same
    const seed = w.pellets ? Math.floor(Math.random() * 2 ** 32) : undefined;
    // `view`: the moment you were seeing the others at, which the server checks the shot against
    this.net.send({ t: 'shoot', weapon: this.weaponId, origin, dir, seq: this.spawnSeq, ...(this.viewTime !== null ? { view: this.viewTime } : {}), ...(seed !== undefined ? { seed } : {}) });

    // Predict the impacts locally so shooting feels instant (the server decides real hits)
    const muzzle = this.muzzleWorld();
    const dirs = w.pellets && seed !== undefined ? pelletDirs(dir, seed, w.pellets.count, w.pellets.spread) : [dir];
    dirs.forEach((d, i) => {
      const world = raycastWorld(origin, d, w.range, MAP_BOXES);
      let t = world ? world.t : w.range;
      let hitSoldier = false;
      let hitShielded = false;
      let hitHead = false;
      for (const [id, s] of this.soldiers) {
        if (!s.alive) continue;
        const drawn = s.drawnPose; // where you see them, which is what the server checks too
        const h = rayPlayer(origin, d, s.position, t, drawn.crouching, drawn.yaw, drawn.lean, drawn.pitch);
        if (h) {
          t = h.t;
          hitSoldier = true;
          hitHead = h.head;
          hitShielded = !!this.players.get(id)?.shielded; // protected: no damage, so no blood
        }
      }
      const end: Vec3 = [origin[0] + d[0] * t, origin[1] + d[1] * t, origin[2] + d[2] * t];
      if (i < PELLET_TRACERS) this.effects.tracer(muzzle, new THREE.Vector3(...end), true);
      if (hitSoldier) {
        if (!hitShielded) this.effects.blood(end, d, hitHead, t < BLOOD_NEAR);
      } else if (world) this.bulletImpact(end, world.normal, d, i < PELLET_SOUNDS);
    });
    const fireDir = new THREE.Vector3(...dir);
    const power = this.weapon.fire();
    this.muzzleLight.flash(muzzle, fireDir, power);
    this.ownFlashUntil = this.now + FLASH_LIFE;
    const barrel = this.barrels[this.weaponId];
    this.effects.muzzleSmoke(muzzle, fireDir, true, barrel.heat);
    barrel.shot(this.weaponId);
    if (this.weaponId === 'sniper') {
      // The bolt is worked by hand: the case comes out with it (or, after the last round, with the
      // reload's bolt)
      if (this.gun.ammo > 0) {
        this.boltAt = now;
        this.boltEjected = false;
        this.audio.boltCycle(BOLT_TIME, BOLT_DELAY);
      } else this.spentCase = true;
    } else if (this.weaponId === 'shotgun') {
      // The pump is worked after every shot, the last too: the hull comes out with it
      this.boltAt = now;
      this.boltEjected = false;
      this.audio.pump(SHOTGUN.action.time, SHOTGUN.action.delay);
    } else this.ejectCasing();
    this.audio.shot(this.weaponId, null);

    const ads = this.adsT > 0.5 ? 0.6 : 1;
    this.recoilPitch = Math.min(MAX_RECOIL_PITCH, this.recoilPitch + (w.recoil + Math.random() * w.recoilRandom) * ads);
    this.recoilYaw += (Math.random() - 0.5) * 0.012 * ads;
    this.bloom = Math.min(0.03, this.bloom + w.bloom);
    if (this.gun.ammo === 0) this.startReload();
  }

  private updateZoom() {
    // The sniper's scope magnifies on its lens only: the view round it stays as wide as at the hip
    const fov = lerp(this.baseFov, this.weaponId === 'sniper' ? this.baseFov : this.adsFov, this.sight.x);
    const viewFov = lerp(VIEWMODEL_FOV, VIEWMODEL_ADS_FOV, this.sight.x);
    if (Math.abs(viewFov - this.weapon.camera.fov) > 0.01) this.weapon.setFov(viewFov, this.camera.aspect);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.updatePointScale();
    }
  }

  private updateCamera(dt: number) {
    this.updateSway(dt);
    const p = this.body.pos;
    if (this.alive) {
      // A blast close by shakes the view (not your aim), dying away over a second or two
      this.shake *= Math.exp(-dt * 2.5);
      const t = this.now;
      const sx = (Math.sin(t * 61) * 0.6 + Math.sin(t * 37 + 1) * 0.4) * this.shake;
      const sy = (Math.sin(t * 53 + 2) * 0.6 + Math.sin(t * 29 + 3) * 0.4) * this.shake;
      // Leaning moves the eyes out to the side and tilts the view a little that way
      const eye = this.eyePos();
      this.camera.position.set(eye[0] + sx * 0.03, eye[1] + this.motion.cameraY + sy * 0.03, eye[2]);
      // (a reload turns the head a little towards the work: Weapon.look, the view only)
      const look = this.weapon.look;
      this.camera.rotation.set(
        this.pitch + this.recoilPitch + this.swayPitch + sy * 0.025 + look.x,
        this.viewYaw + this.swayYaw + sx * 0.025 + look.y,
        -this.lean * LEAN_ROLL + sx * 0.02 + look.z,
      );
    } else if (!this.spawnedOnce) {
      // On the join screen (or about to spawn for the first time): circling slowly high over the
      // arena, looking down into the middle of it
      const a = this.now * OVERVIEW_TURN;
      const r = ARENA * 0.85;
      this.camera.position.set(Math.sin(a) * r, OVERVIEW_HEIGHT, Math.cos(a) * r);
      this.camera.rotation.set(-Math.atan2(OVERVIEW_HEIGHT - 2, r), a, 0, 'YXZ');
    } else {
      // Death cam: drop to the ground and turn towards the killer
      const k = Math.min(1, (this.now - this.deathAt) / 0.8);
      // Start at the last live view, accelerate into the fall, then settle.
      const e = k * k * (3 - 2 * k);
      const killer = this.killerId ? this.soldiers.get(this.killerId) : undefined;
      if (killer) {
        const want = yawTowards(killer.position[0] - p[0], killer.position[2] - p[2]);
        this.yaw += angleDiff(this.yaw, want) * (1 - Math.exp(-dt * 3));
        this.pitch += (0 - this.pitch) * (1 - Math.exp(-dt * 3));
      }
      this.camera.position.set(p[0], p[1] + 0.4, p[2]).lerp(this.deathEye, 1 - e);
      this.camera.rotation.set(this.pitch, this.yaw, lerp(this.deathRoll, 0.45, e));
    }
  }

  /**
   * The sniper scope's sway (SWAY), and your breath: while you look through the scope, holding the
   * sprint key holds your breath and stills the reticle, until your breath runs out and you gasp.
   * Moving, or crouched, it sways more or less. It fades in with the scope, so the hip view never sways.
   */
  private updateSway(dt: number) {
    const scoped = this.alive && this.weaponId === 'sniper' ? this.weapon.scoped : 0;
    const holding = scoped > 0.5 && this.held.has('sprint') && !this.gasping && this.breath > 0;
    if (holding) {
      this.breath = Math.max(0, this.breath - dt);
      if (this.breath === 0) this.gasping = true;
    } else {
      this.breath = Math.min(BREATH_HOLD, this.breath + (dt * BREATH_HOLD) / BREATH_BACK);
      if (this.gasping && this.breath >= BREATH_HOLD * 0.6) this.gasping = false;
    }
    const b = this.body;
    const moving = Math.min(1, Math.hypot(b.vel[0], b.vel[2]) / WALK_SPEED);
    const want = SWAY * lerp(1, 0.55, this.crouchT) * (1 + 2.5 * moving) * (holding ? 0.1 : this.gasping ? 2.2 : 1);
    this.swayAmp += (want - this.swayAmp) * (1 - Math.exp(-dt * (holding ? 6 : 2)));
    const t = this.now;
    const a = this.swayAmp * scoped;
    this.swayYaw = a * (0.7 * Math.sin(t * 0.83) + 0.3 * Math.sin(t * 1.9 + 1.3));
    this.swayPitch = a * 0.8 * (0.6 * Math.sin(t * 1.27 + 0.5) + 0.4 * Math.sin(t * 0.55 + 2.1));
  }

  // ---- Server messages -------------------------------------------------------
  private onMessage(m: ServerMsg) {
    switch (m.t) {
      case 'state':
        this.onState(m);
        break;
      case 'spawn':
        this.body = { pos: [...m.pos] as Vec3, vel: [0, 0, 0], onGround: true };
        this.yaw = m.yaw;
        this.pitch = 0;
        this.recoilPitch = this.recoilYaw = this.bloom = 0;
        this.spawnSeq = m.seq;
        this.alive = true;
        this.spawnedOnce = true;
        this.hp = MAX_HP;
        this.guns = fullLoadout();
        this.barrels = coldBarrels(); // fresh guns, cold barrels
        this.primary = m.primary ?? DEFAULT_PRIMARY;
        this.weaponId = this.primary;
        this.weapon.setGun(this.primary);
        this.scopeWanted = false;
        this.zoomIdx = 0;
        this.boltAt = -99;
        this.boltEjected = true;
        this.unworked = {}; // fresh guns
        this.reloadQueued = false;
        this.spentCase = false;
        this.breath = BREATH_HOLD;
        this.gasping = false;
        this.swayYaw = this.swayPitch = 0;
        this.switchedAt = -99;
        this.crouching = false;
        this.motion = new ViewMotion();
        this.adsT = this.sight.x = this.sight.v = 0;
        this.crouchT = this.crouchSpring.x = this.crouchSpring.v = 0;
        this.lean = this.leanSpring.x = this.leanSpring.v = this.wallBlock = 0;
        this.toggled.clear(); // respawn standing, at walking pace, not aiming
        this.aimNeedsPress = false;
        this.reloading = false;
        this.audio.cancelReload();
        this.audio.respawned();
        this.nades = GRENADE.count;
        this.nadeOut = false;
        this.setNadeStage('idle');
        this.nadeHeld = false;
        this.nadeKey = null;
        this.drawTime = WEAPON_SWITCH_TIME;
        this.shake = 0;
        this.killedBy = null;
        this.killerId = null;
        this.damageSources = [];
        this.airTime = 0;
        this.weapon.visible = true;
        break;
      case 'shot':
        if (m.from !== this.myId) this.onRemoteShot(m);
        break;
      case 'hit':
        this.onHit(m);
        break;
      case 'kill':
        this.onKill(m);
        break;
      case 'xp':
        this.onXp(m);
        break;
      case 'matchEnd':
        this.matchEnd = { winner: m.winner, standings: m.standings, restartAt: this.now + m.restartIn };
        this.emitHud();
        break;
      case 'matchStart':
        this.matchEnd = null;
        this.killFeed = [];
        this.matchXp = 0;
        this.grenades.clear();
        this.emitHud();
        break;
      case 'grenade':
        this.grenades.add(m.id, m.owner, m.pos, m.vel);
        // Your own was shown (and its lever flew) the moment you let go
        if (m.owner !== this.myId) {
          this.flySpoon(m.pos, m.vel);
          this.audio.spoonRelease(m.pos);
        }
        break;
      case 'explode':
        this.onExplode(m);
        break;
    }
  }

  /** A grenade went off: the blast, its sound, and the view shaken and jolted if you are close. */
  private onExplode(m: Extract<ServerMsg, { t: 'explode' }>) {
    this.grenades.remove(m.id);
    this.effects.explosion(m.pos);
    this.muzzleLight.blast(m.pos);
    this.audio.explosion(m.pos);
    const c = this.camera.position;
    const k = Math.max(0, 1 - Math.hypot(m.pos[0] - c.x, m.pos[1] - c.y, m.pos[2] - c.z) / 30);
    if (this.alive && k > 0) {
      this.shake = Math.max(this.shake, k * k);
      this.recoilPitch = Math.min(MAX_RECOIL_PITCH, this.recoilPitch + 0.05 * k * k);
    }
  }

  private onState(m: Extract<ServerMsg, { t: 'state' }>) {
    const time = typeof m.time === 'number' ? m.time : undefined; // an older server sends none
    if (time !== undefined) this.clock.sample(time, performance.now() / 1000);
    this.phase = m.phase;
    this.timeLeft = m.timeLeft;
    // Return departures first. The same snapshot often replaces a bot with a
    // human, or vice versa. A waiting player does not need a rig yet.
    for (const [id, soldier] of this.soldiers) {
      if (m.players.some((p) => p.id === id && !p.waiting)) continue;
      this.scene.remove(soldier.root);
      this.soldiers.delete(id);
      this.remoteBarrels.delete(id);
      if (this.spareSoldiers.length < MAX_PLAYERS - 1) this.spareSoldiers.push(soldier);
      else soldier.dispose();
    }
    for (const p of m.players) {
      this.players.set(p.id, p);
      if (p.id === this.myId) {
        if (!this.ownBody) {
          this.ownBody = new Soldier(p.name, p.color, true);
          this.ownRig.add(this.ownBody.root);
          this.compileShaders(this.ownBody.root, this.scene); // made after the scene was compiled
        }
        this.hp = p.hp;
        this.shielded = p.shielded;
        if (!p.alive && this.alive) this.die(null);
        continue;
      }
      if (p.waiting) continue;
      let s = this.soldiers.get(p.id);
      const fresh = !s;
      if (!s) {
        // warmUpSoldiers compiled all looks. Avoid walking every material again here.
        s = this.spareSoldiers.pop();
        if (s) s.reuse(p.name, p.color);
        else s = new Soldier(p.name, p.color);
        this.soldiers.set(p.id, s);
        this.scene.add(s.root);
      }
      s.setState(p, time);
      if (fresh) this.muzzleLight.warmUp(s.root.position); // and its shadow's, once it's in place
    }
    for (const id of [...this.players.keys()]) if (!m.players.some((p) => p.id === id)) this.players.delete(id);
  }

  private onRemoteShot(m: Extract<ServerMsg, { t: 'shot' }>) {
    const s = this.soldiers.get(m.from);
    const from = s ? s.getMuzzleWorld() : new THREE.Vector3(...m.origin);
    const end = new THREE.Vector3(...m.end);
    this.effects.tracer(from, end);
    if (s) {
      const power = s.flash(m.weapon);
      const dir = end.clone().sub(from).normalize();
      let rb = this.remoteBarrels.get(m.from);
      if (!rb) this.remoteBarrels.set(m.from, (rb = { heat: new BarrelHeat(), weapon: m.weapon }));
      rb.weapon = m.weapon;
      this.effects.muzzleSmoke(from, dir, false, rb.heat.heat);
      rb.heat.shot(m.weapon);
      if (from.distanceTo(this.camera.position) < 30) {
        const e = s.getEjection();
        const speed = casingSpeed(m.weapon);
        this.effects.debris.spawn(m.weapon, e.pos, e.dir.multiplyScalar(speed), e.quat);
      }
      // The flash lights up the area around the shooter, unless your own shot has the light
      if (this.now >= this.ownFlashUntil && from.distanceTo(this.camera.position) < 40) this.muzzleLight.flash(from, dir, 0.85 * power);
    }
    // A shotgun's other pellets (the first is the shot's own end): their impacts, and a few tracers
    const pellets = [{ end: m.end, normal: m.normal, hitPlayer: m.hitPlayer, head: m.head }, ...(Array.isArray(m.pellets) ? m.pellets : [])];
    pellets.forEach((p, i) => {
      if (i > 0 && i < PELLET_TRACERS) this.effects.tracer(from, new THREE.Vector3(...p.end));
      const shotDir: Vec3 = [p.end[0] - m.origin[0], p.end[1] - m.origin[1], p.end[2] - m.origin[2]];
      if (p.normal) this.bulletImpact(p.end, p.normal, shotDir, i < PELLET_SOUNDS);
      // Right by the camera means you were hit (or it was point-blank): keep the view clear
      else if (p.hitPlayer) this.effects.blood(p.end, shotDir, !!p.head, new THREE.Vector3(...p.end).distanceTo(this.camera.position) < BLOOD_NEAR);
    });

    const cam = this.camera.position;
    const dist = Math.hypot(m.origin[0] - cam.x, m.origin[1] - cam.y, m.origin[2] - cam.z);
    this.audio.shot(m.weapon, m.origin);

    // Near miss: the bullet's crack as it passed close to your head (heard before the shot itself)
    if (this.alive && dist > 4) {
      this.seg.set(new THREE.Vector3(...m.origin), end);
      this.seg.closestPointToPoint(cam, true, this.tmp);
      if (this.tmp.distanceTo(cam) < 2.2) this.audio.bulletPass([this.tmp.x, this.tmp.y, this.tmp.z]);
    }
  }

  private onHit(m: Extract<ServerMsg, { t: 'hit' }>) {
    if (m.attacker === this.myId && m.victim !== this.myId) {
      this.hitMarker = { key: ++this.uid, head: m.head, kill: false };
      this.hitMarkerUntil = this.now + 0.3;
      if (this.opts.hitmarker.sound) this.audio.hitmarker(m.head);
    }
    const impact = impactOf(m.cause, m.damage);
    if (m.victim === this.myId) {
      this.damageSources.push({ key: ++this.uid, from: m.from, time: this.now });
      this.lastDamageAt = this.now;
      this.hp = Math.max(0, this.hp - m.damage);
      // Flinch: the view kicks up, harder for a heavier round, and a little to the side (within
      // the recoil's cap, or the next shot would snap the view back down)
      this.recoilPitch = Math.min(MAX_RECOIL_PITCH, this.recoilPitch + 0.014 * impact * (m.head ? 1.5 : 1));
      this.recoilYaw += (Math.random() - 0.5) * 0.012 * impact;
      this.audio.hurt(m.head);
    } else {
      if (m.cause !== 'frag') this.audio.bodyHit(m.at ?? m.from, m.head);
      // (a server older than this client sends no `at`: the hit then has no direction and shoves nothing)
      this.soldiers.get(m.victim)?.hit(new THREE.Vector3(...m.from), new THREE.Vector3(...(m.at ?? m.from)), m.head, impact);
    }
    this.emitHud();
  }

  /** XP earned (a kill or an assist): kept (progress.ts), shown by the crosshair, and a promotion announced. */
  private onXp(m: Extract<ServerMsg, { t: 'xp' }>) {
    const gain = addXp(m.amount);
    this.rank = gain.after;
    this.matchXp += m.amount;
    // A kill's XP (and its headshot bonus) shows in the kill's own popup; an assist on its own
    if (m.reason !== 'assist' && this.killPopup?.victim === m.victim) this.killPopup = { ...this.killPopup, xp: this.killPopup.xp + m.amount };
    else {
      this.xpPopups.push({ key: ++this.uid, amount: m.amount, reason: m.reason, time: this.now });
      if (this.xpPopups.length > 4) this.xpPopups.shift();
    }
    if (gain.rankedUp) {
      this.promoted = { key: ++this.uid, level: gain.after.level, name: gain.after.name };
      this.promotedUntil = this.now + PROMOTED;
    }
    this.emitHud();
  }

  private onKill(m: Extract<ServerMsg, { t: 'kill' }>) {
    const k = this.players.get(m.killer);
    const v = this.players.get(m.victim);
    this.killFeed.push({
      key: ++this.uid,
      killer: k?.name ?? '?',
      killerColor: k?.color ?? 0xffffff,
      victim: v?.name ?? '?',
      victimColor: v?.color ?? 0xffffff,
      head: m.head,
      grenade: !!m.grenade,
      mine: m.killer === this.myId || m.victim === this.myId,
      time: this.now,
    });
    if (this.killFeed.length > 5) this.killFeed.shift();
    if (m.killer === this.myId && m.victim !== this.myId) {
      this.hitMarker = { key: ++this.uid, head: m.head, kill: true };
      this.hitMarkerUntil = this.now + 0.6;
      // Its own key: the hit marker and the popup are siblings in the HUD, and a shared React key
      // made React keep adding copies of the hit marker (it flashed again and again)
      this.killPopup = { key: ++this.uid, victim: m.victim, name: v?.name ?? '', head: m.head, xp: 0 };
      this.killPopupUntil = this.now + 1.8;
      // Scavenge ammo: one magazine for each gun, but never more spare rounds than you spawn with
      // (rifle 120, pistol 48)
      for (const id of carried(this.primary)) {
        const g = this.guns[id];
        const w = WEAPONS[id];
        g.reserve = Math.min(g.reserve + w.magSize, w.reserveAmmo);
      }
      this.audio.killConfirm();
    }
    if (m.victim === this.myId) this.die(m.killer);
    else {
      const fallen = this.soldiers.get(m.victim);
      this.remoteBarrels.delete(m.victim); // a new gun when they come back
      if (fallen) this.audio.bodyFall(fallen.position, !!v?.bot, !!v?.crouching);
    }
    this.emitHud();
  }

  private die(killer: string | null) {
    if (!this.alive && this.killedBy) return;
    const wasAlive = this.alive;
    this.alive = false;
    this.reloading = false;
    this.audio.cancelReload(); // no magazine or bolt clicks over the death cam
    this.nadeOut = false; // (a grenade with its pin out is lost with you)
    this.setNadeStage('idle');
    this.nadeHeld = false;
    this.nadeKey = null;
    this.weapon.visible = false;
    this.adsT = this.sight.x = this.sight.v = 0;
    this.killerId = killer;
    const kp = killer ? this.players.get(killer) : undefined;
    this.killedBy = kp ? { name: kp.name, color: kp.color } : this.killedBy;
    if (wasAlive) {
      this.deathAt = this.now;
      this.deathEye.copy(this.camera.position);
      this.deathRoll = this.camera.rotation.z;
      this.yaw = this.camera.rotation.y;
      this.pitch = this.camera.rotation.x;
      this.audio.death();
    }
  }

  // ---- HUD ----------------------------------------------------------------------
  private emitHud() {
    const now = this.now || performance.now() / 1000;
    this.lastHud = now;
    this.damageSources = this.damageSources.filter((d) => now - d.time < 1.5);
    if (now >= this.hitMarkerUntil) this.hitMarker = null;
    if (now >= this.killPopupUntil) this.killPopup = null;
    this.xpPopups = this.xpPopups.filter((x) => now - x.time < XP_POPUP);
    if (now >= this.promotedUntil) this.promoted = null;
    this.killFeed = this.killFeed.filter((k) => now - k.time < 7);
    const p = this.body.pos;
    const damage: DamageIndicator[] = this.damageSources.map((d) => {
      const rel = angleDiff(this.yaw, yawTowards(d.from[0] - p[0], d.from[2] - p[2]));
      return { key: d.key, angle: (-rel * 180) / Math.PI, opacity: 1 - (now - d.time) / 1.5 };
    });
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    const gap = (Math.tan(this.currentSpread()) / Math.tan((this.camera.fov * Math.PI) / 360)) * (h / 2);
    // Only what the HUD shows of the players (their places change every snapshot, their scores seldom)
    const players: HudPlayer[] = [...this.players.values()].map(({ id, name, color, kills, deaths, bot, skill, alive, waiting }) => ({ id, name, color, kills, deaths, bot, skill, alive, waiting }));
    const playersText = JSON.stringify(players);
    if (playersText !== this.hudPlayersText) {
      this.hudPlayers = players;
      this.hudPlayersText = playersText;
    }

    const state: HudState = {
      myId: this.myId,
      hp: this.hp,
      alive: this.alive,
      shielded: this.shielded && this.alive,
      weaponName: this.nadeOut ? GRENADE.name : this.stats.name,
      magSize: this.stats.magSize,
      ammo: this.gun.ammo,
      reserve: this.gun.reserve,
      reloading: this.reloading,
      reloadProgress: this.reloading ? clamp((now - this.reloadStart) / this.reloadJob.time, 0, 1) : 0,
      grenades: this.nades,
      grenadeOut: this.nadeOut,
      crosshairGap: Math.round(gap * 4) / 4, // to a quarter pixel: it doesn't redraw the HUD for less
      ads: this.sight.x > SIGHTS_UP, // crosshair hides as the red dot appears
      timeLeft: Math.ceil(this.timeLeft), // shown in whole seconds
      phase: this.phase,
      killLimit: this.killLimit,
      players: this.hudPlayers,
      killFeed: [...this.killFeed],
      hitMarker: this.hitMarker,
      killPopup: this.killPopup,
      xp: { rank: this.rank, popups: this.xpPopups.map(({ key, amount, reason }) => ({ key, amount, reason })), promoted: this.promoted, matchXp: this.matchXp },
      damage,
      damageFlash: clamp(1 - (now - this.lastDamageAt) / 0.4, 0, 1),
      respawnIn: this.alive ? 0 : Math.max(0, this.deathAt + RESPAWN_TIME - now),
      killedBy: this.killedBy,
      matchEnd: this.matchEnd
        ? { winner: this.matchEnd.winner, standings: this.matchEnd.standings, restartIn: Math.max(0, this.matchEnd.restartAt - now) }
        : null,
      locked: this.locked,
      deployed: this.deployed,
      loadout: this.loadout,
      scopeZoom: this.alive && this.weapon.scoped > 0.5 ? SCOPE_ZOOMS[this.zoomIdx] : null,
      breath: this.alive && this.weapon.scoped > 0.5 ? { left: this.breath / BREATH_HOLD, gasping: this.gasping } : null,
      showScores: this.showScores,
      frames: this.frameStats.report,
    };
    // Sent 20 times a second, but most of the time nothing on it has changed: then React is spared
    // building and comparing the whole HUD again
    const text = JSON.stringify(state);
    if (text === this.hudSent) return;
    this.hudSent = text;
    this.onHud(state);
  }
}

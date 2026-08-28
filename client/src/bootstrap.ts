// GameShell (T-19/T-22): constructs engine, scene, binder, input, UI, and
// pumps the authority every frame. All game rules live behind the Authority
// seam; this file is wiring.

import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import {
  HEROES,
  previewRadius,
  validatePlacementZone,
  type PlaceableType,
  type SimEvent,
  type StateSnapshot,
} from '@red-hollow/sim';
import { buildEnvironment, toV3, type EnvironmentHandles } from './scene/environment.js';
import { ArtResolver, ChainResolver, PlaceholderResolver } from './art/resolver.js';
import { MatchViewBinder } from './view/binder.js';
import { OccluderFader } from './view/occlusion.js';
import { InputController } from './input/input.js';
import { TouchControls, prefersTouchControls } from './input/touch-controls.js';
import { headingAim } from './input/aim.js';
import { OrientationGate } from './ui/orientation.js';
import { UIController } from './ui/screens.js';
import { FeelAudio } from './feel/audio.js';
import { VfxSystem } from './feel/vfx.js';
import { SoloAuthority, type RemoteBoard } from './authority/solo.js';
import { applyLightBudget } from './render/light-budget.js';
import type { Authority, LeaderboardRow } from './authority/authority.js';

/** Also satisfies `RemoteBoard`, so a solo match can reach the shared board. */
export interface CoopConnector extends RemoteBoard {
  host(callsign: string): Promise<Authority>;
  join(callsign: string, code: string): Promise<Authority>;
}

/** Placement markers render after the world (0) and both card groups (1, 2).
 * Kept out of the card groups on purpose: those keep the world depth buffer so
 * buildings still occlude characters, which is the exact behaviour a ground
 * marker must NOT have. See the note where the ghost is built. */
const PLACEMENT_MARKER_GROUP = 3;

/** The authored camera distance (environment.ts), i.e. the framing on a
 * desktop-shaped viewport. fitCameraToViewport() scales up from here. */
const BASE_CAMERA_RADIUS = 26;

/** Muzzle anchor per defender: how high on the body the weapon sits, how far
 * along the aim line to push the flash so it reads off the barrel instead of
 * inside the chest, and how big the flash is. Colonist card stands 2.9 high
 * with the pistol at the hand; the turret standee is 1.9 with a heavier barrel
 * (20 damage a shot against the Colonist's 12). Heroes use the same 1.1/0.5
 * shape at their own scale.
 *
 * Keyed by placeable type and asserted against the sim's defender roster in
 * client/test/colonist-cardset.test.ts — a new defender with no entry here
 * would otherwise fire silently and invisibly. */
export const DEFENDER_MUZZLE: Record<string, { y: number; reach: number; flash: number }> = {
  colonist: { y: 1.12, reach: 0.42, flash: 0.6 },
  turret: { y: 1.1, reach: 0.5, flash: 0.85 },
};

export class GameShell {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly env: EnvironmentHandles;
  readonly binder: MatchViewBinder;
  readonly input: InputController;
  readonly ui: UIController;
  /** On-screen sticks and ability buttons; null on pointer-driven devices. */
  readonly touch: TouchControls | null;
  readonly audio = new FeelAudio();
  readonly vfx: VfxSystem;

  authority: Authority | null = null;
  private selectedShopItem: string | null = null;
  private ghost: Mesh | null = null;
  private rangeRing: Mesh | null = null;
  private uiWorldTextures = new Map<string, Texture | null>();
  private ghostValid: boolean | null = null;
  private hoveredPlaceableId: string | null = null;
  private interstitialActive = false;
  private lastSnapshot: StateSnapshot | null = null;
  private wallClock = 0;
  /** Planning-phase camera pan offset (WASD/arrows); reset when combat starts. */
  private camPan = new Vector3(0, 0, 0);
  /** Per-hero last observed shot timestamp — detects fired shots for feedback. */
  private lastShotAt = new Map<string, number | null>();
  /** Monster id -> type, kept across frames: 'monster_killed' carries no type
   * and the monster is already gone from the snapshot by the time we react. */
  private monsterTypeById = new Map<string, string>();
  private readonly canvas: HTMLCanvasElement;
  /** One-shot hint on the first wave: the mouse is the weapon. */
  private aimHintShown = false;

  constructor(
    canvas: HTMLCanvasElement,
    uiRoot: HTMLElement,
    private readonly coop: CoopConnector | null,
    engine?: Engine,
  ) {
    this.canvas = canvas;
    this.engine = engine ?? new Engine(canvas, true, { adaptToDeviceRatio: true });
    // adaptToDeviceRatio renders at the full device pixel ratio, which is 3 on
    // most phones — nine times the fragments of a CSS-pixel buffer, for a scene
    // that is already fill-heavy. Cap the EFFECTIVE ratio at 2.
    //
    // The scaling level is a DIVISOR, not a ratio: Babylon does
    // setSize(cssWidth / level), so level 0.5 renders at 2x and level 1.5
    // renders at two-THIRDS of CSS resolution. Passing dpr/2 here (=1.5 on a
    // phone) therefore rendered below native and the frame came back visibly
    // soft — upscaled, not downsampled. It must be 1/ratio.
    if (!engine && prefersTouchControls()) {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      if (dpr > 2) this.engine.setHardwareScalingLevel(1 / 2);
    }
    this.scene = new Scene(this.engine);
    this.env = buildEnvironment(this.scene, { lite: typeof location !== 'undefined' && new URLSearchParams(location.search).has('lite') });
    // Must run after the environment is built and stay running afterwards: the
    // township asks for more light slots than a 16-uniform-block GPU (every
    // phone, every iOS browser) can compile, and over the limit the meshes do
    // not dim — they never draw at all. See render/light-budget.ts.
    applyLightBudget(this.scene);
    this.binder = new MatchViewBinder(
      this.scene,
      new ChainResolver([new ArtResolver(), new PlaceholderResolver()]),
      this.env.glow,
      Math.PI / 2 - this.env.camera.beta, // cards tilt back by the camera pitch
      this.env.camera,
      this.env.shadows,
    );
    // Township geometry between the locked camera and a character card fades
    // to a ghost; the card-set silhouette pass covers whatever stays opaque.
    new OccluderFader(this.scene, this.env.camera, this.env.occluderGroups, () =>
      this.binder.cardAnchors(),
    );
    this.vfx = new VfxSystem(this.scene);
    this.input = new InputController(this.scene, this.env.camera);
    this.input.attach(canvas);

    // Opening-sequence music: browsers gate audio behind a user gesture, so
    // the eerie 'hollow' theme starts on the first click/keypress at the title.
    const kickMusic = () => {
      if (this.lastSnapshot?.phase !== 'combat') this.audio.playMusic('hollow');
      window.removeEventListener('pointerdown', kickMusic);
      window.removeEventListener('keydown', kickMusic);
    };
    window.addEventListener('pointerdown', kickMusic);
    window.addEventListener('keydown', kickMusic);

    this.ui = new UIController(uiRoot, {
      hostGame: async (callsign) => {
        this.audio.uiTwang();
        if (this.coop) {
          try {
            this.setAuthority(await this.coop.host(callsign));
            return;
          } catch {
            this.ui.toast('server unreachable — starting a solo run instead', 'info');
          }
        }
        this.setAuthority(new SoloAuthority(callsign, this.coop ?? undefined));
      },
      joinGame: async (callsign, code) => {
        this.audio.uiTwang();
        if (!this.coop) throw new Error('co-op needs the game server (see docs/web-playtest.md)');
        this.setAuthority(await this.coop.join(callsign, code));
      },
      pickClass: (cls) => {
        this.audio.uiTwang();
        this.authority?.pickClass(cls);
      },
      ready: () => {
        this.audio.uiTwang();
        this.authority?.ready();
      },
      selectShopItem: (type) => {
        this.audio.uiTwang();
        // toggle here, off shell state — the DOM class lags a frame and made
        // re-click deselection unreliable (playtest bug)
        this.selectedShopItem = type !== null && type === this.selectedShopItem ? null : type;
      },
      sell: (id) => this.authority?.sell(id),
      spendSkillPoint: (choice) => {
        this.audio.uiTwang();
        this.authority?.spendSkillPoint(choice);
      },
      recordRun: (name) => {
        void this.authority?.recordDefeat(name).then((rows) => {
          const a = this.authority;
          if (a) this.ui.showDefeatBoard(rows, name, a.callsign);
        });
      },
      retry: () => {
        this.audio.uiTwang();
        this.authority?.rematch();
      },
      mainMenu: () => {
        this.leaveToTitle();
      },
      fetchLeaderboard: async () => {
        const a = this.authority;
        if (a) return a.fetchLeaderboard();
        // No authority yet (S7 opened from Title). R-45 puts the board on the
        // server and shares it between solo and party runs, so ask the server
        // directly; the in-browser board is only a fallback for playing offline.
        if (this.coop) {
          try {
            return await this.coop.fetchLeaderboard();
          } catch {
            // server unreachable — fall through to the local board
          }
        }
        const probe = new SoloAuthority(localStorage.getItem('red-hollow/callsign') ?? 'drifter');
        return probe.fetchLeaderboard();
      },
      peekProfile: (callsign) => SoloAuthority.peekProfile(callsign),
      setVolume: (v) => this.audio.setVolume(v),
    });

    // Mounted only on touch hardware. The menu button is routed through the
    // same edge the ESC key produces so there is exactly one open/close path.
    this.touch = prefersTouchControls()
      ? new TouchControls(uiRoot, this.input, () => this.input.pressVirtual('esc'))
      : null;
    if (this.touch) {
      document.body.classList.add('rh-touch');
      this.input.setTouchMode(true);
      // Portrait shows a sliver of a very wide board; ask for the phone to be
      // turned rather than ship a second, worse layout.
      new OrientationGate(uiRoot);
    }
  }

  start(): void {
    // Fixed-timestep pump: the sim advances in real time even when rAF is
    // throttled (background tabs, embedded views) — capped to avoid spirals.
    let last = performance.now();
    this.engine.runRenderLoop(() => {
      const now = performance.now();
      const elapsed = Math.min((now - last) / 1000, 0.5);
      last = now;
      this.frame(elapsed);
      this.scene.render();
    });
    window.addEventListener('resize', () => {
      this.engine.resize();
      this.fitCameraToViewport();
    });
    // orientationchange fires before the new size is readable on iOS, so the
    // resize above misses the rotation; re-fit on the next frame.
    window.addEventListener('orientationchange', () => {
      window.setTimeout(() => {
        this.engine.resize();
        this.fitCameraToViewport();
      }, 120);
    });
    this.fitCameraToViewport();
  }

  /**
   * The camera is an ArcRotateCamera with a FIXED VERTICAL field of view, so
   * how much of the colony is visible SIDEWAYS is purely a function of the
   * viewport aspect. On a 16:9 desktop the locked radius of 26 frames the map;
   * on a 375x812 phone held upright the aspect is 0.46 and the same radius
   * shows barely a street's width — the player cannot see a monster until it
   * is already on them.
   *
   * So pull the camera back on narrow viewports, enough to restore roughly the
   * horizontal coverage the framing was authored for. Capped, because past a
   * point the heroes become specks; a portrait phone is playable, landscape is
   * still the better way to hold it.
   */
  private fitCameraToViewport(): void {
    const cam = this.env.camera;
    const aspect = this.engine.getAspectRatio(cam);
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    const REFERENCE_ASPECT = 1.6; // what the radius of 26 was framed against
    const MAX_PULLBACK = 1.85;
    const pull = Math.min(MAX_PULLBACK, Math.max(1, REFERENCE_ASPECT / aspect));
    const radius = BASE_CAMERA_RADIUS * pull;
    // The radius is locked at both limits (the camera is not user-orbitable),
    // so all three have to move together or the assignment is clamped away.
    cam.lowerRadiusLimit = null;
    cam.upperRadiusLimit = null;
    cam.radius = radius;
    cam.lowerRadiusLimit = cam.upperRadiusLimit = radius;
  }

  private setAuthority(a: Authority): void {
    this.authority = a;
    this.interstitialActive = false;
    this.selectedShopItem = null;
  }

  private leaveToTitle(): void {
    this.touch?.setPhase('off');
    this.authority?.leave();
    this.authority = null;
    this.binder.sync(emptySnapshot(), 0);
    this.clearGhost();
    this.ui.resetToTitle();
    this.audio.playMusic('hollow');
  }

  private uiWorldTexture(url: string): Texture | null {
    if (!this.uiWorldTextures.has(url)) {
      try {
        const tex = new Texture(url, this.scene, undefined, undefined, undefined, undefined, () => {
          this.uiWorldTextures.set(url, null); // missing art: color fallback
        });
        tex.hasAlpha = true;
        this.uiWorldTextures.set(url, tex);
      } catch {
        this.uiWorldTextures.set(url, null);
      }
    }
    return this.uiWorldTextures.get(url) ?? null;
  }

  private clearGhost(): void {
    this.ghost?.dispose(false, true);
    this.ghost = null;
    this.rangeRing?.dispose(false, true);
    this.rangeRing = null;
    this.ghostValid = null;
  }

  // ---- per-frame ----------------------------------------------------------

  frame(dt: number): void {
    this.wallClock += dt;
    const a = this.authority;
    if (!a) return;

    const prior = this.lastSnapshot;
    const hero = prior?.heroes.find((h) => h.id === a.playerId);

    // Input → authority (combat), edges → UI/abilities.
    const edges = this.input.consumeEdges();
    if (edges.esc) {
      if (this.selectedShopItem) this.selectedShopItem = null;
      else if (this.ui.levelupOpen) this.ui.toggleLevelup(false);
      else this.ui.toggleEsc();
    }
    if (edges.n) this.ui.toggleLevelup();

    if (hero) {
      const aim = this.aimVector(hero.pos, hero.facing);
      const facing = Math.atan2(aim[1], aim[0]);
      a.setInput({
        moveDir: this.input.moveDir(),
        aimDir: aim,
        facing,
        basicHeld: this.input.basicHeld() && !this.ui.escOpen,
      });
      if (edges.q) a.castAbility('Q', aim);
      if (edges.e) a.castAbility('E', aim);
    }

    // advance the sim in fixed chunks so throttled rAF never slows real time
    const STEP = 1 / 60;
    let remaining = dt;
    while (remaining > 0) {
      const chunk = Math.min(STEP, remaining);
      a.step(chunk);
      remaining -= chunk;
    }
    // Planning-phase camera pan (playtest: the map must be movable while
    // placing): WASD/arrows move the view, since heroes only move in combat.
    if (prior?.phase === 'planning' && !this.interstitialActive) {
      const [mx, my] = this.input.moveDir();
      const PAN_SPEED = 20;
      this.camPan.x = Math.max(-44, Math.min(44, this.camPan.x + mx * dt * PAN_SPEED));
      this.camPan.z = Math.max(-44, Math.min(44, this.camPan.z + my * dt * PAN_SPEED));
    }

    const snap = a.snapshot();
    this.lastSnapshot = snap;
    const events = a.drainEvents();
    this.reactToEvents(events, snap);
    this.shotFeedback(events, snap, a.playerId);

    this.binder.sync(snap, snap.simElapsed);
    this.vfx.update(dt);
    this.followCamera(snap, a.playerId, dt);
    this.updateTunnelPulse(snap, a);
    this.updatePlanningPointer(snap, a, edges.click);

    // Cursor state doubles as the control prompt: reticle while monsters are
    // out, default pointer while planning (left-click is UI there).
    const aiming = snap.phase === 'combat' && !this.interstitialActive && !this.ui.escOpen;
    this.canvas.classList.toggle('combat-aim', aiming);

    // Same gate for the on-screen sticks: a stick left live over the ESC menu
    // or the wave interstitial would swallow the taps meant for those panels.
    if (this.touch) {
      const blocked = this.interstitialActive || this.ui.escOpen || this.ui.levelupOpen;
      this.touch.setPhase(
        blocked ? 'off' : snap.phase === 'combat' ? 'combat' : snap.phase === 'planning' ? 'planning' : 'off',
      );
    }

    this.ui.update(
      {
        snapshot: snap,
        events,
        lobby: a.lobby(),
        ownPlayerId: a.playerId,
        ownCallsign: a.callsign,
        selectedShopItem: this.selectedShopItem,
        ghostValid: this.ghostValid,
        hoveredPlaceableId: this.hoveredPlaceableId,
        now: this.wallClock,
      },
      this.interstitialActive,
      a.lobby()?.isHost ?? true,
    );
  }

  private reactToEvents(events: SimEvent[], snap: StateSnapshot): void {
    for (const m of snap.monsters) this.monsterTypeById.set(m.id, m.type);
    for (const ev of events) {
      switch (ev.type) {
        case 'wave_complete':
          this.interstitialActive = true;
          this.ui.updateInterstitial(this.authority!.interstitial());
          this.audio.waveClear();
          this.audio.playMusic('hollow'); // relief: back to the eerie calm
          break;
        case 'planning_started':
          this.interstitialActive = false;
          this.camPan.setAll(0);
          this.audio.playMusic('hollow');
          break;
        case 'combat_started':
          if (!this.aimHintShown) {
            this.aimHintShown = true;
            this.ui.toast(
              this.touch
                ? 'Left thumb moves and turns — tap the right to attack'
                : 'Hold LEFT-CLICK to attack — aim with the cursor',
              'info',
            );
          }
          this.selectedShopItem = null;
          this.clearGhost();
          this.camPan.setAll(0);
          this.audio.waveStart();
          this.audio.playMusic('combat'); // monsters out — darker theme
          break;
        case 'monster_damaged': {
          this.binder.flash(ev['monster_id'] as string, snap.simElapsed);
          const m = snap.monsters.find((mm) => mm.id === ev['monster_id']);
          const shooter = snap.heroes.find((h) => h.id === ev['by']);
          this.audio.hit(shooter?.heroClass); // saw chops sound wet, bullets sharp
          if (m) this.vfx.spawn('hit-spark', toV3(m.pos, 1.1), { scale: 0.9, life: 0.22 });
          if (m && shooter) {
            this.vfx.tracer(toV3(shooter.pos, 0.9), toV3(m.pos, 0.9));
            this.vfx.spawn('muzzle-flash', toV3(shooter.pos, 1.2), { scale: 0.8, life: 0.1 });
          }
          break;
        }
        case 'placeable_triggered': {
          const pl = snap.placeables.find((p) => p.id === ev['placeable_id']);
          const pos = pl ? toV3(pl.pos, 0.4) : null;
          if (pos && (ev['damage'] as number) >= 100) {
            this.vfx.spawn('explosion-core', pos, { scale: 2.2, life: 0.4, growth: 2.2 });
            this.vfx.spawn('explosion-ring', pos, { scale: 2.0, life: 0.55, growth: 3.2, flat: true });
          } else if (pos) {
            this.vfx.spawn('hit-spark', pos, { scale: 0.8, life: 0.2 });
          }
          break;
        }
        case 'placeable_broken': {
          const pl = snap.placeables.find((p) => p.id === ev['placeable_id']);
          if (pl?.type === 'spike_trap') {
            // show WHY the trap stopped working: 2s fading remains
            this.vfx.corpse('/art/placeables/spike-trap-broken_v1_1024.png', toV3(pl.pos, 0), 1.3, 2);
          }
          break;
        }
        case 'status_applied': {
          const target =
            snap.monsters.find((mm) => mm.id === ev['target_id']) ??
            snap.heroes.find((h) => h.id === ev['target_id']);
          if (!target) break;
          if (ev['status'] === 'lasso_slow') {
            this.vfx.spawn('lasso-arc', toV3(target.pos, 0.9), { scale: 1.8, life: 0.5, growth: 1.2 });
            this.vfx.spawn('slow-ring', toV3(target.pos, 0.1), { scale: 1.9, life: 2.8, growth: 1.05, flat: true });
          } else if (ev['status'] === 'bulwark') {
            this.vfx.spawn('bulwark-shell', toV3(target.pos, 1.4), { scale: 2.6, life: 2.0, growth: 1.05 });
          }
          break;
        }
        case 'ability_cast': {
          const caster = snap.heroes.find((h) => h.id === ev['hero_id']);
          if (!caster) break;
          // put the body in the ability pose; the vfx below carries the effect
          const slot = ev['slot'];
          if (slot === 'Q' || slot === 'E') {
            this.binder.cast(caster.id, snap.simElapsed, slot);
          }
          this.audio.abilityCast(ev['ability'] as string);
          // Same heading the shot used, so the vfx points where the ability went.
          const a2 = this.aimVector(caster.pos, caster.facing);
          const dir = new Vector3(a2[0], 0, a2[1]);
          dir.normalize();
          const from = toV3(caster.pos, 0.9);
          if (ev['ability'] === 'deadeye') {
            this.vfx.stretched('deadeye-beam', from, from.add(dir.scale(16)), 0.9, 0.28);
          } else if (ev['ability'] === 'whirl') {
            this.vfx.spawn('whirl-arc', toV3(caster.pos, 1.0), { scale: 5.2, life: 0.45, growth: 1.4, flat: true });
          } else if (ev['ability'] === 'stampede') {
            this.vfx.stretched('stampede-streak', from, from.add(dir.scale(6)), 1.6, 0.35);
          } else if (ev['ability'] === 'fan_the_hammer') {
            this.vfx.spawn('muzzle-flash', from.add(new Vector3(0, 0.4, 0)), { scale: 1.4, life: 0.18 });
          }
          break;
        }
        case 'monster_attacked': {
          const m = snap.monsters.find((mm) => mm.id === ev['monster_id']);
          const targetId = ev['target_id'] as string;
          const target =
            snap.heroes.find((h) => h.id === targetId)?.pos ??
            snap.hotspots.find((h) => h.id === targetId)?.pos ??
            snap.placeables.find((p) => p.id === targetId)?.pos;
          this.audio.monsterAttack(ev['monster_type'] as string);
          if (m && target) {
            if (ev['monster_type'] === 'spitter') {
              this.vfx.stretched('acid-glob', toV3(m.pos, 1.4), toV3(target, 1.0), 0.6, 0.22);
              this.vfx.spawn('acid-glob', toV3(target, 1.0), { scale: 0.9, life: 0.3 });
            } else {
              // melee attack animation: lunge toward the target and settle back
              const ang = Math.atan2(target[1] - m.pos[1], target[0] - m.pos[0]);
              this.binder.punch(ev['monster_id'] as string, snap.simElapsed, ang, 0.55, 0.28);
            }
          }
          break;
        }
        case 'defender_fired': {
          const pl = snap.placeables.find((p) => p.id === ev['defender_id']);
          const anchor = pl ? DEFENDER_MUZZLE[pl.type] : undefined;
          if (!pl || !anchor) break;
          const target = snap.monsters.find((m) => m.id === ev['target_id']);
          if (!target) break;
          const ang = Math.atan2(target.pos[1] - pl.pos[1], target.pos[0] - pl.pos[0]);
          // Only the Colonist has a card to turn and a body to recoil: it faces
          // the target, plays anim_fire then anim_ready, and carries the pistol
          // report. The turret is a fixed standee — it gets the muzzle flash and
          // tracer without any pose change.
          if (pl.type === 'colonist') {
            this.binder.defenderFire(pl.id, snap.simElapsed, ang);
            this.audio.defenderShot();
          }
          const dir = new Vector3(Math.cos(ang), 0, Math.sin(ang));
          const muzzle = toV3(pl.pos, anchor.y).add(dir.scale(anchor.reach));
          this.vfx.spawn('muzzle-flash', muzzle, { scale: anchor.flash, life: 0.08 });
          this.vfx.tracer(muzzle, toV3(target.pos, 1.0));
          break;
        }
        case 'med_pulse': {
          const pl = snap.placeables.find((p) => p.id === ev['placeable_id']);
          if (pl) this.vfx.spawn('heal-pulse', toV3(pl.pos, 0.3), { scale: 2.2, life: 0.8, growth: 3.6, flat: true });
          break;
        }
        case 'hero_respawned': {
          const h = snap.heroes.find((hh) => hh.id === ev['hero_id']);
          if (h) this.vfx.spawn('respawn-ring', toV3(h.pos, 0.15), { scale: 2.4, life: 0.8, growth: 2.0, flat: true });
          break;
        }
        case 'hero_damaged': {
          this.binder.flash(ev['hero_id'] as string, snap.simElapsed);
          const h = snap.heroes.find((hh) => hh.id === ev['hero_id']);
          if (h) this.vfx.spawn('hit-spark', toV3(h.pos, 1.3), { scale: 0.7, life: 0.18 });
          break;
        }
        case 'placeable_created':
          this.audio.purchase();
          break;
        case 'purchase_rejected':
          this.ui.rejectGhost();
          this.audio.reject();
          break;
        case 'placeable_sold':
          this.audio.purchase();
          break;
        case 'monster_killed': {
          const id = ev['monster_id'] as string;
          this.audio.monsterDeath(this.monsterTypeById.get(id));
          this.monsterTypeById.delete(id);
          break;
        }
        case 'match_defeat':
          this.audio.stopMusic(0.6);
          this.audio.defeat();
          break;
        case 'level_up':
          if (ev['hero_id'] === this.authority?.playerId) this.audio.levelUp();
          break;
        case 'host_left':
          this.ui.toast('the host left — match over', 'danger');
          this.leaveToTitle();
          break;
        case 'connection_lost':
          if (this.authority) {
            this.ui.toast('connection lost', 'danger');
            this.leaveToTitle();
          }
          break;
      }
    }
  }

  /**
   * Which way the hero shoots this frame.
   *
   * Mouse: at the cursor — the cursor IS the aim, and the reticle says so.
   *
   * Touch: along the way the hero is already FACING, which is the way the move
   * stick last pushed. A thumb cannot hover, so the alternative (aim at the
   * point you tapped) forces the player to tap somewhere other than the button
   * they are trying to press, and to aim and fire with one gesture. Steering
   * with the left thumb and tapping attack with the right is the twin-stick
   * shape people already expect, and it keeps the two thumbs independent.
   */
  private aimVector(pos: readonly [number, number], facing: number): [number, number] {
    if (this.touch) return headingAim(this.input.moveDir(), facing);
    const cursor = this.input.cursorGround;
    return [cursor[0] - pos[0], cursor[1] - pos[1]];
  }

  /** Every shot that actually fired this frame gets feedback — muzzle flash,
   * recoil punch, and (on a miss) a tracer along the aim line, so shooting
   * visibly points at the cursor even when nothing is hit. The cadence rule
   * stays in the sim; we only watch `lastBasicAttackAt` move. */
  private shotFeedback(events: SimEvent[], snap: StateSnapshot, ownId: string): void {
    const damagedBy = new Set(
      events.filter((e) => e.type === 'monster_damaged').map((e) => e['by'] as string),
    );
    for (const h of snap.heroes) {
      const prev = this.lastShotAt.get(h.id);
      const fired =
        prev !== undefined && h.lastBasicAttackAt !== null && h.lastBasicAttackAt !== prev;
      this.lastShotAt.set(h.id, h.lastBasicAttackAt);
      if (!fired || !h.alive) continue;
      const dir = new Vector3(Math.cos(h.facing), 0, Math.sin(h.facing));
      const muzzle = toV3(h.pos, 1.1).add(dir.scale(0.5));
      this.vfx.spawn('muzzle-flash', muzzle, { scale: 0.7, life: 0.08 });
      this.binder.punch(h.id, snap.simElapsed, h.facing + Math.PI, 0.2, 0.16);
      if (!damagedBy.has(h.id)) {
        const range = HEROES[h.heroClass].basic.range;
        this.vfx.tracer(muzzle, toV3(h.pos, 1.0).add(dir.scale(range)));
      }
      if (h.id === ownId) this.audio.shot(h.heroClass);
    }
  }

  /** Feel: knockback nudge — visual-only micro offset on hit (R-64). */
  private nudge(entityId: string, snap: StateSnapshot): void {
    void entityId;
    void snap; // the flash carries most of the feel; positional nudge is sim-side (stampede)
  }

  private followCamera(snap: StateSnapshot, ownId: string, dt: number): void {
    const hero = snap.heroes.find((h) => h.id === ownId);
    const target = hero ? toV3(hero.pos, 0) : Vector3.Zero();
    // Dead-hero spectate: follow a living ally if own hero is down (R-33).
    if (hero && !hero.alive) {
      const ally = snap.heroes.find((h) => h.alive);
      if (ally) target.copyFrom(toV3(ally.pos, 0));
    }
    if (snap.phase === 'planning') target.addInPlace(this.camPan);
    const t = Math.min(1, dt * 5);
    this.env.camera.target = Vector3.Lerp(this.env.camera.target, target, t);
  }

  private updateTunnelPulse(snap: StateSnapshot, a: Authority): void {
    const planning = snap.phase === 'planning' && !this.interstitialActive;
    const active = planning ? new Set(a.upcomingTunnelIds()) : new Set<string>();
    const pulse = 0.55 + 0.35 * Math.sin(this.wallClock * 5);
    for (const [id, ring] of this.env.tunnelMarkers) {
      const on = active.has(`tunnel_${id}`) || active.has(id);
      ring.visibility = on ? pulse : 0;
      if (on) {
        const s2 = 0.9 + 0.12 * Math.sin(this.wallClock * 5);
        ring.scaling.set(s2, s2, s2);
      }
    }
    // Lost hotspots go dark (R-12): kill their window glow + lantern.
    for (const hs of snap.hotspots) {
      // shelter loss reads via facadeEmissives + lostMarkers + the light —
      // window-band planes share township materials and are never toggled
      const light = this.scene.getLightByName(`light_${hs.id}`);
      if (light) light.setEnabled(hs.civilians > 0);
      this.env.lostMarkers.get(hs.id)?.setEnabled(hs.civilians === 0); // R-12 marking
      // shelter presence markers (string lights + amber ring) die with it
      for (const marker of this.env.shelterMarkers.get(hs.id) ?? []) {
        marker.setEnabled(hs.civilians > 0);
      }
      // strict swap: civilian silhouettes vanish and windows go dark on loss
      const fac = this.env.facadeEmissives.get(hs.id);
      if (fac) {
        const lost = hs.civilians === 0;
        const wanted = lost ? fac.plain : (fac.inhabited ?? fac.plain);
        if (fac.mat.emissiveTexture !== wanted) fac.mat.emissiveTexture = wanted;
        fac.mat.emissiveColor = lost ? Color3.FromHexString('#241209') : Color3.FromHexString('#ffb347');
      }
    }
  }

  /** T-24: mouse ray → ghost placement / sell during planning. */
  private updatePlanningPointer(
    snap: StateSnapshot,
    a: Authority,
    click: [number, number] | null,
  ): void {
    const planning = snap.phase === 'planning' && !this.interstitialActive;
    if (!planning) {
      this.clearGhost();
      this.hoveredPlaceableId = null;
      return;
    }

    const cursor = this.input.cursorGround;

    // hovered placeable (for the sell tooltip)
    this.hoveredPlaceableId = null;
    let bestD = 1.4;
    for (const pl of snap.placeables) {
      if (!pl.exists) continue;
      const d = Math.hypot(pl.pos[0] - cursor[0], pl.pos[1] - cursor[1]);
      if (d < bestD) {
        bestD = d;
        this.hoveredPlaceableId = pl.id;
      }
    }
    if (this.hoveredPlaceableId) {
      // project placeable position to screen for the tooltip
      const pl = snap.placeables.find((p) => p.id === this.hoveredPlaceableId)!;
      const projected = Vector3.Project(
        toV3(pl.pos, 1.2),
        Matrix.Identity(),
        this.scene.getTransformMatrix(),
        this.env.camera.viewport.toGlobal(this.engine.getRenderWidth(), this.engine.getRenderHeight()),
      );
      this.ui.placeSellTip(projected.x, projected.y);
    }

    // ghost decal + range ring (art/ui/world/, asset-track drop #2)
    if (this.selectedShopItem) {
      if (!this.ghost) {
        this.ghost = MeshBuilder.CreatePlane('ghost', { size: 2.6 }, this.scene);
        this.ghost.rotation.x = Math.PI / 2;
        this.ghost.isPickable = false;
        const mat = new StandardMaterial('ghost_mat', this.scene);
        mat.diffuseColor = Color3.Black();
        mat.emissiveColor = Color3.White();
        mat.disableLighting = true;
        mat.disableDepthWrite = true;
        mat.alphaMode = 1; // additive
        this.ghost.material = mat;
        this.rangeRing = MeshBuilder.CreatePlane('ghost_range', { size: 1 }, this.scene);
        this.rangeRing.rotation.x = Math.PI / 2;
        this.rangeRing.isPickable = false;
        const rmat = new StandardMaterial('ghost_range_mat', this.scene);
        const rtex = this.uiWorldTexture('/art/ui/world/range-ring_v1_512.png');
        if (rtex) {
          rmat.emissiveTexture = rtex;
          rmat.opacityTexture = rtex;
        }
        rmat.diffuseColor = Color3.Black();
        rmat.emissiveColor = Color3.FromHexString('#c9762f');
        rmat.disableLighting = true;
        rmat.disableDepthWrite = true;
        rmat.alphaMode = 1;
        this.rangeRing.material = rmat;
        // Both markers draw last, in their own group, with the depth buffer
        // cleared first (unlike the card groups, which keep world depth so
        // buildings still occlude characters). These are 6-8cm decals: under
        // normal depth testing ANYTHING standing on the tile under the cursor
        // hid them — a home, a shelter, the muster pad — so the indicator that
        // tells you where the turret is about to land silently vanished on
        // exactly the tiles you most need to judge. A placement marker is UI:
        // it always shows.
        this.ghost.renderingGroupId = PLACEMENT_MARKER_GROUP;
        this.rangeRing.renderingGroupId = PLACEMENT_MARKER_GROUP;
      }
      this.ghost.position = toV3(cursor, 0.08);
      const verdict = validatePlacementZone(cursor, snap.placeables);
      this.ghostValid = verdict.valid;
      const mat = this.ghost.material as StandardMaterial;
      const tex = this.uiWorldTexture(
        verdict.valid ? '/art/ui/world/ghost-valid_v1_256.png' : '/art/ui/world/ghost-invalid_v1_256.png',
      );
      if (tex) {
        mat.emissiveTexture = tex;
        mat.opacityTexture = tex;
        mat.emissiveColor = Color3.White();
      } else {
        mat.emissiveColor = verdict.valid ? Color3.FromHexString('#c9762f') : Color3.FromHexString('#c0392b');
      }
      // Radius comes from the spec, never a second hand-written table: the
      // old one drew a turret at 8 when it shot 7, and drew nothing for a
      // colonist, so the ring you aimed with disagreed with the rule.
      const range = previewRadius(this.selectedShopItem as PlaceableType);
      if (this.rangeRing) {
        this.rangeRing.setEnabled(range > 0);
        if (range > 0) {
          this.rangeRing.position = toV3(cursor, 0.06);
          this.rangeRing.scaling.setAll(range * 2);
        }
      }
    } else {
      this.clearGhost();
    }

    if (click) {
      if (this.selectedShopItem) {
        a.purchase(this.selectedShopItem, click);
      } else if (this.hoveredPlaceableId) {
        a.sell(this.hoveredPlaceableId);
        this.hoveredPlaceableId = null;
      }
    }
  }
}

function emptySnapshot(): StateSnapshot {
  return {
    phase: 'lobby', status: 'lobby', simElapsed: 0, planningStartedAt: 0,
    wave: { number: 0, livingMonsterIds: [], spawnQueue: [], nextSpawnAt: null, bountyEarnedThisWave: 0 },
    team: { scrip: 0, scripSpent: 0 }, killsByPlayer: {},
    heroes: [], monsters: [], hotspots: [], placeables: [], players: [], profiles: [],
  };
}

// GameShell (T-19/T-22): constructs engine, scene, binder, input, UI, and
// pumps the authority every frame. All game rules live behind the Authority
// seam; this file is wiring.

import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { validatePlacementZone, type SimEvent, type StateSnapshot } from '@red-hollow/sim';
import { buildEnvironment, toV3, type EnvironmentHandles } from './scene/environment.js';
import { ArtResolver, ChainResolver, PlaceholderResolver } from './art/resolver.js';
import { MatchViewBinder } from './view/binder.js';
import { InputController } from './input/input.js';
import { UIController } from './ui/screens.js';
import { FeelAudio } from './feel/audio.js';
import { SoloAuthority } from './authority/solo.js';
import type { Authority } from './authority/authority.js';

export interface CoopConnector {
  host(callsign: string): Promise<Authority>;
  join(callsign: string, code: string): Promise<Authority>;
}

export class GameShell {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly env: EnvironmentHandles;
  readonly binder: MatchViewBinder;
  readonly input: InputController;
  readonly ui: UIController;
  readonly audio = new FeelAudio();

  authority: Authority | null = null;
  private selectedShopItem: string | null = null;
  private ghost: Mesh | null = null;
  private ghostValid: boolean | null = null;
  private hoveredPlaceableId: string | null = null;
  private interstitialActive = false;
  private lastSnapshot: StateSnapshot | null = null;
  private wallClock = 0;

  constructor(
    canvas: HTMLCanvasElement,
    uiRoot: HTMLElement,
    private readonly coop: CoopConnector | null,
    engine?: Engine,
  ) {
    this.engine = engine ?? new Engine(canvas, true, { adaptToDeviceRatio: true });
    this.scene = new Scene(this.engine);
    this.env = buildEnvironment(this.scene, { lite: typeof location !== 'undefined' && new URLSearchParams(location.search).has('lite') });
    this.binder = new MatchViewBinder(
      this.scene,
      new ChainResolver([new ArtResolver(), new PlaceholderResolver()]),
      this.env.glow,
      Math.PI / 2 - this.env.camera.beta, // cards tilt back by the camera pitch
    );
    this.input = new InputController(this.scene, this.env.camera);
    this.input.attach(canvas);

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
        this.setAuthority(new SoloAuthority(callsign));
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
        this.selectedShopItem = type;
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
        const probe = new SoloAuthority(localStorage.getItem('red-hollow/callsign') ?? 'drifter');
        return probe.fetchLeaderboard();
      },
      peekProfile: (callsign) => SoloAuthority.peekProfile(callsign),
      setVolume: (v) => this.audio.setVolume(v),
    });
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
    window.addEventListener('resize', () => this.engine.resize());
  }

  private setAuthority(a: Authority): void {
    this.authority = a;
    this.interstitialActive = false;
    this.selectedShopItem = null;
  }

  private leaveToTitle(): void {
    this.authority?.leave();
    this.authority = null;
    this.binder.sync(emptySnapshot(), 0);
    this.clearGhost();
    this.ui.resetToTitle();
  }

  private clearGhost(): void {
    this.ghost?.dispose(false, true);
    this.ghost = null;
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
      else this.ui.toggleEsc();
    }
    if (edges.l) this.ui.toggleLevelup();

    if (hero) {
      const cursor = this.input.cursorGround;
      const aim: [number, number] = [cursor[0] - hero.pos[0], cursor[1] - hero.pos[1]];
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
    const snap = a.snapshot();
    this.lastSnapshot = snap;
    const events = a.drainEvents();
    this.reactToEvents(events, snap);

    this.binder.sync(snap, snap.simElapsed);
    this.followCamera(snap, a.playerId, dt);
    this.updateTunnelPulse(snap, a);
    this.updatePlanningPointer(snap, a, edges.click);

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
    for (const ev of events) {
      switch (ev.type) {
        case 'wave_complete':
          this.interstitialActive = true;
          this.ui.updateInterstitial(this.authority!.interstitial());
          this.audio.waveClear();
          break;
        case 'planning_started':
          this.interstitialActive = false;
          break;
        case 'combat_started':
          this.selectedShopItem = null;
          this.clearGhost();
          this.audio.waveStart();
          break;
        case 'monster_damaged':
          this.binder.flash(ev['monster_id'] as string, snap.simElapsed);
          this.audio.hit();
          this.nudge(ev['monster_id'] as string, snap);
          break;
        case 'hero_damaged':
          this.binder.flash(ev['hero_id'] as string, snap.simElapsed);
          break;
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
        case 'match_defeat':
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
    const t = Math.min(1, dt * 5);
    this.env.camera.target = Vector3.Lerp(this.env.camera.target, target, t);
  }

  private updateTunnelPulse(snap: StateSnapshot, a: Authority): void {
    const planning = snap.phase === 'planning' && !this.interstitialActive;
    const active = planning ? new Set(a.upcomingTunnelIds()) : new Set<string>();
    const pulse = 0.4 + 0.32 * Math.sin(this.wallClock * 5);
    for (const [id, ring] of this.env.tunnelMarkers) {
      const mat = ring.material as StandardMaterial;
      mat.alpha = active.has(`tunnel_${id}`) || active.has(id) ? pulse : 0;
    }
    // Lost hotspots go dark (R-12): kill their window glow + lantern.
    for (const hs of snap.hotspots) {
      const blocks = this.env.hotspotBlocks.get(hs.id);
      if (!blocks) continue;
      const windows = blocks.find((b) => b.name.endsWith('_windows'));
      if (windows) {
        const mat = windows.material as StandardMaterial;
        mat.emissiveColor = hs.civilians > 0 ? Color3.FromHexString('#ffb347') : Color3.FromHexString('#241209');
      }
      const light = this.scene.getLightByName(`light_${hs.id}`);
      if (light) light.setEnabled(hs.civilians > 0);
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

    // ghost
    if (this.selectedShopItem) {
      if (!this.ghost) {
        this.ghost = MeshBuilder.CreateCylinder('ghost', { diameter: 1.4, height: 0.8 }, this.scene);
        const mat = new StandardMaterial('ghost_mat', this.scene);
        mat.alpha = 0.55;
        this.ghost.material = mat;
      }
      this.ghost.position = toV3(cursor, 0.4);
      const verdict = validatePlacementZone(cursor, snap.placeables);
      this.ghostValid = verdict.valid;
      const mat = this.ghost.material as StandardMaterial;
      mat.emissiveColor = verdict.valid ? Color3.FromHexString('#c9762f') : Color3.FromHexString('#c0392b');
      mat.diffuseColor = mat.emissiveColor;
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

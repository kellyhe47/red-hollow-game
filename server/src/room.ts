// HollowRoom (T-11): server-authoritative co-op room. The room is a thin
// transport around MatchSim + MatchHost — commands in, snapshots + events out.
// No game rule lives here (T-10 invariant).

import { Room, type Client } from '@colyseus/core';
import {
  MatchHost,
  MatchSim,
  snapshotMatchState,
  type HeroClass,
} from '@red-hollow/sim';
import { JsonLeaderboardStore, JsonProfileStore } from './stores.js';

interface JoinOptions {
  callsign?: string;
}

interface RosterEntry {
  sessionId: string;
  callsign: string;
  heroClass: HeroClass;
}

interface FrameInput {
  moveDir: [number, number];
  aimDir: [number, number];
  facing: number;
  basicHeld: boolean;
}

const TICK_MS = 50;
const SNAPSHOT_EVERY = 2; // 10 Hz

export class HollowRoom extends Room {
  maxClients = 4;

  private profiles = new JsonProfileStore();
  private board = new JsonLeaderboardStore();
  private sim!: MatchSim;
  private host!: MatchHost;
  private roster: RosterEntry[] = [];
  private hostSessionId: string | null = null;
  private inputs = new Map<string, FrameInput>();
  private joinCode = '';
  private tickCount = 0;

  onCreate(options: JoinOptions & { joinCode?: string }): void {
    this.joinCode = options.joinCode ?? '';
    this.sim = new MatchSim({ profileStore: this.profiles, leaderboardStore: this.board });
    this.host = new MatchHost(this.sim);
    this.autoDispose = true;

    this.onMessage('pick_class', (client, msg: { cls: string }) => {
      if (this.sim.state.phase !== 'lobby') return;
      const entry = this.roster.find((r) => r.sessionId === client.sessionId);
      if (entry && ['gunslinger', 'rancher', 'sawbones'].includes(msg.cls)) {
        entry.heroClass = msg.cls as HeroClass;
        this.rebuildLobby();
      }
    });

    this.onMessage('ready', (client) => {
      this.host.setPlayerReady(client.sessionId);
    });

    this.onMessage('input', (client, msg: FrameInput) => {
      this.inputs.set(client.sessionId, msg);
    });

    this.onMessage('cast', (client, msg: { slot: 'Q' | 'E'; aimDir: [number, number] }) => {
      this.host.castAbility(client.sessionId, msg.slot, msg.aimDir);
    });

    this.onMessage('purchase', (client, msg: { type: string; pos: [number, number] }) => {
      this.host.purchasePlacement({
        playerId: client.sessionId,
        placeableType: msg.type,
        pos: msg.pos,
      });
    });

    this.onMessage('sell', (client, msg: { placeableId: string }) => {
      this.host.sellPlacement({ playerId: client.sessionId, placeableId: msg.placeableId });
    });

    this.onMessage('spend', (client, msg: { choice: string }) => {
      const entry = this.roster.find((r) => r.sessionId === client.sessionId);
      if (!entry) return;
      this.host.spendSkillPoint({
        accountId: entry.callsign,
        heroId: client.sessionId,
        choice: msg.choice,
      });
    });

    this.onMessage('record_run', (client, msg: { name: string }) => {
      if (client.sessionId !== this.hostSessionId) return;
      if (this.sim.state.phase !== 'defeat') return;
      const outcome = this.host.recordDefeatToLeaderboard({
        partyName: msg.name,
        playerIds: this.roster.map((r) => r.sessionId),
      });
      this.broadcast('recorded', { rows: (outcome.result as { entries: unknown }).entries });
    });

    this.onMessage('rematch', (client) => {
      if (client.sessionId !== this.hostSessionId) return;
      if (this.sim.state.phase !== 'defeat') return;
      this.host.resetMatch(); // R-07: same lobby, classes retained, profiles persist
    });

    this.setSimulationInterval(() => this.tick(TICK_MS / 1000), TICK_MS);
  }

  private rebuildLobby(): void {
    this.host.setupMatch(
      this.roster.map((r) => ({
        playerId: r.sessionId,
        callsign: r.callsign,
        accountId: r.callsign,
        heroClass: r.heroClass,
        profile: this.profiles.load(r.callsign) ?? undefined,
      })),
    );
  }

  onJoin(client: Client, options: JoinOptions): void {
    if (this.sim.state.phase !== 'lobby') {
      throw new Error('match already in progress — no mid-match joins');
    }
    const callsign = (options.callsign ?? 'drifter').trim().slice(0, 16) || 'drifter';
    this.roster.push({ sessionId: client.sessionId, callsign, heroClass: 'gunslinger' });
    if (!this.hostSessionId) this.hostSessionId = client.sessionId;
    this.rebuildLobby();
    client.send('welcome', {
      playerId: client.sessionId,
      joinCode: this.joinCode,
      hostId: this.hostSessionId,
    });
    this.pushState();
  }

  onLeave(client: Client): void {
    const idx = this.roster.findIndex((r) => r.sessionId === client.sessionId);
    if (idx >= 0 && this.sim.state.phase === 'lobby') {
      this.roster.splice(idx, 1);
      if (this.roster.length > 0) this.rebuildLobby();
    } else {
      this.host.setPlayerDisconnected(client.sessionId); // R-53
      this.inputs.delete(client.sessionId);
    }
    if (client.sessionId === this.hostSessionId) {
      // v1: no host migration — match ends for all (wireframe cross-cutting state)
      this.broadcast('host_left', {});
      for (const c of this.clients) {
        if (c.sessionId !== client.sessionId) c.leave();
      }
    }
  }

  private tick(dt: number): void {
    const st = this.sim.state;
    if (st.phase === 'combat') {
      for (const [sessionId, input] of this.inputs) {
        const hero = st.heroes.get(sessionId);
        if (!hero?.alive) continue;
        if (input.moveDir[0] !== 0 || input.moveDir[1] !== 0) {
          this.host.moveHero(sessionId, input.moveDir, dt);
        }
        this.host.setHeroFacing(sessionId, input.facing);
        if (input.basicHeld) this.host.basicAttack(sessionId, input.aimDir);
      }
    }
    this.host.step(dt);
    this.tickCount++;
    const events = this.host.drainEvents();
    if (events.length > 0 || this.tickCount % SNAPSHOT_EVERY === 0) {
      this.pushState(events);
    }
  }

  private pushState(events: unknown[] = []): void {
    this.broadcast('frame', {
      snap: snapshotMatchState(this.sim.state),
      events,
      tunnels: this.sim.upcomingEntryTunnels().tunnel_ids,
      interstitial: this.sim.interstitialData(),
      hostId: this.hostSessionId,
    });
  }
}

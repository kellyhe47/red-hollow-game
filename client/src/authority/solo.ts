// Solo authority: the sim + host loop run in-browser (R-50). Same command
// surface the Colyseus room exposes for co-op — the shell can't tell them apart.

import {
  MatchHost,
  MatchSim,
  snapshotMatchState,
  type HeroClass,
  type LeaderboardEntry,
  type SimEvent,
  type StateSnapshot,
} from '@red-hollow/sim';
import type { Authority, FrameInput, LeaderboardRow, LobbyView } from './authority.js';
import { LocalLeaderboardStore, LocalProfileStore } from './local-stores.js';

/** The server-side board (R-45). Solo play is client-authoritative (R-50), so
 * the run is simulated here and submitted afterwards; `CoopConnector` satisfies
 * this shape. Absent or unreachable, solo falls back to the in-browser board. */
export interface RemoteBoard {
  submitRun(entry: LeaderboardEntry): Promise<LeaderboardRow[]>;
  fetchLeaderboard(): Promise<LeaderboardRow[]>;
}

export class SoloAuthority implements Authority {
  readonly mode = 'solo' as const;
  readonly playerId = 'p1';
  readonly callsign: string;

  private readonly sim: MatchSim;
  private readonly host: MatchHost;
  private readonly profiles = new LocalProfileStore();
  private readonly board = new LocalLeaderboardStore();
  private heroClass: HeroClass = 'gunslinger';
  private input: FrameInput = { moveDir: [0, 0], aimDir: [1, 0], facing: 0, basicHeld: false };
  private inMatch = false;

  constructor(
    callsign: string,
    private readonly remote?: RemoteBoard,
  ) {
    this.callsign = callsign;
    this.sim = new MatchSim({
      profileStore: this.profiles,
      leaderboardStore: this.board,
    });
    this.host = new MatchHost(this.sim);
    this.setup();
  }

  private setup(): void {
    const saved = this.profiles.load(this.callsign);
    this.host.setupMatch([
      {
        playerId: this.playerId,
        callsign: this.callsign,
        accountId: this.callsign, // profile keyed by callsign (R-44)
        heroClass: this.heroClass,
        profile: saved ?? undefined,
      },
    ]);
    this.inMatch = true;
  }

  step(dt: number): void {
    if (!this.inMatch) return;
    const st = this.sim.state;
    if (st.phase === 'combat') {
      const hero = st.heroes.get(this.playerId);
      if (hero?.alive) {
        if (this.input.moveDir[0] !== 0 || this.input.moveDir[1] !== 0) {
          this.host.moveHero(this.playerId, this.input.moveDir, dt);
        }
        this.host.setHeroFacing(this.playerId, this.input.facing);
        if (this.input.basicHeld) {
          this.host.basicAttack(this.playerId, this.input.aimDir);
        }
      }
    }
    this.host.step(dt);
  }

  snapshot(): StateSnapshot {
    return snapshotMatchState(this.sim.state);
  }

  drainEvents(): SimEvent[] {
    return this.host.drainEvents();
  }

  lobby(): LobbyView {
    return {
      joinCode: null, // solo: no code to share
      players: [...this.sim.state.players.values()].map((p) => ({
        id: p.id,
        callsign: p.callsign,
        heroClass: p.heroClass,
        ready: p.ready,
      })),
      isHost: true,
    };
  }

  pickClass(heroClass: string): void {
    if (this.sim.state.phase !== 'lobby') return;
    this.heroClass = heroClass as HeroClass;
    this.setup(); // rebuild the lobby hero with the picked class
  }

  ready(): void {
    this.host.setPlayerReady(this.playerId);
  }

  setInput(input: FrameInput): void {
    this.input = input;
  }

  castAbility(slot: 'Q' | 'E', aimDir: [number, number]): void {
    this.host.castAbility(this.playerId, slot, aimDir);
  }

  purchase(type: string, pos: [number, number]): void {
    this.host.purchasePlacement({ playerId: this.playerId, placeableType: type, pos });
  }

  sell(placeableId: string): void {
    this.host.sellPlacement({ playerId: this.playerId, placeableId });
  }

  spendSkillPoint(choice: string): void {
    this.host.spendSkillPoint({ accountId: this.callsign, heroId: this.playerId, choice });
  }

  async recordDefeat(partyName: string): Promise<LeaderboardRow[]> {
    const outcome = this.host.recordDefeatToLeaderboard({
      partyName,
      playerIds: [this.playerId],
    });
    const local = (outcome.result as { entries: LeaderboardRow[] }).entries;
    // R-45: one board shared by solo and party runs. The sim has just written
    // the run to the in-browser store, which is the offline copy (R-50) — the
    // board everyone else sees lives on the server, so submit there too.
    const entry = this.board.all().at(-1);
    if (this.remote && entry) {
      try {
        return await this.remote.submitRun(entry);
      } catch {
        // server unreachable: the run is still in the local board
      }
    }
    return local;
  }

  async fetchLeaderboard(): Promise<LeaderboardRow[]> {
    if (this.remote) {
      try {
        return await this.remote.fetchLeaderboard();
      } catch {
        // server unreachable — show the in-browser board
      }
    }
    return this.localRows();
  }

  private localRows(): LeaderboardRow[] {
    return this.board
      .all()
      .sort((a, b) => b.wave_reached - a.wave_reached || (a.name < b.name ? -1 : 1))
      .map((e, i) => ({ rank: i + 1, ...e }));
  }

  rematch(): void {
    this.host.resetMatch();
  }

  leave(): void {
    this.inMatch = false;
  }

  upcomingTunnelIds(): string[] {
    return this.sim.upcomingEntryTunnels().tunnel_ids;
  }

  interstitial(): { wave: number; bounty_earned: number; civilians_remaining: number } {
    return this.sim.interstitialData();
  }

  /** S1 profile peek: lifetime level/XP for a callsign, from local storage. */
  static peekProfile(callsign: string): { level: number; lifetimeXp: number } | null {
    const p = new LocalProfileStore().load(callsign);
    return p ? { level: p.level, lifetimeXp: p.lifetimeXp } : null;
  }
}

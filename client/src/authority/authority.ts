// Authority seam: the UI and view layers talk to this interface only, so solo
// (in-browser sim, R-50) and co-op (Colyseus room) are interchangeable.

import type { SimEvent, StateSnapshot } from '@red-hollow/sim';

export interface FrameInput {
  moveDir: [number, number];
  aimDir: [number, number];
  facing: number;
  basicHeld: boolean;
}

export interface LobbyView {
  joinCode: string | null;
  players: { id: string; callsign: string; heroClass: string | null; ready: boolean }[];
  isHost: boolean;
}

export interface LeaderboardRow {
  rank: number;
  name: string;
  members: string[];
  wave_reached: number;
}

export interface Authority {
  readonly mode: 'solo' | 'coop';
  readonly playerId: string;
  readonly callsign: string;

  /** Solo pumps the host loop; co-op no-ops (the server drives the sim). */
  step(dt: number): void;
  snapshot(): StateSnapshot;
  drainEvents(): SimEvent[];
  lobby(): LobbyView;

  pickClass(heroClass: string): void;
  ready(): void;
  setInput(input: FrameInput): void;
  castAbility(slot: 'Q' | 'E', aimDir: [number, number]): void;
  purchase(type: string, pos: [number, number]): void;
  sell(placeableId: string): void;
  spendSkillPoint(choice: string): void;
  recordDefeat(partyName: string): Promise<LeaderboardRow[]>;
  fetchLeaderboard(): Promise<LeaderboardRow[]>;
  rematch(): void;
  leave(): void;
  upcomingTunnelIds(): string[];
  interstitial(): { wave: number; bounty_earned: number; civilians_remaining: number };
}

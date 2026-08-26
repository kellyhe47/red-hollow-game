// Plain-object snapshot of MatchState — the replication surface. The shell
// renders from this (never from sim internals); the server broadcasts it.

import type { MatchState } from './types.js';
import type {
  HeroState,
  HotspotState,
  MonsterState,
  PlaceableState,
  PlayerState,
  ProfileState,
  WaveState,
} from './types.js';

export interface StateSnapshot {
  phase: string;
  status: string;
  simElapsed: number;
  planningStartedAt: number;
  wave: WaveState;
  team: { scrip: number; scripSpent: number };
  killsByPlayer: Record<string, number>;
  heroes: HeroState[];
  monsters: MonsterState[];
  hotspots: HotspotState[];
  placeables: PlaceableState[];
  players: PlayerState[];
  profiles: ProfileState[];
}

export function snapshotMatchState(state: MatchState): StateSnapshot {
  return JSON.parse(
    JSON.stringify({
      phase: state.phase,
      status: state.status,
      simElapsed: state.simElapsed,
      planningStartedAt: state.planningStartedAt,
      wave: state.wave,
      team: state.team,
      killsByPlayer: state.killsByPlayer,
      heroes: [...state.heroes.values()],
      monsters: [...state.monsters.values()],
      hotspots: [...state.hotspots.values()],
      placeables: [...state.placeables.values()],
      players: [...state.players.values()],
      profiles: [...state.profiles.values()],
    }),
  ) as StateSnapshot;
}

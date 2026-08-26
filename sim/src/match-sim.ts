// MatchSim — the single authority for every fixture-covered rule (R-51).
// Commands mutate MatchState and return a CommandOutcome carrying the three
// observation surfaces the golden fixtures assert on. Executed by the
// server room authority (co-op) or in-browser (solo); never forked.

import { DEFAULT_CONFIG, type SimConfig } from './config/sim-config.js';
import { MONSTERS } from './config/monsters.js';
import { HEROES } from './config/heroes.js';
import { PLACEABLES } from './config/placeables.js';
import { Recorder, type CommandOutcome } from './recorder.js';
import { StraightLineOracle, type IPathOracle } from './path-oracle.js';
import type { ILeaderboardStore, IProfileStore } from './stores.js';
import { MemoryLeaderboardStore, MemoryProfileStore } from './stores.js';
import {
  createMatchState,
  distance,
  type AbilitySlot,
  type MatchState,
  type Vec2,
} from './types.js';

export class NotImplementedError extends Error {
  constructor(operation: string) {
    super(`NotImplemented: ${operation}`);
    this.name = 'NotImplemented';
  }
}

export interface MatchSimDeps {
  config?: Partial<SimConfig>;
  pathOracle?: IPathOracle;
  profileStore?: IProfileStore;
  leaderboardStore?: ILeaderboardStore;
}

export interface HotspotAttackRequest {
  attackerId: string;
  damage: number;
  targetId: string;
}

export interface MonsterKillRequest {
  monsterId: string;
  killerHeroId: string | null;
}

export interface PurchaseRequest {
  playerId: string;
  placeableType: string;
  pos: Vec2;
  zoneValid: boolean;
}

export interface SellRequest {
  playerId: string;
  placeableId: string;
}

export interface AbilityRequest {
  casterId: string;
  ability: string;
  targetId?: string;
}

export interface HeroDamageRequest {
  attackerId: string;
  damage: number;
  targetId: string;
}

export interface KillXpRequest {
  heroId: string;
  accountId: string;
  bounty: number;
}

export interface SpendSkillPointRequest {
  accountId: string;
  heroId: string;
  choice: string;
}

export interface TriggerPlaceableRequest {
  placeableId: string;
  monsterId: string;
}

export interface HeroAttackRequest {
  attackerId: string;
  damage: number;
  /** Entity ids crossed by the aim line, nearest first (shell geometry). */
  entitiesOnLine: string[];
}

export interface DefeatRecordRequest {
  partyName: string;
  playerIds: string[];
}

export class MatchSim {
  readonly state: MatchState;
  readonly config: SimConfig;
  pathOracle: IPathOracle;
  readonly profileStore: IProfileStore;
  readonly leaderboardStore: ILeaderboardStore;

  constructor(deps: MatchSimDeps = {}) {
    this.state = createMatchState();
    this.config = { ...DEFAULT_CONFIG, ...deps.config };
    this.pathOracle = deps.pathOracle ?? new StraightLineOracle();
    this.profileStore = deps.profileStore ?? new MemoryProfileStore();
    this.leaderboardStore = deps.leaderboardStore ?? new MemoryLeaderboardStore();
  }

  // -- T-02: monster AI -----------------------------------------------------

  selectTarget(monsterId: string): CommandOutcome {
    throw new NotImplementedError('select_target');
  }

  // -- T-03: hotspots + defeat ----------------------------------------------

  applyHotspotAttack(req: HotspotAttackRequest): CommandOutcome {
    throw new NotImplementedError('apply_hotspot_attack');
  }

  // -- T-04: match FSM / waves ----------------------------------------------

  recordMonsterKill(req: MonsterKillRequest): CommandOutcome {
    throw new NotImplementedError('record_monster_kill');
  }

  beginPlanningPhase(): CommandOutcome {
    throw new NotImplementedError('begin_planning_phase');
  }

  setPlayerReady(playerId: string): CommandOutcome {
    throw new NotImplementedError('set_player_ready');
  }

  // -- T-05: economy --------------------------------------------------------

  purchasePlacement(req: PurchaseRequest): CommandOutcome {
    throw new NotImplementedError('purchase_placement');
  }

  sellPlacement(req: SellRequest): CommandOutcome {
    throw new NotImplementedError('sell_placement');
  }

  // -- T-06: placeable effects ----------------------------------------------

  triggerPlaceable(req: TriggerPlaceableRequest): CommandOutcome {
    throw new NotImplementedError('trigger_placeable');
  }

  turretTick(turretId: string): CommandOutcome {
    throw new NotImplementedError('turret_tick');
  }

  // -- T-07: hero damage / respawn / friendly fire --------------------------

  applyHeroDamage(req: HeroDamageRequest): CommandOutcome {
    throw new NotImplementedError('apply_hero_damage');
  }

  resolveHeroAttack(req: HeroAttackRequest): CommandOutcome {
    throw new NotImplementedError('resolve_hero_attack');
  }

  // -- T-08: abilities / status effects -------------------------------------

  applyAbility(req: AbilityRequest): CommandOutcome {
    throw new NotImplementedError('apply_ability');
  }

  tickStatusEffects(): CommandOutcome {
    throw new NotImplementedError('tick_status_effects');
  }

  // -- T-09: progression + leaderboard --------------------------------------

  awardKillXp(req: KillXpRequest): CommandOutcome {
    throw new NotImplementedError('award_kill_xp');
  }

  spendSkillPoint(req: SpendSkillPointRequest): CommandOutcome {
    throw new NotImplementedError('spend_skill_point');
  }

  recordDefeatToLeaderboard(req: DefeatRecordRequest): CommandOutcome {
    throw new NotImplementedError('record_defeat_to_leaderboard');
  }
}

export { MONSTERS, HEROES, PLACEABLES, distance };
export type { SimConfig };

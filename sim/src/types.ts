// Core state model for The Red Hollow simulation.
// Pure data — no engine, DOM, or Node imports anywhere in this package.

export type Vec2 = readonly [number, number];

export type MatchPhase = 'lobby' | 'planning' | 'combat' | 'defeat';

export type MonsterType =
  | 'shambler'
  | 'ravager'
  | 'spitter'
  | 'burrower'
  | 'bull_behemoth';

export type HeroClass = 'gunslinger' | 'rancher' | 'sawbones';

export type PlaceableType =
  | 'colonist'
  | 'spike_trap'
  | 'dynamite_trap'
  | 'turret'
  | 'med_station';

export type AbilitySlot = 'Q' | 'E';

export interface StatusEffect {
  type: string;
  expires_at: number;
}

export interface MonsterState {
  id: string;
  type: MonsterType;
  pos: Vec2;
  hp: number;
  maxHp: number;
  alive: boolean;
  damage: number;
  bounty: number;
  baseSpeed: number;
  currentSpeed: number;
  targetId: string | null;
  statusEffects: StatusEffect[];
  lastAttackAt: number | null;
  /** Player credited for the last damage (kill credit: R-40; turret → placer). */
  lastCreditPlayerId: string | null;
  /** Defender (colonist/turret) that last shot this monster, and when — a
   * monster under fire turns on whatever is shooting it even from outside the
   * proximity aggro radius (DEC-031). Both clear when the memory lapses. */
  lastShotByDefenderId: string | null;
  lastShotByDefenderAt: number | null;
}

export interface HeroState {
  id: string;
  playerId: string;
  accountId: string;
  heroClass: HeroClass;
  pos: Vec2;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number | null;
  /** Aim direction in radians (faces mouse cursor; shell-supplied). */
  facing: number;
  /** sim_elapsed of the last damage taken — drives out-of-combat regen. */
  lastDamagedAt: number | null;
  /** Counts basics for the Gunslinger every-4th-crit passive. */
  basicAttackCounter: number;
  /** Ability ranks for this match: 0 = locked, 1..3 = rank. */
  abilities: Record<AbilitySlot, number>;
  /** sim_elapsed when each ability comes off cooldown. */
  cooldownUntil: Record<AbilitySlot, number>;
  statusEffects: StatusEffect[];
  lastBasicAttackAt: number | null;
}

export interface HotspotState {
  id: string;
  pos: Vec2;
  civilians: number;
}

export interface PlaceableState {
  id: string;
  type: PlaceableType;
  pos: Vec2;
  exists: boolean;
  purchaseCost: number;
  placedBy: string;
  /** Lifespan of anything monsters can attack: colonists, turrets (DEC-030). */
  hp: number | null;
  maxHp: number | null;
  /** Spike traps only. */
  triggersRemaining: number | null;
  /** Output budget — med stations spend it in HP restored (DEC-030). */
  budgetRemaining: number | null;
  budgetMax: number | null;
  /** The post a mobile defender was placed on; it leashes to this (DEC-030).
   * `pos` is the live position and drifts as the colonist advances. */
  placementPos: Vec2;
  lastFiredAt: number | null;
}

export interface PlayerState {
  id: string;
  callsign: string;
  accountId: string;
  heroClass: HeroClass | null;
  ready: boolean;
  connected: boolean;
}

export interface ProfileState {
  accountId: string;
  lifetimeXp: number;
  level: number;
  skillPoints: number;
  /** Ability allocations for the class being played this match. */
  abilities: Record<AbilitySlot, number>;
}

export interface WaveState {
  number: number;
  livingMonsterIds: string[];
  /** Monsters authored for this wave but not yet on the field (staggered
   * spawn batches). The wave cannot complete while any remain. */
  spawnQueue: { type: MonsterType; tunnelIndex: number }[];
  /** simElapsed at which the next batch releases. */
  nextSpawnAt: number | null;
  /** Scrip earned during the current/most recent combat phase (S5 interstitial). */
  bountyEarnedThisWave: number;
}

export interface TeamState {
  scrip: number;
  /** Lifetime spend this match (S6 stats; sells refund against it). */
  scripSpent: number;
}

export interface LeaderboardEntry {
  name: string;
  members: string[];
  wave_reached: number;
}

export interface MatchState {
  phase: MatchPhase;
  /** Mirrors phase until defeat; fixtures pin `status: combat -> defeat` (G-008). */
  status: string;
  simElapsed: number;
  planningStartedAt: number;
  monsters: Map<string, MonsterState>;
  heroes: Map<string, HeroState>;
  hotspots: Map<string, HotspotState>;
  placeables: Map<string, PlaceableState>;
  players: Map<string, PlayerState>;
  profiles: Map<string, ProfileState>;
  wave: WaveState;
  team: TeamState;
  /** Kills per player this match (S6 defeat table). */
  killsByPlayer: Record<string, number>;
  nextEntityId: number;
}

export function createMatchState(): MatchState {
  return {
    phase: 'lobby',
    status: 'lobby',
    simElapsed: 0,
    planningStartedAt: 0,
    monsters: new Map(),
    heroes: new Map(),
    hotspots: new Map(),
    placeables: new Map(),
    players: new Map(),
    profiles: new Map(),
    wave: { number: 0, livingMonsterIds: [], spawnQueue: [], nextSpawnAt: null, bountyEarnedThisWave: 0 },
    team: { scrip: 0, scripSpent: 0 },
    killsByPlayer: {},
    nextEntityId: 1,
  };
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Wave table (R-19). Authored waves 1–10; endless procedural scaling beyond
// (DEC-028). Deliberately unfixtured — playtest-tunable config.

import type { MonsterType } from '../types.js';

export interface WaveSpec {
  wave: number;
  /** Counts per monster type. */
  composition: Partial<Record<MonsterType, number>>;
  /** Indices into ColonyMap.entryTunnels that are active this wave (R-14). */
  activeTunnels: number[];
}

// Ramp per PRD: wave 1 ≈ 6 shamblers; spitters from 4 (the measured cliff);
// behemoths from 5; wave 10 ≈ 30 mixed from all 4 tunnels.
export const AUTHORED_WAVES: WaveSpec[] = [
  { wave: 1, composition: { shambler: 6 }, activeTunnels: [0] },
  { wave: 2, composition: { shambler: 6, ravager: 1 }, activeTunnels: [0, 2] },
  { wave: 3, composition: { shambler: 7, ravager: 2 }, activeTunnels: [1, 3] },
  { wave: 4, composition: { shambler: 7, ravager: 2, spitter: 1 }, activeTunnels: [0, 1] },
  { wave: 5, composition: { shambler: 8, ravager: 3, spitter: 2, bull_behemoth: 1 }, activeTunnels: [0, 2] },
  { wave: 6, composition: { shambler: 9, ravager: 3, spitter: 2, burrower: 1 }, activeTunnels: [1, 2, 3] },
  { wave: 7, composition: { shambler: 10, ravager: 4, spitter: 3, burrower: 1, bull_behemoth: 1 }, activeTunnels: [0, 1, 2] },
  { wave: 8, composition: { shambler: 11, ravager: 4, spitter: 3, burrower: 2, bull_behemoth: 1 }, activeTunnels: [0, 1, 3] },
  { wave: 9, composition: { shambler: 12, ravager: 5, spitter: 4, burrower: 2, bull_behemoth: 2 }, activeTunnels: [0, 1, 2, 3] },
  { wave: 10, composition: { shambler: 12, ravager: 6, spitter: 5, burrower: 3, bull_behemoth: 4 }, activeTunnels: [0, 1, 2, 3] },
];

export interface EndlessScaling {
  /** Per-wave multiplicative count growth past the authored table. */
  countGrowthPerWave: number;
  /** The late-game mix procedural waves draw from (fractions, sum 1). */
  lateMix: Partial<Record<MonsterType, number>>;
  /** All tunnels active past the authored table. */
  activeTunnels: number[];
}

/** Per extra player past the first, monster counts scale by this factor
 * (co-op pressure scaling): 1 player ×1, 2 players ×1.5, 3 ×2.25, 4 ×3.375. */
export const PLAYER_COUNT_GROWTH = 1.5;

export const ENDLESS_SCALING: EndlessScaling = {
  countGrowthPerWave: 1.12,
  lateMix: { shambler: 0.4, ravager: 0.2, spitter: 0.17, burrower: 0.1, bull_behemoth: 0.13 },
  activeTunnels: [0, 1, 2, 3],
};

function lastAuthored(): WaveSpec {
  return AUTHORED_WAVES[AUTHORED_WAVES.length - 1]!;
}

function totalCount(spec: WaveSpec): number {
  return Object.values(spec.composition).reduce((a, b) => a + (b ?? 0), 0);
}

/**
 * The composition for wave N: authored when N <= table length, otherwise
 * procedurally scaled from the late-game distribution (R-19, DEC-028).
 * Deterministic — same wave always yields the same spec (R-54).
 */
export function waveSpec(wave: number): WaveSpec {
  const authored = AUTHORED_WAVES.find((w) => w.wave === wave);
  if (authored) return authored;
  const base = totalCount(lastAuthored());
  const wavesPast = wave - lastAuthored().wave;
  const total = Math.round(base * Math.pow(ENDLESS_SCALING.countGrowthPerWave, wavesPast));
  const composition: Partial<Record<MonsterType, number>> = {};
  let assigned = 0;
  const entries = Object.entries(ENDLESS_SCALING.lateMix) as [MonsterType, number][];
  for (const [type, frac] of entries) {
    const n = Math.floor(total * frac);
    if (n > 0) composition[type] = n;
    assigned += n;
  }
  // Remainder goes to the swarm baseline so the total is exact.
  if (assigned < total) composition.shambler = (composition.shambler ?? 0) + (total - assigned);
  return { wave, composition, activeTunnels: [...ENDLESS_SCALING.activeTunnels] };
}

/** Monster-count multiplier for a party of `playerCount` (R-19 co-op scaling):
 * 1.5x per extra player past the first. */
export function playerCountMultiplier(playerCount: number): number {
  const extra = Math.max(0, Math.floor(playerCount) - 1);
  return Math.pow(PLAYER_COUNT_GROWTH, extra);
}

/**
 * The wave spec scaled to party size. Solo (or 0/1 players) is the authored
 * table unchanged; each extra player multiplies every type's count by 1.5.
 * Deterministic — same (wave, playerCount) always yields the same spec.
 */
export function waveSpecForPlayers(wave: number, playerCount: number): WaveSpec {
  const spec = waveSpec(wave);
  const mult = playerCountMultiplier(playerCount);
  if (mult === 1) return spec;
  const composition: Partial<Record<MonsterType, number>> = {};
  for (const [type, count] of Object.entries(spec.composition) as [MonsterType, number][]) {
    if (count > 0) composition[type] = Math.max(1, Math.round(count * mult));
  }
  return { ...spec, composition };
}

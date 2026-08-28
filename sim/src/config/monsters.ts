// Monster roster (R-17, DEC-007). Stats live here, not in code.
// Bounty values are fixture-locked (eval/verify_fixtures.py BOUNTIES).

import type { MonsterType } from '../types.js';

export interface MonsterSpec {
  hp: number;
  damage: number;
  speed: number;
  bounty: number;
  /** Attack reach; melee ~1.5, Spitter ranged acid 10 (R-17). */
  attackRange: number;
  /** Body radius in the sim plane — units collide as circles, buildings are
   * inflated by this so the card never overlaps a wall (owner physics rule). */
  radius: number;
  /** Separation mass: heavier bodies yield less when circles overlap. */
  mass: number;
  /** Burrowers tunnel: ignore defenders and heroes, straight to hotspots. */
  ignoresDefenses: boolean;
  targetsHotspotsOnly: boolean;
}

export const MONSTERS: Record<MonsterType, MonsterSpec> = {
  shambler: {
    hp: 60, damage: 10, speed: 2.0, bounty: 10, attackRange: 1.5, radius: 0.5, mass: 1,
    ignoresDefenses: false, targetsHotspotsOnly: false,
  },
  ravager: {
    hp: 40, damage: 8, speed: 5.0, bounty: 15, attackRange: 1.5, radius: 0.45, mass: 1,
    ignoresDefenses: false, targetsHotspotsOnly: false,
  },
  spitter: {
    hp: 50, damage: 12, speed: 2.0, bounty: 20, attackRange: 10, radius: 0.5, mass: 1,
    ignoresDefenses: false, targetsHotspotsOnly: false,
  },
  burrower: {
    hp: 80, damage: 15, speed: 2.5, bounty: 30, attackRange: 1.5, radius: 0.5, mass: 1,
    ignoresDefenses: true, targetsHotspotsOnly: true,
  },
  bull_behemoth: {
    hp: 400, damage: 40, speed: 1.5, bounty: 50, attackRange: 2.0, radius: 0.9, mass: 4,
    ignoresDefenses: false, targetsHotspotsOnly: false,
  },
};

/** Stat tier for a wave (DEC-032): waves 1..N are tier 0, the next N tier 1, and
 * so on — so the roster toughens *after* every `tierWaves` waves cleared. */
export function monsterTierForWave(wave: number, tierWaves: number): number {
  if (tierWaves <= 0) return 0;
  return Math.max(0, Math.floor((Math.max(1, wave) - 1) / tierWaves));
}

/** A monster's HP and damage at a given tier. Integers — these are read in the
 * HUD and in fixtures, and fractional HP reads as a rounding bug. Bounty is not
 * here on purpose: it never scales (see SimConfig.monsterTierWaves). */
export function monsterStatsForTier(
  type: MonsterType,
  tier: number,
  hpGrowth: number,
  damageGrowth: number,
): { hp: number; damage: number } {
  const spec = MONSTERS[type];
  return {
    hp: Math.round(spec.hp * Math.pow(1 + hpGrowth, tier)),
    damage: Math.round(spec.damage * Math.pow(1 + damageGrowth, tier)),
  };
}

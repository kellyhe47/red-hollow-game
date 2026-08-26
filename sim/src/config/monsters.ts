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
  /** Burrowers tunnel: ignore barricades and heroes, straight to hotspots. */
  ignoresBarricades: boolean;
  targetsHotspotsOnly: boolean;
}

export const MONSTERS: Record<MonsterType, MonsterSpec> = {
  shambler: {
    hp: 60, damage: 10, speed: 2.0, bounty: 10, attackRange: 1.5,
    ignoresBarricades: false, targetsHotspotsOnly: false,
  },
  ravager: {
    hp: 40, damage: 8, speed: 5.0, bounty: 15, attackRange: 1.5,
    ignoresBarricades: false, targetsHotspotsOnly: false,
  },
  spitter: {
    hp: 50, damage: 12, speed: 2.0, bounty: 20, attackRange: 10,
    ignoresBarricades: false, targetsHotspotsOnly: false,
  },
  burrower: {
    hp: 80, damage: 15, speed: 2.5, bounty: 30, attackRange: 1.5,
    ignoresBarricades: true, targetsHotspotsOnly: true,
  },
  bull_behemoth: {
    hp: 400, damage: 40, speed: 1.5, bounty: 50, attackRange: 2.0,
    ignoresBarricades: false, targetsHotspotsOnly: false,
  },
};

// Placeable catalog (R-23, DEC-023). Costs and numbers config-tunable;
// mechanics (trigger counts, single-use AoE, nearest-in-range) fixture-locked.

import type { PlaceableType } from '../types.js';

export interface PlaceableSpec {
  cost: number;
  hp?: number;
  damage?: number;
  triggers?: number;
  blastRadius?: number;
  dps?: number;
  range?: number;
  healPerSecond?: number;
  healRadius?: number;
}

export const PLACEABLES: Record<PlaceableType, PlaceableSpec> = {
  barricade: { cost: 100, hp: 300 },
  spike_trap: { cost: 75, damage: 30, triggers: 10 },
  dynamite_trap: { cost: 150, damage: 150, blastRadius: 3.0 },
  turret: { cost: 250, dps: 20, range: 8.0 },
  med_station: { cost: 200, healPerSecond: 5, healRadius: 5.0 },
};

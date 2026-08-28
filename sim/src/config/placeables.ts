// Placeable catalog (R-23, DEC-023, DEC-030). Costs and numbers config-tunable;
// mechanics (lifespans, single-use AoE, nearest-in-range) fixture-locked.
//
// Every placeable expires. Three exhaustion currencies:
//   hp                -> colonist, turret   (monsters chew them down)
//   triggers          -> spike trap
//   healBudget        -> med station        (total HP restored, then gone)
//                        (spent on heroes and on repairing defenders, DEC-033)
// Dynamite is single-use and needs no counter.

import type { PlaceableType } from '../types.js';

export interface PlaceableSpec {
  cost: number;
  /** Lifespan for anything monsters can attack (DEC-030). */
  hp?: number;
  damage?: number;
  triggers?: number;
  blastRadius?: number;
  range?: number;
  /** Defender fire cadence in seconds (colonist, turret). */
  fireInterval?: number;
  healPerSecond?: number;
  healRadius?: number;
  /** Total HP a med station may restore before it expires (DEC-030). Spent on
   * heroes AND on repairing colonists/turrets (DEC-033). */
  healBudget?: number;
  /** Mobile defenders: how far from its post the unit may roam (DEC-030). */
  leash?: number;
  moveSpeed?: number;
  /** Body radius / separation mass — mobile defenders are collision bodies. */
  radius?: number;
  mass?: number;
}

export const PLACEABLES: Record<PlaceableType, PlaceableSpec> = {
  colonist: {
    cost: 125,
    hp: 150,
    damage: 12,
    range: 6.0,
    fireInterval: 1.0,
    leash: 8.0,
    moveSpeed: 2.0,
    radius: 0.45,
    mass: 1,
  },
  spike_trap: { cost: 75, damage: 30, triggers: 10 },
  dynamite_trap: { cost: 150, damage: 150, blastRadius: 3.0 },
  turret: { cost: 250, hp: 200, damage: 20, range: 7.0, fireInterval: 1.0, radius: 0.6 },
  // healPerSecond must beat the attacker it is meant to sustain, or the bar only
  // ever falls and the station reads as broken (owner report, 2026-08-28). Monster
  // DPS is 8 ravager / 10 shambler / 12 spitter / 15 burrower / 40 behemoth, so 15
  // out-heals a single light attacker, ties a burrower, and still loses to a
  // behemoth or to two monsters at once. Budget is unchanged at 270 HP, so the
  // station delivers the same total repair three times faster: ~18s of continuous
  // full-rate healing instead of ~54s.
  med_station: { cost: 200, healPerSecond: 15, healRadius: 5.0, healBudget: 270 },
};

/** Placeables that shoot: driven by defenderTick on their fireInterval. */
export function isDefender(type: PlaceableType): boolean {
  return type === 'colonist' || type === 'turret';
}

/** Defenders that walk (leashed to their placement post). */
export function isMobileDefender(type: PlaceableType): boolean {
  return PLACEABLES[type].leash !== undefined;
}

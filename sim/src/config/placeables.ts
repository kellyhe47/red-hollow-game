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
  /** Edge-trigger radius for traps: a monster entering this circle sets it off.
   * Lives here rather than in the host so the placement ring and the rule that
   * fires the trap read the same number (DEC-036). */
  triggerRadius?: number;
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
  spike_trap: { cost: 75, damage: 30, triggers: 10, triggerRadius: 1.2 },
  dynamite_trap: { cost: 150, damage: 150, blastRadius: 3.0, triggerRadius: 1.2 },
  turret: { cost: 250, hp: 200, damage: 20, range: 6.5, fireInterval: 1.0, radius: 0.6 },
  // healPerSecond must beat the attacker it is meant to sustain, or the bar only
  // ever falls and the station reads as broken (owner report, 2026-08-28). Monster
  // DPS is 8 ravager / 10 shambler / 12 spitter / 15 burrower / 40 behemoth, so 15
  // out-heals a single light attacker, ties a burrower, and still loses to a
  // behemoth or to two monsters at once. Budget is unchanged at 270 HP, so the
  // station delivers the same total repair three times faster: ~18s of continuous
  // full-rate healing instead of ~54s.
  // healRadius 5 could not cover the things it repairs: a turret engages to 7
  // and a colonist roams its full 8-unit leash, so both spent most of a fight
  // outside the aura and the station read as broken even when correctly placed
  // (owner report, 2026-08-28). Trimmed 8.0 -> 7.0 by the owner the same day; it
  // still covers a turret's whole 6.5 engagement envelope, so a station beside a
  // turret reaches everything that turret can shoot. Budget is unchanged at
  // 270 HP — this sets WHO can be reached, not how much repair is on offer.
  med_station: { cost: 200, healPerSecond: 15, healRadius: 7.0, healBudget: 270 },
};

/** The circle the placement ghost draws for an item, in sim units. EVERY
 * placeable has one — a player choosing where to put something is always asking
 * "what does this cover?", and an item that draws nothing reads as broken
 * (owner report, 2026-08-28: the spike trap was the last one still silent).
 *
 * Derived from the spec so the preview can never drift from the rule the way
 * the hand-written table did — it drew a turret at 8 when the turret shot 7,
 * and drew nothing at all for a colonist.
 *
 * Order matters: it answers "where does this DO something", so a dynamite trap
 * shows its 3.0 blast, not the 1.2 circle you have to step in to set it off. */
export function previewRadius(type: PlaceableType): number {
  const spec = PLACEABLES[type];
  return spec.healRadius ?? spec.blastRadius ?? spec.range ?? spec.triggerRadius ?? 0;
}

/** Placeables that shoot: driven by defenderTick on their fireInterval. */
export function isDefender(type: PlaceableType): boolean {
  return type === 'colonist' || type === 'turret';
}

/** Defenders that walk (leashed to their placement post). */
export function isMobileDefender(type: PlaceableType): boolean {
  return PLACEABLES[type].leash !== undefined;
}

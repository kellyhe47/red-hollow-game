// Hero class kits (R-31, R-32). Fixture-locked values: Sawbones 30% flat DR
// (G-020), lasso 50%/3.0s (G-018/019). Everything else config-tunable.

import type { HeroClass } from '../types.js';

export interface HeroSpec {
  maxHp: number;
  moveSpeed: number;
  /** Body radius in the sim plane — units collide as circles, buildings are
   * inflated by this so the card never overlaps a wall (owner physics rule). */
  radius: number;
  /** Separation mass: heroes out-mass basic monsters so a swarm can't shove
   * a standing hero around; the bull behemoth out-masses everyone. */
  mass: number;
  basic: {
    damage: number;
    range: number;
    /** Seconds between basics. */
    interval: number;
    /** Rancher cone hits up to N targets via passive; others 1. */
    maxTargets: number;
    /** Rancher: pellets x damage each. */
    pellets?: number;
  };
  cooldowns: { Q: number; E: number };
  /** Per-rank improvement multiplier (~+25%/rank, R-32). */
  rankMultiplier: number;
  passive: {
    /** Gunslinger: every Nth basic crits x2. */
    critEveryNth?: number;
    critMultiplier?: number;
    /** Sawbones: flat incoming damage reduction. */
    damageReduction?: number;
    /** Rancher: basics hit up to 2 targets. */
    basicMaxTargets?: number;
  };
  abilities: {
    Q: AbilitySpec;
    E: AbilitySpec;
  };
}

export interface AbilitySpec {
  name: string;
  /** Base numbers at rank 1; rank-ups scale by rankMultiplier. */
  damage?: number;
  shots?: number;
  slowMultiplier?: number;
  slowDurationSeconds?: number;
  dashDistance?: number;
  knockback?: number;
  radius?: number;
  damageReduction?: number;
  durationSeconds?: number;
  range?: number;
  /** Lasso: how many monsters one throw ropes (owner directive 2026-08-27). */
  maxTargets?: number;
}

export const HEROES: Record<HeroClass, HeroSpec> = {
  gunslinger: {
    // Mid HP, highest single-target damage (owner directive 2026-08-27).
    maxHp: 120,
    moveSpeed: 5.0,
    radius: 0.5,
    mass: 3,
    basic: { damage: 30, range: 12, interval: 0.5, maxTargets: 1 },
    cooldowns: { Q: 8, E: 20 },
    rankMultiplier: 0.25,
    passive: { critEveryNth: 4, critMultiplier: 2 },
    abilities: {
      Q: { name: 'fan_the_hammer', damage: 15, shots: 6, range: 12 },
      E: { name: 'deadeye', damage: 60, range: 16 },
    },
  },
  rancher: {
    // Mid HP, lowest per-target damage — paid for by hitting 2 targets + CC,
    // and the slower walk that keeps the cone a commitment.
    maxHp: 130,
    moveSpeed: 4.5,
    radius: 0.5,
    mass: 3,
    basic: { damage: 6, range: 7, interval: 0.7, maxTargets: 2, pellets: 5 },
    cooldowns: { Q: 8, E: 20 },
    rankMultiplier: 0.25,
    passive: { basicMaxTargets: 2 },
    abilities: {
      Q: { name: 'lasso', slowMultiplier: 0.5, slowDurationSeconds: 5.0, range: 9, maxTargets: 3 },
      E: { name: 'stampede', damage: 30, dashDistance: 6, knockback: 3, radius: 1.8 },
    },
  },
  sawbones: {
    // High HP and high damage; paid for by melee reach and the slowest swing.
    maxHp: 220,
    moveSpeed: 4.5,
    radius: 0.5,
    mass: 3,
    basic: { damage: 45, range: 2.5, interval: 0.9, maxTargets: 3 },
    cooldowns: { Q: 8, E: 20 },
    rankMultiplier: 0.25,
    passive: { damageReduction: 0.3 },
    abilities: {
      Q: { name: 'whirl', damage: 35, radius: 3.5 },
      E: { name: 'bulwark', damageReduction: 0.6, durationSeconds: 4.0 },
    },
  },
};

// Match-level tunables. Fixture-locked semantics, config-tunable numbers.

export interface SimConfig {
  startingScrip: number;
  /** Placement window between waves (playtest 2026-08-27: 60s was dead air). */
  planningDurationSeconds: number;
  /** Wave-1 opening build gets longer — nothing is placed yet. */
  firstWavePlanningSeconds: number;
  interstitialSeconds: number;
  sellRefundRatio: number;
  respawnDelaySeconds: number;
  /** Civilians killed per hotspot hit = ceil(damage / this) (DEC-002). */
  civilianKillDamageDivisor: number;
  monsterAttackIntervalSeconds: number;
  /** How close a colonist/turret must be to enter a monster's target list
   * (DEC-030). Small on purpose: monsters chew what stands in their way but
   * are never pulled across the colony off the civilians. */
  defenderAggroRadius: number;
  /** How long a monster remembers being shot by a defender and keeps hunting
   * it, regardless of the proximity radius (DEC-031). Defenders fire once a
   * second, so anything still under fire refreshes this and stays hunted; when
   * the shooting stops the monster goes back to the civilians after this long. */
  defenderRetaliationSeconds: number;
  /** Monster stat tiers (DEC-032). Every `monsterTierWaves` waves the roster
   * gains a tier: HP x(1+hpGrowth)^tier, damage x(1+damageGrowth)^tier.
   *
   * BOUNTY DELIBERATELY DOES NOT SCALE. That is the whole mechanism: bounty and
   * monster count rise together, so before this the HP a player had to kill per
   * scrip they had ever earned FELL from 1.03 at wave 5 to 0.57 by wave 30 —
   * the run got easier the longer you survived. Holding bounty flat while stats
   * climb is what puts the pressure back (measured in .scratch/pressure.ts). */
  monsterTierWaves: number;
  monsterTierHpGrowth: number;
  monsterTierDamageGrowth: number;
  /** Staggered wave release: monsters enter in batches, not one wall. */
  spawnBatchSize: number;
  spawnBatchIntervalSeconds: number;
  heroRegenPerSecond: number;
  heroRegenDelaySeconds: number;
  /** Rank cap per ability. 5 at +25%/rank means a maxed ability hits for 2x
   * its rank-1 damage, and skill points keep buying power deep into a run
   * (10 points to max both abilities) instead of running dry at level 7. */
  maxAbilityRank: number;
  /** Level 2 costs this much XP; every later level costs this plus the ramp
   * (DEC-013, revised 2026-08-27 — see xpThresholdForLevel). */
  levelCurveBaseXp: number;
  /** Each level after 2 costs this much more than the one before it. */
  levelCurveRampXp: number;
  partyNameMaxLength: number;
  defeatNameTimeoutSeconds: number;
}

export const DEFAULT_CONFIG: SimConfig = {
  startingScrip: 500,
  planningDurationSeconds: 30,
  firstWavePlanningSeconds: 60,
  interstitialSeconds: 3,
  sellRefundRatio: 0.5,
  respawnDelaySeconds: 10,
  civilianKillDamageDivisor: 10,
  monsterAttackIntervalSeconds: 1,
  defenderAggroRadius: 5.0,
  defenderRetaliationSeconds: 3.0,
  monsterTierWaves: 5,
  monsterTierHpGrowth: 0.15,
  monsterTierDamageGrowth: 0.1,
  spawnBatchSize: 5,
  spawnBatchIntervalSeconds: 7,
  heroRegenPerSecond: 2,
  heroRegenDelaySeconds: 5,
  maxAbilityRank: 5,
  levelCurveBaseXp: 125,
  levelCurveRampXp: 25,
  partyNameMaxLength: 24,
  defeatNameTimeoutSeconds: 20,
};

/**
 * Cumulative lifetime XP required to be level L (DEC-013).
 *
 * `base*(L-1) + ramp*(L-1)*(L-2)/2` — level 2 costs `base`, and each level
 * after that costs `ramp` more than the previous one. At the shipped 125/25
 * that is 125/150/175/200/225… per level, which against the bounty table
 * (a wave-1-3 monster pays 10-20 XP) is a level roughly every 13-15 kills all
 * the way up, instead of the old pure quadratic's 10 kills then 20 then 30.
 */
export function xpThresholdForLevel(
  level: number,
  base = DEFAULT_CONFIG.levelCurveBaseXp,
  ramp = DEFAULT_CONFIG.levelCurveRampXp,
): number {
  const n = level - 1;
  return base * n + (ramp * n * (n - 1)) / 2;
}

/** The level a given lifetime XP total corresponds to. */
export function levelForXp(
  xp: number,
  base = DEFAULT_CONFIG.levelCurveBaseXp,
  ramp = DEFAULT_CONFIG.levelCurveRampXp,
): number {
  let level = 1;
  while (xpThresholdForLevel(level + 1, base, ramp) <= xp) level += 1;
  return level;
}

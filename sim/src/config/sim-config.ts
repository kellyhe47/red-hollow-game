// Match-level tunables. Fixture-locked semantics, config-tunable numbers.

export interface SimConfig {
  startingScrip: number;
  planningDurationSeconds: number;
  interstitialSeconds: number;
  sellRefundRatio: number;
  respawnDelaySeconds: number;
  /** Civilians killed per hotspot hit = ceil(damage / this) (DEC-002). */
  civilianKillDamageDivisor: number;
  monsterAttackIntervalSeconds: number;
  /** Staggered wave release: monsters enter in batches, not one wall. */
  spawnBatchSize: number;
  spawnBatchIntervalSeconds: number;
  heroRegenPerSecond: number;
  heroRegenDelaySeconds: number;
  maxAbilityRank: number;
  /** Level L requires cumulative XP 100*L*(L-1)/2 (DEC-013). */
  levelCurveCoefficient: number;
  partyNameMaxLength: number;
  defeatNameTimeoutSeconds: number;
}

export const DEFAULT_CONFIG: SimConfig = {
  startingScrip: 500,
  planningDurationSeconds: 60,
  interstitialSeconds: 3,
  sellRefundRatio: 0.5,
  respawnDelaySeconds: 10,
  civilianKillDamageDivisor: 10,
  monsterAttackIntervalSeconds: 1,
  spawnBatchSize: 5,
  spawnBatchIntervalSeconds: 7,
  heroRegenPerSecond: 2,
  heroRegenDelaySeconds: 5,
  maxAbilityRank: 3,
  levelCurveCoefficient: 100,
  partyNameMaxLength: 24,
  defeatNameTimeoutSeconds: 20,
};

/** Cumulative lifetime XP required to be level L (DEC-013). */
export function xpThresholdForLevel(level: number, coefficient = 100): number {
  return (coefficient * level * (level - 1)) / 2;
}

/** The level a given lifetime XP total corresponds to. */
export function levelForXp(xp: number, coefficient = 100): number {
  let level = 1;
  while (xpThresholdForLevel(level + 1, coefficient) <= xp) level += 1;
  return level;
}

// DEC-032 monster stat tiers, asserted against REAL SPAWNED STATE.
//
// The golden fixtures (G-040/G-041) pin the monster_spawned event payload, and
// that is not enough on its own: the event and the state are written from the
// same local in spawnOne, so a change that tiers the event but not the monster
// (or scales bounty in state but not in the event) slips straight past them.
// These read sim.state after a real spawn.

import { describe, expect, it } from 'vitest';
import { MatchHost, MatchSim, MONSTERS, waveSpec } from '../src/index.js';

function spawnAtWave(wave: number) {
  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch([{ playerId: 'p1', callsign: 'tex', accountId: 'tex', heroClass: 'gunslinger' }]);
  sim.state.wave.number = wave;
  sim.state.phase = 'combat';
  sim.state.status = 'combat';
  sim.state.monsters.clear();
  sim.spawnWave();
  return sim;
}

/** What the config says the roster should be at this wave, derived here rather
 * than imported, so the test disagrees with the sim if the sim drifts. */
function expected(type: keyof typeof MONSTERS, wave: number, sim: MatchSim) {
  const tier = Math.floor((Math.max(1, wave) - 1) / sim.config.monsterTierWaves);
  const base = MONSTERS[type];
  return {
    tier,
    hp: Math.round(base.hp * Math.pow(1 + sim.config.monsterTierHpGrowth, tier)),
    damage: Math.round(base.damage * Math.pow(1 + sim.config.monsterTierDamageGrowth, tier)),
    bounty: base.bounty,
  };
}

describe('DEC-032 monster stat tiers (spawned state)', () => {
  for (const wave of [1, 5, 6, 11, 16, 21]) {
    it(`wave ${wave} spawns monsters at the right tier, at full health`, () => {
      const sim = spawnAtWave(wave);
      const spawned = [...sim.state.monsters.values()];
      expect(spawned.length, 'something spawned').toBeGreaterThan(0);
      for (const m of spawned) {
        const want = expected(m.type, wave, sim);
        expect(m.hp, `${m.type} hp at wave ${wave}`).toBe(want.hp);
        expect(m.damage, `${m.type} damage at wave ${wave}`).toBe(want.damage);
        // a tiered monster is a tougher one, not a pre-damaged one
        expect(m.maxHp, `${m.type} spawns at full health`).toBe(m.hp);
      }
    });
  }

  it('bounty NEVER tiers — that gap is the whole mechanism', () => {
    // If the payout rose with the threat the pressure would cancel exactly, and
    // the audit that motivated DEC-032 (HP-per-scrip falling 1.03 -> 0.57 by
    // wave 30) would still describe the game.
    for (const wave of [1, 6, 11, 21, 31]) {
      const sim = spawnAtWave(wave);
      for (const m of sim.state.monsters.values()) {
        expect(m.bounty, `${m.type} bounty at wave ${wave}`).toBe(MONSTERS[m.type].bounty);
      }
    }
  });

  it('stats actually climb between tiers, and hold flat inside one', () => {
    const hpAt = (wave: number): number => {
      const sim = spawnAtWave(wave);
      const shambler = [...sim.state.monsters.values()].find((m) => m.type === 'shambler')!;
      return shambler.hp;
    };
    // flat across a tier band...
    expect(hpAt(1)).toBe(hpAt(5));
    expect(hpAt(6)).toBe(hpAt(10));
    // ...and a real step between bands
    expect(hpAt(6)).toBeGreaterThan(hpAt(5));
    expect(hpAt(11)).toBeGreaterThan(hpAt(6));
    expect(hpAt(16)).toBeGreaterThan(hpAt(11));
  });

  it('the pressure curve is no longer falling: HP per scrip earned holds up', () => {
    // The audit in one assertion. Total wave HP against cumulative bounty — the
    // metric that was DROPPING (1.03 at wave 5 -> 0.57 at wave 30) before tiers.
    const ratio = (upTo: number): number => {
      let income = 500; // DEFAULT_CONFIG.startingScrip
      let waveHp = 0;
      for (let w = 1; w <= upTo; w++) {
        const sim = spawnAtWave(w);
        const comp = waveSpec(w).composition as Record<string, number>;
        waveHp = 0;
        for (const [type, n] of Object.entries(comp)) {
          const t = type as keyof typeof MONSTERS;
          waveHp += n * expected(t, w, sim).hp;
          income += n * MONSTERS[t].bounty;
        }
      }
      return waveHp / income;
    };
    const early = ratio(5);
    const late = ratio(30);
    expect(late, 'late waves are not cheaper per scrip than wave 5').toBeGreaterThan(early * 0.9);
  });
});

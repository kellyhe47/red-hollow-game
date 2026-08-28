// Runtime-layer tests: T-15 attack cadence, T-17 wave spawning, T-18 movement,
// T-08 cooldowns/ranks, T-10 host loop invariants — the acceptance criteria the
// golden fixtures don't cover. Golden fixtures remain the contract; these
// tests must never contradict them.

import { describe, expect, it } from 'vitest';
import {
  COLONY_MAP,
  DEFAULT_CONFIG,
  HEROES,
  MONSTERS,
  MatchHost,
  MatchSim,
  waveSpec,
} from '../src/index.js';

function soloSim(): { sim: MatchSim; host: MatchHost } {
  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch([
    { playerId: 'p1', callsign: 'tex', accountId: 'acct_tex', heroClass: 'gunslinger' },
  ]);
  return { sim, host };
}

describe('T-17 wave spawning', () => {
  it('spawns exactly the WaveSpec composition with catalog stats at active tunnels', () => {
    const { sim, host } = soloSim();
    host.startMatch(); // planning wave 1
    host.setPlayerReady('p1'); // all ready -> combat -> spawn
    const spec = waveSpec(1);
    const total = Object.values(spec.composition).reduce((a, b) => a + (b ?? 0), 0);
    // staggered release: first batch on the field, remainder queued
    expect(
      sim.state.wave.livingMonsterIds.length + sim.state.wave.spawnQueue.length,
    ).toBe(total);
    // fresh spawns stand at the wave's active tunnels (before they walk)
    const tunnelPositions = spec.activeTunnels.map((i) => COLONY_MAP.entryTunnels[i]!.pos);
    for (const id of sim.state.wave.livingMonsterIds) {
      const m = sim.state.monsters.get(id)!;
      expect(m.hp).toBe(MONSTERS[m.type].hp);
      expect(m.damage).toBe(MONSTERS[m.type].damage);
      expect(m.currentSpeed).toBe(MONSTERS[m.type].speed);
      const nearTunnel = tunnelPositions.some(
        (t) => Math.hypot(m.pos[0] - t[0], m.pos[1] - t[1]) < 4,
      );
      expect(nearTunnel).toBe(true);
    }
    // remaining batches release over time until the full composition fielded
    for (let i = 0; i < 60 * 60 && sim.state.wave.spawnQueue.length > 0; i++) host.step(1 / 60);
    const fielded = new Set([
      ...sim.state.wave.livingMonsterIds,
      ...[...sim.state.monsters.values()].filter((m) => !m.alive).map((m) => m.id),
    ]);
    expect(fielded.size).toBe(total);
  });

  it('is deterministic: same wave yields identical spawns (R-54)', () => {
    const a = soloSim();
    const b = soloSim();
    for (const s of [a, b]) {
      s.host.startMatch();
      s.host.setPlayerReady('p1');
    }
    const snap = (sim: MatchSim) =>
      [...sim.state.monsters.values()].map((m) => ({ id: m.id, type: m.type, pos: m.pos }));
    expect(snap(a.sim)).toEqual(snap(b.sim));
  });
});

describe('T-15 monster attack cadence', () => {
  function attackScenario() {
    const sim = new MatchSim();
    sim.setupMatch([
      { playerId: 'p1', callsign: 'tex', accountId: 'acct_tex', heroClass: 'sawbones' },
    ]);
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    sim.spawnWave = sim.spawnWave.bind(sim);
    // one shambler adjacent to the hero
    sim.state.monsters.set('m1', {
      id: 'm1', type: 'shambler', pos: [1, 0], hp: 60, maxHp: 60, alive: true,
      damage: 10, bounty: 10, baseSpeed: 2, currentSpeed: 2, targetId: 'p1',
      statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
    });
    return sim;
  }

  it('cannot land two hits inside the interval; boundary is inclusive; per monster', () => {
    const sim = attackScenario();
    const hero = sim.state.heroes.get('p1')!;
    expect(sim.tryMonsterAttack('m1').result).toMatchObject({ attacked: true });
    const hpAfterFirst = hero.hp;
    expect(sim.tryMonsterAttack('m1').result).toMatchObject({ attacked: false, reason: 'cooldown' });
    expect(hero.hp).toBe(hpAfterFirst);
    // second monster is not gated by the first monster's attack
    sim.state.monsters.set('m2', {
      ...sim.state.monsters.get('m1')!, id: 'm2', lastAttackAt: null,
    });
    expect(sim.tryMonsterAttack('m2').result).toMatchObject({ attacked: true });
    // inclusive boundary: exactly interval seconds later the attack lands
    sim.state.simElapsed += sim.config.monsterAttackIntervalSeconds;
    expect(sim.tryMonsterAttack('m1').result).toMatchObject({ attacked: true });
  });

  it('chews through a defender and destroys it at 0 HP (DEC-030)', () => {
    const sim = attackScenario();
    sim.state.placeables.set('col1', {
      id: 'col1', type: 'colonist', pos: [1, 1], exists: true, purchaseCost: 125,
      placedBy: 'p1', hp: 20, maxHp: 150, triggersRemaining: null,
      budgetRemaining: null, budgetMax: null, placementPos: [1, 1], lastFiredAt: null,
    });
    const m = sim.state.monsters.get('m1')!;
    m.targetId = 'col1';
    const first = sim.tryMonsterAttack('m1');
    expect(first.result).toMatchObject({ attacked: true });
    sim.state.simElapsed += 1;
    const second = sim.tryMonsterAttack('m1');
    expect(second.events.map((e) => e.type)).toContain('placeable_destroyed');
    expect(sim.state.placeables.get('col1')!.exists).toBe(false);
  });
});

describe('T-18 movement', () => {
  it('closes distance at currentSpeed, half when lassoed, stops at reach', () => {
    const sim = attackMoveSim();
    const m = sim.state.monsters.get('m1')!;
    m.targetId = 'p1';
    const start = m.pos[0];
    sim.moveMonsters(1);
    const moved = start - m.pos[0];
    expect(moved).toBeCloseTo(m.currentSpeed, 5);

    // lassoed covers exactly half the ground over the same interval (DEC-008)
    const sim2 = attackMoveSim();
    const m2 = sim2.state.monsters.get('m1')!;
    m2.targetId = 'p1';
    m2.currentSpeed = m2.baseSpeed * 0.5;
    sim2.moveMonsters(1);
    expect(start - m2.pos[0]).toBeCloseTo(moved / 2, 5);
  });

  it('a monster that reaches its target stops; dead things do not move', () => {
    const sim = attackMoveSim();
    const m = sim.state.monsters.get('m1')!;
    m.targetId = 'p1';
    for (let i = 0; i < 100; i++) sim.moveMonsters(0.1);
    const reach = MONSTERS.shambler.attackRange;
    expect(Math.hypot(m.pos[0], m.pos[1])).toBeCloseTo(reach, 3);
    const frozen = [...m.pos];
    m.alive = false;
    sim.moveMonsters(1);
    expect(m.pos).toEqual(frozen);
  });

  it('heroes move on a commanded direction at configured speed; dead heroes do not', () => {
    const sim = attackMoveSim();
    const hero = sim.state.heroes.get('p1')!;
    sim.moveHero('p1', [1, 0], 1);
    expect(hero.pos[0]).toBeCloseTo(HEROES.gunslinger.moveSpeed, 5);
    hero.alive = false;
    const frozen = [...hero.pos];
    sim.moveHero('p1', [1, 0], 1);
    expect(hero.pos).toEqual(frozen);
  });

  function attackMoveSim(): MatchSim {
    const sim = new MatchSim();
    sim.setupMatch([
      { playerId: 'p1', callsign: 'tex', accountId: 'acct_tex', heroClass: 'gunslinger' },
    ]);
    sim.state.phase = 'combat';
    sim.state.monsters.set('m1', {
      id: 'm1', type: 'shambler', pos: [10, 0], hp: 60, maxHp: 60, alive: true,
      damage: 10, bounty: 10, baseSpeed: 2, currentSpeed: 2, targetId: null,
      statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
    });
    return sim;
  }
});

describe('T-08 ability gating', () => {
  function rancherSim(): MatchSim {
    const sim = new MatchSim();
    sim.setupMatch([
      {
        playerId: 'p1', callsign: 'doc', accountId: 'acct_doc', heroClass: 'rancher',
        profile: { accountId: 'acct_doc', lifetimeXp: 300, level: 3, skillPoints: 0, abilities: { Q: 1, E: 0 } },
      },
    ]);
    sim.state.phase = 'combat';
    return sim;
  }

  it('locked ability is rejected; unlocked cast starts its cooldown; recast rejected until it elapses', () => {
    const sim = rancherSim();
    expect(sim.castAbility({ casterId: 'p1', slot: 'E' }).result).toMatchObject({
      accepted: false, rejection_reason: 'locked',
    });
    const cast = sim.castAbility({ casterId: 'p1', slot: 'Q' });
    expect(cast.result).toMatchObject({ accepted: true, ability: 'lasso' });
    expect(sim.castAbility({ casterId: 'p1', slot: 'Q' }).result).toMatchObject({
      accepted: false, rejection_reason: 'cooldown',
    });
    sim.state.simElapsed += HEROES.rancher.cooldowns.Q;
    expect(sim.castAbility({ casterId: 'p1', slot: 'Q' }).result).toMatchObject({ accepted: true });
  });

  it('rank-ups cap at the configured max and rejections change nothing (R-32/R-42)', () => {
    const max = DEFAULT_CONFIG.maxAbilityRank;
    const sim = rancherSim();
    const profile = sim.state.profiles.get('acct_doc')!;
    const budget = max + 1; // enough to climb from rank 1 and still have one left over
    profile.skillPoints = budget;
    const rankUp = (): Record<string, unknown> =>
      sim.spendSkillPoint({ accountId: 'acct_doc', heroId: 'p1', choice: 'rank_up_Q' }).result;

    // Starts at rank 1 (saved allocation), so max-1 rank-ups reach the cap.
    for (let r = 2; r <= max; r++) expect(rankUp()).toMatchObject({ accepted: true });
    expect(profile.abilities.Q).toBe(max);

    expect(rankUp()).toMatchObject({ accepted: false, rejection_reason: 'max_rank' });
    expect(profile.abilities.Q).toBe(max);
    expect(profile.skillPoints).toBe(budget - (max - 1));
  });

  it('saved allocations apply at match start (R-31 + R-43)', () => {
    const sim = rancherSim();
    expect(sim.state.heroes.get('p1')!.abilities).toEqual({ Q: 1, E: 0 });
  });
});

describe('T-10 host loop', () => {
  it('planning timer expiry starts combat and spawns the wave', () => {
    const { sim, host } = soloSim();
    host.startMatch();
    expect(sim.state.phase).toBe('planning');
    for (let i = 0; i < 601; i++) host.step(0.1);
    expect(sim.state.phase).toBe('combat');
    expect(sim.state.wave.livingMonsterIds.length).toBeGreaterThan(0);
  });

  it('a driven session reaches defeat when monsters are left to reach the shelters', () => {
    const { sim, host } = soloSim();
    host.startMatch();
    host.setPlayerReady('p1');
    expect(sim.state.phase).toBe('combat');
    let steps = 0;
    while (sim.state.phase !== 'defeat' && steps < 20000) {
      host.step(0.1);
      steps++;
    }
    expect(sim.state.phase).toBe('defeat');
    const total = [...sim.state.hotspots.values()].reduce((a, h) => a + h.civilians, 0);
    expect(total).toBe(0);
    const events = host.drainEvents();
    expect(events.some((e) => e.type === 'match_defeat')).toBe(true);
  });

  it('placeable kills settle: bounty paid, XP credited to the placer (R-40)', () => {
    const { sim, host } = soloSim();
    host.startMatch();
    // dynamite on the north tunnel mouth: wave-1 shamblers spawn onto it
    const buy = host.purchasePlacement({
      playerId: 'p1', placeableType: 'dynamite_trap', pos: [COLONY_MAP.entryTunnels[0]!.pos[0], COLONY_MAP.entryTunnels[0]!.pos[1]], zoneValid: true,
    });
    expect(buy.result).toMatchObject({ accepted: true });
    host.setPlayerReady('p1');
    const scripAfterBuy = sim.state.team.scrip;
    let steps = 0;
    while (steps < 100 && sim.state.phase === 'combat') {
      host.step(0.1);
      const profile = sim.state.profiles.get('acct_tex')!;
      if (profile.lifetimeXp > 0) break;
      steps++;
    }
    const profile = sim.state.profiles.get('acct_tex')!;
    expect(profile.lifetimeXp).toBeGreaterThan(0); // trap kill credited the placer
    expect(sim.state.team.scrip).toBeGreaterThan(scripAfterBuy); // bounty into shared pool
    const events = host.drainEvents();
    expect(events.some((e) => e.type === 'monster_killed')).toBe(true);
  });

  it('wave clear leads to interstitial then next planning — never victory (DEC-028)', () => {
    const { sim, host } = soloSim();
    host.startMatch();
    host.setPlayerReady('p1');
    // drain the spawn queue, then kill everything through the settle path
    sim.state.wave.spawnQueue = [];
    for (const id of [...sim.state.wave.livingMonsterIds]) {
      const m = sim.state.monsters.get(id)!;
      m.hp = 0;
      m.alive = false;
      m.lastCreditPlayerId = 'p1';
    }
    host.step(0.1);
    expect(sim.state.phase).toBe('planning');
    const waveBefore = sim.state.wave.number;
    for (let i = 0; i < 40; i++) host.step(0.1); // ride out the 3s interstitial
    expect(sim.state.wave.number).toBe(waveBefore + 1);
    const events = host.drainEvents();
    expect(events.some((e) => e.type === 'wave_complete')).toBe(true);
    expect(events.some((e) => e.type === 'planning_started')).toBe(true);
    expect(events.every((e) => !String(e.type).includes('victory'))).toBe(true);
  });
});

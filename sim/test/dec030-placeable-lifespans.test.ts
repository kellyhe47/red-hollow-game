// DEC-030 host-loop coverage: the golden fixtures pin each rule in isolation,
// but nothing else exercises the wiring in MatchHost.step — that colonists are
// moved and ticked, that turrets are now in the defender loop, and that a med
// station's budget actually runs out over a real match. These four run a live
// host and assert the emergent behaviour.

import { describe, expect, it } from 'vitest';
import { MatchHost, MatchSim, PLACEABLES } from '../src/index.js';

function match() {
  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch([{ playerId: 'p1', callsign: 'A', accountId: 'a1', heroClass: 'gunslinger' }]);
  return { sim, host };
}

describe('DEC-034 recovery runs between waves', () => {
  it('a Med Station repairs a chewed defender during planning, not just in combat', () => {
    // The reported bug: place a station beside a damaged turret, watch the
    // planning timer run down, nothing happens. tickMedStations sat inside the
    // host's combat-only block, so the station was inert during the one stretch
    // where repair both matters and is visible.
    const { sim, host } = match();
    sim.beginPlanningPhase();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    host.purchasePlacement({ playerId: 'p1', placeableType: 'med_station', pos: [2, 20] });
    const turret = [...sim.state.placeables.values()].find((p) => p.type === 'turret')!;
    const med = [...sim.state.placeables.values()].find((p) => p.type === 'med_station')!;
    turret.hp = 100;
    expect(sim.state.phase).toBe('planning');

    for (let i = 0; i < 60; i++) host.step(0.1); // 6s of planning
    expect(sim.state.phase, 'still planning').toBe('planning');
    expect(turret.hp!, 'turret repaired between waves').toBeGreaterThan(100);
    expect(med.budgetRemaining!, 'and it came out of the budget').toBeLessThan(270);
  });

  it('hero out-of-combat regen also runs during planning (R-35)', () => {
    // Same defect, same fix: R-35 is "2 HP/s after 5s untouched", and planning
    // is the most out-of-combat the match ever gets.
    const { sim, host } = match();
    sim.beginPlanningPhase();
    const hero = [...sim.state.heroes.values()][0]!;
    hero.hp = 50;
    for (let i = 0; i < 60; i++) host.step(0.1);
    expect(hero.hp, 'hero regenerated during planning').toBeGreaterThan(50);
  });

  it('a full-health field spends no budget while idle between waves', () => {
    // Recovery running in planning must not quietly drain the station when
    // there is nothing to fix.
    const { sim, host } = match();
    sim.beginPlanningPhase();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    host.purchasePlacement({ playerId: 'p1', placeableType: 'med_station', pos: [2, 20] });
    const med = [...sim.state.placeables.values()].find((p) => p.type === 'med_station')!;
    const before = med.budgetRemaining!;
    for (let i = 0; i < 60; i++) host.step(0.1);
    expect(med.budgetRemaining!, 'nothing wounded, nothing spent').toBe(before);
  });
});

describe('DEC-030 end-to-end through the host loop', () => {
  it('colonist walks, shoots, and monsters chew it down', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    const buy = host.purchasePlacement({ playerId: 'p1', placeableType: 'colonist', pos: [0, 25] });
    expect(buy.result).toMatchObject({ accepted: true });
    const col = [...sim.state.placeables.values()][0]!;
    expect(col.hp).toBe(150);
    expect(col.placementPos).toEqual([0, 25]);

    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    // one shambler walking in from the north tunnel
    sim.state.monsters.set('m1', {
      id: 'm1', type: 'shambler', pos: [0, 38], hp: 60, maxHp: 60, alive: true,
      damage: 10, bounty: 10, baseSpeed: 2, currentSpeed: 2, targetId: null,
      statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
    });

    let colonistFired = false;
    let colonistDamaged = false;
    for (let i = 0; i < 600 && col.exists; i++) {
      host.step(0.1);
      for (const e of host.drainEvents()) {
        if (e.type === 'defender_fired' && e['defender_id'] === col.id) colonistFired = true;
        if (e.type === 'placeable_damaged' && e['placeable_id'] === col.id) colonistDamaged = true;
      }
    }
    expect(colonistFired, 'colonist fired its pistol').toBe(true);
    expect(colonistDamaged, 'monster attacked the colonist').toBe(true);
    // it moved off its exact start but stayed inside the leash
    const drift = Math.hypot(col.pos[0] - 0, col.pos[1] - 25);
    expect(drift).toBeLessThanOrEqual(PLACEABLES.colonist.leash! + 1e-6);
  });

  it('med station expires after healing exactly its budget', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'med_station', pos: [1, 1] });
    const med = [...sim.state.placeables.values()][0]!;
    expect(med.budgetRemaining).toBe(270);
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    const hero = [...sim.state.heroes.values()][0]!;
    hero.pos = [1, 1];
    let healed = 0;
    for (let i = 0; i < 5000 && med.exists; i++) {
      hero.hp = 1; // keep him wounded so the budget actually drains
      const before = hero.hp;
      sim.tickMedStations(0.1);
      healed += hero.hp - before;
    }
    expect(med.exists).toBe(false);
    expect(healed).toBeCloseTo(270, 6);
  });

  it('the med station repairs damaged defenders, heroes first (DEC-033)', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    sim.state.team.scrip = 2000;
    host.purchasePlacement({ playerId: 'p1', placeableType: 'med_station', pos: [0, 0] });
    host.purchasePlacement({ playerId: 'p1', placeableType: 'colonist', pos: [2, 0] });
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [-2, 0] });
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    const find = (t: string) => [...sim.state.placeables.values()].find((p) => p.type === t)!;
    const med = find('med_station'), col = find('colonist'), tur = find('turret');
    const hero = [...sim.state.heroes.values()][0]!;
    hero.pos = [1, 0];
    col.hp = 50;
    tur.hp = 80;
    hero.hp = 40;

    for (let i = 0; i < 100 && med.exists; i++) sim.tickMedStations(0.1);

    expect(hero.hp, 'hero healed').toBeGreaterThan(40);
    expect(col.hp, 'colonist repaired').toBeGreaterThan(50);
    expect(tur.hp, 'turret repaired').toBeGreaterThan(80);
    // never past their own ceilings
    expect(col.hp).toBeLessThanOrEqual(col.maxHp!);
    expect(tur.hp).toBeLessThanOrEqual(tur.maxHp!);
  });

  it('a wounded hero is served before a defender when the budget is short', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    sim.state.team.scrip = 2000;
    host.purchasePlacement({ playerId: 'p1', placeableType: 'med_station', pos: [0, 0] });
    host.purchasePlacement({ playerId: 'p1', placeableType: 'colonist', pos: [2, 0] });
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    const find = (t: string) => [...sim.state.placeables.values()].find((p) => p.type === t)!;
    const med = find('med_station'), col = find('colonist');
    const hero = [...sim.state.heroes.values()][0]!;
    hero.pos = [1, 0];
    hero.hp = 10;
    col.hp = 10;
    med.budgetRemaining = 3; // only enough for part of one tick

    sim.tickMedStations(1.0);
    expect(hero.hp, 'the hero got all 3').toBe(13);
    expect(col.hp, 'the colonist got nothing').toBe(10);
  });

  it('a turret is destructible and stops firing once gone', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    const turret = [...sim.state.placeables.values()][0]!;
    expect(turret.hp).toBe(200);
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    for (let i = 0; i < 6; i++) {
      sim.state.monsters.set(`m${i}`, {
        id: `m${i}`, type: 'bull_behemoth', pos: [i * 0.5, 21], hp: 400, maxHp: 400, alive: true,
        damage: 40, bounty: 50, baseSpeed: 1.5, currentSpeed: 1.5, targetId: null,
        statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
      });
    }
    for (let i = 0; i < 400 && turret.exists; i++) host.step(0.1);
    expect(turret.exists, 'behemoths chewed the turret down').toBe(false);
    expect(() => sim.defenderTick(turret.id)).toThrow();
  });

  it('a turret that opens fire from outside the aggro radius gets attacked (DEC-031)', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    // post the turret well off the monster's path to the hotspot: its 8.0 range
    // reaches, the 5.0 aggro radius does not. Before DEC-031 this turret killed
    // the whole wave untouched.
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [7, 20] });
    const turret = [...sim.state.placeables.values()][0]!;
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    sim.state.monsters.set('m1', {
      id: 'm1', type: 'bull_behemoth', pos: [0, 24], hp: 400, maxHp: 400, alive: true,
      damage: 40, bounty: 50, baseSpeed: 1.5, currentSpeed: 1.5, targetId: null,
      statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
    });
    const m = sim.state.monsters.get('m1')!;
    const startGap = Math.hypot(m.pos[0] - turret.pos[0], m.pos[1] - turret.pos[1]);
    expect(startGap, 'starts outside the aggro radius').toBeGreaterThan(
      sim.config.defenderAggroRadius,
    );

    // The assertion that isolates retaliation from plain proximity: it must
    // target the turret while STILL outside the aggro radius. Merely reaching
    // the turret eventually proves nothing — a monster whose path happens to
    // clip the 5.0 bubble would do that with retaliation removed entirely.
    let targetedFromOutsideRadius = false;
    let turretDamaged = false;
    for (let i = 0; i < 900 && turret.exists; i++) {
      host.step(0.1);
      const gap = Math.hypot(m.pos[0] - turret.pos[0], m.pos[1] - turret.pos[1]);
      if (m.targetId === turret.id && gap > sim.config.defenderAggroRadius) {
        targetedFromOutsideRadius = true;
      }
      for (const e of host.drainEvents()) {
        if (e.type === 'placeable_damaged' && e['placeable_id'] === turret.id) turretDamaged = true;
      }
    }
    expect(targetedFromOutsideRadius, 'turned on the turret from beyond the radius').toBe(true);
    expect(turretDamaged, 'and closed in and hit it').toBe(true);
  });

  it('nothing blocks a path any more: a monster walks to the hotspot through a colonist post', () => {
    const { sim, host } = match();
    sim.beginPlanningPhase();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'colonist', pos: [8, 20] });
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    sim.state.monsters.set('m1', {
      id: 'm1', type: 'burrower', pos: [0, 40], hp: 80, maxHp: 80, alive: true,
      damage: 15, bounty: 30, baseSpeed: 2.5, currentSpeed: 2.5, targetId: null,
      statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
    });
    for (let i = 0; i < 50; i++) host.step(0.1);
    const m = sim.state.monsters.get('m1')!;
    expect(m.targetId?.startsWith('hs_'), `burrower targeted ${m.targetId}`).toBe(true);
  });
});

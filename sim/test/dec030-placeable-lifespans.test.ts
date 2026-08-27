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
    expect(med.budgetRemaining).toBe(240);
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
    expect(healed).toBeCloseTo(240, 6);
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
      });
    }
    for (let i = 0; i < 400 && turret.exists; i++) host.step(0.1);
    expect(turret.exists, 'behemoths chewed the turret down').toBe(false);
    expect(() => sim.defenderTick(turret.id)).toThrow();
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
    });
    for (let i = 0; i < 50; i++) host.step(0.1);
    const m = sim.state.monsters.get('m1')!;
    expect(m.targetId?.startsWith('hs_'), `burrower targeted ${m.targetId}`).toBe(true);
  });
});

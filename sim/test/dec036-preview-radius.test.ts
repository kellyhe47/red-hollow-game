// Every placeable draws a placement ring, and it matches the rule it previews.
//
// Owner report 2026-08-28: clicking the spike trap produced no ring. It was the
// last item whose radius lived outside the spec — TRAP_TRIGGER_RADIUS was a host
// constant, so previewRadius could not see it and returned 0.

import { describe, expect, it } from 'vitest';
import {
  MatchHost, MatchSim, PLACEABLES, previewRadius, type PlaceableType,
} from '../src/index.js';

const ALL = Object.keys(PLACEABLES) as PlaceableType[];

describe('DEC-036 placement preview ring', () => {
  it('every placeable has a ring — none of them silently draws nothing', () => {
    for (const type of ALL) {
      expect(previewRadius(type), `${type} preview ring`).toBeGreaterThan(0);
    }
  });

  it('the ring shows what the item DOES, not an incidental number', () => {
    // defenders: weapon reach
    expect(previewRadius('colonist')).toBe(PLACEABLES.colonist.range);
    expect(previewRadius('turret')).toBe(PLACEABLES.turret.range);
    // med station: the aura it heals inside
    expect(previewRadius('med_station')).toBe(PLACEABLES.med_station.healRadius);
    // dynamite: the blast it covers, NOT the smaller circle you step in to set
    // it off — the blast is the decision the player is making
    expect(previewRadius('dynamite_trap')).toBe(PLACEABLES.dynamite_trap.blastRadius);
    expect(previewRadius('dynamite_trap')).toBeGreaterThan(
      PLACEABLES.dynamite_trap.triggerRadius!,
    );
    // spike trap: trigger radius IS its area of effect
    expect(previewRadius('spike_trap')).toBe(PLACEABLES.spike_trap.triggerRadius);
  });

  it('the ring the player sees is the radius that actually fires the trap', () => {
    // The drift this guards: preview and rule reading different numbers.
    // Monsters are frozen (speed 0) so the boundary is the only variable — a
    // walking monster steps out of a 1.2 circle inside a single 0.1s tick,
    // which is what made the first version of this test pass for the wrong
    // reason.
    const ring = previewRadius('spike_trap');
    const trapAfter = (offset: number): number => {
      const sim = new MatchSim();
      const host = new MatchHost(sim);
      host.setupMatch([{ playerId: 'p1', callsign: 't', accountId: 't', heroClass: 'gunslinger' }]);
      sim.beginPlanningPhase();
      host.purchasePlacement({ playerId: 'p1', placeableType: 'spike_trap', pos: [0, 20] });
      const trap = [...sim.state.placeables.values()][0]!;
      sim.state.phase = 'combat';
      sim.state.status = 'combat';
      sim.state.monsters.set('m1', {
        id: 'm1', type: 'shambler', pos: [offset, 20], hp: 60, maxHp: 60, alive: true,
        damage: 10, bounty: 10, baseSpeed: 0, currentSpeed: 0, targetId: null,
        statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
        lastShotByDefenderId: null, lastShotByDefenderAt: null,
      });
      host.step(0.1);
      return trap.triggersRemaining!;
    };
    expect(trapAfter(ring - 0.05), 'a monster inside the drawn ring sets it off').toBe(9);
    expect(trapAfter(ring + 0.05), 'a monster outside the drawn ring does not').toBe(10);
  });
});

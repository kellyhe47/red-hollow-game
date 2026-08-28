// Does a defender's HP bar actually go back UP when it is repaired?
//
// Owner reported twice that a Med Station beside a damaged turret showed no
// recovery on the bar. The sim side was measurably healing, so this pins the
// other half of that loop: the binder must re-read hp from every snapshot and
// grow the fill again, not just shrink it.

import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArtResolver, ChainResolver, PlaceholderResolver } from '../src/art/resolver.js';
import { MatchViewBinder } from '../src/view/binder.js';
import { MatchHost, MatchSim, snapshotMatchState } from '@red-hollow/sim';

interface BarView { hpBar: { isEnabled(): boolean } | null; hpFill: { scaling: { x: number } } | null }

function scene() {
  const engine = new NullEngine();
  const sc = new Scene(engine);
  const binder = new MatchViewBinder(sc, new ChainResolver([new ArtResolver(), new PlaceholderResolver()]));
  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch([{ playerId: 'p1', callsign: 't', accountId: 't', heroClass: 'gunslinger' }]);
  sim.beginPlanningPhase();
  const views = (binder as unknown as { views: Map<string, BarView> }).views;
  return { engine, binder, sim, host, views };
}

describe('placeable HP bar tracks repair, not just damage', () => {
  it("a turret's bar shrinks as it is chewed and GROWS again as it is repaired", () => {
    const { engine, binder, sim, host, views } = scene();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    const turret = [...sim.state.placeables.values()][0]!;

    const fillAt = (hp: number, t: number): number => {
      turret.hp = hp;
      binder.sync(snapshotMatchState(sim.state), t);
      return views.get(turret.id)!.hpFill!.scaling.x;
    };

    const full = fillAt(200, 0);
    const half = fillAt(100, 0.1);
    const quarter = fillAt(50, 0.2);
    expect(half, 'bar shrinks with damage').toBeLessThan(full);
    expect(quarter).toBeLessThan(half);

    // the half the owner could not see: repair must move it back the other way
    const repaired = fillAt(150, 0.3);
    expect(repaired, 'bar grows again when the turret is repaired').toBeGreaterThan(quarter);
    expect(repaired).toBeCloseTo(0.75, 5);
    const backToFull = fillAt(200, 0.4);
    expect(backToFull).toBeCloseTo(1, 5);
    engine.dispose();
  });

  it('the bar hides at full health and reappears once damaged', () => {
    const { engine, binder, sim, host, views } = scene();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    const turret = [...sim.state.placeables.values()][0]!;
    binder.sync(snapshotMatchState(sim.state), 0);
    expect(views.get(turret.id)!.hpBar!.isEnabled(), 'hidden while untouched').toBe(false);
    turret.hp = 120;
    binder.sync(snapshotMatchState(sim.state), 0.1);
    expect(views.get(turret.id)!.hpBar!.isEnabled(), 'shown once damaged').toBe(true);
    engine.dispose();
  });

  it('end to end: a real Med Station tick visibly refills the bar', () => {
    // no hand-set HP anywhere below — the sim does the repair, the binder draws it
    const { engine, binder, sim, host, views } = scene();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    host.purchasePlacement({ playerId: 'p1', placeableType: 'med_station', pos: [2, 20] });
    const turret = [...sim.state.placeables.values()].find((p) => p.type === 'turret')!;
    turret.hp = 100;

    binder.sync(snapshotMatchState(sim.state), 0);
    const before = views.get(turret.id)!.hpFill!.scaling.x;

    for (let i = 0; i < 20; i++) host.step(0.1);          // 2s of planning-phase repair
    binder.sync(snapshotMatchState(sim.state), 2);
    const after = views.get(turret.id)!.hpFill!.scaling.x;

    expect(turret.hp!, 'sim repaired it').toBeGreaterThan(100);
    expect(after, 'and the bar shows it').toBeGreaterThan(before);
    engine.dispose();
  });
});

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

interface BarView {
  hpBar: ({ isEnabled(): boolean } & object) | null;
  hpFill: {
    scaling: { x: number };
    position: { x: number };
    parent: unknown;
    billboardMode: number;
    material: { emissiveColor: { r: number; g: number; b: number } };
  } | null;
}
const HP_FILL_WIDTH = 1.52;
/** Where the fill's left edge actually sits, in the bar's local space. */
function leftEdge(fill: NonNullable<BarView['hpFill']>): number {
  return fill.position.x - (HP_FILL_WIDTH * fill.scaling.x) / 2;
}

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

  it('the fill empties from ONE side — left edge pinned, not a centred stripe', () => {
    // The reported bug: CreatePlane centres its geometry, so scaling alone
    // shrank the bar about its middle. At half health that is a stripe floating
    // in the centre with gaps at both ends — it reads as decoration, and repair
    // is invisible because the change is split across two moving edges.
    const { engine, binder, sim, host, views } = scene();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    const turret = [...sim.state.placeables.values()][0]!;

    const edges: number[] = [];
    const rights: number[] = [];
    for (const [i, hp] of [200, 150, 100, 40, 100, 180].entries()) {
      turret.hp = hp;
      binder.sync(snapshotMatchState(sim.state), i * 0.1);
      const fill = views.get(turret.id)!.hpFill!;
      edges.push(leftEdge(fill));
      rights.push(fill.position.x + (HP_FILL_WIDTH * fill.scaling.x) / 2);
    }
    // left edge never moves, whatever the health does
    for (const e of edges) expect(e).toBeCloseTo(edges[0]!, 6);
    // ...and the RIGHT edge is what tracks health, in both directions
    expect(rights[1]!).toBeLessThan(rights[0]!);     // 200 -> 150 shrinks
    expect(rights[3]!).toBeLessThan(rights[2]!);     // 100 -> 40 shrinks
    expect(rights[4]!).toBeGreaterThan(rights[3]!);  // 40 -> 100 REFILLS
    expect(rights[5]!).toBeGreaterThan(rights[4]!);  // 100 -> 180 refills
    engine.dispose();
  });

  it('the fill rides ON the bar, so its offset axis is the bar\'s own horizontal', () => {
    // A billboarded quad's visible left-right axis is camera-right, but
    // position.x is in the PARENT's space. Parented to root, sliding the fill
    // sideways moved it along world X and it drifted diagonally off the bar
    // under this tilted camera. Parented to the bar, it inherits the billboard
    // and local X is the bar's visible horizontal.
    const { engine, binder, sim, host, views } = scene();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    const turret = [...sim.state.placeables.values()][0]!;
    turret.hp = 100;
    binder.sync(snapshotMatchState(sim.state), 0);
    const view = views.get(turret.id)!;
    expect(view.hpFill!.parent, 'fill is a child of the bar').toBe(view.hpBar);
    expect(view.hpFill!.billboardMode, 'fill does not billboard independently').toBe(0);
    engine.dispose();
  });

  it('colour tracks health so a change is legible even on a 20px bar', () => {
    const { engine, binder, sim, host, views } = scene();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'turret', pos: [0, 20] });
    const turret = [...sim.state.placeables.values()][0]!;
    const colourAt = (hp: number, t: number) => {
      turret.hp = hp;
      binder.sync(snapshotMatchState(sim.state), t);
      const c = views.get(turret.id)!.hpFill!.material.emissiveColor;
      return { r: c.r, g: c.g, b: c.b };
    };
    const healthy = colourAt(190, 0);
    const critical = colourAt(20, 0.1);
    expect(healthy.g, 'healthy reads green-ish').toBeGreaterThan(healthy.r);
    expect(critical.r, 'critical reads red-ish').toBeGreaterThan(critical.g);
    // and healing walks it back toward green
    const recovered = colourAt(190, 0.2);
    expect(recovered.g).toBeGreaterThan(critical.g);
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

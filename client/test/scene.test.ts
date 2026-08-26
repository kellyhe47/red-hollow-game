// Headless scene tests (T-16): the Babylon scene builds under NullEngine —
// no GPU, no DOM, plain CI.

import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { buildEnvironment } from '../src/scene/environment.js';
import { ArtResolver, ChainResolver, PlaceholderResolver } from '../src/art/resolver.js';
import { MatchViewBinder } from '../src/view/binder.js';
import { MatchSim, MatchHost, snapshotMatchState } from '@red-hollow/sim';

describe('environment (NullEngine)', () => {
  it('builds the Lantern Deep scene: tilted camera, 4 tunnel markers, 3 shelters, fog + glow', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const env = buildEnvironment(scene);
    // tilted isometric ~60–70° down (DEC-026): beta from vertical 20–30°
    const downAngleDeg = 90 - (env.camera.beta * 180) / Math.PI;
    expect(downAngleDeg).toBeGreaterThanOrEqual(60);
    expect(downAngleDeg).toBeLessThanOrEqual(70);
    expect(env.tunnelMarkers.size).toBe(4);
    expect(env.hotspotBlocks.size).toBe(3);
    expect(scene.fogMode).toBe(Scene.FOGMODE_EXP2);
    expect(scene.lights.length).toBeGreaterThan(4); // ambient + hotspot + lantern posts
    scene.render(); // must not throw headless
    engine.dispose();
  });
});

describe('resolver seam', () => {
  it('placeholder answers every key — no code path blocks on an asset existing', () => {
    const chain = new ChainResolver([new ArtResolver(), new PlaceholderResolver()]);
    for (const key of [
      'hero/gunslinger', 'hero/rancher', 'hero/sawbones',
      'monster/shambler', 'monster/ravager', 'monster/spitter', 'monster/burrower', 'monster/bull_behemoth',
      'placeable/barricade', 'placeable/spike_trap', 'placeable/dynamite_trap', 'placeable/turret', 'placeable/med_station',
      'anything/unknown',
    ]) {
      expect(chain.resolve(key)).toBeTruthy();
    }
  });

  it('placeholder-only build is shippable: binder renders a live match with zero art', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    buildEnvironment(scene);
    const binder = new MatchViewBinder(scene, new PlaceholderResolver());
    const sim = new MatchSim();
    const host = new MatchHost(sim);
    host.setupMatch([
      { playerId: 'p1', callsign: 'tex', accountId: 'tex', heroClass: 'gunslinger' },
    ]);
    host.startMatch();
    host.setPlayerReady('p1');
    const before = scene.meshes.length;
    binder.sync(snapshotMatchState(sim.state), 0);
    expect(scene.meshes.length).toBeGreaterThan(before); // views appeared
    // kill everything → views released
    for (const id of [...sim.state.wave.livingMonsterIds]) {
      const m = sim.state.monsters.get(id)!;
      m.hp = 0;
      m.alive = false;
    }
    host.step(0.1);
    binder.sync(snapshotMatchState(sim.state), 0.1);
    scene.render();
    engine.dispose();
  });
});

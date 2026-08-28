// Headless scene tests (T-16): the Babylon scene builds under NullEngine —
// no GPU, no DOM, plain CI.

import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { buildEnvironment, breachMouth } from '../src/scene/environment.js';
import { ArtResolver, ChainResolver, PlaceholderResolver } from '../src/art/resolver.js';
import { MatchViewBinder } from '../src/view/binder.js';
import { MatchSim, MatchHost, snapshotMatchState, COLONY_MAP } from '@red-hollow/sim';
import { STREETS, STREET_WIDTH } from '../src/scene/street-geometry.js';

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

  it('uses the hab-wall family on every protected building ground floor', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    buildEnvironment(scene);

    for (const hotspot of COLONY_MAP.hotspots) {
      const groundFloor = scene.getMeshByName(`hs_${hotspot.id}_t0`);
      expect(groundFloor, `${hotspot.id} ground floor`).toBeTruthy();
      expect(groundFloor!.material?.name).toMatch(/^mat_hab_wall_v2/);
    }

    engine.dispose();
  });

  it('hangs south-facing awnings down and away from their wall hinge', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    buildEnvironment(scene);
    const awnings = scene.meshes.filter((mesh) => mesh.name.endsWith('_awning'));
    expect(awnings.length).toBeGreaterThan(0);

    for (const awning of awnings) {
      const top = Vector3.TransformCoordinates(
        new Vector3(0, 0.625, 0),
        awning.computeWorldMatrix(true),
      );
      const bottom = Vector3.TransformCoordinates(
        new Vector3(0, -0.625, 0),
        awning.computeWorldMatrix(true),
      );
      expect(top.y, `${awning.name} top edge`).toBeGreaterThan(bottom.y);
      expect(top.z, `${awning.name} hinge should be closer to the south wall`).toBeGreaterThan(bottom.z);
    }

    engine.dispose();
  });
});

describe('breach mouths (owner 2026-08-26)', () => {
  it('every tunnel is an archway in bare cavern wall — no housing behind it', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    buildEnvironment(scene);
    for (const tunnel of COLONY_MAP.entryTunnels) {
      // the rim skyline and the playfield clutter homes stay well clear
      for (const m of scene.meshes) {
        if (!/^(bg_|home_)/.test(m.name)) continue;
        const d = Math.hypot(m.position.x - tunnel.pos[0], m.position.z - tunnel.pos[1]);
        expect(d, `${m.name} sits on top of ${tunnel.id}`).toBeGreaterThan(19);
      }
      // the wall is seated past the movement clamp: no walking into rock
      const mouth = breachMouth(tunnel.pos);
      expect(Math.max(Math.abs(mouth.x), Math.abs(mouth.z))).toBeGreaterThanOrEqual(
        Math.min(...COLONY_MAP.halfExtents),
      );
      // and the mouth itself is a black throat, not a lit hole in a box
      const throat = scene.getMeshByName(`tunnel_${tunnel.id}_throat`);
      expect(throat, `${tunnel.id} throat`).toBeTruthy();
    }
    engine.dispose();
  });
});

describe('street lamps (owner 2026-08-27)', () => {
  const lampPosts = (scene: Scene): [number, number][] =>
    scene.meshes.filter((m) => /^post_\d+$/.test(m.name)).map((m) => [m.position.x, m.position.z]);

  const distToStreet = (p: [number, number], s: { a: readonly [number, number]; b: readonly [number, number] }): number => {
    const vx = s.b[0] - s.a[0];
    const vz = s.b[1] - s.a[1];
    const t = Math.min(1, Math.max(0, ((p[0] - s.a[0]) * vx + (p[1] - s.a[1]) * vz) / (vx * vx + vz * vz)));
    return Math.hypot(p[0] - (s.a[0] + t * vx), p[1] - (s.a[1] + t * vz));
  };

  it('no lamp stands in a road — every post clears the painted strip', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    buildEnvironment(scene);
    // strip half-width + the lamp head's own radius (0.45): a post any closer
    // is planted in the road, which is what happened to the old [-2, -8]
    const clearance = STREET_WIDTH / 2 + 0.45;
    for (const post of lampPosts(scene)) {
      for (const street of STREETS) {
        expect(distToStreet(post, street), `lamp ${post} on a street`).toBeGreaterThan(clearance);
      }
    }
    engine.dispose();
  });

  it('every approach is lit: each street carries lamps out toward its breach mouth', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    buildEnvironment(scene);
    const posts = lampPosts(scene);
    for (const street of STREETS) {
      const len = Math.hypot(street.b[0] - street.a[0], street.b[1] - street.a[1]);
      // lamps flanking this street in its outer half (mouth side of midpoint)
      const outer = posts.filter((p) => {
        if (distToStreet(p, street) > 4) return false;
        return Math.hypot(p[0] - street.a[0], p[1] - street.a[1]) < len * 0.6;
      });
      expect(outer.length, `approach lamps near ${street.a}`).toBeGreaterThanOrEqual(2);
    }
    engine.dispose();
  });
});

describe('resolver seam', () => {
  it('resolves the Colonist defender as a complete animated character card set', () => {
    const def = new ArtResolver().resolve('placeable/colonist');
    expect(def).toMatchObject({
      kind: 'cardset',
      character: 'colonist',
      height: 2.6,
      fallbackUrl: '/art/characters/colonist-card_v1.png',
    });
  });

  it('placeholder answers every key — no code path blocks on an asset existing', () => {
    const chain = new ChainResolver([new ArtResolver(), new PlaceholderResolver()]);
    for (const key of [
      'hero/gunslinger', 'hero/rancher', 'hero/sawbones',
      'monster/shambler', 'monster/ravager', 'monster/spitter', 'monster/burrower', 'monster/bull_behemoth',
      'placeable/colonist', 'placeable/spike_trap', 'placeable/dynamite_trap', 'placeable/turret', 'placeable/med_station',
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

  it('a hero that changes class rebuilds its view — ids outlive the visual', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const binder = new MatchViewBinder(scene, new ChainResolver([new ArtResolver(), new PlaceholderResolver()]));
    const sim = new MatchSim();
    const host = new MatchHost(sim);
    host.setupMatch([{ playerId: 'p1', callsign: 'tex', accountId: 'tex', heroClass: 'gunslinger' }]);
    host.startMatch();

    const keyOf = (): string => {
      const view = (binder as unknown as { views: Map<string, { visualKey: string }> }).views.get('p1');
      return view!.visualKey;
    };
    binder.sync(snapshotMatchState(sim.state), 0);
    expect(keyOf()).toBe('hero/gunslinger');

    // the lobby lets the player switch class while the entity id stays 'p1';
    // without a rebuild every class rendered as whichever was built first
    sim.state.heroes.get('p1')!.heroClass = 'sawbones';
    binder.sync(snapshotMatchState(sim.state), 0.1);
    expect(keyOf()).toBe('hero/sawbones');

    sim.state.heroes.get('p1')!.heroClass = 'rancher';
    binder.sync(snapshotMatchState(sim.state), 0.2);
    expect(keyOf()).toBe('hero/rancher');
    engine.dispose();
  });
});

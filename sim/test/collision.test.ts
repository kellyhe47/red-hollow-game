// Building collision (owner directive 2026-08-26: "No character should be
// able to walk through the buildings. We respect the physics of the space.")
// Heroes and monsters must never enter hotspot building footprints; movement
// slides along walls (axis-separated) rather than hard-stopping.

import { describe, expect, it } from 'vitest';
import { COLONY_MAP, MatchHost, MatchSim, validatePlacementZone, type Vec2 } from '../src/index.js';

function insideAnyHotspot(pos: Vec2): boolean {
  return [...COLONY_MAP.hotspots, ...COLONY_MAP.obstacles].some(
    (hs) =>
      Math.abs(pos[0] - hs.pos[0]) <= hs.halfExtents[0] &&
      Math.abs(pos[1] - hs.pos[1]) <= hs.halfExtents[1],
  );
}

function combatSim(): { sim: MatchSim; host: MatchHost } {
  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch([
    { playerId: 'p1', callsign: 'tex', accountId: 'acct_tex', heroClass: 'gunslinger' },
  ]);
  host.startMatch();
  host.setPlayerReady('p1'); // -> combat, wave 1 spawns
  return { sim, host };
}

// Saloon: pos (-13, 9), halfExtents (4, 3) — west wall at x = -17.

describe('building collision — heroes', () => {
  it('walking straight into a building wall stops at the wall', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.pos = [-20, 9]; // due west of the saloon
    for (let i = 0; i < 60 * 3; i++) sim.moveHero('p1', [1, 0], 1 / 60);
    // must not have passed through: still west of the west wall
    expect(hero.pos[0]).toBeLessThanOrEqual(-17);
    expect(hero.pos[0]).toBeGreaterThan(-17.2); // and pressed up against it
    expect(insideAnyHotspot(hero.pos)).toBe(false);
  });

  it('diagonal movement into a wall slides along it and clears the corner', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.pos = [-20, 8];
    const dir: Vec2 = [1, 1];
    for (let i = 0; i < 60 * 4; i++) {
      sim.moveHero('p1', dir, 1 / 60);
      expect(insideAnyHotspot(hero.pos)).toBe(false);
    }
    // slid north along the wall (y kept moving) and passed the building
    expect(hero.pos[1]).toBeGreaterThan(12);
    expect(hero.pos[0]).toBeGreaterThan(-13); // progressed east once clear
  });

  it('a hero somehow inside a footprint is not trapped by the collision rule', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.pos = [-13, 9]; // saloon center (e.g. legacy save / knockback edge case)
    for (let i = 0; i < 60 * 3; i++) sim.moveHero('p1', [1, 0], 1 / 60);
    expect(insideAnyHotspot(hero.pos)).toBe(false); // walked out, not stuck
  });
});

describe('building collision — obstacles (COLONY_MAP.obstacles, 0824c29)', () => {
  it('clutter homes block heroes too (home_c at (8,-7) he (1.3,1.1))', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.pos = [4, -7]; // due west of home_c
    for (let i = 0; i < 60 * 2; i++) {
      sim.moveHero('p1', [1, 0], 1 / 60);
      expect(insideAnyHotspot(hero.pos)).toBe(false);
    }
    expect(hero.pos[0]).toBeLessThanOrEqual(6.7); // pinned at the west wall
  });

  it('placement is rejected inside an obstacle footprint', () => {
    expect(validatePlacementZone([8, -7], []).valid).toBe(false);
    expect(validatePlacementZone([4, -7], []).valid).toBe(true); // street beside it
  });
});

describe('building collision — ability displacement', () => {
  it('stampede dash cannot end inside a building; knockback cannot push monsters in', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.heroClass = 'rancher'; // stampede owner (E)
    hero.abilities.E = 1; // unlock (E starts locked until a skill point)
    hero.pos = [-20, 9]; // 3 units west of the saloon west wall (x=-17), dash 6 east
    const m = [...sim.state.monsters.values()][0]!;
    m.pos = [-18, 9]; // on the dash line, 1 unit from the wall, knockback 3
    sim.castAbility({
      casterId: 'p1',
      slot: 'E',
      aimDir: [1, 0],
      entitiesOnLine: [m.id],
    });
    expect(hero.pos[0]).toBeGreaterThan(-20); // the dash actually happened
    expect(m.pos[0]).toBeGreaterThan(-18); // the knockback actually happened
    expect(insideAnyHotspot(hero.pos)).toBe(false);
    expect(insideAnyHotspot(m.pos)).toBe(false);
  });
});

describe('building collision — monsters', () => {
  it('never tunnels through an en-route building and still reaches its target', () => {
    const { sim } = combatSim();
    // Manufacture the owner-reported path: south approach to the chapel passes
    // straight through the homestead footprint (2,-15 he 3.5,3).
    const m = [...sim.state.monsters.values()][0]!;
    m.pos = [-9, -30];
    m.targetId = 'hs_chapel';
    const start = Math.hypot(14 - m.pos[0], 10 - m.pos[1]);
    for (let i = 0; i < 60 * 40; i++) {
      sim.moveMonsters(1 / 60);
      expect(insideAnyHotspot(m.pos)).toBe(false);
    }
    const end = Math.hypot(14 - m.pos[0], 10 - m.pos[1]);
    // rounded the homestead and closed on the chapel (attackReach ≈ range + 3)
    expect(end).toBeLessThan(start);
    expect(end).toBeLessThan(8);
  });
});

// Building collision (owner directive 2026-08-26: "No character should be
// able to walk through the buildings. We respect the physics of the space.")
// Heroes and monsters must never enter hotspot building footprints; movement
// slides along walls (axis-separated) rather than hard-stopping. Bodies are
// circles (spec radius): walls block at footprint + radius, and no creature
// crosses through another creature (owner 2026-08-26).

import { describe, expect, it } from 'vitest';
import { COLONY_MAP, MONSTERS, MatchHost, MatchSim, validatePlacementZone, type Vec2 } from '../src/index.js';

const R = 0.5; // hero body radius (heroes.ts)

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
    // must not have passed through: body edge stops at the west wall (x=-17)
    expect(hero.pos[0]).toBeLessThanOrEqual(-17 - R);
    expect(hero.pos[0]).toBeGreaterThan(-17 - R - 0.2); // and pressed up against it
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
    expect(hero.pos[0]).toBeLessThanOrEqual(6.7 - R); // pinned at the west wall (8 - 1.3 - R)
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

  it('stampede damages and shoves every monster in the charge corridor, not just one on the ray', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.heroClass = 'rancher';
    hero.abilities.E = 1;
    hero.pos = [0, -20]; // open ground, charging north-east-ish along +x
    const monsters = [...sim.state.monsters.values()].slice(0, 5);
    // Three bodies spread across the corridor and along it; one wide of it; one
    // past the 6-unit dash. A ray of half-width 0.9 would clip only the first.
    monsters[0]!.pos = [2, -20]; // dead centre
    monsters[1]!.pos = [3, -21.4]; // 1.4 wide — inside the 1.8 corridor
    monsters[2]!.pos = [5, -18.8]; // 1.2 wide, near the end of the dash
    monsters[3]!.pos = [3, -16]; // 4 units wide — outside the corridor
    monsters[4]!.pos = [12, -20]; // straight ahead but twice the dash distance
    for (const m of monsters) m.hp = m.maxHp;
    const before = monsters.map((m) => ({ hp: m.hp, x: m.pos[0] }));

    sim.castAbility({ casterId: 'p1', slot: 'E', aimDir: [1, 0], entitiesOnLine: [] });

    for (const i of [0, 1, 2]) {
      expect(monsters[i]!.hp).toBeLessThan(before[i]!.hp); // took the charge
      expect(monsters[i]!.pos[0]).toBeGreaterThan(before[i]!.x); // and the shove
    }
    for (const i of [3, 4]) {
      expect(monsters[i]!.hp).toBe(before[i]!.hp);
      expect(monsters[i]!.pos[0]).toBe(before[i]!.x);
    }
  });
});

describe('unit collision — creatures never cross through each other', () => {
  it('a hero cannot walk through a monster (blocked at the sum of body radii)', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    const m = [...sim.state.monsters.values()][0]!;
    hero.pos = [0, 0];
    m.pos = [3, 0];
    m.targetId = null; // stationary body in the hero's path
    for (let i = 0; i < 60 * 2; i++) sim.moveHero('p1', [1, 0], 1 / 60);
    // shambler radius 0.5 + hero radius 0.5 -> centers never closer than 1
    expect(m.pos[0] - hero.pos[0]).toBeGreaterThanOrEqual(1 - 1e-9);
  });

  it('a hero blocked head-on slides around the body on a diagonal', () => {
    const { sim } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    const m = [...sim.state.monsters.values()][0]!;
    hero.pos = [0, 0];
    m.pos = [2, 0.3];
    m.targetId = null;
    for (let i = 0; i < 60 * 3; i++) {
      sim.moveHero('p1', [1, 0.4], 1 / 60);
      const d = Math.hypot(hero.pos[0] - m.pos[0], hero.pos[1] - m.pos[1]);
      expect(d).toBeGreaterThanOrEqual(1 - 1e-9);
    }
    expect(hero.pos[0]).toBeGreaterThan(4); // cleared past it, not stuck
  });

  it('the host separation pass untangles overlapping bodies without wall clipping', () => {
    const { sim, host } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    hero.maxHp = 1e9;
    hero.hp = 1e9; // survives the pile-up; this test is about geometry
    const monsters = [...sim.state.monsters.values()];
    // pile everyone onto one point beside the saloon east wall (x = -9)
    hero.pos = [-8.4, 9];
    for (const m of monsters) {
      m.pos = [-8.4, 9];
      m.targetId = null;
    }
    for (let i = 0; i < 60; i++) host.step(1 / 60);
    const bodies = [
      { id: 'p1', pos: hero.pos, r: R },
      ...monsters
        .filter((m) => m.alive)
        .map((m) => ({ id: m.id, pos: m.pos, r: MONSTERS[m.type].radius })),
    ];
    for (let i = 0; i < bodies.length; i++) {
      expect(insideAnyHotspot(bodies[i].pos)).toBe(false); // never shoved into the saloon
      for (let j = i + 1; j < bodies.length; j++) {
        const d = Math.hypot(
          bodies[i].pos[0] - bodies[j].pos[0],
          bodies[i].pos[1] - bodies[j].pos[1],
        );
        // small residual overlap is fine (position-based relaxation jiggles
        // against re-converging movement); crossing through is not
        expect(d).toBeGreaterThanOrEqual(bodies[i].r + bodies[j].r - 0.15);
      }
    }
  });

  it('monsters walking to a hotspot do not pass through a hero standing on the path', () => {
    const { sim, host } = combatSim();
    const hero = sim.state.heroes.get('p1')!;
    const m = [...sim.state.monsters.values()][0]!;
    m.pos = [-25, 9];
    m.targetId = 'hs_saloon'; // saloon west wall at x = -17
    hero.pos = [-21, 9]; // parked directly on the approach line
    for (let i = 0; i < 60 * 6; i++) {
      host.step(1 / 60);
      const d = Math.hypot(hero.pos[0] - m.pos[0], hero.pos[1] - m.pos[1]);
      expect(d).toBeGreaterThanOrEqual(1 - 0.05); // never interpenetrates the hero
    }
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

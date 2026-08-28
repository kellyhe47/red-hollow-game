// Colonist Defender card-set regression (DEC-030 + the colonist-cardset
// integration handoff). The Colonist is the first PLACEABLE rendered through
// the 2.5D character-card path (DEC-026), so every assumption the heroes and
// monsters get for free — conditioned views load, the 8-way swap resolves, the
// anim state machine fires — has to be pinned for a non-hero entity too.
//
// The card library fetches its manifest, which node has no server for; the stub
// below serves client/public from disk so the REAL conditioned assets are what
// these tests exercise. That is deliberate: a manifest/art regression (a missing
// mirror, a renamed anim state, death frames in the wrong order) should fail
// here rather than at runtime.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { ArtResolver, ChainResolver, PlaceholderResolver } from '../src/art/resolver.js';
import { MatchViewBinder } from '../src/view/binder.js';
import { sectorForAngle, type FacingSector } from '../src/view/card-set.js';
import { MatchHost, MatchSim, PLACEABLES, isDefender, snapshotMatchState } from '@red-hollow/sim';
import { DEFENDER_MUZZLE } from '../src/bootstrap.js';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PALETTE } from '../src/scene/environment.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(HERE, '../public');
const MANIFEST = JSON.parse(
  fs.readFileSync(path.join(PUBLIC, 'art/characters/cards/manifest.json'), 'utf8'),
);

interface TestView {
  visualKey: string;
  legacyCard: boolean;
  cardCharacter: string | null;
  cardViews: Map<string, { isEnabled(): boolean }> | null;
  cardSector: FacingSector | null;
  cardViewName: string | null;
  animName: string | null;
  aimAngle: number | null;
  aimUntil: number;
  shotStart: number;
  punchAngle: number;
  deathStart: number | null;
}

function servePublic(): void {
  vi.stubGlobal('fetch', async (url: string) => {
    const file = path.join(PUBLIC, String(url).replace(/^\//, ''));
    if (!fs.existsSync(file)) return { ok: false, status: 404 };
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(fs.readFileSync(file, 'utf8')),
    };
  });
}

/** A live one-Colonist match plus a bound scene, with the card library loaded. */
async function colonistScene(): Promise<{
  engine: NullEngine;
  binder: MatchViewBinder;
  sim: MatchSim;
  id: string;
  view: () => TestView;
  /** Move the Colonist and re-bind; `now` drives the anim state machine. */
  step: (pos: [number, number], now: number) => void;
}> {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const binder = new MatchViewBinder(
    scene,
    new ChainResolver([new ArtResolver(), new PlaceholderResolver()]),
  );
  // CardLibrary loads its manifest asynchronously in the constructor.
  await vi.waitFor(() => {
    const lib = (binder as unknown as { library: { has(c: string): boolean } }).library;
    if (!lib.has('colonist')) throw new Error('card library not ready');
  });

  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch([{ playerId: 'p1', callsign: 'tex', accountId: 'tex', heroClass: 'gunslinger' }]);
  sim.beginPlanningPhase();
  host.purchasePlacement({ playerId: 'p1', placeableType: 'colonist', pos: [0, 20] });
  sim.state.phase = 'combat';
  sim.state.status = 'combat';
  const pl = [...sim.state.placeables.values()].find((p) => p.type === 'colonist')!;

  const views = (binder as unknown as { views: Map<string, TestView> }).views;
  const step = (pos: [number, number], now: number): void => {
    pl.pos = pos;
    binder.sync(snapshotMatchState(sim.state), now);
  };
  step(pl.pos as [number, number], 0);
  return { engine, binder, sim, id: pl.id, view: () => views.get(pl.id)!, step };
}

beforeEach(servePublic);

describe('Colonist card set — art contract', () => {
  it('the manifest carries every facing and animation state the binder asks for', () => {
    const entry = MANIFEST['colonist'];
    expect(entry, 'colonist entry in cards/manifest.json').toBeTruthy();

    // all eight sectors mapped, and every mapped view actually present
    const facing = entry.facing_map as Record<FacingSector, string>;
    for (const sector of ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'] as FacingSector[]) {
      expect(facing[sector], `facing_map.${sector}`).toBeTruthy();
      expect(entry[facing[sector]], `view ${facing[sector]} for sector ${sector}`).toBeTruthy();
    }
    // the three sectors drawn from mirrored paintings must map to _mirror views
    for (const sector of ['SW', 'W', 'NW'] as FacingSector[]) {
      expect(facing[sector], `${sector} uses a mirrored painting`).toMatch(/_mirror$/);
    }
    // six-state engine contract (docs/comfy-prompts/02-characters-agent.md)
    for (const state of [
      'anim_walk_a', 'anim_walk_b', 'anim_ready',
      'anim_fire', 'anim_death_fall', 'anim_death_slump',
    ]) {
      expect(entry[state], state).toBeTruthy();
      expect(entry[`${state}_mirror`], `${state}_mirror`).toBeTruthy();
    }
  });

  it('the Colonist reads as a civilian: shorter on screen than every hero', () => {
    // The trap this pins: the resolver height is the CARD side, but the figure
    // only fills part of that card, so apparent height is px_height/1024 * h.
    // The colonist painting fills 958px against the gunslinger's 860, so the
    // first pass (card 2.9, under the heroes' 3.0/3.1) still rendered him
    // TALLER than the gunslinger and sawbones. Compare what reaches the screen.
    const figure = (character: string): number => {
      const def = new ArtResolver().resolve(
        character === 'colonist' ? 'placeable/colonist' : `hero/${character}`,
      ) as { height: number; character: string };
      const entry = MANIFEST[def.character];
      const front = entry[entry.facing_map.S].px_height as number;
      return (front / 1024) * def.height;
    };
    const colonist = figure('colonist');
    for (const hero of ['gunslinger', 'rancher', 'sawbones']) {
      expect(colonist, `colonist vs ${hero}`).toBeLessThan(figure(hero));
    }
    // ...but still a grown adult, not a child underfoot
    expect(colonist).toBeGreaterThan(0.85 * figure('gunslinger'));
  });

  it('death frames collapse downward: the fall pose stands taller than the slump', () => {
    // the audit that caught gunslinger/shambler rising as they died
    // (art/BACKLOG.md, 2026-08-27) — same trap, new character
    const entry = MANIFEST['colonist'];
    expect(entry['anim_death_fall'].px_height).toBeGreaterThan(
      entry['anim_death_slump'].px_height,
    );
  });

  it('every view the manifest names has its conditioned PNG on disk', () => {
    for (const [name, spec] of Object.entries(MANIFEST['colonist'])) {
      if (name === 'facing_map' || typeof spec !== 'object') continue;
      const png = path.join(PUBLIC, 'art/characters/cards/colonist', `${name}.png`);
      expect(fs.existsSync(png), `${name}.png`).toBe(true);
    }
  });
});

describe('Colonist card set — runtime binding', () => {
  it('a placed Colonist binds the conditioned card set, not the primitive placeholder', async () => {
    const { engine, view } = await colonistScene();
    const v = view();
    expect(v.visualKey).toBe('placeable/colonist');
    expect(v.cardCharacter).toBe('colonist');
    expect(v.legacyCard, 'upgraded past the fallback single card').toBe(false);
    // conditioned facing views + the full six-state anim set (with mirrors)
    for (const name of [
      'front', 'threequarter', 'threequarter_mirror', 'back', 'back_mirror',
      'anim_walk_a', 'anim_walk_b', 'anim_ready', 'anim_fire',
      'anim_death_fall', 'anim_death_slump',
    ]) {
      expect(v.cardViews?.has(name), name).toBe(true);
    }
    engine.dispose();
  });

  it('carries the friendly amber x-ray tint, not the monster ember red', async () => {
    const { engine, binder } = await colonistScene();
    const scene = (binder as unknown as { scene: Scene }).scene;
    // xraySilhouetteMaterial pushes the tint through emissive at 1.5x so it
    // reads unlit through dark geometry — compare against the same scaling
    const sil = scene.materials.find(
      (m) => m.name.startsWith('cardsil_colonist/'),
    ) as StandardMaterial | undefined;
    expect(sil, 'colonist x-ray silhouette material').toBeTruthy();
    const amber = Color3.FromHexString(PALETTE.lanternAmber).scale(1.5);
    const ember = Color3.FromHexString(PALETTE.emberRed).scale(1.5);
    expect(sil!.emissiveColor.equalsWithEpsilon(amber, 1e-4), 'amber').toBe(true);
    expect(sil!.emissiveColor.equalsWithEpsilon(ember, 1e-4), 'not ember red').toBe(false);
    engine.dispose();
  });

  it('resolves all eight facing sectors to a real conditioned view', async () => {
    const { engine, binder, id, view, step } = await colonistScene();
    const facing = MANIFEST['colonist'].facing_map as Record<FacingSector, string>;
    let now = 1;
    for (let i = 0; i < 8; i++) {
      const angle = i * (Math.PI / 4);
      const sector = sectorForAngle(angle);
      // aim beats movement, so this drives the sector deterministically —
      // no hysteresis fight from a walk heading left over from the last step
      binder.defenderFire(id, now, angle);
      step([0, 20], now);
      const v = view();
      expect(v.cardSector, `sector for ${Math.round((angle * 180) / Math.PI)}deg`).toBe(sector);
      // firing shows the fire pose; its mirrored variant tracks the facing map
      const mirrored = facing[sector].endsWith('_mirror');
      expect(v.animName).toBe(mirrored ? 'anim_fire_mirror' : 'anim_fire');
      now += 1;
    }
    engine.dispose();
  });
});

describe('Colonist defender fire (defender_fired presentation)', () => {
  it('faces the target, plays fire then ready, then hands back to the facing view', async () => {
    const { engine, binder, id, view, step } = await colonistScene();
    // target due east of the post
    const aim = 0;
    binder.defenderFire(id, 10, aim);

    const v0 = view();
    expect(v0.aimAngle).toBe(aim);
    expect(v0.shotStart).toBe(10);
    // recoil kicks BACKWARD along the shot line — the whole reason this is not
    // punch(), whose angle means "lunge toward" for melee monsters
    expect(v0.punchAngle).toBeCloseTo(aim + Math.PI, 6);

    step([0, 20], 10.05);            // within FIRE_HOLD_S (0.12)
    expect(view().animName).toBe('anim_fire');
    expect(view().cardSector).toBe('E');

    step([0, 20], 10.3);             // past fire, inside READY_HOLD_S (0.55)
    expect(view().animName).toBe('anim_ready');
    expect(view().cardSector, 'still facing what it shot').toBe('E');

    step([0, 20], 11.0);             // past ready → back to the facing card
    expect(view().animName).toBeNull();
    expect(view().cardViewName).toBe('threequarter'); // facing_map.E
    engine.dispose();
  });

  it('the aim hold lapses so a later walk heading takes the card back over', async () => {
    const { engine, binder, id, view, step } = await colonistScene();
    binder.defenderFire(id, 0, 0); // aim east
    step([0, 20], 0.05);
    expect(view().cardSector).toBe('E');
    // after AIM_HOLD_S the colonist walks north and the card follows movement
    step([0, 21], 1.0);
    step([0, 23], 1.2);
    expect(view().aimAngle, 'stale aim cleared').toBeNull();
    expect(view().cardSector).toBe('N');
    engine.dispose();
  });
});

describe('Colonist defender fire — sim/client event seam', () => {
  it("the sim emits defender_fired with the field names bootstrap reads", () => {
    // bootstrap's handler indexes ev['defender_id'] / ev['target_id']; a rename
    // on the sim side would silently stop the Colonist ever aiming or firing,
    // because an unknown event type just falls through the switch.
    const sim = new MatchSim();
    const host = new MatchHost(sim);
    host.setupMatch([{ playerId: 'p1', callsign: 'tex', accountId: 'tex', heroClass: 'gunslinger' }]);
    sim.beginPlanningPhase();
    host.purchasePlacement({ playerId: 'p1', placeableType: 'colonist', pos: [0, 20] });
    const col = [...sim.state.placeables.values()].find((p) => p.type === 'colonist')!;
    sim.state.phase = 'combat';
    sim.state.status = 'combat';
    sim.state.monsters.set('m1', {
      id: 'm1', type: 'shambler', pos: [2, 20], hp: 60, maxHp: 60, alive: true,
      damage: 10, bounty: 10, baseSpeed: 2, currentSpeed: 2, targetId: null,
      statusEffects: [], lastAttackAt: null, lastCreditPlayerId: null,
      lastShotByDefenderId: null, lastShotByDefenderAt: null,
    });

    const fired = sim.defenderTick(col.id).events.find((e) => e.type === 'defender_fired');
    expect(fired, 'defender_fired emitted').toBeTruthy();
    expect(fired!['defender_id']).toBe(col.id);
    expect(fired!['target_id']).toBe('m1');
  });

  it('every defender the sim can fire has a muzzle anchor on the client', () => {
    // the handler bails when the type has no anchor, so a defender added to the
    // sim without an entry here would fire silently and invisibly
    const defenders = Object.keys(PLACEABLES).filter((t) =>
      isDefender(t as keyof typeof PLACEABLES),
    );
    expect(defenders.sort()).toEqual(['colonist', 'turret']);
    for (const type of defenders) {
      expect(DEFENDER_MUZZLE[type], `muzzle anchor for ${type}`).toBeTruthy();
    }
  });
});

describe('Colonist motion and death', () => {
  it('walking alternates walk A and walk B', async () => {
    const { engine, view, step } = await colonistScene();
    const frames = new Set<string>();
    // keep it moving so bobWeight stays above the walk threshold
    let y = 20;
    for (let i = 0; i < 24; i++) {
      y += 0.25;
      step([0, y], 20 + i * 0.1);
      const name = view().animName;
      if (name) frames.add(name);
    }
    expect(frames.has('anim_walk_a'), 'walk A played').toBe(true);
    expect(frames.has('anim_walk_b'), 'walk B played').toBe(true);
    engine.dispose();
  });

  it('removal plays death fall then death slump before the view is released', async () => {
    const { engine, binder, sim, id, view } = await colonistScene();
    const pl = sim.state.placeables.get(id)!;
    pl.hp = 0;
    pl.exists = false; // destroyed placeables drop out of the snapshot

    // the binder keeps a released entity alive through its death keyframes
    binder.sync(snapshotMatchState(sim.state), 30);
    expect(view().animName).toBe('anim_death_fall');

    binder.sync(snapshotMatchState(sim.state), 30.4); // past DEATH_FALL_S (0.28)
    expect(view().animName).toBe('anim_death_slump');

    // and it does eventually go away rather than lying there forever
    const views = (binder as unknown as { views: Map<string, TestView> }).views;
    binder.sync(snapshotMatchState(sim.state), 40);
    expect(views.has(id), 'view released after the death sequence').toBe(false);
    engine.dispose();
  });
});

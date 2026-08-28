# Plan — Placeable lifespans + Colonist (replaces Barricade)

Status: **IMPLEMENTED 2026-08-27**. All 8 steps landed; 70 sim tests + 6 client scene tests
green, and all three eval gates pass (`verify_fixtures`, `verify_claims`, `validate_golden`).
Owner decisions locked in this doc; fixture/PRD changes below are the owner sign-off
required by the `eval/golden/` acceptance contract.

## Owner decisions

| # | Decision | Choice |
|---|---|---|
| D-1 | Colonist inherits barricade path-blocking? | **No** — retire the blocking rule entirely |
| D-2 | Monster aggro onto Colonist/Turret | **Aggro radius ~5m** (config-tunable) |
| D-3 | Turret output budget on top of HP? | **No** — 200 HP is its whole lifespan |
| D-4 | Colonist movement | **Autonomous, leashed ~8m to its placement point** |

## Target catalog

| Placeable | Cost | Lifespan | Behaviour |
|---|---|---|---|
| Colonist | 125 | 150 HP | mobile; pistol 12 dmg @ 1.0s, range 6.0; leash 8.0m |
| Spike Trap | 75 | 10 triggers | unchanged |
| Dynamite Trap | 150 | single use | unchanged |
| Turret | 250 | **200 HP** (new) | 20 dmg @ 1.0s, range 7.0 (was 8.0, trimmed by the owner 2026-08-28); now destructible |
| Med Station | 200 | **240 HP healed** (new) | 5 HP/s, radius 5.0 |

## 1. Unified lifespan model (`sim/src/config/placeables.ts`, `sim/src/types.ts`)

Three exhaustion currencies on `PlaceableState`:
- `hp / maxHp` — Colonist, Turret. (Field exists; drop the "Barricades only" comment.)
- `triggersRemaining` — Spike Trap. Unchanged.
- `budgetRemaining / budgetMax` — **new**. Med Station = 240.

One expiry path: `expirePlaceable(rec, pl, reason)` sets `exists = false` and emits
`placeable_expired { placeable_id, reason: 'hp' | 'triggers' | 'budget' | 'single_use' }`.
Existing `placeable_broken` / `placeable_destroyed` emissions are RETAINED alongside it
so G-027 and G-029 stay green.

### Med Station budget
Count **HP actually restored** (post-`maxHp` clamp), never `rate * dt` — otherwise a
full-health hero parked on the station burns the budget for nothing. Clamp the final
tick so exactly 240 is delivered, then emit `med_depleted` and expire.
Drain rate: 48s of continuous solo healing; ~16s with three heroes in radius.

## 2. Turret becomes killable

- `hp: 200` in `PLACEABLES.turret` — `purchasePlacement` already copies `spec.hp` into state.
- Rename `damageBarricade` -> `damagePlaceable`; drop the `type === 'barricade'` guard in
  `tryMonsterAttack` (`match-sim.ts:1269`) so any HP-bearing placeable takes hits.
- `attackReach` (`match-sim.ts:1018`) needs a placeable branch — today only hotspots get
  building-size padding, everything else falls through to bare `attackRange`.
- Turret must enter the `selectTarget` candidate list under the D-2 aggro radius.

## 3. Colonist replaces Barricade

Stats: cost 125, hp 150, damage 12, fireInterval 1.0s, range 6.0, leash 8.0, moveSpeed ~2.0,
radius ~0.45.

- `turretTick` generalizes to `defenderTick(placeableId)` — nearest living monster in range,
  ties to lowest entity id, kill credit -> `placedBy` (R-40 already does this for turrets).
  Both Colonist and Turret drive through it; only the spec numbers differ.
- **Movement (D-4)**: new `moveDefenders(dt)`. Colonist advances toward its current target
  while `distance(colonist, target) > fireRange` AND
  `distance(nextPos, placementPos) <= leash`; returns to `placementPos` when it has no target.
  Store `placementPos` on `PlaceableState` (`pos` becomes live position).
- Must call `slideAgainstBuildings` and join `resolveUnitCollisions` (currently heroes +
  monsters only) so it cannot walk through walls or interpenetrate bodies.
- R-24 zone validity is a **placement-time** check only; a Colonist that later walks over
  another placeable is legal.
- Burrower still ignores defenders (identity preserved by `ignoresBarricades`, which should
  be renamed `ignoresDefenses`).

## 4. Retire path-blocking (D-1)

- Delete `IPathOracle.blockingBarricade` and the `DeclaredBlockersOracle` blocker lookup in
  `selectTarget` (`match-sim.ts:177-187`). `IPathOracle` keeps only `direction`.
- `sim/test/golden/harness.ts` stops consuming fixture `blockers[].blocks_path_between`.

## 5. Monster aggro onto defenders (D-2)

In `selectTarget`, after the hero/hotspot candidate sweep, add HP-bearing placeables
(Colonist, Turret) that are within `defenderAggroRadius` (default **5.0**, in `sim-config.ts`)
of the monster. They compete on the same nearest-distance / lowest-id tie rule.
Effect: monsters chew what stands in their way but keep pushing toward the hotspots;
a turret across the map does not pull the wave.

## 6. Contract fallout

### Golden fixtures (`eval/golden/`, `eval/golden-manifest.json`)
- `04-barricade-blocks-path.json` — **rewrite**. Blocking is retired; becomes
  `04-monster-aggros-nearby-defender` (shambler picks the Colonist inside 5m over a
  further hotspot).
- `05-burrower-ignores-barricade.json` — **rewrite** as `05-burrower-ignores-defenders`
  (burrower ignores an in-radius Colonist and heroes, goes to the hotspot).
- `30-no-friendly-fire.json` — entity rename `bar_1` -> `col_1`, `kind: colonist`. Rule unchanged.

### New fixtures
- med-station budget exhaustion (240th HP healed -> `placeable_expired reason:'budget'`)
- turret destroyed by monster attacks (200 HP -> 0)
- colonist fires nearest-in-range monster
- colonist destroyed mid-combat -> attacker retargets
- defender aggro radius boundary (5.0 inclusive, matching the G-019 convention)
- colonist leash: does not advance past 8m from placement point

### PRD (`docs/PRD.md`)
R-16 (drop the blocking-barricade clause, add defender aggro), R-17 burrower row,
R-18 (drop "Burrower path ignores barricade obstacles"), R-23 catalog table,
R-26 (friendly fire still covers defenders). Add a DEC entry for D-1..D-4.

### Client
- `client/src/ui/screens.ts:47` — shop entry Barricade -> Colonist + new icon
- `client/src/art/resolver.ts:101` — Colonist is a **DEC-026 2.5D standing card**, not a prop mesh
- `client/src/view/binder.ts:853` — HP bar is hardcoded `pl.type === 'barricade'`; show for any
  HP-bearing placeable, plus a budget bar for the Med Station
- `client/test/scene.test.ts:61` — art key list

### Art backlog (`art/BACKLOG.md`)
Colonist character card (front / threequarter / back), portrait 512, shop icon 256+1024.
Barricade art stays committed and unused — do not delete (CLAUDE.md rule).

## Implementation order
1. Lifespan model + Med Station budget + Turret HP (sim only, no contract break)
2. Generalize monster attack onto placeables + `attackReach`
3. Defender aggro radius in `selectTarget` + new fixtures
4. Retire path-blocking; rewrite G-004 / G-005 (contract change)
5. Colonist spec + `defenderTick` generalization
6. Colonist movement + collisions
7. Client: shop, art keys, HP/budget bars
8. PRD + DEC updates; art backlog entry

## What landed

- `sim/src/config/placeables.ts` — new catalog + `isDefender` / `isMobileDefender`
- `sim/src/match-sim.ts` — `removePlaceable`, `nearestMonsterInRange`, `damagePlaceable`,
  `defenderTick`, `moveDefenders`, med-station budget, defender aggro in `selectTarget`,
  `attackReach` placeable branch, colonists in `collisionBodies`
- `sim/src/path-oracle.ts` — `blockingBarricade` and `DeclaredBlockersOracle` deleted;
  `IPathOracle` is now just `direction`
- `sim/src/host/match-host.ts` — `moveDefenders` in the tick, defender loop covers both types
- `sim/test/dec030-placeable-lifespans.test.ts` — 4 host-loop tests for the wiring the
  fixtures cannot reach (colonist walks/fires/dies, budget drains over a real match,
  turret chewed down, burrower ignores a colonist post)
- `eval/` — G-004/G-005 rewritten, G-014/G-028/G-030 updated, G-032..G-037 added,
  manifest B-002/B-003/B-018 restated + B-021/B-022 added, `verify_fixtures.py`
  re-derivations rewritten for proximity aggro and extended to the six new cases
- `client/` — shop entry, colonist placeholder visual, one depletion bar covering both
  HP and med-station budget, art-key test

## Still open (art, not engine)

The Colonist has no card art yet. It stands as a lantern-lit primitive body and the shop
uses `icons/civilian_v1_256.png`. `art/BACKLOG.md` carries the request; when the art lands,
one marked line in `client/src/art/resolver.ts` and one in `client/src/ui/screens.ts`
finish it. Nothing is blocked in the meantime.

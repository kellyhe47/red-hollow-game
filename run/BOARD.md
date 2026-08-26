# The Red Hollow — implementation run state (web rebuild, DEC-027)

## STATUS (implementing agent, 2026-08-26)

**All 31 golden fixtures green** (`npm test --workspace sim`, 48 sim tests total incl.
runtime/host suites). Client NullEngine tests + 5 Playwright e2e green (solo journey
S1→S6→S7→rematch, 2-context co-op vs local Colyseus, pinned title/combat snapshots,
layout/font/hit-test gates). Verified by hand in-browser: solo full loop; 2-tab co-op
to defeat with party leaderboard entry + rematch (classes retained, profiles persist).

| Ticket | State |
|---|---|
| T-01..T-09 (sim + adapter) | done — fixtures green |
| T-10 host loop, T-15 cadence, T-17 spawning, T-18 movement | done (spawning gained config-tunable staggered batches — see T-14 note) |
| T-11 netcode (local co-op, join codes, rematch, disconnects) | done |
| T-12 screens S1–S7 + states | done (HTML/CSS overlay UI, not Babylon GUI — deliberate) |
| T-13 asset seam + Lantern Deep + feel | done (audio is synthesized WebAudio — no asset dependency) |
| T-14 balance | first pass done — see `tools/balance-probe/FINDINGS.md` addendum; human playtest still owed (R-06) |
| T-16/T-19/T-22..T-26 shell | done |
| T-27 visual gate | done — Playwright snapshots pinned; re-pin after visual changes with `npm run test:e2e:update --workspace client` |
| **T-20 deploy** | **owner-gated** — local co-op verified; needs owner call on hosts + public URL |

Notable deviations (all within BOARD "defaults you may restructure"):
- UI is an HTML/CSS overlay (Playwright-friendly, faster than Babylon GUI); no game rules in it (T-10 invariant test honored).
- Solo offline runs record to a localStorage leaderboard; server runs record to the server JSON store. S7 shows whichever authority is active.
- `SimConfig.spawnBatchSize/spawnBatchIntervalSeconds` (5 / 7s): waves release in batches; wave completes only when the spawn queue is drained AND the last living monster dies. Colony scaled to 44-unit half-extents. Both were required to reproduce the C# probe findings' shape (see FINDINGS addendum).
- Owner art-track directives (cross-session, 2026-08-26) are integrated: conditioned 8-way character card sets (feet pivot, camera-pitch back-tilt, sprite normals), VFX pack, world-UI decals, window-strip skyline, breach mouths, anti-tiling maps.
- Solid buildings (owner directive via art track, 2026-08-26): characters/dashes/knockback
  collide with hotspot + `COLONY_MAP.obstacles` footprints (`slideAgainstBuildings` /
  `sweepAgainstBuildings` in match-sim; `buildingFootprints()` shared with placement, which
  now rejects `inside_building`). Red-first `sim/test/collision.test.ts` (7 tests); goldens
  untouched. Env ownership note: the b8 art/env session wound down — environment.ts is now
  this session's to maintain; 06-tile fallback + snapshot-gate notes are below/in b8's entries.
- Playtest fixes round 1 (owner playtest, 2026-08-26): hero card faces the cursor with aim
  priority over movement; every fired shot gets muzzle/recoil/tracer feedback (shell watches
  `lastBasicAttackAt` — no sim/fixture change); melee monsters lunge on `monster_attacked`;
  planning-phase WASD/arrow camera pan (`GameShell.camPan`, reset on combat start); shop-card
  select toggles in shell state (DOM-class toggle raced one frame behind and stuck).


Machine-readable board: `run/tickets.json` (scope, acceptance criteria, owned R-ids, graded G-ids, deps).
Coverage assertion: `python3 run/coverage_check.py` — reads R-ids from `docs/PRD.md` and G-ids from
`eval/golden/` at run time; fails if any requirement is unowned, any fixture ungraded, or any ticket
cites an id that does not exist.


## Verification commands

```bash
python3 eval/verify_claims.py && python3 eval/verify_fixtures.py   # validate-spec
npm test --workspace sim                                            # test-golden (all 31 fixtures, Vitest)
python3 run/coverage_check.py                                       # board coverage
```

Node ≥ 20 via Homebrew/nvm — no engine editor, no license, no GPU required. That is the invariant
test: GameSim builds and its Vitest golden suite runs with nothing but Node installed.

## Layout (npm workspaces)

| Path | What |
|---|---|
| `sim/` | the pure-TypeScript simulation — single source of truth for every fixture-covered rule; zero engine/DOM imports (enforced by a lint/test rule) |
| `sim/test/golden/` | the `test-golden` Vitest adapter driving `eval/golden/*.json` |
| `client/` | Babylon.js + Vite web client: scene, camera, input, HUD/screens S1–S7, VFX |
| `server/` | Colyseus Node server: rooms + join codes, authoritative sim host loop, profile store (SQLite/JSON) |
| `run/` | this board |

`sim/` is imported by both `client/` (solo, in-browser authority) and `server/` (co-op rooms).
One package, two consumers. Never fork it.

## Ticket order

Dependency-ordered. T-01 first — it is the acceptance harness everything else is graded by.

```
T-01 sim scaffold + golden adapter
 ├── T-02 monster AI            G-001..G-005
 ├── T-03 hotspots + defeat     G-006..G-009
 │    └── T-04 match FSM/waves  G-010,011,012,016,017
 │         └── T-05 economy     G-013,014,015,022
 │              └── T-06 placeable effects  G-027,028,029
 ├── T-07 hero damage/respawn   G-020,021,030
 │    └── T-08 abilities        G-018,019
 ├── T-09 progression + leaderboard  G-023..G-026, G-031
 ├── T-15 attack cadence · T-17 wave spawning · T-18 movement
 └── T-10 web shell (host loop + architecture invariant)
      ├── T-16 scene/camera/input → T-19 playable bootstrap
      ├── T-11 netcode (Colyseus rooms) + rematch → T-20 deployed multiplayer
      ├── T-12 UI screens S1-S7 → T-23 interactive controls → T-24 pointer/placement → T-25 combat routing
      ├── T-13 asset seam + feel → T-21 runtime binding → T-26 placeable views → T-27 visual polish pass
      └── T-14 playtest tuning (after T-04, T-11, T-12)
```

## Rules that bind every ticket

1. **Never edit a fixture's `expect`** to make code pass. That is a spec change requiring PRD +
   manifest + provenance updates, and it is the owner's call.
2. Every fixture must **fail for its intended reason before** the covered behavior is implemented,
   then pass. Red first, always.
3. Fixture-covered rules live in `sim/` only. A game rule in a Babylon scene node, React-style UI
   handler, or Colyseus room callback is misplaced.
4. All visuals load through swappable references. No code path may block on an asset existing.
5. **Beauty is a requirement, not a stretch goal** (owner, 2026-08-26): the Lantern Deep look —
   amber sourced light, glow, fog, haze — must survive every shell ticket, not arrive in a final
   polish pass. The `seed-env.webp` reference and the DEC-025/026 contract set the bar.
6. **Binding vs. defaults:** the fixtures, PRD, rules above, stack (DEC-027), and each ticket's
   acceptance criteria are binding. The ticket decomposition from T-16 onward, directory layout,
   and helper-library choices are defaults — restructure them if it builds a better shell,
   provided `coverage_check.py` stays green and the board is updated to match reality.

## Resume procedure

State lives on disk, not in any agent's context. To resume:

1. `git -C . status && git log --oneline -8` — see what actually landed.
2. Run the three verification commands above. The fixture pass count *is* the progress bar.
3. `python3 run/coverage_check.py` — confirm the board still matches the specs.
4. Find the first ticket in the order above whose graded fixtures are not all green; that is the
   work front. Re-derive from disk — never trust a summary over the Vitest output.

## Environment facts

- Node ≥ 20 + npm. No editor install, no license, no GPU needed for T-01..T-09 (the entire
  acceptance contract) — and none needed for the shell either: Babylon `NullEngine` covers
  headless scene tests, Playwright covers browser journeys.
- No third-party gaming-services project id exists or is needed. Join codes are minted by our own
  Colyseus server; local loopback co-op is two browser tabs against `localhost`.
- Playtest workflow: `docs/web-playtest.md`.

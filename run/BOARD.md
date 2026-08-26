# The Red Hollow — implementation run state (web rebuild, DEC-027)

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

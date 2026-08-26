# HANDOFF — build The Red Hollow (web)

You are the implementing agent for **The Red Hollow**: a 1–4 player co-op wave-defense game in a
3D Martian underground colony, built for the **web** and deployed as a static client + small Node
server. The spec is finished and approved. Your job is to build it. Everything you need is in
this repo; when anything here conflicts with the repo, the repo wins.

## Ground truth (precedence order — PRD §0)

1. **`eval/golden/*.json`** — 31 golden fixtures, the acceptance contract for every sim rule.
   Manifest: `eval/golden-manifest.json` (20 behaviors). These are law. Never edit a fixture's
   `expect` to make code pass — that is a spec change and it is the owner's call.
2. **`docs/PRD.md`** (v1.5) — numbered requirements R-01..R-73, decision registry DEC-001..029.
3. **`docs/ui-wireframes.html`** — screens S1–S7 + cross-cutting states, all required.
   `docs/architecture.excalidraw` / `docs/arch.spec.json` — system shape.

Read `docs/PRD.md` and `run/BOARD.md` in full before writing any code.

## What you are building (one paragraph)

WASD + mouse-aim hero combat (LoL-style kits: SPACE basic, Q/E abilities, cooldowns, no mana)
defending 3 civilian shelters against **endless, escalating monster waves** (DEC-028 — there is
no victory state). Per-wave 60s planning phase with a shared-scrip defense shop (barricades,
traps, turrets, med stations). Match ends only when all 20 civilians are dead; the run then
enters a **persistent shared leaderboard** as one entry — party-chosen name, member callsigns,
wave reached (DEC-029). Accounts are passwordless callsigns with persistent XP/levels/skill
points (server-side). 1–4 players, join codes, solo works offline in-browser.

## Stack (DEC-027 — fixed, do not relitigate)

- **Client:** Babylon.js (TypeScript, WebGL2 baseline, WebGPU where available), built with Vite.
- **Sim:** `sim/` — pure-TypeScript package, **zero engine/DOM imports** (enforce with a
  lint/test rule). Single source of truth for every fixture-covered rule.
- **Golden adapter:** Vitest suite in `sim/test/golden/` driving `eval/golden/*.json` — each
  fixture is one test case; canonicalize per the manifest; deep-compare to `expect.exact`.
- **Server:** Colyseus (Node ≥ 20) — server-authoritative rooms, join codes minted by us,
  profile + leaderboard store (SQLite or JSON). No third-party gaming services.
- **Pathfinding:** recast-navigation-js navmesh (shell-side; the sim consumes direction via an
  injected path-oracle seam).
- **Configs:** JSON/TS modules (monsters, heroes, placeables, wave table + endless scaling).
- Layout: npm workspaces `sim/` · `client/` · `server/` (see BOARD "Layout"). `sim/` is imported
  by both client (solo authority) and server (co-op rooms). Never fork it.

## Process — the board is the plan

`run/tickets.json` is the dependency-ordered ticket board (T-01..T-27; tree in `run/BOARD.md`).
**T-01 (sim scaffold + golden adapter) is first** — it is the harness everything else is graded
by. Work tickets in dependency order; a ticket is done when its acceptance list holds.

Binding rules (BOARD "Rules", verbatim spirit):
1. Never edit fixture `expect`s. 2. Red first — every fixture must fail for its intended reason
before the behavior lands. 3. Fixture-covered rules live in `sim/` only; a game rule in a Babylon
node, UI handler, or Colyseus callback is misplaced. 4. All visuals load through swappable
references; no code path may block on an asset existing. 5. **Beauty is a requirement** — the
Lantern Deep look (amber sourced light, glow, fog, haze, zero natural light) must survive every
shell ticket, not arrive in a final polish pass.

**Binding vs. defaults.** Binding: the fixtures, the PRD, the five rules above, the stack
(DEC-027), and each ticket's **acceptance criteria**. Defaults you may restructure: the ticket
decomposition from T-16 onward, directory layout, and helper-library choices — provided
`python3 run/coverage_check.py` stays green and you update `run/tickets.json` / `run/BOARD.md`
to reflect your actual structure. Restructuring the plan is fine; silently diverging from it
is not.

Verification (run constantly; the fixture pass count IS the progress bar):

```bash
python3 eval/verify_claims.py && python3 eval/verify_fixtures.py   # spec self-check
npm test --workspace sim                                            # all 31 golden fixtures
python3 run/coverage_check.py                                       # board coverage
```

Resume procedure after any interruption: `run/BOARD.md` §Resume — re-derive state from disk and
test output, never from a summary.

## Art & look

- Committed assets live under `art/` (textures + normal/AO, 2D character sheets, icons, UI
  chrome), logged in `art/asset-log.csv`. Design language: `docs/comfy-prompts/00-shared-style.md`.
- Characters/monsters are **2D painted standing cards (billboards) in the 3D scene** (DEC-026);
  environment is real 3D — stacked colony blocks, tilted isometric camera ~60–70° down.
- Wire art through the resolver seam with placeholder fallback. An **art fidelity audit is
  pending owner review** — do not block on it, do not regenerate art, do not edit the Comfy
  contract docs; if an asset looks wrong in-engine, note it and keep the placeholder path alive.
- Build a small **lighting bench scene** early (first shell ticket): committed tiles on real
  meshes under Lantern Deep lighting — it derisks the look and serves the owner's audit.

## Environment & constraints

- Node ≥ 20 + npm only. No engine editor, no license, no GPU: headless via Babylon `NullEngine`,
  browser journeys via Playwright. Everything must run in plain CI.
- Playtest workflow: `docs/web-playtest.md` (solo = dev server only; co-op = local Colyseus +
  two browser tabs; deploy = static host + Node host).
- Balance context: `tools/balance-probe/FINDINGS.md` — waves 1–10 are measured; the endless
  scaling beyond (R-19) is config you'll playtest (target: competent run ends in 25–35 min, R-06).
- Commit locally as you complete tickets; do not push or deploy anywhere without the owner.

## Definition of done

All 31 fixtures green through the Vitest adapter · playable solo in-browser · 2–4 player co-op
via join codes on a local server (deploy ticket T-20 gates the public URL on the owner) ·
all S1–S7 screens and states present including party-name leaderboard entry on defeat ·
the T-27 visual quality gate passes (Playwright snapshots, Lantern Deep grading present) ·
`coverage_check.py` clean. When in doubt about intent, the fixtures and PRD decide; when they
are silent, choose the simplest thing and flag it in your ticket notes.

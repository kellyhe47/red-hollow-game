# Manual QA — The Red Hollow

```yaml
sha: 165c6f4
branch: main
tree: dirty          # this report describes code that exists nowhere else
launched: npm run dev --workspace client  →  http://localhost:63477
          npm run dev --workspace server  →  ws/http :2567 (Colyseus)
spec: docs/PRD.md v1.5 (Approved)
designs: docs/ui-wireframes.html (S1–S7 + cross-cutting states) — low-fi, no Figma
tester_session: ~7 min of play, 3 complete runs
```

> **Screenshot note.** Every screen below was observed and captured live in the browser pane
> during the session. The capture surface returns images to the tester inline and cannot write
> them to disk, so `.qa/screens/` is empty — findings quote the on-screen text verbatim instead
> of pointing at a file. Each repro below was re-run and re-observed at least once.

## Flows derived

| # | Flow | Requirements exercised | Result |
|---|---|---|---|
| F-A | Title → callsign → bad join code → error | R-44, R-60, S1 "join failed" state | walked ✓ |
| F-B | Title → Leaderboard (empty) → back | R-45, R-60, S7 | walked ✓ |
| F-C | Title → Host → Lobby (copy code, pick class, ready) | R-03, R-31, R-60, S2 | walked — 1 finding |
| F-D | Planning: shop, ghost, place, invalid zone, entry-point preview, ready/timer | R-05, R-20, R-21, R-23, R-24, R-63 | walked — 3 findings |
| F-E | Combat: WASD, mouse aim, SPACE/Q/E, HUD, kills→scrip→XP | R-30, R-31, R-32, R-40, R-61 | **blocked** — match ends in ~10–20 s |
| F-F | Loss states: civilians-lost toast, hotspot gone dark, hero down/respawn | R-11, R-12, R-33, R-61 | partially walked — see QA-001 |
| F-G | Wave clear → interstitial → next planning | R-02, R-04, S5 | **never reached** (wave 1 never cleared) |
| F-H | Defeat → party name → record run → leaderboard → retry | R-07, R-45, S6, S7 | walked ✓ |
| F-I | ESC overlay menu | R-55 | **not reached** (match ended before ESC could be observed) |
| F-J | Environment sanity: occlusion, clipping, readability of world shapes | R-15, DEC-026 | walked — 2 findings |

## Findings

### QA-001 · P0 · The colony falls during wave 1, every run — the game is unplayable
Flow F-E/F-F. Observed 3/3 runs (2 via 60 s timer expiry, 1 via READY UP early start).

Within seconds of "WAVE 1 — they're coming up from the dark":
- toasts read **"Civilians lost at the Saloon! ×8"** and **"Civilians lost at the Chapel! ×6"** —
  whole hotspots emptied in a *single* event, not one civilian at a time;
- the top bar goes `Saloon 8 | Chapel 6 | Homestead 6` → `Saloon 0 | Chapel 0 | Homestead 6`;
- the hero drops from `120 / 120` to `0 / 120` → "YOU WENT DOWN";
- six monster cards are standing **inside the team-spawn ring at map centre**, on top of the hero;
- `monsters left 6` never decreases and the kills table reads `0`;
- "THE COLONY HAS FALLEN — the hollow held to wave 1" every time.

Expected (PRD R-19: "wave 1 ≈ 6 Shamblers"; R-17: Shambler speed 2.0, damage 10; R-10: tunnels at the
cavern edges, spawn near centre): six slow monsters walk in from the breach tunnels ~40 units away,
taking tens of seconds to reach anything, and a 120 HP Gunslinger survives long enough to shoot back.
Observed: they are on the spawn point immediately and 20 civilians die in ~10 s.

Consequence: R-04 (wave interstitial), R-40/41/42 (XP, level-up, skill picker), R-32 (cooldowns) and
R-22 (sell) cannot be exercised by any player.

### QA-002 · P0 · Game freezes when the tab stops painting, then fast-forwards; input is dropped while frozen
Flow F-D. Repro: enter planning, then leave the tab idle/unfocused for a few seconds.
Observed: the planning countdown **froze at `0:57` across three consecutive observations**, and a click
on READY UP during that window did nothing (`0/1 ready` unchanged). Clicking again once the tab was
painting worked immediately. On resume the match state jumps in one step (this is the window in which
the 14-civilian wipe in QA-001 lands).
Expected: a real-time co-op match either keeps time or clamps the catch-up step; a player who alt-tabs
must not return to a dead colony, and UI clicks must not be silently swallowed.

### QA-003 · P1 · Lobby class-select highlight is always one pick behind
Flow F-C. Repro: Host → Lobby (Gunslinger selected, GUNSLINGER card highlighted) → click **RANCHER** →
player row correctly reads `Rancher`, but the **GUNSLINGER** card keeps the highlight → click
**SAWBONES** → row reads `Sawbones`, **RANCHER** is highlighted → click **GUNSLINGER** → row reads
`Gunslinger`, **SAWBONES** is highlighted.
Expected (S2): the card you picked is the card shown as picked. Observed: the highlight shows the
previous selection, so the two halves of the screen contradict each other on every pick.

### QA-004 · P1 · Planning has no map view and no camera pan — the wave preview can't be seen
Flow F-D. The planning camera is the same tight follow-cam as combat, centred on the hero; the four
breach tunnels are off-screen in every direction. Tried W/A/S/D, arrow keys, left-drag, and hovering
each screen edge — the view never moves.
Expected (S3 "Planning Phase (top-down map view)": map shows "colony cavern, 3 hotspots, entry tunnels,
TEAM SPAWN marker… ACTIVE entry points for next wave pulse red"; PRD R-05/R-63).
Observed: a player can never see which tunnels are hot, and can only build in the small patch of ground
around their own hero — the partial wave preview (DEC-018) is undeliverable as shipped.

### QA-005 · P1 · Placement ghost and placed defenses are near-invisible
Flow F-D. Selecting BARRICADE shows a small **dark disc** at the cursor with no silhouette and no
footprint — you cannot tell what you are placing or how big it is. After buying two barricades
(scrip 500 → 300, "scrip spent 200" on the defeat screen), the only thing on the ground is a thin
near-black vertical slab that is easy to mistake for scenery. MED STATION (200) placed at the same
zoom is a small dark box that only became legible once combat lighting changed.
Expected (S3): "ghost follows cursor → click valid zone to place (invalid zones tint red)" and existing
placeables shown clearly enough to click for the 50 % sell.
Observed: valid/invalid is a subtle dark-vs-white ring, and you cannot confidently find your own walls.

### QA-006 · P2 · Placement rejection is unexplained and easy to miss
Flow F-D. Clicking TURRET then open street ground (no building, no other defense visible nearby)
left scrip unchanged at 300 with no ghost shake; the only feedback is a small line
"invalid placement — keep off buildings, tunnel mouths and other defenses" printed **behind the shop
bar** in dim red, partly occluded by the shop tiles.
Expected (S3 state): "placement in invalid zone → rejected ghost shake"; PRD R-24 "invalid ghost
placement is visibly rejected".
Observed: no shake, no per-reason message, and the text that does appear is half-hidden.

### QA-007 · P2 · Wave banner never clears and toasts render on top of it
Flow F-E. "WAVE 1 / they're coming up from the dark" stays on screen for the entire wave. The
civilians-lost toasts and "Chapel has gone dark" draw straight through it, producing overlapping,
unreadable text — e.g. "Chapel has gone dark" struck across the middle of the word "WAVE".
Expected: a wave-start stinger that clears (R-64), with toasts stacked in their own lane.

### QA-008 · P2 · Team-spawn banner reads as a dark smear
Flow F-J. The spawn marker inside the glowing ring at map centre renders as an indistinct dark blob at
the shipped camera pitch — no readable standard or icon.
Expected (S3): "TEAM SPAWN marker (center — heroes enter & respawn here)" legible as a marker.

### QA-009 · P3 · Leaderboard shows a run nobody in this session played
Flow F-B/F-H. With the server running, Title → LEADERBOARD read "no runs recorded yet". After the first
run was recorded, the board showed **two** rows: `#1 probe · probe · wave 1` and
`#2 tex & doc · doc, tex · wave 1`. No second party ever played.
Expected (R-45): "every run is its own entry" — entries come from completed runs.
Observed: a demo/seed row appears in the live board on first write.

### QA-010 · P3 · Raw network error shown to the player on JOIN when no server is running
Flow F-A. With the game server down, JOIN with any code shows **"join failed: Failed to fetch"**.
With the server up the copy is correct ("join failed: bad or expired join code").
Expected (S1 state): a player-readable message; the no-server case is documented behaviour
(docs/web-playtest.md) but should not surface a fetch exception string.

### QA-011 · P3 · Spec contradiction: which key opens the skill picker?
PRD R-30 / DEC-017 say **N** opens the skill picker and R-61 specifies a "press N" prompt; PRD R-62 and
wireframe S4 say **hotkey L**. Could not be resolved by play (never levelled — see QA-001). Needs an
owner call before it can be tested.

## Requirements no flow could cover

Blocked by QA-001 (match never survives wave 1):
R-04 / S5 wave-complete interstitial · R-40, R-41, R-42, R-62 XP, level-up, skill picker and its badge ·
R-32 cooldown sweeps · R-31 Q/E ability behaviour · R-22 sell-for-50 % · R-35 out-of-combat regen ·
R-33 respawn *completion* (the "Respawning in 10s" overlay was seen; the respawn itself was not) ·
R-55 ESC overlay menu.

Blocked by QA-004: R-05 / R-24 entry-point pulse and tunnel-mouth placement exclusion.

Not observable solo: R-50 (2–4 player co-op), R-52 (interpolation / prediction), R-53 (disconnect toast).

## Escalations

- **Co-op (R-50, R-52, R-53, S2 multi-player states).** Needs two or more clients driven at once with
  a shared join code; a single tester cannot produce the timing this requires. The join-code path
  itself works (code `A7UZE5` generated, copy-to-clipboard toast confirmed).
- **Audio (R-64: wave stingers, western-twang UI).** No audio capture in this environment.

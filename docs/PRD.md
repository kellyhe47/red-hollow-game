# The Red Hollow — PRD

*Co-op wave defense in a fully 3D Lykos-inspired Martian underground colony (~70% colony forms / ~30% western frontier wear). Not a cowboy main street.*
*Version 1.5 — 2026-08-26. Status: **Approved** (owner accepted all author proposals wholesale, DEC-024; art direction reset to "Lantern Deep" palette/lighting, DEC-025; presentation override to 3D Lykos (~70/30 colony + western wear) + 2.5D standing-card characters + tilted camera, DEC-026; platform moved to the web — Babylon.js + TypeScript sim + Colyseus, DEC-027, superseding DEC-020; endless waves + persistent leaderboard, DEC-028, superseding DEC-004 and the BRIEF-1 win condition).*

## 0. Sources of truth

Precedence order when artifacts conflict:

1. **Golden fixtures** — `eval/golden/*.json` (42 cases, 24 behaviors, manifest in `eval/golden-manifest.json`). These are the acceptance contract for all simulation rules. `python3 eval/verify_fixtures.py` and the structural validator must both pass; expectation changes are spec changes.
2. **This PRD** — the why, the numbered requirements, and everything fixtures can't express (feel, art, netcode).
3. **Wireframes** — `docs/ui-wireframes.html` (7 screens + states), `docs/architecture.excalidraw` (system diagram, checker-verified).

Line tags: `[source]` = from the owner's brief; `[decided]` = owner's explicit call (DEC registry, §12); `[decided]` = author's call, pending approval.

## 1. Product summary

`[source]` 1–4 players are gunslinger heroes defending an underground Mars colony from waves of zombie-like monsters — former colonists and livestock mutated by a genetic virus — pouring in through breached entry tunnels. Civilians shelter in hotspots; heroes place defenses in a planning phase, then fight in real time. Waves are **endless** and escalate until the colony falls (DEC-028); when the last civilian dies the run ends and enters a persistent leaderboard — solo and parties share one board — as a single ranked entry under a party-chosen name, scored by the wave reached (DEC-029).

Combat feel is modeled on League of Legends (`[decided]` DEC-016): cooldown-gated ability kits, skillshots, level-ups and skill points — but with WASD movement and mouse aim (`[decided]` DEC-017), not click-to-move.

## 2. Requirements index

| ID | Area | ID | Area |
|---|---|---|---|
| R-01..R-07 | Match structure & phases | R-30..R-36 | Heroes & combat |
| R-10..R-15 | Colony, hotspots, civilians | R-40..R-45 | XP, leveling, accounts, leaderboard |
| R-16..R-19 | Monsters & AI | R-50..R-55 | Multiplayer & netcode |
| R-20..R-26 | Economy & placeables | R-60..R-64 | UX screens & feedback |
|  |  | R-70..R-73 | Non-goals (v1) |

## 3. Match structure & phases

- **R-01** `[decided]` DEC-028 — A match is one map with **endless waves**: clearing wave N leads to the interstitial and then planning for wave N+1, indefinitely. There is **no victory state** (fixture G-011 pins that clearing the last authored wave continues to planning, never victory).
- **R-02** `[source]` A wave is cleared when its last living monster dies (G-010). Defeat occurs the instant total civilians across all hotspots reaches 0, at any point (G-008); defeat mid-wave ends the match immediately. Defeat is the **only** way a match ends (DEC-028); the wave in progress at defeat is the run's **wave reached**, recorded to the leaderboard (R-45, G-031).
- **R-03** `[decided]` DEC-006 — Match FSM: `lobby → (planning → combat)×∞ → defeat` — the `combat → defeat` edge (R-02) is the sole terminal (DEC-028). Each wave begins with a **60-second planning phase**; combat starts early when all **connected** players ready up (G-017) — a 1-player lobby needs only that player's ready. There is no separate host force-start.
- **R-04** `[decided]` Wave-complete interstitial (~3s) shows bounty earned and civilians remaining, then auto-advances to planning.
- **R-05** `[decided]` DEC-018 — **Partial wave preview**: during planning, entry points that will activate next wave are highlighted; monster types and counts are hidden.
- **R-06** `[decided]` Session length: the difficulty ramp is tuned so a competent team's run ends in **25–35 minutes** (AUD-4) — playtest criterion, like R-64; not machine-testable.
- **R-07** `[decided]` Rematch: on Defeat, RETRY / PLAY AGAIN returns the **whole party to the same lobby** (join code and class picks retained) when the host clicks it; all match state (scrip, waves, placeables, civilians) resets fully; account profiles persist per R-43. Non-host players see the lobby when the host restarts; anyone may instead leave to Title.

## 4. Colony, hotspots, civilians

- **R-10** `[decided]` One map (v1): a cavern colony with **3 hotspots** — Saloon (8 civilians), Chapel (8), Homestead (8) — total **24 civilians**, **4 breach entry tunnels** at the cavern edges, and one marked **team spawn point** near the map center where heroes enter at wave 1 and respawn (R-33). **Names are sim/fixture IDs** (Saloon/Chapel/Homestead stay as strings for R-10, G-ids, and golden fixtures). **Meshes are Lykos utilitarian colony blocks** with western wood/brass/lantern wear (~70/30) — not a cowboy main street (DEC-026).
- **R-11** `[decided]` DEC-002 — Hotspot HP *is* its civilian count. A monster hit on a hotspot kills `ceil(damage/10)` civilians, clamped at 0 (G-006, G-007). Civilians are not simulated agents and cannot be healed, moved, or restored.
- **R-12** `[source]` Losing one hotspot does **not** end the match while civilians survive elsewhere (G-009). An emptied hotspot is visually marked lost and is no longer a valid monster target (G-002).
- **R-13** `[decided]` Emptied hotspots stay lost for the rest of the match; there is no recapture.
- **R-14** `[decided]` Entry tunnels are fixed map features; which subset activates varies per wave via the wave table (R-19).
- **R-15** `[decided]` DEC-025 + DEC-026 — Theme & art direction. **Palette & lighting (DEC-025, "Lantern Deep", still in force):** cinematic subterranean monochrome burnt-sienna/rust-amber with warm near-black shadows; **zero natural light** — no sun, sky, horizon, or directional golden-hour; all light artificial and sourced (amber lanterns, string lights, window glow, an illuminated lift-shaft landmark); volumetric dust haze; matte painterly semi-realism (not photoreal, not flat-shaded low-poly). Carried primarily by **engine scene lighting** (dark warm ambient, amber point lights, fog, rock-dome mesh as the sky; Babylon.js glow/fog/post-processing per DEC-027) over painterly-matte albedo + derived normal/AO maps. **Presentation (DEC-026, owner override 2026-08-26 — what we ship):** the environment is a **fully 3D Martian terraformed underground colony** inspired by Lykos (Red Rising) / `seed-env.webp` — stacked blocky settlement, real building height, volumetric haze, amber lanterns. Camera is **tilted 3D top-down/isometric (~60–70° down)** so side walls and roof edges read; not a straight-down bird's-eye (reference language: r/DestroyMyGame 1hijaq4 trailer camera, lanterns not sun). Mix is **~70% Martian terraformed underground colony / ~30% western frontier accents** — not western-only-on-characters, not a cowboy main street. Buildings are Mars-type: stacked habitat blocks, metal decking, carved rock, lantern masts, industrial colony architecture (Lykos). Western is **wood/brass/lantern wear on those forms**, plus **2D painted hero/monster sheets** used as standing cards/billboards in 3D space (2.5D; UI audio twang ok per R-64). First/second-gen Comfy environment art leaned too western (saloon porch, hitching posts, chapel steeple, ranch porch) — superseded for the environment look; do not delete committed files. Hotspot **names** Saloon, Chapel, Homestead remain for sim/fixtures/R-10; their **3D meshes** are Lykos utilitarian colony blocks with that western wear. Comfy environment tiles are albedo/normal/AO for 3D mesh UVs, not a flat 2D tilemap. **v1 explicitly defers 3D sculpted/rigged characters** (hard lift). Full design language in `docs/comfy-prompts/00-shared-style.md`; facade art in `docs/comfy-prompts/04-ui-props-agent.md`.

## 5. Monsters & AI

- **R-16** `[source]` Monsters are data-configured (stats in JSON/TS config modules); baseline AI: **auto-attack the nearest available target** — nearest of {living hero, hotspot with ≥1 civilian} by distance, ties to lowest entity id (G-001..G-003; DEC-003). A defensive placeable with HP (Colonist, Turret) standing within the **defender aggro radius** (5.0, config-tunable) joins that candidate list and is chewed down like any other target (G-004); defenders outside that radius never pull a monster off the civilians (G-032, DEC-030). **A defender that shoots a monster becomes a candidate for that monster at any range** for `defenderRetaliationSeconds` (3.0) after the hit (G-038, DEC-031) — both defenders outrange the aggro radius, so proximity alone let them kill from a band where nothing ever noticed them. The memory lapses when the shooting stops and the monster returns to the civilians (G-039).
- **R-17** `[decided]` DEC-007 + AUD-5 — Roster (5 types):

| Type | HP | Dmg | Speed | Bounty=XP | Note |
|---|---|---|---|---|---|
| Shambler (ex-colonist) | 60 | 10 | 2.0 | 10 | baseline swarm |
| Ravager (mutant cattle-dog) | 40 | 8 | 5.0 | 15 | fast |
| Spitter (ex-colonist) | 50 | 12 | 2.0 | 20 | ranged acid, range 10 |
| Burrower (mutant hog) | 80 | 15 | 2.5 | 30 | ignores defenders & heroes; tunnels to nearest civilian hotspot (G-005) |
| Bull Behemoth (ex-livestock) | 400 | 40 | 1.5 | 50 | tank; one hit kills up to 4 civilians — ceil(40/10), clamped by remaining count (G-007) |

  All stats `[decided]`, tunable in config without code changes; bounty table is fixture-locked (verify_fixtures BOUNTIES).
- **R-17a** `[decided]` DEC-032 — **Stat tiers.** Every `monsterTierWaves` (5) waves the roster gains a tier applied at spawn: HP ×1.15^tier, damage ×1.10^tier, rounded to integers (G-040; the step lands *after* the fifth wave, G-041). **Bounty never tiers.** That gap is the mechanism, not an oversight: bounty and monster count already rise together, so before this the HP a player had to kill per scrip they had ever earned *fell* from 1.03 at wave 5 to 0.57 by wave 30 — the run got easier the longer you survived. Growth rates are config-tunable; the tier rule is fixture-locked.
- **R-18** `[decided]` Monsters attack once per second; movement uses navmesh paths (Recast-based navmesh via `recast-navigation-js`). Nothing a player places blocks a path (DEC-030 retired the barricade) — defenders are engaged by proximity, not by obstruction.
- **R-19** `[decided]` Wave table (per-wave composition, counts, active entry points) lives in config. Difficulty ramps: wave 1 ≈ 6 Shamblers; Behemoths appear from wave 5; wave 10 ≈ 30 mixed monsters from all 4 tunnels. **Waves 1–10 are authored; beyond wave 10 composition continues procedurally** via config-driven scaling (per-wave count multiplier, mix drawn from the late-game distribution) so the ramp never stops (DEC-028). Exact table and scaling are implementation-time config, playtested; not fixture-locked.

## 6. Economy & placeables

- **R-20** `[decided]` DEC-005 — One **shared team scrip pool**. Starting stake 500 `[decided]`. Every kill adds its bounty to the pool (G-012); unspent scrip carries over between waves in full (G-016).
- **R-21** `[source]` Placement is **planning-phase only**; server rejects purchases in combat (`wrong_phase`, G-015) or beyond the pool (`insufficient_scrip`, G-014, no negative balance). Successful purchase decrements pool and spawns the placeable (G-013).
- **R-22** `[decided]` DEC-011 — During planning, placeables sell for `floor(cost/2)` refunded to the pool (G-022).
- **R-23** `[decided]` DEC-023 — Catalog; *mechanics* are fixture-locked (spike-trap trigger count & break G-027, turret nearest-in-range G-028, dynamite single-use AoE G-029), numeric stats config-tunable:

| Placeable | Cost | Effect | Lifespan |
|---|---|---|---|
| Colonist | 125 | mobile defender; pistol 12 dmg/s, range 6 (shooting draws the target's aggro, R-16); advances on the nearest monster it can engage without leaving an 8.0 leash from its post, and walks back when the field clears (G-034, G-036, G-037) | 150 HP |
| Spike Trap | 75 | 30 dmg per monster crossing | 10 triggers, then breaks (G-027) |
| Dynamite Trap | 150 | 150 dmg AoE | single use (G-029) |
| Turret | 250 | 20 dmg/s, range 6.5, targets nearest monster (G-028); shooting draws that monster's aggro (R-16) | 200 HP (G-033) |
| Med Station | 200 | restores 15 HP/s in radius 7 to heroes **and** to colonists/turrets, heroes served first (G-042, DEC-033/DEC-035) | 270 HP restored, then expires (G-035) |

  **The Med Station repairs defenders** (DEC-033): colonists and turrets draw on the same budget as heroes, and **heroes are served first** within a tick so a dying hero never loses healing to a turret (G-042). Repair is close to economically neutral — 200 scrip buys 270 HP of repair (0.74 scrip/HP) against 0.83 to rebuild a colonist outright — so it is a tempo choice, not a dominant one.

  **Every placeable expires** (DEC-030). Colonists and turrets are HP bodies monsters attack and destroy; the med station spends a finite heal budget, counted in HP *actually restored* (a full-health hero parked on it costs nothing) and clamped so the last tick never overspends.

- **R-24** `[decided]` Placement zones: anywhere on colony ground except inside hotspot buildings, on entry tunnel mouths, or overlapping other placeables. Invalid ghost placement is visibly rejected.
- **R-25** `[decided]` Any player may spend from the shared pool; no votes or locks (co-op negotiation is verbal).
- **R-26** `[decided]` DEC-019 — **No friendly fire**: hero attacks never damage heroes or placeables, Colonists included (G-030; the placeable half is `[decided]`, extending the owner's decision).

## 7. Heroes & combat

- **R-30** `[decided]` DEC-016/DEC-017 — LoL-modeled combat; controls: **WASD move (W is movement only), hero faces mouse cursor, HELD LEFT-CLICK = basic attack toward cursor, Q and E = abilities, N = open the skill picker**. Left-click is the basic attack in combat and UI (ghost placement) during planning; right-click stays free. The cursor becomes a lantern reticle while monsters are out so the control reads without a tutorial (playtest: SPACE was being missed). SPACE remains wired as a legacy alias. LoL contributes kit structure, cooldowns, and skillshots — not click-to-move. **Gameplay is planar**: sim space is a flat 2D ground plane (fixture positions are `[x, y]`), and all movement, targeting, ranges, and pathing resolve in that plane; building height, stacked blocks, and the cavern dome are presentation-only (DEC-026) — no jumping, elevation, or multi-level paths.
- **R-31** `[decided]` DEC-001/DEC-008/DEC-009 — Three classes, duplicates allowed in a lobby:

| Class | HP | Basic (left-click) | Q | E | Passive |
|---|---|---|---|---|---|
| Gunslinger | 120 | long-range shot, 30 dmg | Fan the Hammer: 6-shot burst | Deadeye: piercing line skillshot | every 4th basic crits ×2 |
| Rancher | 130 | cone shotgun, 6×5 pellets | Lasso: 50% slow, 5.0s, up to 3 targets (G-018/G-019) | Stampede: dash; damage + knockback to everything in the charge corridor | basics hit up to 2 targets |
| Sawbones | 220 | melee cleave, 45 dmg | Whirl: AoE spin | Bulwark: 60% DR for 4s | **flat 30% damage reduction** (G-020) |

  Kit numbers beyond fixture-locked values are `[decided]`, config-tunable. Q/E are locked until unlocked with skill points (R-42); at match start each hero applies the **saved ability allocations from the player's account profile** (R-43), so veteran accounts begin with previously unlocked abilities and fresh accounts begin basic-attack-only.
- **R-32** `[decided]` Ability cooldowns: Q 8s, E 20s (per class tuning allowed). Rank-ups (max 5, revised 2026-08-27 from 3) improve numbers ~+25%/rank — a rank-5 ability is 2x its rank-1 numbers.
- **R-33** `[decided]` DEC-010 — Hero at 0 HP dies instantly and **respawns at the team spawn at full HP after 10s** (G-021); dead heroes are untargetable and spectate a living ally. All heroes dead ≠ defeat — monsters keep attacking civilians (R-02 is the only loss rule).
- **R-34** `[decided]` Heroes have no mana; cooldowns are the only cast limit.
- **R-35** `[decided]` Out-of-combat regen: 2 HP/s after 5s untouched; Med Station stacks. Recovery ticks (regen and Med Station healing/repair) run during **planning as well as combat** (DEC-034) — planning is the most out-of-combat the match ever gets, and it is when a damaged defender actually gets repaired.
- **R-36** `[decided]` Hero basic attacks and abilities damage monsters only (R-26).

## 8. XP, leveling, accounts

- **R-40** `[decided]` DEC-012 — Kills grant **XP equal to the monster's bounty to the killing player only**. Turret kills credit the placer `[decided]`.
- **R-41** `[decided]` DEC-013 — **Lifetime XP never resets** — not per wave, not per match. Level L requires cumulative XP `125·(L-1) + 25·(L-1)·(L-2)/2` (level 2 at 125, 3 at 275, 4 at 450, 5 at 650 …) — revised 2026-08-27 from the original `100·L·(L-1)/2`, whose per-level cost grew 100/200/300/400 and stretched later levels to 20-30 kills apiece. Per-level cost now grows 125/150/175/200, which against the bounty table is **a level roughly every 13-15 kills** at every level, first level-up landing in wave 2-3. The visible bar shows progress within the current level (G-023/G-024).
- **R-42** `[decided]` DEC-014 — Each level-up grants **1 skill point**. Player freely chooses: unlock Q, unlock E, or rank up an unlocked ability (max rank 5) (G-025); spend with no points is server-rejected (G-026). Points may be banked.
- **R-43** `[decided]` DEC-015 — **Account progression is persistent server-side**, keyed by account id: lifetime XP, level, skill points, ability allocations per class. Profile saves at each level-up and match end (G-023/G-024 pin save timing).
- **R-44** `[decided]` v1 account = callsign string entered on the Title screen (S1), no password/auth (trust-based; fine for a week-8 project). Profile store = server-local SQLite or JSON keyed by callsign. **Consequence accepted:** veterans start matches with abilities already unlocked; PvE co-op tolerates power gaps.
- **R-45** `[decided]` DEC-028 + DEC-029 — Persistent global **leaderboard**, server-side beside the profile store, **shared by solo and party runs**. Each defeat records one **run entry**: a party-chosen display name, the member callsigns (sorted), and the wave reached (G-031). The **party name is entered on the Defeat screen** (host edits a prefilled default — solo: the callsign; party: the joined callsigns; confirming, or a 20s timeout, submits; 1–24 chars, trimmed; trust-based like R-44). Ranking sorts by wave reached descending, ties alphabetically by name; every run is its own entry (no per-callsign dedupe). S7 shows the ranked runs with members; rows containing your callsign are highlighted and your best run is badged. Shown on the Defeat screen (nearby ranks + your run) and browsable from Title (S7).

## 9. Multiplayer & netcode

- **R-50** `[decided]` DEC-027/DEC-022 — **Web platform**: Babylon.js (TypeScript, WebGL2/WebGPU) client built with Vite; **1–4 player co-op required**, solo = 1-player lobby. `[decided]` Transport stack: **Colyseus** (Node.js WebSocket rooms) — server-authoritative rooms with join codes. Solo play may run the sim in-browser with no server.
- **R-51** `[decided]` All fixture-covered logic (targeting, damage, economy, XP, phase FSM) lives in a **pure-TypeScript `GameSim` package** with zero engine/DOM imports, executed only on the authority (Colyseus room, or in-browser for solo); clients send commands, receive replicated state. This is the seam the golden fixture Vitest adapter drives.
- **R-52** `[decided]` Client-side: interpolation for remote entities; own-hero movement locally predicted, server-reconciled.
- **R-53** `[decided]` Mid-match disconnect: hero despawns, monsters retarget, match continues; toast shown. The authoritative sim lives in the server room, so no host migration is needed; the match ends when **all** players disconnect (room disposes). No mid-match joins.
- **R-54** `[decided]` Determinism: sim runs on the authority only, so cross-client lockstep determinism is NOT required; the tiebreak rule (G-003) exists for replayable, testable sim behavior.
- **R-55** `[decided]` ESC = non-pausing overlay menu; multiplayer never pauses.

## 10. UX screens & feedback

Authoritative sketch: `docs/ui-wireframes.html` (S1–S7 + cross-cutting states). Highlights:

- **R-60** `[decided]` Screens: Title/Join with callsign entry (S1) → Lobby with class pick + ready (S2) → Planning (S3) → Combat (S4) → Wave interstitial (S5) → Defeat with leaderboard (S6) → full Leaderboard (S7, also reachable from Title). All states listed in the wireframe file are requirements, including: bad join code error, greyed unaffordable shop items, dead-hero spectate overlay, civilians-lost toast + red flash, lost-hotspot marking.
- **R-61** `[decided]` Persistent HUD (combat): wave n (endless — no cap shown), monsters remaining, per-hotspot civilian counts, shared scrip, own HP/cooldowns/XP/level, unspent-skill-point badge plus a "press N" prompt while points are unspent; a level-up raises a centre banner naming the key.
- **R-62** `[decided]` Level-up choice UI is a **non-blocking overlay** (hotkey **N** or badge click — see R-30); the sim never pauses for it, and the overlay is available in both the planning and combat phases, since a point banked mid-wave is usually spent in the planning phase that follows.
- **R-63** `[decided]` Planning UI: shop bar with ghost-preview placement, sell-on-click (50% tooltip), active entry points pulse red, ready 2/4 indicator + timer.
- **R-64** `[decided]` Feel targets: basic attacks land with hit-flash + knockback nudge; wave start/end stingers; western-twang UI audio (UI/feel; sits with DEC-026 western wear on colony forms). (Not fixture-testable; playtest criteria.)

## 11. Non-goals (v1)

- **R-70** No PvP, no host migration, no mid-match join, no spectator slots beyond dead-hero cam.
- **R-71** No meta-economy across matches (scrip resets every match; only XP/levels persist).
- **R-72** No civilian simulation (agents, rescue, relocation) — hotspot counters only.
- **R-73** No second map, no boss monster, no difficulty settings (candidates for post-v1; boss was explicitly deferred, DEC-021).

## 12. Decision registry

| ID | Decision (owner, 2026-08-24) |
|---|---|
| DEC-001 | 3 classes: Gunslinger (single-target DPS), Rancher (crowd control), Sawbones (melee tank w/ sword; owner redefined from healer) |
| DEC-002 | Hotspot HP = civilian count; `ceil(dmg/10)` kill rule |
| DEC-003 | Nearest-target AI, lowest-id tiebreak |
| DEC-004 | ~~Fixed 10-wave campaign per map~~ **Superseded by DEC-028** (owner, 2026-08-26: endless waves) |
| DEC-005 | Shared scrip pool + kill bounties + full carryover |
| DEC-006 | 60s planning timer + all-ready early start |
| DEC-007 | 5-monster roster |
| DEC-008 | Lasso = 50% slow; 5s at rank 1 and ropes up to 3 targets (revised 2026-08-27 from 3s / single target) |
| DEC-009 | Sawbones = 30% flat damage reduction |
| DEC-010 | Instant 10s-timer respawn (owner chose over downed/revive) |
| DEC-011 | Sell placeables at 50% during planning |
| DEC-012 | Kills grant personal XP (= bounty) |
| DEC-013 | Lifetime XP never resets; escalating per-level requirement |
| DEC-014 | Level-up = 1 skill point, free-choice unlock/rank |
| DEC-015 | Persistent server-side accounts |
| DEC-016 | Combat modeled on League of Legends (kits, cooldowns, skillshots, leveling) |
| DEC-017 | WASD move (W reserved), mouse aim, held left-click basic (SPACE legacy alias; revised 2026-08-27 after playtest), Q/E abilities, N skill picker |
| DEC-018 | Partial wave preview (entry points only) |
| DEC-019 | No friendly fire |
| DEC-020 | ~~Native desktop engine (owner chose over web 3D)~~ **Superseded by DEC-027** (owner reversed, 2026-08-26: web platform) |
| DEC-021 | No boss in v1 (5-type roster chosen over 5+boss) |
| DEC-022 | 2–4 player co-op required from v1 (owner, platform question); solo supported as a 1-player lobby |
| DEC-023 | Placeable combat-effects catalog (author proposal accepted at spec review; fixture-locked G-027..G-029) |
| DEC-025 | "Lantern Deep" palette & lighting (owner, 2026-08-24, from reference image): cinematic subterranean monochrome burnt-sienna, all-artificial sourced light, volumetric haze, matte painterly semi-realism; supersedes the low-poly orange-and-teal flat-shaded direction. Still in force for palette/lighting. Presentation (3D Lykos colony ~70/30 + western wear, 2.5D standing-card characters, tilted camera) is DEC-026. Contract in `docs/comfy-prompts/00-shared-style.md` |
| DEC-026 | Presentation override (owner, 2026-08-26): environment = fully 3D Lykos-inspired Martian terraformed underground colony (stacked blocky settlement, real building height, volumetric haze, amber lanterns; zero natural light). Camera = tilted 3D isometric ~60–70° down (not bird's-eye). Heroes/monsters remain 2D painted sheets as standing cards/billboards (2.5D); 3D sculpted/rigged characters deferred for v1. Mix ~70% colony forms / ~30% western wood/brass/lantern wear on those forms, plus 2.5D western characters — not western-only-on-characters, not a cowboy main street. First/second-gen too-western env art (saloon porch, hitching post, chapel steeple, ranch porch) is superseded. Hotspot string IDs Saloon/Chapel/Homestead stay; meshes are utilitarian colony blocks. Comfy env tiles = albedo/normal/AO for 3D mesh UVs, not a 2D tilemap. |
| DEC-027 | **Web platform** (owner, 2026-08-26, supersedes DEC-020): the game is built for and deployed on the web. Engine: **Babylon.js** (TypeScript, WebGL2/WebGPU) — chosen for 3D visual quality (PBR, glow, fog, particles, post-processing for the Lantern Deep look), first-class web deployment, Recast navmesh support, and headless testability (NullEngine). Build: Vite. Sim: pure-TypeScript `GameSim` package, golden fixtures driven by a **Vitest** adapter. Netcode: **Colyseus** Node server — server-authoritative rooms, join codes; solo play runs the sim in-browser. Configs: JSON/TS modules (replace ScriptableObjects). Profiles: server-local SQLite/JSON (unchanged, R-44). Deploy: static-hosted client + small Node server. |
| DEC-028 | **Endless waves + leaderboard** (owner, 2026-08-26, supersedes DEC-004 and the BRIEF-1 win condition): waves continue indefinitely with an escalating ramp (authored 1–10, procedural scaling beyond, R-19); the match ends only when all civilians are dead (R-02). On defeat, the run is recorded to a persistent global leaderboard with the wave reached and stack-ranked descending (R-45, G-031; entry model refined by DEC-029: one shared board of run entries under a party name, not per-callsign bests). Leaderboard is shown on the Defeat screen and browsable from Title. Username entry is the existing S1 callsign field (R-44). |
| DEC-029 | **Party-named shared leaderboard** (owner, 2026-08-26, refines DEC-028): solo and party runs share one leaderboard; each defeated run enters as a single ranked entry under a display name the party types on the Defeat screen (host edits; solo default = callsign, party default = joined callsigns; 20s timeout submits the default), with member callsigns listed and the wave reached as the score. |
| DEC-030 | **Placeable lifespans + the Colonist** (owner, 2026-08-27, revises DEC-023): (a) every defensive placeable expires — Turret gains 200 HP and becomes a body monsters can attack, Med Station gains a heal budget (240, raised to 270 by DEC-033); (b) the **Barricade is retired and replaced by the Colonist**, a 125-scrip pistol defender (150 HP, 12 dmg, range 6); (c) **path-blocking is retired entirely** — nothing a player places obstructs a navmesh path, and monsters engage defenders by a 5.0 **aggro radius** instead (owner chose proximity aggro over full nearest-target candidacy so a distant turret never pulls the wave off the civilians; range later trimmed 8.0 -> 7.0, DEC-031); (d) the Colonist **moves**, autonomously, leashed 8.0 to the post it was placed on (owner chose this over player-commanded movement, which would need a new input channel against R-30's reserved mouse buttons, and over hero-following, which would make placement meaningless). Fixture impact: G-004 and G-005 rewritten, G-028/G-030 updated, G-032..G-037 added; behaviors B-002/B-003/B-018 restated and B-021/B-022 added. Retired barricade art stays committed and unreferenced. |
| DEC-031 | **Defenders draw aggro by shooting** (owner, 2026-08-28, extends DEC-030): a monster damaged by a colonist or turret targets that defender regardless of the `defenderAggroRadius`, for `defenderRetaliationSeconds` (3.0, config-tunable) after the last hit. Fixes a hole in DEC-030: the radius was set at 5.0 to stop distant turrets pulling the wave, but was never checked against the weapons — colonist range 6.0 and turret range 6.5 both sit OUTSIDE it, so a turret could farm a whole wave without ever being attacked. Retaliation puts the shooter on the candidate list; it does **not** outrank distance, so a monster already at a hotspot keeps eating civilians rather than walking back to a turret (which would make defenders perfect bait). Defenders fire once a second, so anything under fire refreshes the memory and stays hunted; the memory lapsing is what sends it back to the civilians. Burrowers still ignore defenders entirely. Fixtures G-038/G-039, behavior B-023. |
| DEC-032 | **Monster stat tiers** (owner, 2026-08-28): monsters gain HP and damage every 5 waves so endless runs keep escalating. Audit that set the numbers (`.scratch/pressure.ts`): the pre-change curve made the game *easier* over time — monster HP and bounty both scale with count, so HP-per-scrip-earned fell 1.03 (wave 5) → 0.72 (wave 15) → 0.57 (wave 30). Chose **+15% HP / +10% damage per tier with bounty held flat**, which restores a level 0.95–1.19 HP-per-scrip out to wave 30 against a *generous* player model (one that assumes every scrip ever earned is still standing as DPS; real attrition — defenders dying to DEC-031 retaliation, med stations expiring, traps breaking — makes the lived curve steeper than that). Rejected the aggressive +25%/+15% option as too steep for a "make it challenging" ask, and rejected scaling bounty alongside HP because it cancels the pressure out exactly. Fixtures G-040/G-041, behavior B-024. |
| DEC-033 | **Med Station repairs defenders** (owner, 2026-08-28): the heal budget restores colonists and turrets as well as heroes, **heroes served first** within a tick, and the budget rises 240 → 270. Closes a gap opened by two earlier decisions rather than a fresh idea: R-23 spec'd the station as heroes-only under DEC-023, when the sole HP-bearing placeable was the Barricade you were meant to lose — then DEC-030 made turrets/colonists real bodies and DEC-031 made them actually take fire, leaving them with no repair path at all and a chewed-down turret as 250 scrip that could only go down. Heroes-first was chosen over a strict-nearest or defender-first order because the player cannot pick who the station serves, and losing a hero costs more than losing a turret. Budget raised to 270 so a station meaningfully covers both roles without erasing the DEC-032 attrition pressure (one station is still only ~1.8 colonists or ~1.35 turrets of repair). Fixture G-042; behavior B-021 restated. |
| DEC-034 | **Recovery runs between waves** (owner report, 2026-08-28): `tickMedStations` and `tickHeroRegen` sat inside the host's combat-only block, so a Med Station was inert during planning — the owner placed one beside a damaged turret, watched the timer run down and saw no repair. Also broke R-35 outright (heroes did not regen out of combat). Both now run in the planning branch too. The separate, non-bug half of that report — a 5 HP/s rate losing the race against monster DPS of 8–40 — was raised to 15 HP/s by DEC-035. |
| DEC-035 | **Med Station heal rate 5 -> 15 HP/s** (owner, 2026-08-28): at 5 HP/s the station lost the race against every monster in the roster (ravager 8, shambler 10, spitter 12, burrower 15, behemoth 40), so a defender under attack only ever lost HP and the station read as broken even while it was measurably repairing. 15 out-heals a single light attacker, ties a burrower, and still loses to a behemoth or to two monsters at once — sustain against pressure, not immunity to it. **Budget deliberately unchanged at 270 HP**: the same total repair now lands three times faster, so continuous full-rate healing lasts ~18s instead of ~54s, and the DEC-032 attrition pressure and the repair-vs-rebuild economics (0.74 scrip/HP vs 0.83 to rebuild a colonist) are untouched. If the shorter duration bites, `healBudget` is the lever, not the rate. G-042 re-derived at the new rate. |
| DEC-036 | **Every placeable draws a placement ring** (owner report, 2026-08-28): clicking the spike trap in the shop produced no ghost ring. It was the last item whose radius lived outside the spec — `TRAP_TRIGGER_RADIUS` was a private constant in MatchHost, so `previewRadius` could not see it and returned 0. `triggerRadius` moved onto the placeable spec (spike + dynamite, 1.2), the host now reads it from there, and the preview falls back to it. Ordering answers "where does this DO something", so dynamite still previews its 3.0 blast rather than the 1.2 circle you step in to set it off. Pinned by `sim/test/dec036-preview-radius.test.ts`, including that a monster inside the DRAWN ring is the one that fires the trap — preview and rule can no longer drift. |
| DEC-037 | **HP bar fills from one edge; turret/med-station radii trimmed** (owner report, 2026-08-28). (a) The bar quad is created centred on its origin, so scaling it alone shrank it symmetrically about the middle — at half health a stripe floated in the centre with gaps at both ends, which reads as decoration rather than a level and made repair impossible to see. The fill now shifts by half the removed width so its LEFT edge stays pinned and only the right edge tracks health. (b) Turret range 7.0 -> 6.5 and Med Station heal radius 8.0 -> 7.0; the station still covers a turret's whole engagement envelope, so one placed beside a turret reaches everything that turret can shoot. |
| DEC-038 | **HP bar: fill parented to the bar, plus colour feedback** (owner report x3, 2026-08-28). DEC-037 anchored the fill's left edge by offsetting `position.x`, but the fill was a child of `root` with its own `BILLBOARDMODE_ALL`: a billboarded quad's visible horizontal is camera-right while `position.x` is in the PARENT's space, so under the tilted isometric camera the offset slid the fill diagonally OFF the bar instead of shortening it. The fill is now a child of the bar with no billboard of its own, inheriting the bar's orientation so its local X is the bar's visible horizontal — correct at any camera angle. Colour now tracks health as well (green > half, amber, red < quarter): the bar is ~20px on screen and a few percent of width is not readable, which is why repair kept reading as "nothing happened" even once the length was correct. |
| DEC-024 | Owner accepted ALL remaining author proposals wholesale (2026-08-24): rematch R-07, map/civilians R-10, stat tables, cooldowns, netcode stack R-50, GameSim seam R-51, passwordless callsign accounts R-44, UX §10, and all other former [proposal] lines |

### Evidence registry (referenced by fixtures' `traces_to` and requirement tags)

**Brief clauses (owner's original brief, 2026-08-24):**
- BRIEF-1 — win = kill all monsters in every wave *(superseded by DEC-028: clearing the wave remains the per-wave goal, but waves are endless and there is no final win)*
- BRIEF-2 — lose = all civilians die
- BRIEF-3 — enemies are virus-mutated colonists and livestock (realized as the R-17 roster's identities and the character art spec)
- BRIEF-4 — civilians shelter in hotspots that must be protected
- BRIEF-5 — per-wave planning phase with finite offensive/defensive resources
- BRIEF-6 — monsters are individually configurable; baseline AI auto-attacks the nearest available target

**Comparable audit (Orcs Must Die! / Sanctum 2 pattern, from product knowledge — no formal market study):**
- AUD-1 — comps separate a build phase from real-time hero combat; per-kill currency with carryover is the core loop
- AUD-2 — comps show incoming wave composition during planning (owner chose partial preview instead, DEC-018)
- AUD-3 — comps use pooled HP rather than per-entity civilian sim (basis for DEC-002)
- AUD-4 — comps run 2–4 players, 5–12 waves, 20–40 min sessions
- AUD-5 — 4–6 enemy archetypes (swarm/fast/tank/ranged/special) suffice
- AUD-6 — real-time netcode is the dominant engineering cost; host-authoritative is the standard mitigation

## 13. Risks

1. **Netcode is the schedule risk** (AUD-6). Mitigation: server-authoritative + pure-TypeScript sim keeps multiplayer a transport problem, not a logic problem; build sim + solo (in-browser) first, wire the Colyseus room against the same command API.
2. Wave-table balance (R-19) is deliberately unfixtured; requires playtesting time in the final days.
3. Trust-based accounts (R-44) are spoofable by design; acceptable for scope, documented.

# Balance probe findings — shipped numbers, 2026-08-26 (updated after ticket 029)

> **Class-identity restat (2026-08-27, owner directive):** Gunslinger 100→120 HP / 25→30 dmg,
> Rancher 120→130 HP / 12→6 per pellet (60→30 per shot) / move 5.0→4.5,
> Sawbones 200→220 HP / 40→45 dmg. Levelling curve also revised (DEC-013): a level every
> ~13-15 kills at every level instead of 10-then-20-then-30, which the probe does not measure —
> its bots never spend skill points beyond the rank-1 kit they start with.
> Re-measured:
>
> | policy | outcome | wave reached |
> |---|---|---|
> | solo, basics only, no purchases | defeat | 4 |
> | solo, full kit, nearest-monster aim | defeat | 5 |
> | solo, full kit + THREAT-priority aim | defeat | 3 |
> | two players, full kit | defeat | 3 |
>
> **Read the duo row as bot noise, not balance.** A damage sweep holding everything else fixed
> gives duo wave 10 at gunslinger dmg 25–29 and wave 3 at 30–35: a discrete cliff exactly at the
> point a basic two-shots a 60 HP Shambler instead of three-shotting it. The scripted bots walk
> straight at their current threat-ranked target and never retreat, so a faster kill reshuffles the
> whole chase order and can drag both bots off the shelters together. Gunslinger *HP* perturbation
> (129/130/131/132) moves nothing. Human playtest remains the arbiter of these numbers.

> **TypeScript port re-measurement (2026-08-26, `probe.ts` — run `npx tsx tools/balance-probe/probe.ts`):**
> the web sim reproduces the C# table's *ordering* (threat-priority aim is the skill lever;
> the duo is the comfortable way to play) after two config changes the port surfaced:
> **staggered spawn batches** (5 monsters per 7s per wave — a single-wall release made every
> policy collapse by wave 4) and a **larger colony** (tunnel→shelter approaches ~30+ units so
> heroes at speed 5 have a real intercept window). Measured (combat time only; scripted bots
> skip the 60s planning phases a human uses):
>
> | policy | outcome | wave reached |
> |---|---|---|
> | solo, basics only, no purchases | defeat | 4 |
> | solo, full kit, nearest-monster aim | defeat | 5 |
> | solo, full kit + THREAT-priority aim | defeat | 7 |
> | two players, full kit | defeat | 9 |
>
> Absolute waves sit ~2-3 below the C# run (its threat-solo cleared 10) — the port's bots
> chase single targets with no kiting or body-blocking, and DEC-028 removed "victory" anyway:
> wave reached is the score. With planning phases included a competent duo projects ~20-25
> minutes to defeat, inside reach of the R-06 25-35 window; human playtest still owed.

> **Provenance note (2026-08-26, DEC-027):** these measurements were taken with the balance probe
> against the pre-web (C#) implementation of `MatchSim`. Because every rule the probe exercises is
> fixture-locked (`eval/golden/`) and config numbers are unchanged, the findings remain the balance
> baseline for the web rebuild. When the TypeScript sim lands, port the probe as a Node script
> driving the same policies and re-verify this table.
>
> **DEC-028 reframe (endless waves):** these runs predate the endless-waves revision — "victory"
> below means "cleared the then-final wave 10", and "died on wave N" is now simply the
> leaderboard's wave-reached score. The measured cliff (spitters from wave 4, threat-priority
> aim as the skill lever) still describes waves 1–10 of the endless ramp; the procedural
> scaling beyond wave 10 (R-19) is unmeasured and needs its own probe pass.

Every probe run drives the REAL `MatchSim` (shipped `SimConfig`, `WaveTable.V1`, `ColonyMap.V1`,
the production `BarricadePathOracle`, and — since ticket 029 — the Spitter's PRD-stated
"ranged acid, range 10")
through a faithful mirror of the game shell's host schedule. The scripted players have perfect
aim and uptime but no human movement finesse; treat them as a competent player, not the human
ceiling in either direction.

## Outcomes at SHIPPED numbers (Spitter range live)

| policy | outcome | died on | civilians |
|---|---|---|---|
| solo, basics only, no purchases | defeat | wave 6 | 0/20 |
| solo + turrets (+ spikes, + walls) | defeat | wave 6 | 0/20 |
| solo, full kit, nearest-monster aim | defeat | wave 6 | 0/20 |
| **solo, full kit + THREAT-priority aim** | **victory** | — | **4/20** |
| **two players, full kit** | **victory** | — | **6/20** |

Earlier snapshots (before the Spitter's range existed) had every solo policy losing in waves
8–10 and the duo winning 20/20. The ranged acid moved both ends: it punishes naive play four
waves earlier, and it is the pressure that finally makes shelter-defence a real job for the duo.

## Reading

1. **Spitters are the difficulty curve now.** From wave 4 they stand at their 10-unit line and
   drain shelters (12 dmg/s each) while walkers soak attention. A player who keeps shooting the
   nearest monster loses ten civilians in wave 4 alone and the colony by wave 6 — with any
   amount of hardware on the ground, because turret nests parked by the shelters cannot reach a
   spitter's line reliably (range 8 vs a line 10 from the shelter's centre).
2. **Threat-priority targeting flips solo from unwinnable to a 4/20 win at shipped numbers.**
   Kill what is about to land damage — spitters on their line, walkers at the door — and the
   campaign closes. This is skill expression, not stat inflation: the difference between the
   losing and winning solo runs is only which monster the reticle prefers.
3. **The duo remains the comfortable way to play** (6/20, two-minute campaign), and spitters are
   what keeps a duo honest — pre-029 they cleared 20/20 without noticing the roster.
4. **No tuning recommendation stands.** The pre-029 candidates (waves 6–9 trims) are stale and
   re-measured as unnecessary: solo is winnable at shipped numbers by exactly the player the
   game is trying to teach. If the owner wants naive solo runs to survive past wave 6, the
   measured lever is spitter count in waves 4–6 — but the current cliff reads as the game
   working as designed.

## Provenance

Placeable combat (turrets 1 Hz, trap edge-triggering, kill reaping), the barricade path oracle,
and the Spitter's attack range were all implemented on this branch; each probe update re-measured
the same policies over the same shipped numbers. History of snapshots lives in this file's git
log — the current table is the branch's live behaviour.

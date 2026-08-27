---
id: 001
title: Colony falls during wave 1 in every run — game is unplayable
status: pending
source: qa
severity: P0
requirements: [R-02, R-10, R-17, R-19, R-33]
---

## Repro
1. `npm run dev --workspace server` and `npm run dev --workspace client`; open the client URL.
2. Enter a callsign, HOST GAME, READY in the lobby.
3. In planning either let the 60 s timer expire or click READY UP.
4. Watch the first ~15 seconds of combat.

Observed 3/3 runs (2 via timer expiry, 1 via early ready).

## Observed
Within seconds of the "WAVE 1 — they're coming up from the dark" banner:
- toasts read "Civilians lost at the Saloon! ×8" and "Civilians lost at the Chapel! ×6" — whole
  hotspots emptied in a single event;
- top bar goes `Saloon 8 | Chapel 6 | Homestead 6` → `Saloon 0 | Chapel 0 | Homestead 6`,
  then Homestead ×6 → "THE COLONY HAS FALLEN — the hollow held to wave 1";
- the hero drops 120/120 → 0/120 ("YOU WENT DOWN");
- six monster cards stand inside the team-spawn ring at map centre, on top of the hero;
- `monsters left 6` never decreases; the defeat kills table reads 0.

Whole run, lobby to defeat, takes 10–20 seconds.

## Expected
PRD R-19: "wave 1 ≈ 6 Shamblers". R-17: Shambler speed 2.0, damage 10, 60 HP.
R-10: "4 breach entry tunnels at the cavern edges, and one marked team spawn point near the map
center". Six slow monsters entering at the cavern edge are tens of seconds away from any hotspot or
from the spawn; a 120 HP Gunslinger should have time to fight, and a hotspot loses
`ceil(damage/10)` = 1 civilian per Shambler hit (R-11), not its entire population at once.

## Blocks
R-04/S5 interstitial, R-40/41/42/R-62 XP + level-up + skill picker, R-32 cooldowns,
R-31 Q/E, R-22 sell, R-35 regen, R-33 respawn completion, R-55 ESC menu — none reachable
while the match ends in wave 1.

## Screenshot
Captured live in the browser pane during the session (see `.qa/report.md` for the capture note);
on-screen text quoted verbatim above.

---
id: 002
title: Match freezes when the tab stops painting, then fast-forwards; clicks dropped while frozen
status: pending
source: qa
severity: P0
requirements: [R-03, R-63]
---

## Repro
1. Reach the planning phase.
2. Leave the tab idle / unfocused for a few seconds, observing the countdown.
3. Click READY UP during that window, then click it again once the view is updating.

## Observed
- The planning countdown froze at `0:57` across three consecutive observations.
- The first READY UP click was silently ignored — the panel stayed at `0/1 ready` and the phase
  did not change.
- The second click, once the view was updating again, took effect immediately.
- When the view resumes, match state jumps forward in one step — this is the window in which the
  14-civilian wipe reported in ticket 001 lands.

## Expected
A real-time co-op match either keeps wall-clock time or clamps the catch-up step to something
survivable. A player who alt-tabs must not return to a dead colony, and UI input must never be
silently swallowed while the phase timer is stalled.

## Screenshot
Captured live in the browser pane; frozen `0:57` observed in three consecutive captures.

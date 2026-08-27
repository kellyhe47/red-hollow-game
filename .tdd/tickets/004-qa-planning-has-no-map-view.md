---
id: 004
title: Planning phase has no map view and no camera pan — entry-point preview unseeable
status: pending
source: qa
severity: P1
requirements: [R-05, R-24, R-63]
---

## Repro
1. Reach the planning phase.
2. Try to look at the breach tunnels: press W/A/S/D, press the arrow keys, left-drag the world,
   and hover each screen edge.

## Observed
The planning camera is the same tight follow-cam used in combat, locked on the hero. All four
breach tunnels are off-screen in every direction, and none of the inputs above move the view.
A player can only see — and only build in — the small patch of ground around their own hero.

## Expected
Wireframe S3 "Planning Phase (top-down map view)": "MAP: colony cavern, 3 hotspots (buildings),
entry tunnels, TEAM SPAWN marker (center)… ACTIVE entry points for next wave pulse red (partial
preview — types/counts hidden)."
PRD R-05 (DEC-018 partial wave preview) and R-63 ("active entry points pulse red").

## Consequence
The partial wave preview is undeliverable as shipped — the player can never see which tunnels are
hot. R-24's tunnel-mouth placement exclusion is also unobservable.

## Screenshot
Captured live in the browser pane before and after each pan attempt — view identical.

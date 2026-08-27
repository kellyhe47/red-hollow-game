---
id: 007
title: Wave-start banner never clears and toasts render on top of it
status: pending
source: qa
severity: P2
requirements: [R-61, R-64]
---

## Repro
1. Start any wave.
2. Let civilians be lost (currently immediate — see ticket 001) and watch the centre of the screen.

## Observed
"WAVE 1 / they're coming up from the dark" stays on screen for the whole wave. The civilians-lost
toasts and the "Chapel has gone dark" / "Saloon has gone dark" notices draw straight through it —
e.g. "Chapel has gone dark" struck across the middle of the word "WAVE". Both messages become
unreadable. The "YOU WENT DOWN / Respawning in 10s" overlay also lands on the same pixels.

## Expected
R-64 wave start/end stingers imply a banner that plays and clears; R-61's HUD and the S4 toast
states need their own lane so two messages are never composited over each other.

## Screenshot
Captured live in the browser pane — overlap visible in several consecutive captures.

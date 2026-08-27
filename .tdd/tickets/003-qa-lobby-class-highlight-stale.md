---
id: 003
title: Lobby class-select highlight is always one pick behind
status: pending
source: qa
severity: P1
requirements: [R-31, R-60]
---

## Repro
1. Title → HOST GAME → lobby (default Gunslinger, GUNSLINGER card highlighted).
2. Click the RANCHER card.
3. Click the SAWBONES card.
4. Click the GUNSLINGER card.

## Observed
- After step 2: player row reads `Rancher`, but GUNSLINGER keeps the highlight.
- After step 3: player row reads `Sawbones`, but RANCHER is highlighted.
- After step 4: player row reads `Gunslinger`, but SAWBONES is highlighted.

The highlight always shows the *previous* selection, so the card grid and the player row
contradict each other on every pick.

## Expected
Wireframe S2: three class cards with PICK, and a player list showing "name · class picked".
The card shown as selected must be the class the player just picked.

## Screenshot
Captured live in the browser pane at each of the four steps.

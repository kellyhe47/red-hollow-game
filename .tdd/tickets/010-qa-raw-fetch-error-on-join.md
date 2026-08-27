---
id: 010
title: JOIN surfaces a raw "Failed to fetch" when no game server is running
status: pending
source: qa
severity: P3
requirements: [R-60]
---

## Repro
1. Start only the client (`npm run dev --workspace client`), no game server.
2. Title → type any code in the join field → JOIN.

## Observed
Inline error under the code input: **"join failed: Failed to fetch"** — a raw network exception
string shown to the player.
With the server running the same action correctly reads "join failed: bad or expired join code".

## Expected
Wireframe S1 state: "join failed (bad/expired code) → inline error under code input". The
no-server case is documented behaviour (docs/web-playtest.md) but should render player-readable
copy, e.g. "couldn't reach the game server".

## Screenshot
Captured live in the browser pane, server down and server up.

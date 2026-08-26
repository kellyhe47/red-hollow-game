# Web playtest loop (DEC-027 stack)

How to run and playtest The Red Hollow locally on the web stack (Babylon.js client + Colyseus server + pure-TS GameSim).

## Solo (no server)

```bash
npm run dev --workspace client
```

Open the printed Vite URL. HOST from the title screen prefers a server room when the game
server is reachable; with no server running it falls back to a 1-player in-browser match
(the sim runs client-side for solo per R-50). Append `?solo=1` to force the in-browser
authority, and `?lite=1` to skip post-processing/glow (weak GPUs, functional tests). This
is the fastest loop for combat feel, UI, and art checks.

## Local co-op (2–4 players, one machine)

```bash
npm run dev --workspace server
```

```bash
npm run dev --workspace client
```

Open the client URL in two (or more) browser tabs/windows. Tab 1: HOST → note the join code
shown in the lobby (S2). Other tabs: JOIN with that code. Colyseus serves rooms on
`ws://localhost:2567` by default; the client reads the server URL from `VITE_SERVER_URL`.

Incognito/second-profile windows give each player a distinct callsign/profile (R-44 profiles are
keyed by callsign on the server, so plain tabs also work if you enter different callsigns).

## LAN / remote playtest

Expose the server (`VITE_SERVER_URL=ws://<host-ip>:2567 npm run dev --workspace client`), or
deploy: client to any static host, server to a Node host (Fly.io / Railway / Render). The join
code is the only thing playtesters need — no NAT punching, relays, or accounts.

## Automated checks

```bash
npm test --workspace sim        # all 31 golden fixtures via the Vitest adapter
python3 eval/verify_claims.py && python3 eval/verify_fixtures.py
python3 run/coverage_check.py
```

Headless scene/render tests use Babylon's `NullEngine` (no GPU, runs in CI). End-to-end UI
journeys (S1–S7) run under Playwright against the Vite dev server; a co-op journey boots one
Colyseus server + two Playwright contexts and plays a short run to defeat (endless waves, DEC-028).

## Triage rule

A failure that reproduces in the Vitest golden suite is a sim bug. A failure that reproduces
only in the browser is shell plumbing (room wiring, replication binding, input, rendering).
Fix sim bugs at the fixture level first — the fixtures are the acceptance contract (PRD §0).

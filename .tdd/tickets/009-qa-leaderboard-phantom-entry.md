---
id: 009
title: Leaderboard shows a run nobody played ("tex & doc")
status: pending
source: qa
severity: P3
requirements: [R-45]
---

## Repro
1. With the game server running, Title → LEADERBOARD. Note the board is empty.
2. Play a run to defeat, then click RECORD RUN.
3. Look at the defeat-screen leaderboard panel, then FULL LEADERBOARD.

## Observed
- Step 1: "no runs recorded yet — the hollow awaits".
- Step 3: two rows — `#1 probe · probe · wave 1` (mine, highlighted, ★ best) and
  `#2 tex & doc · doc, tex · wave 1`. No second party ever played in this session.

## Expected
PRD R-45: "Each defeat records one run entry… every run is its own entry". Entries should come from
completed runs only; a seeded demo row should not appear in the live board.

Note: ordering is correct (both wave 1, ties alphabetical: probe before tex & doc), and the own-row
highlight plus ★ best badge work as specified.

## Screenshot
Captured live in the browser pane at steps 1 and 3.

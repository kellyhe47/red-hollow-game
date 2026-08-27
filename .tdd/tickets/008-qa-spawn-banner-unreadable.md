---
id: 008
title: Team-spawn marker renders as an unreadable dark smear
status: pending
source: qa
severity: P2
requirements: [R-10, R-15, R-63]
---

## Repro
1. Reach the planning phase and look at the glowing ring at map centre.

## Observed
Inside the ring, the spawn marker is an indistinct dark blob at the shipped camera pitch — no
readable standard, icon, or lettering. The ring reads; the marker inside it does not.

## Expected
Wireframe S3: "TEAM SPAWN marker (center — heroes enter & respawn here)" — legible as a marker.
PRD R-15/DEC-026 art direction expects painted detail to read at the tilted isometric camera.

## Screenshot
Captured live in the browser pane during planning.

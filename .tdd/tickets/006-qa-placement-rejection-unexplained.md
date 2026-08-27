---
id: 006
title: Placement rejection gives no shake and its message is hidden behind the shop bar
status: pending
source: qa
severity: P2
requirements: [R-24, R-63]
---

## Repro
1. Planning phase → click TURRET (250) with 300 scrip available.
2. Click open street ground away from any building or visible defense.

## Observed
Scrip stays at 300, nothing is placed, no ghost shake. The only feedback is a dim red line
"invalid placement — keep off buildings, tunnel mouths and other defenses" drawn *behind* the shop
bar, partially occluded by the shop tiles, and it does not say which rule was violated.

## Expected
PRD R-24: "Invalid ghost placement is visibly rejected."
Wireframe S3 state: "placement in invalid zone → rejected ghost shake".

## Screenshot
Captured live in the browser pane immediately after the rejected click.

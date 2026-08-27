---
id: 005
title: Placement ghost and placed defenses are near-invisible
status: pending
source: qa
severity: P1
requirements: [R-21, R-22, R-23, R-63]
---

## Repro
1. Planning phase → click BARRICADE in the shop bar.
2. Move the cursor over open ground and look at the ghost.
3. Click to place; place a second one. Then place a MED STATION.
4. Try to find the placed defenses on the ground.

## Observed
- The ghost is a small dark disc at the cursor with no silhouette and no footprint — you cannot
  tell what you are placing or how large it is. Valid vs invalid is a subtle dark-ring
  vs white-ring difference.
- Two barricades were bought (scrip 500 → 300, and the defeat screen confirms "scrip spent 200"),
  but the only thing visible on the ground is a thin near-black vertical slab that reads as scenery.
- The MED STATION (200) is a small dark box that only became legible after combat lighting changed.

## Expected
Wireframe S3: "click → ghost follows cursor → click valid zone to place (invalid zones tint red)";
"Existing placeables shown; click one → SELL (50%) tooltip." A player must be able to see what they
bought and click it again to sell it (R-22).

## Screenshot
Captured live in the browser pane: ghost at cursor, and the ground after two barricade purchases.

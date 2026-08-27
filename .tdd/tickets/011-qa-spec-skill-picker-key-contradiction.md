---
id: 011
title: Spec contradiction — skill picker hotkey is N (R-30) or L (R-62 / wireframe S4)
status: pending
source: qa
severity: P3
requirements: [R-30, R-61, R-62]
---

## Observed
PRD R-30 / DEC-017: "N = open the skill picker".
PRD R-61: "a 'press N' prompt while points are unspent".
PRD R-62: "Level-up choice UI is a non-blocking overlay (hotkey L or badge click)".
Wireframe S4: "opening picker (hotkey L or click badge)".

The spec disagrees with itself, so there is no correct behaviour to test against.

## Not verified
Could not be resolved by play: the match never survives wave 1 (ticket 001), so no level-up ever
occurred and neither key could be exercised against a real picker.

## Expected
An owner call on the key, then one consistent value across R-30, R-61, R-62 and the wireframe.

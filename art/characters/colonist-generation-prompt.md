# Colonist Defender — generation prompt

Generated with the OpenAI built-in image-generation tool on 2026-08-27.

Reference roles:

- `gunslinger-canon_v1.png`: painterly character style and scale.
- `gunslinger-turnaround-sheet_v1.png`: three-view turnaround layout.
- `anim/gunslinger-anim-ready_v3_rgba.png`: combat-pose composition.
- `anim/gunslinger-anim-death-slump_v1_rgba.png`: grounded death pose.

```text
Use case: stylized-concept
Asset type: production 2.5D game-character animation pose sheet for a tilted top-down 3D game
Input images: Image 1 is the painterly character style and scale reference; Image 2 is the three-view turnaround layout reference; Image 3 is the combat-pose and transparent-cutout reference; Image 4 is the grounded death-pose reference. Use their visual language only—create an original person and outfit.

Primary request: Create one internally consistent original armed Colonist Defender as a clean 3-by-3 pose sheet containing exactly nine full-body poses, one figure per equal cell.

Character: a capable middle-aged woman from an underground Martian settlement, clearly an ordinary worker defending her town rather than a hero. Practical rust-brown canvas work jacket over a charcoal terraforming pressure undersuit, reinforced knees and boots, brass utility harness and compact life-support fittings, short amber scarf/rebreather collar, simple miner cap with a small caged lamp, dark hair tied back. She always uses the exact same compact, chunky frontier-industrial pistol. The design mix is roughly 70% utilitarian underground Mars colony workwear and 30% worn western-frontier detail. Strong readable silhouette at small in-game scale.

Exact cell order:
Top row: (1) front neutral, pistol lowered safely in right hand; (2) three-quarter neutral facing viewer-left, pistol lowered; (3) true back neutral, pistol visible lowered at her right side.
Middle row: (4) walk A with left foot forward, pistol held low; (5) walk B with right foot forward, pistol held low; (6) ready stance, both hands aiming pistol horizontally toward viewer-left.
Bottom row: (7) fire/recoil pose aiming viewer-left, arms recoiling but no muzzle flash; (8) death fall, staggering and folding downward while losing balance, still mostly upright; (9) death slump, low collapsed/kneeling final pose with body clearly shorter than every standing pose.

Style/medium: matte painterly semi-realism matching the supplied game characters; crisp controlled silhouette edges; warm burnt-sienna, rust-amber, dark leather, warm near-black shadows; modest artificial amber rim light; not photorealistic and not flat-shaded.

Composition/framing: exact orthographic-like full-body presentation; identical character scale; all body parts and pistol fully inside each cell; generous transparent gutters; standing/walking/ready/fire poses share one consistent foot baseline and head height. No overlap between cells.

Constraints: genuinely transparent background with preserved alpha; exactly nine figures in a strict 3-by-3 grid; same face, proportions, clothing, colors, lamp, and pistol in every cell; one pistol only; anatomically plausible hands; no panel borders; no text; no labels; no numbers; no ground plane; no cast shadows; no scenery; no extra props; no logos; no watermark.
Avoid: cowboy costume, wide-brimmed hat, long hero duster, full military armor, spacesuit helmet, rifle, shotgun, duplicate limbs, missing pistol, glowing rectangle, background haze.
```

The generator returned an RGB checkerboard rather than true alpha. Run
`python3 art/tools/split_colonist_sheet.py SOURCE.png` to reproduce the final
transparent frames and baseline normalization.

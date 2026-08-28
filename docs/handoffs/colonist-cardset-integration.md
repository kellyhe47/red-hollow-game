---
artifact_contract: "ce-handoff/v1"
created_at: "2026-08-28T03:31:23Z"
title: "Colonist Defender card-set integration"
summary: "Generated and QA-validated Colonist Defender facing and animation assets, with partial client wiring and a scoped implementation prompt."
keywords: ["colonist", "character-cards", "animation", "placeable", "babylonjs"]
cwd: "/Users/kellyhe/Documents/gauntlet/week8-gamev2"
resume_focus: "Complete and verify runtime wiring for the Colonist Defender card set without carrying unrelated character rebuilds or user work."
repository: "week8-gamev2"
repo_root_sha: "d0038006f521815a71baa80544e28edfc0d64c15"
branch: "codex/replace-ground-floor-walls"
head: "1e05fc27c637f3151686688035e727d2a62a2848"
worktree_path: "/Users/kellyhe/Documents/gauntlet/week8-gamev2"
---

# Colonist Defender integration handoff

## Objective and user intent

The user asked for an armed Colonist Defender with the full animation-frame contract, saved in the repository so another implementation agent can wire it into the game. The art is complete. Runtime wiring is partially implemented but not yet fully verified.

## Authoritative contracts

- `docs/PRD.md` R-15 defines the 2.5D standing-card presentation and Lantern Deep palette; R-23 defines the Colonist as a mobile, pistol-armed defender.
- `art/BACKLOG.md` records the completed facing/animation set and leaves the portrait/shop icon as separate future work.
- `docs/comfy-prompts/02-characters-agent.md` defines the six-state engine contract and QA requirements.

## Generated assets

Primary deliverables:

- `art/characters/colonist-animation-sheet_v1_rgba.png` — transparent 3x3 review sheet.
- `art/characters/colonist-turnaround-sheet_v1.png` — front, three-quarter, true-back views.
- `art/characters/colonist-card_v1.png` and `_front`, `_threequarter`, `_back` source cards.
- `art/characters/anim/colonist-anim-{walk-a,walk-b,ready,fire,death-fall,death-slump}_v1{,_rgba}.png` — six source animation poses.
- `art/characters/cards/colonist/` — conditioned runtime views, mirrored variants, normal maps, and height maps.
- `art/characters/cards/manifest.json` — `colonist` entry with facing map plus all six animation states and mirrors.
- `art/tools/split_colonist_sheet.py` — reproducible split, checkerboard removal, and `feet_y=994` normalization.
- `art/characters/colonist-generation-prompt.md` — exact generation prompt and reference roles.

The unqualified RGB generator output is retained as `art/characters/colonist-animation-sheet_v1.png` for provenance. Do not use it at runtime; it contains the generator's baked checkerboard.

## Verification already performed

All six `_rgba` animation frames pass:

```text
python3 art/tools/qa_pose_frame.py 'art/characters/anim/colonist-anim-*_v1_rgba.png' --canon art/characters/colonist-card_v1_threequarter.png
```

The manifest contains front/three-quarter/back facings, mirrors, and `anim_walk_a`, `anim_walk_b`, `anim_ready`, `anim_fire`, `anim_death_fall`, and `anim_death_slump` with mirrors. Visual review confirmed consistent identity, outfit, pistol, scale, and collapse order.

## Partial client wiring in the working tree

Inspect the current diff before adding anything; do not duplicate these edits:

- `client/scripts/sync-art.mjs` includes the fallback `characters/colonist-card_v1.png`; the conditioned card tree is already copied recursively.
- `client/src/art/resolver.ts` resolves `placeable/colonist` as the `colonist` card set at height `2.9`.
- `client/src/view/binder.ts` includes `colonist` in the friendly amber x-ray tint while keeping camera anchors hero-only.
- `client/test/scene.test.ts` asserts the Colonist resolver contract.

## Missing runtime behavior

`client/src/bootstrap.ts` does not currently handle the sim's `defender_fired` event. The Colonist therefore needs explicit aim/fire presentation wiring:

- Find the defender and target in the current snapshot.
- Point the Colonist's card sector toward the target.
- Trigger `anim_fire`, then `anim_ready`, using a dedicated binder method or another unambiguous API; existing `punch()` angle semantics differ between heroes and monsters and should not be overloaded casually.
- Add the existing muzzle-flash/tracer treatment at a reasonable card muzzle anchor.
- Turrets should retain their existing presentation.

Movement already drives the generic card walk A/B state through position deltas. Removal already enters the card death sequence when death frames exist, but both should receive a focused regression test for the Colonist.

## Fragile working-tree state

Before this task, the following unrelated user files were already dirty and must remain untouched: `client/src/bootstrap.ts`, `client/src/ui/minimap.ts`, `server/data/profiles.json`, `sim/src/config/heroes.ts`, `client/e2e/_tmp-planning.spec.ts`, and the untracked title background.

Running `build_character_cards.py` and `build_anim_frames.py` also rewrote tracked derived PNGs for the eight existing characters and their `client/public` copies. Those incidental binary rewrites were not part of the request and must not be committed. Restore only those pre-existing character directories after explicit owner approval; keep `art/characters/cards/colonist/` and `art/characters/cards/manifest.json`.

## Copyable implementation prompt

```text
Complete the Colonist Defender character-card integration in this repository.

First read docs/PRD.md R-15 and R-23, art/BACKLOG.md's Colonist entries, and docs/handoffs/colonist-cardset-integration.md. Inspect git status and the current diff before editing. Preserve every unrelated user change, especially client/src/bootstrap.ts, client/src/ui/minimap.ts, server/data/profiles.json, sim/src/config/heroes.ts, client/e2e/_tmp-planning.spec.ts, and the title-background asset.

The finished art is already present. Do not regenerate it and do not rerun the catalog-wide card build scripts. Use:
- art/characters/cards/colonist/
- art/characters/cards/manifest.json
- art/characters/colonist-card_v1.png
- art/characters/anim/colonist-anim-*_v1_rgba.png

Audit and complete the partial wiring already in the working tree:
1. Keep placeable/colonist resolved as a cardset for character "colonist", height 2.9, with /art/characters/colonist-card_v1.png as fallback.
2. Keep the Colonist's x-ray silhouette friendly amber without treating it as a hero camera anchor.
3. Handle the sim's defender_fired event in client/src/bootstrap.ts. Compute the Colonist-to-target angle, make the card face the target, trigger anim_fire then anim_ready, and spawn the existing muzzle-flash/tracer treatment. Introduce a clear binder API for ranged defender fire rather than relying on the currently inconsistent punch() angle meanings. Do not change turret behavior.
4. Confirm motion selects anim_walk_a/anim_walk_b and removal plays anim_death_fall then anim_death_slump.
5. Ensure sync-art serves the fallback card, full colonist card directory, and updated manifest.
6. Add focused regression coverage for resolver selection, defender aim/fire pose, walk switching, and death sequencing where practical.

Acceptance criteria:
- A placed Colonist no longer renders as the primitive placeholder.
- Front/three-quarter/back sectors and mirrored sectors resolve correctly.
- Walking alternates walk A/B without vertical popping.
- defender_fired faces the target and visibly plays fire then ready with muzzle VFX.
- Death plays fall then slump before disposal.
- Friendly occlusion tint is amber, not monster red.
- No pre-existing character-card directory is included in the final diff.
- No unrelated user work is modified or committed.

Run and report:
- node client/scripts/sync-art.mjs
- npm test --workspace client -- --run test/scene.test.ts -t "Colonist"
- npm run typecheck --workspace client
- npm run build --workspace client

The full scene test file may still contain the unrelated pre-existing bg_25_stairs/tunnel_e clearance failure; report it separately rather than changing it as part of this task.
```

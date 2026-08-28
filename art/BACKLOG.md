# Asset track — backlog & state (owner + planning session)

Split of labor (owner directive, 2026-08-26): the implementation agent builds the game and
consumes assets through the resolver seam; **this track produces assets in parallel**. The agent
never blocks on an asset (placeholder fallback stays); we never edit game code. Handoffs happen
by committing under `art/` + logging in `art/asset-log.csv` + a cross-session ping.

## Done
- [x] A1 mattes → `art/characters/*-card_*` (33)
- [x] Rancher back card de-doubled → `rancher-card_v2_back.png` (2026-08-27, engine session): the v1
      back panel held two figures (profile + back) and both were cropped into `cards/rancher/back`, so
      rancher rendered as a doubled body whenever he faced N/NE/NW. Fixed by cropping the true back
      figure and re-running the card + anim conditioning.
- [x] Sawbones death frames re-ordered (2026-08-27, engine session): the delivered pair was assigned
      opposite to the binder's fall->settle timeline (flat 689px played first, kneeling 899px second,
      so he rose off the ground as he died). Republished as `death-fall_v3` / `death-slump_v4`;
      all three heroes now go tall->short like gunslinger. Originals kept.
- [x] Monster card defects swept (2026-08-27, engine session), same audit as the hero pass:
      **spitter back** was two paintings (true back + a second front) -> `spitter-card_v3_back.png`
      keeps the real rear view; **shambler back** was two paintings and NEITHER was a rear view
      -> `shambler-card_v2_back.png` derived from his own front (mirror + cranium repaint, the
      sawbones recipe); **shambler death frames** were in the wrong order (699px heap first, 873px
      sprawl second, so the corpse grew) -> republished as `death-fall_v2` / `death-slump_v4`;
      **bull-behemoth front** kept its whole backlit orange backdrop (56% opaque vs 32% canon) and
      rendered as a glowing slab -> re-matted as `bull-behemoth-card_v2_front.png`.
      Tool: `art/tools/fix_card_defects.py` (renamed from `fix_hero_card_defects.py`).
- [x] A2 normal/AO for 4 hab/decking textures · A3 `saloon-planking_v2` · facade `_emissive` masks
- [x] Card-conditioning pipeline → `art/characters/cards/` (feet manifest, sprite normals, 8-way)

## In flight (local derivations — no Comfy credits)
- [x] **Prop conditioning** → `art/props/*_normal.png` + `props-manifest.json` (6 ground props,
      3 facades; feet anchors + sprite normals). DONE 2026-08-26.
- [x] **VFX sprite pack** → `art/vfx/` (11 sprites: muzzle-flash, hit-spark, explosion core+ring,
      heal-pulse, slow-ring, respawn-ring, dust-mote, glow-soft, acid-glob, tracer-round).
      DONE 2026-08-26, eyeball-verified on contact sheet.
- [x] **Placement/range world-UI** → `art/ui/world/` (ghost-valid/invalid, dashed range-ring,
      entry-warning pulse R-63, lost-hotspot marker R-12). DONE 2026-08-26.
- [x] **Env support** → `art/textures/window-strip_v1_1024x256.png` (+`_emissive`; tiles
      horizontally, seam-verified) for background block skylines; `macro-variation_v1_1024` +
      `detail-noise_v1_512` tileable FFT maps for A4 anti-tiling overlay mixing.
      DONE 2026-08-26.

- [x] **Agent needs #2-#5 (local parts)** → ability-cast sprites (lasso/whirl/stampede/deadeye/
      bulwark) + wave-cleared stamp; shelter-presence silhouette emissives (facades + strip);
      breach-mouth_v1 tunnel card composited from committed textures. DONE 2026-08-26.

- [x] **Gunslinger animation keyframes** (owner-directed, 2026-08-26, engine session): 6 pose
      frames → `art/characters/anim/` (walk-a/b, ready, fire, death-fall, death-slump; raw +
      isnet-matted `_rgba`), logged in asset-log.csv; recipe = "Animation-pose rung" in
      `docs/comfy-prompts/02-characters-agent.md`; workflow `character_ipadapter.json` updated
      (parked VAEEncode img2img rung). Remaining 7 characters queued behind owner review.
- [x] **Bull Behemoth animation keyframes** (2026-08-27, characters-anim agent): 6 pose frames →
      `art/characters/anim/bull-behemoth-anim-*` (walk-a = contact/push, walk-b = passing,
      ready = head dropped pawing to charge, fire = horn-toss gore, death-fall, death-slump;
      raw + matted `_rgba`), Tier-1 QA PASS on all six, logged in asset-log.csv; conditioned into
      `art/characters/cards/bull-behemoth/anim_*` + manifest + client/public copy. Own workflow
      copy "Characters IPAdapter — bull_behemoth". **Two things for the owner:** (a) the canon is
      a BIPED minotaur brute, not the quadruped bull the cast list describes — posed to match the
      shipped cards; (b) Tier-2 openpose is non-diagnostic for this character (0 keypoints on the
      approved canon itself), so only Tier-1 backs these frames. See the new "Non-human anatomy"
      section in `docs/comfy-prompts/02-characters-agent.md`.
- [x] **Rancher animation keyframes** (2026-08-26, characters-anim agent): 6 pose frames →
      `art/characters/anim/rancher-anim-*` (walk-a/b, ready = shotgun leveled, fire = recoil,
      death-fall, death-slump; raw + isnet `_rgba`), all through the mandatory QA gate (T1
      script + T2 openpose skeleton), logged in asset-log.csv; conditioned into
      `art/characters/cards/rancher/anim_*` + manifest + client/public copy. Own workflow copy
      "Characters IPAdapter — rancher" per concurrent-agent protocol. Lasso stays a Q-ability
      VFX overlay (owner directive), not a keyframe.

- [x] **Shambler animation keyframes** (2026-08-27, characters-anim agent): 6 pose frames →
      `art/characters/anim/shambler-anim-*` (walk-a/b = lurching shuffle strides, ready = coiled
      claw wind-up, fire = swipe across the body, death-fall, death-slump; raw + isnet `_rgba`),
      Tier-1 QA pass on all six; **Tier-2 is no-signal for this character** — OpenposePreprocessor
      returns an EMPTY skeleton on the approved shambler canon itself (rig verified live on a
      sawbones frame in the same graph), so the skeleton check cannot discriminate here and the
      set was cleared on T1 + side-by-side review instead. Logged in asset-log.csv; conditioned
      into `art/characters/cards/shambler/anim_*` + manifest + client/public copy. Own workflow
      copy "Characters IPAdapter — shambler" per concurrent-agent protocol. Claws are the weapon,
      so no weapon-graft rung was needed; ready→fire is one arm-rotation collage, keeping the two
      frames pose-continuous.

## Queued (Comfy generation — costs credits, run through the existing pipeline contracts)
- [x] **Colonist defender card + animation set** (DEC-030, 2026-08-27): ordinary settlement worker
      holding a pistol, delivered through the DEC-026 character pipeline rather than as a prop.
      Front / threequarter / true back plus the full 6-state engine contract (walk-a/b, ready,
      fire, death-fall, death-slump) live under `art/characters/`; all six pose frames pass Tier-1
      QA and are conditioned into 8-way cards with mirrored views and relief maps. Runtime resolver
      now uses the 2.6-high `colonist` card set and gives its x-ray silhouette the friendly amber.
      Runtime wiring completed 2026-08-28 (engine session): `defender_fired` turns the card toward
      what it shot, plays fire -> ready, and spawns muzzle-flash + tracer; walk A/B, the 8 facing
      sectors and death-fall -> death-slump are pinned by `client/test/colonist-cardset.test.ts`.
- [ ] **Colonist portrait + shop icon** — `colonist-portrait_v1_512.png` plus
      `colonist_v1_256/1024.png` through the item-icon pipeline. The shop continues to use
      `icons/civilian_v1_256.png` as its interim icon.
      Retired: `art/props/barricade_v1_1024.png` + `barricade-damaged_v1_1024.png` and
      `art/icons/wooden-barricade_v1_*.png` are now unreferenced — **keep them committed**, do not
      delete (CLAUDE.md rule).
- [ ] **Spitter + burrower animation keyframes** — the last two characters without an anim set.
      Both fall back to their facing cards while the other six animate. Same 6-state engine
      contract. **The death POP is fixed engine-side** (2026-08-27, engine session): `updateDeath`
      in `client/src/view/binder.ts` used to bail on the first dead frame when `anim_death_fall`
      was missing, so these two were released instantly and blinked out mid-screen. It now has a
      poseless branch — the facing card tips back, squashes and sinks as it dissolves (~0.6s), and
      the x-ray twin is forced hidden for the duration (once the card sinks, its depth-GREATER twin
      passes against the GROUND and paints a flat ember slab across it). This is a STAND-IN on the
      same seam: land the painted keyframes and the posed branch takes over with no code change.
      Still worth doing — the two are also the only characters with no walk/ready/fire poses.
- [ ] **Bull-behemoth threequarter re-matte** — the delivered card keeps its backlit orange
      backdrop (51% of the canvas opaque vs 32% for its own canon) and renders as a glowing slab
      at SE/E/W/SW. Unlike the front, the body is lit from behind THROUGH the silhouette, so no
      luminance cut separates it — needs a real matte (BiRefNet/isnet) on
      `bull-behemoth-card_v1_threequarter.png`, delivered as `_v2_threequarter`.
      **Still open — the LOCAL matte route is now ruled out** (2026-08-27, engine session).
      Re-measured on the conditioned card: `threequarter` is 44.7% opaque / 6.1% semi vs 28.5% /
      4.0% for its own `canon` — the excess is all backdrop, and it is fully opaque, so no engine
      `alphaCutOff` can cut it. Three local approaches were tried against the source panel and all
      three fail; do not repeat them:
        * **isnet-general-use** (ONNX direct) — segments the LIT REGION, not the creature: it keeps
          the glow between the legs and under the arms and DROPS the dark outer arms/legs. Mask is
          roughly the inverse of what is wanted on the limbs.
        * **birefnet-general** (ONNX direct, sigmoid on logits) — 73% opaque; treats the whole
          backlit plate as one salient object and selects nearly the entire canvas.
        * **local-std texture cut** (backdrop is a smooth gradient, creature is painted detail) —
          lands at a promising 28.2% coverage but the mask is blobby and does not follow the
          silhouette; unusable as an alpha.
      Note for whoever picks this up: `rembg.new_session()` HANGS in the sandbox (blocks on a
      network model check even though `~/.u2net/*.onnx` are present) — drive onnxruntime directly.
      Wanted: a matte with real edge fidelity on the horns, or simply a repainted threequarter on a
      flat backdrop. Engine-side interim remaps (pointing SE/E/W/SW at `front`) were considered and
      NOT applied — that trades a lighting artifact for wrong facing on 4 of 8 sectors, which is an
      owner call, not an engine one.
- [ ] **Real painted rear views** for the two backs derived from front paintings
      (`sawbones-card_v4_back`, `shambler-card_v2_back`) — see the sawbones entry below.
- [ ] **Sawbones rear view (painted)** — the only hero without a real back painting. `sawbones-card_v3_back`
      was a gunslinger-duster back with a bald head inpainted on (see asset-log), so in engine he turned
      into a different character at N/NE/NW. Interim fix shipped 2026-08-27 by the engine session:
      `sawbones-card_v4_back.png` = his own front painting mirrored with the face repainted as a shaded
      rear skull — on-character and correct in palette/build at game scale, but the skull is procedural
      and reads soft close up. A real rear turnaround panel (bald occiput, fur collar from behind, apron
      straps, cleaver) would replace it; bump to `_v5_back` and re-run
      `build_character_cards.py` + `build_anim_frames.py` + `client/scripts/sync-art.mjs`.
- [ ] **Huddled-civilian door cards** (agent needs #2, painted part): 2-3 small civilian-group
      cards per shelter doorway. Suits the characters-pipeline framing; hand to the placeables
      agent after its 8 keepers, or a characters-pipeline revival.
- [ ] **Breach-mouth repaint** (needs #3): only if T-27 snapshots say the v1 composite reads weak.
- [x] **Placeable world art** — DONE 2026-08-26 by Placeables Pipeline agent. 8 keepers committed
      to `art/placeables/` (barricade + damaged, spike-trap + broken, dynamite-trap, turret,
      med-station, spawn-marker; 1024² real-alpha, BiRefNet-matted finals), conditioned via
      `build_prop_maps.py` (`_normal.png` + props-manifest entries, kind=ground with feet_y),
      logged in asset-log.csv; workflow = `art/workflows/placeables.json`.
- [ ] A5 regen: antenna-mast + lantern-post repaint (painterly, replace cel-shaded outliers) —
      only the distant-dressing versions; near-camera lamps are engine primitives now.
- [ ] A6 regen: homestead facade amber-warmth (engine tint is the interim fix).
- [ ] Bench-driven: any tile the anti-tiling tricks can't save (await agent's T-27 snapshots).
- [ ] (low) stone-stairs_v2 candidate: treads read soft at game zoom (b8 in-engine review,
      2026-08-26, post-T-27 re-pin 30a76c2). No regen requested; revisit only if owner flags it.

- [x] **Hero ability-cast keyframes** (owner-directed 2026-08-27, cast agent): 6 pose frames —
      2 per hero (Q/E) → `art/characters/anim/<hero>-anim-cast-{q,e}_v1.png` (+ isnet `_rgba`),
      new engine view keys `anim_cast_q` / `anim_cast_e`. Wired: `binder.ts` ANIM_VIEWS +
      `cast()` hook (CAST_HOLD_S 0.45, beats fire/ready/walk, loses to death), `bootstrap.ts`
      `ability_cast` now poses the body as well as spawning the vfx sprite. Effects stay
      vfx-only (never baked). Workflow `Characters IPAdapter — cast`; recipe + failure notes in
      `docs/runs/ability-cast-poses.md`.

## Queued — township building set (owner directive 2026-08-26)
- [x] **Township tiles (Comfy)** — DONE 2026-08-26 (Township Tiles Pipeline agent): all 8
      keepers committed to `art/textures/` (`<slug>_v1_{1024,512,normal,ao,seamcheck2x2}.png`)
      per `docs/comfy-prompts/06-township-tiles-agent.md`; seam metrics + provenance in
      `art/asset-log.csv`; workflow committed as `art/workflows/township_tiles.json`.
      Fixes the "wooden crate" building read; Lykos township reference.
- [x] **Building assembly upgrade** — DONE by implementation agent (commit eba0dde): tiered
      clusters, 4-material walls, stairwell strips, rim bridges, awnings/depot doors, flat rock
      roofs, masonry tunnel frames. All 8 township slugs wired via fallback chains — Comfy
      keepers drop in with zero code change. T-27 re-pinned.
      NOTE: session split — b8 owns environment/sync-art; week8-gamev2-4d owns
      bootstrap/input/ui/feel/sim. Route accordingly.

## Waiting on others
- [x] Agent needs list received + all local parts delivered (drops #2/#3); agent confirms full
      integration + T-27 snapshots re-pinned (2026-08-26). Open on their side: acid-glob /
      heal-pulse event wiring; strict inhabited->dark texture swap on shelter loss (currently
      emissive dimming — owner review to decide).
- [x] Placeables DELIVERED (Comfy agent, commit a5b8867: 8 keepers + normals + manifest) and
      WIRED by the implementation agent (feet-anchored standees; barricade damage swap live;
      spawn-marker + broken-trap corpse green-lit 2026-08-26).
- [ ] Owner look review at next build: macro-variation strength (agent keeps current until told).
- [x] Spitter halo fixed (v2 cards, conditioned set regenerated, 2026-08-26); strict
      shelter-loss swap done by agent.

## Render gotchas (learned in integration)
- **GlowLayer + dark alpha decals**: near-black emissive materials with opacity textures render
  near-WHITE through the GlowLayer's include pass (bright ribbons). Fix: glowLayer.addExcludedMesh
  for any dark ground decal / multiply overlay (agent hit this on lost-hotspot + macro-variation).
- Cards/blob shadows must always be glow-excluded (halo bug, bench v1).

## Rules
1. Every delivered file: repo-committed, named per convention, logged in `asset-log.csv`
   (DERIVED rows for local work, full provenance rows for Comfy runs).
2. Comfy runs follow `docs/comfy-prompts/` contracts (pinned seed, style tail, draft-then-keeper).
   Credit spend on new *classes* of assets (e.g. placeables) = flag to owner first with a plan.
3. Verify before delivering: alpha/size checks + a relight or composite proof for anything meant
   to read 3D.

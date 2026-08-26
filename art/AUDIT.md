# Art audit — 2026-08-26 (owner-commissioned)

Scope: all 228 committed PNGs under `art/` vs `art/asset-log.csv`, the pipeline contracts in
`docs/comfy-prompts/`, and the fidelity target. Target reference: the r/DestroyMyGame `1hijaq4`
trailer the owner pointed at (same reference DEC-026 already cites; reddit is unreachable from
this environment, so the in-repo `seed-env.webp` — the same look — served as the visual anchor,
plus the PRD's characterization: tilted camera, lanterns not sun, volumetric haze).

## Verdict in one paragraph

The committed art is **largely shippable** and on-palette (tile hue-band conformance 0.93–0.999;
props 0.5–0.9 where dark/unsaturated pixels legitimately dilute the score). The gap between our
assets and the reference look is **not primarily texture fidelity — it is scene assembly**:
`seed-env.webp` gets its wow from dense stacked silhouettes, hundreds of tiny emissive windows,
layered haze, one giant illuminated landmark, and bloom. Those are engine-side (Babylon) wins.
Three real asset-side defects need fixing, all file-ops or cheap derivations — **no Comfy regen
required for any blocking item.**

## Defects (asset-side)

| # | Severity | Finding | Fix |
|---|---|---|---|
| A1 | ~~High~~ **FIXED 2026-08-26** | **Character cards have no alpha.** All 8 canon sheets + all turnaround frames are opaque 1024² with baked gradient/dust backgrounds (contract said "plain dark background"; matting was never done). As standing-card billboards they would render as rectangles. | Background-removal pass (e.g. `rembg`) → `_card` alpha variants committed alongside; soft dust edges need a quick eyeball per card. File-op, no regen. |
| A2 | ~~High~~ **FIXED 2026-08-26** | **4 building textures lack normal/AO**: `colony-decking`, `hab-block-cladding`, `hab-block-roof`, `hab-block-wall` — precisely the surfaces carrying the 3D hab blocks. Without them, PBR lighting response goes flat on the most-seen meshes. | Derive normal+AO like the other 10 sets (height-from-luminance). File-op. |
| A3 | ~~Med~~ **FIXED 2026-08-26** (`_v2`, TB delta 14.8 → 1.1) | `saloon-planking_v1` top-bottom seam (edge delta 14.8 vs interior 4.5; visible value banding in the 2×2 seamcheck). Repeats will band on large floors. | Edge cross-fade/offset heal in-place → `_v2`. File-op; regen only if the heal smears grain. |
| A4 | Low | `hab-block-wall` and `saloon-planking` carry strong directional banding (corrugation/plank stripes + baked streaks) that will show obvious repetition at the camera's tile density. | Engine-side: 2-variant tiling / 90° rotation mix + detail-noise overlay. No asset change. |
| A5 | Low | Style outlier: `antenna-mast_v2` (and to a lesser degree `lantern-post_v2`) read cel-shaded/vector against the painterly-matte contract. Visible at prop scale only. | Accept for v1; queue regen behind everything else. |
| A6 | Low | `homestead-hab-facade_v1` window glow reads furnace-red rather than amber lantern (deep-red hue band). | Engine tint on the emissive mask, or accept; regen last. |

## Log / hygiene (fixed during audit)

- `asset-log.csv` had 17 rows with unquoted `{1024,512}` brace-paths that broke CSV parsing
  (columns shifted). **Fixed in place** — the log now machine-parses clean; coverage is complete
  (every committed primary asset is logged; derived normal/AO/seamcheck files are implicit).
- `art/ui/dialog-panel_v1_800x600.png` is logged but not on disk (superseded by `_v2`, v1 file
  removed). Log note only; no action.
- Sizes: every UI file matches its filename dimensions; all 26 icon sets consistent at
  1024/256/128; facades 1024² per contract. Alpha: props/facades/wave+victory banners real;
  full-bleed UI chrome opaque **by contract** (ticket-013 ruling) — correct.

## How we hit the reference look (fidelity plan)

The reference frame ≈ 80% scene/lighting, 20% asset. Priority order:

**Engine (Babylon — lands in T-13/T-16, gated by T-27):**
1. **Emissive windows + glow layer.** Facade/hab window glow becomes an emissive texture channel
   (derivable by thresholding the warm-bright pixels of each facade — file-op) driven through a
   `GlowLayer`. This is the single biggest step toward the reference: its skyline is lit windows.
2. **Density by instancing.** The reference's settlement is hundreds of small blocks. Instance
   hab-block meshes (3 textures + roof) with varied scale/rotation/emissive intensity into
   mid/background clusters around the playfield; silhouettes matter more than per-block detail.
3. **Atmosphere stack:** exponential fog in the sienna near-black, 2–3 translucent haze planes at
   depth, slow dust particle drift, and the lift-shaft landmark as a bright vertical emissive
   with volumetric-light scattering (Babylon `VolumetricLightScatteringPostProcess`).
4. **Grade + bloom:** default rendering pipeline with bloom (window glow blooms like the
   reference), warm color grade, vignette, slight film grain. Zero natural light — ambient near
   black, all point/spot lights amber.
5. **Ground variety:** blend 2–3 ground tiles (street-dirt v2, cavern-ground, gravel-border) via
   splat/decal mixing + the A4 anti-tiling tricks so large floors don't checkerboard.
6. **Cards in the light:** standing cards (post-A1 alpha) need to *sit* in the scene — receive
   scene fog/tint, subtle rim/under-glow from nearby lanterns, and a soft blob shadow.

**Asset file-ops — ALL EXECUTED 2026-08-26** (logged as DERIVED rows in `asset-log.csv`):
A1 → 33 `*-card_*` alpha cutouts (rembg u2net; hard mattes verified by composite; per-card
eyeball at bench time still recommended — shambler card keeps its painted bottom-fade).
A2 → normal+AO for the 4 hab/decking textures, matching existing sets' conventions.
A3 → `saloon-planking_v2` full set, TB seam delta 14.8 → 1.1.
Plus `_emissive.png` window masks for the 3 hab facades (GlowLayer input; verified clean pane
isolation).

**Comfy regen queue (credits; only if the bench says so):** A5 mast/lantern-post repaint,
A6 homestead facade warmth, any tile the anti-tiling tricks can't save. Nothing here blocks
the build.

## Verification hook

Judge every step on the **lighting bench** (HANDOFF directs the implementing agent to stand it
up in its first shell ticket): committed tiles + facades + instanced blocks under the full
atmosphere stack, side-by-side with `seed-env.webp`. T-27's Playwright snapshot gate pins the
result so the look can't regress.

# 06 — Township tiles agent (building-surface variety, Lykos township set)

## Mission
The colony's buildings currently use only `hab-block-wall`/`hab-block-cladding`/`hab-block-roof`
and read as wooden crates (owner review, 2026-08-26). Generate a **second-generation building
tile set** grounded in the Lykos township reference (Red Rising): family homes **stacked in
levels, carved into subterranean rock**, reached by **stone stairwells and bridges**, with a
street level of **taverns, repair booths, silk shops, trade bazaars, and supply depots**.
Buildings must read as *carved rock and stacked masonry* first (~70%), with wood/brass/lantern
wear (~30%) — never as timber crates.

Read `docs/comfy-prompts/00-shared-style.md` FIRST (Lantern Deep tail, sampler locks, process
rules) and `01-environment-agent.md` for the **texture-core tail** — these are tileable env
textures, class rules identical to 01: flat albedo, no baked lighting/vignette/glow, must repeat
seamlessly (2×2 seam check mandatory), engine does all lighting. Repo `CLAUDE.md` binds you.

## Pipeline setup
Duplicate the **Environment Pipeline** workflow → retitle **"Township Tiles Pipeline"**, set
SaveImage prefixes to `township/<slug>_v1` BEFORE the first run. Own tab only. Seed 20260824
fixed; drafts 12–15 steps, keepers 28; cfg 7; dpmpp_2m/karras. Check `art/asset-log.csv` +
Media Assets before generating.

## Deliverables — 8 tileable subjects (1024² keepers, ① ITEM token only)

| # | Slug | Subject prompt core |
|---|---|---|
| 1 | `carved-home-wall` | (hand-hewn red rock wall of a subterranean dwelling, chisel marks, carved niche reveals, soot-darkened edges:1.2) |
| 2 | `stacked-masonry-wall` | (rough-cut stone block masonry wall, irregular stacked courses, worn mortar joints, rust-red stone:1.2) |
| 3 | `township-lintel-wall` | (carved rock wall with weathered timber lintel beams and tarnished brass fittings:1.2) — the 30% wear carrier |
| 4 | `stone-stairs` | (steep carved stone stairway steps viewed front-on, worn treads, dusty edges:1.2) — tiles vertically; for stairwell strips |
| 5 | `bridge-planks` | (rough rope-lashed timber footbridge planking, gaps between boards, frayed rope edges:1.2) — distinct from saloon-planking (rougher, rope) |
| 6 | `bazaar-awning` | (worn woven canvas awning fabric, faded stripes, patched, dusty rust and ochre tones:1.2) — street-level bazaar color accent |
| 7 | `depot-door` | (riveted metal supply depot rolling door, horizontal slats, rust streaks, stenciled wear:1.2) — NO text/glyphs |
| 8 | `flat-rock-roof` | (flat packed-earth and stone rooftop, patched surface, stone edge course:1.2) — replaces the shingle-look roof read |

Palette: burnt-sienna monochrome per the tail; awning may push toward ochre/dust-rose within the
warm band — no teal/blue.

## Delivery (per keeper)
1. Download → commit `art/textures/<slug>_v1_1024.png` + LANCZOS `_512`.
2. Derive **normal + AO + seamcheck2x2** exactly like the existing sets (use
   `art/tools/build_prop_maps.py`'s derivation or the 01 method; match conventions: R∝+dx,
   G∝−dy, B≈220, AO 128–255).
3. Full provenance row in `art/asset-log.csv` (quote brace paths). Seam metric: TB/LR edge delta
   must be ≤ interior gradient (report numbers in the log row's notes).
4. Tick the township item in `art/BACKLOG.md`; ping the implementation session (week8-gamev2-b8)
   that the set landed — they own the building-assembly upgrade that consumes it.

## Integration notes from the implementation agent (already wired, read before generating)
- All 8 slugs are live in-engine via fallback chains — your keepers drop in with zero code
  change the moment they're committed (`<slug>_v1_512` + `_normal` + `_ao`).
- `stone-stairs` is applied to strips ~0.95 wide x 2-6 tall with vScale=4 — **vertical tiling
  quality matters most**; treads must stack cleanly.
- `bazaar-awning` currently reads hot under lantern light as a flat color plane — the real
  canvas texture is the fix; keep its value range matte/mid so emissive lanterns don't bloom it.

## Checks before "done" 
2×2 seam check per tile (lighting AND pattern) · hue-band conformance · no baked text, shadows,
or scene lighting · the 8 read as one material family at thumbnail scale · `flat-rock-roof` must
NOT read as wood.

## End-of-turn hygiene
Cmd+S, verify `*` gone, restore contract nodes, export Save (API Format) → commit
`art/workflows/township_tiles.json` after structural changes.

# 05 — Placeables pipeline agent (world art for placed defenses)

## Mission
Build and run a ComfyUI (cloud.comfy.org) pipeline producing **in-world sprites for the five
placeables** (PRD R-23): Barricade, Spike Trap, Dynamite Trap, Turret, Med Station. Today they
render as placeholder primitives; your keepers replace them through the game's resolver seam.
Read `docs/comfy-prompts/00-shared-style.md` FIRST and obey its style tail ("Lantern Deep",
DEC-025; presentation DEC-026), sampler locks, and process rules. Repo `CLAUDE.md` §§1–6
(save hygiene, own-tab-only, naming/delivery) binds you — multiple agents share the Comfy
account and this repo.

## Pipeline setup
- Duplicate the **UI & Props Pipeline** workflow (its prop framing + matte path already deliver
  real-alpha 1024² props) → **immediately retitle "Placeables Pipeline"** and set every SaveImage
  `filename_prefix` to `placeables/<item-slug>_v1` BEFORE the first run.
- Work ONLY in your own workflow tab. Never open/save another pipeline's workflow.
- Per-asset changes go through the ① ITEM token node only. Seed 20260824 `fixed`; draft at steps
  12–15 / small; keepers at 28; cfg 7; dpmpp_2m/karras.
- Check `art/asset-log.csv` and Media Assets before generating — don't regenerate keepers.

## Deliverables (8 keepers)
Framing for all: single object, centered, three-quarter view from slightly above (matches the
tilted-iso camera), flat even lighting, NO baked ground shadow, NO baked text, plain dark
background (matte path cuts it). Same scale-feel across the set — these sit side by side in play.
Each item must read as kin to its shop icon (`art/icons/`) — same object identity, world version.

| # | File slug | Subject (① ITEM token, tune weights as needed) |
|---|---|---|
| 1 | `barricade` | (a waist-high defensive barricade of rough wooden planks reinforced with riveted rust-brown metal straps:1.2) |
| 2 | `barricade-damaged` | same barricade (splintered, half-broken planks, bent straps, battle damage:1.2) |
| 3 | `spike-trap` | (a flat floor plate of dark metal bristling with upward iron spikes:1.2) |
| 4 | `spike-trap-broken` | same plate (spikes bent flat, mechanism shattered:1.2) |
| 5 | `dynamite-trap` | (a bundle of red dynamite sticks strapped to a small wooden crate with a brass trigger plate:1.2) |
| 6 | `turret` | (a small automated cannon turret with one long barrel on a swivel mount, brass and rusted iron:1.2) — same object as the `auto-turret` icon |
| 7 | `med-station` | (a compact field medical station: wooden cabinet, brass fittings, soft-glowing amber lamp on top:1.2) |
| 8 | `spawn-marker` | (a team banner flag on a short iron pole, worn fabric:1.2) — world version of the spawn banner |

Effects (muzzle flash, explosion, heal pulse) are NOT baked — `art/vfx/` covers them at runtime.

## Delivery (per keeper — "delivered" = committed, not in Comfy storage)
1. Download (asset "…" menu → Download, unzip) → commit `art/placeables/<slug>_v1_1024.png`.
2. Log a full provenance row in `art/asset-log.csv` (model, seed, steps, cfg, both prompts,
   output path, status) — quote any path containing `{}` braces.
3. After all keepers land: add the new slugs to the `GROUND` set in
   `art/tools/build_prop_maps.py` (use `art/placeables/` glob or copy the pattern) and run it so
   each sprite gets its `_normal.png` + manifest entry — the renderer expects them.
4. Tick the placeables item in `art/BACKLOG.md` and note completion; the asset-track session
   and the implementation agent both read that board.

## Mandatory checks before calling any item done
- Real alpha (not RGBA-with-255 everywhere); object fully inside frame; 1024².
- Palette: burnt-sienna monochrome band per 00-shared-style (spike/turret metal may sit
  desaturated dark; no teal/cool blue, no daylight).
- Set consistency: the five core items read as one family at game scale (thumbnail them together).
- Icon kinship: world turret ↔ `auto-turret` icon, med station ↔ `med-station` icon, etc.
- No baked text/shadows/glow-scenes; matte-flat per the tile/prop rule — the engine lights it.

## Stretch (only after all 8 keepers are committed; each is a separate owner-visible decision)
- A5 regen: painterly `antenna-mast_v3` + `lantern-post_v3` (replace cel-shaded outliers;
  distant-dressing only — near-camera lamps are engine primitives now).
- A6 regen: `homestead-hab-facade_v2` with amber (not furnace-red) window warmth.

## End-of-turn hygiene (non-negotiable, repo CLAUDE.md §1)
Cmd+S; verify the `*` unsaved dot is gone; restore contract nodes to match your committed
workflow JSON; export Save (API Format) → commit `art/workflows/placeables.json` after any
structural change.

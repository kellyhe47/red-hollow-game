# Agent 2 — Characters pipeline (Comfy Cloud)

## Mission
Build and commit a ComfyUI (cloud.comfy.org) pipeline producing **character art for The Red Hollow**: the 3 hero classes and 5 monster types — lobby/HUD portraits and full-body turnaround sheets. Read `docs/comfy-prompts/00-shared-style.md` first; obey its style tail ("Lantern Deep" palette/lighting, DEC-025; presentation override DEC-026), sampler locks, and process rules. Characters render as lantern-lit figures in the burnt-sienna monochrome: color keys below are *value/material* distinctions within that palette (charcoal, brass, oxblood, bone all sit inside it); the Spitter's acid-green is the sanctioned gameplay-alarm accent. Full character specs: `docs/PRD.md` §7 (heroes) and §5 (monsters).

**In-engine use (DEC-026):** these are **2D painted sheets** used as standing cards/billboards in 3D space (2.5D). v1 is **not** 3D sculpted/rigged character meshes — that is explicitly deferred (hard lift). Western silhouettes stay on these 2.5D standing cards. Environment western is **wear on Lykos forms** (~30%), not a cowboy main street — see `00-shared-style.md`.

## Failure mode you own (from the art plan)
**Same face in every image.** Identity drift across poses/angles is your defect class — measured on the walk-cycle demo as 13.9% scale drift and 11px baseline wander from prompt-only generation. Prompt-only is NOT acceptable here; you must climb the control ladder.

## Control rung (this is the one class allowed to climb high)
1. Fixed seed + `{item}` workflow → one approved **canon image** per character.
2. **IP-Adapter** with the canon image as reference for every additional pose/angle — locks the look without a training run.
3. **ControlNet** (openpose or depth) to lock pose per turnaround frame: front / side / back at matching scale and baseline.
4. **LoRA only if the 3 heroes still drift after IP-Adapter + ControlNet** (half-day cost; heroes only, never monsters).

## Cast (items list)
Heroes (human, **western silhouettes** — keep; these sheets become 2D standing cards, DEC-026 — distinct color keys):
1. **Gunslinger** — lean duster coat, twin revolvers, low hat; color key: charcoal + brass
2. **Rancher** — stocky, shotgun, coiled lasso on hip; color key: oxblood + rope-tan
3. **Sawbones** — broad tank build, heavy apron-armor, bone-saw sword; color key: bone-white + rust

Monsters (virus-mutated colonists/livestock, zombie-western horror, readable as standing cards at tilted-isometric distance):
4. **Shambler** — mutated colonist, tattered settler clothes
5. **Ravager** — mutated cattle-dog, fast quadruped
6. **Spitter** — bloated colonist, acid-green throat sacs
7. **Burrower** — mutated hog, digging claws, rock-crusted hide
8. **Bull Behemoth** — massive mutated bull, exposed ribs, broken horns

## Deliverables
Per character: 1 canon full-body (1024², front 3/4, neutral pose, plain dark background) — this is the **standing-card / billboard** sheet in the 3D cavern — 1 turnaround sheet (front/side/back, matched scale; extra card angles + marketing, not v1 3D modeling reference), 1 head-and-shoulders portrait 512² (heroes also get a greyed "dead/respawning" variant). Verify each set: consistent silhouette, colors, and gear across all frames — measure, don't eyeball (overlay frames; feet baseline within a few px, scale within ~3%).

Export Save (API Format) → `art/workflows/character.json` (+ `character_ipadapter.json`); commit; log model/seed/prompts per asset.

## Pipeline-specific override — ControlNet unavailable on Comfy Cloud (2026-08-25)

Verified during build: any prompt whose sampler chain includes `ControlNetLoader` (tried
`controlnet-openpose-sdxl-1.0`, `controlnet-union-sdxl-1.0`, and `ControlNetApply` +
`ControlNetApplyAdvanced`) is **silently pruned server-side** — the job reports
`execution_success` in ~1s but plans/executes only the non-CN output nodes. No node_errors
returned; the model names appear in `object_info` but the loader never validates. The
`OpenposePreprocessor` itself works (kept parked in the graph as a diagnostic — it proves a
clean skeleton extracts from each canon).

**Effective control ladder for this pipeline** (rung 3 replaced):
1. Fixed seed 20260824 + `{item}` canon (txt2img, `character.json`).
2. IP-Adapter (`IPAdapterUnifiedLoader` preset "PLUS (high strength)", weight 0.85,
   end_at 0.9) with the canon as reference for every extra view (`character_ipadapter.json`).
   Verified: identity holds (gunslinger draft indistinguishable from canon in gear/face/palette).
3. ~~ControlNet openpose~~ → **measured post-verification**: in-page canvas bbox of the figure
   per frame; feet-baseline and height-scale compared across front/side/back. Frames outside
   tolerance (baseline > ~8px, scale > ~3%) get rerolled (bump view prompt / weight), and
   final normalization (uniform scale + translate to common baseline) is deterministic
   post-processing, not generation.
4. LoRA fallback unchanged (heroes only) if IP-Adapter + reroll can't hold identity.

Gotchas for future runs (cost half a day):
- Setting a combo/image widget via JS: must also push the value into `widget.options.values`
  and call `widget.callback(value)`, or the frontend flags "Missing Inputs".
- `LoadImageOutput` ignores `characters/canon/<hash>.png [output]` refs on cloud and falls
  back to the *latest* output (we got a bull behemoth as the gunslinger ref). Use
  `/api/upload/image` to copy the canon into the input space and a plain `LoadImage` instead.
- `/api/history` display_names always say `_00001_`; resolve real per-run files via
  `/api/jobs/{id}` (needs `app.api.fetchApi`, not raw fetch).

## Sawbones back-frame follow-up (2026-08-25, session 2)
Recipe that finally produced a true back view without ControlNet — **3-stage pose transplant**:
1. img2img: gunslinger's good back frame as latent init, IPA "style transfer", denoise 0.5 → back pose kept, but gunslinger's hat/coat survive (denoise ≥0.62 flips the pose back to frontal — the IPA frontal reference is a strong attractor).
2. img2img refine at 0.6 WITHOUT IPAdapter (init already carries the palette) → clean back view, hat still baked into pixels.
3. Masked head inpaint (SolidMask 340px column + FeatherMask 40 + SetLatentNoiseMask, denoise 0.85, "back of a bald head, no headwear" + anti-hat negatives) → bald back view.
Delivered as art/characters/sawbones-turnaround_v3_back.png + sheet_v3. **Known mismatch: build reads leaner than the canon tank** — pose transplant inherits the donor's silhouette. A faithful back view for bulky silhouettes still needs the LoRA rung (or ControlNet, if Comfy Cloud ever fixes it). 12 draft attempts across pure-prompt seeds/weights all stayed frontal; logged so nobody repeats them.

## Animation-pose rung (2026-08-26, gunslinger set — repeat per character)

Six pose keyframes per character for the binder's animation state machine
(walk-a/b, ready, fire, death-fall, death-slump), committed under
`art/characters/anim/`. Prompt-only and donor-image attempts both stayed in the
standing-cowboy attractor; the ladder that works:

1. **Stride poses** (small delta from canon): txt2img with **delayed IPA**
   (`start_at 0.25`, linear, w0.85) — pose forms in early denoising, identity
   locks late. For the opposite stride, **seed-hunt a draft batch** (5 seeds,
   15 steps) with the same recipe and pick the frame with the other leg
   forward — same method ⇒ same style (walk-b_v5 landed at style-distance
   0.083, the best of the set). Partial-figure mirroring of the legs band was
   tried and is now BANNED (00-shared-style QA gate): ¾-view limb attachments
   are asymmetric and the composite reads anatomically wrong. img2img re-gen
   of a mirrored init restyles the frame even at denoise 0.38 — also don't.
2. **Arm / drastic poses**: **pose-collage img2img transplant** — composite the
   pose from the character's own matted card pixels (cut+rotate real
   arm/gun/torso; painted shapes get "corrected" away at keeper steps), then
   img2img denoise 0.45–0.5, IPA linear w0.85 full-range. Chained variants
   (fire = ready + gun-arm rotated up) at denoise 0.35 keep frames
   pose-continuous.
3. Denoise cliff: ≥0.6 re-poses toward standing; ≤0.35 preserves init nearly
   verbatim. Draft at 15 steps, keeper at 28 (28 steps erodes *painted* collage
   elements — another reason to collage from real pixels).
4. **Matting:** `rembg` u2net cuts off extended limbs/guns; use
   `isnet-general-use` for pose frames. Soft glows (muzzle flash) don't survive
   any matting — don't bake them in; effects ship as `art/vfx/` overlay sprites
   (engine composites additively at the anchor point).
5. **QA gate (mandatory, see 00-shared-style.md):** every candidate runs
   `art/tools/qa_pose_frame.py` (Tier 1) and the in-graph openpose skeleton
   check (Tier 2: upload candidate → pose-source LoadImage ⑦ → mute SaveImage
   → queue → inspect skeleton preview) BEFORE keeper status. Scale drift on a
   good frame is fixed by deterministic normalization, not a reroll.

Workflow: `character_ipadapter.json` now carries a parked VAEEncode
(LoadImage ⑦ → VAEEncode → wire to KSampler.latent for the transplant rung;
EmptyLatent stays the default wiring).

## Concurrent character-anim agents (2026-08-26): one workflow COPY each

Multiple agents generate animation sets in parallel (one per character). The
shared "Characters IPAdapter" workflow is single-writer — two agents setting
widgets/queueing/saving in the same graph WILL clobber each other. Protocol:

1. **Duplicate, retitle, then touch nothing else**: in Comfy Cloud, duplicate
   "Characters IPAdapter" and IMMEDIATELY retitle the copy
   "Characters IPAdapter — <character>". Work ONLY in your copy's tab for the
   whole run. Never open, edit, queue, or Cmd+S another workflow.
2. **Own filename_prefix always**: `characters/anim/<char>-anim-<state>_vN`
   (and `<char>_<state>_draft` / `_dN` for drafts). The account-wide job feed
   is shared — filter /jobs by YOUR prefix only; never delete assets you
   didn't create.
3. **Upload your own canon reference** into node ⑥ (LoadImage) — don't assume
   the current image is yours.
4. **State names are an engine contract**: the binder consumes exactly
   anim_walk_a, anim_walk_b, anim_ready (= melee wind-up), anim_fire
   (= strike/spit/gore moment; ranged effects are vfx overlays, never baked),
   anim_death_fall, anim_death_slump. Keeper files:
   `art/characters/anim/<char>-anim-<state>_vN.png` + `_rgba` (isnet matte).
5. **Repo writes**: commit only your character's files; append (never rewrite)
   asset-log.csv; after keepers land run `art/tools/build_anim_frames.py`
   then `cp art/characters/cards/<char>/anim_* client/public/art/characters/cards/<char>/`
   and `cp art/characters/cards/manifest.json client/public/art/characters/cards/`.
   Pull/rebase before committing — other agents append the same ledger.
6. Quadrupeds (ravager, burrower, bull_behemoth): walk_a/b = gallop/trot
   phases (front-legs-gathered vs extended); ready = crouch/wind-up;
   fire = lunge/gore/spit strike.

## Field notes from the sawbones anim run (2026-08-26, session 3) — read before your run

**Browser I/O channels (Comfy Cloud, claude-in-chrome):**
- **Upload = macOS clipboard paste.** `osascript -e 'set the clipboard to (read (POSIX file "<abs>.png") as «class PNGf»)'` → click empty canvas in YOUR tab → Cmd+V. Comfy creates a new LoadImage node with the file already in the input space (byte-exact). Read its `image` widget value, push it into node ⑥/⑦ (`w.options.values.push(v); w.value=v; w.callback(v)`), then `app.graph.remove(newNode)`. Everything else fails: fetch to localhost is blocked by Chrome Private Network Access, base64-through-console is untranscribable, osascript UI scripting has no accessibility grant.
- **Download** = in-page `fetch('/view?filename=..&subfolder=..&type=output')` → blob → `a[download]` click → lands in `~/Downloads`.
- **Job attribution:** `/history` is 404 on cloud; `/history_v2` and "latest job" are **account-wide** — concurrent agents WILL cross-read each other's outputs (I pulled a rancher frame mid-run). Always use `GET /jobs`, filter `workflow_id === <your workflow's id from the URL hash>`; `preview_output.display_name` carries your filename_prefix. Per-job files: `GET /jobs/{id}` → `outputs[nodeId].images[]`.

**IPA reference:** use the **canon-on-background** image (`<char>-canon_vN.png`), NEVER the transparent matted card — a transparent ref collapses identity AND style (first sawbones drafts came out as generic cel-shaded knights). Each character's style is its own canon's style (sawbones is ink-lined, gunslinger painterly); style-distance is measured vs `art/characters/cards/<char>/canon.png`.

**Pose ladder that converged (per state):**
- Identity holds at delayed IPA `start_at 0.25` but poses stay near-standing; `start_at 0.30–0.35` produces real dynamic poses but identity breaks (mutant/skull drift). Resolution: hunt at 0.25–0.30 (batch_size 4 @ 15 steps, bump seed per batch), take the best-POSE frame even if flawed, then **img2img refine d0.40–0.48 @ 28 steps with IPA full-range linear w0.85** — identity comes back, pose survives. Denoise cliffs confirmed again: ≥0.6 re-poses to standing, ≤0.35 is near-verbatim.
- **Weapon consistency across frames is the hard part.** Prompts cannot grow/shrink a weapon at ≤0.55 denoise, and "hand gripping the handle" will NOT close a pixel gap between fist and handle (5 failed versions). What works: pick the weapon rendering from your first keeper, then **graft that real-pixel blade onto other frames' already-gripped handles** (erase the donor frame's wrong blade with sampled bg color, paste your blade rotated/scaled so its socket overlaps the gripped handle stub, blend d0.35–0.45). Whole-frame rotations for death_fall are fine (rotate matte ~40°, feet unanchored, d0.48).
- Kneel/slump: squashed-legs collage bounced back to standing even at d0.60; a fresh **kneeling seed-hunt at start_at 0.30** landed it in one batch. Hunt before collaging for poses SD knows well (kneeling, one-knee).

**QA gate mechanics:**
- Tier-1 torso-hole and scale checks are **bbox-based**: a long weapon or diagonal falling pose inflates the bbox and can false-FAIL torso-holes (sawbones death_fall failed at 51% purely from the flying cleaver widening the bbox — removing the loose weapon dropped it to 27% and read better anyway). If a death frame fails torso-holes, check whether it's geometry before rerolling.
- Deterministic normalization: uniform-scale to ~94% canon height **capped so figure+weapon fits 1020px wide** (full canon scale clipped the cleaver), translate feet to canon baseline (995 for sawbones). Normalize walk_a and walk_b to the SAME height so the 2-frame cycle doesn't pulse. Strip alpha satellites (scipy largest-component on a>16) AFTER the resize — LANCZOS re-creates flecks.
- Tier-2: run the openpose rig on your **canon first as a control**. This art style false-positives (sawbones: a second "face" on the belt buckle, floating hand keypoints — present on the approved canon too). Judge candidates on: one connected body skeleton, both hip→knee→ankle chains, no floating LIMB bones — measured against the control's noise floor, and say so in the asset-log row.

**Misc:** `client/public/` is now gitignored — still `cp` the conditioned cards there (runtime needs them on disk), but only repo-side files + the already-tracked manifest go in the commit. Draft cost profile that worked: 3–5 hunt batches (4×15 steps) + 1–2 keeper refines (1×28) per state.

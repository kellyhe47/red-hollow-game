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

## Turnaround panel audit — check the CARD, not the sheet (2026-08-27, engine session)

Two hero back views shipped broken and both survived because nobody looked at the
conditioned card in engine at a rear facing. `build_character_cards.py` crops whatever
alpha it finds, so a bad panel becomes a bad card silently.

- **Rancher**: the v1 back panel holds **two figures** (a left profile plus the true back).
  Both were cropped, so `cards/rancher/back{,_mirror}` rendered a doubled body at N/NE/NW.
  Fixed by cropping the true back figure into `rancher-card_v2_back.png` (highest version
  per `(char, view)` wins in the builder — no code change needed).
- **Sawbones**: `sawbones-card_v3_back` was built by transplanting a **gunslinger back pose**
  and inpainting the head bald (its own asset-log row says so). In engine sawbones turned
  into a different character — different build, different costume, brown instead of
  bone-white/rust — every time he walked north. Interim `sawbones-card_v4_back.png` is his
  own front painting mirrored with the face repainted as a shaded rear skull; a real painted
  rear panel is queued in `art/BACKLOG.md`.

**Do this before calling a turnaround set done:** for each character, run the alpha column
profile on the back panel (`(alpha>32).sum(axis=0)` → look for more than one run) and view
`cards/<char>/{front,threequarter,back}.png` side by side against `canon.png`. A back panel
transplanted from another character is an identity FAIL even when the head is right — judge
the costume and build, not just the head.

**Death-frame order is a contract, not a preference.** The binder plays `anim_death_fall` for
`DEATH_FALL_S` (0.28s) and then holds `anim_death_slump` while the card fades, so the first
frame must be the TALLER mid-collapse pose and the second the settled one. Measure it before
delivering — gunslinger 874px -> 543px, rancher 872px -> 495px. Sawbones shipped 689px -> 899px
(flat first, kneeling second) and read as a corpse standing back up; republished 2026-08-27 as
`death-fall_v3` / `death-slump_v4`. A one-line check:
`python3 -c "import numpy as np;from PIL import Image;[print(s,np.nonzero(np.asarray(Image.open(f'art/characters/cards/<char>/anim_death_{s}.png'))[...,3]>32)[0].ptp()) for s in ('fall','slump')]"`

## Field notes from the shambler anim run (2026-08-27, session 4) — additions

**Clipboard uploads race between agents.** The `osascript` clipboard-paste channel is a
*machine-global* resource: a concurrent character agent doing the same trick overwrites your
clipboard between your copy and your Cmd+V. My first IPA reference silently became the
bull-behemoth agent's canon (a horned demon), and four hunt batches were burned generating
horned demons before I checked. **Always verify the upload before using it** — download the
input back (`/api/view?...&type=input`) and pixel-diff against the local file; a correct paste
is `meandiff 0.0` (byte-identical after PNG round-trip). Copy → paste within one turn to keep
the window small.

**Better channel for anything already inside Comfy: in-page output→input re-import.** No
clipboard, no race, no round-trip through the OS:
```js
const b = await (await fetch('/api/view?filename=..&subfolder=..&type=output')).blob();
const fd = new FormData(); fd.append('image', new File([b],'x.png',{type:'image/png'})); fd.append('overwrite','true');
const {name} = await (await app.api.fetchApi('/upload/image',{method:'POST',body:fd})).json();
```
Use it for every chained img2img refine and for all Tier-2 uploads. Only genuinely local files
(canon, hand-built collages) still need the clipboard.

**Job attribution correction:** `workflow_id` in `GET /jobs` is NOT per-workflow-file. A copy
made by duplicating the userdata JSON reports the SAME `workflow_id` as its source, so
concurrent agents share it. **Filter on your `filename_prefix` inside
`preview_output.display_name`**, or capture `prompt_id` from `app.api.queuePrompt(0, await
app.graphToPrompt())` and read `GET /jobs/{prompt_id}` — that is the only reliable per-run key.

**Long JS calls time out at 45s (CDP).** Never `await setTimeout(...)` for more than ~30s
inside `javascript_tool`; poll in short calls. A timed-out call often still *runs* to
completion in the page — I got duplicate `foo (1).png` downloads that way. Also: the Comfy
Cloud renderer can freeze outright; navigating the tab back to cloud.comfy.org recovers it,
but you lose the unsaved graph, so keep saving.

**Tier-2 can be structurally blind on non-human silhouettes.** OpenposePreprocessor returns a
completely EMPTY skeleton for the shambler — on every pose frame *and on the approved canon
used as the control*. The rig was fine (a sawbones frame re-imported into the same graph gave
a full clean skeleton, 20.5k non-black px). So for skull-faced / rag-draped / non-human
subjects the T2 noise floor is total non-detection and the check yields **no signal** rather
than a pass. Run the control first, and when it comes back empty say so in the asset-log row
instead of claiming a skeleton pass; fall back to T1 + side-by-side review. Expect the same
for the quadrupeds.

**Poses this character would not take from prompts.** Raised-arm states (ready, fire) never
appeared from txt2img at any IPA `start_at` from 0.25 to 0.40 — the canon's low-hanging arms
are too strong an attractor, and the *pose* reverts even where identity holds. Chained
img2img from a good crouch at d0.52/0.58 did not raise the arms either; it re-posed the
figure into a **quadruped** (a new failure mode above the 0.5 cliff — worse than the
documented "back to standing"). What worked, per the doc's collage rung: cut the arm as a
hand-drawn polygon out of the frame's own matte, rotate it about the shoulder pivot (+100°),
keep-largest-component, 1px alpha feather, then img2img **d0.38** @28 — d0.45 also worked but
introduced small artifacts, so prefer the lower end for collages built from clean pixels.
Same trick rotating the *head* 48° about the neck turned a "collapsed but alert" slump into a
convincingly dead one.

**Walk-cycle baseline parity is measured by the BUILD tool, not by bbox.**
`qa_pose_frame.py` compares bbox extents, but `build_anim_frames.py` anchors on
`feet_baseline` = the lowest row that is ≥2% of the width solid. A frame whose feet taper to
thin claws measures ~32px higher there even when both frames have identical bboxes — which is
a visible vertical pop in the 2-frame cycle. **After normalizing, re-run
`build_anim_frames.py` and compare its printed `feet_y`/`px_height` for walk_a vs walk_b**;
match those two numbers (trim below the tool's own feet line, then scale+translate) rather
than trusting the bbox alone.

**No git remote in this repo** — the "pull/rebase before committing" step is a no-op here.
The real hazard is the *shared working tree*: `build_anim_frames.py` rewrites every
character's cards, and `manifest.json` / `asset-log.csv` / `BACKLOG.md` all carry other
agents' uncommitted edits. To commit only your own character without clobbering them: write
the `HEAD + your rows` version of each shared file, `git add` it, then write the full
working version back before committing. The index keeps the snapshot; the tree keeps
everyone's work.

## Non-human anatomy: what changes (2026-08-27, bull_behemoth anim run)

**Read this before running any monster anim set — ravager, burrower and the bull
all hit these.**

- **§6 calls bull_behemoth a quadruped; the shipped canon is a BIPED.**
  `bull-behemoth-canon_v1.png` and every committed card view are a bipedal
  minotaur brute (bull skull, two legs, clawed arms). The anim set was posed as a
  biped to match the cards and the IPA reference; the *intent* of the direction
  was kept (walk = ponderous lumber, ready = head dropped/pawing, fire = horn
  toss, death = the mountain coming down). Check the canon, not the cast list.
- **Tier-2 openpose is NOT DIAGNOSTIC for non-human characters.** Run the canon
  control first as the gate says — for the bull it returns `"people": []`, i.e.
  the preprocessor finds no skeleton at all on the *approved canon*. All six
  candidates returned exactly the same (0 people), so Tier-2 can neither pass nor
  fail them. Say "T2 non-diagnostic, canon control = 0 people" in the asset-log
  row; do not claim a T2 pass. Tier-1 connectivity is the only skeleton-ish
  evidence you have for these characters — weight it accordingly, and eyeball the
  matted frame over a contrasting background.
- **This character will not produce a leg stride.** ~30 hunt frames across
  `start_at` 0.25→0.38 plus collage and img2img (d0.35–0.55) never left the
  planted-stance attractor: it either stands or drops to a quadruped lean. What
  ships is the correct 2-frame heavy cycle anyway — a **contact/push frame**
  (hunched, legs apart) against a **passing frame** (upright, legs together),
  normalized to the same height. Don't burn another 10 batches chasing a stride.
- **Style vs pose is a hard trade on this art.** `start_at` ≤0.30 gives
  style-distance 0.16–0.24 but static poses; ≥0.32 gives real poses at 0.30–0.35.
  **The img2img refine does NOT pull a drifted frame back** (measured: 0.352 in →
  0.352 out at d0.45 with full-range IPA) — it preserves whatever the init is. So
  hunt inside the low-drift band and build drastic poses by collage, never by
  raising `start_at`.
- **Matting: BiRefNet beats isnet on dark-figure-on-lit-haze frames.**
  `new_session('birefnet-general')` cut clean silhouettes where
  `isnet-general-use` welded ground ledges and haze halos onto the figure
  (the bull's `fire` frame gained a full rock slab under isnet). It is not
  universally better — on `ready` BiRefNet ate into the lit body and pushed
  style-distance 0.235→0.380 — so **matte with both and pick per frame**, judging
  the composite over a contrasting background, not the numbers alone.
- Two deterministic file-ops that saved rerolls (both allowed, both post-process):
  a small **alpha close** to re-bridge a horn/limb the matte severed, and an
  **interior-alpha harden** (promote mid-alpha pixels that a morphological close
  proves are inside the body) to kill see-through freckles that would become
  holes at the engine's alpha-test threshold.

**Comfy Cloud gotchas found this run:**
- **A duplicated workflow is TEMPORARY.** Duplicate → retitle → **Cmd+S
  immediately**. An unsaved copy is silently discarded on the next page load, and
  its `*` tells you nothing (the rename alone does not persist it). Lost one this
  way.
- `/jobs` `workflow_id` is **`app.graph.id`**, not the id inside the saved
  workflow file and not always the URL hash — after a duplicate those differ.
  Read `app.graph.id`, or just filter jobs by your `filename_prefix`.
- **The clipboard-paste upload channel needs a laid-out tab.** A long-idle tab
  goes to `innerWidth/innerHeight = 0`; the click lands nowhere, Cmd+V silently
  no-ops, and you queue a run against whatever init was there before (that is how
  a shambler frame ended up in a bull run). Open a fresh tab with
  `tabs_create_mcp` to get real layout, and paste onto **verified empty canvas** —
  compute a free point from the node rects, or screenshot first.
- Full-res downloads one file at a time are throttled to ~1/min in a background
  tab. Draw every frame you want onto **one canvas strip** and download that
  single PNG, then split it locally — six 1024² frames in one ~6s download.

## Quadruped anim runs — overrides that matter (2026-08-27, ravager set)

Applies to ravager / burrower / bull_behemoth. Everything in the sawbones field
notes still holds; these are the deltas.

- **Tier-2 openpose is useless on quadrupeds.** `OpenposePreprocessor` is
  human-trained: run on the ravager **canon** it returns a fully black image
  (max pixel 0, no keypoints) — so the control has no noise floor to judge
  against and every candidate "passes" vacuously. Substitute
  **`AnimalPosePreprocessor` ("AnimalPose Estimator (AP10K)",
  `comfyui_controlnet_aux`)**, which is installed on Comfy Cloud and works:
  `bbox_detector yolox_l.torchscript.pt`, `pose_estimator
  rtmpose-m_ap10k_256_bs5.torchscript.pt`, resolution 1024. Wire
  LoadImage ⑦ → AnimalPose → PreviewImage as a second parked pair (kept in the
  ravager workflow copy as nodes #37/#38). The canon control gives a clean,
  fully connected quadruped rig — spine, neck, head triangle and four limb
  chains — so the Tier-2 criteria become: one connected skeleton, both fore and
  both hind chains present, no floating limb bones.
  Known artifact: fully **grounded** poses (carcass on its side) drop occluded
  joints and can leave one short orphan bone. Check the matte before rerolling —
  on the ravager slump it was occlusion, not a detached limb.
- **Anti-standing negatives unlock the death poses.** Death hunts at
  `start_at 0.30–0.32` came back 100% standing until the negative gained
  `standing, standing upright, on its feet, four legs supporting the body,
  walking, running, trotting, alert posture, head raised, sitting, crouching`.
  With that, `death_slump` (carcass flat on its side) landed in the **first**
  batch. Do this before reaching for a collage. Also add
  `human, humanoid, biped, standing on two legs, rider, saddle, leash,
  collar tag, cute, friendly dog` to keep the animal from drifting bipedal/pet.
- **death_fall stayed unreachable by prompt** — built the sawbones way, but from
  the character's own slump keeper: matte rotated **+28°** (head end raised,
  feet unanchored) over a plain gradient bg sampled from a hunt frame's edge
  columns, then img2img **d0.45 @ 28 steps**, IPA full-range linear w0.85. Fall
  and slump then read as one continuous collapse.
- **Refining a good quadruped hunt frame can make it worse.** walk_a img2img at
  d0.44 and d0.32 both mangled the folded foreleg the 15-step draft had drawn
  cleanly. When a hunt frame already passes Tier-1 style-distance, ship it —
  the refine rung exists to repair identity, and identity never broke here
  (delayed IPA 0.25–0.32 held the look on every batch).
- **Matting picks up ground shadow.** `isnet-general-use` keeps the painted
  ground pool under the animal: strip it with (a) **dedust** — kill pixels with
  `sat < 0.14 && value > 0.5` (the ravager palette is warm brown; canon has
  ~0.01% such pixels, a kept shadow ~1%), then (b) **harden** — keep only the
  largest `alpha > 200` component dilated 3px, which drops the semi-transparent
  shadow while preserving the feathered figure edge. Run both before
  largest-component and before the resize.
- **Normalization for quadrupeds:** bbox height still works — the ravager's
  running/crouching frames came out 100–115% of canon height, so scale all
  standing frames to the canon height (807 here, feet baseline 951) and leave
  the grounded death frames unscaled (translate feet only). The binder already
  re-normalizes standing anim frames by `px_height` (clamped 0.8–1.2), so
  landing near canon keeps you out of the clamp.
- **Browser I/O:** the `a[download]` channel gets **rate-limited by Chrome after
  ~10 files** and then hangs silently mid-chain. Don't batch-download a hunt
  batch to pick a frame — render the job's images into a full-screen overlay div
  in the page (`/view?...` as `<img>`) and screenshot it, then download only the
  frame you chose, one per JS call.

**The same audit found three more on the monsters (2026-08-27).** Run it on every character
before calling a set done, not just the one you generated:

| check | command | fails when |
|---|---|---|
| back panel holds one figure | count alpha column runs (>5000px each) on `<char>-card_v*_back.png` | rancher, shambler, spitter shipped two paintings per panel |
| back panel IS a back | eyeball it next to `canon.png` | shambler's two were a profile + a front; sawbones' was another character |
| death frames tall->short | silhouette height of `anim_death_fall` vs `anim_death_slump` | sawbones 689->899, shambler 699->873 |
| matte kept no backdrop | opaque-pixel % of each view vs that character's own `canon` | bull-behemoth front 56% / threequarter 51% vs canon 32% — the whole backlit orange wash was matted in |

The opaque-% check is the cheapest of the four and catches matte failures no eyeball pass on a
dark background will: a backlit character reads fine on the contact sheet and renders as a
glowing slab in engine. A view more than ~45% above its own canon is a failed matte.

`art/tools/fix_card_defects.py` holds the repairs (single-figure crops, rear-skull derivations,
death-order republishes, the behemoth re-matte) and is re-runnable — it only writes
higher-versioned source files, so `build_character_cards.py` / `build_anim_frames.py` pick them
up and the originals stay untouched.

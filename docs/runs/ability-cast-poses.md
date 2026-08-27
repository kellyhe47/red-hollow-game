# Run board — hero ability-cast pose frames (owner-directed 2026-08-27)

Goal: 6 new keeper frames = 2 per hero (Q + E cast pose), so Q/E reads on the
character body, composited with the existing `art/vfx/` sprites.

## Engine contract (new)
New view keys: `anim_cast_q`, `anim_cast_e`.
- `art/tools/build_anim_frames.py` is regex-driven and state-agnostic — file
  `art/characters/anim/<char>-anim-cast-q_v1_rgba.png` becomes view `anim_cast_q`.
  NO tool change needed.
- `client/src/view/binder.ts`: add both to `ANIM_VIEWS` (line ~43) and to the
  state machine (~line 673) ABOVE fire/ready; needs an `ability_cast` -> binder
  hook in `client/src/bootstrap.ts:348` (currently vfx-only, no pose).

## Slots (sim/src/config/heroes.ts:59-102)
| hero | Q | E |
|---|---|---|
| gunslinger | fan_the_hammer (6 fast shots) | deadeye (single piercing bolt, 16u) |
| rancher | lasso (rope throw, slow) | stampede (6u dash charge) |
| sawbones | whirl (3.5u radial cleave) | bulwark (2s damage-reduction shield) |

## Pose briefs (effects are vfx overlays — never bake glow/rope/beam into the frame)
- gunslinger cast_q: both hands on revolver, hammer-fanning — offhand slapping
  the hammer, gun low and forward, torso squared, recoil lean back.
- gunslinger cast_e: deadeye — one-eye sight down the barrel, arm fully
  extended straight at camera-left, body bladed, other arm tucked.
- rancher  cast_q: lasso throw — overhead/side arm mid-throw, wrist snapped
  forward, empty hand (rope is the vfx sprite), weight on front foot.
- rancher  cast_e: stampede — full forward charge, shoulder down, both legs
  driving, shotgun tucked at hip.
- sawbones cast_q: whirl — mid-spin, cleaver swung wide at hip height, torso
  twisted, coat flaring.
- sawbones cast_e: bulwark — braced guard, weapon held vertical across body /
  planted, knees bent, head tucked behind the guard.

## Recipe (docs/comfy-prompts/02-characters-agent.md "Animation-pose rung")
Arm/drastic poses => hunt-then-refine ladder:
1. seed-hunt batch_size 4 @ 15 steps, delayed IPA start_at 0.25-0.30, linear w0.85
2. take best POSE frame, img2img refine denoise 0.40-0.48 @ 28 steps, IPA full-range
3. matte with isnet-general-use (NOT u2net)
4. QA: art/tools/qa_pose_frame.py (Tier 1) + openpose Tier 2 vs canon control
5. normalize: ~94% canon height, feet to canon baseline, strip alpha satellites

IPA reference = `art/characters/<char>-canon_v{1,1,2}.png` (canon ON background,
never the matted card).

## Comfy discipline
- Workflow: duplicate "Characters IPAdapter" -> retitle "Characters IPAdapter — cast".
  Work ONLY in that tab. Cmd+S after every change; verify the `*` is gone.
- filename_prefix: `characters/anim/<char>-anim-cast-<q|e>_v1` (keepers),
  `<char>_cast<slot>_draft` for hunts.
- Seed 20260824 fixed, cfg 7, dpmpp_2m/karras.
- Job attribution: filter GET /jobs on your filename_prefix in
  preview_output.display_name, or capture prompt_id from queuePrompt.
- Uploads already inside Comfy: use in-page output->input re-import (no clipboard).
  Clipboard paste races with concurrent agents — verify any pasted input by
  pixel-diffing /api/view?...&type=input against the local file (meandiff 0.0).

## Board
- [ ] 0. duplicate + retitle workflow, set prefixes, save
- [x] 1. gunslinger cast_q — d0.48 refine of hunt B30_4, QA PASS sd0.190
- [x] 2. gunslinger cast_e — d0.48 refine of hunt3, normalized 917/990, QA PASS sd0.173
- [ ] 3. rancher cast_q
- [ ] 4. rancher cast_e
- [ ] 5. sawbones cast_q
- [ ] 6. sawbones cast_e
- [ ] 7. build_anim_frames.py + cp to client/public + manifest
- [ ] 8. binder.ts + bootstrap.ts wiring
- [ ] 9. asset-log.csv rows, BACKLOG entry, commit

## Resume procedure
`ls art/characters/anim/*cast*` = what actually landed. Re-derive the board from
disk, never from a notification. Pull/rebase before committing (shared ledger).

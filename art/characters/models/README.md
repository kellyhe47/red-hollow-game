# 3D character models — image-to-3D pipeline

Status: **trial, one hero (gunslinger).** Nothing here ships until the trial
model clears the checks below. The 2D card path (`art/characters/cards/`,
DEC-026) stays authoritative meanwhile — this does not replace it.

> ⚠️ Going 3D for characters reverses **DEC-026** (2D standing cards). That is
> an owner-level art-direction call. This directory exists to make the decision
> on evidence rather than on a hunch — build the trial, look at it, then decide.

## Layout

```
art/characters/models/<char>/
  input/                     # image-to-3D INPUTS (never synced to the client)
    front.png                #   alpha cutout, subject-normalised, 1024²
    front_white.png          #   same, flat white bg (some services prefer it)
    threequarter{,_white}.png
    back{,_white}.png
  <char>_v<N>.glb            # the deliverable: mesh + skeleton + clips
```

Regenerate inputs after any card-set change:

```bash
python3 art/tools/build_model_input.py gunslinger
```

All three views come out at identical subject height (901 px), which is what
multi-view reconstruction needs to agree on scale.

## Producing the GLB

Service, in order of preference:

1. **Tripo3D** — multi-view image-to-3D, built-in auto-rig, preset animation
   library, direct GLB export. Best fit: takes all three of our views.
2. **Meshy** — same shape of pipeline, single-image input; use `front.png`.
3. **Mixamo** — no mesh generation. Use only as the *animation* stage: upload
   a mesh from (1)/(2) in T-pose, auto-rig, take mocap clips, export FBX, then
   convert to GLB in Blender. Higher animation quality, one extra hop.

Steps (Tripo):

1. Image to 3D → **Multiview**, upload `input/front.png`, `input/threequarter.png`,
   `input/back.png` as front / left-or-right / back.
2. Generate draft → inspect → refine/texture only if the draft silhouette reads
   as the gunslinger (hat brim, long coat, holstered revolver).
3. **Rig** → humanoid. *This is the gate.* See below.
4. Add clips: `idle`, `walk`, `fire`, `death` at minimum — name them to match
   the sim's states, not the service's defaults, if it lets you rename.
5. Export **GLB**, animations included, Y-up.
6. Save as `art/characters/models/gunslinger/gunslinger_v1.glb`. Bump `_v2` on
   regeneration; never overwrite.
7. Log it in `art/asset-log.csv` like any other delivered asset.

## Known risk: the pose

`front.png` is a hero portrait — arms down against the torso, ankle-length
coat over the legs. Auto-riggers want limbs *separated* (T/A-pose) and legs
*visible*. Expect the first rig to fuse arm-to-coat or mis-place the leg
joints.

If the rig comes back bad, escalate in this order:

1. Re-render an A-pose input from the characters Comfy pipeline on the pinned
   seed (`20260824`) with an `A-pose, arms away from body, coat open` token,
   keeping every other contract node untouched. Rebuild inputs, retry.
2. Shorten/split the coat in the input image so the legs read as two limbs.
3. Hand-rig in Blender (Rigify) — a day of work, full control.

## Verifying — do this before calling anything done

```bash
npm run dev --workspace client
```

then open **`/model-viewer.html`** (add `?src=/art/characters/models/<char>/<file>.glb`
for anything other than the gunslinger default). It reports:

| check | pass |
| --- | --- |
| `skeleton` | a bone count, not `NONE — not rigged` |
| `clips` | ≥ 1, with sane durations |
| `height` | ≈ 1.8 m against the gold reference post beside the model |
| `floor y` | ≈ 0 — feet on the ground plane, not floating or sunk |
| `tris` | budget: ≤ ~30k for a hero at our camera distance |
| clip playback | limbs deform, coat does not tear off, no exploded verts |

Orbit-drag to check the back and the three-quarter — image-to-3D routinely
hallucinates the side it could not see.

## After it passes

Crowd rendering is the next engine problem, not an art one: skinned meshes do
not thin-instance. For wave-defense enemy counts, bake clips to vertex
animation textures (`VertexAnimationBaker` + `BakedVertexAnimationManager`,
both in `@babylonjs/core`) and thin-instance those. Heroes (≤ 4 on screen) can
stay plain skinned meshes.

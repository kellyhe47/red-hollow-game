# Audio provenance

Monster deaths are **real recordings**, cut from a CC0 source pack by
`art/tools/build_sfx.py` (owner directive 2026-08-27 — the synthesized death
patch read as "one generic blorp"). Everything else you hear — the two music
themes, **both firearms**, UI clicks, ability casts, monster attacks, wave
stingers — is procedurally synthesized in `client/src/feel/audio.ts`, which
also provides the fallback patch for every cue below if a file fails to load.

Recorded gunshots for the gunslinger and rancher were built and then
**reverted by the owner (2026-08-27)**; the revolver and scattergun are
synthesized. `build_sfx.py` no longer downloads the firearm pack.

The pack is **CC0 / public domain**: usable commercially, no attribution
required and no share-alike obligation. Credited here anyway.

| Pack | Author | License | Source |
|---|---|---|---|
| 80 CC0 creature SFX | rubberduck | CC0 | https://opengameart.org/content/80-cc0-creature-sfx |

The source zip (1.9 MB) is **not committed** — `build_sfx.py` fetches it into
`.cache/sfx-src/` on demand. Only the cut clips live in `art/audio/`.

## Cut clips

| File | Source clip | Used for |
|---|---|---|
| `hero-sawbones-crunch_v1.wav` | rubberduck `eat_04.ogg` | Sawbones basic **impact only** — the swing is still the synth blade whoosh; neither approved pack has a recorded blade |
| `monster-death-shambler_v1_{a,b,c}.wav` | rubberduck `hurt_03/04/05.ogg` | Shambler death — 3 variants, it is the common monster |
| `monster-death-ravager_v1_{a,b}.wav` | rubberduck `scream_01/02.ogg` | Ravager death — 27 ms onset, breaks off fast |
| `monster-death-spitter_v1.wav` | rubberduck `burble_02.ogg` | Spitter death — wettest clip in the pack |
| `monster-death-burrower_v1.wav` | rubberduck `bug_04.ogg` | Burrower death — dry insectile chitter |
| `monster-death-behemoth_v1.wav` | rubberduck `monster_07.ogg` | Bull behemoth death — deepest vocal (433 Hz centroid) |

All clips: mono, 48 kHz, 16-bit, onset-aligned, peak-normalised to -0.4 dBFS,
2 ms fade in / 45 ms fade out. 9 clips, 426 KB. Per-cue playback gain lives in
`client/src/feel/sfx-manifest.ts`. Regenerate with:

    python3 art/tools/build_sfx.py

## Known gap

`.ogg` was avoided in favour of `.wav` so every browser can decode without a
codec check. Sawbones is the one hybrid cue — if the
saw should be fully recorded, "20 Sword Sound Effects" by StarNinjas
(CC0, 300 KB, https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes)
is the drop-in source.

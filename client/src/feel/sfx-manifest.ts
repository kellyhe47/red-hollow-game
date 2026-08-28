// Which recorded clip backs which combat cue (owner directive 2026-08-27).
//
// Cues here are *samples*; every cue also has a synthesized patch in audio.ts
// that plays if the file is missing or the browser refuses to decode it — no
// code path may block on an asset existing (same rule as sync-art.mjs).
//
// Provenance and licensing: art/audio/CREDITS.md. Files are cut by
// art/tools/build_sfx.py and synced into public/art/audio by sync-art.mjs.

export interface SfxCue {
  /** Files under /art/audio. Several = variants, picked round-robin so a
   * repeated cue never replays the same waveform twice running. */
  files: string[];
  /** Playback gain. The clips are all normalised to -0.4 dBFS, so this is
   * purely mix balance between cues. */
  gain: number;
  /** Random playback-rate spread (±), for pitch variety on repeats. */
  detune?: number;
}

const BASE = '/art/audio/';

export const SFX: Record<string, SfxCue> = {
  // ---- hero basic attacks ----
  // The gunslinger's revolver and the rancher's scattergun are synthesized in
  // audio.ts, not sampled — the owner reverted the recorded gunshots
  // (2026-08-27). Only the sawbones impact is a recording.
  //
  // Impact half of the sawbones swing; audio.ts still plays the synth blade
  // whoosh underneath it (no recorded blade in the approved packs).
  'hero/sawbones/impact': {
    files: ['hero-sawbones-crunch_v1.wav'],
    gain: 0.42,
    detune: 0.07,
  },
  // ---- monster deaths ----
  'monster/death/shambler': {
    files: [
      'monster-death-shambler_v1_a.wav',
      'monster-death-shambler_v1_b.wav',
      'monster-death-shambler_v1_c.wav',
    ],
    gain: 0.5,
    detune: 0.06,
  },
  'monster/death/ravager': {
    files: ['monster-death-ravager_v1_a.wav', 'monster-death-ravager_v1_b.wav'],
    gain: 0.42,
    detune: 0.06,
  },
  'monster/death/spitter': { files: ['monster-death-spitter_v1.wav'], gain: 0.5, detune: 0.07 },
  'monster/death/burrower': { files: ['monster-death-burrower_v1.wav'], gain: 0.5, detune: 0.08 },
  'monster/death/bull_behemoth': { files: ['monster-death-behemoth_v1.wav'], gain: 0.62, detune: 0.03 },
};

/** Every distinct file the bank should preload, as a URL. */
export function sfxUrls(): string[] {
  const urls = new Set<string>();
  for (const cue of Object.values(SFX)) for (const f of cue.files) urls.add(BASE + f);
  return [...urls];
}

export function cueUrls(name: string): string[] {
  const cue = SFX[name];
  return cue ? cue.files.map((f) => BASE + f) : [];
}

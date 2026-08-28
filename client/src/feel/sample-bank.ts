// Loads and plays the recorded combat SFX (art/audio, see sfx-manifest.ts).
//
// Contract with FeelAudio: `play()` returns false whenever it cannot make a
// sound — not loaded yet, file missing, browser can't decode it — and the
// caller falls back to its synthesized patch. Nothing here ever throws and
// nothing blocks: a 404 just means that cue stays synthetic for the session.

import { SFX, cueUrls, sfxUrls } from './sfx-manifest.js';

export class SampleBank {
  private buffers = new Map<string, AudioBuffer>();
  private failed = new Set<string>();
  private inflight = new Map<string, Promise<void>>();
  /** Round-robin cursor per cue, so repeats cycle variants instead of
   * re-rolling the same one at random. */
  private turn = new Map<string, number>();

  constructor(
    private ctx: AudioContext,
    private out: GainNode,
  ) {}

  /** Warm every clip. Fire-and-forget — playback falls back until it lands. */
  preload(): void {
    for (const url of sfxUrls()) void this.load(url);
  }

  private load(url: string): Promise<void> {
    const existing = this.inflight.get(url);
    if (existing) return existing;
    const job = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        this.buffers.set(url, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        // Missing file or a codec the browser won't take — synth covers it.
        this.failed.add(url);
      }
    })();
    this.inflight.set(url, job);
    return job;
  }

  /** True if this cue has at least one decoded clip ready to play. */
  ready(name: string): boolean {
    return cueUrls(name).some((u) => this.buffers.has(u));
  }

  /**
   * Play one clip of a cue.
   * @param when   context time to start at (default: now)
   * @param gainMul extra gain on top of the cue's manifest gain
   * @returns false if nothing was scheduled — caller should play its synth patch
   */
  play(name: string, when?: number, gainMul = 1): boolean {
    const cue = SFX[name];
    if (!cue) return false;
    const urls = cueUrls(name).filter((u) => this.buffers.has(u));
    if (urls.length === 0) {
      // not warm yet — start it so the next one lands, but let synth cover now
      for (const u of cueUrls(name)) if (!this.failed.has(u)) void this.load(u);
      return false;
    }
    const i = (this.turn.get(name) ?? Math.floor(Math.random() * urls.length)) % urls.length;
    this.turn.set(name, i + 1);
    const buf = this.buffers.get(urls[i]);
    if (!buf) return false;

    const t = when ?? this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (cue.detune) src.playbackRate.value = 1 + (Math.random() * 2 - 1) * cue.detune;
    const g = this.ctx.createGain();
    g.gain.value = cue.gain * gainMul;
    src.connect(g).connect(this.out);
    src.start(t);
    return true;
  }
}

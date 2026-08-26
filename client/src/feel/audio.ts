// Western-twang UI audio + wave stingers (R-64), synthesized with WebAudio so
// no code path blocks on an audio asset. Volume via the ESC menu.
//
// Music (owner request, 2026-08-26): two procedural looping themes, crossfaded
// on phase transitions.
//  - 'hollow'  — opening/planning. Loosely after Diablo 1's Tristram village
//    theme (wandering minor-mode plucked line over a drone), pushed toward an
//    eerie "Martian" cast: detuned drones, thin wind, sparse high shimmer.
//  - 'combat'  — monsters out. Diablo-dungeon-flavored: minor-2nd bass drone,
//    heartbeat pulse, dissonant cluster swells, rare distant screeches.
// Everything is synthesized on the fly — no audio assets, no loading.

export type MusicTheme = 'hollow' | 'combat';

/** Internal handle for a running theme: its crossfade gain, the per-step
 * scheduler callback, and a teardown for its persistent nodes. */
interface ThemeHandle {
  gain: GainNode;
  nextStep: number;
  step: (t: number) => number; // schedules one step at time t, returns step duration
  stop: () => void;
}

export class FeelAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  volume = 0.7;

  private theme: MusicTheme | null = null;
  private handle: ThemeHandle | null = null;
  private schedulerId: ReturnType<typeof setInterval> | null = null;
  private lastGrowlAt = 0;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.5;
      this.musicBus.connect(this.master);
      return this.ctx;
    } catch {
      return null;
    }
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  // ---- music ---------------------------------------------------------------

  /** Crossfade to a theme (no-op if already playing it). Safe to call before
   * any user gesture — it just fails to build an AudioContext and the next
   * call after a gesture succeeds. */
  playMusic(theme: MusicTheme): void {
    const ctx = this.ensure();
    if (!ctx || !this.musicBus) return;
    if (ctx.state === 'suspended') void ctx.resume();
    if (this.theme === theme) return;
    this.fadeOutCurrent(1.2);
    this.theme = theme;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 2.2);
    gain.connect(this.musicBus);
    this.handle =
      theme === 'hollow' ? this.buildHollow(ctx, gain) : this.buildCombat(ctx, gain);

    if (this.schedulerId === null) {
      this.schedulerId = setInterval(() => this.pump(), 60);
    }
  }

  stopMusic(fadeSec = 1.5): void {
    this.fadeOutCurrent(fadeSec);
    this.theme = null;
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private fadeOutCurrent(fadeSec: number): void {
    const ctx = this.ctx;
    const old = this.handle;
    this.handle = null;
    if (!ctx || !old) return;
    const t = ctx.currentTime;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setValueAtTime(Math.max(old.gain.gain.value, 0.0001), t);
    old.gain.gain.exponentialRampToValueAtTime(0.0001, t + fadeSec);
    setTimeout(() => {
      old.stop();
      old.gain.disconnect();
    }, fadeSec * 1000 + 100);
  }

  /** Lookahead scheduler: books the active theme's next steps ~0.3s ahead so
   * timing survives rAF/interval jitter. */
  private pump(): void {
    const ctx = this.ctx;
    const h = this.handle;
    if (!ctx || !h) return;
    if (h.nextStep < ctx.currentTime) h.nextStep = ctx.currentTime + 0.05;
    while (h.nextStep < ctx.currentTime + 0.3) {
      h.nextStep += h.step(h.nextStep);
    }
  }

  // ---- 'hollow' theme: eerie-Martian Tristram ------------------------------

  private buildHollow(ctx: AudioContext, out: GainNode): ThemeHandle {
    const stops: Array<() => void> = [];

    // Detuned drone bed — D2 + A2, each a pair of oscillators a few cents
    // apart so the bed slowly beats against itself (the "Martian" unease).
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 320;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.055;
    droneFilter.connect(droneGain).connect(out);
    for (const [f, det] of [[73.42, -4], [73.42, 4], [110, -3], [110, 5]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(droneFilter);
      o.start();
      stops.push(() => o.stop());
    }
    // Slow breathing on the drone.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 0.02;
    lfo.connect(lfoAmt).connect(droneGain.gain);
    lfo.start();
    stops.push(() => lfo.stop());

    // Thin wind: looped noise through a slowly sweeping bandpass.
    const noise = this.noiseSource(ctx);
    const wind = ctx.createBiquadFilter();
    wind.type = 'bandpass';
    wind.frequency.value = 520;
    wind.Q.value = 6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.028;
    noise.connect(wind).connect(windGain).connect(out);
    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.05;
    const windAmt = ctx.createGain();
    windAmt.gain.value = 260;
    windLfo.connect(windAmt).connect(wind.frequency);
    windLfo.start();
    noise.start();
    stops.push(() => { noise.stop(); windLfo.stop(); });

    // Wandering plucked line — D natural minor with a rare G# (tritone) for
    // the alien tint. Meanders by small steps like the Tristram guitar.
    const scale = [146.83, 164.81, 174.61, 196, 220, 233.08, 261.63, 293.66]; // D3..D4
    let idx = 3;
    const step = (t: number): number => {
      const dur = 0.42 + Math.random() * 0.35;
      if (Math.random() < 0.62) {
        idx = Math.max(0, Math.min(scale.length - 1, idx + (Math.floor(Math.random() * 5) - 2)));
        let freq = scale[idx];
        if (Math.random() < 0.06) freq = 207.65; // G#3 — the off-world note
        this.musicPluck(ctx, out, freq, t, 1.1 + Math.random() * 0.9, 0.16);
        if (Math.random() < 0.18) {
          this.musicPluck(ctx, out, freq / 2, t + 0.02, 1.6, 0.09); // low octave echo
        }
      }
      // Sparse high shimmer — a far-off sine with slow vibrato.
      if (Math.random() < 0.05) {
        this.shimmer(ctx, out, Math.random() < 0.5 ? 587.33 : 880, t);
      }
      return dur;
    };

    return { gain: out, nextStep: ctx.currentTime + 0.1, step, stop: () => stops.forEach((s) => s()) };
  }

  private musicPluck(ctx: AudioContext, out: GainNode, freq: number, t: number, decay: number, gain: number): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, t);
    filter.frequency.exponentialRampToValueAtTime(500, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    filter.connect(g).connect(out);
    for (const det of [-3, 3]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(filter);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  private shimmer(ctx: AudioContext, out: GainNode, freq: number, t: number): void {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.5;
    const vibAmt = ctx.createGain();
    vibAmt.gain.value = 6;
    vib.connect(vibAmt).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
    o.connect(g).connect(out);
    o.start(t);
    vib.start(t);
    o.stop(t + 3.4);
    vib.stop(t + 3.4);
  }

  // ---- 'combat' theme: dungeon dread ---------------------------------------

  private buildCombat(ctx: AudioContext, out: GainNode): ThemeHandle {
    const stops: Array<() => void> = [];

    // Minor-second bass drone (D1 vs Eb1) — unresolvable grind.
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 220;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.085;
    droneFilter.connect(droneGain).connect(out);
    for (const f of [36.71, 38.89, 73.42]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(droneFilter);
      o.start();
      stops.push(() => o.stop());
    }

    // Heartbeat + swells on a fixed grid (~97bpm), lub-dub each beat.
    let beat = 0;
    const step = (t: number): number => {
      const dur = 0.62;
      this.thump(ctx, out, t, 0.4);
      this.thump(ctx, out, t + 0.17, 0.22);
      // Off-beat metallic tick — something skittering in the dark.
      if (Math.random() < 0.3) this.tick(ctx, out, t + 0.31);
      // Every 4th beat, chance of a dissonant cluster swell.
      if (beat % 4 === 0 && Math.random() < 0.55) this.swell(ctx, out, t);
      // Rare distant screech.
      if (Math.random() < 0.035) this.screech(ctx, out, t + Math.random() * 0.4);
      beat++;
      return dur;
    };

    return { gain: out, nextStep: ctx.currentTime + 0.1, step, stop: () => stops.forEach((s) => s()) };
  }

  private thump(ctx: AudioContext, out: GainNode, t: number, gain: number): void {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(62, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.2);
  }

  private tick(ctx: AudioContext, out: GainNode, t: number): void {
    const noise = this.noiseSource(ctx, 0.06);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    noise.connect(hp).connect(g).connect(out);
    noise.start(t);
    noise.stop(t + 0.07);
  }

  private swell(ctx: AudioContext, out: GainNode, t: number): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, t);
    filter.frequency.exponentialRampToValueAtTime(1400, t + 1.4);
    filter.frequency.exponentialRampToValueAtTime(260, t + 2.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 1.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.7);
    filter.connect(g).connect(out);
    for (const f of [146.83, 207.65, 220]) { // D3 + G#3 + A3 — tritone cluster
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(filter);
      o.start(t);
      o.stop(t + 2.8);
    }
  }

  private screech(ctx: AudioContext, out: GainNode, t: number): void {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(760, t);
    o.frequency.exponentialRampToValueAtTime(1650, t + 0.55);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200;
    bp.Q.value = 8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(bp).connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.75);
  }

  /** Looping (or one-shot) white-noise source. */
  private noiseSource(ctx: AudioContext, seconds = 2): AudioBufferSourceNode {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = seconds >= 1;
    return src;
  }

  // ---- one-shot SFX --------------------------------------------------------

  private pluck(freq: number, duration = 0.28, bend = -0.12, gain = 0.5): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * (1 + bend), t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private drone(freqs: number[], duration = 1.4, gain = 0.16): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, t + duration);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      osc.connect(filter).connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + duration + 0.05);
    }
  }

  uiTwang(): void {
    this.pluck(392, 0.22, -0.18, 0.35); // G4 with a downward bend — saloon-door string
  }

  hit(): void {
    this.pluck(180 + Math.random() * 60, 0.08, -0.3, 0.22);
  }

  /** Basic-attack report — low, short, quieter than the hit chirp. */
  shot(): void {
    this.pluck(110 + Math.random() * 25, 0.06, -0.4, 0.14);
  }

  /** Monster swings/spits at something. Rate-limited — packs attack in sync. */
  monsterAttack(monsterType: string): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const now = performance.now();
    if (now - this.lastGrowlAt < 90) return;
    this.lastGrowlAt = now;
    const t = ctx.currentTime;
    if (monsterType === 'spitter') {
      // wet glob: sine drop + brief band-passed splat
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(340, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 0.18);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.22);
      const n = this.noiseSource(ctx, 0.1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.12, t + 0.12);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      n.connect(bp).connect(ng).connect(this.master);
      n.start(t + 0.12);
      n.stop(t + 0.26);
    } else {
      // melee growl-lunge: detuned saw pair diving down
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500;
      lp.connect(g).connect(this.master);
      for (const det of [0, 11]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(95 + Math.random() * 20, t);
        o.frequency.exponentialRampToValueAtTime(55, t + 0.24);
        o.detune.value = det;
        o.connect(lp);
        o.start(t);
        o.stop(t + 0.28);
      }
    }
  }

  /** Monster dies — squelchy descending croak + noise burst. */
  monsterDeath(): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(200 + Math.random() * 60, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.32);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, t);
    lp.frequency.exponentialRampToValueAtTime(200, t + 0.32);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    o.connect(lp).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.36);
    const n = this.noiseSource(ctx, 0.15);
    const nlp = ctx.createBiquadFilter();
    nlp.type = 'lowpass';
    nlp.frequency.value = 700;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.1, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    n.connect(nlp).connect(ng).connect(this.master);
    n.start(t);
    n.stop(t + 0.2);
  }

  purchase(): void {
    this.pluck(523, 0.16, 0.12, 0.3);
    setTimeout(() => this.pluck(659, 0.18, 0.06, 0.25), 70);
  }

  reject(): void {
    this.pluck(140, 0.2, -0.25, 0.4);
  }

  waveStart(): void {
    this.drone([98, 147, 196], 1.6, 0.14); // G minor-ish rumble from the dark
    setTimeout(() => this.pluck(294, 0.5, -0.06, 0.3), 300);
  }

  waveClear(): void {
    this.pluck(392, 0.3, 0.02, 0.3);
    setTimeout(() => this.pluck(494, 0.3, 0.02, 0.3), 140);
    setTimeout(() => this.pluck(587, 0.5, 0.02, 0.32), 280);
  }

  defeat(): void {
    this.drone([82, 98, 110], 2.6, 0.2);
  }

  levelUp(): void {
    this.pluck(523, 0.2, 0.05, 0.3);
    setTimeout(() => this.pluck(784, 0.35, 0.03, 0.3), 120);
  }
}

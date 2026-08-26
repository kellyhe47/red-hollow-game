// Western-twang UI audio + wave stingers (R-64), synthesized with WebAudio so
// no code path blocks on an audio asset. Volume via the ESC menu.

export class FeelAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  volume = 0.7;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      return null;
    }
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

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

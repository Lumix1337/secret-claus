// Self-contained cozy winter lo-fi synthesizer using Web Audio API.
// Zero external audio files, zero autoplay violations, smooth fade in/out.

const BPM = 72;
const EIGHTH = 60 / BPM / 2; // ~0.4167s
const SWING = 0.042;
const LOOKAHEAD_MS = 120;
const SCHEDULE_AHEAD_S = 0.28;

// Cozy 8-bar winter jazz progression in F major (frequencies in Hz)
const CHORDS: { bass: number; notes: number[]; melody: (number | null)[] }[] = [
  // Bar 1: Fmaj9
  { bass: 87.31, notes: [174.61, 220.0, 261.63, 329.63, 392.0], melody: [null, null, 698.46, null, null, 783.99, null, 880.0] },
  // Bar 2: Dm9
  { bass: 73.42, notes: [146.83, 174.61, 220.0, 261.63, 329.63], melody: [null, 659.25, null, null, 587.33, null, null, 523.25] },
  // Bar 3: Bbmaj7
  { bass: 116.54, notes: [174.61, 233.08, 293.66, 349.23, 440.0], melody: [null, null, 587.33, null, 698.46, null, 659.25, null] },
  // Bar 4: C9
  { bass: 65.41, notes: [164.81, 233.08, 293.66, 392.0], melody: [null, 783.99, null, 659.25, null, null, 587.33, null] },
  // Bar 5: Fmaj9
  { bass: 87.31, notes: [174.61, 220.0, 261.63, 329.63, 392.0], melody: [1046.5, null, null, 880.0, null, 783.99, null, null] },
  // Bar 6: Am7
  { bass: 110.0, notes: [164.81, 196.0, 261.63, 329.63], melody: [null, null, 783.99, null, 659.25, null, null, 587.33] },
  // Bar 7: Gm9
  { bass: 98.0, notes: [146.83, 174.61, 233.08, 293.66, 349.23], melody: [null, 698.46, null, null, 587.33, null, 659.25, null] },
  // Bar 8: C13 -> C7sus
  { bass: 65.41, notes: [164.81, 233.08, 293.66, 440.0], melody: [null, null, 587.33, null, null, 659.25, null, null] },
];

type AudioCtor = typeof AudioContext;

function getAudioContextCtor(): AudioCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

class LofiEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: BiquadFilterNode | null = null;
  private delayIn: GainNode | null = null;
  private crackleSrc: AudioBufferSourceNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private timer: number | null = null;
  private running = false;
  private pausedByVisibility = false;
  private step = 0;
  private nextTime = 0;

  private ensureGraph(): AudioContext | null {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (this.ctx) return this.ctx;

    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Warm tape low-pass bus
    const bus = ctx.createBiquadFilter();
    bus.type = 'lowpass';
    bus.frequency.value = 2100;
    bus.Q.value = 0.65;
    bus.connect(master);

    // Soft room delay send for electric piano & winter celesta
    const delayIn = ctx.createGain();
    delayIn.gain.value = 0.32;
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = EIGHTH * 0.75;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1350;
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.28;
    delayIn.connect(delay);
    delay.connect(delayFilter);
    delayFilter.connect(delayFb);
    delayFb.connect(delay);
    delayFilter.connect(master);

    // Short noise buffer for drums
    const noiseLen = Math.floor(ctx.sampleRate * 0.5);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) nd[i] = Math.random() * 2 - 1;

    this.ctx = ctx;
    this.master = master;
    this.bus = bus;
    this.delayIn = delayIn;
    this.noiseBuf = noiseBuf;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    return ctx;
  }

  private startCrackle() {
    if (!this.ctx || !this.master || this.crackleSrc) return;
    const ctx = this.ctx;
    const length = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      let sample = last * 0.35;
      // Sparse soft vinyl pops
      if (Math.random() < 0.00045) sample += (Math.random() - 0.5) * 0.85;
      data[i] = sample;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1900;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = 0.026;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.crackleSrc = src;
  }

  private stopCrackle() {
    if (!this.crackleSrc) return;
    try { this.crackleSrc.stop(); } catch {}
    try { this.crackleSrc.disconnect(); } catch {}
    this.crackleSrc = null;
  }

  private playChord(notes: number[], time: number, duration: number) {
    if (!this.ctx || !this.bus || !this.delayIn) return;
    const ctx = this.ctx;
    notes.forEach((freq, idx) => {
      const onset = time + idx * 0.022 + Math.random() * 0.008;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const overGain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, onset);
      osc.detune.setValueAtTime((Math.random() - 0.5) * 9, onset);

      // Gentle Rhodes bell harmonic
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, onset);
      overGain.gain.setValueAtTime(0.016, onset);
      overGain.gain.exponentialRampToValueAtTime(0.0001, onset + 0.45);

      const peak = 0.055;
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.linearRampToValueAtTime(peak, onset + 0.055);
      gain.gain.exponentialRampToValueAtTime(peak * 0.42, onset + duration * 0.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, onset + duration);

      osc.connect(gain);
      overtone.connect(overGain);
      overGain.connect(gain);
      gain.connect(this.bus!);
      gain.connect(this.delayIn!);

      osc.start(onset);
      overtone.start(onset);
      osc.stop(onset + duration + 0.05);
      overtone.stop(onset + 0.5);
    });
  }

  private playBass(freq: number, time: number, duration: number) {
    if (!this.ctx || !this.bus) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.16, time + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.09, time + duration * 0.7);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(time);
    osc.stop(time + duration + 0.05);
  }

  private playBell(freq: number, time: number) {
    if (!this.ctx || !this.bus || !this.delayIn) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    osc.detune.setValueAtTime((Math.random() - 0.5) * 6, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.036, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 1.35);
    osc.connect(gain);
    gain.connect(this.bus);
    gain.connect(this.delayIn);
    osc.start(time);
    osc.stop(time + 1.4);
  }

  private playKick(time: number, accent = 1) {
    if (!this.ctx || !this.bus) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
    gain.gain.setValueAtTime(0.24 * accent, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  private playSnare(time: number) {
    if (!this.ctx || !this.bus || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1450;
    filter.Q.value = 1.1;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.068, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus);
    src.start(time);
    src.stop(time + 0.11);
  }

  private playHat(time: number, accent = 1) {
    if (!this.ctx || !this.bus || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.017 * accent, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.032);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus);
    src.start(time);
    src.stop(time + 0.04);
  }

  private scheduleStep(stepIndex: number, rawTime: number) {
    const bar = Math.floor(stepIndex / 8) % CHORDS.length;
    const beat8 = stepIndex % 8;
    const time = rawTime + (beat8 % 2 === 1 ? SWING : 0);
    const chord = CHORDS[bar];

    // Electric piano chord on beat 1 (and soft re-voicing on beat 3.5 every other bar)
    if (beat8 === 0) {
      this.playChord(chord.notes, time, EIGHTH * 7.6);
      this.playBass(chord.bass, time, EIGHTH * 4.5);
    } else if (beat8 === 5 && bar % 2 === 1) {
      this.playBass(chord.bass * 1.5, time, EIGHTH * 2.5);
    }

    // Soft winter celesta/music-box notes
    const melodyNote = chord.melody[beat8];
    if (melodyNote) this.playBell(melodyNote, time);

    // Chill swung lo-fi drums
    if (beat8 === 0) this.playKick(time, 1);
    if (beat8 === 5) this.playKick(time, 0.72);
    if (beat8 === 2 || beat8 === 6) this.playSnare(time);
    this.playHat(time, beat8 % 2 === 0 ? 1 : 0.55);
  }

  private tick = () => {
    if (!this.running || !this.ctx) return;
    while (this.nextTime < this.ctx.currentTime + SCHEDULE_AHEAD_S) {
      this.scheduleStep(this.step, this.nextTime);
      this.nextTime += EIGHTH;
      this.step = (this.step + 1) % (CHORDS.length * 8);
    }
  };

  private onVisibility = () => {
    if (!this.ctx || !this.master) return;
    if (document.hidden) {
      if (this.running) {
        this.pausedByVisibility = true;
        this.suspend();
      }
    } else if (this.pausedByVisibility) {
      this.pausedByVisibility = false;
      this.resumeInternal();
    }
  };

  private resumeInternal() {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    void this.ctx.resume();
    this.startCrackle();
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
    this.master.gain.linearRampToValueAtTime(0.46, now + 0.65);
    this.nextTime = now + 0.06;
    if (this.timer === null) {
      this.timer = window.setInterval(this.tick, LOOKAHEAD_MS);
    }
    this.tick();
  }

  private suspend() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + 0.35);
    window.setTimeout(() => {
      if (!this.running || this.pausedByVisibility) {
        this.stopCrackle();
        void this.ctx?.suspend();
      }
    }, 380);
  }

  start(): boolean {
    const ctx = this.ensureGraph();
    if (!ctx) return false;
    this.running = true;
    this.pausedByVisibility = false;
    this.resumeInternal();
    return true;
  }

  stop() {
    this.running = false;
    this.pausedByVisibility = false;
    this.suspend();
  }
}

export const lofi = new LofiEngine();

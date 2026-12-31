// WALL-E style procedural Web Audio API sound synthesizer (zero external audio files)
export class SoundSynth {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) this.ensureCtx();
  }

  play(cue) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (freq0, freq1, dur, type = 'sine', gain = 0.08, delay = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq0, now + delay);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, freq1), now + delay + dur);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(gain, now + delay + Math.min(0.03, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(now + delay);
      o.stop(now + delay + dur + 0.02);
    };

    switch (cue) {
      case 'purr':
        for (let i = 0; i < 6; i++) {
          tone(72 + i * 3, 64, 0.09, 'triangle', 0.055, i * 0.075);
        }
        tone(420, 560, 0.24, 'sine', 0.045, 0.05);
        break;
      case 'greet':
        tone(440, 620, 0.14, 'sine', 0.07, 0);
        tone(580, 820, 0.18, 'sine', 0.065, 0.12);
        break;
      case 'chirp':
        tone(520, 740, 0.11, 'sine', 0.06, 0);
        break;
      case 'yawn':
        tone(420, 210, 0.55, 'sine', 0.05, 0);
        break;
      case 'dizzy':
        tone(680, 280, 0.24, 'triangle', 0.07, 0);
        tone(320, 640, 0.24, 'triangle', 0.07, 0.22);
        tone(620, 240, 0.30, 'triangle', 0.06, 0.44);
        break;
      case 'panic':
        tone(760, 1080, 0.12, 'sawtooth', 0.045, 0);
        tone(980, 640, 0.12, 'sawtooth', 0.045, 0.14);
        break;
      case 'relief':
        tone(340, 510, 0.28, 'sine', 0.055, 0);
        break;
      case 'confused':
        tone(360, 520, 0.16, 'triangle', 0.06, 0);
        tone(460, 390, 0.18, 'triangle', 0.05, 0.14);
        break;
      case 'switch':
        tone(520, 680, 0.07, 'sine', 0.032, 0);
        break;
      default:
        break;
    }
  }
}

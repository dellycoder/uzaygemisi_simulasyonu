// Tamamen sentezlenmiş sesler (harici dosya yok)
export class SpaceAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
  }

  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02; // kahverengi gürültü
      d[i] = last * 3.5;
    }
    const mkNoise = () => {
      const s = ctx.createBufferSource();
      s.buffer = noiseBuf;
      s.loop = true;
      s.start();
      return s;
    };

    // Motor uğultusu
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 200;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    mkNoise().connect(this.engFilter).connect(this.engGain).connect(this.master);

    this.hum = ctx.createOscillator();
    this.hum.type = 'sawtooth';
    this.hum.frequency.value = 42;
    const humF = ctx.createBiquadFilter();
    humF.type = 'lowpass';
    humF.frequency.value = 160;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.hum.connect(humF).connect(this.humGain).connect(this.master);
    this.hum.start();

    // Turbo kükremesi
    this.turboFilter = ctx.createBiquadFilter();
    this.turboFilter.type = 'bandpass';
    this.turboFilter.frequency.value = 500;
    this.turboFilter.Q.value = 0.7;
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    mkNoise().connect(this.turboFilter).connect(this.turboGain).connect(this.master);

    // Hiperhız tonu
    this.warpOsc = ctx.createOscillator();
    this.warpOsc.type = 'sine';
    this.warpOsc.frequency.value = 80;
    this.warpGain = ctx.createGain();
    this.warpGain.gain.value = 0;
    this.warpOsc.connect(this.warpGain).connect(this.master);
    this.warpOsc.start();

    // Rüzgar (atmosfer)
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 900;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    mkNoise().connect(this.windFilter).connect(this.windGain).connect(this.master);

    this.enabled = true;
    this._beepT = 0;
  }

  update(dt, { power, turbo, warp, gravity, atmo }) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const k = 0.08;
    this.engGain.gain.setTargetAtTime(0.25 + power * 0.5, t, k);
    this.engFilter.frequency.setTargetAtTime(120 + power * 380 + turbo * 700, t, k);
    this.humGain.gain.setTargetAtTime(0.05 + power * 0.1, t, k);
    this.hum.frequency.setTargetAtTime(38 + power * 30 + turbo * 40, t, k);
    this.turboGain.gain.setTargetAtTime(turbo * 0.9, t, 0.05);
    this.turboFilter.frequency.setTargetAtTime(400 + turbo * 900, t, k);
    this.warpGain.gain.setTargetAtTime(warp * 0.18, t, 0.2);
    this.warpOsc.frequency.setTargetAtTime(60 + warp * 180, t, 0.3);
    this.windGain.gain.setTargetAtTime(atmo * 1.2, t, 0.1);
    this.windFilter.frequency.setTargetAtTime(500 + atmo * 1500, t, 0.1);

    if (gravity > 0.5) {
      this._beepT -= dt;
      if (this._beepT <= 0) {
        this._beepT = 0.9 - Math.min(gravity, 2) * 0.25;
        this.beep(880, 0.08, 0.12);
      }
    }
  }

  beep(freq, dur, vol = 0.2) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.value = vol;
    g.gain.setTargetAtTime(0, ctx.currentTime + dur * 0.6, dur * 0.3);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(ctx.currentTime + dur * 2);
  }

  boom(strength = 1) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const len = 1.8;
    const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const tt = i / d.length;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - tt, 3);
    }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 300 + 500 * strength;
    const g = ctx.createGain();
    g.gain.value = 0.9 * strength;
    s.connect(f).connect(g).connect(this.master);
    s.start();
  }

  thud(strength) {
    this.boom(Math.min(0.6, 0.15 + strength * 0.4));
  }
}

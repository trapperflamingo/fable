// Web Audio ambient soundscapes.
import { $ } from './dom.js';

/* ==========================================================================
   7. WEB AUDIO VICE CITY SOUNDSCAPES (3.5s LOOP + IDLE SUSPEND + SAFE CATCH)
   ========================================================================== */
// Browsers refuse to start or stop audio at times. Writing goes on without it.
const silent = () => {};

export const SoundEngine = {
  ctx: null, master: null, gains: {}, playing: false, syncSprint: true,
  rain: 0.35, ocean: 0.25, synth: 0.18, keyclicks: false,
  ensure() {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC(); this.ctx = ctx;
      const master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination); this.master = master;
      const len = Math.floor(ctx.sampleRate * 3.5), buf = ctx.createBuffer(1, len, ctx.sampleRate), ch = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; ch[i] = (b0 + b1 + b2 + w * 0.16) * 0.35; }
      const rSrc = ctx.createBufferSource(); rSrc.buffer = buf; rSrc.loop = true;
      const rFlt = ctx.createBiquadFilter(); rFlt.type = 'bandpass'; rFlt.frequency.value = 1100; rFlt.Q.value = 0.7;
      this.gains.rain = ctx.createGain(); this.gains.rain.gain.value = this.rain * 0.35;
      rSrc.connect(rFlt).connect(this.gains.rain).connect(master); rSrc.start();

      const oSrc = ctx.createBufferSource(); oSrc.buffer = buf; oSrc.loop = true;
      const oFlt = ctx.createBiquadFilter(); oFlt.type = 'lowpass'; oFlt.frequency.value = 340;
      const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.11; lfoG.gain.value = 110;
      lfo.connect(lfoG).connect(oFlt.frequency); lfo.start();
      this.gains.ocean = ctx.createGain(); this.gains.ocean.gain.value = this.ocean * 0.45;
      oSrc.connect(oFlt).connect(this.gains.ocean).connect(master); oSrc.start();

      this.gains.synth = ctx.createGain(); this.gains.synth.gain.value = this.synth * 0.14;
      const sFlt = ctx.createBiquadFilter(); sFlt.type = 'lowpass'; sFlt.frequency.value = 260;
      [65.41, 98.0, 130.81].forEach((f, i) => { const o = ctx.createOscillator(); o.type = i ? 'triangle' : 'sawtooth'; o.frequency.value = f; o.connect(sFlt); o.start(); });
      sFlt.connect(this.gains.synth).connect(master);
      return ctx;
    } catch (_) { return null; }
  },
  anyVol() { return this.rain > 0.005 || this.ocean > 0.005 || this.synth > 0.005; },
  async setPlaying(on) {
    this.playing = on;
    $('btn-sound')?.classList.toggle('btn-cyan', on);
    if (!on) { if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend().catch(silent); return; }
    const ctx = this.ensure(); if (!ctx) return;
    this.applyGains();
    if (this.anyVol() && ctx.state === 'suspended') await ctx.resume().catch(silent);
    else if (!this.anyVol() && ctx.state === 'running') await ctx.suspend().catch(silent);
  },
  applyGains() {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      this.gains.rain?.gain.setTargetAtTime(this.rain * 0.35, t, 0.05);
      this.gains.ocean?.gain.setTargetAtTime(this.ocean * 0.45, t, 0.05);
      this.gains.synth?.gain.setTargetAtTime(this.synth * 0.14, t, 0.05);
      if (this.playing) {
        if (!this.anyVol() && this.ctx.state === 'running') void this.ctx.suspend().catch(silent);
        else if (this.anyVol() && this.ctx.state === 'suspended') void this.ctx.resume().catch(silent);
      }
    } catch (_) { /* no sound this time */ }
  },
  clickKey() {
    if (!this.keyclicks) return;
    const ctx = this.ensure(); if (!ctx) return;
    try {
      if (ctx.state === 'suspended') void ctx.resume().catch(silent);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(520 + Math.random() * 140, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.024);
      g.gain.setValueAtTime(0.045, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.025);
      o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.028);
    } catch (_) { /* no sound this time */ }
  }
};

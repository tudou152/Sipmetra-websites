(() => {
  'use strict';
  // The recording panel uses a five-note D major pentatonic phrase on reaching the goal.
  const scale = [0, 2, 4, 7, 9];
  const timbres = {
    water: [2.02, .24], tea: [2, .09], coffee: [1.5, .27],
    milk: [2, .11], milktea: [.5, .13], juice: [3, .16], soda: [3.98, .17]
  };

  function goalTimbre(records) {
    const volumes = new Map();
    let total = 0;
    records.forEach(({ drink, raw }, index) => {
      const name = Object.hasOwn(timbres, drink.id) ? drink.id : 'water';
      const volume = (volumes.get(name)?.volume ?? 0) + raw;
      volumes.set(name, { name, volume, index });
      total += raw;
    });
    const flavors = [...volumes.values()].sort((a, b) => b.volume - a.volume || b.index - a.index);
    return flavors.find(({ name, volume }) => name !== 'water' && (volume >= 250 || volume >= total * .15))?.name ?? 'water';
  }

  function goalBuffer(context, timbre) {
    const rate = context.sampleRate;
    const buffer = context.createBuffer(1, Math.ceil(rate * .91), rate);
    const samples = buffer.getChannelData(0);
    const [partial, gain] = timbres[timbre];
    scale.forEach((semitones, index) => {
      const start = Math.round(rate * index * .108);
      const frequency = 293.6648 * 2 ** (semitones / 12);
      const duration = index === 4 ? .46 : .28;
      for (let i = 0; i < Math.floor(duration * rate); i++) {
        const t = i / rate, phase = 2 * Math.PI * frequency * t;
        const attack = Math.min(1, t / .016);
        const envelope = attack * (1 - t / duration) ** 3;
        samples[start + i] += .15 * envelope * (Math.sin(phase) + gain * Math.sin(phase * partial));
      }
    });
    return buffer;
  }

  class PourAudio {
    constructor() { this.enabled = false; this.completion = null; }
    activate(enabled) {
      this.enabled = enabled;
      if (!enabled) { this.stop(); return; }
      if (!this.context) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (Audio) {
          this.context = new Audio({ sampleRate: 44100 });
          this.buffers = {};
          this.goalBuffers = new Map();
          const bytes = Uint8Array.from(atob(window.NotchHydroNativeAudio.record.base64), c => c.charCodeAt(0));
          this.ready = this.context.decodeAudioData(bytes.buffer).then(buffer => { this.buffers.record = buffer; });
        }
      }
      this.context?.resume().catch(() => {});
    }
    begin(ratio) {
      this.stop(); if (!this.enabled || !this.context) return;
      const c = this.context, buffer = c.createBuffer(1, 88200, 44100), samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 1.2 - .6);
      const source = c.createBufferSource(), band = c.createBiquadFilter(), gain = c.createGain();
      source.buffer = buffer; source.loop = true; band.type = 'bandpass'; band.frequency.value = 360 + Math.min(1, ratio) * 620; band.Q.value = 3.2; gain.gain.value = .12;
      source.connect(band).connect(gain).connect(c.destination); source.start();
      this.noise = source; this.band = band; this.gain = gain;
    }
    update(ratio, progress, refined) {
      if (!this.context || !this.noise) return;
      this.band.frequency.setTargetAtTime(360 + Math.min(1, ratio) * 620, this.context.currentTime, .015);
      this.gain.gain.setTargetAtTime(.12, this.context.currentTime, .015);
    }
    finish(goal, records) {
      this.stop();
      if (!this.enabled || !this.context || document.hidden) return;
      const timbre = goal ? goalTimbre(records) : null;
      if (timbre && !this.goalBuffers.has(timbre)) {
        this.goalBuffers.set(timbre, goalBuffer(this.context, timbre));
      }
      const c = this.context, at = c.currentTime;
      const cue = this.completion = {};
      const play = () => {
        if (cue !== this.completion) return;
        const buffer = (goal ? this.goalBuffers.get(timbre) : this.buffers.record), offset = Math.max(0, c.currentTime - at);
        if (offset >= buffer.duration) { this.completion = null; return; }
        const source = cue.source = c.createBufferSource(), level = cue.level = c.createGain();
        source.buffer = buffer;
        source.connect(level); level.connect(c.destination);
        source.onended = () => {
          source.disconnect(); level.disconnect();
          if (this.completion === cue) this.completion = null;
        };
        source.start(0, offset);
      };
      // If decoding finishes late, join the animation at its current position.
      if (goal || this.buffers.record) play(); else this.ready.then(play).catch(() => {});
    }
    stopNoise() { if (this.noise) { try { this.noise.stop(); } catch (_) {} this.noise.disconnect(); this.noise = null; } }
    stop() {
      this.stopNoise();
      const cue = this.completion;
      this.completion = null;
      if (!cue?.source) return;
      const now = this.context.currentTime, end = now + .018;
      cue.level.gain.setValueAtTime(1, now);
      cue.level.gain.linearRampToValueAtTime(0, end);
      cue.source.stop(end);
    }
  }
  window.NotchHydroAudio = PourAudio;
})();

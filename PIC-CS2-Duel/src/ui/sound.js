export class ArenaSound {
  volume = 0.55;
  muted = false;

  enable() {
    if (!globalThis.AudioContext) return;
    try {
      this.context ??= new AudioContext();
      if (!this.master) {
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.master.connect(this.context.destination);
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch {
      // A browser audio policy may leave the arena silent.
    }
  }

  updateVolume() {
    this.master?.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.context.currentTime, .01);
  }

  voices = new Map();

  stopCharacter(id) {
    for (const source of this.voices.get(id) || []) source.stop();
    this.voices.delete(id);
  }

  character(id, character, cue, delay = 0) {
    this.stopCharacter(id);
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.volume) return;
    const voices = new Set();
    this.voices.set(id, voices);
    const pan = ctx.createStereoPanner();
    pan.pan.value = id === 'p1' ? -.46 : .46;
    pan.connect(this.master);
    const base = ctx.currentTime + delay;
    const note = (type, from, to, offset, length, peak) => {
      const start = base + offset;
      let source;
      let filter;
      if (type === 'noise') {
        if (!this.noise) {
          this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const data = this.noise.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        source = ctx.createBufferSource();
        source.buffer = this.noise;
        source.loop = true;
        filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(from, start);
        filter.frequency.exponentialRampToValueAtTime(to, start + length);
        source.connect(filter);
      } else {
        source = ctx.createOscillator();
        source.type = type;
        source.frequency.setValueAtTime(from, start);
        source.frequency.exponentialRampToValueAtTime(to, start + length);
      }
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + .015);
      gain.gain.exponentialRampToValueAtTime(.0001, start + length);
      (filter || source).connect(gain).connect(pan);
      voices.add(source);
      source.onended = () => {
        source.disconnect();
        filter?.disconnect();
        gain.disconnect();
        voices.delete(source);
        if (!voices.size) pan.disconnect();
      };
      source.start(start);
      source.stop(start + length + .02);
    };

    const hit = cue === 'hit';
    const win = cue === 'win';
    if (character === 'lebron') {
      note('sine', 155, 43, 0, hit ? .17 : .45, .36);
      note('noise', 600, 3900, .035, hit ? .16 : .7, .22);
      if (!hit) note('sine', 91, 48, .29, .3, .24);
      if (win) [196, 247, 294].forEach((f, i) => note('triangle', f, f, .43+i*.14, .46, .14));
    } else if (character === 'kobe') {
      note('noise', 1600, 5700, 0, hit ? .12 : .35, .23);
      note('sawtooth', 780, 136, hit ? .025 : .18, .14, .095);
      if (!hit) note('triangle', 1150, 260, .42, .22, .14);
      if (win) note('sine', 520, 65, .66, .55, .21);
    } else if (character === 'godtone') {
      const beats = hit ? [0] : win ? [0, .18, .36, .7] : [0, .32, .56];
      for (const beat of beats) {
        note('sine', 146, 42, beat, .27, .27);
        note('noise', 880, 260, beat, .09, .11);
      }
    } else if (character === 'guodong') {
      const steps = hit ? [330] : win ? [330, 440, 550, 660] : [220, 330, 440];
      steps.forEach((f, i) => note('square', f, f * 1.12, i * .13, .11, .065));
    } else {
      const strikes = hit ? [392] : win ? [392, 494, 587, 784] : [294, 440, 587];
      strikes.forEach((f, i) => {
        note('sine', f, f*.998, i*.22, hit ? .28 : .78, .17);
        note('sine', f*2.72, f*2.70, i*.22, .21, .065);
      });
    }
  }

  play(cue) {
    if (this.muted || !this.volume || this.context?.state !== 'running') return;
    const sequence = {
      count: [[440, 0, .10, .16, 'triangle']],
      start: [[440, 0, .12, .15, 'triangle'], [660, .08, .12, .16, 'triangle'], [880, .15, .24, .14, 'sine']],
      hit: [[130, 0, .11, .10, 'triangle']],
      finish: [[330, 0, .16, .14, 'triangle'], [440, .12, .18, .14, 'triangle'], [554, .25, .25, .13, 'sine']],
    }[cue];
    const now = this.context.currentTime;
    for (const [frequency, offset, length, level, type] of sequence) {
      const tone = this.context.createOscillator();
      const gain = this.context.createGain();
      const start = now + offset;
      tone.type = type;
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(level, start + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, start + length);
      tone.connect(gain).connect(this.master);
      tone.start(start);
      tone.stop(start + length + .025);
    }
  }
}

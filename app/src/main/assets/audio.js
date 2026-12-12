// Original music and sound effects, synthesized with the Web Audio API.
// This "Synth" is used two ways:
// 1. tools/render-audio.js uses it to pre-render every sound into sounds.js (recordings),
//    which sound.js plays back cheaply. That's what the TV box normally uses.
// 2. If the recordings can't be decoded on a device, sound.js falls back to playing it live.
// Built to run smoothly on low-power TV boxes and to be heard on TV speakers:
// - few audio nodes at once (shared filters, a hard cap on music voices, silenced music is stopped)
// - a cheap echo instead of a convolution reverb, and one shared noise buffer
// - a larger audio buffer (latencyHint 'playback') so the box doesn't run dry and crackle
// - music scheduled well ahead, so a busy screen can't make notes late
// - important sounds kept above ~100 Hz, where TV speakers can play them
const Synth = (() => {
  let ctx = null, master, music, sfx, noiseBuf, bed = null, stingEnd = 0, on = true;
  let musicVoices = 0;
  const MAX_MUSIC_VOICES = 18;
  let capOn = true; // the voice cap is lifted when rendering whole tracks offline
  try { const s = localStorage.getItem('sound'); if (s !== null) on = s === 'true'; } catch (e) {}

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { ctx = new AC(); }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
    comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = on ? 0.85 : 0; master.connect(comp);
    // Room sound: two short echoes fed back through a low-pass filter.
    const send = ctx.createGain(); send.gain.value = 0.2;
    const tone_ = ctx.createBiquadFilter(); tone_.type = 'lowpass'; tone_.frequency.value = 2400;
    const d1 = ctx.createDelay(1), d2 = ctx.createDelay(1), fb = ctx.createGain();
    d1.delayTime.value = 0.13; d2.delayTime.value = 0.21; fb.gain.value = 0.33;
    send.connect(tone_); tone_.connect(d1); tone_.connect(d2);
    d1.connect(fb); d2.connect(fb); fb.connect(tone_);
    d1.connect(master); d2.connect(master);
    music = ctx.createGain(); music.gain.value = 0.5; music.connect(master); music.connect(send);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(master); sfx.connect(send);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  }

  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note number to Hz
  const now = () => ctx.currentTime + 0.05;
  const tierOf = (l) => (l < 5 ? 0 : l < 10 ? 1 : 2);
  const sting = (dur) => { stingEnd = Math.max(stingEnd, ctx.currentTime + dur); };

  function envelope(g, t, dur, a, r, v) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + a);
    g.gain.setValueAtTime(v, t + Math.max(a, dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  // Keep track of music voices so silenced music can be stopped and the count capped.
  function track(src, isMusic) {
    if (!isMusic) return;
    musicVoices++;
    if (bed) bed.sources.add(src);
    src.onended = () => { musicVoices--; if (bed) bed.sources.delete(src); };
  }

  // One note. n is a MIDI note, or Hz when o.hz is set; o.slide is a target frequency in Hz.
  function tone(n, t, dur, o = {}) {
    const isMusic = !!o.dest && o.dest !== sfx;
    if (isMusic && capOn && musicVoices >= MAX_MUSIC_VOICES) return;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.hz ? n : hz(n), t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
    if (o.detune) osc.detune.value = o.detune;
    envelope(g, t, dur, o.a ?? 0.01, o.r ?? 0.3, o.v ?? 0.3);
    osc.connect(g);
    let out = g;
    if (o.lp) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t);
      g.connect(f); out = f;
    }
    out.connect(o.dest || sfx);
    osc.start(t); osc.stop(t + dur + 0.05);
    track(osc, isMusic);
  }
  // A chord: one sawtooth per note, sharing one envelope and one filter.
  function pad(notes, t, dur, o = {}) {
    const dest = o.dest || music, isMusic = dest !== sfx;
    if (isMusic && capOn && musicVoices + notes.length > MAX_MUSIC_VOICES) notes = notes.slice(0, Math.max(0, MAX_MUSIC_VOICES - musicVoices));
    if (!notes.length) return;
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(o.lp ?? 1200, t);
    if (o.lpTo) f.frequency.exponentialRampToValueAtTime(o.lpTo, t + dur);
    envelope(g, t, dur, o.a ?? 0.8, o.r ?? 1, (o.v ?? 0.05) * 1.6);
    g.connect(f); f.connect(dest);
    notes.forEach((n, k) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz(n), t);
      osc.detune.value = k % 2 ? 6 : -6;
      osc.connect(g);
      osc.start(t); osc.stop(t + dur + 0.05);
      track(osc, isMusic);
    });
  }
  // Filtered noise from the shared buffer (whooshes, cymbals, crowd, clicks).
  function noise(t, dur, o = {}) {
    const isMusic = !!o.dest && o.dest !== sfx;
    if (isMusic && capOn && musicVoices >= MAX_MUSIC_VOICES) return;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass'; f.Q.value = o.q || 1;
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.fTo) f.frequency.exponentialRampToValueAtTime(o.fTo, t + dur);
    const g = ctx.createGain();
    envelope(g, t, dur, o.a ?? 0.02, Math.max(0.02, dur - (o.a ?? 0.02)), o.v ?? 0.2);
    s.connect(f); f.connect(g); g.connect(o.dest || sfx);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    track(s, isMusic);
  }
  // Drum hit that TV speakers can play: a punchy mid "body", a low tail and a click.
  function boom(t, v = 0.6, dest) {
    tone(160, t, 0.35, { hz: true, slide: 70, type: 'triangle', v: v * 0.8, a: 0.003, r: 0.3, dest });
    tone(90, t, 1.0, { hz: true, slide: 45, v: v * 0.6, a: 0.004, r: 0.9, dest });
    noise(t, 0.12, { type: 'lowpass', f: 1600, v: v * 0.5, a: 0.002, dest });
  }
  // Heartbeat thump, pitched so TV speakers can play it.
  function thump(t, v, dest) {
    tone(130, t, 0.22, { hz: true, slide: 65, type: 'triangle', v, a: 0.004, r: 0.18, dest });
    noise(t, 0.08, { type: 'lowpass', f: 500, v: v * 0.5, a: 0.002, dest });
  }

  // ---- Background music loops ----
  // step(t, i, dest) schedules beat i at time t and returns its length in seconds.
  function stopBed(fade = 0.4) {
    if (!bed) return;
    const b = bed; bed = null;
    clearInterval(b.timer);
    const t = ctx.currentTime;
    b.gain.gain.cancelScheduledValues(t);
    b.gain.gain.setTargetAtTime(0, t, fade / 4); // smooth fade, no click
    // Stop every note that is still playing once it's silent, to free the box's processor.
    b.sources.forEach((s) => { try { s.stop(t + fade + 0.1); } catch (e) {} });
    setTimeout(() => b.gain.disconnect(), (fade + 1) * 1000);
  }
  function startBed(step, delay = 0) {
    stopBed(0.3);
    const t = ctx.currentTime, g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(0, t + delay); g.gain.linearRampToValueAtTime(1, t + delay + 1);
    g.connect(music);
    const b = { gain: g, next: t + delay + 0.1, i: 0, sources: new Set() };
    bed = b;
    const tick = () => {
      if (bed !== b) return;
      // If the box was too busy and we fell behind, skip ahead instead of piling up late notes.
      if (b.next < ctx.currentTime) b.next = ctx.currentTime + 0.05;
      while (b.next < ctx.currentTime + 0.6) b.next += step(b.next, b.i++, g);
    };
    b.timer = setInterval(tick, 120);
    tick();
  }
  const waitForSting = () => Math.max(0, stingEnd - ctx.currentTime);

  // Title music: high-energy and adrenaline-filled, in the same plucked sound family as the
  // question music. About 118 bpm, with a driving syncopated bass, kick and snare, rhythmic chord
  // stabs over an epic rising progression (major 7th, major, minor, sus4 to major), and a riser with
  // a snare roll into a hit every 8 bars. Percussion uses tonal and mid-range sounds, never thin
  // noise, so nothing sounds like crackle. One pass is 16 bars (TITLE_CYCLE seconds) and the
  // recording loops seamlessly on that boundary.
  const TITLE_STEP = 60 / 118 / 2, TITLE_CYCLE = 128 * TITLE_STEP; // eighth notes
  const DRIVE = [
    { bass: -4, chord: [8, 12, 15, 19] },  // major 7th
    { bass: -2, chord: [10, 14, 17, 22] }, // major
    { bass: 0, chord: [12, 15, 19, 24] },  // minor
    { bass: -5, chord: [7, 12, 14, 19], last: [7, 11, 14, 19] } // sus4 resolving to major
  ];
  const BASS_ACCENT = [1, 0.45, 0.6, 0.9, 0.45, 0.6, 0.9, 0.5]; // 3-3-2 drive
  function titleStep(t, i, d) {
    const V = QUESTION_VOLUME * 1.4, root = 45;
    const bar = Math.floor(i / 8), s = i % 8, half = Math.floor(bar / 8); // half: 0 first 8 bars, 1 second
    const pos = bar % 8, step = DRIVE[Math.floor(pos / 2)];
    const notes = (pos === 7 && step.last ? step.last : step.chord).map((x) => root + x);
    const bassNote = root + 12 + step.bass;
    // driving bass, an octave jump on the accents
    pluck(bassNote + (s === 3 || s === 6 ? 12 : 0), t, 0.38, 0.11 * BASS_ACCENT[s] * V, d, 0.3);
    // kick on 1 and 3, snare on 2 and 4 (a roll in the last bar of each 8)
    if (s === 0 || s === 4) thump(t, 0.2 * V * 1.6, d);
    if (s === 2 || s === 6 || pos === 7) {
      const roll = pos === 7 ? 0.35 + 0.65 * (s / 7) : 1;
      noise(t, 0.09, { type: 'bandpass', f: 1900, q: 1.2, v: 0.07 * roll * V, a: 0.002, dest: d });
      tone(220, t, 0.08, { hz: true, slide: 160, type: 'triangle', v: 0.06 * roll * V, a: 0.002, r: 0.07, dest: d });
    }
    // tonal hi-hat ticks, offbeats a little stronger
    tone(s % 2 ? 2600 : 2200, t, 0.04, { hz: true, v: (s % 2 ? 0.018 : 0.01) * V, a: 0.002, r: 0.035, dest: d });
    // chord: a full rolled chord every 2 bars, then rhythmic stabs
    if (s === 0 && pos % 2 === 0) notes.forEach((n, k) => pluck(n, t + k * 0.025, 1.6, 0.05 * V, d, 0.2));
    if (s === 3 || s === 6 || (pos % 2 === 1 && s === 0)) notes.slice(1).forEach((n) => pluck(n, t, 0.45, 0.032 * V, d, 0.22));
    // arpeggio in the second half for extra lift
    if (half === 1) pluck(notes[(s + pos) % notes.length] + 12, t, 0.5, 0.022 * V, d, 0.2);
    // riser into the hit every 8 bars, and the hit itself
    if (pos === 7 && s === 0) noise(t, TITLE_STEP * 8, { type: 'bandpass', f: 300, fTo: 4000, q: 2, v: 0.05 * V, a: TITLE_STEP * 7.5, dest: d });
    if (pos === 0 && s === 0) {
      tone(110, t, 0.9, { hz: true, slide: 55, v: 0.18 * V, a: 0.003, r: 0.8, dest: d });
      noise(t, 1.4, { type: 'bandpass', f: 3500, q: 0.7, v: 0.03 * V, a: 0.005, dest: d });
    }
    return TITLE_STEP;
  }

  // Question music: subtle "thinking" music with a gentle sense of pressure.
  // Soft plucked, piano-like notes that ring and fade (nothing held like an organ):
  // - gently rolled chords that never quite resolve (minor add9, major 7th, sus2, sus4)
  // - a light arpeggio and a soft bass note that fade away naturally
  // - a soft tick-tock clock
  // It builds gently the longer you think (more arpeggio notes, a little louder and brighter) and
  // the higher you climb (a little faster, extra ticks, and a half-step lift at each tier).
  const THINK = [
    { bass: 0, chord: [12, 15, 19, 26] },  // minor add9
    { bass: -4, chord: [8, 12, 15, 19] },  // major 7th
    { bass: -2, chord: [10, 12, 17] },     // sus2
    { bass: -5, chord: [7, 12, 14] }       // sus4, leaning back to the start
  ];
  // A soft piano-like pluck: a quick attack, then a natural fade, with a little brightness on top.
  // Versions of the "choose an answer" sound.
  let SELECT_STYLE = 'lift';
  const SELECT_STYLES = {
    // Soft pluck pair: two gentle notes rising a fifth.
    pair: (t) => { pluck(69, t, 0.9, 0.06, undefined, 0.25); pluck(76, t + 0.09, 1, 0.05, undefined, 0.25); },
    // Woodblock tap: a clean wooden tap with a soft high note.
    tap: (t) => {
      tone(1700, t, 0.06, { hz: true, v: 0.06, a: 0.002, r: 0.05 });
      tone(850, t, 0.08, { hz: true, type: 'triangle', v: 0.04, a: 0.002, r: 0.07 });
      pluck(81, t + 0.02, 0.6, 0.035, undefined, 0.15);
    },
    // Questioning lift: three quick rising notes that stop short, like a question mark.
    lift: (t) => { [69, 71, 76].forEach((n, k) => pluck(n, t + k * 0.07, k === 2 ? 1.1 : 0.4, 0.045, undefined, 0.25)); },
    // Soft bell: one bright, bell-like note with a gentle shimmer.
    bell: (t) => { pluck(81, t, 1.4, 0.05, undefined, 0.4); pluck(88, t + 0.01, 1.2, 0.02, undefined, 0.4); }
  };
  // A quick run of quiet high plucks.
  function shimmer(t, notes, v, d) { notes.forEach((n, k) => pluck(n, t + k * 0.05, 0.9, v, d, 0.3)); }
  function pluck(n, t, dur, v, d, bright = 0.25) {
    tone(n, t, dur, { v, a: 0.004, r: dur - 0.01, dest: d });
    tone(n + 12, t, dur * 0.4, { type: 'triangle', v: v * bright, a: 0.004, r: dur * 0.4 - 0.01, dest: d });
  }
  // Overall level of the question music (1 = original), and of its clock tick.
  const QUESTION_VOLUME = 0.6, TICK_VOLUME = 0.5;
  function questionStep(level) {
    const tier = tierOf(level), root = 45 + tier;
    const beat = 60 / (76 + level * 2);
    return (t, i, d) => {
      const bar = Math.floor(i / 4), b = i % 4;
      const step = THINK[Math.floor(bar / 2) % 4];
      const notes = step.chord.map((x) => root + x);
      const grow = Math.min(1, i / 60); // builds over roughly the first 45 seconds
      const bright = 0.1 + 0.08 * grow + 0.03 * tier; // mellow tone, a touch brighter as pressure builds
      const V = QUESTION_VOLUME;
      if (b === 0 && bar % 2 === 0) {
        notes.slice(0, 3).forEach((n, k) => pluck(n, t + k * 0.07, 2.6, (0.05 + 0.02 * grow) * V, d, bright));
      }
      if (b === 0) pluck(root + 12 + step.bass, t, 2.2, (0.12 + 0.04 * grow) * V, d, 0.2);
      // tick-tock clock
      // a clean, tonal tick-tock (like a soft woodblock), not a noise burst that can sound like crackle
      tone(b % 2 ? 1500 : 2000, t, 0.05, { hz: true, v: (0.03 + 0.02 * grow + tier * 0.006) * V * TICK_VOLUME, a: 0.002, r: 0.045, dest: d });
      if (tier === 2) tone(2400, t + beat / 2, 0.04, { hz: true, v: (0.012 + 0.01 * grow) * V * TICK_VOLUME, a: 0.002, r: 0.035, dest: d });
      // a light arpeggio, filling in as the pressure builds
      if (b === 2 || ((b === 1 || b === 3) && (tier >= 1 || grow > 0.5))) {
        pluck(notes[(bar * 2 + b) % notes.length] + 12, t, 1.4, (0.035 + 0.02 * grow) * V, d, bright);
      }
      return beat;
    };
  }

  // After an answer is locked in: soft muted plucks in a "lub-dub" that slowly quickens,
  // a quiet fifth above and a soft tick. Tense but gentle, matching the question music.
  function suspenseStep(level) {
    const root = 45 + tierOf(level);
    return (t, i, d) => {
      const len = Math.max(0.42, 0.7 - i * 0.03);
      pluck(root + 12, t, 0.5, 0.15, d, 0.1);
      pluck(root + 12, t + 0.16, 0.4, 0.09, d, 0.1);
      if (i % 2 === 1) pluck(root + 19, t + len / 2, 0.5, 0.055, d, 0.2);
      tone(2000, t + len / 2, 0.04, { hz: true, v: 0.03, a: 0.002, r: 0.035, dest: d });
      return len;
    };
  }

  return {
    get on() { return on; },
    unlock() { init(); },
    toggle() {
      on = !on;
      try { localStorage.setItem('sound', String(on)); } catch (e) {}
      if (init()) master.gain.setTargetAtTime(on ? 0.85 : 0, ctx.currentTime, 0.05);
      return on;
    },
    // Pause and resume all sound (used when the app goes to the background).
    pause() { if (ctx && ctx.state === 'running') ctx.suspend(); },
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); },
    stopAll() { if (!ctx) return; stopBed(0.05); master.gain.setValueAtTime(0, ctx.currentTime); },
    title() { if (init()) startBed(titleStep, waitForSting()); },
    question(level) { if (init()) startBed(questionStep(level), waitForSting()); },
    move() { if (ctx) tone(93, now(), 0.06, { v: 0.025, a: 0.003, r: 0.05 }); },
    // Choosing an answer (before "Is that your final answer?"). SELECT_STYLE picks the version.
    select() { if (init()) SELECT_STYLES[SELECT_STYLE](now()); },
    selectAt(style, t) { if (init()) SELECT_STYLES[style](t); },
    // Game start: a soft swell and a rising arpeggio into a warm chord.
    start() {
      if (!init()) return; stopBed(0.5); const t = now(), h = t + 0.85;
      noise(t, 1.2, { type: 'bandpass', f: 500, fTo: 3000, q: 1.5, v: 0.04, a: 1.1 });
      [57, 60, 64, 69, 72].forEach((n, k) => pluck(n, t + k * 0.16, 1.2, 0.06, undefined, 0.25));
      [57, 64, 69, 72].forEach((n, k) => pluck(n, h + k * 0.02, 2.2, 0.05, undefined, 0.2));
      pluck(45, h, 2, 0.11, undefined, 0.2);
      thump(h, 0.12);
      sting(2.6);
    },
    lock(level) {
      if (!init()) return; stopBed(0.15);
      this.lockSting(level);
      startBed(suspenseStep(level), 0.5);
    },
    // Locking in: a soft "click into place".
    lockSting(level) {
      if (!init()) return; const t = now(), r = 45 + tierOf(level);
      pluck(r + 12, t, 1.2, 0.09, undefined, 0.15);
      pluck(r + 19, t + 0.03, 1, 0.04, undefined, 0.2);
      thump(t, 0.1);
    },
    // Offline rendering: schedule a whole music track at once (title, question or suspense).
    // stopAt: stop adding notes at this time (the rest of the recording is ringing tails).
    renderBed(kind, level, seconds, stopAt = seconds) {
      if (!init()) return;
      const step = kind === 'title' ? titleStep : kind === 'suspense' ? suspenseStep(level) : questionStep(level);
      const g = ctx.createGain(); g.gain.value = 1; g.connect(music);
      capOn = false;
      for (let t = 0.05, i = 0; t < Math.min(seconds, stopAt + 0.05 - 1e-6); ) t += step(t, i++, g);
      capOn = true;
    },
    titleCycle: TITLE_CYCLE,
    // Right answer: a bright rising arpeggio and a warm chord; safe levels add a little sparkle.
    right(level) {
      if (!init()) return; stopBed(0.2); const t = now(), safe = level === 4 || level === 9;
      const notes = [0, 4, 7, 12].map((x) => x + 60 + tierOf(level) * 2);
      notes.forEach((n, k) => pluck(n, t + k * 0.08, 1.4, 0.07, undefined, 0.3));
      notes.slice(0, 3).forEach((n) => pluck(n, t + 0.32, 1.6, 0.04, undefined, 0.2));
      pluck(notes[0] - 12, t, 1.6, 0.08, undefined, 0.2);
      if (safe) {
        shimmer(t + 0.5, [12, 16, 19, 24].map((x) => x + notes[0]), 0.035);
        pluck(notes[0] - 12, t + 0.5, 2, 0.06, undefined, 0.2);
      }
      sting(safe ? 2.6 : 2);
    },
    // Wrong answer: a gentle falling phrase and a soft low note, more "aww" than crash.
    wrong(level) {
      if (!init()) return; stopBed(0.08); const t = now(), r = 57 + tierOf(level);
      [r + 7, r + 3, r].forEach((n, k) => pluck(n, t + k * 0.18, 1.3, 0.06, undefined, 0.15));
      pluck(r - 12, t + 0.36, 1.8, 0.09, undefined, 0.1);
      [r, r + 3, r + 7].forEach((n) => pluck(n - 12, t + 0.36, 1.6, 0.03, undefined, 0.05));
      sting(2.2);
    },
    // Milestone spotlight: a soft swell, a rising run and a warm chord with a little sparkle.
    spotlight(level) {
      if (!init()) return; const t = now() + 0.2, r = 60 + tierOf(level) * 2;
      noise(t - 0.2, 0.5, { type: 'bandpass', f: 500, fTo: 3500, q: 1.5, v: 0.04, a: 0.45 });
      [0, 4, 7, 12, 16, 19, 24].forEach((x, k) => pluck(r + x, t + k * 0.05, 1, 0.04, undefined, 0.3));
      [0, 4, 7].forEach((x) => pluck(r + x, t + 0.4, 2, 0.045, undefined, 0.2));
      pluck(r - 12, t + 0.4, 2, 0.08, undefined, 0.2);
      sting(2.4);
    },
    tick(urgent) {
      if (!ctx) return; const t = now();
      tone(urgent ? 1760 : 1320, t, 0.08, { hz: true, v: urgent ? 0.09 : 0.05, a: 0.002, r: 0.06 });
      if (urgent) thump(t, 0.22);
    },
    // Time's up: three soft falling "tocks" and a gentle low chord.
    timeUp() {
      if (!init()) return; stopBed(0.1); const t = now();
      [81, 79, 76].forEach((n, k) => pluck(n, t + k * 0.22, 0.25, 0.06, undefined, 0.1));
      [57, 60, 64].forEach((n) => pluck(n, t + 0.7, 1.6, 0.04, undefined, 0.1));
      pluck(45, t + 0.7, 1.8, 0.1, undefined, 0.1);
      sting(2.4);
    },
    half() {
      if (!init()) return; const t = now();
      noise(t, 0.5, { type: 'bandpass', f: 3000, fTo: 300, q: 3, v: 0.25 });
      noise(t + 0.2, 0.5, { type: 'bandpass', f: 3000, fTo: 300, q: 3, v: 0.2 });
      tone(1200, t, 0.45, { hz: true, slide: 200, type: 'square', v: 0.04, lp: 2000 });
    },
    crowd() {
      if (!init()) return; const t = now();
      noise(t, 1.8, { type: 'bandpass', f: 600, q: 0.8, v: 0.12, a: 0.4 });
      for (let k = 0; k < 8; k++) noise(t + Math.random() * 1.4, 0.3, { type: 'bandpass', f: 350 + Math.random() * 700, q: 5, v: 0.12 });
      tone(84, t + 1.5, 0.6, { v: 0.08, a: 0.005, r: 0.5 }); tone(88, t + 1.6, 0.8, { v: 0.08, a: 0.005, r: 0.7 });
    },
    phone() {
      if (!init()) return; const t = now();
      // Two rings: a 440+480 Hz tone switched on and off quickly, on just two oscillators.
      [0, 0.9].forEach((s) => {
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t + s);
        for (let p = 0; p < 12; p++) { g.gain.setValueAtTime(0.05, t + s + p * 0.05); g.gain.setValueAtTime(0, t + s + p * 0.05 + 0.028); }
        g.connect(sfx);
        [440, 480].forEach((f) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t + s); o.stop(t + s + 0.65); });
      });
      noise(t + 1.7, 0.06, { type: 'lowpass', f: 1500, v: 0.2, a: 0.003 });
    },
    // Walk away: a gentle falling major phrase that settles.
    walk() {
      if (!init()) return; stopBed(0.3); const t = now();
      [76, 72, 67, 64].forEach((n, k) => pluck(n, t + k * 0.2, 1.4, 0.05, undefined, 0.2));
      [60, 64, 67].forEach((n) => pluck(n, t + 0.8, 2, 0.035, undefined, 0.15));
      pluck(48, t + 0.8, 2, 0.08, undefined, 0.15);
      sting(2.6);
    },
    // Win: a plucked fanfare (three rising chords), a sparkling run and soft drum hits.
    win() {
      if (!init()) return; stopBed(0.2); const t = now();
      [[53, 57, 60, 65], [55, 59, 62, 67], [60, 64, 67, 72]].forEach((c, k) => {
        const s = t + k * 0.45, d = k === 2 ? 2.8 : 0.9;
        c.forEach((n, j) => pluck(n, s + j * 0.02, d, 0.05, undefined, 0.3));
        pluck(c[0] - 12, s, d, 0.1, undefined, 0.2);
        thump(s, 0.12);
      });
      noise(t, 0.9, { type: 'bandpass', f: 600, fTo: 4000, q: 1.5, v: 0.035, a: 0.85 });
      shimmer(t + 0.95, [72, 76, 79, 84, 88, 91, 96], 0.035);
      sting(4);
    },
  };
})();

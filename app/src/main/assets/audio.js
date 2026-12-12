// Original music and sound effects, synthesized live with the Web Audio API.
// Built to run smoothly on low-power TV boxes and to be heard on TV speakers:
// - few audio nodes at once (shared filters, a hard cap on music voices, silenced music is stopped)
// - a cheap echo instead of a convolution reverb, and one shared noise buffer
// - a larger audio buffer (latencyHint 'playback') so the box doesn't run dry and crackle
// - music scheduled well ahead, so a busy screen can't make notes late
// - important sounds kept above ~100 Hz, where TV speakers can play them
const Sound = (() => {
  let ctx = null, master, music, sfx, noiseBuf, bed = null, stingEnd = 0, on = true;
  let musicVoices = 0;
  const MAX_MUSIC_VOICES = 18;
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
    if (isMusic && musicVoices >= MAX_MUSIC_VOICES) return;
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
    if (isMusic && musicVoices + notes.length > MAX_MUSIC_VOICES) notes = notes.slice(0, Math.max(0, MAX_MUSIC_VOICES - musicVoices));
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
    if (isMusic && musicVoices >= MAX_MUSIC_VOICES) return;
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

  const TITLE = [[45, 57, 60, 64], [41, 53, 57, 64], [43, 55, 59, 62], [40, 52, 56, 59]];
  function titleStep(t, i, d) {
    const c = TITLE[i % 4];
    pad(c.slice(1), t, 2.8, { v: 0.035, lp: 1400, dest: d });
    tone(c[0] + 12, t, 2.4, { type: 'triangle', v: 0.12, a: 0.05, r: 1, dest: d });
    [0, 0.6, 1.2, 1.8].forEach((o, k) => { if ((i + k) % 2 === 0) tone(c[1 + (k % 3)] + 24, t + o, 0.9, { v: 0.05, a: 0.005, r: 0.8, dest: d }); });
    return 2.4;
  }
  // Minor-key tension loop: faster and brighter at higher levels, and a semitone higher each tier.
  const PROG = [[0, 3, 7], [-4, 0, 3], [5, 8, 12], [7, 11, 14]];
  function questionStep(level) {
    const tier = tierOf(level), root = 45 + tier, len = 60 / (72 + level * 3);
    return (t, i, d) => {
      const c = PROG[Math.floor(i / 8) % 4].map((x) => x + root), b = i % 8;
      if (b === 0) pad(c.map((x) => x + 12), t, len * 8 + 0.4, { v: 0.03 + tier * 0.008, lp: 800 + tier * 500, a: 0.4, dest: d });
      if (b % 2 === 0) {
        tone(c[0], t, len * 1.1, { type: 'triangle', v: 0.2, a: 0.005, r: len * 0.9, dest: d });
        tone(c[0], t + len * 0.45, len * 0.9, { type: 'triangle', v: 0.11, a: 0.005, r: len * 0.7, dest: d });
      }
      const arp = [c[0], c[1], c[2], c[1]].map((x) => x + 24);
      tone(arp[b % 4], t, len * 0.9, { v: 0.045 + tier * 0.01, a: 0.005, r: len * 0.8, dest: d });
      if (tier >= 1) noise(t, 0.05, { type: 'highpass', f: 7000, v: 0.04, a: 0.002, dest: d });
      if (tier === 2) tone(arp[(b + 2) % 4] + 12, t + len / 2, len * 0.4, { v: 0.025, a: 0.005, r: len * 0.3, dest: d });
      return len;
    };
  }
  // After an answer is locked in: a rising drone, a tense pulse and a heartbeat that speeds up.
  function suspenseStep(level) {
    const root = 45 + tierOf(level);
    return (t, i, d) => {
      if (i === 0) pad([root + 12, root + 19, root + 24], t, 8, { v: 0.05, lp: 600, lpTo: 3000, a: 1, r: 1.5, dest: d });
      const len = Math.max(0.55, 0.85 - i * 0.03);
      thump(t, 0.32, d);
      thump(t + 0.2, 0.2, d);
      tone(root + 24 + (i % 2 ? 1 : 0), t + len / 2, len * 0.4, { type: 'triangle', v: 0.05, a: 0.01, r: len * 0.3, dest: d });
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
    title() { if (init()) startBed(titleStep, waitForSting()); },
    question(level) { if (init()) startBed(questionStep(level), waitForSting()); },
    move() { if (ctx) tone(93, now(), 0.06, { v: 0.025, a: 0.003, r: 0.05 }); },
    select() {
      if (!init()) return; const t = now();
      tone(79, t, 0.3, { v: 0.09, a: 0.005, r: 0.25 }); tone(86, t + 0.08, 0.4, { v: 0.09, a: 0.005, r: 0.35 });
    },
    start() {
      if (!init()) return; stopBed(0.5); const t = now(), h = t + 1.5;
      noise(t, 1.6, { type: 'bandpass', f: 300, fTo: 7000, q: 2, v: 0.25, a: 1.4 });
      boom(h, 0.7);
      pad([57, 60, 64, 69], h, 3, { v: 0.07, lp: 3000, a: 0.01, r: 2.5, dest: sfx });
      tone(57, h, 2.5, { type: 'triangle', v: 0.16, a: 0.01, r: 2 });
      [69, 72, 76, 81].forEach((n, k) => tone(n, h + 0.1 + k * 0.09, 1.2, { v: 0.08, a: 0.005, r: 1 }));
      sting(3);
    },
    lock(level) {
      if (!init()) return; stopBed(0.15); const t = now(), r = 45 + tierOf(level);
      boom(t, 0.55);
      pad([r + 12, r + 15, r + 19], t, 1.2, { v: 0.06, lp: 1800, a: 0.01, r: 1, dest: sfx });
      startBed(suspenseStep(level), 0.5);
    },
    right(level) {
      if (!init()) return; stopBed(0.2); const t = now(), safe = level === 4 || level === 9;
      const notes = [0, 4, 7, 12].map((x) => x + 60 + tierOf(level) * 2);
      notes.forEach((n, k) => tone(n, t + k * 0.07, 1.5, { type: 'triangle', v: 0.13, a: 0.005, r: 1.3 }));
      pad(notes.slice(0, 3).map((n) => n - 12), t + 0.25, 2, { v: 0.06, lp: 3500, a: 0.05, r: 1.5, dest: sfx });
      tone(notes[0] - 12, t, 1.8, { type: 'triangle', v: 0.18, a: 0.01, r: 1.4 });
      if (safe) {
        boom(t, 0.55);
        noise(t, 2.2, { type: 'highpass', f: 5000, v: 0.11, a: 0.05 });
        notes.forEach((n, k) => tone(n + 12, t + 0.5 + k * 0.08, 1.2, { v: 0.07, a: 0.005, r: 1 }));
      }
      sting(safe ? 3 : 2.2);
    },
    wrong(level) {
      if (!init()) return; stopBed(0.08); const t = now(), r = 45 + tierOf(level);
      boom(t, 0.8);
      pad([r + 12, r + 13, r + 18], t, 2.4, { v: 0.07, lp: 1200, lpTo: 300, a: 0.01, r: 2, dest: sfx });
      tone(r + 12, t, 2.2, { type: 'sawtooth', v: 0.1, a: 0.01, r: 1.8, lp: 900, slide: hz(r + 5) });
      sting(2.5);
    },
    spotlight(level) {
      if (!init()) return; const t = now() + 0.25, r = 60 + tierOf(level) * 2;
      noise(t - 0.25, 0.5, { type: 'bandpass', f: 400, fTo: 6000, q: 1.5, v: 0.18, a: 0.4 });
      boom(t, 0.5);
      [0, 4, 7, 12, 16, 19, 24].forEach((x, k) => tone(r + x, t + k * 0.06, 1.1, { v: 0.07, a: 0.005, r: 0.9 }));
      pad([r, r + 4, r + 7], t + 0.2, 2, { v: 0.06, lp: 4000, a: 0.05, r: 1.5, dest: sfx });
      noise(t, 1.8, { type: 'highpass', f: 6000, v: 0.1, a: 0.05 });
      sting(2.6);
    },
    tick(urgent) {
      if (!ctx) return; const t = now();
      tone(urgent ? 1760 : 1320, t, 0.08, { hz: true, v: urgent ? 0.09 : 0.05, a: 0.002, r: 0.06 });
      if (urgent) thump(t, 0.22);
    },
    timeUp() {
      if (!init()) return; stopBed(0.1); const t = now();
      [0, 0.18, 0.36].forEach((s) => tone(220, t + s, 0.15, { hz: true, type: 'square', v: 0.08, a: 0.005, r: 0.05, lp: 1800 }));
      boom(t + 0.5, 0.7);
      pad([57, 58, 63], t + 0.5, 2, { v: 0.06, lp: 900, lpTo: 300, a: 0.01, r: 1.6, dest: sfx });
      sting(2.8);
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
    walk() {
      if (!init()) return; stopBed(0.3); const t = now();
      [76, 72, 69, 64].forEach((n, k) => tone(n, t + k * 0.18, 1.3, { v: 0.08, a: 0.005, r: 1.1 }));
      pad([60, 64, 67], t + 0.5, 2.3, { v: 0.05, lp: 1500, a: 0.3, r: 1.6, dest: sfx });
      sting(3);
    },
    win() {
      if (!init()) return; stopBed(0.2); const t = now(), h = t + 0.9;
      boom(t, 0.75);
      [[53, 57, 60], [55, 59, 62], [60, 64, 67, 72]].forEach((c, k) => {
        const s = t + k * 0.45, d = k === 2 ? 3.3 : 0.5;
        pad(c, s, d, { v: 0.06, lp: 2800, a: 0.02, r: k === 2 ? 2.4 : 0.2, dest: sfx });
        tone(c[0] - 12, s, d, { type: 'triangle', v: 0.22, a: 0.01, r: d * 0.6 });
      });
      boom(h, 0.85);
      noise(h, 3.2, { type: 'highpass', f: 4000, v: 0.14, a: 0.05 });
      [72, 76, 79, 84, 88, 91, 96].forEach((n, k) => tone(n, h + 0.1 + k * 0.07, 1.4, { v: 0.06, a: 0.005, r: 1.2 }));
      sting(4.5);
    }
  };
})();

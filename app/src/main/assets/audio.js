// Original music and sound effects, synthesized live with the Web Audio API.
const Sound = (() => {
  let ctx = null, master, music, sfx, bed = null, stingEnd = 0, on = true;
  try { const s = localStorage.getItem('sound'); if (s !== null) on = s === 'true'; } catch (e) {}

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = on ? 0.8 : 0; master.connect(comp);
    const verb = ctx.createConvolver(); verb.buffer = impulse(2.8);
    const wet = ctx.createGain(); wet.gain.value = 0.35; verb.connect(wet); wet.connect(master);
    music = ctx.createGain(); music.gain.value = 0.55; music.connect(master); music.connect(verb);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(master); sfx.connect(verb);
    return true;
  }
  function impulse(sec) {
    const len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    return b;
  }
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note number to Hz
  const now = () => ctx.currentTime + 0.03;
  const tierOf = (l) => (l < 5 ? 0 : l < 10 ? 1 : 2);
  const sting = (dur) => { stingEnd = Math.max(stingEnd, ctx.currentTime + dur); };

  // n is a MIDI note, or Hz when o.hz is set. o.slide is a target frequency in Hz.
  function tone(n, t, dur, o = {}) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.hz ? n : hz(n), t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const a = o.a ?? 0.01, r = o.r ?? 0.3, v = o.v ?? 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + a);
    g.gain.setValueAtTime(v, t + Math.max(a, dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = g;
    if (o.lp) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q || 1;
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lpTo) f.frequency.exponentialRampToValueAtTime(o.lpTo, t + dur);
      g.connect(f); out = f;
    }
    osc.connect(g); out.connect(o.dest || sfx);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  function pad(notes, t, dur, o = {}) {
    notes.forEach((n) => [-8, 8].forEach((d) => tone(n, t, dur, {
      type: 'sawtooth', detune: d, a: o.a ?? 0.8, r: o.r ?? 1, v: o.v ?? 0.05,
      lp: o.lp ?? 900, lpTo: o.lpTo, dest: o.dest || music })));
  }
  function noise(t, dur, o = {}) {
    const len = Math.ceil(ctx.sampleRate * dur), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass'; f.Q.value = o.q || 1;
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.fTo) f.frequency.exponentialRampToValueAtTime(o.fTo, t + dur);
    const g = ctx.createGain(), v = o.v ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (o.a ?? 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(o.dest || sfx); s.start(t);
  }
  function boom(t, v = 0.6) {
    tone(50, t, 1.6, { hz: true, slide: 28, v, a: 0.005, r: 1.4 });
    noise(t, 0.4, { type: 'lowpass', f: 300, v: v * 0.5, a: 0.005 });
  }

  // Background music loops. step(t, i, dest) schedules beat i and returns its length.
  function stopBed(fade = 0.4) {
    if (!bed) return;
    clearInterval(bed.timer);
    const g = bed.gain, t = ctx.currentTime;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => g.disconnect(), fade * 1000 + 8000);
    bed = null;
  }
  function startBed(step, delay = 0) {
    stopBed(0.3);
    const t = ctx.currentTime, g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(0, t + delay); g.gain.linearRampToValueAtTime(1, t + delay + 1);
    g.connect(music);
    const b = { gain: g, next: t + delay + 0.05, i: 0 };
    b.timer = setInterval(() => { while (b.next < ctx.currentTime + 0.25) b.next += step(b.next, b.i++, g); }, 60);
    bed = b;
  }
  const waitForSting = () => Math.max(0, stingEnd - ctx.currentTime);

  const TITLE = [[45, 57, 60, 64], [41, 53, 57, 64], [43, 55, 59, 62], [40, 52, 56, 59]];
  function titleStep(t, i, d) {
    const c = TITLE[i % 4];
    pad(c.slice(1), t, 2.8, { v: 0.035, lp: 1200, dest: d });
    tone(c[0], t, 2.4, { type: 'triangle', v: 0.12, a: 0.05, r: 1, dest: d });
    [0, 0.6, 1.2, 1.8].forEach((o, k) => { if ((i + k) % 2 === 0) tone(c[1 + (k % 3)] + 24, t + o, 0.9, { v: 0.05, a: 0.005, r: 0.8, dest: d }); });
    return 2.4;
  }
  // Minor-key tension loop: faster and brighter at higher levels, and a semitone higher each tier.
  const PROG = [[0, 3, 7], [-4, 0, 3], [5, 8, 12], [7, 11, 14]];
  function questionStep(level) {
    const tier = tierOf(level), root = 45 + tier, len = 60 / (72 + level * 3);
    return (t, i, d) => {
      const c = PROG[Math.floor(i / 8) % 4].map((x) => x + root), b = i % 8;
      if (b === 0) pad(c.map((x) => x + 12), t, len * 8 + 0.6, { v: 0.03 + tier * 0.008, lp: 700 + tier * 500, a: 0.4, dest: d });
      if (b % 2 === 0) {
        tone(c[0] - 12, t, len * 1.2, { type: 'triangle', v: 0.22, a: 0.005, r: len, dest: d });
        tone(c[0] - 12, t + len * 0.45, len, { type: 'triangle', v: 0.12, a: 0.005, r: len * 0.8, dest: d });
      }
      const arp = [c[0], c[1], c[2], c[1]].map((x) => x + 24);
      tone(arp[b % 4], t, len * 0.9, { v: 0.04 + tier * 0.01, a: 0.005, r: len * 0.8, dest: d });
      if (tier >= 1) noise(t, 0.05, { type: 'highpass', f: 7000, v: 0.04, a: 0.002, dest: d });
      if (tier === 2) tone(arp[(b + 2) % 4] + 12, t + len / 2, len * 0.4, { v: 0.025, a: 0.005, r: len * 0.3, dest: d });
      return len;
    };
  }
  // After an answer is locked in: a rising drone and a heartbeat that speeds up.
  function suspenseStep(level) {
    const root = 45 + tierOf(level);
    return (t, i, d) => {
      if (i === 0) {
        pad([root, root + 7, root + 15], t, 12, { v: 0.05, lp: 300, lpTo: 2500, a: 1.2, r: 2, dest: d });
        tone(root - 24, t, 12, { v: 0.2, a: 1, r: 2, dest: d });
      }
      tone(70, t, 0.25, { hz: true, slide: 40, v: 0.35, a: 0.004, r: 0.2, dest: d });
      tone(70, t + 0.2, 0.25, { hz: true, slide: 40, v: 0.22, a: 0.004, r: 0.2, dest: d });
      return 0.85 - Math.min(i, 8) * 0.03;
    };
  }

  return {
    get on() { return on; },
    unlock() { init(); },
    toggle() {
      on = !on;
      try { localStorage.setItem('sound', String(on)); } catch (e) {}
      if (init()) master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.05);
      return on;
    },
    title() { if (init()) startBed(titleStep, waitForSting()); },
    question(level) { if (init()) startBed(questionStep(level), waitForSting()); },
    move() { if (ctx) tone(93, now(), 0.06, { v: 0.025, a: 0.003, r: 0.05 }); },
    select() {
      if (!init()) return; const t = now();
      tone(79, t, 0.3, { v: 0.08, a: 0.005, r: 0.25 }); tone(86, t + 0.08, 0.4, { v: 0.08, a: 0.005, r: 0.35 });
    },
    start() {
      if (!init()) return; stopBed(0.5); const t = now(), h = t + 1.5;
      noise(t, 1.6, { type: 'bandpass', f: 200, fTo: 8000, q: 2, v: 0.25, a: 1.4 });
      tone(40, t, 1.6, { type: 'sawtooth', v: 0.06, a: 1.4, r: 0.1, lp: 200, lpTo: 3000 });
      boom(h, 0.7);
      pad([57, 60, 64, 69], h, 3, { v: 0.07, lp: 3000, a: 0.01, r: 2.5, dest: sfx });
      [45, 52, 57].forEach((n) => tone(n, h, 2.5, { type: 'triangle', v: 0.15, a: 0.01, r: 2 }));
      [69, 72, 76, 81].forEach((n, k) => tone(n, h + 0.1 + k * 0.09, 1.2, { v: 0.08, a: 0.005, r: 1 }));
      sting(3);
    },
    lock(level) {
      if (!init()) return; stopBed(0.15); const t = now(), r = 45 + tierOf(level);
      boom(t, 0.5);
      pad([r + 12, r + 15, r + 19], t, 1.4, { v: 0.06, lp: 1800, a: 0.01, r: 1.2, dest: sfx });
      startBed(suspenseStep(level), 0.6);
    },
    right(level) {
      if (!init()) return; stopBed(0.2); const t = now(), safe = level === 4 || level === 9;
      const notes = [0, 4, 7, 12].map((x) => x + 60 + tierOf(level) * 2);
      notes.forEach((n, k) => tone(n, t + k * 0.07, 1.6, { type: 'triangle', v: 0.12, a: 0.005, r: 1.4 }));
      pad(notes.map((n) => n - 12), t + 0.25, 2.2, { v: 0.06, lp: 3500, a: 0.05, r: 1.6, dest: sfx });
      tone(notes[0] - 24, t, 2, { type: 'triangle', v: 0.2, a: 0.01, r: 1.5 });
      if (safe) {
        boom(t, 0.6);
        noise(t, 2.5, { type: 'highpass', f: 5000, v: 0.12, a: 0.05 });
        notes.forEach((n, k) => tone(n + 12, t + 0.5 + k * 0.08, 1.4, { v: 0.07, a: 0.005, r: 1.2 }));
      }
      sting(safe ? 3 : 2.2);
    },
    wrong(level) {
      if (!init()) return; stopBed(0.08); const t = now(), r = 45 + tierOf(level);
      boom(t, 0.8);
      pad([r, r + 1, r + 6, r + 12], t, 2.6, { v: 0.07, lp: 900, lpTo: 200, a: 0.01, r: 2.2, dest: sfx });
      tone(r - 12, t, 2.4, { type: 'sawtooth', v: 0.12, a: 0.01, r: 2, lp: 600, slide: hz(r - 17) });
      sting(2.5);
    },
    spotlight(level) {
      if (!init()) return; const t = now() + 0.25, r = 60 + tierOf(level) * 2;
      noise(t - 0.25, 0.5, { type: 'bandpass', f: 400, fTo: 6000, q: 1.5, v: 0.18, a: 0.4 });
      boom(t, 0.5);
      [0, 4, 7, 12, 16, 19, 24].forEach((x, k) => tone(r + x, t + k * 0.06, 1.2, { v: 0.07, a: 0.005, r: 1 }));
      pad([r, r + 4, r + 7, r + 12], t + 0.2, 2.2, { v: 0.06, lp: 4000, a: 0.05, r: 1.6, dest: sfx });
      noise(t, 2, { type: 'highpass', f: 6000, v: 0.1, a: 0.05 });
      sting(2.6);
    },
    tick(urgent) {
      if (!ctx) return; const t = now();
      tone(urgent ? 1760 : 1320, t, 0.08, { hz: true, v: urgent ? 0.09 : 0.05, a: 0.002, r: 0.06 });
      if (urgent) tone(55, t, 0.2, { hz: true, slide: 40, v: 0.25, a: 0.003, r: 0.15 });
    },
    timeUp() {
      if (!init()) return; stopBed(0.1); const t = now();
      [0, 0.18, 0.36].forEach((s) => tone(220, t + s, 0.15, { hz: true, type: 'square', v: 0.08, a: 0.005, r: 0.05, lp: 1800 }));
      boom(t + 0.5, 0.7);
      pad([45, 46, 51], t + 0.5, 2.2, { v: 0.06, lp: 800, lpTo: 200, a: 0.01, r: 1.8, dest: sfx });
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
      for (let k = 0; k < 14; k++) noise(t + Math.random() * 1.4, 0.25, { type: 'bandpass', f: 300 + Math.random() * 700, q: 6, v: 0.12 });
      tone(84, t + 1.5, 0.6, { v: 0.08, a: 0.005, r: 0.5 }); tone(88, t + 1.6, 0.8, { v: 0.08, a: 0.005, r: 0.7 });
    },
    phone() {
      if (!init()) return; const t = now();
      [0, 0.9].forEach((s) => { for (let p = 0; p < 12; p++) [440, 480].forEach((f) => tone(f, t + s + p * 0.05, 0.03, { hz: true, v: 0.05, a: 0.003, r: 0.01 })); });
      noise(t + 1.7, 0.06, { type: 'lowpass', f: 1500, v: 0.2, a: 0.003 });
    },
    walk() {
      if (!init()) return; stopBed(0.3); const t = now();
      [76, 72, 69, 64].forEach((n, k) => tone(n, t + k * 0.18, 1.4, { v: 0.08, a: 0.005, r: 1.2 }));
      pad([60, 64, 67], t + 0.5, 2.5, { v: 0.05, lp: 1500, a: 0.3, r: 1.8, dest: sfx });
      sting(3);
    },
    win() {
      if (!init()) return; stopBed(0.2); const t = now(), h = t + 0.9;
      boom(t, 0.8);
      [[53, 57, 60], [55, 59, 62], [60, 64, 67, 72]].forEach((c, k) => {
        const s = t + k * 0.45, d = k === 2 ? 3.5 : 0.5;
        c.forEach((n) => [-6, 6].forEach((dt) => tone(n, s, d, { type: 'sawtooth', detune: dt, v: 0.05, a: 0.02, r: k === 2 ? 2.5 : 0.2, lp: 2800 })));
        tone(c[0] - 24, s, d, { type: 'triangle', v: 0.25, a: 0.01, r: d * 0.6 });
      });
      boom(h, 0.9);
      noise(h, 3.5, { type: 'highpass', f: 4000, v: 0.15, a: 0.05 });
      [72, 76, 79, 84, 88, 91, 96].forEach((n, k) => tone(n, h + 0.1 + k * 0.07, 1.5, { v: 0.06, a: 0.005, r: 1.3 }));
      sting(4.5);
    }
  };
})();

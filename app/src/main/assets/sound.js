// Plays the game's pre-rendered music and sound effects (from sounds.js).
// Playing recordings is very light work, so it runs smoothly on low-power TV boxes.
// If a device can't decode the recordings, everything falls back to the live Synth (audio.js).
const Sound = (() => {
  let ctx = null, master = null, buffers = null, failed = false, on = true;
  let bed = null, stingEnd = 0, whenLoaded = null;
  try { const s = localStorage.getItem('sound'); if (s !== null) on = s === 'true'; } catch (e) {}
  const tierOf = (l) => (l < 5 ? 0 : l < 10 ? 1 : 2);

  function init() {
    if (failed) { Synth.unlock(); return true; }
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || typeof SOUND_DATA === 'undefined') { useSynth(); return true; }
    // A low sample rate and a large buffer keep the audio work small and steady.
    try { ctx = new AC({ latencyHint: 'playback', sampleRate: 24000 }); }
    catch (e) { try { ctx = new AC({ latencyHint: 'playback' }); } catch (e2) { ctx = new AC(); } }
    master = ctx.createGain(); master.gain.value = on ? 1 : 0; master.connect(ctx.destination);
    decodeAll();
    return true;
  }
  function useSynth() {
    failed = true;
    if (Synth.on !== on) Synth.toggle();
  }
  async function decodeAll() {
    const out = {};
    try {
      for (const [name, b64] of Object.entries(SOUND_DATA)) {
        const bin = atob(b64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        out[name] = await new Promise((res, rej) => {
          const p = ctx.decodeAudioData(bytes.buffer, res, rej); // callback form works on older WebViews
          if (p && p.catch) p.catch(() => {});
        });
      }
      buffers = out;
    } catch (e) {
      console.warn('Recorded sounds unavailable, using live sound instead', e);
      try { ctx.close(); } catch (e2) {}
      ctx = null;
      useSynth();
    }
    if (whenLoaded) { const f = whenLoaded; whenLoaded = null; f(); }
  }
  const ready = () => !!(ctx && buffers);

  function play(name, delay = 0) {
    if (!ready() || !buffers[name]) return;
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.connect(master);
    src.start(ctx.currentTime + delay);
  }
  function sting(name) {
    play(name);
    if (ctx) stingEnd = Math.max(stingEnd, ctx.currentTime + (SOUND_INFO[name] ? SOUND_INFO[name].sting : 0));
  }
  const waitForSting = () => (ctx ? Math.max(0, stingEnd - ctx.currentTime) : 0);

  // ---- Background music: one recording at a time, looping with a smooth crossfade ----
  function stopBed(fade = 0.3) {
    if (!bed || !ctx) return;
    const b = bed; bed = null;
    clearTimeout(b.timer);
    const t = ctx.currentTime;
    b.voices.forEach((v) => {
      v.g.gain.cancelScheduledValues(t);
      v.g.gain.setTargetAtTime(0, t, fade / 4);
      try { v.src.stop(t + fade + 0.2); } catch (e) {}
    });
  }
  // loopFrom: where in the recording to loop back to, with a crossfade (null = play once). The music
  // grows during the first part of a question track, so the loop repeats the later, fuller part.
  // loopAt: for a recording made as one seamless pass, start the next pass exactly at this point
  // while the previous one's last notes ring out (no crossfade needed).
  function startBed(name, { delay = 0, loopFrom = null, loopAt = null, fadeIn = 1 } = {}) {
    stopBed(0.3);
    const buf = buffers[name];
    if (!buf) return;
    const b = { voices: new Set(), timer: null };
    bed = b;
    const XF = 2;
    const voice = (when, offset, fade) => {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buf;
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + fade);
      src.connect(g); g.connect(master);
      src.start(when, offset);
      const v = { src, g };
      b.voices.add(v);
      src.onended = () => b.voices.delete(v);
      return v;
    };
    const t0 = ctx.currentTime + delay + 0.02;
    let cur = voice(t0, 0, fadeIn), curEnd = t0 + buf.duration;
    if (loopAt) {
      let next = t0 + loopAt;
      const again = () => {
        if (bed !== b) return;
        const v = voice(next, 0, 0.005);
        v.g.gain.cancelScheduledValues(next); v.g.gain.setValueAtTime(1, next);
        next += loopAt;
        b.timer = setTimeout(again, Math.max(0, (next - 2 - ctx.currentTime) * 1000));
      };
      b.timer = setTimeout(again, Math.max(0, (next - 2 - ctx.currentTime) * 1000));
      return;
    }
    if (loopFrom === null) return;
    const scheduleNext = () => {
      if (bed !== b) return;
      const at = curEnd - XF;
      cur.g.gain.setValueAtTime(1, at); cur.g.gain.linearRampToValueAtTime(0, at + XF);
      cur = voice(at, loopFrom, XF);
      curEnd = at + (buf.duration - loopFrom);
      b.timer = setTimeout(scheduleNext, Math.max(0, (curEnd - XF - 3 - ctx.currentTime) * 1000));
    };
    b.timer = setTimeout(scheduleNext, Math.max(0, (curEnd - XF - 3 - ctx.currentTime) * 1000));
  }
  // Music asked for while the recordings are still loading starts as soon as they're ready.
  function music(fn) {
    if (ready()) fn();
    else whenLoaded = () => { if (failed) return; fn(); };
  }

  // Each action: plays the recording, or the live Synth if recordings aren't available.
  const act = (synthFn, fn) => (...args) => {
    if (!init()) return;
    if (failed) return synthFn(...args);
    fn(...args);
  };

  return {
    get on() { return on; },
    unlock() { init(); },
    toggle() {
      on = !on;
      try { localStorage.setItem('sound', String(on)); } catch (e) {}
      if (failed) { if (Synth.on !== on) Synth.toggle(); }
      else if (init() && master) master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.05);
      return on;
    },
    pause() { if (failed) return Synth.pause(); if (ctx && ctx.state === 'running') ctx.suspend(); },
    resume() { if (failed) return Synth.resume(); if (ctx && ctx.state === 'suspended') ctx.resume(); },
    stopAll() { if (failed) return Synth.stopAll(); if (!ctx) return; stopBed(0.05); master.gain.setValueAtTime(0, ctx.currentTime); },
    title: act(() => Synth.title(), () => music(() => startBed('title', { delay: waitForSting(), loopAt: SOUND_INFO.title.loopAt, fadeIn: 1.5 }))),
    question: act((l) => Synth.question(l), (l) => music(() => startBed('question' + tierOf(l), { delay: waitForSting(), loopFrom: 28 }))),
    move: act(() => Synth.move(), () => play('move')),
    select: act(() => Synth.select(), () => play('select')),
    start: act(() => Synth.start(), () => { stopBed(0.5); sting('start'); }),
    lock: act((l) => Synth.lock(l), (l) => {
      stopBed(0.15);
      play('lock' + tierOf(l));
      if (ready()) startBed('suspense' + tierOf(l), { delay: 0.5, fadeIn: 0.3 });
    }),
    right: act((l) => Synth.right(l), (l) => {
      stopBed(0.2);
      sting(l === 4 ? 'rightSafe0' : l === 9 ? 'rightSafe1' : 'right' + tierOf(l));
    }),
    wrong: act((l) => Synth.wrong(l), (l) => { stopBed(0.08); sting('wrong' + tierOf(l)); }),
    spotlight: act((l) => Synth.spotlight(l), (l) => sting(l >= 9 ? 'spotlight1' : 'spotlight0')),
    tick: act((u) => Synth.tick(u), (u) => play(u ? 'tickUrgent' : 'tick')),
    timeUp: act(() => Synth.timeUp(), () => { stopBed(0.1); sting('timeUp'); }),
    half: act(() => Synth.half(), () => play('half')),
    crowd: act(() => Synth.crowd(), () => play('crowd')),
    phone: act(() => Synth.phone(), () => play('phone')),
    walk: act(() => Synth.walk(), () => { stopBed(0.3); sting('walk'); }),
    win: act(() => Synth.win(), () => { stopBed(0.2); sting('win'); })
  };
})();

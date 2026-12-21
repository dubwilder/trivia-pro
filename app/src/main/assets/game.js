const PRIZES = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000, 250000, 500000, 1000000];
const SAFE = [4, 9]; // levels 5 and 10
const LETTERS = ['A', 'B', 'C', 'D'];
// Seconds per question in timed mode: Q1-5, Q6-10, Q11-14, Q15.
const TIME_LIMIT = (level) => (level < 5 ? 15 : level < 10 ? 25 : level < 14 ? 35 : 50);
const RING = 2 * Math.PI * 44; // circumference of the countdown ring
const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};

let live = null, liveNote = '', state = null, busy = false, dialog = null;
let mode = store.get('mode') === 'free' ? 'free' : 'timed';
const modeButton = () => $(mode === 'timed' ? 'startTimed' : 'startFree');

// Every question must pass the quality check (no answer giveaways, no duplicate choices).
const passes = (x) => {
  const problems = Quality.check(x);
  if (problems.length) console.warn('Skipped question: ' + x.q + ' (' + problems.join('; ') + ')');
  return !problems.length;
};

// Questions are saved on the device and the app starts with the saved set (or the set that came
// with the app) straight away. It only downloads new ones when "Update questions" is pressed.
let refreshing = false;
const status = (text) => { $('status').textContent = text; };
const countText = (pool) => `${pool.length.toLocaleString()} questions across ${new Set(pool.map((x) => x.topic)).size} topics`;

// "Update questions" first downloads the ready-made set that GitHub builds every week from Wikidata
// and Wikipedia, with the same code and checks as below (seconds). Only if that can't be reached does
// the game build its questions from Wikidata itself, which takes much longer.
const validSet = (d) => !!d && Array.isArray(d.pool) && d.pool.length >= 1000;
async function downloadPrepared() {
  const url = typeof QUESTIONS_URL === 'string' ? QUESTIONS_URL : '';
  if (!url) return null;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 90000);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    const d = r.ok ? await r.json() : null;
    return validSet(d) ? d : null;
  } catch (e) { console.warn('Could not download the ready-made questions', e); return null; }
  finally { clearTimeout(timer); }
}
// The set packed into the app when it was built, loaded only when needed.
let bundled;
function loadBundled() {
  if (bundled !== undefined) return Promise.resolve(bundled);
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'bundled-questions.js';
    s.onload = () => { bundled = validSet(window.BUNDLED_QUESTIONS) ? window.BUNDLED_QUESTIONS : null; window.BUNDLED_QUESTIONS = null; resolve(bundled); };
    s.onerror = () => { bundled = null; resolve(null); };
    document.head.appendChild(s);
  });
}
// Saves a set for offline play; if the device can't hold it all, saves a large sample.
function save(pool, date, time) {
  const entry = { date, time, pool };
  if (!store.set('pool', entry)) store.set('pool', { ...entry, pool: shuffle(pool).slice(0, 3000) });
}

async function refresh(update) {
  if (refreshing) return;
  const cached = store.get('pool');
  const saved = cached && Array.isArray(cached.pool) ? cached.pool : [];
  if (saved.length) live = saved;
  const pack = await loadBundled();
  // The set that came with the app is used when nothing newer has been saved (a fresh install, or
  // after installing a newer version of the app).
  const packNewer = pack && (!saved.length || Date.parse(pack.built) > (cached.time || 0));
  if (!update) {
    if (packNewer) { live = pack.pool; status(`Ready: ${countText(live)}, built ${pack.date}`); return; }
    status(saved.length ? `Ready: ${countText(saved)}, last updated ${cached.date}`
                        : 'No questions yet. Press "Update questions" to download them (needs internet).');
    return;
  }

  refreshing = true;
  $('update').disabled = $('clear').disabled = true;
  const base = packNewer ? pack.pool : saved;
  status('Downloading the newest questions…');
  const prepared = await downloadPrepared();
  if (prepared) {
    live = prepared.pool;
    save(live, prepared.date, Date.parse(prepared.built) || Date.now());
    refreshing = false;
    $('update').disabled = $('clear').disabled = false;
    status(`Updated: ${countText(live)}, built ${prepared.date}`);
    return;
  }

  status('Building questions from Wikidata… this takes a while; you can start playing');
  // Questions from topics that haven't refreshed yet (or that fail) stay in play.
  const keepOld = (finished) => base.filter((x) => !finished.has(x.topic));
  const res = await loadLiveQuestions((done, total, sofar, finished, stage) => {
    live = [...sofar, ...keepOld(finished)];
    status(stage === 'views' ? `Checking how well known each subject is… ${done} of ${total}`
                             : `Building questions from Wikidata… ${done} of ${total} topics`);
  });
  refreshing = false;
  $('update').disabled = $('clear').disabled = false;
  if (res.loaded) {
    live = [...res.pool, ...keepOld(res.finished)];
    const now = new Date();
    save(live, now.toLocaleDateString(), now.getTime());
    status(`Updated ${now.toLocaleDateString()} from Wikidata: ${countText(live)}`);
  } else if (base.length) {
    live = base;
    status(`Couldn't reach the internet. Still using ${countText(base)}`);
  } else {
    status("Couldn't reach the internet. Check the connection, then press \"Update questions\" again.");
  }
}

// 15 questions climbing from difficulty 1 to 10; recently seen ones are avoided.
// Answer choices always start with a capital letter ("association football" -> "Association football"),
// except names that deliberately start lowercase with a capital next, like "iPhone" or "eBay".
const capitalize = (s) => {
  s = String(s);
  const first = s.charAt(0), second = s.charAt(1);
  if (first !== first.toLowerCase() || first === first.toUpperCase()) return s; // already capital, or not a letter
  if (second && second !== second.toLowerCase()) return s; // iPhone, eBay
  return first.toUpperCase() + s.slice(1);
};

const RECENT_SUBJECTS = Ladder.RECENT_MEMORY || 240;
function pickGame() {
  return Ladder.pick((live || []).filter(passes), [], store.get('seen') || [], store.get('seenSubjects') || [])
    .map((x) => ({ ...x, a: capitalize(x.a), w: x.w.map(capitalize) }));
}

function show(screen) {
  ['title', 'play', 'end'].forEach((s) => { $(s).hidden = s !== screen; });
}

// "Clear questions" deletes the saved questions and the record of which ones were already asked, so
// the next "Update questions" starts fresh. Best scores and settings are kept. "Cancel" is the
// button in focus, so a stray press on the remote changes nothing.
const QUESTION_KEYS = ['pool', 'seen', 'seenSubjects'];
function clearQuestions() {
  if (refreshing) { ask('Questions are downloading. Please wait until the update finishes.', [['OK', null]]); return; }
  const cached = store.get('pool'), count = cached && Array.isArray(cached.pool) ? cached.pool.length : 0;
  if (!count) { ask('There are no downloaded questions to clear.', [['OK', null]]); return; }
  ask(`Clear all ${count.toLocaleString()} downloaded questions, and the list of ones you've already seen? Your best scores and settings are kept.`,
    [['Clear questions', async () => {
      QUESTION_KEYS.forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } });
      const pack = await loadBundled();
      live = pack ? pack.pool : null;
      status(pack ? `Questions cleared. Using the ${countText(live)} that came with the app (built ${pack.date}); press "Update questions" for the newest set.`
                  : 'Questions cleared. Press "Update questions" to download a fresh set (needs internet).');
      $('update').focus();
    }], ['Cancel', null]]);
}

function start(newMode) {
  if (newMode) { mode = newMode; store.set('mode', mode); }
  busy = false; closeDialog(); stopTimer();
  // All questions come from Wikidata, so there must be enough downloaded for a full climb.
  const questions = pickGame();
  if (questions.length < 15) {
    show('title');
    ask(refreshing ? 'Questions are still downloading. Please try again in a moment.'
                   : 'There aren\'t enough questions yet. Press "Update questions" to download them (needs internet).',
        [['OK', null]]);
    return;
  }
  Sound.start();
  state = { questions, level: 0, lifelines: { half: true, crowd: true, phone: true }, timed: mode === 'timed' };
  $('timer').hidden = !state.timed;
  show('play');
  render();
}

// ---- Countdown timer (timed mode) ----
// It runs while the question is on screen, including the "final answer?" prompt,
// stops when an answer is locked in, and pauses while a crowd vote or call is happening.
let clock = null;
function startTimer() {
  stopTimer();
  if (!state.timed) return;
  const game = state, level = state.level, limit = TIME_LIMIT(level);
  clock = { limit, left: limit, hold: false, last: performance.now(), lastSec: limit };
  drawTimer();
  clock.iv = setInterval(() => {
    if (!clock || state !== game || state.level !== level) return stopTimer();
    const t = performance.now(), dt = (t - clock.last) / 1000;
    clock.last = t;
    if (clock.hold || clock.away) return;
    clock.left = Math.max(0, clock.left - dt);
    const sec = Math.ceil(clock.left);
    if (sec !== clock.lastSec) { clock.lastSec = sec; if (sec <= 10 && sec > 0) Sound.tick(sec <= 5); }
    drawTimer();
    if (clock.left <= 0) { stopTimer(); timeUp(); }
  }, 100);
}
function stopTimer() { if (clock) clearInterval(clock.iv); clock = null; }
function holdTimer(on) { if (clock) clock.hold = on; }
function drawTimer() {
  const sec = Math.ceil(clock.left);
  $('timerText').textContent = sec;
  $('timerRing').style.strokeDashoffset = RING * (1 - clock.left / clock.limit);
  $('timer').className = sec <= 5 ? 'urgent' : sec <= 10 ? 'low' : '';
}
function timeUp() {
  if (busy) return;
  busy = true;
  closeDialog();
  const q = state.questions[state.level], game = state;
  $('timerText').textContent = '0';
  $('timer').className = 'out';
  Sound.timeUp();
  [0, 1, 2, 3].forEach((i) => { $('a' + i).disabled = true; });
  setTimeout(() => {
    if (state !== game) return;
    $('a' + state.options.indexOf(q.a)).classList.add('right');
    $('source').textContent = 'Source: ' + q.src;
    setTimeout(() => {
      if (state !== game) return;
      busy = false;
      const safe = SAFE.filter((s) => s < state.level).pop();
      finish("Time's up!", safe === undefined ? 0 : PRIZES[safe], `The answer was: ${q.a}`);
    }, 2600);
  }, 1200);
}

function render() {
  const q = state.questions[state.level];
  state.options = shuffle([q.a, ...q.w]);
  state.hidden = [];
  const seen = store.get('seen') || [];
  store.set('seen', [...seen, q.q].slice(-2000));
  // Subjects and answers of about the last 6 games, so the next games favor other people, things and answers.
  store.set('seenSubjects', [...(store.get('seenSubjects') || []), ...Ladder.rememberOf(q)].slice(-RECENT_SUBJECTS));
  Sound.question(state.level);
  $('level').textContent = `Question ${state.level + 1} of 15 · for ${PRIZES[state.level].toLocaleString()} points`;
  $('question').textContent = q.q;
  $('source').textContent = '';
  state.options.forEach((text, i) => {
    const b = $('a' + i);
    b.className = 'answer';
    b.disabled = false;
    b.innerHTML = '<b></b><span></span>';
    b.firstChild.textContent = LETTERS[i];
    b.lastChild.textContent = text;
  });
  for (const k in state.lifelines) $(k).disabled = !state.lifelines[k];
  $('ladder').innerHTML = PRIZES.map((p, i) =>
    `<li class="${i === state.level ? 'now' : i < state.level ? 'done' : ''} ${SAFE.includes(i) || i === 14 ? 'safe' : ''}"><span>${i + 1}</span>${p.toLocaleString()}</li>`
  ).reverse().join('');
  $('a0').focus();
  startTimer();
}

let dialogReturn = null;
function ask(text, buttons) {
  if (!dialog) dialogReturn = document.activeElement;
  dialog = buttons;
  $('dialogText').textContent = text;
  const row = $('dialogButtons');
  row.innerHTML = '';
  buttons.forEach(([label, fn]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { closeDialog(); if (fn) fn(); };
    row.appendChild(b);
  });
  $('dialog').hidden = false;
  row.lastChild.focus();
}
function closeDialog() {
  if (!dialog) return;
  dialog = null;
  holdTimer(false);
  $('dialog').hidden = true;
  if (state && !$('play').hidden) $('a0').focus();
  else if (dialogReturn && !dialogReturn.closest('[hidden]')) dialogReturn.focus();
}

function choose(i) {
  if (busy || $('a' + i).disabled) return;
  Sound.select();
  ask(`${LETTERS[i]}: ${state.options[i]}. Is that your final answer?`, [['Yes, lock it in', () => lock(i)], ['Not yet', null]]);
}

function lock(i) {
  if (busy) return;
  busy = true;
  stopTimer();
  const q = state.questions[state.level], game = state;
  $('a' + i).classList.add('locked');
  Sound.lock(state.level);
  setTimeout(() => {
    if (state !== game) return;
    const right = state.options.indexOf(q.a);
    $('a' + right).classList.add('right');
    const ok = i === right;
    if (ok) Sound.right(state.level); else Sound.wrong(state.level);
    if (!ok) $('a' + i).classList.add('wrong');
    $('source').textContent = 'Source: ' + q.src;
    const milestone = ok && (SAFE.includes(state.level) || state.level === 14);
    const next = () => {
      if (state !== game) return;
      busy = false;
      if (!ok) {
        const safe = SAFE.filter((s) => s < state.level).pop();
        finish('Not this time', safe === undefined ? 0 : PRIZES[safe], `The answer was: ${q.a}`);
      } else if (state.level === 14) {
        finish("You're a Trivia Pro!", PRIZES[14], 'All 15 correct.');
      } else { state.level++; render(); }
    };
    setTimeout(() => {
      if (state !== game) return;
      if (milestone) celebrate(state.level, next); else next();
    }, milestone ? 1300 : 2600);
  }, 1500 + state.level * 150);
}

// Milestone spotlight: sweeping beams and the amount popping up in the middle.
function celebrate(level, done) {
  const top = level === 14;
  const el = $('spotlight');
  $('spotAmount').textContent = PRIZES[level].toLocaleString();
  $('spotNote').textContent = top ? "You're a Trivia Pro!" : 'Safe level reached';
  const sparks = $('sparks');
  sparks.innerHTML = '';
  for (let k = 0; k < (top ? 28 : 16); k++) {
    const s = document.createElement('i');
    const angle = Math.random() * Math.PI * 2, dist = 18 + Math.random() * 22;
    s.style.setProperty('--x', Math.cos(angle) * dist + 'vw');
    s.style.setProperty('--y', Math.sin(angle) * dist * 0.6 + 'vh');
    s.style.animationDelay = (0.35 + Math.random() * 0.4) + 's';
    sparks.appendChild(s);
  }
  el.className = top ? 'show top' : 'show';
  el.hidden = false;
  if (top) Sound.win(); else Sound.spotlight(level);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => { el.hidden = true; el.className = ''; done(); }, 450);
  }, top ? 3600 : 2600);
}

// Gold confetti for the win screen: keeps falling while the screen is up.
function makeConfetti() {
  const box = $('confetti');
  const golds = ['#ffd700', '#ffb238', '#f6e27a', '#e6a817', '#fff3b0', '#c9a227'];
  for (let k = 0; k < 90; k++) {
    const c = document.createElement('i');
    const size = 0.5 + Math.random() * 0.8;
    c.style.left = Math.random() * 100 + 'vw';
    c.style.width = size + 'vw';
    c.style.height = size * (Math.random() < 0.5 ? 0.45 : 1) + 'vw';
    c.style.background = golds[k % golds.length];
    if (Math.random() < 0.3) c.style.borderRadius = '50%';
    c.style.setProperty('--drift', (Math.random() * 16 - 8) + 'vw');
    c.style.setProperty('--spin', (360 + Math.random() * 720) * (Math.random() < 0.5 ? -1 : 1) + 'deg');
    c.style.animationDuration = 3.5 + Math.random() * 3.5 + 's';
    c.style.animationDelay = -Math.random() * 6 + 's';
    box.appendChild(c);
  }
}

function finish(heading, points, detail) {
  busy = false;
  stopTimer();
  const key = state && state.timed ? 'best-timed' : 'best';
  const best = Math.max(points, store.get(key) || 0);
  store.set(key, best);
  $('endTitle').textContent = heading;
  $('endPoints').textContent = points.toLocaleString() + ' points';
  $('endDetail').textContent = `${detail}  Best so far (${state && state.timed ? 'timed' : 'not timed'}): ${best.toLocaleString()}`;
  const won = points === PRIZES[14];
  $('end').classList.toggle('won', won);
  $('confetti').innerHTML = '';
  if (won) makeConfetti();
  show('end');
  Sound.title();
  $('again').focus();
}

function use(name) {
  if (busy || !state.lifelines[name]) return;
  state.lifelines[name] = false;
  $(name).disabled = true;
  const right = state.options.indexOf(state.questions[state.level].a);
  const open = [0, 1, 2, 3].filter((i) => !state.hidden.includes(i));
  const wrong = shuffle(open.filter((i) => i !== right));
  if (name === 'half') {
    Sound.half();
    state.hidden = wrong.slice(0, 2);
    state.hidden.forEach((i) => { $('a' + i).disabled = true; $('a' + i).classList.add('gone'); });
    $('a' + right).focus();
    $('a' + open.filter((i) => !state.hidden.includes(i))[0]).focus();
    return;
  }
  // The crowd and friend are simulated and get less reliable at higher levels.
  const skill = 0.9 - state.level * 0.035;
  const guess = Math.random() < skill ? right : wrong[0];
  busy = true;
  holdTimer(true); // the clock pauses until the lifeline's result is closed
  const game = state;
  const reveal = (fn) => setTimeout(() => { if (state !== game) return; busy = false; fn(); }, 1800);
  if (name === 'phone') {
    Sound.phone();
    const q = state.questions[state.level];
    const said = Pal.advise(q.d || 5, open, right, (i) => `${LETTERS[i]}, ${state.options[i]}`);
    reveal(() => ask(`Isaiah J. Milo: "${said.text}"`, [['Thanks', null]]));
  } else {
    const weights = open.map((i) => (i === guess ? 3 + skill * 3 : 0.4 + Math.random()));
    const sum = weights.reduce((a, b) => a + b, 0);
    const pct = weights.map((w) => Math.floor((w / sum) * 100));
    pct[0] += 100 - pct.reduce((a, b) => a + b, 0);
    Sound.crowd();
    reveal(() => ask('Crowd vote:   ' + open.map((i, k) => `${LETTERS[i]} ${pct[k]}%`).join('     '), [['Back to the question', null]]));
  }
}

function walk() {
  if (busy) return;
  const points = state.level ? PRIZES[state.level - 1] : 0;
  ask(`Walk away with ${points.toLocaleString()} points?`, [['Yes, walk away', () => { Sound.walk(); finish('You walked away', points, `The answer was: ${state.questions[state.level].a}`); }], ['Keep playing', null]]);
}

// Remote control: move to the nearest button in the arrow's direction.
function move(dir) {
  const scope = dialog ? $('dialog') : document.querySelector('section:not([hidden])');
  const items = [...scope.querySelectorAll('button:not(:disabled)')];
  const cur = document.activeElement;
  if (!items.includes(cur)) { if (items[0]) items[0].focus(); return; }
  const c = cur.getBoundingClientRect(), cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  let best = null, score = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect(), dx = r.x + r.width / 2 - cx, dy = r.y + r.height / 2 - cy;
    const along = { ArrowLeft: -dx, ArrowRight: dx, ArrowUp: -dy, ArrowDown: dy }[dir];
    if (along <= 5) continue;
    const s = along + 2 * Math.abs(dir === 'ArrowLeft' || dir === 'ArrowRight' ? dy : dx);
    if (s < score) { score = s; best = el; }
  }
  if (best) { best.focus(); Sound.move(); }
}

// Returns false when the app should close.
// ---- Exit and background handling (the Android wrapper calls these) ----
function exitGame() {
  ask('Exit Who Wants to Be a Trivia Pro?', [['Exit', () => {
    stopTimer();
    Sound.stopAll();
    if (window.AndroidApp) window.AndroidApp.exit();
    else status('Exit closes the app on the TV box. In a browser, just close the tab.');
  }], ['Stay', null]]);
}
window.onAppHidden = () => {
  if (clock) clock.away = true;
  Sound.pause();
};
window.onAppShown = () => {
  if (clock) { clock.away = false; clock.last = performance.now(); }
  Sound.resume();
};

window.onBack = () => {
  if (dialog) { closeDialog(); return true; }
  if (!$('play').hidden) { if (!busy) ask('Leave this game?', [['Leave', () => { stopTimer(); state = null; show('title'); Sound.title(); modeButton().focus(); }], ['Stay', null]]); return true; }
  if (!$('end').hidden) { show('title'); modeButton().focus(); return true; }
  exitGame(); // on the title screen, Back asks before exiting
  return true;
};

document.addEventListener('keydown', (e) => {
  if (e.key.startsWith('Arrow')) { e.preventDefault(); move(e.key); }
  else if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); window.onBack(); }
  else if (e.repeat) e.preventDefault();
});

[0, 1, 2, 3].forEach((i) => { $('a' + i).onclick = () => choose(i); });
['half', 'crowd', 'phone'].forEach((k) => { $(k).onclick = () => use(k); });
$('walk').onclick = walk;
$('startTimed').onclick = () => start('timed');
$('startFree').onclick = () => start('free');
$('menu').onclick = () => { show('title'); modeButton().focus(); };
const soundLabel = () => { $('sound').textContent = 'Sound: ' + (Sound.on ? 'On' : 'Off'); };
$('sound').onclick = () => { Sound.toggle(); soundLabel(); };
$('update').onclick = () => refresh(true);
$('clear').onclick = clearQuestions;
$('exit').onclick = exitGame;
$('exit2').onclick = exitGame;
soundLabel();
['keydown', 'pointerdown'].forEach((ev) => document.addEventListener(ev, () => Sound.unlock(), true));
Sound.title();
$('again').onclick = () => start(mode);
modeButton().focus();
refresh();

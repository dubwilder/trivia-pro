// Build-time checks. Fails (exit code 1) if anything below is wrong.
// All questions come from Wikidata when "Update questions" is pressed, so this checks the code
// that turns Wikidata facts into questions, and how games are put together.
// Run: node tools/check-questions.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assets = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const Quality = require(path.join(assets, 'quality.js'));
const Ladder = require(path.join(assets, 'ladder.js'));
const Pal = require(path.join(assets, 'lifelines.js'));
const Q = { console };
vm.createContext(Q);
vm.runInContext(fs.readFileSync(path.join(assets, 'questions.js'), 'utf8') +
  '\nthis.TOPICS = TOPICS; this.SPECIAL = SPECIAL; this.buildTopic = buildTopic; this.topicQuery = topicQuery;', Q);

const errors = [];
const fail = (msg) => errors.push(msg);
const parse = (line) => { const [d, q, a, ...w] = line.split('|'); return { d: Number(d), q, a, w }; };

// 1. The giveaway checker must catch known giveaways and pass fair questions.
[
  ['5|How many continents are there in the seven-continent model?|7|5|6|8', false],
  ['5|What is the capital of Mexico?|Mexico City|Guadalajara|Monterrey|Puebla', false],
  ['5|What language is spoken in Portugal?|Portuguese|Spanish|French|Italian', false],
  ['5|In which city are Chicago Bulls based?|Chicago|Boston|Denver|Miami', false],
  ['0|What is the capital of France?|Paris|Lyon|Rome|Madrid', false],
  ['5|What is the capital of France?|Paris|Lyon|Rome|Madrid', true],
  ['5|In which city are Utah Jazz based?|Salt Lake City|Denver|Phoenix|Portland', true],
  ['5|Which company made the Model T?|Ford Motor Company|Boeing|Sony|Apple Inc.', true]
].forEach(([line, shouldPass]) => {
  if ((Quality.check(parse(line)).length === 0) !== shouldPass) fail('Checker self-test failed on: ' + line);
});

// 2. Every Wikidata topic must have a well-formed query and turn sample facts into valid questions.
const W = 'http://www.wikidata.org/entity/';
const uri = (v) => W + v;
const word = (n, s) => { let w = ''; n += s * 1000; do { w = String.fromCharCode(98 + (n % 20)) + w; n = Math.floor(n / 20); } while (n); return w[0].toUpperCase() + w.slice(1) + 'o'; };
function sampleRows(query, seed) {
  if (query.includes('MIN(YEAR')) return Array.from({ length: 60 }, (_, i) => ({ item: uri('F' + i), itemLabel: word(i, seed), year: String(1950 + i), n: String(200 - i) }));
  if (query.includes('P246')) return Array.from({ length: 92 }, (_, i) => ({ item: uri('E' + i), itemLabel: word(i, seed), val: 'S' + word(i, seed + 1), num: String(i + 1) }));
  if (query.includes('P166')) return Array.from({ length: 60 }, (_, i) => ({ item: uri('N' + i), itemLabel: word(i, seed), prize: uri(['Q37922', 'Q35637', 'Q38104', 'Q44585'][i % 4]), year: String(1990 + i) }));
  if (query.includes('?year >= 1980')) {
    // 150 songs/albums spread over 1980-2009, 50 artists
    return Array.from({ length: 150 }, (_, i) => ({ item: uri('Mu' + i), itemLabel: word(i, seed), cls: uri(i % 3 ? 'Q7366' : 'Q482994'), val: uri('Ar' + (i % 50)), valLabel: word(i % 50, seed + 1), year: String(1980 + (i % 30)), n: String(300 - i) }));
  }
  if (query.includes('?actor')) {
    // 60 films, 90 actors; each film has 4 stars spread across the actor list
    const rows = [];
    for (let f = 0; f < 60; f++) for (let s = 0; s < 4; s++) { const a = (f * 7 + s * 13) % 90; rows.push({ item: uri('M' + f), itemLabel: word(f, seed), n: String(300 - f), actor: uri('Ac' + a), actorLabel: word(a, seed + 1), an: String(200 - a) }); }
    return rows;
  }
  if (query.includes('pq:P1545')) return Array.from({ length: 46 }, (_, i) => ({ item: uri('P' + i), itemLabel: word(i, seed), ord: String(i + 1) }));
  if (query.includes('P171+')) return Array.from({ length: 80 }, (_, i) => ({ item: uri('A' + i), itemLabel: word(i, seed).toLowerCase(), taxon: 'Genus species' + i, cls: uri(['Q5113', 'Q7377', 'Q10908', 'Q127282', 'Q10811'][i % 5]), n: String(300 - i) }));
  return Array.from({ length: 120 }, (_, i) => ({ item: uri('I' + seed + '_' + i), itemLabel: word(i, seed), val: uri('V' + (i % 30)),
    valLabel: query.includes('P397') ? ['Jupiter', 'Saturn', 'Uranus', 'Neptune'][i % 4] : word(i % 30, seed + 500), n: String(400 - i) }));
}
const pool = [];
const jobs = [...Q.TOPICS.map((t) => [t.id, Q.topicQuery(t), (rows, out) => Q.buildTopic(t, rows, out)]),
              ...Q.SPECIAL.map((s) => [s.id, s.query, (rows, out) => s.build(rows, out), s.topics])];
jobs.forEach(([id, query, build, topics], k) => {
  const balanced = (query.match(/{/g) || []).length === (query.match(/}/g) || []).length && (query.match(/\(/g) || []).length === (query.match(/\)/g) || []).length;
  if (!balanced) fail(`Topic "${id}": query has unbalanced brackets.`);
  const out = [];
  try { build(sampleRows(query, 10 + k), out); } catch (e) { fail(`Topic "${id}" crashed building questions: ${e.message}`); return; }
  const made = out.filter(Boolean);
  const okQs = made.filter((x) => Quality.check(x).length === 0);
  if (!okQs.length) fail(`Topic "${id}" produced no valid questions.`);
  const allowed = topics || [id];
  if (made.some((x) => !allowed.includes(x.topic))) fail(`Topic "${id}" labels some questions with the wrong topic.`);
  allowed.forEach((t) => { if (!okQs.some((x) => x.topic === t)) fail(`Topic "${t}" produced no valid questions.`); });
  pool.push(...okQs);
});

// 3. Games must have 15 questions, never get easier, start easy, end hard, never repeat a
//    question or answer, and use at most 2 questions from any one topic.
function checkGames(label, live, runs) {
  for (let r = 0; r < runs; r++) {
    const game = Ladder.pick(live, [], []);
    const ds = game.map((x) => x.d);
    const why = game.length !== Ladder.LEVELS ? `only ${game.length} questions`
      : ds.some((d, i) => i && d < ds[i - 1]) ? 'a question was easier than the one before it'
      : ds[0] > 2 ? 'first question too hard'
      : ds[14] < 9 ? 'last question too easy'
      : new Set(game.map((x) => x.q)).size !== game.length ? 'repeated question'
      : new Set(game.map((x) => x.a)).size !== game.length ? 'repeated answer'
      : Object.values(game.reduce((m, x) => ((m[x.topic] = (m[x.topic] || 0) + 1), m), {})).some((n) => n > 2) ? 'more than 2 questions from one topic' : null;
    if (why) { fail(`${label} game failed: ${why}. Difficulties: ${ds.join(', ')}`); return; }
  }
}
checkGames('Sample Wikidata', pool, 1000);

// 4. Question 1 must draw on a variety of topics.
{
  const firstTopics = {}, runs = 2000;
  for (let r = 0; r < runs; r++) { const t = Ladder.pick(pool, [], [])[0].topic; firstTopics[t] = (firstTopics[t] || 0) + 1; }
  const top = Math.max(...Object.values(firstTopics)) / runs;
  if (Object.keys(firstTopics).length < 3) fail(`Question 1 only ever comes from ${Object.keys(firstTopics).join(', ')}.`);
  if (top > 0.4) fail(`Question 1 is too often from one topic (${Math.round(top * 100)}%).`);
  console.log('Question 1 topics in 2,000 games: ' + Object.entries(firstTopics).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${Math.round((100 * n) / runs)}%`).join(', '));
}

// 5. With a typical download, many games in a row must go without repeating a question.
const MIN_FRESH_GAMES = 15;
{
  let seenList = [], firstRepeat = null;
  for (let g = 1; g <= 40 && !firstRepeat; g++) {
    const game = Ladder.pick(pool, [], seenList);
    if (game.some((x) => seenList.includes(x.q))) firstRepeat = g;
    seenList = [...seenList, ...game.map((x) => x.q)];
  }
  if (firstRepeat && firstRepeat <= MIN_FRESH_GAMES) fail(`A question repeats in game ${firstRepeat} (need ${MIN_FRESH_GAMES} games with no repeats).`);
  else console.log(`${firstRepeat ? firstRepeat - 1 : '40+'} games in a row with no repeated question.`);
}

// 6. Difficulty calibration on a realistic simulated download (see tools/difficulty-report.js):
//    every level must have plenty of questions from several topics, subjects must get less famous
//    as the level rises, and real games must start with household names and end with expert ones.
{
  const { simulate, report } = require('./difficulty-report.js');
  const sim = simulate();
  const med = (a) => { const s = a.filter((x) => x).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  let prev = Infinity;
  for (let d = 1; d <= 10; d++) {
    const at = sim.filter((x) => x.d === d), topics = new Set(at.map((x) => x.topic)).size;
    if (at.length < 50) fail(`Difficulty ${d} has only ${at.length} questions in a typical download.`);
    if (topics < (d === 10 ? 4 : 6)) fail(`Difficulty ${d} draws on only ${topics} topics.`);
    const m = med(at.map((x) => x.fame));
    if (m !== null && m > prev + 3) fail(`Subjects at difficulty ${d} are more famous (median ${m} editions) than at difficulty ${d - 1} (${prev}).`);
    if (m !== null) prev = m;
  }
  const first = [], last = [];
  for (let g = 0; g < 500; g++) { const game = Ladder.pick(sim, [], []); if (game[0].fame) first.push(game[0].fame); if (game[14].fame) last.push(game[14].fame); }
  if (med(first) < 170) fail(`Question 1 subjects aren't well known enough (median ${med(first)} editions).`);
  if (med(last) > 60) fail(`Question 15 subjects are too well known (median ${med(last)} editions).`);
  console.log(`Typical subject fame: question 1 ${med(first)} editions, question 15 ${med(last)} editions.`);
  if (process.argv.includes('--report')) console.log(report(sim));
}

// 7. Isaiah J. Milo's tone must be a fair hint: confident answers mostly right, guesses often wrong.
{
  const stats = {};
  for (let k = 0; k < 40000; k++) {
    const d = 1 + (k % 10), right = k % 4;
    const said = Pal.advise(d, [0, 1, 2, 3], right, (i) => 'Choice ' + i);
    if (!said.text.includes('Choice ' + said.guess)) fail('Isaiah names no answer in: ' + said.text);
    const s = (stats[said.level] = stats[said.level] || { n: 0, right: 0 });
    s.n++; if (said.guess === right) s.right++;
  }
  const acc = (lvl) => stats[lvl].right / stats[lvl].n;
  const near = (lvl, target) => { if (Math.abs(acc(lvl) - target) > 0.03) fail(`Isaiah sounding "${lvl}" is right ${Math.round(acc(lvl) * 100)}% of the time; it should be about ${target * 100}%.`); };
  near('sure', 0.85);
  near('fairly', 0.74);
  if (acc('guessing') > 0.5) fail(`Isaiah says he's guessing but is right ${Math.round(acc('guessing') * 100)}% of the time.`);
  if (!(acc('sure') > acc('fairly') && acc('fairly') > acc('think') && acc('think') > acc('unsure'))) fail('Isaiah\'s confidence does not track how often he is right.');
  console.log('Isaiah is right when he sounds: ' + ['sure', 'fairly', 'think', 'unsure', 'guessing'].map((l) => `${l} ${Math.round(acc(l) * 100)}%`).join(', '));
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\nCheck FAILED: ${errors.length} problem(s).`);
  process.exit(1);
}
console.log(`Check passed: all ${jobs.length} Wikidata topics build valid questions (${pool.length} from sample data).`);
console.log(`Difficulty climb by question 1-15: ${Array.from({ length: Ladder.LEVELS }, (_, i) => Ladder.target(i)).join(', ')}`);
console.log('1,000 sample games all got harder from start to finish, with at most 2 questions per topic.');

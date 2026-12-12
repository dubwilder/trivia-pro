// Build-time question check. Fails (exit code 1) if any built-in question is
// malformed or gives away its answer, or if games don't get harder as you climb.
// Run: node tools/check-questions.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assets = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const Quality = require(path.join(assets, 'quality.js'));
const Ladder = require(path.join(assets, 'ladder.js'));
const sandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(assets, 'bank.js'), 'utf8') + '\nthis.BANK = BANK;', sandbox);

const errors = [];
const fail = (msg) => errors.push(msg);
const parse = (line) => { const [d, q, a, ...w] = line.split('|'); return { d: Number(d), q, a, w }; };

// 1. The checker itself must catch known giveaways and pass fair questions.
[
  ['5|How many continents are there in the seven-continent model?|7|5|6|8', false],
  ['5|What is the capital of Mexico?|Mexico City|Guadalajara|Monterrey|Puebla', false],
  ['5|What language is spoken in Portugal?|Portuguese|Spanish|French|Italian', false],
  ['5|Which team won the 3rd title?|3rd|1st|2nd|4th', false],
  ['0|What is the capital of France?|Paris|Lyon|Rome|Madrid', false],
  ['5|What is the capital of France?|Paris|Lyon|Rome|Madrid', true],
  ['5|What is the deepest known ocean trench?|Mariana Trench|Tonga Trench|Java Trench|Puerto Rico Trench', true],
  ['5|How many legs does a spider have?|8|6|10|12', true]
].forEach(([line, shouldPass]) => {
  if ((Quality.check(parse(line)).length === 0) !== shouldPass) fail('Checker self-test failed on: ' + line);
});

// 2. Every built-in question must pass, with no duplicates.
const bank = [];
const seen = new Set();
for (const line of sandbox.BANK) {
  const item = parse(line);
  const problems = Quality.check(item);
  if (seen.has(item.q)) problems.push('is a duplicate question');
  seen.add(item.q);
  if (problems.length) fail(`${item.q}\n    -> ${problems.join('; ')}`);
  else bank.push(item);
}

// 3. Enough built-in questions at every difficulty for the climb, plus spares for variety.
const needed = {};
for (let i = 0; i < Ladder.LEVELS; i++) needed[Ladder.target(i)] = (needed[Ladder.target(i)] || 0) + 1;
for (let d = 1; d <= Ladder.MAX_D; d++) {
  const have = bank.filter((x) => x.d === d).length;
  const want = (needed[d] || 0) + 2;
  if (have < want) fail(`Difficulty ${d} has ${have} built-in question(s); needs at least ${want}.`);
}

// 4. Simulate games, offline and mixed with live-style questions: each must have 15
//    questions, never get easier, start easy, end hard, and never repeat a question or answer.
function checkGames(label, live, runs) {
  for (let r = 0; r < runs; r++) {
    const game = Ladder.pick(live, bank, new Set());
    const ds = game.map((x) => x.d);
    const why = game.length !== Ladder.LEVELS ? `only ${game.length} questions`
      : ds.some((d, i) => i && d < ds[i - 1]) ? 'a question was easier than the one before it'
      : ds[0] > 2 ? 'first question too hard'
      : ds[14] < 9 ? 'last question too easy'
      : new Set(game.map((x) => x.q)).size !== game.length ? 'repeated question'
      : new Set(game.map((x) => x.a)).size !== game.length ? 'repeated answer'
      : Object.values(game.reduce((m, x) => (x.topic && (m[x.topic] = (m[x.topic] || 0) + 1), m), {})).some((n) => n > 2) ? 'more than 2 questions from one topic' : null;
    if (why) { fail(`${label} game failed: ${why}. Difficulties: ${ds.join(', ')}`); return; }
  }
}
checkGames('Offline', [], 2000);
const fakeLive = [];
for (let i = 0; i < 300; i++) fakeLive.push({ d: 1 + Math.floor(Math.random() * 10), topic: 'topic' + (i % 22), q: 'Live question ' + i, a: 'Answer ' + i, w: ['x', 'y', 'z'] });
checkGames('Live', fakeLive, 2000);
checkGames('Live, mostly easy questions', fakeLive.map((x) => ({ ...x, d: Math.min(x.d, 4) })), 500);

// 5. Question 1 must draw on a variety of topics, not just one or two live topics.
{
  // Live questions at the easiest level from only two topics (like capitals and continents),
  // plus everything else at higher levels: question 1 should still mix in built-in general knowledge.
  const easyLive = [];
  for (let i = 0; i < 400; i++) easyLive.push({ d: 1, topic: i % 2 ? 'capitals' : 'continents', q: 'Easy live ' + i, a: 'Easy answer ' + i, w: ['x', 'y', 'z'] });
  const firstTopics = {};
  const runs = 2000;
  for (let r = 0; r < runs; r++) {
    const t = Ladder.pick(easyLive.concat(fakeLive.filter((x) => x.d >= 2)), bank, [])[0].topic || 'built-in';
    firstTopics[t] = (firstTopics[t] || 0) + 1;
  }
  const top = Math.max(...Object.entries(firstTopics).filter(([t]) => t !== 'built-in').map(([, n]) => n)) / runs;
  const builtInShare = (firstTopics['built-in'] || 0) / runs;
  if (top > 0.4) fail(`Question 1 is too often from one live topic (${Math.round(top * 100)}%).`);
  if (builtInShare < 0.25) fail(`Question 1 rarely uses built-in general knowledge (${Math.round(builtInShare * 100)}%).`);
  console.log('Question 1 topics in 2,000 games: ' + Object.entries(firstTopics).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${Math.round((100 * n) / runs)}%`).join(', '));
}

// 6. Isaiah J. Milo's tone must be a fair hint: confident answers mostly right, guesses often wrong.
{
  const Pal = require(path.join(assets, 'lifelines.js'));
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

// 7. Playing offline (built-in questions only), consecutive games must not repeat a question.
const MIN_FRESH_GAMES = 8;
{
  let seenList = [], firstRepeat = null;
  for (let g = 1; g <= 30 && !firstRepeat; g++) {
    const game = Ladder.pick([], bank, seenList);
    if (game.some((x) => seenList.includes(x.q))) firstRepeat = g;
    seenList = [...seenList, ...game.map((x) => x.q)];
  }
  if (firstRepeat && firstRepeat <= MIN_FRESH_GAMES) fail(`Offline play repeats a question in game ${firstRepeat}; add built-in questions (need ${MIN_FRESH_GAMES} games with no repeats).`);
  else console.log(`Offline: ${firstRepeat ? firstRepeat - 1 : '30+'} games in a row with no repeated question.`);
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\nQuestion check FAILED: ${errors.length} problem(s). Fix them in app/src/main/assets/bank.js.`);
  process.exit(1);
}
const counts = Array.from({ length: Ladder.MAX_D }, (_, i) => bank.filter((x) => x.d === i + 1).length);
console.log(`Question check passed: ${bank.length} built-in questions, no giveaways.`);
console.log(`Questions per difficulty 1-10: ${counts.join(', ')}`);
console.log(`Difficulty climb by question 1-15: ${Array.from({ length: Ladder.LEVELS }, (_, i) => Ladder.target(i)).join(', ')}`);
console.log('4,500 simulated games all got harder from start to finish, with at most 2 questions per topic.');

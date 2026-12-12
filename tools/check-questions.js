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

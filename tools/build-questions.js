#!/usr/bin/env node
// Builds the full question set on GitHub (or any computer with Node 20+), using exactly the same
// code the game uses for "Update questions": the Wikidata queries, the giveaway and accuracy checks,
// and the English Wikipedia page views. The game then downloads the finished file in seconds instead
// of running about 75 Wikidata queries itself, which Wikidata throttles heavily in a browser.
//
//   node tools/build-questions.js --out questions.json [--previous old-questions.json]
//
// With --previous, topics whose queries fail this time keep last run's questions, as the game does.
// The run fails (exit code 1, nothing written) if too little loaded, so a bad run never replaces a
// good set.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const OUT = arg('--out') || 'questions.json';
const PREVIOUS = arg('--previous');
const ASSETS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
// At least this share of the queries must load, and at least this many questions must pass.
const MIN_LOADED = 0.85, MIN_QUESTIONS = 10000;

// Wikimedia asks programs to identify themselves with a way to reach the operator.
const repo = process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : 'local build';
const USER_AGENT = `WhoWantsToBeATriviaPro-QuestionBuilder/1.0 (${repo}; weekly question build)`;
const identified = (url, opts = {}) => fetch(url, { ...opts, headers: { ...(opts.headers || {}), 'User-Agent': USER_AGENT } });

const started = Date.now();
const elapsed = () => `${Math.round((Date.now() - started) / 1000)}s`;
const ctx = {
  console: { log: console.log, warn: (...a) => console.warn('  ' + a.map(String).join(' ').split('\n')[0]) },
  URLSearchParams, setTimeout, clearTimeout, AbortController, fetch: identified
};
vm.createContext(ctx);
vm.runInContext(['quality.js', 'questions.js'].map((f) => fs.readFileSync(path.join(ASSETS, f), 'utf8')).join('\n') +
  '\nthis.loadLiveQuestions = loadLiveQuestions; this.Quality = Quality;', ctx);

(async () => {
  let lastStage = '';
  const res = await ctx.loadLiveQuestions((done, total, sofar, finished, stage) => {
    const label = stage === 'views' ? 'page views' : 'queries';
    if (label !== lastStage || done === total || done % 10 === 0) console.log(`${elapsed()} ${label}: ${done} of ${total}`);
    lastStage = label;
  });
  let pool = res.pool;

  // Topics that failed this time keep last run's questions.
  let kept = 0;
  if (PREVIOUS && fs.existsSync(PREVIOUS)) {
    try {
      const old = JSON.parse(fs.readFileSync(PREVIOUS, 'utf8'));
      const keep = (old.pool || []).filter((q) => !res.finished.has(q.topic));
      kept = keep.length; pool = [...pool, ...keep];
    } catch (e) { console.warn('Could not read the previous questions: ' + e.message); }
  }

  // The same check the game applies before using a question.
  const good = pool.filter((q) => !ctx.Quality.check(q).length);
  const topics = new Set(good.map((q) => q.topic)).size;
  console.log(`${elapsed()} ${res.loaded} of ${res.total} queries loaded; ${good.length} questions in ${topics} topics` +
    (kept ? ` (${kept} kept from the previous set for topics that failed)` : '') + `; ${pool.length - good.length} dropped by the quality check`);

  if (res.loaded < res.total * MIN_LOADED || good.length < MIN_QUESTIONS) {
    console.error(`Not publishing: needs at least ${Math.ceil(res.total * MIN_LOADED)} queries and ${MIN_QUESTIONS} questions.`);
    process.exit(1);
  }
  const now = new Date();
  const entry = { version: 1, built: now.toISOString(), date: now.toLocaleDateString('en-US', { timeZone: 'America/New_York' }),
    loaded: res.loaded, total: res.total, count: good.length, pool: good };
  fs.writeFileSync(OUT, JSON.stringify(entry));
  console.log(`${elapsed()} wrote ${OUT} (${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB)`);
})().catch((e) => { console.error(e); process.exit(1); });

// Live questions built from Wikidata (the structured-data sister project of Wikipedia).
// Each topic is one entry in TOPICS (or SPECIAL); to add a topic, add an entry.
const ENDPOINT = 'https://query.wikidata.org/sparql?format=json&query=';
const LABELS = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }';
const NOBEL_FIELDS = { Q37922: 'Literature', Q35637: 'Peace', Q38104: 'Physics', Q44585: 'Chemistry' };
const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const good = (s) => !!s && !/^Q\d+$/.test(s);
const qid = (uri) => uri.split('/').pop();
const clamp = (x) => Math.max(1, Math.min(10, Math.round(x)));
// Wrong answers come from nearby entries, so obscure questions get obscure (harder) choices.
const near = (list, i, span) => list.slice(Math.max(0, i - span), i + span + 1);

async function sparql(query) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(ENDPOINT + encodeURIComponent(query), { signal: ctl.signal, headers: { Accept: 'application/sparql-results+json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    return data.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
  } finally { clearTimeout(timer); }
}

// Keep only subjects with exactly one answer, so no question has two right choices.
// Sorted from most famous (most Wikipedia language editions) to least.
function single(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!good(r.itemLabel) || !good(r.valLabel)) continue;
    const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, answers: new Set(), n: +r.n || 0 };
    e.answers.add(r.valLabel);
    map.set(r.item, e);
  }
  const list = [...map.values()].filter((e) => e.answers.size === 1).map((e) => ({ ...e, answer: [...e.answers][0] }));
  // Drop repeated names (e.g. two films with one title) because they are ambiguous.
  const count = {};
  list.forEach((e) => { count[e.name] = (count[e.name] || 0) + 1; });
  return list.filter((e) => count[e.name] === 1).sort((a, b) => b.n - a.n);
}

// pools: lists of possible wrong answers, tried in order until one gives 3 choices.
function make(q, a, pools, id, d, topic) {
  for (const pool of pools) {
    const wrong = shuffle([...new Set(pool)].filter((x) => x !== a)).slice(0, 3);
    if (wrong.length === 3) return { q, a, w: wrong, d: clamp(d), topic, src: 'Wikidata ' + id };
  }
  return null;
}

// Simple "subject -> one fact" topics. Difficulty runs from base (most famous subject)
// to base + span (least famous), based on how many Wikipedia editions cover the subject.
const COUNTRY = { classes: ['Q3624078'], min: 0, extra: 'FILTER NOT EXISTS { ?item wdt:P576 ?end }' };
const TOPICS = [
  { id: 'capitals', ...COUNTRY, prop: 'P36', q: (n) => `What is the capital of ${n}?`, base: 1, span: 9, skip: (e) => e.answer.includes(e.name) },
  { id: 'currencies', ...COUNTRY, prop: 'P38', q: (n) => `What is the official currency of ${n}?`, base: 3, span: 6 },
  { id: 'continents', ...COUNTRY, prop: 'P30', q: (n) => `On which continent is ${n}?`, base: 1, span: 6 },
  { id: 'languages', ...COUNTRY, prop: 'P37', q: (n) => `What is the official language of ${n}?`, base: 3, span: 6 },
  { id: 'landmarks', classes: ['Q570116', 'Q4989906', 'Q12518', 'Q16560', 'Q1081138'], prop: 'P17', min: 40, q: (n) => `In which country is ${n}?`, base: 1, span: 8 },
  { id: 'mountains', classes: ['Q8502'], prop: 'P17', min: 35, q: (n) => `In which country is ${n}?`, base: 5, span: 5 },
  { id: 'paintings', classes: ['Q3305213'], prop: 'P170', min: 25, q: (n) => `Who painted "${n}"?`, base: 4, span: 6 },
  { id: 'classical', classes: ['Q105543609', 'Q2188189'], prop: 'P86', min: 25, q: (n) => `Who composed "${n}"?`, base: 5, span: 5 },
  { id: 'albums', classes: ['Q482994'], prop: 'P175', min: 35, q: (n) => `Which artist released the album "${n}"?`, base: 4, span: 6 },
  { id: 'songs', classes: ['Q7366', 'Q134556'], prop: 'P175', min: 40, q: (n) => `Which artist recorded the song "${n}"?`, base: 3, span: 6 },
  { id: 'tv', classes: ['Q5398426'], prop: 'P170', min: 50, q: (n) => `Who created the TV series "${n}"?`, base: 4, span: 6 },
  { id: 'videogames', classes: ['Q7889'], prop: 'P178', min: 40, q: (n) => `Which company developed the video game "${n}"?`, base: 4, span: 6 },
  { id: 'moons', classes: ['Q2537'], prop: 'P397', min: 15, q: (n) => `Which planet does the moon ${n} orbit?`, base: 4, span: 6, only: (a) => PLANETS.includes(a), skip: (e) => e.name === 'Moon' },
  { id: 'olympics', classes: ['Q159821', 'Q82414'], prop: 'P276', min: 0, q: (n) => `Which city hosted the ${n}?`, base: 3, span: 7 },
  { id: 'architecture', prop: 'P84', min: 40, q: (n) => `Who was the architect of ${n}?`, base: 6, span: 4 },
  { id: 'founders', prop: 'P112', min: 80, extra: '?val wdt:P31 wd:Q5.', q: (n) => `Who founded ${n}?`, base: 3, span: 7 },
  { id: 'films', classes: ['Q11424'], prop: 'P57', min: 90, q: (n) => `Who directed the film "${n}"?`, base: 4, span: 6 },
  { id: 'books', classes: ['Q7725634'], prop: 'P50', min: 50, q: (n) => `Who wrote "${n}"?`, base: 4, span: 6 },
  { id: 'food', classes: ['Q746549'], prop: 'P495', min: 25, q: (n) => `Which country does the dish ${n} come from?`, base: 1, span: 8 }
];

function topicQuery(t) {
  const cls = t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item wdt:P31 ?cls.` : '';
  return `SELECT ?item ?itemLabel ?val ?valLabel ?n WHERE { ?item wdt:${t.prop} ?val. ${cls} ` +
    `?item wikibase:sitelinks ?n. FILTER(?n >= ${t.min}) ${t.extra || ''} ${LABELS} }`;
}

function buildTopic(t, rows, out) {
  let list = single(rows);
  if (t.skip) list = list.filter((e) => !t.skip(e));
  if (t.only) list = list.filter((e) => t.only(e.answer));
  const all = list.map((e) => e.answer);
  list.forEach((e, i) => out.push(make(t.q(e.name), e.answer, [near(list, i, 25).map((x) => x.answer), all], e.id,
    t.base + (t.span * i) / Math.max(1, list.length - 1), t.id)));
}

// Topics that need their own query or question style.
const SPECIAL = [
  {
    id: 'film years',
    query: `SELECT ?item ?itemLabel (MIN(YEAR(?date)) AS ?year) (SAMPLE(?links) AS ?n) WHERE {
      ?item wdt:P31 wd:Q11424; wikibase:sitelinks ?links; wdt:P577 ?date. FILTER(?links >= 90)
      ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel) && +r.year > 1880).sort((a, b) => b.n - a.n);
      const thisYear = new Date().getFullYear();
      list.forEach((r, i) => {
        const y = +r.year, d = 5 + (5 * i) / Math.max(1, list.length - 1), range = d >= 8 ? 3 : 6;
        const years = [];
        for (let k = -range; k <= range; k++) if (k && y + k <= thisYear) years.push(String(y + k));
        out.push(make(`In what year was the film "${r.itemLabel}" first released?`, String(y), [years], qid(r.item), d, 'film years'));
      });
    }
  },
  {
    id: 'chemistry',
    query: `SELECT ?item ?itemLabel ?val ?num WHERE { ?item wdt:P31 wd:Q11344; wdt:P246 ?val; wdt:P1086 ?num. FILTER(?num <= 92) ${LABELS} }`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel));
      const common = [1, 2, 6, 7, 8, 11, 20, 26, 29, 47, 79];
      list.forEach((r) => {
        const num = +r.num, name = r.itemLabel, known = common.includes(num);
        out.push(make(`What is the chemical symbol for ${name}?`, r.val, [list.filter((x) => Math.abs(+x.num - num) <= 10).map((x) => x.val)], qid(r.item), known ? 3 : 5 + num / 30, 'chemistry'));
        out.push(make(`Which element has atomic number ${num}?`, name, [list.filter((x) => Math.abs(+x.num - num) <= 8).map((x) => x.itemLabel)], qid(r.item), known ? 6 : 7 + num / 40, 'chemistry'));
      });
    }
  },
  {
    id: 'nobel prizes',
    query: `SELECT ?item ?itemLabel ?prize ?year WHERE { VALUES ?prize { wd:Q37922 wd:Q35637 wd:Q38104 wd:Q44585 } ?item p:P166 ?s. ?s ps:P166 ?prize; pq:P585 ?d. BIND(YEAR(?d) AS ?year) FILTER(?year >= 1990) ${LABELS} }`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel));
      list.forEach((r) => {
        const field = NOBEL_FIELDS[qid(r.prize)];
        const winners = list.filter((x) => x.prize === r.prize && x.year === r.year).map((x) => x.itemLabel);
        const others = list.filter((x) => x.prize === r.prize && !winners.includes(x.itemLabel)).map((x) => x.itemLabel);
        const lead = winners.length > 1 ? 'Which of these shared' : 'Who won';
        const d = field === 'Peace' ? 8 : field === 'Literature' ? 9 : 10;
        out.push(make(`${lead} the ${r.year} Nobel ${field === 'Peace' ? 'Peace Prize' : 'Prize in ' + field}?`, r.itemLabel, [others], qid(r.item), d, 'nobel prizes'));
      });
    }
  }
];

// Loads every topic, 4 requests at a time (within Wikidata's limits).
// onProgress(done, total, sofar, finishedTopics) is called as each topic finishes,
// so the game can start using new questions before the whole refresh is done.
async function loadLiveQuestions(onProgress) {
  const out = [];
  const jobs = [
    ...TOPICS.map((t) => ({ id: t.id, query: topicQuery(t), build: (rows) => buildTopic(t, rows, out) })),
    ...SPECIAL.map((s) => ({ id: s.id, query: s.query, build: (rows) => s.build(rows, out) }))
  ];
  let next = 0, done = 0, loaded = 0;
  const finished = new Set();
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { job.build(await sparql(job.query)); loaded++; finished.add(job.id); } catch (e) { console.warn('Could not load ' + job.id, e); }
      done++;
      if (onProgress) onProgress(done, jobs.length, out.filter(Boolean), finished);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { pool: out.filter(Boolean), loaded, total: jobs.length, finished };
}

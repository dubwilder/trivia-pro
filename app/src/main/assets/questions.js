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
// How unfamiliar a subject is, from 0 (very famous) to 1 (little known), measured by how many
// Wikipedia language editions cover it, on a log scale. By default "very famous" is 220+ editions and
// "little known" is 30 or fewer. Kinds of things that are covered by fewer editions overall (dishes,
// products, songs...) set their own range with fame: [littleKnown, veryFamous], so the best-known
// dish counts as very famous among dishes.
const obscurity = (n, [lo, hi] = [30, 220]) => 1 - Math.max(0, Math.min(1, (Math.log(Math.max(n, 1)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))));
const rankOf = (i, len) => i / Math.max(1, len - 1);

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

// Simple "subject -> one fact" topics. Difficulty = base (how hard this kind of question is for
// the most famous subjects) + span x how obscure the subject is. Small fixed sets where every subject
// is widely covered (countries, US states, Olympics) use the subject's rank within the set instead.
const COUNTRY = { classes: ['Q3624078'], min: 0, byRank: true, extra: 'FILTER NOT EXISTS { ?item wdt:P576 ?end }' };
// Only keep answers that are cities (not boroughs or districts).
const CITY_ONLY = '?val wdt:P31 ?vc. VALUES ?vc { wd:Q515 wd:Q1549591 wd:Q1637706 wd:Q200250 wd:Q5119 }';
const TOPICS = [
  { id: 'capitals', ...COUNTRY, prop: 'P36', q: (n) => `What is the capital of ${n}?`, base: 1, span: 9, skip: (e) => e.answer.includes(e.name) },
  { id: 'currencies', ...COUNTRY, prop: 'P38', q: (n) => `What is the official currency of ${n}?`, base: 3, span: 6 },
  { id: 'continents', ...COUNTRY, prop: 'P30', q: (n) => `On which continent is ${n}?`, base: 1, span: 6 },
  { id: 'languages', ...COUNTRY, prop: 'P37', q: (n) => `What is the official language of ${n}?`, base: 3, span: 6 },
  { id: 'landmarks', classes: ['Q570116', 'Q4989906', 'Q12518', 'Q16560', 'Q1081138'], prop: 'P17', min: 40, q: (n) => `In which country is ${n}?`, base: 1, span: 8 },
  { id: 'mountains', fame: [30, 150], classes: ['Q8502'], prop: 'P17', min: 35, q: (n) => `In which country is ${n}?`, base: 5, span: 5 },
  { id: 'paintings', fame: [20, 130], classes: ['Q3305213'], prop: 'P170', min: 25, q: (n) => `Who painted "${n}"?`, base: 4, span: 6 },
  { id: 'classical', fame: [20, 100], classes: ['Q105543609', 'Q2188189'], prop: 'P86', min: 25, q: (n) => `Who composed "${n}"?`, base: 5, span: 5 },
  { id: 'albums', fame: [30, 120], classes: ['Q482994'], prop: 'P175', min: 35, q: (n) => `Which artist released the album "${n}"?`, base: 4, span: 6 },
  { id: 'songs', fame: [30, 120], classes: ['Q7366', 'Q134556'], prop: 'P175', min: 40, q: (n) => `Which artist recorded the song "${n}"?`, base: 3, span: 6 },
  { id: 'tv', fame: [40, 130], classes: ['Q5398426'], prop: 'P170', min: 50, q: (n) => `Who created the TV series "${n}"?`, base: 4, span: 6 },
  { id: 'videogames', fame: [30, 110], classes: ['Q7889'], prop: 'P178', min: 40, q: (n) => `Which company developed the video game "${n}"?`, base: 4, span: 6 },
  { id: 'moons', fame: [12, 80], classes: ['Q2537'], prop: 'P397', min: 15, q: (n) => `Which planet does the moon ${n} orbit?`, base: 4, span: 6, only: (a) => PLANETS.includes(a), skip: (e) => e.name === 'Moon' },
  { id: 'olympics', classes: ['Q159821', 'Q82414'], prop: 'P276', min: 0, byRank: true, q: (n) => `Which city hosted the ${n}?`, base: 3, span: 7 },
  { id: 'architecture', prop: 'P84', min: 40, q: (n) => `Who was the architect of ${n}?`, base: 6, span: 4 },
  { id: 'founders', prop: 'P112', min: 50, extra: '?val wdt:P31 wd:Q5.', q: (n) => `Who founded ${n}?`, base: 3, span: 7 },
  { id: 'films', classes: ['Q11424'], prop: 'P57', min: 50, q: (n) => `Who directed the film "${n}"?`, base: 4, span: 6 },
  { id: 'books', classes: ['Q7725634'], prop: 'P50', min: 35, q: (n) => `Who wrote "${n}"?`, base: 3, span: 7 },
  { id: 'food', fame: [20, 140], classes: ['Q746549'], prop: 'P495', min: 25, q: (n) => `Which country does the dish ${n} come from?`, base: 1, span: 8 },
  // ---- Added topics ----
  { id: 'us states', classes: ['Q35657'], prop: 'P36', min: 0, byRank: true, q: (n) => `What is the capital of the US state of ${n}?`, base: 2, span: 7, skip: (e) => e.answer.includes(e.name) },
  { id: 'cities', classes: ['Q1549591', 'Q1637706', 'Q515'], prop: 'P17', min: 100, q: (n) => `In which country is the city of ${n}?`, base: 1, span: 8 },
  { id: 'islands', classes: ['Q23442'], prop: 'P17', min: 40, q: (n) => `Which country does the island of ${n} belong to?`, base: 4, span: 6 },
  { id: 'athletes', classes: ['Q5'], prop: 'P641', min: 60, q: (n) => `Which sport is ${n} best known for?`, base: 1, span: 7 },
  { id: 'athlete countries', classes: ['Q5'], prop: 'P1532', min: 60, q: (n) => `Which country did ${n} represent in international sport?`, base: 3, span: 6 },
  { id: 'fictional characters', fame: [20, 90], classes: ['Q95074', 'Q15632617', 'Q15773347', 'Q3658341', 'Q1114461', 'Q15711870'], prop: 'P1441', min: 30, q: (n) => `In which work does the character ${n} appear?`, base: 1, span: 8 },
  { id: 'musicals', fame: [12, 60], classes: ['Q2743'], prop: 'P86', min: 15, q: (n) => `Who composed the music for the musical "${n}"?`, base: 5, span: 5 },
  { id: 'sculptures', fame: [15, 90], classes: ['Q860861'], prop: 'P170', min: 20, q: (n) => `Who created the sculpture "${n}"?`, base: 5, span: 5 },
  { id: 'bands', fame: [30, 130], classes: ['Q215380', 'Q5741069'], prop: 'P495', min: 40, q: (n) => `Which country does the band ${n} come from?`, base: 3, span: 6 },
  { id: 'tv networks', fame: [40, 130], classes: ['Q5398426'], prop: 'P449', min: 40, q: (n) => `Which network originally aired "${n}"?`, base: 4, span: 6 },
  { id: 'stadiums', fame: [25, 100], classes: ['Q483110'], prop: 'P131', min: 30, extra: CITY_ONLY, q: (n) => `In which city is ${n}?`, base: 4, span: 6 },
  { id: 'team cities', fame: [30, 130], classes: ['Q13393265', 'Q17156793', 'Q4498974', 'Q13027888', 'Q476028'], prop: 'P159|wdt:P131', min: 40, extra: CITY_ONLY, q: (n) => `In which city are ${n} based?`, base: 3, span: 6 },
  { id: 'products', fame: [25, 120], prop: 'P176', min: 40, extra: '?val wdt:P31 ?vt. VALUES ?vt { wd:Q4830453 wd:Q783794 wd:Q891723 wd:Q6881511 }', q: (n) => `Which company made the ${n}?`, base: 1, span: 8 },
  { id: 'cheeses', fame: [12, 60], classes: ['Q10943'], classProp: 'wdt:P31|wdt:P279', prop: 'P495', min: 15, q: (n) => `Which country does the cheese ${n} come from?`, base: 3, span: 6 },
  { id: 'drinks', fame: [20, 120], classes: ['Q40050', 'Q154', 'Q282', 'Q44', 'Q134768', 'Q56139'], classProp: 'wdt:P31|wdt:P279', prop: 'P495', min: 25, q: (n) => `Which country does ${n} come from?`, base: 2, span: 7 }
];

function topicQuery(t) {
  const cls = t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item ${t.classProp || 'wdt:P31'} ?cls.` : '';
  return `SELECT ?item ?itemLabel ?val ?valLabel ?n WHERE { ?item wdt:${t.prop} ?val. ${cls} ` +
    `?item wikibase:sitelinks ?n. FILTER(?n >= ${t.min}) ${t.extra || ''} ${LABELS} }`;
}

function buildTopic(t, rows, out) {
  let list = single(rows);
  if (t.skip) list = list.filter((e) => !t.skip(e));
  if (t.only) list = list.filter((e) => t.only(e.answer));
  const all = list.map((e) => e.answer);
  list.forEach((e, i) => out.push(make(t.q(e.name), e.answer, [near(list, i, 25).map((x) => x.answer), all], e.id,
    t.base + t.span * (t.byRank ? rankOf(i, list.length) : obscurity(e.n, t.fame)), t.id)));
}

// Topics that need their own query or question style.
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const ANIMAL_CLASSES = { Q5113: 'Bird', Q7377: 'Mammal', Q10908: 'Amphibian', Q127282: 'Fish', Q25371: 'Fish', Q10811: 'Reptile' };
const ANIMAL_PRIORITY = ['Bird', 'Mammal', 'Amphibian', 'Fish', 'Reptile']; // birds also sit under reptiles in some taxonomies

const DECADES = [[1980, '80s music'], [1990, '90s music'], [2000, '2000s music']];
const SPECIAL = [
  {
    // Songs and albums from the 80s, 90s and 2000s: "Which artist released...?" and
    // "In what year was ... released?". Each decade is its own topic.
    id: 'decade music',
    topics: DECADES.map((d) => d[1]),
    query: `SELECT ?item ?itemLabel ?cls ?val ?valLabel ?year ?n WHERE { VALUES ?cls { wd:Q7366 wd:Q134556 wd:Q482994 }
      ?item wdt:P31 ?cls; wikibase:sitelinks ?n. FILTER(?n >= 20) ?item wdt:P175 ?val; wdt:P577 ?date.
      BIND(YEAR(?date) AS ?year) FILTER(?year >= 1980 && ?year <= 2009) ${LABELS} }`,
    build(rows, out) {
      const items = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.valLabel)) continue;
        const e = items.get(r.item) || { id: qid(r.item), name: r.itemLabel, kind: qid(r.cls) === 'Q482994' ? 'album' : 'song', artists: new Set(), year: 9999, n: +r.n || 0 };
        e.artists.add(r.valLabel);
        e.year = Math.min(e.year, +r.year);
        items.set(r.item, e);
      }
      for (const [start, topic] of DECADES) {
        // One performer only, and no shared titles within the decade (they'd be ambiguous).
        let list = [...items.values()].filter((e) => e.year >= start && e.year < start + 10 && e.artists.size === 1);
        const count = {};
        list.forEach((e) => { count[e.name] = (count[e.name] || 0) + 1; });
        list = list.filter((e) => count[e.name] === 1).sort((a, b) => b.n - a.n);
        const artists = list.map((e) => [...e.artists][0]);
        list.forEach((e, i) => {
          const artist = [...e.artists][0];
          const nearArtists = artists.slice(Math.max(0, i - 30), i + 30).filter((a) => a !== artist);
          const o = obscurity(e.n, [20, 110]);
          out.push(make(`Which artist released the ${e.year} ${e.kind} "${e.name}"?`, artist, [nearArtists, artists.filter((a) => a !== artist)], e.id, 2 + 7 * o, topic));
          // Year questions are harder; on harder ones the wrong years are closer together.
          const dy = 5 + 5 * o, spread = dy >= 8 ? 2 : 4, years = [];
          for (let k = -spread; k <= spread; k++) if (k) years.push(String(e.year + k));
          out.push(make(`In what year was the ${e.kind} "${e.name}" by ${artist} released?`, String(e.year), [years], e.id, dy, topic));
        });
      }
    }
  },
  {
    // One query, two topics: "Which of these movies starred <actor>?" and
    // "Which of these actors starred in <movie>?". Uses well-known films and actors only.
    // Wrong choices come from the same set, whose full star lists we have, so a wrong
    // choice can't secretly be right.
    id: 'movies and actors',
    topics: ['what movie', 'who starred'],
    query: `SELECT ?item ?itemLabel ?n ?actor ?actorLabel ?an WHERE { ?item wdt:P31 wd:Q11424; wikibase:sitelinks ?n. FILTER(?n >= 80)
      ?item wdt:P161 ?actor. ?actor wikibase:sitelinks ?an. FILTER(?an >= 60) ${LABELS} }`,
    build(rows, out) {
      const films = new Map(), actors = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.actorLabel)) continue;
        const f = films.get(r.item) || { id: qid(r.item), name: r.itemLabel, n: +r.n || 0, cast: new Set() };
        f.cast.add(r.actor); films.set(r.item, f);
        const a = actors.get(r.actor) || { id: qid(r.actor), name: r.actorLabel, n: +r.an || 0, films: new Set() };
        a.films.add(r.item); actors.set(r.actor, a);
      }
      // Drop films or actors whose names are shared, since they'd be ambiguous.
      const unique = (list) => { const c = {}; list.forEach((x) => { c[x.name] = (c[x.name] || 0) + 1; }); return list.filter((x) => c[x.name] === 1); };
      const filmList = unique([...films.values()]).sort((a, b) => b.n - a.n);
      const actorList = unique([...actors.values()]).sort((a, b) => b.n - a.n);
      const filmKey = new Map([...films.entries()].map(([k, v]) => [v, k]));
      const actorKey = new Map([...actors.entries()].map(([k, v]) => [v, k]));
      // Who starred: the film's best-known star; wrong choices are well-known actors not in its cast.
      filmList.forEach((f, i) => {
        const stars = actorList.filter((a) => f.cast.has(actorKey.get(a)));
        if (!stars.length) return;
        const star = stars[0];
        const notIn = (list) => list.filter((a) => !f.cast.has(actorKey.get(a))).map((a) => a.name);
        const nearActors = actorList.slice(Math.max(0, actorList.indexOf(star) - 40), actorList.indexOf(star) + 40);
        out.push(make(`Which of these actors starred in "${f.name}"?`, star.name, [notIn(nearActors), notIn(actorList)], f.id,
          1 + 8 * obscurity(f.n), 'who starred'));
      });
      // What movie: one of the actor's best-known films; wrong choices are well-known films without them.
      actorList.forEach((a, i) => {
        const theirs = filmList.filter((f) => a.films.has(filmKey.get(f)));
        if (!theirs.length) return;
        const film = theirs[0];
        const without = (list) => list.filter((f) => !a.films.has(filmKey.get(f))).map((f) => f.name);
        const k = filmList.indexOf(film);
        out.push(make(`Which of these movies starred ${a.name}?`, film.name, [without(filmList.slice(Math.max(0, k - 30), k + 30)), without(filmList)], a.id,
          2 + 7 * obscurity(a.n), 'what movie'));
      });
    }
  },
  {
    id: 'us presidents',
    query: `SELECT ?item ?itemLabel ?ord WHERE { ?item p:P39 ?s. ?s ps:P39 wd:Q11696; pq:P1545 ?ord. ${LABELS} }`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel) && /^\d+$/.test(r.ord)).map((r) => ({ id: qid(r.item), name: r.itemLabel, ord: +r.ord }));
      // Washington and Lincoln are easy; recent presidents medium; a few well-known ones harder;
      // the rest are expert level.
      const level = { 1: 2, 16: 3, 3: 6, 26: 6, 32: 6, 35: 6 };
      list.forEach((p) => {
        const near = list.filter((x) => x.name !== p.name && Math.abs(x.ord - p.ord) <= 6).map((x) => x.name);
        const d = level[p.ord] || (p.ord >= 43 ? 4 : p.ord >= 37 ? 5 : p.ord <= 7 ? 7 : 9);
        out.push(make(`Who was the ${ordinal(p.ord)} President of the United States?`, p.name, [near, list.map((x) => x.name).filter((x) => x !== p.name)], p.id, d, 'us presidents'));
      });
    }
  },
  {
    id: 'animal types',
    query: `SELECT ?item ?itemLabel ?taxon ?cls ?n WHERE { VALUES ?cls { ${Object.keys(ANIMAL_CLASSES).map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P141 ?status; wdt:P225 ?taxon; wikibase:sitelinks ?n. FILTER(?n >= 60) ?item wdt:P171+ ?cls. ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || r.itemLabel === r.taxon) continue; // skip scientific names
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, types: new Set(), n: +r.n || 0 };
        e.types.add(ANIMAL_CLASSES[qid(r.cls)]);
        map.set(r.item, e);
      }
      const list = [...map.values()].sort((a, b) => b.n - a.n);
      list.forEach((e, i) => {
        const type = ANIMAL_PRIORITY.find((t) => e.types.has(t));
        const others = ANIMAL_PRIORITY.filter((t) => t !== type);
        out.push(make(`What kind of animal is the ${e.name}?`, type, [others], e.id, 1 + 6 * obscurity(e.n), 'animal types'));
      });
    }
  },
  {
    id: 'film years',
    query: `SELECT ?item ?itemLabel (MIN(YEAR(?date)) AS ?year) (SAMPLE(?links) AS ?n) WHERE {
      ?item wdt:P31 wd:Q11424; wikibase:sitelinks ?links; wdt:P577 ?date. FILTER(?links >= 60)
      ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel) && +r.year > 1880).sort((a, b) => b.n - a.n);
      const thisYear = new Date().getFullYear();
      list.forEach((r, i) => {
        const y = +r.year, d = 5 + 5 * obscurity(+r.n), range = d >= 8 ? 2 : 5;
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
    ...SPECIAL.map((s) => ({ id: s.id, topics: s.topics, query: s.query, build: (rows) => s.build(rows, out) }))
  ];
  let next = 0, done = 0, loaded = 0;
  const finished = new Set();
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { job.build(await sparql(job.query)); loaded++; (job.topics || [job.id]).forEach((t) => finished.add(t)); } catch (e) { console.warn('Could not load ' + job.id, e); }
      done++;
      if (onProgress) onProgress(done, jobs.length, out.filter(Boolean), finished);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { pool: out.filter(Boolean), loaded, total: jobs.length, finished };
}

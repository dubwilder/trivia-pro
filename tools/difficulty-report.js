// Difficulty report: simulates a realistic Wikidata download for every topic (typical list sizes,
// and fame measured as the number of Wikipedia language editions, spread the way it usually is:
// a few very famous subjects and many lesser-known ones), then reports how questions spread over
// difficulty 1-10 and how famous the subjects at each level are.
// Run: node tools/difficulty-report.js     (also used by tools/check-questions.js)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ASSETS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const Quality = require(path.join(ASSETS, 'quality.js'));

// Typical size of each topic's download and the fame range of its subjects (language editions).
const SIZE = {
  capitals: [190, 150, 350], currencies: [150, 150, 350], continents: [180, 150, 350], languages: [120, 150, 350],
  landmarks: [1500, 40, 250], mountains: [400, 35, 200], paintings: [600, 25, 180], classical: [150, 12, 90],
  albums: [1200, 35, 170], songs: [1200, 40, 170], tv: [500, 50, 170], videogames: [1500, 40, 160], moons: [120, 15, 120],
  olympics: [54, 60, 140], architecture: [1500, 40, 220], founders: [1200, 80, 250], films: [700, 50, 230], books: [1500, 50, 220],
  food: [900, 25, 170], 'us states': [50, 190, 260], cities: [700, 100, 300], islands: [900, 40, 220], athletes: [3000, 80, 250],
  'athlete countries': [3000, 80, 250], 'fictional characters': [1200, 30, 170], musicals: [150, 15, 90], sculptures: [300, 20, 140],
  bands: [700, 30, 170], 'tv networks': [500, 40, 170], stadiums: [400, 30, 130], 'team cities': [600, 40, 170],
  products: [900, 40, 180], 'band members': [600, 40, 170], inventions: [600, 50, 220], wars: [300, 50, 220], 'musician states': [800, 50, 220], cheeses: [200, 15, 90], drinks: [400, 25, 180],
  sitcoms: [120, 15, 100], franchises: [700, 30, 170], 'celebrity couples': [300, 60, 220]
};
// Typical share of American subjects in topics that mix American and foreign subjects.
const US_SHARE = {
  landmarks: 0.12, mountains: 0.12, cities: 0.15, islands: 0.1, food: 0.12, cheeses: 0.1, drinks: 0.15, 'athlete countries': 0.3,
  paintings: 0.12, sculptures: 0.12, books: 0.3, inventions: 0.35, athletes: 0.3, olympics: 0.15, architecture: 0.25, stadiums: 0.25,
  'team cities': 0.4, founders: 0.4, products: 0.35, 'fictional characters': 0.45, franchises: 0.6, wars: 0.3, 'mountain heights': 0.12, 'stadium capacity': 0.25, 'nobel prizes': 0.3
};
// English Wikipedia page views are simulated from fame: 30 editions -> about 100 views a day,
// 220 editions -> about 4,000, with each subject varying up to 1.65x either way.
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 100003; return h / 100003; };
const viewsFor = (fame, key) => Math.exp(Math.log(100) + ((Math.log(Math.max(fame, 1)) - Math.log(30)) / (Math.log(220) - Math.log(30))) * Math.log(40) + (hash(key) - 0.5));
// Simulated American artists shared by the music topics: artist i has one fame everywhere.
const artistFame = (i) => fame(i, 800, 40, 220);
const isUS = (topic, i) => String(((i * 37) % 100) < (US_SHARE[topic] || 0.25) * 100 ? 1 : 0);
const W = 'http://www.wikidata.org/entity/';
const word = (n, s) => { let w = ''; n += s * 1000; do { w += String.fromCharCode(98 + (n % 20)); n = Math.floor(n / 20); } while (n); return w[0].toUpperCase() + w.slice(1) + 'o'; };
// Fame of the i-th most famous of N subjects, between lo and hi (skewed: most subjects near lo).
const fame = (i, N, lo, hi) => Math.max(1, Math.round(FAME_SCALE * Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * Math.pow(1 - i / N, 2.5))));

function load() {
  const Q = { console, Quality };
  vm.createContext(Q);
  vm.runInContext(fs.readFileSync(path.join(ASSETS, 'questions.js'), 'utf8') +
    '\nthis.TOPICS = TOPICS; this.SPECIAL = SPECIAL; this.buildTopic = buildTopic; this.YEAR_TOPICS = YEAR_TOPICS; this.buildYears = buildYears;' +
    ' this.US_LINK = US_LINK; this.FAMILIAR_COUNTRIES = FAMILIAR_COUNTRIES; this.rateByViews = rateByViews; this.SUBJECT_ANSWERS = SUBJECT_ANSWERS;', Q);
  return Q;
}

// Builds a realistic simulated pool. Each question remembers the fame of its subject.
// scale < 1 simulates subjects being less famous than expected (as seen with real Wikidata):
// every subject's number of language editions is multiplied by it.
let FAME_SCALE = 1;
function simulate(scale = 1) {
  FAME_SCALE = scale;
  const Q = load();
  let pool = [];
  // Every simulated subject gets an English Wikipedia title, and every title a number of page views.
  const views = new Map();
  // category: the answers are categories (countries, sports, states, planets), which English readers
  // visit a lot (3,000-10,000 views a day); otherwise answers are people, bands, works or companies.
  const titled = (rows, famous, category = false) => rows.forEach((r) => {
    for (const [key, enKey] of [['item', 'enI'], ['val', 'enV'], ['actor', 'enA']]) {
      if (!r[key]) continue;
      const id = r[key].split('/').pop(), title = 'EN ' + id;
      r[enKey] = title;
      if (key === 'item') r.en = title;
      const f = /^ART\d+$/.test(id) ? artistFame(+id.slice(3)) : famous.get(id);
      // Answers without a fame of their own (countries, sports, companies, artists) vary from
      // 300 to 8,000 views a day.
      if (!views.has(title)) views.set(title, f !== undefined ? viewsFor(f, id)
        : category && key === 'val' ? 3000 * Math.exp(hash(id) * Math.log(10 / 3)) : 300 * Math.exp(hash(id) * Math.log(27)));
    }
  });
  const usOf = new Map();
  const add = (out, famous) => out.filter(Boolean).forEach((x) => { if (!Quality.check(x).length) { const id = x.src.replace('Wikidata ', ''); x.fame = famous.get(id); if (x.us === undefined && usOf.has(id)) x.us = +usOf.get(id); pool.push(x); } });
  Q.TOPICS.forEach((t, k) => {
    const [N, lo, hi] = SIZE[t.id] || [500, 40, 170];
    const famous = new Map(), rows = [];
    // Country topics: the best-known countries are mostly the ones familiar to Americans.
    const cids = t.countries ? [].concat(...Q.FAMILIAR_COUNTRIES) : [];
    for (let i = 0; i < N; i++) {
      const artistItem = ['musician states', 'band members'].includes(t.id);
      const n = artistItem ? artistFame(i) : fame(i, N, Math.max(lo, t.min || 0, 1), hi), id = cids[i] || 'T' + k + '_' + i;
      famous.set(id, n);
      // Music topics share one list of American artists (like Lady Gaga, who is the performer of songs and
      // albums, and the subject of genre and birth-state questions); famous artists have famous songs.
      const artistIsVal = ['songs', 'albums'].includes(t.id), artistIsItem = ['musician states', 'band members'].includes(t.id);
      const art = Math.floor(i / 4);
      if (artistIsItem) famous.set('ART' + i, n);
      rows.push({ item: W + (artistIsItem ? 'ART' + i : id), itemLabel: artistIsItem ? word(i, 903) : word(i, 10 + k),
        val: W + (artistIsVal ? 'ART' + art : 'V' + k + '_' + (i % 40)), valLabel: artistIsVal ? word(art, 903) : t.id === 'moons' ? ['Jupiter', 'Saturn', 'Uranus', 'Neptune'][i % 4] : word(i % 40, 500 + k), n: String(n), vn: String(n),
        us: Q.US_LINK[t.id] ? isUS(t.id, i) : undefined });
      if (Q.US_LINK[t.id]) usOf.set(id, rows[i].us);
    }
    titled(rows, famous, !Q.SUBJECT_ANSWERS.has(t.id));
    const out = []; Q.buildTopic(t, rows, out); add(out, famous);
  });
  for (const s of Q.SPECIAL) {
    const famous = new Map(), out = [];
    let rows = [];
    if (s.id === 'film years') {
      for (let i = 0; i < 700; i++) { const n = fame(i, 700, 60, 230); famous.set('FY' + i, n); rows.push({ item: W + 'FY' + i, itemLabel: word(i, 900), year: String(1930 + (i % 90)), n: String(n) }); }
    } else if (s.id === 'animal types') {
      for (let i = 0; i < 500; i++) { const n = fame(i, 500, 60, 250); famous.set('AN' + i, n); rows.push({ item: W + 'AN' + i, itemLabel: word(i, 901).toLowerCase(), taxon: 'Genus sp' + i, cls: W + ['Q5113', 'Q7377', 'Q10908', 'Q127282', 'Q10811'][i % 5], n: String(n) }); }
    } else if (s.id === 'decade music') {
      for (let i = 0; i < 2000; i++) { const n = fame(i, 2000, 20, 170); famous.set('DM' + i, n); rows.push({ item: W + 'DM' + i, itemLabel: word(i, 902), cls: W + (i % 3 ? 'Q7366' : 'Q482994'), val: W + 'ART' + Math.floor(i / 5), valLabel: word(Math.floor(i / 5), 903), year: String(1980 + (i % 30)), n: String(n) }); }
    } else if (s.id === 'movies and actors') {
      for (let f = 0; f < 700; f++) { const n = fame(f, 700, 80, 230); famous.set('MV' + f, n);
        for (let j = 0; j < 4; j++) { const a = (f * 7 + j * 13) % 1000, an = fame(a, 1000, 60, 250); famous.set('AC' + a, an);
          rows.push({ item: W + 'MV' + f, itemLabel: word(f, 904), n: String(n), actor: W + 'AC' + a, actorLabel: word(a, 905), an: String(an) }); } }
    } else if (s.id === 'mountain heights') {
      for (let i = 0; i < 300; i++) { const n = fame(i, 300, 35, 200); famous.set('MH' + i, n); rows.push({ item: W + 'MH' + i, itemLabel: word(i, 914), h: String(1500 + i * 20), n: String(n), us: isUS(s.id, i) }); }
    } else if (s.id === 'stadium capacity') {
      for (let i = 0; i < 250; i++) { const n = fame(i, 250, 30, 130); famous.set('SC' + i, n); rows.push({ item: W + 'SC' + i, itemLabel: word(i, 915), cap: String(15000 + i * 300), n: String(n), us: isUS(s.id, i) }); }
    } else if (s.id === 'music genres') {
      const ids = ['Q11399', 'Q37073', 'Q11401', 'Q83440', 'Q8341', 'Q131272', 'Q43343'];
      for (let i = 0; i < 700; i++) { const n = artistFame(i); famous.set('ART' + i, n); rows.push({ item: W + 'ART' + i, itemLabel: word(i, 903), g: W + ids[i % ids.length], n: String(n) }); }
    } else if (s.id === 'band years') {
      for (let i = 0; i < 600; i++) { const n = fame(i, 600, 30, 170); famous.set('BY' + i, n); rows.push({ item: W + 'BY' + i, itemLabel: word(i, 911), year: String(1955 + (i % 60)), n: String(n) }); }
    } else if (s.id === 'music years') {
      for (let i = 0; i < 1500; i++) { const n = fame(i, 1500, 20, 170); famous.set('MY' + i, n); rows.push({ item: W + 'MY' + i, itemLabel: word(i, 912), cls: W + (i % 3 ? 'Q7366' : 'Q482994'), val: W + 'ART' + Math.floor(i / 5), valLabel: word(Math.floor(i / 5), 903), year: String(i % 2 ? 1955 + (i % 25) : 2010 + (i % 14)), n: String(n) }); }
    } else if (s.id === 'us places') {
      // American places by kind: [class, how many, least, most famous].
      const kinds = [['Q570116', 300, 25, 150], ['Q483110', 150, 20, 90], ['Q8502', 120, 20, 100], ['Q23442', 80, 20, 100], ['Q1549591', 500, 40, 230]];
      kinds.forEach(([cls, N, lo, hi], k) => { for (let i = 0; i < N; i++) { const n = fame(i, N, lo, hi), id = 'UP' + k + '_' + i; famous.set(id, n);
        rows.push({ item: W + id, itemLabel: word(i, 920 + k), cls: W + cls, state: W + 'ST' + (i % 50), stateLabel: word(i % 50, 930), n: String(n) }); } });
    } else if (s.id === 'us society') {
      // About 300 American movements, protests and rallies; most with a year, some with a city or organizer.
      for (let i = 0; i < 300; i++) { const n = fame(i, 300, 12, 150), id = 'SO' + i; famous.set(id, n);
        rows.push({ item: W + id, itemLabel: word(i, 985) + (i % 3 ? ' march' : ' movement'), top: W + (i % 3 ? 'Q273120' : 'Q49773'), n: String(n), year: String(1850 + (i % 175)),
          place: i % 2 ? W + 'CY' + (i % 40) : undefined, placeLabel: i % 2 ? word(i % 40, 975) : undefined, org: i % 4 === 0 ? W + 'OG' + i : undefined, orgLabel: i % 4 === 0 ? word(i, 986) : undefined }); }
    } else if (s.id === 'court cases') {
      for (let i = 0; i < 250; i++) { const n = fame(i, 250, 8, 70), id = 'CC' + i; famous.set(id, n); rows.push({ item: W + id, itemLabel: word(i, 987) + ' v. ' + word(i, 988), year: String(1800 + (i % 220)), n: String(n) }); }
    } else if (s.id === 'holidays') {
      // About 40 American holidays and observances; a third on a fixed date.
      const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      for (let i = 0; i < 40; i++) { const n = fame(i, 40, 8, 80), id = 'HO' + i; famous.set(id, n); const m = MONTHS[(i * 5) % 12];
        rows.push({ item: W + id, itemLabel: word(i, 960), day: W + 'DY' + i, dayLabel: i % 3 ? 'first Monday of ' + m : m + ' ' + (1 + (i % 28)), n: String(n) }); }
    } else if (s.id === 'us landmark cities') {
      // About as many as live Wikidata gives (December 2026): ~10 monuments, ~40 landmarks.
      const kinds = [['Q5003624', 5], ['Q179700', 2], ['Q4989906', 3], ['Q11303', 25], ['Q12280', 8], ['Q570116', 8]];
      kinds.forEach(([cls, N], k) => { for (let i = 0; i < N; i++) { const n = fame(i, N, 20, 160), id = 'LC' + k + '_' + i; famous.set(id, n);
        rows.push({ item: W + id, itemLabel: word(i, 965 + k), cls: W + cls, city: W + 'CY' + ((i + k * 3) % 15), cityLabel: word((i + k * 3) % 15, 975), n: String(n) }); } });
    } else if (s.id === 'city nicknames') {
      for (let i = 0; i < 90; i++) { const n = fame(i, 90, 40, 260), id = 'NC' + i; famous.set(id, n);
        for (let j = 0; j < 1 + (i % 3); j++) rows.push({ item: W + id, itemLabel: word(i, 980), nick: 'The ' + word(i * 3 + j, 981) + ' City', n: String(n) }); }
    } else if (s.id === 'influences') {
      for (let i = 0; i < 300; i++) { const n = fame(i, 300, 40, 200), id = 'ART' + i; famous.set(id, n);
        for (let j = 0; j < 1 + (i % 3); j++) { const inf = (i * 7 + j * 13) % 300; rows.push({ item: W + id, itemLabel: word(i, 903), n: String(n), d1: String(1930 + (i % 70)), inf: W + 'ART' + inf, infLabel: word(inf, 903), in: String(artistFame(inf)) }); } }
    } else if (s.id === 'us cars') {
      const B = ['Ford', 'Chevrolet', 'Dodge', 'Jeep', 'Cadillac', 'Chrysler', 'Lincoln', 'Tesla', 'Buick', 'Pontiac'];
      for (let i = 0; i < 280; i++) { const n = fame(i, 280, 12, 95), id = 'CR' + i; famous.set(id, n);
        rows.push({ item: W + id, itemLabel: B[i % 10] + ' ' + word(i, 990), brand: W + 'BR' + (i % 10), brandLabel: B[i % 10], n: String(n) }); }
    } else if (s.id === 'drink makers') {
      for (let i = 0; i < 150; i++) { const n = fame(i, 150, 15, 120); famous.set('DK' + i, n); rows.push({ item: W + 'DK' + i, itemLabel: word(i, 945), val: W + 'CO' + (i % 25), valLabel: word(i % 25, 946), n: String(n) }); }
    } else if (s.id === 'us presidents') {
      for (let i = 0; i < 47; i++) { famous.set('PR' + i, 0); rows.push({ item: W + 'PR' + i, itemLabel: word(i, 906), ord: String(i + 1), start: (1789 + i * 4) + '-03-04T00:00:00Z' }); }
    } else if (s.id === 'chemistry') {
      for (let i = 0; i < 92; i++) { famous.set('EL' + i, 0); rows.push({ item: W + 'EL' + i, itemLabel: word(i, 907), val: 'S' + word(i, 908), num: String(i + 1) }); }
    } else if (s.id === 'nobel prizes') {
      for (let i = 0; i < 140; i++) { famous.set('NB' + i, 0); rows.push({ item: W + 'NB' + i, itemLabel: word(i, 909), prize: W + ['Q37922', 'Q35637', 'Q38104', 'Q44585'][i % 4], year: String(1990 + (i % 35)), us: isUS(s.id, i), n: String(fame(i, 140, 30, 250)) }); }
    }
    titled(rows, famous);
    s.build(rows, out); add(out, famous);
  }
  // "When" questions for existing topics.
  Q.YEAR_TOPICS.forEach((t, k) => {
    const [N, lo, hi] = SIZE[t.topic] || [400, Math.max(t.min || 0, 20), 200];
    const famous = new Map(), rows = [], from = t.from || 1000;
    for (let i = 0; i < Math.min(N, 600); i++) { const n = fame(i, Math.min(N, 600), Math.max(lo, t.min || 1, 1), hi), id = 'Y' + k + '_' + i; famous.set(id, n);
      rows.push({ item: W + id, itemLabel: word(i, 950 + k), year: String(Math.max(from, 1900) + (i % 120)), n: String(n), us: t.us ? isUS(t.topic, i) : undefined }); if (t.us) usOf.set(id, rows[rows.length - 1].us); }
    titled(rows, famous);
    const out = []; Q.buildYears(t, rows, out); add(out, famous);
  });
  return Q.rateByViews(pool, views);
}

function report(pool) {
  const lines = [];
  const median = (a) => { const s = a.filter((x) => x).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : '-'; };
  lines.push('Level  Questions  Topics  Largest topic share  Median fame (editions)');
  for (let d = 1; d <= 10; d++) {
    const at = pool.filter((x) => x.d === d);
    const by = {}; at.forEach((x) => { by[x.topic] = (by[x.topic] || 0) + 1; });
    const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0] || ['-', 0];
    lines.push(`${String(d).padStart(5)}  ${String(at.length).padStart(9)}  ${String(Object.keys(by).length).padStart(6)}  ${(Math.round((100 * top[1]) / Math.max(1, at.length)) + '% ' + top[0]).padEnd(19)}  ${median(at.map((x) => x.fame))}`);
  }
  return lines.join('\n');
}

module.exports = { simulate, report };
if (require.main === module) {
  const pool = simulate();
  console.log(report(pool));
  const d1 = pool.filter((x) => x.d === 1), byT = {};
  d1.forEach((x) => { (byT[x.topic] = byT[x.topic] || []).push(x.fame); });
  console.log('\nEasiest level (1) by topic: how many, and the least famous subject placed there:');
  Object.entries(byT).forEach(([t, f]) => console.log(`  ${t.padEnd(14)} ${String(f.length).padStart(4)}   least famous: ${Math.min(...f.filter((x) => x)) || 'n/a'}`));
}

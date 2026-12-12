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
  landmarks: [1500, 40, 250], mountains: [400, 35, 200], paintings: [600, 25, 180], classical: [400, 25, 150],
  albums: [2500, 35, 170], songs: [2500, 40, 170], tv: [900, 50, 170], videogames: [1500, 40, 160], moons: [120, 15, 120],
  olympics: [54, 60, 140], architecture: [1500, 40, 220], founders: [1200, 80, 250], films: [1500, 90, 230], books: [1500, 50, 220],
  food: [900, 25, 170], 'us states': [50, 190, 260], cities: [700, 100, 300], islands: [900, 40, 220], athletes: [3000, 80, 250],
  'athlete countries': [3000, 80, 250], 'fictional characters': [1200, 30, 170], musicals: [250, 15, 90], sculptures: [300, 20, 140],
  bands: [1800, 40, 170], 'tv networks': [900, 40, 170], stadiums: [400, 30, 130], 'team cities': [600, 40, 170],
  products: [900, 40, 180], cheeses: [200, 15, 90], drinks: [400, 25, 180]
};
const W = 'http://www.wikidata.org/entity/';
const word = (n, s) => { let w = ''; n += s * 1000; do { w = String.fromCharCode(98 + (n % 20)) + w; n = Math.floor(n / 20); } while (n); return w[0].toUpperCase() + w.slice(1) + 'o'; };
// Fame of the i-th most famous of N subjects, between lo and hi (skewed: most subjects near lo).
const fame = (i, N, lo, hi) => Math.round(Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * Math.pow(1 - i / N, 2.5)));

function load() {
  const Q = { console };
  vm.createContext(Q);
  vm.runInContext(fs.readFileSync(path.join(ASSETS, 'questions.js'), 'utf8') +
    '\nthis.TOPICS = TOPICS; this.SPECIAL = SPECIAL; this.buildTopic = buildTopic;', Q);
  return Q;
}

// Builds a realistic simulated pool. Each question remembers the fame of its subject.
function simulate() {
  const Q = load();
  const pool = [];
  const add = (out, famous) => out.filter(Boolean).forEach((x) => { if (!Quality.check(x).length) { x.fame = famous.get(x.src.replace('Wikidata ', '')); pool.push(x); } });
  Q.TOPICS.forEach((t, k) => {
    const [N, lo, hi] = SIZE[t.id] || [500, 40, 170];
    const famous = new Map(), rows = [];
    for (let i = 0; i < N; i++) {
      const n = fame(i, N, Math.max(lo, t.min || 0, 1), hi), id = 'T' + k + '_' + i;
      famous.set(id, n);
      rows.push({ item: W + id, itemLabel: word(i, 10 + k), val: W + 'V' + (i % 40), valLabel: t.id === 'moons' ? ['Jupiter', 'Saturn', 'Uranus', 'Neptune'][i % 4] : word(i % 40, 500 + k), n: String(n) });
    }
    const out = []; Q.buildTopic(t, rows, out); add(out, famous);
  });
  for (const s of Q.SPECIAL) {
    const famous = new Map(), out = [];
    let rows = [];
    if (s.id === 'film years') {
      for (let i = 0; i < 1500; i++) { const n = fame(i, 1500, 90, 230); famous.set('FY' + i, n); rows.push({ item: W + 'FY' + i, itemLabel: word(i, 900), year: String(1930 + (i % 90)), n: String(n) }); }
    } else if (s.id === 'animal types') {
      for (let i = 0; i < 500; i++) { const n = fame(i, 500, 60, 250); famous.set('AN' + i, n); rows.push({ item: W + 'AN' + i, itemLabel: word(i, 901).toLowerCase(), taxon: 'Genus sp' + i, cls: W + ['Q5113', 'Q7377', 'Q10908', 'Q127282', 'Q10811'][i % 5], n: String(n) }); }
    } else if (s.id === 'decade music') {
      for (let i = 0; i < 4000; i++) { const n = fame(i, 4000, 20, 170); famous.set('DM' + i, n); rows.push({ item: W + 'DM' + i, itemLabel: word(i, 902), cls: W + (i % 3 ? 'Q7366' : 'Q482994'), val: W + 'DA' + (i % 400), valLabel: word(i % 400, 903), year: String(1980 + (i % 30)), n: String(n) }); }
    } else if (s.id === 'movies and actors') {
      for (let f = 0; f < 1500; f++) { const n = fame(f, 1500, 80, 230); famous.set('MV' + f, n);
        for (let j = 0; j < 4; j++) { const a = (f * 7 + j * 13) % 2000, an = fame(a, 2000, 60, 250); famous.set('AC' + a, an);
          rows.push({ item: W + 'MV' + f, itemLabel: word(f, 904), n: String(n), actor: W + 'AC' + a, actorLabel: word(a, 905), an: String(an) }); } }
    } else if (s.id === 'us presidents') {
      for (let i = 0; i < 47; i++) { famous.set('PR' + i, 0); rows.push({ item: W + 'PR' + i, itemLabel: word(i, 906), ord: String(i + 1) }); }
    } else if (s.id === 'chemistry') {
      for (let i = 0; i < 92; i++) { famous.set('EL' + i, 0); rows.push({ item: W + 'EL' + i, itemLabel: word(i, 907), val: 'S' + word(i, 908), num: String(i + 1) }); }
    } else if (s.id === 'nobel prizes') {
      for (let i = 0; i < 140; i++) { famous.set('NB' + i, 0); rows.push({ item: W + 'NB' + i, itemLabel: word(i, 909), prize: W + ['Q37922', 'Q35637', 'Q38104', 'Q44585'][i % 4], year: String(1990 + (i % 35)) }); }
    }
    s.build(rows, out); add(out, famous);
  }
  return pool;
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

// Live questions built from Wikidata (the structured-data sister project of Wikipedia).
// Each topic is one entry in TOPICS (or SPECIAL); to add a topic, add an entry.
const ENDPOINT = 'https://query.wikidata.org/sparql?format=json&query=';
const LABELS = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }';
const NOBEL_FIELDS = { Q37922: 'Literature', Q35637: 'Peace', Q38104: 'Physics', Q44585: 'Chemistry' };
const PLANETS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// A usable label: not a bare Wikidata id, and not the title of a list or overview article
// ("Godzilla movies at a glance", "List of ...", "... filmography").
const good = (s) => !!s && !/^Q\d+$/.test(s) && !/(^list of |^lists of | at a glance$|filmography$|discography$|bibliography$|^outline of |^index of )/i.test(s);
const qid = (uri) => uri.split('/').pop();
// A Wikidata English description, cleaned up to say what a subject is inside a question ("moon of
// Mars", "American astronomer", "1960 novel"). Returns '' when it would give away the answer, repeat
// the name, or read badly (too long, a Wikimedia placeholder, quotes).
function describe(desc, name, answer) {
  if (!desc) return '';
  const words = (x) => String(x).toLowerCase().match(/[a-z0-9\u00c0-\u024f]{4,}/g) || [];
  // Checked on the whole description, so "language created by L. L. Zamenhof" is never used.
  if ([...words(answer), ...words(name)].some((w) => String(desc).toLowerCase().includes(w))) return '';
  let d = String(desc).replace(/\s*\([^)]*\)/g, '').replace(/[;:].*$/, '').replace(/^(a|an|the) /i, '').trim();
  if (/\.\s/.test(d) || /\.$/.test(d)) return '';
  // Lists of roles ("inventor, scientist, and engineer") keep only the first; plain words for jargon.
  if (/, .* and /.test(d)) d = d.split(',')[0];
  d = d.replace(/\bnatural satellites?\b/g, (m) => (m.endsWith('s') ? 'moons' : 'moon'));
  if (d.length < 4 || d.length > 50 || d.split(/\s+/).length > 8) return '';
  if (/wikimedia|disambiguation|^item\b|^list\b|["“”]/i.test(d)) return '';
  return d;
}

// A name without leading words that point to a country ("Cuban peso" -> "Peso" for Cuba, "United States
// dollar" -> "Dollar"). Uses Quality.related, so "Swiss franc" -> "Franc" for Switzerland too.
function withoutCountry(name, country) {
  const cw = Quality.words(country), parts = String(name).split(' ');
  let i = 0;
  while (i < parts.length - 1 && Quality.words(parts[i]).every((w) => cw.some((c) => Quality.related(w, c)))) i++;
  const rest = parts.slice(i).join(' ');
  return i ? rest.charAt(0).toUpperCase() + rest.slice(1) : name;
}

// The kind of thing a subject is, from the labels of its Wikidata classes ("instance of"), made
// plain: "aircraft model" -> "aircraft", "natural satellite" -> "moon". Used when a description
// can't be: "Which company made the Phoenix aircraft?". Returns '' when no class says anything
// useful, when the name already says it (Mount Fuji, Wembley Stadium), or when it hints the answer.
const KIND_NAMES = {
  'automobile model': 'car', automobile: 'car', 'car model': 'car', 'motor car': 'car', 'natural satellite': 'moon', 'big city': 'city',
  'city with millions of inhabitants': 'city', 'largest city': 'city', 'association football club': 'soccer club', 'association football team': 'soccer team',
  'american football team': 'football team', 'ice hockey team': 'hockey team', 'public company': 'company', business: 'company', enterprise: 'company',
  'business enterprise': 'company', corporation: 'company', 'mobile phone': 'cell phone', 'stratovolcano': 'volcano', 'shield volcano': 'volcano',
  'home video game console': 'video game console', 'handheld game console': 'handheld game console', 'american football stadium': 'football stadium',
  'association football stadium': 'soccer stadium', 'national basketball association team': 'basketball team', 'major league baseball team': 'baseball team'
};
const VAGUE_KIND = /(^| )(entity|object|product|thing|concept|item|goods|work|attraction|heritage|listed|register|protected|property|site|group|instance|class|type|human|organism|taxon|occurrence|event|collection|subject|feature|facility|landmark|brand|line)s?( |$)/;
function kindOf(kinds, name, answer) {
  const words = (x) => String(x).toLowerCase().match(/[a-z0-9\u00c0-\u024f]{4,}/g) || [];
  const found = [];
  for (const raw of kinds || []) {
    const mapped = raw && KIND_NAMES[raw.toLowerCase()];
    if (!raw || (!mapped && /[A-Z0-9(),]/.test(raw))) continue; // proper names ("Boeing 737 family"), numbers, lists
    let k = mapped || raw.replace(/ (model|family|series|variant|version|design)$/, '');
    k = KIND_NAMES[k] || k;
    if (VAGUE_KIND.test(k) || k.length < 3 || k.length > 26 || k.split(' ').length > 3) continue;
    if (words(answer).some((w) => k.includes(w))) continue;
    const head = k.split(' ').pop(), lower = String(name).toLowerCase();
    if (lower.includes(head) || (head === 'mountain' && /^mount |^mt\.? /.test(lower))) return ''; // the name already says it
    found.push([k, mapped || k !== raw ? 0 : 1, k.length]);
  }
  found.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  return found.length ? found[0][0] : '';
}
// SPARQL for the English labels of a subject's classes (one row per class).
const KIND_LABELS = 'OPTIONAL { ?item wdt:P31 ?kindClass. ?kindClass rdfs:label ?kl. FILTER(LANG(?kl) = "en") }';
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

// ---- Natural wording ----
// Adds "the" where English needs it: "the car", "the Eiffel Tower", "the Netherlands", "the Utah Jazz",
// but not "Esperanto", "penicillin", "Mount Everest" or "France".
const MASS_NOUN = /(in|ite|ity|ism|ics|ium|gen|ogy|sis|tion|sion|ment|ness|caffeine|nicotine|morphine|quinine|cocaine)$/i;
const THE_PLACE = /\b(Sign|Bell|Mission|Strip|Boardwalk|Walk of Fame|Tower|Towers|Wall|Statue|Colosseum|Bridge|Palace|Gate|Cathedral|Basilica|Museum|Temple|Pyramid|Pyramids|Canal|House|Building|Castle|Abbey|Fort|Monument|Memorial|Arch|Dam|Bowl|War|Web|Sphinx|Kremlin|Louvre|Parthenon|Acropolis|Alhambra|Pentagon|Capitol|Mosque|Church|Chapel|Gardens|Observatory|Library|Theatre|Theater|Hall|Shrine|Lighthouse|Needle|Wheel|Center|Centre|Tomb|Mausoleum|Matterhorn|Mahal)$/;
const THE_COUNTRY = /^(United |Czech Republic|Dominican Republic|Central African|Democratic Republic|Republic of|Netherlands|Philippines|Bahamas|Gambia|Maldives|Seychelles|Comoros|Marshall Islands|Solomon Islands|Federated States|Vatican|Ivory Coast|People's Republic|Kingdom of)/;
const THE_TEAM = /(s|Sox|Jazz|Heat|Magic|Thunder|Wild|Avalanche|Lightning|Fire|Galaxy|Sky|Storm|Fever|Liberty|Lynx|Mercury|Sparks|Dream|Sun)$/;
// Countries that share a name with a US state are named in full, so "Georgia" isn't mistaken for the state.
const STATE_NAMES = ['Georgia'];
function the(n, kind) {
  n = String(n);
  if (/^(the|a|an) /i.test(n)) return n;
  if (kind === 'country') return STATE_NAMES.includes(n) ? 'the country of ' + n : THE_COUNTRY.test(n) ? 'the ' + n : n;
  // Dishes: "the Buffalo wing", "the Cobb salad", but "Monterey Jack", "Coca-Cola".
  if (kind === 'food') return /^[a-z]/.test(n) || / [a-z]+$/.test(n) ? 'the ' + n : n;
  if (kind === 'team') return THE_TEAM.test(n) && !/\b(F\.?C\.?|A\.?C\.?|S\.?C\.?|CF|FC)$/.test(n) ? 'the ' + n : n;
  if (/^[a-z]/.test(n)) return MASS_NOUN.test(n) ? n : 'the ' + n; // a common noun: "the car", but "penicillin"
  if (/ of /.test(n) || THE_PLACE.test(n)) return 'the ' + n;
  return n;
}
// "was" or "were": "The Beach Boys were formed", "Nirvana was formed".
// Events and movements take "the" when named by what they were ("the Million Man March", "the Me Too
// movement", "the Stonewall riots", "the civil rights movement"), not when named like a slogan
// ("Black Lives Matter").
const theEvent = (n) => (/^the /i.test(n) ? n : /^(March|Battle|Siege|Occupation|Assassination|Freedom Summer$)\b/.test(n) ? 'the ' + n : /\b(movement|march|marches|protests?|riots?|rally|rallies|strike|boycott|uprising|rebellion|sit-ins?|massacre|party|revolution|campaign|demonstrations?|occupation|walkout|parade|crusade|insurrection|attack|attacks)$/i.test(n) ? 'the ' + n : n);
const wasWere = (n) => (/^The .+s$/.test(n) ? 'were' : 'was');
// Every topic's best-known subjects count as easy: the "very famous" end of a topic's range is capped
// at the fame of its 5th best-known subject. So a topic whose subjects are all covered by fewer
// Wikipedia editions than expected still offers easy questions, and every category can fill
// questions 1-5.
const easyRange = ([lo, hi] = [30, 220], values) => {
  const top = values.filter((v) => v > 0).sort((a, b) => b - a);
  const fifth = top.length ? top[Math.min(4, top.length - 1)] : hi;
  return [lo, Math.max(lo * 1.5, Math.min(hi, fifth))];
};

// ---- Familiar to American players ----
// Fame is measured worldwide, but players are American: an American subject feels more familiar than
// its worldwide fame suggests, and other countries' subjects less so. So only world-famous non-US
// subjects (the Eiffel Tower, Paris, the Mona Lisa) stay among the easy questions, while mid-fame ones
// (SSC Napoli, a Polish castle) move to later questions, and American subjects move earlier.
// us: 1 = American subject, 0 = not, undefined = the topic has no country (moons, elements) or is
// American-only already (movies, music, TV).
// In topics whose answer is a country ("In which country is ...?"), an American subject just makes the
// answer "United States", so it is not made easier.
function familiar(o, us, answerIsCountry) {
  if (us === undefined || us === null || us === '' || Number.isNaN(+us)) return o;
  if (+us) return answerIsCountry ? o : Math.pow(o, 1.25);
  return Math.min(1, 0.12 + Math.pow(o, 0.55));
}
// Foreign subjects less known worldwide than this (0 = most famous, 1 = least) are left out altogether:
// an American player has little chance with an obscure foreign stadium or church even at question 15.
// Hard questions then come from lesser-known American subjects and world-famous foreign ones.
// Two checks: by worldwide coverage when questions are built (top quarter of the topic), then by
// English Wikipedia page views: everything a player must know needs about 2,600+ views a day (the
// level of Big Ben or the Colosseum), whatever the topic. Both are needed: Arjuna and the Mahabharata
// get many English page views from readers in India, and Esperanto is covered by almost every Wikipedia.
const FOREIGN_MAX = 0.25, FOREIGN_MAX_VIEWS = 0.12;
const tooObscureAbroad = (o, us, max = FOREIGN_MAX) => us !== undefined && us !== null && us !== '' && !+us && o > max;
// SPARQL that marks each row 1 if the subject is American (pattern uses ?item and/or ?val), else 0.
const usFlag = (pattern, as = '?us') => (pattern ? `BIND(IF(EXISTS { ${pattern} }, 1, 0) AS ${as})` : '');
const US = 'wd:Q30';
// Products are things people use (cars, phones, consoles), not spacecraft or space probes.
// (Also not currencies, stadiums, buildings or bridges, which Wikidata sometimes lists with a maker.)
const NOT_SPACECRAFT = 'FILTER NOT EXISTS { ?item wdt:P31 ?craft. VALUES ?craft { wd:Q40218 wd:Q26529 wd:Q8142 wd:Q483110 wd:Q41176 wd:Q12280 } }';
// English Wikipedia article title of a subject, used to look up how often English-speaking readers
// visit it (see rateByViews below).
const enTitle = (v = '?item', as = 'enI') => `OPTIONAL { ?${as}Page schema:about ${v}; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?${as}. }`;
// Marks a question to be re-rated by English Wikipedia page views. titles: the articles a player must
// know to answer (e.g. both "Computer mouse" and "Douglas Engelbart"); base and span: the difficulty
// range for this kind of question; answerIsCountry: see familiar().
// Records the people and things a question is about (Wikidata ids), so games can avoid using the
// same ones over and over (see Ladder.subjectsOf).
const about = (q, ...ids) => { if (q) q.e = ids.filter(Boolean); return q; };
function rate(q, titles, base, span, us, answerIsCountry) {
  if (!q) return q;
  const en = titles.filter(Boolean);
  if (en.length) q.f = { en, b: base, s: span, c: answerIsCountry ? 1 : 0 };
  if (us !== undefined && us !== null && us !== '' && q.us === undefined) q.us = +us;
  return q;
}
// Countries ordered by how familiar they are to American players (not by worldwide coverage). The
// first group is very familiar, the second fairly familiar; every other country comes after these,
// in order of worldwide fame. Used for capitals, currencies, continents and languages.
const FAMILIAR_COUNTRIES = [
  ['Q30', 'Q16', 'Q96', 'Q145', 'Q142', 'Q183', 'Q38', 'Q29', 'Q17', 'Q148', 'Q159', 'Q408', 'Q155', 'Q668', 'Q79', 'Q27', 'Q41', 'Q801', 'Q884', 'Q241', 'Q766'],
  ['Q414', 'Q298', 'Q419', 'Q739', 'Q717', 'Q55', 'Q31', 'Q39', 'Q40', 'Q34', 'Q20', 'Q35', 'Q33', 'Q45', 'Q36', 'Q212', 'Q43', 'Q794', 'Q796', 'Q889',
    'Q843', 'Q851', 'Q881', 'Q869', 'Q928', 'Q252', 'Q258', 'Q114', 'Q1033', 'Q664', 'Q786', 'Q790', 'Q423', 'Q189', 'Q1028', 'Q778', 'Q800', 'Q334',
    'Q865', 'Q213', 'Q28', 'Q115', 'Q858', 'Q810', 'Q822', 'Q878', 'Q774', 'Q218']
];
// How unfamiliar each country is to American players, 0 to 1: very familiar 0-0.15, fairly familiar
// 0.2-0.45, all others 0.5-1. list is sorted by worldwide fame.
function countryFamiliarity(list) {
  const [A, B] = FAMILIAR_COUNTRIES, o = new Map();
  const spread = (ids, lo, hi) => ids.forEach((id, j) => o.set(id, lo + ((hi - lo) * j) / Math.max(1, ids.length - 1)));
  spread(A, 0, 0.15);
  spread(B, 0.2, 0.45);
  spread(list.map((e) => e.id).filter((id) => !o.has(id)), 0.5, 1);
  return (e) => o.get(e.id);
}
// The least familiar 40% of the remaining countries (familiarity above 0.8) are left out altogether.
const COUNTRY_MAX = 0.8;
function familiarCountries(list) {
  const known = countryFamiliarity(list);
  return list.filter((e) => known(e) <= COUNTRY_MAX);
}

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
    const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, answers: new Set(), n: +r.n || 0, vn: 0 };
    e.answers.add(r.valLabel);
    e.vn = Math.max(e.vn, +r.vn || 0);
    if (r.us !== undefined) e.us = Math.max(e.us || 0, +r.us || 0);
    if (r.enI) e.enI = r.enI;
    if (r.enV) e.enV = r.enV;
    e.valId = qid(r.val);
    if (r.itemDescription) e.desc = r.itemDescription;
    if (r.kl) (e.kinds = e.kinds || new Set()).add(r.kl);
    if (r.valDescription) e.valDesc = r.valDescription;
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

// Simple "subject -> one fact" topics. Each topic asks both ways round: q(subject) asks for the fact
// ("Who painted the Mona Lisa?"), and rev(fact) asks which of four subjects has it ("Which of these
// paintings is by Leonardo da Vinci?"). Reverse questions are always fair because every wrong choice
// is a subject whose single known fact is different.
// Difficulty = base (how hard this kind of question is for
// the most famous subjects) + span x how obscure the subject is. Small fixed sets where every subject
// is widely covered (countries, US states, Olympics) use the subject's rank within the set instead.
const COUNTRY = { classes: ['Q3624078'], min: 0, countries: true, extra: 'FILTER NOT EXISTS { ?item wdt:P576 ?end }' };
// How each topic tells whether a subject is American (see familiar()). [pattern, answer is a country].
// Topics not listed have no country (moons, elements, animals, video games, which Americans know
// whatever their origin) or are American-only already (movies, TV, music, US states).
const US_LINK = {
  landmarks: [`?item wdt:P17 ${US}.`, true],
  mountains: [`?item wdt:P17 ${US}.`, true],
  cities: [`?item wdt:P17 ${US}.`, true],
  islands: [`?item wdt:P17 ${US}.`, true],
  food: [`?item wdt:P495 ${US}.`, true],
  cheeses: [`?item wdt:P495 ${US}.`, true],
  drinks: [`?item wdt:P495 ${US}.`, true],
  'athlete countries': [`?item wdt:P27 ${US}.`, true],
  paintings: [`?val wdt:P27 ${US}.`],
  sculptures: [`?val wdt:P27 ${US}.`],
  books: [`?val wdt:P27 ${US}.`],
  inventions: [`?val wdt:P27 ${US}.`],
  athletes: [`?item wdt:P27 ${US}.`],
  olympics: [`?val wdt:P17 ${US}.`],
  architecture: [`?item wdt:P17 ${US}.`],
  stadiums: [`?item wdt:P17 ${US}.`],
  'team cities': [`?item wdt:P17 ${US}.`],
  founders: [`{ ?item wdt:P17 ${US}. } UNION { ?val wdt:P27 ${US}. }`],
  products: [`{ ?item wdt:P495 ${US}. } UNION { ?val wdt:P17 ${US}. }`],
  'fictional characters': [`?val wdt:P495 ${US}.`],
  franchises: [`?val wdt:P495 ${US}.`]
};
// Only keep answers that are cities (not boroughs or districts).
 // American cities (city in the US, city, big city, city with millions, metropolis).
const US_CITY_CLASSES = ['Q1093829', 'Q515', 'Q1549591', 'Q1637706', 'Q200250'];
const US_CITY = `?val wdt:P17 wd:Q30; wdt:P31 ?vc. VALUES ?vc { ${US_CITY_CLASSES.map((c) => 'wd:' + c).join(' ')} }`;
const CITY_ONLY = '?val wdt:P31 ?vc. VALUES ?vc { wd:Q515 wd:Q1549591 wd:Q1637706 wd:Q200250 wd:Q5119 }';
// Movies, TV and music use American films, shows, actors, artists and composers only (Q30 = United States).
const US_FILM = '?item wdt:P495 wd:Q30.';                 // film, TV series or musical made in the US
// American composer (listed as a composer), and not a pop song or single.
const US_COMPOSER = '?val wdt:P27 wd:Q30; wdt:P106 wd:Q36834. FILTER NOT EXISTS { ?item wdt:P31 ?pop. VALUES ?pop { wd:Q7366 wd:Q134556 } }';
const US_ARTIST = '?val (wdt:P27|wdt:P495) wd:Q30.';      // American singer (citizenship) or US band (origin)
// The people in a topic must really be that kind of person, so "Which of these athletes" only offers
// athletes, and "Which of these musicians" only musicians (not, say, a band's manager).
// "Who painted / wrote / directed...": the answer must be a person, not a workshop, studio or company.
const IS_PERSON = ' ?val wdt:P31 wd:Q5.';
const IS_ATHLETE = 'FILTER EXISTS { ?item wdt:P106/wdt:P279* wd:Q2066131 }';
const IS_MUSICIAN = 'FILTER EXISTS { ?item wdt:P106 ?mjob. ?mjob wdt:P279* ?mtop. VALUES ?mtop { wd:Q639669 wd:Q177220 wd:Q2252262 wd:Q753110 } }';
// Acting occupations: actor, film actor, television actor, stage actor, voice actor, character actor.
const ACTING = ['Q33999', 'Q10800557', 'Q10798782', 'Q2259451', 'Q2405480', 'Q948329'];
// Topics whose answer is itself a subject players remember (a painter, singer, author, band, company,
// work), so it counts towards "the same star keeps coming back" (see Ladder.subjectsOf). In other
// topics the answer is a category such as a country, state, sport or planet.
const SUBJECT_ANSWERS = new Set(['paintings', 'classical', 'albums', 'songs', 'tv', 'videogames', 'architecture', 'founders', 'films', 'books',
  'fictional characters', 'band members', 'musicals', 'sculptures', 'products', 'inventions', 'franchises', 'celebrity couples']);
const TOPICS = [
  { id: 'capitals', rev: (a) => `${a} is the capital of which country?`, ...COUNTRY, prop: 'P36', q: (n) => `What is the capital of ${the(n, 'country')}?`, base: 1, span: 9, skip: (e) => e.answer.includes(e.name) },
  // Currency names often start with the country's adjective ("Cuban peso", "United States dollar"),
  // which would give the answer away: forward questions show them without it ("Peso", "Dollar"), and
  // reverse questions that name it ("Which country uses the Cuban peso?") are rejected by Quality.
  { id: 'currencies', rev: (a) => `Which of these countries uses the ${a}?`, ...COUNTRY, prop: 'P38', q: (n) => `What is the official currency of ${the(n, 'country')}?`,
    plain: (currency, country) => withoutCountry(currency, country), base: 4, span: 6 },
  { id: 'continents', rev: (a) => `Which of these countries is in ${a}?`, ...COUNTRY, prop: 'P30', q: (n) => `On which continent is ${the(n, 'country')}?`, base: 1, span: 6 },
  { id: 'languages', rev: (a) => `In which of these countries is ${a} an official language?`, ...COUNTRY, prop: 'P37', q: (n) => `What is the official language of ${the(n, 'country')}?`, base: 3, span: 6 },
  { id: 'landmarks', rev: (a) => `Which of these landmarks is in ${the(a, 'country')}?`, classes: ['Q570116', 'Q4989906', 'Q12518', 'Q16560', 'Q1081138'], prop: 'P17', min: 40, q: (n) => `In which country is ${the(n)}?`, qk: (n, k) => `In which country is the ${k} known as ${the(n)}?`, base: 1, span: 8 },
  { id: 'mountains', rev: (a) => `Which of these mountains is in ${the(a, 'country')}?`, fame: [30, 150], classes: ['Q8502'], prop: 'P17', min: 35, q: (n) => `In which country is ${the(n)}?`, qk: (n, k) => `In which country is the ${k} known as ${the(n)}?`, base: 5, span: 5 },
  { id: 'paintings', rev: (a) => `Which of these paintings is by ${a}?`, fame: [20, 130], classes: ['Q3305213'], prop: 'P170', min: 25, extra: IS_PERSON, q: (n) => `Who painted "${n}"?`, base: 4, span: 6 },
  { id: 'classical', rev: (a) => `Which of these classical pieces did ${a} compose?`, fame: [12, 70], classes: ['Q105543609', 'Q2188189'], prop: 'P86', min: 12, extra: US_COMPOSER, q: (n) => `Who composed the classical piece "${n}"?`, base: 5, span: 5 },
  { id: 'albums', rev: (a) => `Which of these albums is by ${a}?`, fame: [30, 120], classes: ['Q482994'], prop: 'P175', min: 35, extra: US_ARTIST, q: (n) => `Which artist released the album "${n}"?`, base: 3, span: 6 },
  { id: 'songs', rev: (a) => `Which of these songs did ${a} record?`, fame: [30, 120], classes: ['Q7366', 'Q134556'], prop: 'P175', min: 40, extra: US_ARTIST, q: (n) => `Which artist recorded the song "${n}"?`, base: 2, span: 6 },
  { id: 'tv', rev: (a) => `Which of these TV series did ${a} create?`, fame: [40, 130], classes: ['Q5398426'], prop: 'P170', min: 50, extra: US_FILM + IS_PERSON, q: (n) => `Who created the TV series "${n}"?`, base: 4, span: 6 },
  { id: 'videogames', rev: (a) => `Which of these video games did ${a} develop?`, fame: [30, 110], classes: ['Q7889'], prop: 'P178', min: 40, q: (n) => `Which company developed the video game "${n}"?`, base: 4, span: 6 },
  { id: 'moons', rev: (a) => `Which of these moons orbits ${a}?`, fame: [12, 80], classes: ['Q2537'], prop: 'P397', min: 15, q: (n) => `Which planet does ${n} orbit?`, base: 4, span: 6, only: (a) => PLANETS.includes(a), skip: (e) => e.name === 'Moon' },
  { id: 'olympics', rev: (a) => `Which of these Olympic Games were held in ${a}?`, classes: ['Q159821', 'Q82414'], prop: 'P276', min: 0, byRank: true, q: (n) => `Which city hosted the ${n}?`, base: 3, span: 7 },
  { id: 'architecture', rev: (a) => `Which of these buildings did ${a} design?`, prop: 'P84', min: 40, extra: IS_PERSON, q: (n) => `Who was the architect of ${the(n)}?`, qd: (n, d) => `Who was the architect of the ${d} known as ${the(n)}?`, qk: (n, k) => `Who was the architect of the ${k} known as ${the(n)}?`, revDescribed: true, base: 6, span: 4 },
  { id: 'founders', rev: (a) => `Which of these did ${a} found?`, prop: 'P112', min: 50, extra: '?val wdt:P31 wd:Q5.', q: (n) => `Who founded ${the(n)}?`, qd: (n, d) => `Who founded the ${d} known as ${the(n)}?`, qk: (n, k) => `Who founded the ${k} known as ${the(n)}?`, revDescribed: true, base: 3, span: 7 },
  { id: 'films', rev: (a) => `Which of these films did ${a} direct?`, classes: ['Q11424'], prop: 'P57', min: 50, extra: US_FILM + IS_PERSON, q: (n) => `Who directed the film "${n}"?`, base: 4, span: 6 },
  { id: 'books', rev: (a) => `Which of these did ${a} write?`, classes: ['Q7725634'], prop: 'P50', min: 35, extra: IS_PERSON, q: (n) => `Who wrote "${n}"?`, qd: (n, d) => `Who wrote the ${d} "${n}"?`, base: 3, span: 7 },
  { id: 'food', rev: (a) => `Which of these dishes comes from ${the(a, 'country')}?`, fame: [20, 140], classes: ['Q746549'], prop: 'P495', min: 25, q: (n) => `Which country gave the world ${n}?`, qk: (n, k) => `Which country gave the world the ${k} known as ${n}?`, base: 1, span: 8 },
  // ---- Added topics ----
  { id: 'us states', rev: (a) => `${a} is the capital of which US state?`, classes: ['Q35657'], prop: 'P36', min: 0, byRank: true, q: (n) => `What is the capital of the state of ${n}?`, base: 2, span: 7, skip: (e) => e.answer.includes(e.name) },
  { id: 'cities', rev: (a) => `Which of these cities is in ${the(a, 'country')}?`, classes: ['Q1549591', 'Q1637706', 'Q515'], prop: 'P17', min: 100, q: (n) => `In which country is the city of ${n}?`, base: 1, span: 8 },
  { id: 'islands', rev: (a) => `Which of these islands belongs to ${the(a, 'country')}?`, classes: ['Q23442'], prop: 'P17', min: 40, q: (n) => `Which country does ${n} belong to?`, qk: (n, k) => `Which country does the ${k} known as ${n} belong to?`, base: 4, span: 6 },
  { id: 'athletes', rev: (a) => `Which of these athletes is best known for ${a}?`, classes: ['Q5'], prop: 'P641', min: 60, extra: IS_ATHLETE, q: (n) => `Which sport is ${n} best known for?`, base: 1, span: 7 },
  { id: 'athlete countries', rev: (a) => `Which of these athletes competed for ${the(a, 'country')}?`, classes: ['Q5'], prop: 'P1532', min: 60, extra: IS_ATHLETE, q: (n) => `Which country did ${n} compete for?`, base: 3, span: 6 },
  { id: 'fictional characters', rev: (a) => `Which of these characters appears in ${a}?`, fame: [20, 90], classes: ['Q95074', 'Q15632617', 'Q15773347', 'Q3658341', 'Q1114461', 'Q15711870'], prop: 'P1441', min: 30, q: (n) => `Which of these does the character ${n} appear in?`, base: 1, span: 8 },
  // More American music: which band a musician belonged to, and the US state a musician was born in.
  // Membership is read both ways (the musician's "member of" and the band's member list), so a
  // musician in more than one band is reliably spotted and skipped.
  { id: 'band members', rev: (a) => `Which of these musicians was a member of ${a}?`, fame: [40, 160], classes: ['Q5'], prop: 'P463|^wdt:P527', min: 40, extra: '?val wdt:P31 ?bc. VALUES ?bc { wd:Q215380 wd:Q5741069 } ?val wdt:P495 wd:Q30. ?item wdt:P27 wd:Q30. ' + IS_MUSICIAN, q: (n) => `Which band was ${n} a member of?`, base: 2, span: 7 },
  { id: 'musician states', rev: (a) => `Which of these musicians was born in ${a}?`, fame: [50, 200], classes: ['Q5'], prop: 'P19/wdt:P131*', min: 50, extra: '?val wdt:P31 wd:Q35657. ?item wdt:P106 ?job. VALUES ?job { wd:Q177220 wd:Q639669 wd:Q488205 wd:Q2252262 }', q: (n) => `In which US state was the musician ${n} born?`, base: 3, span: 6 },
  { id: 'musicals', rev: (a) => `Which of these musicals did ${a} write the music for?`, fame: [12, 60], classes: ['Q2743'], prop: 'P86', min: 15, extra: US_FILM + IS_PERSON, q: (n) => `Who wrote the music for the musical "${n}"?`, base: 5, span: 5 },
  { id: 'sculptures', rev: (a) => `Which of these sculptures is by ${a}?`, fame: [15, 90], classes: ['Q860861'], prop: 'P170', min: 20, extra: IS_PERSON, q: (n) => `Who sculpted "${n}"?`, base: 5, span: 5 },
  // American bands: the US state where the band was formed (its city of formation, traced up to its state).
  { id: 'bands', rev: (a) => `Which of these bands was formed in ${a}?`, fame: [30, 130], classes: ['Q215380', 'Q5741069'], prop: 'P740/wdt:P131*', min: 30, extra: '?val wdt:P31 wd:Q35657. ?item wdt:P495 wd:Q30.', q: (n) => `In which US state ${wasWere(n)} ${n} formed?`, base: 3, span: 6 },
  { id: 'tv networks', rev: (a) => `Which of these shows first aired on ${a}?`, fame: [40, 130], classes: ['Q5398426'], prop: 'P449', min: 40, extra: US_FILM, q: (n) => `Which network first aired "${n}"?`, base: 4, span: 6 },
  { id: 'stadiums', rev: (a) => `Which of these stadiums is in ${a}?`, fame: [25, 100], classes: ['Q483110'], prop: 'P131', min: 30, extra: CITY_ONLY, q: (n) => `In which city is ${the(n)}?`, qk: (n, k) => `In which city is the ${k} known as ${the(n)}?`, base: 4, span: 6 },
  { id: 'team cities', rev: (a) => `Which of these teams is based in ${a}?`, fame: [30, 130], classes: ['Q13393265', 'Q17156793', 'Q4498974', 'Q13027888', 'Q476028'], prop: 'P159|wdt:P131', min: 40, extra: CITY_ONLY, q: (n) => `In which city ${the(n, 'team').startsWith('the ') ? 'are' : 'is'} ${the(n, 'team')} based?`, qk: (n, k) => `In which city is the ${k} known as ${the(n, 'team')} based?`, base: 3, span: 6 },
  { id: 'products', rev: (a) => `Which of these did ${a} make?`, fame: [25, 120], prop: 'P176', min: 40, extra: '?val wdt:P31 ?vt. VALUES ?vt { wd:Q4830453 wd:Q783794 wd:Q891723 wd:Q6881511 } ' + NOT_SPACECRAFT, q: (n) => `Which company made the ${n}?`, qd: (n, d) => `Which company made the ${d} known as the ${n}?`, qk: (n, k) => `Which company made the ${n} ${k}?`, kindFirst: true, revDescribed: true, base: 1, span: 8 },
  // History: who invented or discovered something famous (one credited person only).
  // Skips inventions credited only to someone far less famous than the invention itself (e.g. the car
  // credited to an early steam-vehicle builder), which usually means the credit is disputed.
  { id: 'inventions', fame: [40, 200], prop: 'P61', min: 50, maxRatio: 2.5, extra: '?val wdt:P31 wd:Q5. FILTER NOT EXISTS { ?item wdt:P31 wd:Q11344 }', q: (n) => `Who is credited with inventing or discovering ${the(n)}?`, qd: (n, d) => `Who is credited with inventing or discovering the ${d} known as ${the(n)}?`, qk: (n, k) => `Who is credited with inventing or discovering the ${k} known as ${the(n)}?`,
    rev: (a) => { const plural = /(brothers|sisters)$/i.test(a); return `Which of these ${plural ? 'are' : 'is'} ${plural && !/^the /.test(a) ? 'the ' + a : a} credited with inventing or discovering?`; },
    revDescribed: true, base: 2, span: 7 },
  { id: 'cheeses', rev: (a) => `Which of these cheeses comes from ${the(a, 'country')}?`, fame: [12, 60], classes: ['Q10943'], classProp: 'wdt:P31|wdt:P279', prop: 'P495', min: 15, q: (n) => `Which country does ${/cheese/i.test(n) ? n : n + ' cheese'} come from?`, base: 3, span: 6 },
  { id: 'drinks', rev: (a) => `Which of these drinks comes from ${the(a, 'country')}?`, fame: [20, 120], classes: ['Q40050', 'Q154', 'Q282', 'Q44', 'Q134768', 'Q56139'], classProp: 'wdt:P31|wdt:P279', prop: 'P495', min: 25, q: (n) => `Which country gave the world ${n}?`, qk: (n, k) => `Which country gave the world the ${k} known as ${n}?`, base: 2, span: 7 },
  // ---- American life and pop culture ----
  // Where American sitcoms are set ("In which city is the sitcom "Frasier" set?"), real US cities only.
  { id: 'sitcoms', rev: (a) => `Which of these sitcoms is set in ${a}?`, fame: [15, 90], classes: ['Q5398426'], prop: 'P840', min: 15,
    extra: US_FILM + ' ?item wdt:P136 wd:Q170238. ' + US_CITY, q: (n) => `In which city is the sitcom "${n}" set?`, base: 2, span: 7 },
  // Which franchise a character comes from ("Which franchise does the character Darth Vader come from?").
  { id: 'franchises', rev: (a) => `Which of these characters comes from the ${a} franchise?`, fame: [30, 150], classes: ['Q95074', 'Q1114461', 'Q15632617'], prop: 'P8345', min: 30,
    q: (n) => `Which franchise does the character ${n} come from?`, base: 1, span: 7 },
  // Famous American couples ("Who has been married to Beyoncé?"). Only people with one known spouse.
  { id: 'celebrity couples', rev: (a) => `Which of these celebrities has been married to ${a}?`, fame: [60, 220], prop: 'P26', min: 60,
    extra: '?item wdt:P31 wd:Q5; wdt:P27 wd:Q30. ?val wdt:P31 wd:Q5. ?val wdt:P27 wd:Q30; wikibase:sitelinks ?spouseLinks. FILTER(?spouseLinks >= 60)',
    q: (n) => `Who has been married to ${n}?`, base: 3, span: 6 }
];

function topicQuery(t) {
  const cls = t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item ${t.classProp || 'wdt:P31'} ?cls.` : '';
  const vn = t.maxRatio ? '?val wikibase:sitelinks ?vn.' : '';
  const us = US_LINK[t.id];
  return `SELECT ?item ?itemLabel ?val ?valLabel ?n${t.maxRatio ? ' ?vn' : ''}${us ? ' ?us' : ''} ?enI ?enV${t.qd || t.revDescribed ? ' ?itemDescription ?valDescription' : ''}${t.qk ? ' ?kl' : ''} WHERE { ?item wdt:${t.prop} ?val. ${cls} ` +
    `?item wikibase:sitelinks ?n. FILTER(?n >= ${t.min}) ${vn} ${t.extra || ''} ${usFlag(us && us[0])} ${enTitle()} ${enTitle('?val', 'enV')} ${t.qk ? KIND_LABELS : ''} ${LABELS} }`;
}

// Forward question text: say what the subject is when its name alone may not. Proper names only
// (everyday things like "the telephone" need no introduction). Topics with qd use a Wikidata
// description ("the moon of Mars known as Deimos"); those with qk the kind ("the Phoenix aircraft").
// kindFirst topics prefer the short kind.
function subjectText(t, e) {
  if (!/^[A-Z0-9"']/.test(e.name)) return t.q(e.name);
  const d = () => (t.qd ? describe(e.desc, e.name, e.answer) : '');
  const k = () => (t.qk ? kindOf(e.kinds, e.name, e.answer) : '');
  if (t.kindFirst) { const kk = k(); if (kk) return t.qk(e.name, kk); const dd = d(); return dd ? t.qd(e.name, dd) : t.q(e.name); }
  const dd = d(); if (dd) return t.qd(e.name, dd);
  const kk = k(); return kk ? t.qk(e.name, kk) : t.q(e.name);
}

function buildTopic(t, rows, out) {
  let list = single(rows);
  if (t.skip) list = list.filter((e) => !t.skip(e));
  if (t.only) list = list.filter((e) => t.only(e.answer));
  if (t.maxRatio) list = list.filter((e) => e.vn && e.n <= t.maxRatio * e.vn);
  const R = easyRange(t.fame, list.map((e) => e.n));
  const answerIsCountry = !!(US_LINK[t.id] && US_LINK[t.id][1]);
  // How little known each subject is worldwide (0-1), then how unfamiliar to American players.
  const known = t.countries ? countryFamiliarity(list) : null;
  list.forEach((e, i) => { e.world = t.byRank ? rankOf(i, list.length) : obscurity(e.n, R); });
  // Foreign subjects that aren't well known worldwide are left out altogether (also as wrong choices).
  if (!known) list = list.filter((e) => !tooObscureAbroad(e.world, e.us));
  else list = familiarCountries(list);
  const o = (e) => (known ? known(e) : familiar(e.world, e.us, answerIsCountry));
  const all = list.map((e) => e.answer);
  const subjects = (e) => (SUBJECT_ANSWERS.has(t.id) || t.subjectAnswers ? [e.id, e.valId] : [e.id]);
  const tag = (q, e) => { if (q && e.us !== undefined) q.us = +e.us; if (q) q.e = subjects(e); return q; };
  // Re-rated later by page views of both the subject and its answer (fixed sets keep their ranking).
  const byViews = !known && !t.byRank;
  const rt = (q, e, base) => (byViews ? rate(q, [e.enI, e.enV], base, t.span, e.us, answerIsCountry) : q);
  list.forEach((e, i) => {
    // "In which country is <American landmark>?" is always "United States" for an American player,
    // so American subjects get "In which US state...?" questions instead (see "us places").
    if (answerIsCountry && +e.us) return;
    // Say what the subject is when its name alone may not ("the moon of Mars known as Deimos").
    const shown = (x) => (t.plain ? t.plain(x.answer, x.name) : x.answer);
    out.push(rt(tag(make(subjectText(t, e), shown(e), [near(list, i, 25).map(shown), list.map(shown)], e.id, t.base + t.span * o(e), t.id), e), e, t.base));
  });
  if (t.rev) list.forEach((e, i) => {
    const others = (pool) => pool.filter((x) => x.answer !== e.answer).map((x) => x.name);
    // ...and who the person or company is ("the American astronomer Asaph Hall").
    const dv = t.revDescribed && !/(brothers|sisters)$/i.test(e.answer) ? describe(e.valDesc, e.answer, e.name) : '';
    out.push(rt(tag(make(t.rev(dv ? `the ${dv} ${e.answer}` : e.answer), e.name, [others(near(list, i, 25)), others(list)], e.id,
      t.base + 0.5 + t.span * o(e), t.id), e), e, t.base + 0.5));
  });
}

// Topics that need their own query or question style.
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const ANIMAL_CLASSES = { Q5113: 'Bird', Q7377: 'Mammal', Q10908: 'Amphibian', Q127282: 'Fish', Q25371: 'Fish', Q10811: 'Reptile' };
const ANIMAL_PRIORITY = ['Bird', 'Mammal', 'Amphibian', 'Fish', 'Reptile']; // birds also sit under reptiles in some taxonomies

const DECADES = [[1980, '80s music'], [1990, '90s music'], [2000, '2000s music']];
// Broad music genres, grouped into families. Wrong choices always come from other families,
// so a question never offers two genres the artist could both fairly be called.
const GENRES = {
  Q11399: ['Rock', 'rock'], Q11366: ['Alternative rock', 'rock'], Q11365: ['Grunge', 'rock'], Q3071: ['Punk rock', 'rock'], Q38848: ['Heavy metal', 'rock'],
  Q37073: ['Pop', 'pop'], Q11401: ['Hip hop', 'hip hop'], Q83440: ['Country', 'country'], Q43343: ['Folk', 'folk'],
  Q8341: ['Jazz', 'jazz'], Q9759: ['Blues', 'blues'],
  Q131272: ['Soul', 'soul'], Q45981: ['R&B', 'soul'], Q164444: ['Funk', 'soul'], Q58339: ['Disco', 'soul']
};
const yearChoices = (y, spread) => { const out = []; for (let k = -spread; k <= spread; k++) if (k && y + k <= new Date().getFullYear()) out.push(String(y + k)); return out; };
const fmt = (x) => Math.round(x).toLocaleString('en-US');
// Wrong numbers: far apart for easier questions, closer together for harder ones.
function numberChoices(x, d, roundTo, show) {
  const factors = d >= 8 ? [0.88, 0.94, 1.07, 1.13] : [0.7, 0.82, 1.2, 1.35];
  const seen = new Set([Math.round(x / roundTo) * roundTo]), out = [];
  for (const f of factors) { const v = Math.round((x * f) / roundTo) * roundTo; if (v > 0 && !seen.has(v)) { seen.add(v); out.push(show(v)); } }
  return out;
}
// American places asked by state ("us places" below): kind of place -> [topic, plural noun,
// fame range (language editions), base difficulty, span]. Earlier kinds win when a place has several.
const US_PLACE_TOPICS = {
  Q570116: ['landmarks', 'landmarks', [25, 150], 1, 8], Q4989906: ['landmarks', 'landmarks', [25, 150], 1, 8],
  Q12518: ['landmarks', 'landmarks', [25, 150], 1, 8], Q16560: ['landmarks', 'landmarks', [25, 150], 1, 8],
  Q1081138: ['landmarks', 'landmarks', [25, 150], 1, 8],
  Q483110: ['stadiums', 'stadiums', [20, 90], 3, 6],
  Q8502: ['mountains', 'mountains', [20, 100], 3, 6],
  Q23442: ['islands', 'islands', [20, 100], 3, 6],
  Q1549591: ['cities', 'cities', [40, 220], 1, 8], Q515: ['cities', 'cities', [40, 220], 1, 8], Q1093829: ['cities', 'cities', [40, 220], 1, 8]
};
// American food and drink kinds -> topic (earlier kinds win): cheese, dish, food, drinks.
const US_FOOD_KINDS = { Q10943: ['cheeses'], Q746549: ['food'], Q2095: ['food'], Q40050: ['drinks'], Q154: ['drinks'], Q44: ['drinks'] };
// Kinds of company (business, company, public company, enterprise).
const COMPANY = 'VALUES ?vt { wd:Q4830453 wd:Q783794 wd:Q891723 wd:Q6881511 }';
const DRINK_CLASSES = ['Q40050', 'Q154', 'Q282', 'Q44', 'Q134768', 'Q56139'];
// American landmark kinds -> [topic, what to call it]. Earlier kinds win when a place has several.
const LANDMARK_KINDS = {
  Q5003624: ['monuments', 'memorial'], Q179700: ['monuments', 'statue'], Q4989906: ['monuments', 'monument'],
  Q12518: ['landmarks', 'tower'], Q12280: ['landmarks', 'bridge'], Q16560: ['landmarks', 'palace'], Q570116: ['landmarks', 'landmark'], Q1081138: ['landmarks', 'historic site']
};
const SPECIAL = [
  {
    // How: "How tall is Mount Everest?" (height in meters, shown with feet). Feeds the mountains topic.
    id: 'mountain heights',
    topics: ['mountains'],
    query: `SELECT ?item ?itemLabel ?h ?n ?us ?enI WHERE { ?item wdt:P31 wd:Q8502; wikibase:sitelinks ?n. FILTER(?n >= 35)
      ?item p:P2044/psn:P2044/wikibase:quantityAmount ?h. ${usFlag(`?item wdt:P17 ${US}.`)} ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !(+r.h > 100)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, hs: [], n: +r.n || 0, us: r.us, en: r.enI };
        e.hs.push(+r.h); map.set(r.item, e);
      }
      const show = (m) => `${fmt(m)} m (${fmt(m * 3.28084)} ft)`;
      const R = easyRange([30, 150], [...map.values()].map((e) => e.n));
      for (const e of map.values()) {
        const lo = Math.min(...e.hs), hi = Math.max(...e.hs);
        if (hi - lo > lo * 0.01) continue; // sources disagree: skip
        if (tooObscureAbroad(obscurity(e.n, R), e.us)) continue;
        const d = 6 + 4 * familiar(obscurity(e.n, R), e.us);
        out.push(rate(make(`How tall is ${the(e.name)}?`, show(Math.round(hi)), [numberChoices(hi, d, 10, show)], e.id, d, 'mountains'), [e.en], 6, 4, e.us));
      }
    }
  },
  {
    // How: "About how many people can Wembley Stadium hold?" Feeds the stadiums topic.
    id: 'stadium capacity',
    topics: ['stadiums'],
    query: `SELECT ?item ?itemLabel ?cap ?n ?us ?enI WHERE { ?item wdt:P31 wd:Q483110; wikibase:sitelinks ?n. FILTER(?n >= 30) ?item wdt:P1083 ?cap.
      ${usFlag(`?item wdt:P17 ${US}.`)} ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !(+r.cap >= 10000)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, caps: new Set(), n: +r.n || 0, us: r.us, en: r.enI };
        e.caps.add(Math.round(+r.cap / 1000) * 1000); map.set(r.item, e);
      }
      const show = (c) => `About ${fmt(c)}`;
      const R = easyRange([25, 100], [...map.values()].map((e) => e.n));
      for (const e of map.values()) {
        if (e.caps.size !== 1) continue; // capacity changed over time: skip
        if (tooObscureAbroad(obscurity(e.n, R), e.us)) continue;
        const cap = [...e.caps][0], d = 6 + 4 * familiar(obscurity(e.n, R), e.us);
        out.push(rate(make(`About how many people can ${the(e.name)} hold?`, show(cap), [numberChoices(cap, d, 1000, show)], e.id, d, 'stadiums'), [e.en], 6, 4, e.us));
      }
    }
  },
  {
    // "What genre of music is <American artist or band> best known for?"
    id: 'music genres',
    query: `SELECT ?item ?itemLabel ?g ?n ?enI WHERE { ${enTitle()} VALUES ?g { ${Object.keys(GENRES).map((g) => 'wd:' + g).join(' ')} }
      ?item wdt:P136 ?g; wikibase:sitelinks ?n. FILTER(?n >= 40) ?item (wdt:P27|wdt:P495) wd:Q30.
      ?item (wdt:P106|wdt:P31) ?kind. VALUES ?kind { wd:Q177220 wd:Q639669 wd:Q488205 wd:Q2252262 wd:Q215380 wd:Q5741069 } ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, genres: new Set(), n: +r.n || 0, en: r.enI };
        e.genres.add(qid(r.g)); map.set(r.item, e);
      }
      const order = Object.keys(GENRES), R = easyRange([40, 160], [...map.values()].map((e) => e.n));
      for (const e of map.values()) {
        // Only artists whose genres are all in one family (e.g. Soul and R&B); the answer is the
        // family's main genre, and wrong choices come from other families.
        const gs = [...e.genres].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        if (new Set(gs.map((g) => GENRES[g][1])).size !== 1) continue;
        const [label, family] = GENRES[gs[0]];
        const others = Object.values(GENRES).filter(([, f]) => f !== family).map(([l]) => l);
        out.push(rate(make(`What genre of music is ${e.name} best known for?`, label, [others], e.id, 2 + 6 * obscurity(e.n, R), 'music genres'), [e.en], 2, 6));
      }
    }
  },
  {
    // "In what year was the band <American band> formed?"
    id: 'band years',
    query: `SELECT ?item ?itemLabel ?year ?n ?enI WHERE { ${enTitle()} VALUES ?cls { wd:Q215380 wd:Q5741069 } ?item wdt:P31 ?cls; wdt:P495 wd:Q30; wdt:P571 ?d;
      wikibase:sitelinks ?n. FILTER(?n >= 30) BIND(YEAR(?d) AS ?year) ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !(+r.year > 1900)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, years: new Set(), n: +r.n || 0, en: r.enI };
        e.years.add(+r.year); map.set(r.item, e);
      }
      const R = easyRange([30, 130], [...map.values()].map((e) => e.n));
      for (const e of map.values()) {
        if (e.years.size !== 1) continue;
        const y = [...e.years][0], d = 5 + 5 * obscurity(e.n, R);
        out.push(rate(make(`In what year ${wasWere(e.name)} ${e.name} formed?`, String(y), [yearChoices(y, d >= 8 ? 2 : 4)], e.id, d, 'band years'), [e.en], 5, 5));
      }
    }
  },
  {
    // Release years for American songs and albums outside 1980-2009 (the decade topics cover those).
    id: 'music years',
    query: `SELECT ?item ?itemLabel ?cls ?val ?valLabel ?year ?n ?enI ?enV WHERE { ${enTitle()} ${enTitle('?val', 'enV')} VALUES ?cls { wd:Q7366 wd:Q134556 wd:Q482994 }
      ?item wdt:P31 ?cls; wikibase:sitelinks ?n. FILTER(?n >= 20) ?item wdt:P175 ?val; wdt:P577 ?date. ${US_ARTIST}
      BIND(YEAR(?date) AS ?year) FILTER((?year >= 1950 && ?year < 1980) || ?year >= 2010) ${LABELS} }`,
    build(rows, out) {
      const items = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.valLabel)) continue;
        const e = items.get(r.item) || { id: qid(r.item), name: r.itemLabel, kind: qid(r.cls) === 'Q482994' ? 'album' : 'song', artists: new Set(), year: 9999, n: +r.n || 0, en: r.enI, enA: r.enV, artistId: qid(r.val) };
        e.artists.add(r.valLabel); e.year = Math.min(e.year, +r.year); items.set(r.item, e);
      }
      let list = [...items.values()].filter((e) => e.artists.size === 1);
      const count = {}; list.forEach((e) => { count[e.name] = (count[e.name] || 0) + 1; });
      list = list.filter((e) => count[e.name] === 1);
      const R = easyRange([20, 110], list.map((e) => e.n));
      for (const e of list) {
        const d = 5 + 5 * obscurity(e.n, R);
        out.push(about(rate(make(`In what year was the ${e.kind} "${e.name}" by ${[...e.artists][0]} released?`, String(e.year), [yearChoices(e.year, d >= 8 ? 2 : 4)], e.id, d, 'music years'), [e.en], 5, 5), e.id, e.artistId));
      }
    }
  },
  {
    // Songs and albums by American artists from the 80s, 90s and 2000s: "Which artist released...?" and
    // "In what year was ... released?". Each decade is its own topic.
    id: 'decade music',
    topics: DECADES.map((d) => d[1]),
    query: `SELECT ?item ?itemLabel ?cls ?val ?valLabel ?year ?n ?enI ?enV WHERE { ${enTitle()} ${enTitle('?val', 'enV')} VALUES ?cls { wd:Q7366 wd:Q134556 wd:Q482994 }
      ?item wdt:P31 ?cls; wikibase:sitelinks ?n. FILTER(?n >= 20) ?item wdt:P175 ?val; wdt:P577 ?date. ${US_ARTIST}
      BIND(YEAR(?date) AS ?year) FILTER(?year >= 1980 && ?year <= 2009) ${LABELS} }`,
    build(rows, out) {
      const items = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.valLabel)) continue;
        const e = items.get(r.item) || { id: qid(r.item), name: r.itemLabel, kind: qid(r.cls) === 'Q482994' ? 'album' : 'song', artists: new Set(), year: 9999, n: +r.n || 0, en: r.enI, enA: r.enV, artistId: qid(r.val) };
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
        const artists = list.map((e) => [...e.artists][0]), R = easyRange([20, 110], list.map((e) => e.n));
        list.forEach((e, i) => {
          const artist = [...e.artists][0];
          const nearArtists = artists.slice(Math.max(0, i - 30), i + 30).filter((a) => a !== artist);
          const o = obscurity(e.n, R);
          out.push(about(rate(make(`Which artist released the ${e.year} ${e.kind} "${e.name}"?`, artist, [nearArtists, artists.filter((a) => a !== artist)], e.id, 2 + 7 * o, topic), [e.en, e.enA], 2, 7), e.id, e.artistId));
          // Year questions are harder; on harder ones the wrong years are closer together.
          const dy = 5 + 5 * o, spread = dy >= 8 ? 2 : 4, years = [];
          for (let k = -spread; k <= spread; k++) if (k) years.push(String(e.year + k));
          out.push(about(rate(make(`In what year was the ${e.kind} "${e.name}" by ${artist} released?`, String(e.year), [years], e.id, dy, topic), [e.en], 5, 5), e.id, e.artistId));
        });
      }
    }
  },
  {
    // One query, two topics: "Which of these movies starred <actor>?" and
    // "Which of these actors starred in <movie>?". Uses well-known American films and actors only.
    // Wikidata's cast lists include everyone who appears on screen, even people shown only in
    // archive footage (Gerald Ford in "Forrest Gump") or playing themselves in a cameo. So:
    // - only people whose occupation is acting can be a choice at all;
    // - an answer must be a real acting role: no "archive footage", "cameo", "uncredited" or other
    //   role note on the cast entry, and not playing themselves;
    // - wrong choices are checked against every appearance, so a wrong choice can't secretly be right.
    id: 'movies and actors',
    topics: ['what movie', 'who starred'],
    query: `SELECT ?item ?itemLabel ?n ?actor ?actorLabel ?an ?role ?enI ?enA WHERE { ${enTitle()} ${enTitle('?actor', 'enA')} ?item wdt:P31 wd:Q11424; wikibase:sitelinks ?n. FILTER(?n >= 80)
      ${US_FILM} ?item p:P161 ?cs. ?cs ps:P161 ?actor. ?actor wdt:P27 wd:Q30; wikibase:sitelinks ?an. FILTER(?an >= 60)
      FILTER EXISTS { ?actor wdt:P106 ?job. VALUES ?job { ${ACTING.map((j) => 'wd:' + j).join(' ')} } }
      BIND(IF(EXISTS { ?cs pq:P3831 ?note } || EXISTS { ?cs pq:P453 ?actor } || EXISTS { ?cs pq:P4633 ?named. ?actor rdfs:label ?own. FILTER(LANG(?own) = "en" && STR(?named) = STR(?own)) }, 0, 1) AS ?role)
      ${LABELS} }`,
    build(rows, out) {
      const films = new Map(), actors = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.actorLabel)) continue;
        // cast / films: every appearance (used to rule out wrong choices).
        // roles: real acting roles only (used for right answers).
        const real = r.role !== '0';
        const f = films.get(r.item) || { id: qid(r.item), name: r.itemLabel, n: +r.n || 0, cast: new Set(), roles: new Set(), en: r.enI };
        f.cast.add(r.actor); if (real) f.roles.add(r.actor); films.set(r.item, f);
        const a = actors.get(r.actor) || { id: qid(r.actor), name: r.actorLabel, n: +r.an || 0, films: new Set(), roles: new Set(), en: r.enA };
        a.films.add(r.item); if (real) a.roles.add(r.item); actors.set(r.actor, a);
      }
      // Drop films or actors whose names are shared, since they'd be ambiguous.
      const unique = (list) => { const c = {}; list.forEach((x) => { c[x.name] = (c[x.name] || 0) + 1; }); return list.filter((x) => c[x.name] === 1); };
      const filmList = unique([...films.values()]).sort((a, b) => b.n - a.n);
      const actorList = unique([...actors.values()]).sort((a, b) => b.n - a.n);
      const filmKey = new Map([...films.entries()].map(([k, v]) => [v, k]));
      const actorKey = new Map([...actors.entries()].map(([k, v]) => [v, k]));
      const RF = easyRange([30, 220], filmList.map((f) => f.n)), RA = easyRange([30, 220], actorList.map((a) => a.n));
      // Who starred: the film's best-known star; wrong choices are well-known actors not in its cast.
      filmList.forEach((f, i) => {
        const stars = actorList.filter((a) => f.roles.has(actorKey.get(a)));
        if (!stars.length) return;
        const star = stars[0];
        const notIn = (list) => list.filter((a) => !f.cast.has(actorKey.get(a))).map((a) => a.name);
        const nearActors = actorList.slice(Math.max(0, actorList.indexOf(star) - 40), actorList.indexOf(star) + 40);
        out.push(about(rate(make(`Which of these actors starred in "${f.name}"?`, star.name, [notIn(nearActors), notIn(actorList)], f.id,
          1 + 8 * obscurity(f.n, RF), 'who starred'), [f.en, star.en], 1, 8), f.id, star.id));
      });
      // What movie: one of the actor's best-known films; wrong choices are well-known films without them.
      actorList.forEach((a, i) => {
        const theirs = filmList.filter((f) => a.roles.has(filmKey.get(f)));
        if (!theirs.length) return;
        const film = theirs[0];
        const without = (list) => list.filter((f) => !a.films.has(filmKey.get(f))).map((f) => f.name);
        const k = filmList.indexOf(film);
        out.push(about(rate(make(`Which of these movies starred ${a.name}?`, film.name, [without(filmList.slice(Math.max(0, k - 30), k + 30)), without(filmList)], a.id,
          2 + 7 * obscurity(a.n, RA), 'what movie'), [a.en, film.en], 2, 7), a.id, film.id));
      });
    }
  },
  {
    id: 'us presidents',
    query: `SELECT ?item ?itemLabel ?ord ?start WHERE { ?item p:P39 ?s. ?s ps:P39 wd:Q11696; pq:P1545 ?ord. OPTIONAL { ?s pq:P580 ?start } ${LABELS} }`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel) && /^\d+$/.test(r.ord)).map((r) => ({ id: qid(r.item), name: r.itemLabel, ord: +r.ord, start: r.start ? +String(r.start).slice(0, 4) : null }));
      // Washington and Lincoln are easy; recent presidents medium; a few well-known ones harder;
      // the rest are expert level.
      const level = { 1: 1, 16: 2, 3: 6, 26: 6, 32: 6, 35: 6 };
      list.forEach((p) => {
        const near = list.filter((x) => x.name !== p.name && Math.abs(x.ord - p.ord) <= 6).map((x) => x.name);
        const d = level[p.ord] || (p.ord >= 43 ? 4 : p.ord >= 37 ? 5 : p.ord <= 7 ? 7 : 9);
        out.push(make(`Who was the ${ordinal(p.ord)} President of the United States?`, p.name, [near, list.map((x) => x.name).filter((x) => x !== p.name)], p.id, d, 'us presidents'));
        // When: the year this term began.
        if (p.start > 1700) out.push(make(`In what year did ${p.name} take office as the ${ordinal(p.ord)} President?`, String(p.start), [yearChoices(p.start, d >= 7 ? 2 : 4)], p.id, d + 1, 'us presidents'));
      });
    }
  },
  {
    id: 'animal types',
    query: `SELECT ?item ?itemLabel ?taxon ?cls ?n ?enI WHERE { ${enTitle()} VALUES ?cls { ${Object.keys(ANIMAL_CLASSES).map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P141 ?status; wdt:P225 ?taxon; wikibase:sitelinks ?n. FILTER(?n >= 60) ?item wdt:P171+ ?cls. ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || r.itemLabel === r.taxon) continue; // skip scientific names
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, types: new Set(), n: +r.n || 0, en: r.enI };
        e.types.add(ANIMAL_CLASSES[qid(r.cls)]);
        map.set(r.item, e);
      }
      const list = [...map.values()].sort((a, b) => b.n - a.n), R = easyRange([30, 220], list.map((e) => e.n));
      list.forEach((e, i) => {
        const type = ANIMAL_PRIORITY.find((t) => e.types.has(t));
        const others = ANIMAL_PRIORITY.filter((t) => t !== type);
        out.push(rate(make(`What kind of animal is the ${e.name}?`, type, [others], e.id, 1 + 6 * obscurity(e.n, R), 'animal types'), [e.en], 1, 6));
      });
      // Reverse: "Which of these animals is a bird?" (wrong choices are animals of other kinds).
      const typed = list.map((e) => ({ ...e, type: ANIMAL_PRIORITY.find((t) => e.types.has(t)) }));
      typed.forEach((e, i) => {
        const others = typed.filter((x) => x.type !== e.type);
        const article = /^[AEIOU]/.test(e.type) ? 'an' : 'a';
        out.push(rate(make(`Which of these animals is ${article} ${e.type.toLowerCase()}?`, e.name, [near(others, Math.min(i, others.length - 1), 20).map((x) => x.name), others.map((x) => x.name)], e.id, 1.5 + 6 * obscurity(e.n, R), 'animal types'), [e.en], 1.5, 6));
      });
    }
  },
  {
    id: 'film years',
    query: `SELECT ?item ?itemLabel (MIN(YEAR(?date)) AS ?year) (SAMPLE(?links) AS ?n) (SAMPLE(?enI) AS ?en) WHERE { ${enTitle()}
      ?item wdt:P31 wd:Q11424; wdt:P495 wd:Q30; wikibase:sitelinks ?links; wdt:P577 ?date. FILTER(?links >= 60)
      ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel) && +r.year > 1880).sort((a, b) => b.n - a.n);
      const thisYear = new Date().getFullYear(), R = easyRange([30, 220], list.map((r) => +r.n));
      list.forEach((r, i) => {
        const y = +r.year, d = 5 + 5 * obscurity(+r.n, R), range = d >= 8 ? 2 : 5;
        const years = [];
        for (let k = -range; k <= range; k++) if (k && y + k <= thisYear) years.push(String(y + k));
        out.push(rate(make(`In what year was the film "${r.itemLabel}" first released?`, String(y), [years], qid(r.item), d, 'film years'), [r.en], 5, 5));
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
        out.push(make(`What is the chemical symbol for ${name}?`, r.val, [list.filter((x) => Math.abs(+x.num - num) <= 10).map((x) => x.val)], qid(r.item), known ? 4 : 6 + num / 30, 'chemistry'));
        out.push(make(`Which element has atomic number ${num}?`, name, [list.filter((x) => Math.abs(+x.num - num) <= 8).map((x) => x.itemLabel)], qid(r.item), known ? 6 : 7 + num / 40, 'chemistry'));
        // How many: protons in one atom (the atomic number).
        const counts = []; for (let k = -4; k <= 4; k++) if (k && num + k >= 1) counts.push(String(num + k));
        out.push(make(`How many protons does an atom of ${name} have?`, String(num), [counts], qid(r.item), known ? 6 : 7 + num / 40, 'chemistry'));
        // Reverse symbol: "Which element has the chemical symbol Fe?"
        out.push(make(`Which element has the chemical symbol ${r.val}?`, name, [list.filter((x) => Math.abs(+x.num - num) <= 10).map((x) => x.itemLabel)], qid(r.item), known ? 5 : 6 + num / 30, 'chemistry'));
      });
    }
  },
  {
    // "In which US state is the Golden Gate Bridge?" and "Which of these landmarks is in Texas?":
    // American landmarks, cities, mountains, islands and stadiums, by state. Things in more than one
    // state (the Hoover Dam) are skipped, so every question has one right answer.
    id: 'us places',
    topics: [...new Set(Object.values(US_PLACE_TOPICS).map((p) => p[0]))],
    query: `SELECT ?item ?itemLabel ?cls ?state ?stateLabel ?n ?enI WHERE { ${enTitle()} VALUES ?cls { ${Object.keys(US_PLACE_TOPICS).map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P31 ?cls; wdt:P17 wd:Q30; wikibase:sitelinks ?n. FILTER(?n >= 25)
      ?item wdt:P131+ ?state. ?state wdt:P31 wd:Q35657. ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.stateLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, states: new Set(), kinds: new Set(), n: +r.n || 0, en: r.enI };
        e.states.add(r.stateLabel); e.kinds.add(qid(r.cls)); map.set(r.item, e);
      }
      const count = {};
      [...map.values()].forEach((e) => { count[e.name] = (count[e.name] || 0) + 1; });
      const states = [...new Set([...map.values()].flatMap((e) => [...e.states]))];
      // Group by topic; a place listed under several kinds goes with the first one in US_PLACE_TOPICS.
      const order = Object.keys(US_PLACE_TOPICS), groups = {};
      for (const e of map.values()) {
        if (e.states.size !== 1 || count[e.name] !== 1) continue;
        const kind = order.find((c) => e.kinds.has(c));
        (groups[kind] = groups[kind] || []).push({ ...e, state: [...e.states][0] });
      }
      for (const [kind, list] of Object.entries(groups)) {
        const [topic, noun, fameRange, base, span] = US_PLACE_TOPICS[kind];
        list.sort((a, b) => b.n - a.n);
        const R = easyRange(fameRange, list.map((e) => e.n));
        list.forEach((e, i) => {
          const o = obscurity(e.n, R);
          // Wrong states: those of nearby (similarly famous) places first, then any state.
          const nearStates = near(list, i, 25).map((x) => x.state);
          const q = rate(make(`In which US state is ${the(e.name)}?`, e.state, [nearStates, states], e.id, base + span * o, topic), [e.en], base, span, 1);
          if (q) q.us = 1;
          out.push(q);
          const others = (pool) => pool.filter((x) => x.state !== e.state).map((x) => x.name);
          const r = rate(make(`Which of these ${noun} is in ${e.state}?`, e.name, [others(near(list, i, 25)), others(list)], e.id, base + 0.5 + span * o, topic), [e.en], base + 0.5, span, 1);
          if (r) r.us = 1;
          out.push(r);
        });
      }
    }
  },
  {
    // American food and drink by the state where it was first made: "In which US state was the
    // Buffalo wing first made?" and "Which of these foods was first made in Pennsylvania?".
    id: 'us food',
    topics: ['food', 'cheeses', 'drinks'],
    query: `SELECT ?item ?itemLabel ?kind ?state ?stateLabel ?n ?enI WHERE { ${enTitle()} VALUES ?kind { ${Object.keys(US_FOOD_KINDS).map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P495 wd:Q30; (wdt:P31|wdt:P279) ?kind; wikibase:sitelinks ?n. FILTER(?n >= 10)
      ?item wdt:P1071 ?place. ?place wdt:P131* ?state. ?state wdt:P31 wd:Q35657. ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.stateLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, states: new Set(), kinds: new Set(), n: +r.n || 0, en: r.enI };
        e.states.add(r.stateLabel); e.kinds.add(qid(r.kind)); map.set(r.item, e);
      }
      const order = Object.keys(US_FOOD_KINDS), groups = {}, states = [...new Set(rows.map((r) => r.stateLabel).filter(good))];
      for (const e of map.values()) {
        if (e.states.size !== 1) continue;
        const [topic] = US_FOOD_KINDS[order.find((c) => e.kinds.has(c))];
        (groups[topic] = groups[topic] || []).push({ ...e, state: [...e.states][0] });
      }
      const nouns = { food: 'foods', cheeses: 'cheeses', drinks: 'drinks' };
      for (const [topic, list] of Object.entries(groups)) {
        list.sort((a, b) => b.n - a.n);
        const R = easyRange([10, 80], list.map((e) => e.n));
        list.forEach((e, i) => {
          const d = 2 + 7 * obscurity(e.n, R);
          const q = rate(make(`In which US state was ${the(e.name, 'food')} first made?`, e.state, [near(list, i, 25).map((x) => x.state), states], e.id, d, topic), [e.en], 2, 7, 1);
          if (q) q.us = 1;
          out.push(q);
          const others = (pool) => pool.filter((x) => x.state !== e.state).map((x) => x.name);
          const r = rate(make(`Which of these ${nouns[topic]} was first made in ${e.state}?`, e.name, [others(near(list, i, 25)), others(list)], e.id, d + 0.5, topic), [e.en], 2.5, 7, 1);
          if (r) r.us = 1;
          out.push(r);
        });
      }
    }
  },
  {
    // "Which company makes Gatorade?" and "Which of these drinks does PepsiCo make?" (American drinks).
    id: 'drink makers',
    topics: ['drinks'],
    query: `SELECT ?item ?itemLabel ?val ?valLabel ?n ?enI ?enV WHERE { ${enTitle()} ${enTitle('?val', 'enV')} VALUES ?kind { ${DRINK_CLASSES.map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P495 wd:Q30; wdt:P176 ?val; wdt:P31/wdt:P279? ?kind; wikibase:sitelinks ?n. FILTER(?n >= 15)
      ?val wdt:P31 ?vt. ${COMPANY} ${LABELS} }`,
    build(rows, out) {
      const made = [];
      buildTopic({ id: 'drinks', fame: [15, 100], base: 2, span: 7, subjectAnswers: true,
        q: (n) => `Which company makes ${n}?`, rev: (a) => `Which of these drinks does ${a} make?` }, rows, made);
      made.forEach((q) => { if (q) q.us = 1; out.push(q); });
    }
  },
  {
    // American holidays by month (and exact date when fixed): "In which month do Americans observe
    // Labor Day?", "On what date do Americans celebrate Independence Day?", "Which of these holidays
    // is observed in November?". Wikidata gives each holiday's day ("July 4", "first Monday of September").
    id: 'holidays',
    topics: ['holidays'],
    query: `SELECT ?item ?itemLabel ?day ?dayLabel ?n ?enI WHERE { ?item wdt:P17 wd:Q30; wdt:P837 ?day; wikibase:sitelinks ?n. FILTER(?n >= 8) ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.dayLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, months: new Set(), dates: new Set(), n: +r.n || 0, en: r.enI };
        const month = MONTHS.find((m) => new RegExp('\\b' + m + '\\b', 'i').test(r.dayLabel));
        if (month) e.months.add(month);
        const date = r.dayLabel.match(new RegExp('^(' + MONTHS.join('|') + ') (\\d{1,2})$', 'i'));
        if (date) e.dates.add(date[1].charAt(0).toUpperCase() + date[1].slice(1).toLowerCase() + ' ' + date[2]);
        map.set(r.item, e);
      }
      const list = [...map.values()].filter((e) => e.months.size === 1).sort((a, b) => b.n - a.n);
      const R = [8, Math.max(20, ...list.slice(0, 5).map((e) => e.n))];
      const dates = [...new Set(list.flatMap((e) => (e.dates.size === 1 ? [...e.dates] : [])))];
      list.forEach((e) => {
        const month = [...e.months][0], o = obscurity(e.n, R), us = (q) => { if (q) q.us = 1; return q; };
        out.push(us(rate(make(`In which month do Americans observe ${the(e.name)}?`, month, [MONTHS], e.id, 1 + 4 * o, 'holidays'), [e.en], 1, 4)));
        if (e.dates.size === 1) {
          const date = [...e.dates][0];
          out.push(us(rate(make(`On what date do Americans celebrate ${the(e.name)}?`, date, [dates.filter((x) => x !== date)], e.id, 2 + 5 * o, 'holidays'), [e.en], 2, 5)));
        }
        const others = list.filter((x) => !x.months.has(month)).map((x) => x.name);
        out.push(us(rate(make(`Which of these holidays is observed in ${month}?`, e.name, [others], e.id, 1.5 + 4 * o, 'holidays'), [e.en], 1.5, 4)));
      });
    }
  },
  {
    // "Where is the Lincoln Memorial?" (Washington, D.C.) and "In which city is the Space Needle?":
    // American landmarks, monuments, memorials and statues by city. Things in more than one city are skipped.
    id: 'us landmark cities',
    topics: ['landmarks', 'monuments'],
    query: `SELECT ?item ?itemLabel ?cls ?city ?cityLabel ?n ?enI WHERE { VALUES ?cls { ${Object.keys(LANDMARK_KINDS).map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P31 ?cls; wdt:P17 wd:Q30; wikibase:sitelinks ?n. FILTER(?n >= 20)
      ?item wdt:P131+ ?city. { ?city wdt:P31 ?ct. VALUES ?ct { ${US_CITY_CLASSES.map((c) => 'wd:' + c).join(' ')} } } UNION { VALUES ?city { wd:Q61 } }
      ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.cityLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, cities: new Set(), kinds: new Set(), n: +r.n || 0, en: r.enI };
        e.cities.add(r.cityLabel); e.kinds.add(qid(r.cls)); map.set(r.item, e);
      }
      const order = Object.keys(LANDMARK_KINDS), groups = {};
      for (const e of map.values()) {
        if (e.cities.size !== 1) continue;
        const kind = order.find((c) => e.kinds.has(c)), [topic, noun] = LANDMARK_KINDS[kind];
        (groups[topic] = groups[topic] || []).push({ ...e, city: [...e.cities][0], noun });
      }
      for (const [topic, list] of Object.entries(groups)) {
        list.sort((a, b) => b.n - a.n);
        const R = easyRange([20, 150], list.map((e) => e.n)), cities = [...new Set(list.map((e) => e.city))];
        const plural = topic === 'monuments' ? 'monuments' : 'landmarks';
        list.forEach((e, i) => {
          const o = obscurity(e.n, R), base = topic === 'monuments' ? 2 : 2, span = 7;
          // Say what it is unless the name already does ("the Lincoln Memorial", "the Space Needle").
          const kind = kindOf([e.noun], e.name, e.city), name = kind ? `the ${kind} known as ${the(e.name)}` : the(e.name);
          const text = topic === 'monuments' ? `Where is ${name}?` : `In which city is ${name}?`;
          const q = rate(make(text, e.city, [near(list, i, 25).map((x) => x.city), cities], e.id, base + span * o, topic), [e.en], base, span, 1);
          out.push(q);
          const others = (pool) => pool.filter((x) => x.city !== e.city).map((x) => x.name);
          out.push(rate(make(`Which of these ${plural} is in ${e.city}?`, e.name, [others(near(list, i, 25)), others(list)], e.id, base + 0.5 + span * o, topic), [e.en], base + 0.5, span, 1));
        });
      }
    }
  },
  {
    // "Which US city is nicknamed "The Windy City"?" and "Which of these is a nickname for Detroit?".
    // Nicknames shared by more than one city ("Queen City") are skipped.
    id: 'city nicknames',
    topics: ['city nicknames'],
    query: `SELECT ?item ?itemLabel ?nick ?n ?enI WHERE { VALUES ?ct { ${US_CITY_CLASSES.map((c) => 'wd:' + c).join(' ')} }
      ?item wdt:P31 ?ct; wdt:P17 wd:Q30; wdt:P1449 ?nick; wikibase:sitelinks ?n. FILTER(?n >= 40) FILTER(LANG(?nick) = "en") ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const key = (x) => String(x).toLowerCase().replace(/^the /, '').trim(), owners = new Map(), cities = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !r.nick || r.nick.length > 40) continue;
        const k = key(r.nick);
        (owners.get(k) || owners.set(k, new Set()).get(k)).add(r.item);
        const c = cities.get(r.item) || { id: qid(r.item), name: r.itemLabel, nicks: new Map(), n: +r.n || 0, en: r.enI };
        if (!c.nicks.has(k)) c.nicks.set(k, r.nick.charAt(0).toUpperCase() + r.nick.slice(1));
        cities.set(r.item, c);
      }
      const list = [...cities.values()].sort((a, b) => b.n - a.n);
      list.forEach((c) => { c.own = [...c.nicks].filter(([k]) => owners.get(k).size === 1).slice(0, 3); });
      const R = easyRange([40, 250], list.map((c) => c.n)), withNicks = list.filter((c) => c.own.length);
      withNicks.forEach((c, i) => {
        const o = obscurity(c.n, R), extra = c.own.length > 2 ? 1 : 0, us = (q) => { if (q) q.us = 1; return q; };
        const nearCities = near(withNicks, i, 20).filter((x) => x !== c).map((x) => x.name), allCities = withNicks.filter((x) => x !== c).map((x) => x.name);
        for (const [, nick] of c.own) {
          out.push(us(rate(make(`Which US city is nicknamed "${nick}"?`, c.name, [nearCities, allCities], c.id, 2 + 6 * o + extra, 'city nicknames'), [c.en], 2 + extra, 6)));
        }
        const otherNicks = (pool) => pool.filter((x) => x !== c).flatMap((x) => x.own.map(([, nn]) => nn));
        out.push(us(rate(make(`Which of these is a nickname for ${c.name}?`, c.own[0][1], [otherNicks(near(withNicks, i, 20)), otherNicks(withNicks)], c.id, 3 + 6 * o, 'city nicknames'), [c.en], 3, 6)));
      });
    }
  },
  {
    // "Which of these was a major influence on Bob Dylan?" American musicians and bands, and the
    // artists Wikidata lists as influences on them. Wrong choices are musicians born (or bands formed)
    // at least 20 years after the subject, so none of them could have shaped the subject's music.
    id: 'influences',
    topics: ['influences'],
    query: `SELECT ?item ?itemLabel ?n ?d1 ?inf ?infLabel ?in ?enI ?enV WHERE {
      ?item wdt:P737 ?inf; (wdt:P27|wdt:P495) wd:Q30; wikibase:sitelinks ?n. FILTER(?n >= 40)
      FILTER EXISTS { { ?item wdt:P106/wdt:P279* wd:Q639669 } UNION { ?item wdt:P31 wd:Q215380 } }
      ?inf wikibase:sitelinks ?in. FILTER(?in >= 40)
      OPTIONAL { ?item wdt:P569|wdt:P571 ?born } BIND(YEAR(?born) AS ?d1)
      ${enTitle()} ${enTitle('?inf', 'enV')} ${LABELS} }`,
    build(rows, out) {
      const people = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.infLabel)) continue;
        const e = people.get(r.item) || { id: qid(r.item), name: r.itemLabel, n: +r.n || 0, year: 9999, inf: new Map(), en: r.enI };
        if (+r.d1) e.year = Math.min(e.year, +r.d1);
        const f = e.inf.get(r.inf) || { name: r.infLabel, n: +r.in || 0, en: r.enV, id: qid(r.inf) };
        e.inf.set(r.inf, f); people.set(r.item, e);
      }
      const list = [...people.values()].filter((e) => e.year < 9999).sort((a, b) => b.n - a.n);
      const R = easyRange([40, 200], list.map((e) => e.n));
      list.forEach((e) => {
        const names = new Set([...e.inf.values()].map((f) => f.name));
        const answer = [...e.inf.values()].sort((a, b) => b.n - a.n)[0];
        const younger = list.filter((x) => x !== e && x.year >= e.year + 20 && !names.has(x.name)).map((x) => x.name);
        const q = rate(make(`Which of these was a major influence on ${the(e.name)}?`, answer.name, [younger], e.id, 4 + 5 * obscurity(e.n, R), 'influences'), [e.en, answer.en], 4, 5, 1);
        if (q) q.e = [e.id, answer.id];
        out.push(q);
      });
    }
  },
  {
    // Movements, protests, marches and rallies that shaped American society: when they took place or
    // began, where, and who organized or founded them ("In what year did the Me Too movement begin?",
    // "Where did the Million Man March take place?", "Who organized the Million Man March?").
    // Whatever Wikidata records as an American social movement, protest, demonstration or riot (and
    // their subclasses, like marches, rallies, sit-ins and boycotts). Neutral facts only.
    id: 'us society',
    topics: ['movements', 'protests'],
    query: `SELECT ?item ?itemLabel ?top ?n ?year ?place ?placeLabel ?org ?orgLabel ?enI ?enO WHERE {
      VALUES ?top { wd:Q49773 wd:Q273120 wd:Q175331 wd:Q124757 }
      ?cls wdt:P279* ?top. ?item wdt:P31 ?cls; (wdt:P17|wdt:P495) wd:Q30; wikibase:sitelinks ?n. FILTER(?n >= 12)
      OPTIONAL { ?item wdt:P580|wdt:P585|wdt:P571 ?date. BIND(YEAR(?date) AS ?year) }
      OPTIONAL { ?item wdt:P276 ?spot. ?spot wdt:P131* ?place.
        { ?place wdt:P31 ?ct. VALUES ?ct { ${US_CITY_CLASSES.map((c) => 'wd:' + c).join(' ')} } } UNION { VALUES ?place { wd:Q61 } } }
      OPTIONAL { ?item wdt:P112|wdt:P664 ?org. ?org wdt:P31 wd:Q5. }
      ${enTitle()} ${enTitle('?org', 'enO')} ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, movement: false, year: 9999, places: new Set(), orgs: new Map(), n: +r.n || 0, en: r.enI };
        if (qid(r.top || '') === 'Q49773') e.movement = true;
        if (+r.year > 1600 && +r.year <= new Date().getFullYear()) e.year = Math.min(e.year, +r.year);
        if (r.placeLabel && good(r.placeLabel)) e.places.add(r.placeLabel);
        if (r.orgLabel && good(r.orgLabel)) e.orgs.set(r.orgLabel, { id: qid(r.org), en: r.enO });
        map.set(r.item, e);
      }
      const list = [...map.values()].sort((a, b) => b.n - a.n);
      const R = easyRange([12, 120], list.map((e) => e.n));
      const named = (e) => theEvent(e.name), us = (q, ids) => { if (q) { q.us = 1; q.e = ids; } return q; };
      list.forEach((e, i) => {
        const topic = e.movement ? 'movements' : 'protests', o = obscurity(e.n, R), nearList = near(list, i, 25);
        if (e.year < 9999) {
          const verb = e.movement ? 'begin' : 'take place';
          out.push(us(rate(make(`In what year did ${named(e)} ${verb}?`, String(e.year), [yearChoices(e.year, 4)], e.id, 3 + 6 * o, topic), [e.en], 3, 6), [e.id]));
          // Which of these took place in a year: wrong choices are at least 3 years away.
          const others = (pool) => pool.filter((x) => x.year < 9999 && Math.abs(x.year - e.year) >= 3).map((x) => x.name);
          out.push(us(rate(make(`Which of these ${e.movement ? 'began' : 'took place'} in ${e.year}?`, e.name, [others(nearList), others(list)], e.id, 3.5 + 6 * o, topic), [e.en], 3.5, 6), [e.id]));
        }
        if (!e.movement && e.places.size === 1) {
          const place = [...e.places][0], places = [...new Set(list.flatMap((x) => (x.places.size === 1 ? [...x.places] : [])))];
          out.push(us(rate(make(`In which city did ${named(e)} take place?`, place, [nearList.flatMap((x) => [...x.places]), places], e.id, 2 + 6 * o, topic), [e.en], 2, 6), [e.id]));
        }
        if (e.orgs.size === 1) {
          const [org, info] = [...e.orgs][0], verb = e.movement ? 'founded' : 'organized';
          const orgs = list.filter((x) => x !== e && x.orgs.size && !x.orgs.has(org)).flatMap((x) => [...x.orgs.keys()]);
          out.push(us(rate(make(`Who ${verb} ${named(e)}?`, org, [orgs], e.id, 3 + 6 * o, topic), [e.en, info.en], 3, 6), [e.id, info.id]));
        }
      });
    }
  },
  {
    // Landmark Supreme Court decisions: "In what year did the Supreme Court decide Brown v. Board of
    // Education?" and "Which of these Supreme Court cases was decided in 1973?".
    id: 'court cases',
    topics: ['court cases'],
    query: `SELECT ?item ?itemLabel (SAMPLE(?links) AS ?n) (MIN(YEAR(?date)) AS ?year) (SAMPLE(?enI) AS ?en) WHERE {
      ?item wdt:P4884 wd:Q11201; wikibase:sitelinks ?links. FILTER(?links >= 8)
      ?item wdt:P577|wdt:P585|wdt:P571|wdt:P580 ?date. ${enTitle()}
      ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`,
    build(rows, out) {
      const now = new Date().getFullYear();
      const list = rows.filter((r) => good(r.itemLabel) && +r.year > 1789 && +r.year <= now).map((r) => ({ id: qid(r.item), name: r.itemLabel, year: +r.year, n: +r.n || 0, en: r.en }))
        .sort((a, b) => b.n - a.n);
      const R = easyRange([8, 60], list.map((e) => e.n)), us = (q) => { if (q) { q.us = 1; } return q; };
      list.forEach((e, i) => {
        const o = obscurity(e.n, R);
        out.push(us(rate(make(`In what year did the Supreme Court decide ${e.name}?`, String(e.year), [yearChoices(e.year, 4)], e.id, 3 + 6 * o, 'court cases'), [e.en], 3, 6)));
        const others = (pool) => pool.filter((x) => Math.abs(x.year - e.year) >= 3).map((x) => x.name);
        out.push(us(rate(make(`Which of these Supreme Court cases was decided in ${e.year}?`, e.name, [others(near(list, i, 25)), others(list)], e.id, 3.5 + 6 * o, 'court cases'), [e.en], 3.5, 6)));
      });
    }
  },
  {
    id: 'nobel prizes',
    query: `SELECT ?item ?itemLabel ?prize ?year ?us ?n WHERE { VALUES ?prize { wd:Q37922 wd:Q35637 wd:Q38104 wd:Q44585 } ?item p:P166 ?s. ?s ps:P166 ?prize; pq:P585 ?d.
      BIND(YEAR(?d) AS ?year) FILTER(?year >= 1990) OPTIONAL { ?item wikibase:sitelinks ?n } ${usFlag(`?item wdt:P27 ${US}.`)} ${LABELS} }`,
    build(rows, out) {
      const list = rows.filter((r) => good(r.itemLabel));
      // Only winners an American player may have heard of: Americans covered by 40+ Wikipedia language
      // editions, others by 120+ (Nelson Mandela, Malala Yousafzai, Gabriel García Márquez).
      const wellKnown = (r) => +r.n >= (+r.us ? 40 : 120);
      list.filter(wellKnown).forEach((r) => {
        const field = NOBEL_FIELDS[qid(r.prize)];
        const winners = list.filter((x) => x.prize === r.prize && x.year === r.year).map((x) => x.itemLabel);
        const others = list.filter((x) => wellKnown(x) && x.prize === r.prize && !winners.includes(x.itemLabel)).map((x) => x.itemLabel);
        const lead = winners.length > 1 ? 'Which of these shared' : 'Who won';
        // American winners are better known to American players.
        const d = (field === 'Peace' ? 8 : field === 'Literature' ? 9 : 10) - (+r.us ? 1.5 : 0);
        out.push(make(`${lead} the ${r.year} Nobel ${field === 'Peace' ? 'Peace Prize' : 'Prize in ' + field}?`, r.itemLabel, [others], qid(r.item), d, 'nobel prizes'));
        // When: only for people who won this prize once.
        const theirYears = new Set(list.filter((x) => x.itemLabel === r.itemLabel && x.prize === r.prize).map((x) => x.year));
        if (theirYears.size === 1) out.push(make(`In what year did ${r.itemLabel} win the Nobel ${field === 'Peace' ? 'Peace Prize' : 'Prize in ' + field}?`, String(r.year), [yearChoices(+r.year, 3)], qid(r.item), d, 'nobel prizes'));
      });
    }
  }
];

// Loads every topic, 4 requests at a time (within Wikidata's limits).
// onProgress(done, total, sofar, finishedTopics) is called as each topic finishes,
// so the game can start using new questions before the whole refresh is done.
// "When" questions: the year something was made, published, founded, opened or discovered.
// Each feeds an existing topic, so topics ask a mix of who, what, where, when and how.
const LANDMARK_CLASSES = ['Q570116', 'Q4989906', 'Q12518', 'Q16560', 'Q1081138'];
const PLANET_IDS = ['Q2', 'Q111', 'Q319', 'Q193', 'Q324', 'Q332'];
const YEAR_TOPICS = [
  { us: `?item wdt:P170/wdt:P27 ${US}.`, topic: 'paintings', classes: ['Q3305213'], date: 'P571', min: 25, fame: [20, 130], q: (n) => `In what year was "${n}" painted?`, base: 6, span: 4 },
  { us: `?item wdt:P17 ${US}.`, topic: 'landmarks', classes: LANDMARK_CLASSES, date: 'P571', min: 40, q: (n) => `In what year was ${the(n)} completed?`, qk: (n, k) => `In what year was the ${k} known as ${the(n)} completed?`, base: 6, span: 4 },
  { us: `?item wdt:P170/wdt:P27 ${US}.`, topic: 'sculptures', classes: ['Q860861'], date: 'P571', min: 20, fame: [15, 90], q: (n) => `In what year was the sculpture "${n}" made?`, base: 6, span: 4 },
  { us: `?item wdt:P50/wdt:P27 ${US}.`, topic: 'books', classes: ['Q7725634'], date: 'P577', min: 35, q: (n) => `In what year was "${n}" first published?`, base: 5, span: 5 },
  { topic: 'videogames', classes: ['Q7889'], date: 'P577', min: 40, fame: [30, 110], q: (n) => `In what year was the video game "${n}" first released?`, base: 5, span: 5 },
  { topic: 'tv', classes: ['Q5398426'], date: 'P580', min: 50, fame: [40, 130], extra: US_FILM, q: (n) => `In what year did the TV series "${n}" first air?`, base: 5, span: 5 },
  { topic: 'us states', classes: ['Q35657'], date: 'P571', min: 0, from: 1776, fame: [150, 300], q: (n) => `In what year did ${n} become a US state?`, base: 5, span: 4 },
  { us: `?item wdt:P17 ${US}.`, topic: 'founders', date: 'P571', min: 60, extra: '?item wdt:P112 ?founder. ?founder wdt:P31 wd:Q5.', q: (n) => `In what year was ${the(n)} founded?`, qk: (n, k) => `In what year was the ${k} known as ${the(n)} founded?`, base: 5, span: 5 },
  { us: `?item wdt:P17 ${US}.`, topic: 'stadiums', classes: ['Q483110'], date: 'P1619|wdt:P571', min: 30, from: 1850, fame: [25, 100], q: (n) => `In what year did ${the(n)} open?`, qk: (n, k) => `In what year did the ${k} known as ${the(n)} open?`, base: 6, span: 4 },
  { us: `?item wdt:P176/wdt:P17 ${US}.`, topic: 'products', date: 'P571|wdt:P577', min: 40, from: 1850, fame: [25, 120], extra: '?item wdt:P176 ?maker. ?maker wdt:P31 ?vt. ' + COMPANY + ' ' + NOT_SPACECRAFT, qk: (n, k) => `In what year was the ${n} ${k} first released?`, q: (n) => `In what year was the ${n} first released?`, base: 5, span: 5 },
  { topic: 'musicals', classes: ['Q2743'], date: 'P1191', min: 15, fame: [12, 60], extra: US_FILM, q: (n) => `In what year did the musical "${n}" premiere?`, base: 6, span: 4 },
  { topic: 'moons', classes: ['Q2537'], date: 'P575', min: 15, from: 1600, fame: [12, 80], extra: `?item wdt:P397 ?planet. VALUES ?planet { ${PLANET_IDS.map((p) => 'wd:' + p).join(' ')} }`, skip: (n) => n === 'Moon', q: (n) => `In what year was ${n} discovered?`, base: 6, span: 4 },
  { us: `?item (wdt:P17|wdt:P710) ${US}.`, topic: 'wars', classes: ['Q198'], date: 'P580', min: 50, from: 1500, fame: [50, 200], q: (n) => `In what year did ${the(n)} begin?`, base: 4, span: 5 },
  { us: `?item (wdt:P17|wdt:P710) ${US}.`, topic: 'wars', classes: ['Q198'], date: 'P582', min: 50, from: 1500, fame: [50, 200], q: (n) => `In what year did ${the(n)} end?`, base: 3, span: 6 },
  { topic: 'chemistry', classes: ['Q11344'], date: 'P575', min: 0, from: 1600, fame: [100, 220], q: (n) => `In what year was ${n} discovered?`, base: 7, span: 3 }
];
function yearQuery(t) {
  const cls = t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item wdt:P31 ?cls.` : '';
  return `SELECT ?item ?itemLabel (MIN(YEAR(?date)) AS ?year) (SAMPLE(?links) AS ?n) (SAMPLE(?enI) AS ?en)${t.us ? ' (MAX(?usb) AS ?us)' : ''}${t.qk ? ' (GROUP_CONCAT(DISTINCT ?kl; separator="|") AS ?kinds)' : ''} WHERE { ${cls} ${enTitle()} ${t.qk ? KIND_LABELS : ''}
    ?item wdt:${t.date} ?date; wikibase:sitelinks ?links. FILTER(?links >= ${t.min}) ${t.extra || ''} ${usFlag(t.us, '?usb')}
    ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`;
}
function buildYears(t, rows, out) {
  const now = new Date().getFullYear(), count = {};
  const list = rows.filter((r) => good(r.itemLabel) && +r.year >= (t.from || 1000) && +r.year <= now && !(t.skip && t.skip(r.itemLabel)));
  list.forEach((r) => { count[r.itemLabel] = (count[r.itemLabel] || 0) + 1; });
  const R = easyRange(t.fame, list.map((r) => +r.n));
  list.filter((r) => count[r.itemLabel] === 1).forEach((r) => {
    const us = t.us ? r.us : undefined, world = obscurity(+r.n, R);
    if (tooObscureAbroad(world, us)) return;
    const y = +r.year, d = t.base + t.span * familiar(world, us);
    const kind = t.qk && /^[A-Z0-9"']/.test(r.itemLabel) ? kindOf(String(r.kinds || '').split('|'), r.itemLabel, String(y)) : '';
    const q = rate(make(kind ? t.qk(r.itemLabel, kind) : t.q(r.itemLabel), String(y), [yearChoices(y, d >= 8 ? 2 : 4)], qid(r.item), d, t.topic), [r.en], t.base, t.span, us);
    if (q && us !== undefined) q.us = +us;
    out.push(q);
  });
}

async function loadLiveQuestions(onProgress) {
  const out = [];
  const jobs = [
    ...TOPICS.map((t) => ({ id: t.id, query: topicQuery(t), build: (rows) => buildTopic(t, rows, out) })),
    ...SPECIAL.map((s) => ({ id: s.id, topics: s.topics, query: s.query, build: (rows) => s.build(rows, out) })),
    ...YEAR_TOPICS.map((t, k) => ({ id: `${t.topic} (years ${k})`, topics: [t.topic], query: yearQuery(t), build: (rows) => buildYears(t, rows, out) }))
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
  let pool = out.filter(Boolean);
  // Then re-rate every question by how often English Wikipedia readers visit what it's about.
  // If page views can't be fetched, questions keep the rating from Wikidata.
  if (loaded) {
    try {
      const views = await fetchViews(pool.flatMap((q) => (q.f ? q.f.en : [])), (d, t) => onProgress && onProgress(d, t, pool, finished, 'views'));
      pool = rateByViews(pool, views);
    } catch (e) { console.warn('Could not fetch page views', e); pool.forEach((q) => { delete q.f; }); }
  }
  return { pool, loaded, total: jobs.length, finished };
}

// ---- Familiarity from English Wikipedia page views ----
// How many Wikipedia language editions cover a subject says little about whether an American has
// heard of it: Esperanto, L. L. Zamenhof and nobelium are covered by almost every small Wikipedia.
// How often English Wikipedia readers visit its article is a far better measure. Each question is
// rated by the least-visited article a player needs to know: "Which of these is Douglas Engelbart
// credited with inventing?" needs Engelbart, not just the computer mouse.
const WIKI_API = 'https://en.wikipedia.org/w/api.php';
// Average daily views: about 100 or fewer = little known; 4,000+ = very famous. A topic whose
// best-known subjects get fewer views (cheeses, musicals) treats its 5th best-known as very famous,
// but never below 1,500 a day, so its easy questions are still about genuinely well-known things.
const VIEWS_LOW = 100, VIEWS_FAMOUS = 4000, VIEWS_FAMOUS_MIN = 1500;

// Fetches average daily views over the last 60 days, 50 articles per request, 4 requests at a time.
async function fetchViews(titles, onBatch) {
  const views = new Map(), list = [...new Set(titles)], batches = [];
  for (let i = 0; i < list.length; i += 50) batches.push(list.slice(i, i + 50));
  let next = 0, done = 0, ok = 0;
  async function worker() {
    while (next < batches.length) {
      const batch = batches[next++];
      try { await viewsBatch(batch, views); ok++; } catch (e) { console.warn('Page views failed for a batch', e); }
      done++;
      if (onBatch) onBatch(done, batches.length);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (batches.length && !ok) throw new Error('No page views could be fetched');
  return views;
}
async function viewsBatch(titles, views) {
  let params = { action: 'query', prop: 'pageviews', pvipdays: '60', titles: titles.join('|'), redirects: '1', format: 'json', formatversion: '2', origin: '*' };
  for (let k = 0; k < 20; k++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
    let data;
    try {
      const r = await fetch(WIKI_API + '?' + new URLSearchParams(params), { signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      data = await r.json();
    } finally { clearTimeout(timer); }
    const q = data.query || {};
    // Map titles the API rewrote (normalized or redirected) back to the ones asked for.
    const asked = new Map();
    for (const m of [...(q.normalized || []), ...(q.redirects || [])]) asked.set(m.to, asked.get(m.from) || m.from);
    for (const page of q.pages || []) {
      if (!page.pageviews) continue;
      const days = Object.values(page.pageviews).filter((v) => typeof v === 'number');
      if (!days.length) continue;
      const avg = days.reduce((a, b) => a + b, 0) / days.length;
      views.set(page.title, avg);
      if (asked.has(page.title)) views.set(asked.get(page.title), avg);
    }
    if (!data.continue) break;
    params = { ...params, ...data.continue };
  }
}

// Re-rates questions marked with rate(). views: Map of article title -> average daily views.
// Returns the pool without little-known foreign subjects, and without the rating marks.
function rateByViews(pool, views) {
  const seen = (q) => { const v = q.f.en.map((t) => views.get(t)).filter((x) => x !== undefined); return v.length ? Math.min(...v) : undefined; };
  const byTopic = {};
  for (const q of pool) if (q.f) { q.f.v = seen(q); if (q.f.v !== undefined) (byTopic[q.topic] = byTopic[q.topic] || []).push(q.f.v); }
  const famousAt = {};
  for (const [topic, vs] of Object.entries(byTopic)) {
    const top = vs.sort((a, b) => b - a)[Math.min(4, vs.length - 1)];
    famousAt[topic] = Math.max(VIEWS_FAMOUS_MIN, Math.min(VIEWS_FAMOUS, top));
  }
  const kept = [], rated = [];
  for (const q of pool) {
    if (q.f && q.f.v !== undefined) {
      const o = obscurity(q.f.v, [VIEWS_LOW, famousAt[q.topic]]);
      if (tooObscureAbroad(obscurity(q.f.v, [VIEWS_LOW, VIEWS_FAMOUS]), q.us, FOREIGN_MAX_VIEWS)) continue;
      rated.push([q, q.d, clamp(q.f.b + q.f.s * familiar(o, q.us, q.f.c))]);
    }
    delete q.f;
    kept.push(q);
  }
  // Safety net: if page views would leave far fewer easy questions (difficulty 1-2) than before,
  // average each question's two ratings instead, so questions 1-5 never run short of easy ones.
  const easyBefore = rated.filter(([, before]) => before <= 2).length, easyAfter = rated.filter(([, , after]) => after <= 2).length;
  const blend = easyAfter < 0.4 * easyBefore;
  for (const [q, before, after] of rated) q.d = blend ? clamp((before + after) / 2) : after;
  return kept;
}

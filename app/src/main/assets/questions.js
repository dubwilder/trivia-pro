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
  // Dates read badly in a question ("the 1991–2012 jet airliner family"): "the jet airliner".
  d = d.replace(/^[A-Z][\w.-]*'s /, '') // "France's high-speed rail service" -> "high-speed rail service"
    .replace(/^(\d{3,4}s?(\s*[–-]\s*(\d{2,4}|present))?|\d{1,2}(st|nd|rd|th)[- ]century)\s+/i, '')
    .replace(/ (family|series|line|model|range)$/, '').replace(/\b(beverage|drink|car|truck|toy|shoe|sneaker)s$/, '$1');
  if (d.length < 4 || d.length > 40 || d.split(/\s+/).length > 6) return '';
  if (/wikimedia|disambiguation|^item\b|^list\b|["“”]/i.test(d)) return '';
  return d;
}

// A subject with what it is, in plain English: "the newspaper The New York Times", "the video game
// company Electronic Arts". A name that already reads as a thing stays alone ("the Gateway Arch"), and
// a kind with "of" keeps "known as" ("the moon of Mars known as Deimos").
function aka(kind, name) {
  const n = the(name);
  if (!kind || /^the /i.test(n)) return n; // "the Gateway Arch", "The Washington Post"
  return / of /.test(kind) ? `the ${kind} known as ${n}` : `the ${kind} ${n}`;
}

// True when a subject's name contains the city it is in or comes from, which would give away the
// state: "Chicago-style pizza" (Illinois), the band Chicago, the Chicago Water Tower.
function namesPlace(name, places) {
  const nw = Quality.words(name);
  return [...(places || [])].some((p) => Quality.words(p).some((pw) => pw.length >= 4 && nw.some((w) => Quality.related(w, pw))));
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
  'association football stadium': 'soccer stadium', toyline: 'toy line', 'media franchise': 'franchise', 'e-book reader': 'e-reader', 'national basketball association team': 'basketball team', 'major league baseball team': 'baseball team'
};
const VAGUE_KIND = /(^| )(entity|object|product|thing|concept|item|goods|work|attraction|heritage|listed|register|protected|property|site|group|instance|class|type|human|organism|taxon|occurrence|event|collection|subject|feature|facility|landmark|brand|line|trademark|company|business|enterprise|corporation|organization|software)s?( |$)/;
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
    // A town or city is just its name: "In what year was Philadelphia founded?", not "the county seat known as".
    if (/\b(city|town|village|county seat|municipality|borough|capital|metropolis|megacity|settlement|township|hamlet|census-designated place|county)\b/.test(k)) return '';
    const head = k.split(' ').pop(), lower = String(name).toLowerCase();
    // A building's name already says what it is: "the Chrysler Building", "Willis Tower", "30 Rockefeller Plaza".
    if (/^(skyscraper|tower|building)$/.test(head) && /\b(building|tower|center|centre|plaza|hotel|street|avenue|place|square|pyramid|needle)\b|^\d|^(one|two|three|four|five) /.test(lower)) return '';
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
// Names ending like a place that still take no "the".
const NO_THE = new Set(['Cloud Gate']);
const THE_PLACE = /\b(Sign|Bell|Mission|Strip|Boardwalk|Walk of Fame|Tower|Towers|Wall|Statue|Colosseum|Bridge|Palace|Gate|Cathedral|Basilica|Museum|Temple|Pyramid|Pyramids|Canal|House|Building|Castle|Abbey|Fort|Monument|Memorial|Arch|Dam|Bowl|War|Wars|Web|Sphinx|Kremlin|Louvre|Parthenon|Acropolis|Alhambra|Pentagon|Capitol|Mosque|Church|Chapel|Gardens|Observatory|Library|Theatre|Theater|Shrine|Lighthouse|Needle|Wheel|Center|Centre|Tomb|Mausoleum|Matterhorn|Mahal)$/;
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
  if (/^(\d|(One|Two|Three|Four|Five) )/.test(n) || NO_THE.has(n)) return n; // addresses: "30 Rockefeller Plaza", "One World Trade Center"
  if (/ of /.test(n) || THE_PLACE.test(n)) return 'the ' + n;
  return n;
}
// "was" or "were": "The Beach Boys were formed", "Nirvana was formed".
// Events and movements take "the" when named by what they were ("the Million Man March", "the Me Too
// movement", "the Stonewall riots", "the civil rights movement"), not when named like a slogan
// ("Black Lives Matter").
const EVENT_WORD = /\b(massacre|riots?|attack|attacks|bombing|shooting|incident|uprising|rebellion|strike|march|rally|protests?|standoff|raid|insurrection|killings|lynching)\b/i;
const theEvent = (n) => (/^the /i.test(n) ? n : /^(March|Battle|Siege|Occupation|Assassination|Freedom Summer$)\b/.test(n) ? 'the ' + n : /\b(movement|march|marches|protests?|riots?|rally|rallies|strike|boycott|uprising|rebellion|sit-ins?|massacre|party|revolution|campaign|demonstrations?|occupation|walkout|parade|crusade|insurrection|attack|attacks|incident|crisis|affair|bombing|bombings|shooting|shootings|standoff|raid|killings|lynching|explosion|fire|disaster|railroad|age|era|scare|zone|feud)$/i.test(n) ? 'the ' + n : n);
// Band names: plural ones take "were", and "the" when the name lacks it ("the Eagles", "the Ramones");
// names like "Kansas" or "Boston" are not plural.
const pluralBand = (n) => /^The .+s$/.test(n) || /[^aiosu]s$/.test(n);
const wasWere = (n) => (pluralBand(n) ? 'were' : 'was');
const bandName = (n) => (pluralBand(n) && !/^the /i.test(n) ? 'the ' + n : n);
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
// (An OPTIONAL rather than BIND(IF(EXISTS ...)): with the query-order hint, Wikidata leaves an EXISTS
// flag empty, and every subject looked unmarked - American - to the game.)
const usFlag = (pattern, as = '?us') => (pattern ? `OPTIONAL { ${pattern} BIND(1 AS ${as}Yes) } BIND(COALESCE(${as}Yes, 0) AS ${as})` : '');
const US = 'wd:Q30';
// Founders: organizations (companies, websites, record labels, nonprofits), not cities or armed forces.
const ORGANIZATION = '?item wdt:P31 ?orgKind. VALUES ?orgKind { wd:Q4830453 wd:Q783794 wd:Q891723 wd:Q6881511 wd:Q35127 wd:Q18127 wd:Q163740 wd:Q1616075 wd:Q15265344 }';
// Inventions and discoveries: not places (anything with map coordinates), continents, moons, asteroids,
// comets, stars or galaxies, whose "discoverers" make odd questions.
const NOT_A_PLACE = ' FILTER NOT EXISTS { ?item wdt:P625 ?coordinates } FILTER NOT EXISTS { ?item wdt:P31 ?skyOrLand. VALUES ?skyOrLand { wd:Q5107 wd:Q2537 wd:Q3863 wd:Q3559 wd:Q523 wd:Q318 wd:Q1972 wd:Q1632885 wd:Q1086783' +
  // nor movements (MeToo), minor planets and Kuiper belt objects (Arrokoth), civilizations and periods (Mycenaean Greece)
  ' wd:Q49773 wd:Q2985549 wd:Q1022867 wd:Q6999 wd:Q2050591 wd:Q8432 wd:Q11514315 wd:Q465299 wd:Q1620908 } }';
// "Which country gave the world...?" answers must be countries, not regions ("Balkans").
const COUNTRY_ANSWER = '?val wdt:P31 ?countryKind. FILTER(?countryKind IN (wd:Q6256, wd:Q3624078))';
// Products are things people use (cars, phones, consoles), not spacecraft or space probes.
// (Also not currencies, stadiums, buildings or bridges, which Wikidata sometimes lists with a maker.)
// Things that are not products, told apart by what Wikidata records about them: a place on the map
// (buildings, statues, bridges), a launch date (spacecraft, missions), a chemical registry number
// (dopamine) or a currency code (the Italian lira).
const NOT_CHEMICAL = ' FILTER NOT EXISTS { ?item wdt:P625 ?coords. } FILTER NOT EXISTS { ?item wdt:P619 ?launched. }' +
  ' FILTER NOT EXISTS { ?item wdt:P231 ?cas. } FILTER NOT EXISTS { ?item wdt:P498 ?currencyCode. }';
const NOT_SPACECRAFT = 'FILTER NOT EXISTS { ?item wdt:P31 ?craft. VALUES ?craft { wd:Q40218 wd:Q26529 wd:Q8142 wd:Q483110 wd:Q41176 wd:Q12280 wd:Q148578 wd:Q1424307 wd:Q2133344 wd:Q4830453 wd:Q783794 wd:Q891723 wd:Q6881511 wd:Q167037 wd:Q43229 } }';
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
// Only countries Americans know well (the two lists above) are asked about: not "What is the capital
// of Botswana?".
const COUNTRY_MAX = 0.45;
function familiarCountries(list) {
  const known = countryFamiliarity(list);
  return list.filter((e) => known(e) <= COUNTRY_MAX);
}

// Wikidata's query service gives each query up to 60 seconds and each client a limited amount of
// query time per minute, so queries run two at a time, may take up to 65 seconds, and are retried
// (after the wait the service asks for, or 10 then 30 seconds) when it is busy or a query times out.
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
// Wikidata's query engine runs an OPTIONAL block that comes first before anything else, so a lookup
// like "this item's English Wikipedia title" placed early makes it scan millions of articles (a
// 3-second query took over 60). This moves every top-level OPTIONAL block to the end of the main
// query, just before the label service, where it only looks up the items already found.
function optionalsLast(query) {
  const start = query.indexOf('{', query.search(/\bWHERE\b/i));
  if (start < 0) return query;
  let depth = 0, end = -1;
  const blocks = [], keep = [];
  let i = start + 1, segStart = i;
  for (; i < query.length; i++) {
    const c = query[i];
    if (c === '{') depth++;
    else if (c === '}') { if (depth === 0) { end = i; break; } depth--; }
    else if (depth === 0 && /^OPTIONAL\s*\{/i.test(query.slice(i, i + 12))) {
      keep.push(query.slice(segStart, i));
      let d = 0, j = query.indexOf('{', i);
      for (; j < query.length; j++) { if (query[j] === '{') d++; else if (query[j] === '}' && --d === 0) break; }
      blocks.push(query.slice(i, j + 1));
      i = j; segStart = j + 1;
    }
  }
  if (end < 0 || !blocks.length) return query;
  keep.push(query.slice(segStart, end));
  // Leave a block where it is if something after it uses a variable only that block provides
  // (e.g. a BIND of a date the OPTIONAL finds): moving it would leave that variable empty.
  const vars = (t) => new Set(String(t).match(/\?\w+/g) || []);
  const EXPR = /\b(BIND|FILTER)\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/gi;
  for (let b = blocks.length - 1; b >= 0; b--) {
    const later = keep.slice(b + 1).join(' '), all = keep.join(' ');
    const used = vars((later.match(EXPR) || []).join(' ')), bound = vars(all.replace(EXPR, ' '));
    if ([...vars(blocks[b])].some((v) => used.has(v) && !bound.has(v))) {
      keep.splice(b + 1, 0, blocks[b] + ' ' + keep.splice(b + 1, 1)[0]);
      blocks.splice(b, 1);
    }
  }
  if (!blocks.length) return query;
  let body = keep.join(' ');
  const label = body.search(/SERVICE\s+wikibase:label/i);
  body = label >= 0 ? body.slice(0, label) + ' ' + blocks.join(' ') + ' ' + body.slice(label) : body + ' ' + blocks.join(' ') + ' ';
  return query.slice(0, start + 1) + body + query.slice(end);
}
// Wikidata gives each client a limited amount of query time per minute. Over it, the service answers
// "429 Too Many Requests, retry after 10 seconds" - and in a browser that reply lacks the headers a web
// page needs to read it, so it shows up as an instant "Failed to fetch". Once some queries have worked,
// such an instant failure means "slow down": wait and ask again without using up the query's real
// attempts (up to 3 minutes per query), and run the rest of the update one query at a time.
const sparqlState = { ok: 0, throttled: false };
const THROTTLE_WAIT_MAX = 180000;
async function sparql(query) {
  query = optionalsLast(query);
  let last, throttleWaits = 0;
  const slowDown = async (seconds) => {
    const ms = Math.max(10, seconds || 0) * 1000 + Math.random() * 2000;
    if (throttleWaits + ms > THROTTLE_WAIT_MAX) return false;
    sparqlState.throttled = true; throttleWaits += ms; await wait(ms); return true;
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctl = new AbortController(), started = Date.now();
    const timer = setTimeout(() => ctl.abort(), 65000);
    try {
      const r = await fetch(ENDPOINT + encodeURIComponent(query), { signal: ctl.signal, headers: { Accept: 'application/sparql-results+json' } });
      if (r.status === 429) {
        clearTimeout(timer);
        const after = +(r.headers && r.headers.get && r.headers.get('Retry-After')) || 0;
        last = new Error('HTTP 429');
        if (await slowDown(after)) { attempt--; continue; }
        throw last;
      }
      if (r.status >= 500) {
        last = new Error('HTTP ' + r.status);
        const after = +(r.headers && r.headers.get && r.headers.get('Retry-After')) || 0;
        clearTimeout(timer);
        // The service stops a query after 60 seconds (HTTP 500). Its speed varies a lot with load, so
        // try such a query once more after a pause; other server errors get the usual retries.
        if (r.status === 500 && attempt > 0) throw last;
        await wait(Math.min(60, Math.max(after, attempt || r.status === 500 ? 30 : 10)) * 1000);
        continue;
      }
      if (!r.ok) {
        // Include the start of the reply: Wikimedia explains refusals there.
        let why = '';
        try { why = (await r.text()).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400); } catch (e) { /* no body */ }
        throw new Error('HTTP ' + r.status + (why ? ': ' + why : ''));
      }
      const data = await r.json();
      sparqlState.ok++;
      return data.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
    } catch (e) {
      last = e;
      if (e.message === 'HTTP 429') throw e;
      // An instant "Failed to fetch" after earlier queries worked is Wikidata saying "slow down".
      if (e.name === 'TypeError' && sparqlState.ok && Date.now() - started < 3000 &&
          !(typeof navigator !== 'undefined' && navigator.onLine === false) && await slowDown(10)) { attempt--; continue; }
      // Retry a timeout, a dropped connection (TypeError: "fetch failed" / "Failed to fetch") or a
      // reply cut off part-way (SyntaxError while reading the JSON); not an error reply.
      if (!['AbortError', 'TypeError', 'SyntaxError'].includes(e.name) || attempt === 2) throw e;
      await wait(10000);
    } finally { clearTimeout(timer); }
  }
  throw last;
}

// Everyday names for things Wikidata labels formally ("People's Republic of China" -> "China",
// "Kingdom of Hungary" -> "Hungary", "Putonghua" -> "Mandarin Chinese").
const PLAIN_LABELS = { "People's Republic of China": 'China', 'Republic of China': 'Taiwan', 'Putonghua': 'Mandarin Chinese', 'Standard Chinese': 'Mandarin Chinese',
  'Standard Mandarin': 'Mandarin Chinese', 'Kingdom of the Netherlands': 'Netherlands', 'Republic of Ireland': 'Ireland', 'State of Palestine': 'Palestine',
  'Kingdom of Denmark': 'Denmark', 'realm of the United Kingdom': 'United Kingdom',
  // Sports as Americans say them.
  'association football': 'soccer', 'athletics': 'track and field', 'artistic gymnastics': 'gymnastics', 'American football': 'football' };
// "Grana Padano PDO" -> "Grana Padano" (EU origin labels).
const plain = (s) => (s in PLAIN_LABELS ? PLAIN_LABELS[s] : /^Kingdom of (?!the )/.test(s) ? s.replace(/^Kingdom of /, '')
  : s.replace(/ (PDO|PGI|DOP|AOC|IGP|DOCG|DOC|AVA)$/, ''));

// Keep only subjects with exactly one answer, so no question has two right choices.
// Sorted from most famous (most Wikipedia language editions) to least.
function single(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!good(r.itemLabel) || !good(r.valLabel)) continue;
    const e = map.get(r.item) || { id: qid(r.item), name: plain(r.itemLabel), answers: new Set(), n: +r.n || 0, vn: 0 };
    e.answers.add(plain(r.valLabel));
    e.vn = Math.max(e.vn, +r.vn || 0);
    if (r.us !== undefined) e.us = Math.max(e.us || 0, +r.us || 0);
    if (r.enI) e.enI = r.enI;
    // A shortened label ("Miley") gives way to the full English Wikipedia title ("Miley Cyrus").
    if (r.enI && !/\(/.test(r.enI) && r.enI.startsWith(e.name + ' ') && !/,/.test(r.enI)) e.name = r.enI;
    if (r.enV) e.enV = r.enV;
    e.valId = qid(r.val);
    if (r.itemDescription) e.desc = r.itemDescription;
    if (r.kl) (e.kinds = e.kinds || new Set()).add(r.kl);
    if (r.viaLabel) (e.via = e.via || new Set()).add(r.viaLabel);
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
  const key = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const pool of pools) {
    // Distinct choices (ignoring case: "peso" and "Peso" are one), short enough to fit on screen.
    const seen = new Set([key(a)]), cands = [];
    // Never a choice the question itself names ("…married to Eleanor Roosevelt?" can't offer her).
    // Nor one that contains the answer or sits inside it ("Boeing" and "Boeing Commercial Airplanes").
    const asked = ` ${key(q)} `, ka = ` ${key(a)} `;
    for (const x of pool) { const k = key(x); if (x && !seen.has(k) && String(x).length <= 60 && !(k.length > 3 && asked.includes(` ${k} `)) && !(k.length > 3 && (ka.includes(` ${k} `) || ` ${k} `.includes(ka)))) { seen.add(k); cands.push(x); } }
    if (cands.length < 3) continue;
    // A few tries at wrong choices that pass the quality check (a wrong choice can't, for example,
    // share the answer's initials or duplicate it); a question that fails anyway is dropped.
    // Wrong choices are picked one at a time, each clearly different from the answer and from the
    // ones already picked (never "Airbus Helicopters" next to "Airbus Commercial Aircraft").
    const alike = (x, y) => typeof Quality !== 'undefined' && Quality.alike && Quality.alike(x, y);
    for (let tries = 0; tries < 3; tries++) {
      const w = [];
      for (const x of shuffle([...cands])) {
        if (w.length === 3) break;
        if (!alike(x, a) && !w.some((y) => alike(x, y))) w.push(x);
      }
      if (w.length < 3) break;
      const item = { q, a, w, d: clamp(d), topic, src: 'Wikidata ' + id };
      if (typeof Quality === 'undefined' || !Quality.check(item).length) return item;
    }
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
// Classical composers: born before 1940 and not singers ("You Belong with Me" is not a classical piece).
const US_COMPOSER_ERA = ' ?val wdt:P569 ?composerBorn. FILTER(YEAR(?composerBorn) < 1940) FILTER NOT EXISTS { ?val wdt:P106 ?singer. VALUES ?singer { wd:Q177220 wd:Q488205 wd:Q2252262 } }';
const US_COMPOSER = '?val wdt:P27 wd:Q30; wdt:P106 wd:Q36834. FILTER NOT EXISTS { ?item wdt:P31 ?pop. VALUES ?pop { wd:Q7366 wd:Q134556 } }';
const US_ARTIST = '?val (wdt:P27|wdt:P495) wd:Q30.';      // American singer (citizenship) or US band (origin)
// The people in a topic must really be that kind of person, so "Which of these athletes" only offers
// athletes, and "Which of these musicians" only musicians (not, say, a band's manager).
// "Who painted / wrote / directed...": the answer must be a person, not a workshop, studio or company.
const IS_PERSON = ' ?val wdt:P31 wd:Q5.';
const IS_ATHLETE = 'FILTER EXISTS { ?item wdt:P106/wdt:P279* wd:Q2066131 }';
// Common athlete and musician occupations, listed directly: following occupation subtypes is too slow.
// The sport a description names must be the answer's sport: Shawn Michaels is "American professional
// wrestler", although Wikidata's sport for him is American football (from his youth).
const SPORT_TERMS = [
  [/^football$|american football/i, /\b(football|quarterback|linebacker|running back|wide receiver|tight end|cornerback|safety|kicker|punter|lineman|NFL)\b/i],
  [/soccer|association football/i, /\b(soccer|footballer|goalkeeper|midfielder|striker|MLS)\b/i],
  [/basketball/i, /\b(basketball|NBA|WNBA)\b/i],
  [/baseball/i, /\b(baseball|pitcher|outfielder|infielder|catcher|shortstop|baseman|MLB)\b/i],
  [/hockey/i, /\b(hockey|goaltender|defenseman|NHL)\b/i],
  [/tennis/i, /\btennis\b/i], [/golf/i, /\bgolf(er)?\b/i], [/boxing/i, /\bbox(er|ing)\b/i], [/wrestling/i, /\bwrestl(er|ing)\b/i],
  [/track and field|athletics/i, /\b(sprinter|hurdler|runner|long jumper|high jumper|pole vaulter|shot putter|decathlete|heptathlete|track and field)\b/i],
  [/swimming/i, /\bswimmer\b/i], [/gymnastics/i, /\bgymnast\b/i], [/skating/i, /\bskater\b/i], [/mixed martial arts/i, /\b(mixed martial|MMA)\b/i],
  [/racing|motorsport|NASCAR/i, /\b(racing driver|race car driver|racer|NASCAR)\b/i], [/skiing/i, /\bskier\b/i], [/cycling/i, /\bcyclist\b/i],
  [/volleyball/i, /volleyball/i], [/softball/i, /softball/i], [/surfing/i, /\bsurfer\b/i], [/snowboarding/i, /snowboarder/i], [/bodybuilding/i, /bodybuilder/i]
];
const sportAgrees = (desc, sport) => {
  const named = SPORT_TERMS.filter(([, d]) => d.test(desc || ''));
  return !named.length || named.some(([a]) => a.test(sport));
};
// Music questions are about people known for music first: "American singer and actress" is, "American
// actress and singer" (Brenda Song) and "American actor" (River Phoenix) are not. And about Americans:
// a description naming another nationality ("Iranian singer") is passed over.
const MUSIC_ROLE = /\b(singer|musician|rapper|band|group|duo|trio|guitarist|drummer|pianist|composer|songwriter|DJ|record producer|vocalist|bassist|saxophonist|trumpeter|keyboardist|violinist|bandleader|music)/i;
const OTHER_ROLE = /\b(actor|actress|comedian|model|television|presenter|host|personality|YouTuber|influencer|politician|businessman|businesswoman|athlete|wrestler|writer|author|poet|director|filmmaker|dancer)\b/i;
const musicFirst = (desc) => {
  if (!desc) return true;
  const m = desc.search(MUSIC_ROLE), o = desc.search(OTHER_ROLE);
  return m >= 0 && (o < 0 || m < o) && /American/.test(desc);
};
// Keeps adult-film performers out of a family game (Wikidata lists that occupation for a few musicians).
// Aircraft are kept only when very famous (Boeing 747, Concorde): most aircraft makers and models are
// unfamiliar to players, and too many of them crowded the products topic.
const AIRCRAFT = /\b(aircraft|airliner|airplane|aeroplane|helicopter|fighter|bomber|jet|glider|airship|interceptor|warplane|seaplane|flying boat)s?\b/i;
const AIRCRAFT_FAMOUS = 70;
const FAMILY = ' FILTER NOT EXISTS { ?item wdt:P106 wd:Q488111. }';
const ATHLETE_WORDS = /\b(player|athlete|boxer|wrestler|swimmer|runner|sprinter|hurdler|jumper|thrower|skater|golfer|gymnast|diver|racer|racing driver|driver|cyclist|skier|snowboarder|surfer|skateboarder|jockey|fighter|martial artist|quarterback|pitcher|outfielder|infielder|catcher|shortstop|baseman|linebacker|receiver|running back|cornerback|safety|tackle|guard|center|forward|goalkeeper|goaltender|defenseman|bowler|fencer|rower|archer|weightlifter|powerlifter|bodybuilder|decathlete|heptathlete|triathlete|marathoner|climber|mountaineer|coach|champion|olympian|tennis|basketball|baseball|football|soccer|hockey|volleyball|softball|lacrosse|NASCAR|motorsport|rodeo)\b/i;
const ATHLETE_JOBS = 'VALUES ?aj { wd:Q2066131 wd:Q3665646 wd:Q19204627 wd:Q10871364 wd:Q11774891 wd:Q937857 wd:Q10833314 wd:Q13156709 wd:Q11338576 wd:Q10843402 wd:Q11513337 wd:Q378622 wd:Q11607585 wd:Q16029547 wd:Q13219587 wd:Q13474373 } ?item wdt:P106 ?aj.';
const MUSICIAN_JOBS = 'VALUES ?mjob { wd:Q639669 wd:Q177220 wd:Q2252262 wd:Q753110 wd:Q855091 wd:Q386854 wd:Q584301 wd:Q486748 } ?item wdt:P106 ?mjob.';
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
  { id: 'landmarks', rev: (a) => `Which of these landmarks is in ${the(a, 'country')}?`, classes: ['Q570116', 'Q4989906', 'Q12518', 'Q16560', 'Q1081138'], prop: 'P17', min: 40, q: (n) => `In which country is ${the(n)}?`, qk: (n, k) => `In which country is ${aka(k, n)}?`, base: 1, span: 8 },
  { id: 'mountains', rev: (a) => `Which of these mountains is in ${the(a, 'country')}?`, fame: [30, 150], classes: ['Q8502'], prop: 'P17', min: 35, q: (n) => `In which country is ${the(n)}?`, qk: (n, k) => `In which country is ${aka(k, n)}?`, base: 5, span: 5 },
  { id: 'paintings', rev: (a) => `Which of these paintings is by ${a}?`, fame: [20, 130], classes: ['Q3305213'], prop: 'P170', min: 25, extra: IS_PERSON, q: (n) => `Who painted "${n}"?`, base: 4, span: 6 },
  { id: 'classical', rev: (a) => `Which of these pieces did ${a} compose?`, fame: [12, 70], classes: ['Q105543609', 'Q2188189'], prop: 'P86', min: 12, extra: US_COMPOSER + US_COMPOSER_ERA, q: (n) => `Who composed "${n}"?`, base: 5, span: 5 },
  { id: 'albums', rev: (a) => `Which of these albums is by ${a}?`, fame: [30, 120], classes: ['Q482994'], prop: 'P175', min: 20, extra: US_ARTIST, q: (n) => `Which artist released the album "${n}"?`, base: 3, span: 6 },
  { id: 'songs', rev: (a) => `Which of these songs did ${a} record?`, fame: [30, 120], classes: ['Q7366', 'Q134556'], prop: 'P175', min: 20, extra: US_ARTIST, q: (n) => `Which artist recorded the song "${n}"?`, base: 2, span: 6 },
  { id: 'tv', rev: (a) => `Which of these TV series did ${a} create?`, fame: [40, 130], classes: ['Q5398426'], prop: 'P170', min: 50, extra: US_FILM + IS_PERSON, q: (n) => `Who created the TV series "${n}"?`, base: 4, span: 6 },
  { id: 'videogames', rev: (a) => `Which of these video games did ${a} develop?`, fame: [30, 110], classes: ['Q7889'], prop: 'P178', min: 40, q: (n) => `Which company developed the video game "${n}"?`, base: 4, span: 6 },
  { id: 'moons', rev: (a) => `Which of these moons orbits ${a}?`, fame: [12, 80], classes: ['Q2537'], classProp: 'wdt:P31/wdt:P279*', prop: 'P397', min: 15, q: (n) => `Which planet does ${n} orbit?`, base: 4, span: 6, only: (a) => PLANETS.includes(a), // Not provisional names ("S/2004 S 31": the letter names the planet) or non-moons ("Black Knight
    // satellite conspiracy theory").
    skip: (e) => e.name === 'Moon' || /^S\/\d{4}|conspiracy|hypothe/i.test(e.name) },
  { id: 'olympics', rev: (a) => `Which of these Olympic Games were held in ${a}?`, classes: ['Q135976384', 'Q137592217'], prop: 'P276', extra: '?val wdt:P31/wdt:P279* wd:Q515.', min: 0, byRank: true, q: (n) => `Which city hosted the ${n}?`, base: 3, span: 7 },
  { id: 'architecture', rev: (a) => `Which of these buildings did ${a} design?`, prop: 'P84', min: 40, extra: IS_PERSON, q: (n) => `Who was the architect of ${the(n)}?`, qd: (n, d) => `Who was the architect of ${aka(d, n)}?`, qk: (n, k) => `Who was the architect of ${aka(k, n)}?`, revDescribed: true, base: 6, span: 4 },
  { id: 'founders', rev: (a) => `Which of these did ${a} found?`, prop: 'P112', min: 50, extra: '?val wdt:P31 wd:Q5. ' + ORGANIZATION, q: (n) => `Who founded ${the(n)}?`, qd: (n, d) => `Who founded ${aka(d, n)}?`, qk: (n, k) => `Who founded ${aka(k, n)}?`, revDescribed: true, base: 3, span: 7 },
  { id: 'films', rev: (a) => `Which of these films did ${a} direct?`, classes: ['Q11424'], prop: 'P57', min: 50, extra: US_FILM + IS_PERSON, q: (n) => `Who directed the film "${n}"?`, base: 4, span: 6 },
  { id: 'books', rev: (a) => `Which of these did ${a} write?`, classes: ['Q7725634'], prop: 'P50', min: 35, extra: IS_PERSON, q: (n) => `Who wrote "${n}"?`, qd: (n, d) => `Who wrote the ${d} "${n}"?`, base: 3, span: 7 },
  { id: 'food', rev: (a) => `Which of these dishes comes from ${the(a, 'country')}?`, fame: [20, 140], classes: ['Q746549'], prop: 'P495', ordered: true, extra: COUNTRY_ANSWER, min: 25, q: (n) => `Which country gave the world ${n}?`, qk: (n, k) => `Which country gave the world the ${k} ${n}?`, base: 1, span: 8 },
  // ---- Added topics ----
  { id: 'us states', rev: (a) => `${a} is the capital of which US state?`, classes: ['Q35657'], prop: 'P36', min: 0, byRank: true, q: (n) => `What is the capital of the state of ${n}?`, base: 2, span: 7, skip: (e) => e.answer.includes(e.name) },
  { id: 'cities', rev: (a) => `Which of these cities is in ${the(a, 'country')}?`, classes: ['Q1549591', 'Q1637706', 'Q515'], prop: 'P17', min: 100, q: (n) => `In which country is the city of ${n}?`, base: 1, span: 8 },
  { id: 'islands', rev: (a) => `Which of these islands belongs to ${the(a, 'country')}?`, classes: ['Q23442'], prop: 'P17', min: 40, q: (n) => `Which country does ${n} belong to?`, qk: (n, k) => `Which country does the ${k} ${n} belong to?`, base: 4, span: 6 },
  // American athletes and their sports. Hand-written query: checking every athlete in the world (or
  // following occupation subtypes) takes longer than Wikidata's 60-second limit.
  // Only people Wikidata describes as athletes: Gerald Ford and John Wayne played college football,
  // but are described as a president and an actor.
  { id: 'athletes', rev: (a) => `Which of these athletes is best known for ${a}?`, prop: 'P641', min: 40, q: (n) => `Which sport is ${n} best known for?`, base: 1, span: 7,
    skip: (e) => (e.desc !== undefined && (!ATHLETE_WORDS.test(e.desc) || !sportAgrees(e.desc, e.answer))) || !primaryName(e.enI, e.name),
    query: () => `SELECT ?item ?itemLabel ?itemDescription ?val ?valLabel ?n ?us ?enI ?enV WHERE { hint:Query hint:optimizer "None".
      ${ATHLETE_JOBS} ?item wdt:P27 wd:Q30. ?item wikibase:sitelinks ?n. FILTER(?n >= 40) ?item wdt:P641 ?val. BIND(1 AS ?us) ${enTitle()} ${enTitle('?val', 'enV')} ${LABELS} }` },
  { id: 'fictional characters', rev: (a) => `Which of these characters appears in ${a}?`, fame: [20, 90], classes: ['Q95074', 'Q15632617', 'Q15773347', 'Q3658341', 'Q1114461', 'Q15711870'], prop: 'P1441', min: 30, ordered: true,
    // Characters from American, British or Canadian works only (Disney, Marvel, Friends, Harry Potter):
    // not epics like the Mahabharata or Journey to the West, which few American players know.
    extra: '?val wdt:P495 ?workOrigin. FILTER(?workOrigin IN (wd:Q30, wd:Q145, wd:Q16))', q: (n) => `Which of these does the character ${n} appear in?`, base: 1, span: 8 },
  // More American music: which band a musician belonged to, and the US state a musician was born in.
  // Membership is read both ways (the musician's "member of" and the band's member list), so a
  // musician in more than one band is reliably spotted and skipped.
  // Hand-written query: starts from American bands, then their members (much faster than starting from people).
  { id: 'band members', rev: (a) => `Which of these musicians was a member of ${a}?`, fame: [40, 160], prop: 'P463', min: 40, q: (n) => `Which band was ${n} a member of?`, base: 2, span: 7,
    // maxRatio: the person may be at most 3 times as famous as the band, so solo stars aren't asked
    // about a side project ("Which band was Elvis Presley a member of?" -> Million Dollar Quartet).
    maxRatio: 3, skip: (e) => !musicFirst(e.desc) || !primaryName(e.enI, e.name),
    query: () => `SELECT ?item ?itemLabel ?itemDescription ?val ?valLabel ?n ?vn ?enI ?enV WHERE { { SELECT ?val WHERE { VALUES ?bc { wd:Q215380 wd:Q5741069 } ?val wdt:P31 ?bc; wdt:P495 wd:Q30. } }
      { ?val wdt:P527 ?item } UNION { ?item wdt:P463 ?val } ?item wdt:P31 wd:Q5; wikibase:sitelinks ?n. FILTER(?n >= 40) ${MUSICIAN_JOBS}${FAMILY}
      ?val wikibase:sitelinks ?vn.
      ${enTitle()} ${enTitle('?val', 'enV')} ${LABELS} }` },
  // Hand-written query: American musicians first, then birthplace -> state, in that order.
  { id: 'musician states', rev: (a) => `Which of these music stars was born in ${a}?`, fame: [50, 200], prop: 'P19', via: 'P19', min: 50, skip: (e) => !musicFirst(e.desc) || !primaryName(e.enI, e.name), q: (n) => `In which US state was ${n} born?`, base: 3, span: 6,
    query: () => `SELECT ?item ?itemLabel ?itemDescription ?val ?valLabel ?n ?enI ?enV ?viaLabel WHERE { hint:Query hint:optimizer "None".
      VALUES ?job { wd:Q177220 wd:Q639669 wd:Q488205 wd:Q2252262 } ?item wdt:P106 ?job. ?item wdt:P27 wd:Q30. ?item wikibase:sitelinks ?n. FILTER(?n >= 50)
      FILTER EXISTS { ?item wdt:P264 ?recordLabel. }${FAMILY} ?item wdt:P19 ?via. ?via wdt:P131* ?val. ?val wdt:P31 wd:Q35657. ${enTitle()} ${enTitle('?val', 'enV')} ${LABELS} }` },
  { id: 'musicals', rev: (a) => `Which of these musicals did ${a} write the music for?`, fame: [12, 60], classes: ['Q2743', 'Q58483083'], prop: 'P86', min: 15, extra: US_FILM + IS_PERSON, q: (n) => `Who wrote the music for the musical "${n}"?`, base: 5, span: 5 },
  { id: 'sculptures', rev: (a) => `Which of these sculptures is by ${a}?`, fame: [15, 90], classes: ['Q860861'], prop: 'P170', min: 20, extra: IS_PERSON, q: (n) => `Who sculpted "${n}"?`, base: 5, span: 5 },
  // American bands: the US state where the band was formed (its city of formation, traced up to its state).
  { id: 'bands', rev: (a) => `Which of these bands was formed in ${a}?`, fame: [30, 130], classes: ['Q215380', 'Q5741069'], prop: 'P740/wdt:P131*', via: 'P740', min: 30, ordered: true, first: '?item wdt:P495 wd:Q30.', extra: '?val wdt:P31 wd:Q35657.', q: (n) => `In which US state ${wasWere(n)} ${bandName(n)} formed?`, base: 3, span: 6 },
  { id: 'tv networks', rev: (a) => `Which of these shows first aired on ${a}?`, fame: [40, 130], classes: ['Q5398426'], prop: 'P449', min: 40, extra: US_FILM, q: (n) => `Which network first aired "${n}"?`, base: 4, span: 6 },
  { id: 'stadiums', rev: (a) => `Which of these stadiums is in ${a}?`, fame: [25, 100], classes: ['Q483110'], prop: 'P131', min: 30, extra: CITY_ONLY, q: (n) => `In which city is ${the(n)}?`, qk: (n, k) => `In which city is ${aka(k, n)}?`, base: 4, span: 6 },
  { id: 'team cities', rev: (a) => `Which of these teams is based in ${a}?`, fame: [30, 130], classes: ['Q13393265', 'Q17156793', 'Q4498974', 'Q13027888', 'Q476028'], prop: 'P159|wdt:P131', min: 40, extra: CITY_ONLY, q: (n) => `In which city ${the(n, 'team').startsWith('the ') ? 'are' : 'is'} ${the(n, 'team')} based?`, qk: (n, k) => (/^the /.test(the(n, 'team')) ? `In which city are ${the(n, 'team')} based?` : `In which city is the ${k} ${n} based?`), base: 3, span: 6 },
  { id: 'products', rev: (a) => `Which of these did ${a} make?`, fame: [25, 120], prop: 'P176', min: 40,
    skip: (e) => e.n < AIRCRAFT_FAMOUS && AIRCRAFT.test([...(e.kinds || []), e.desc || ''].join(' | ')), ordered: true, first: '?item wdt:P176 ?val.', extra: '?val wdt:P31 ?vt. FILTER(?vt IN (wd:Q4830453, wd:Q783794, wd:Q891723, wd:Q6881511)) ' + NOT_SPACECRAFT + NOT_CHEMICAL, q: (n) => `Which company made ${the(n)}?`, qd: (n, d) => `Which company made ${aka(d, n)}?`, qk: (n, k) => `Which company made the ${n} ${k}?`, kindFirst: true, revDescribed: true, base: 1, span: 8 },
  // History: who invented or discovered something famous (one credited person only).
  // Skips inventions credited only to someone far less famous than the invention itself (e.g. the car
  // credited to an early steam-vehicle builder), which usually means the credit is disputed.
  // Numbered minor planets ("486958 Arrokoth") are discoveries few players know.
  { id: 'inventions', skip: (e) => /^\d{3,} /.test(e.name), fame: [40, 200], prop: 'P61', min: 50, maxRatio: 2.5, extra: '?val wdt:P31 wd:Q5. FILTER NOT EXISTS { ?item wdt:P31 wd:Q11344 }' + NOT_A_PLACE, q: (n) => `Who is credited with inventing or discovering ${the(n)}?`, qd: (n, d) => `Who is credited with inventing or discovering ${aka(d, n)}?`, qk: (n, k) => `Who is credited with inventing or discovering ${aka(k, n)}?`,
    rev: (a) => { const plural = /(brothers|sisters)$/i.test(a); return `Which of these ${plural ? 'are' : 'is'} ${plural && !/^the /.test(a) ? 'the ' + a : a} credited with inventing or discovering?`; },
    revDescribed: true, base: 2, span: 7 },
  { id: 'cheeses', rev: (a) => `Which of these cheeses comes from ${the(a, 'country')}?`, fame: [12, 60], classes: ['Q10943'], classProp: 'wdt:P31|wdt:P279', prop: 'P495', ordered: true, extra: COUNTRY_ANSWER, min: 15, q: (n) => `Which country does ${/cheese/i.test(n) ? n : n + ' cheese'} come from?`, base: 3, span: 6 },
  { id: 'drinks', rev: (a) => `Which of these drinks comes from ${the(a, 'country')}?`, fame: [20, 120], classes: ['Q40050', 'Q154', 'Q282', 'Q44', 'Q134768', 'Q56139'], classProp: 'wdt:P31|wdt:P279', prop: 'P495', ordered: true, extra: COUNTRY_ANSWER, min: 25, q: (n) => `Which country gave the world ${n}?`, qk: (n, k) => `Which country gave the world the ${k} ${n}?`, base: 2, span: 7 },
  // ---- American life and pop culture ----
  // Where American sitcoms are set ("In which city is the sitcom "Frasier" set?"), real US cities only.
  { id: 'sitcoms', rev: (a) => `Which of these sitcoms is set in ${a}?`, fame: [15, 90], classes: ['Q5398426'], prop: 'P840', min: 15,
    extra: US_FILM + ' ?item wdt:P136 wd:Q170238. ' + US_CITY, q: (n) => `In which city is the sitcom "${n}" set?`, base: 2, span: 7 },
  // Which franchise a character comes from ("Which franchise does the character Darth Vader come from?").
  { id: 'franchises', rev: (a) => `Which of these characters comes from the ${a} franchise?`, fame: [30, 150], classes: ['Q95074', 'Q1114461', 'Q15632617'], prop: 'P8345', min: 30,
    q: (n) => `Which franchise does the character ${n} come from?`, base: 1, span: 7 },
  // Famous American couples ("Who has been married to Beyoncé?"). Only people with one known spouse.
  { id: 'celebrity couples', rev: (a) => `Which of these celebrities has been married to ${a}?`, fame: [60, 220], prop: 'P26', min: 60,
    extra: '?item wdt:P31 wd:Q5; wdt:P27 wd:Q30. ?val wdt:P31 wd:Q5. ?val wdt:P27 wd:Q30; wikibase:sitelinks ?spouseLinks. FILTER(?spouseLinks >= 60) FILTER NOT EXISTS { ?item wdt:P26 ?otherSpouse. FILTER(?otherSpouse != ?val) } FILTER NOT EXISTS { ?val wdt:P26 ?valOther. FILTER(?valOther != ?item) }',
    q: (n) => `Who has been married to ${n}?`, base: 3, span: 6 }
];

function topicQuery(t) {
  if (t.query) return typeof t.query === 'function' ? t.query() : t.query;
  // ordered: Wikidata's engine follows the query as written (classes, then fame, then the fact):
  // much faster for topics where it would otherwise start from millions of statements.
  if (t.ordered) {
    const us = US_LINK[t.id];
    return `SELECT ?item ?itemLabel ?val ?valLabel ?n${us ? ' ?us' : ''} ?enI ?enV${t.qd || t.revDescribed ? ' ?itemDescription ?valDescription' : ''}${t.qk ? ' ?kl' : ''}${t.via ? ' ?viaLabel' : ''} WHERE {
      hint:Query hint:optimizer "None". ${t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item ${t.classProp || 'wdt:P31'} ?cls.` : ''} ${t.first || ''}
      ?item wikibase:sitelinks ?n. FILTER(?n >= ${t.min}) ?item wdt:${t.prop} ?val. ${t.extra || ''} ${usFlag(us && us[0])}
      ${enTitle()} ${enTitle('?val', 'enV')} ${t.qk ? KIND_LABELS : ''} ${t.via ? `OPTIONAL { ?item wdt:${t.via} ?via. }` : ''} ${LABELS} }`;
  }
  const cls = t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item ${t.classProp || 'wdt:P31'} ?cls.` : '';
  const vn = t.maxRatio ? '?val wikibase:sitelinks ?vn.' : '';
  const us = US_LINK[t.id];
  return `SELECT ?item ?itemLabel ?val ?valLabel ?n${t.maxRatio ? ' ?vn' : ''}${us ? ' ?us' : ''} ?enI ?enV${t.qd || t.revDescribed ? ' ?itemDescription ?valDescription' : ''}${t.qk ? ' ?kl' : ''}${t.via ? ' ?viaLabel' : ''} WHERE { ?item wdt:${t.prop} ?val. ${cls} ` +
    `?item wikibase:sitelinks ?n. FILTER(?n >= ${t.min}) ${vn} ${t.extra || ''} ${usFlag(us && us[0])} ${enTitle()} ${enTitle('?val', 'enV')} ${t.qk ? KIND_LABELS : ''} ${t.via ? `OPTIONAL { ?item wdt:${t.via} ?via. }` : ''} ${LABELS} }`;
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
  // Skip subjects named after the city they come from ("Chicago" formed in Chicago -> Illinois).
  if (t.via) list = list.filter((e) => !namesPlace(e.name, e.via));
  const R = easyRange(t.fame, list.map((e) => e.n));
  const answerIsCountry = !!(US_LINK[t.id] && US_LINK[t.id][1]);
  // How little known each subject is worldwide (0-1), then how unfamiliar to American players.
  const known = t.countries ? countryFamiliarity(list) : null;
  list.forEach((e, i) => { e.world = t.byRank ? rankOf(i, list.length) : obscurity(e.n, R); });
  // Foreign subjects that aren't well known worldwide are left out altogether (also as wrong choices).
  if (!known) list = topForeign(list.filter((e) => !tooObscureAbroad(e.world, e.us)), (e) => e.us, (e) => e.n);
  else list = familiarCountries(list);
  const o = (e) => (known ? known(e) : familiar(e.world, e.us, answerIsCountry));
  const all = list.map((e) => e.answer);
  const subjects = (e) => (SUBJECT_ANSWERS.has(t.id) || t.subjectAnswers ? [e.id, e.valId] : [e.id]);
  // Foreign wrong choices are checked like foreign subjects: their English Wikipedia titles go along
  // (q.fx) to be looked up with the page views, and the question is dropped if one isn't well known.
  const foreignTitle = new Map();
  for (const e of list) if (e.us !== undefined && e.us !== null && e.us !== '' && !+e.us) {
    foreignTitle.set(e.name, e.enI || '');
    if (!answerIsCountry) foreignTitle.set(t.plain ? t.plain(e.answer, e.name) : e.answer, e.enV || '');
  }
  const tag = (q, e) => {
    if (!q) return q;
    if (e.us !== undefined) q.us = +e.us;
    q.e = subjects(e);
    const fx = q.w.filter((w) => foreignTitle.has(w)).map((w) => foreignTitle.get(w));
    if (fx.length) q.fx = fx;
    return q;
  };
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
// Families a genre (or a description) points to, from its words: "blues rock" -> rock,
// "bluegrass" -> country, "rhythm and blues" -> soul. A genre matching no family gives [].
const GENRE_FAMILY_WORDS = [
  ['soul', /\b(rhythm and blues|r&b|soul|funk|disco|motown|gospel|doo-wop|new jack)/i],
  ['hip hop', /\b(hip[ -]hop|rap|rapper|trap|gangsta|g-funk|crunk|horrorcore)\b/i],
  ['country', /\b(country|bluegrass|americana|honky[ -]tonk|western swing|outlaw)\b/i],
  ['jazz', /\b(jazz|bebop|swing|big band|ragtime|bossa nova)\b/i],
  ['rock', /\b(rock|metal|punk|grunge|emo|hardcore|indie|new wave|shoegaze|post-\w+)\b/i],
  ['blues', /\bblues\b/i],
  ['pop', /\b(pop|dance|electropop|bubblegum|adult contemporary|teen)\b/i],
  ['folk', /\bfolk\b/i]
];
function genreFamilies(label) {
  let t = String(label || '');
  // A blues-based rock style is rock; "rhythm and blues" is soul, not blues.
  if (/\b(rock|metal)\b/i.test(t)) t = t.replace(/\bblues\b/ig, '');
  if (/rhythm and blues/i.test(t)) t = t.replace(/rhythm and blues/ig, 'r&b');
  return GENRE_FAMILY_WORDS.filter(([, re]) => re.test(t)).map(([f]) => f);
}
// A person whose English Wikipedia article title needs a qualifier ("John Smith (footballer)") shares
// the name with someone better known, so a question naming them would be ambiguous.
const primaryName = (title, name) => !title || !/\(/.test(title) || /\(/.test(name);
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
// Kinds of company (business, company, public company, enterprise).
const COMPANY = 'VALUES ?vt { wd:Q4830453 wd:Q783794 wd:Q891723 wd:Q6881511 }';
const DRINK_CLASSES = ['Q40050', 'Q154', 'Q282', 'Q44', 'Q134768', 'Q56139'];
// Big American cities, as Wikidata names them: extra wrong choices for "Where is…" landmark questions.
const BIG_US_CITIES = ['New York City', 'Los Angeles', 'Chicago', 'Houston', 'Philadelphia', 'San Francisco', 'Boston', 'Seattle',
  'Washington, D.C.', 'Atlanta', 'Miami', 'Las Vegas', 'New Orleans', 'St. Louis', 'Denver', 'Dallas', 'Detroit', 'San Diego'];
// American landmark kinds -> [topic, what to call it]. Earlier kinds win when a place has several.
const LANDMARK_KINDS = {
  Q4989906: ['monuments', 'monument'], Q170980: ['monuments', 'monument'], Q179700: ['monuments', 'statue'], Q1779653: ['monuments', 'statue'],
  Q1967454: ['monuments', 'memorial'], Q5003624: ['monuments', 'memorial'], Q575759: ['monuments', 'memorial'],
  Q11303: ['landmarks', 'skyscraper'], Q1440300: ['landmarks', 'tower'], Q12518: ['landmarks', 'tower'], Q12570: ['landmarks', 'bridge'], Q12280: ['landmarks', 'bridge'],
  Q12277: ['landmarks', 'arch'], Q860861: ['landmarks', 'sculpture'], Q2319498: ['landmarks', 'landmark'], Q570116: ['landmarks', 'landmark'],
  Q16560: ['landmarks', 'landmark'], Q481289: ['landmarks', 'landmark'], Q1081138: ['landmarks', 'historic site']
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
    // Every genre Wikidata lists for the artist is read (?any), not just the ones asked about: Jerry
    // Garcia's six genres span rock, bluegrass, folk and R&B, so he is skipped rather than called "R&B".
    query: `SELECT DISTINCT ?item ?itemLabel ?itemDescription ?g ?any ?anyLabel ?n ?enI WHERE { ${enTitle()} VALUES ?g { ${Object.keys(GENRES).map((g) => 'wd:' + g).join(' ')} }
      hint:Query hint:optimizer "None".
      ?item wdt:P136 ?g. ?item wikibase:sitelinks ?n. FILTER(?n >= 40) ?item (wdt:P27|wdt:P495) wd:Q30.
      ?item (wdt:P106|wdt:P31) ?kind. FILTER(?kind IN (wd:Q177220, wd:Q639669, wd:Q488205, wd:Q2252262, wd:Q215380, wd:Q5741069))${FAMILY}
      ?item wdt:P136 ?any. ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, genres: new Set(), all: new Map(), n: +r.n || 0, en: r.enI, desc: r.itemDescription || '' };
        e.genres.add(qid(r.g));
        if (r.any) e.all.set(qid(r.any), String(r.anyLabel || ''));
        map.set(r.item, e);
      }
      const order = Object.keys(GENRES), R = easyRange([40, 160], [...map.values()].map((e) => e.n));
      for (const e of map.values()) {
        // Only artists whose genres are all in one family (e.g. Soul and R&B); the answer is the
        // family's main genre, and wrong choices come from other families.
        const gs = [...e.genres].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        if (new Set(gs.map((g) => GENRES[g][1])).size !== 1) continue;
        // Every listed genre must belong to that same family, and none may be unknown; the
        // description must not name another family ("American country singer" is never "Rock").
        const family = GENRES[gs[0]][1];
        const fams = [...e.all].flatMap(([id, lbl]) => (GENRES[id] ? [[GENRES[id][1]]] : [genreFamilies(lbl)]));
        if (fams.some((f) => f.length !== 1 || f[0] !== family)) continue;
        const said = genreFamilies(e.desc);
        if (said.length && !said.includes(family)) continue;
        if (!primaryName(e.en, e.name) || !musicFirst(e.desc)) continue;
        const [label] = GENRES[gs[0]];
        const others = Object.values(GENRES).filter(([, f]) => f !== family).map(([l]) => l);
        out.push(rate(make(`What genre of music ${pluralBand(e.name) ? 'are' : 'is'} ${e.name} best known for?`, label, [others], e.id, 2 + 6 * obscurity(e.n, R), 'music genres'), [e.en], 2, 6));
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
        out.push(rate(make(`In what year ${wasWere(e.name)} ${bandName(e.name)} formed?`, String(y), [yearChoices(y, d >= 8 ? 2 : 4)], e.id, d, 'band years'), [e.en], 5, 5));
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
      hint:Query hint:optimizer "None".
      ?item wdt:P141 ?status. ?item wikibase:sitelinks ?n. FILTER(?n >= 60) ?item wdt:P225 ?taxon. ?item wdt:P171+ ?cls. ${LABELS} }`,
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
    query: `SELECT ?item ?itemLabel ?cls ?state ?stateLabel ?n ?enI ?locLabel WHERE { ${enTitle()} VALUES ?cls { ${Object.keys(US_PLACE_TOPICS).map((c) => 'wd:' + c).join(' ')} }
      hint:Query hint:optimizer "None".
      ?item wdt:P31 ?cls. ?item wdt:P17 wd:Q30. ?item wikibase:sitelinks ?n. FILTER(?n >= 25)
      ?item wdt:P131+ ?state. ?state wdt:P31 wd:Q35657. OPTIONAL { ?item wdt:P131 ?loc. } ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.stateLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, states: new Set(), kinds: new Set(), n: +r.n || 0, en: r.enI };
        e.states.add(r.stateLabel); e.kinds.add(qid(r.cls)); map.set(r.item, e);
        if (r.locLabel) (e.places = e.places || new Set()).add(r.locLabel);
      }
      const count = {};
      [...map.values()].forEach((e) => { count[e.name] = (count[e.name] || 0) + 1; });
      const states = [...new Set([...map.values()].flatMap((e) => [...e.states]))];
      // Group by topic; a place listed under several kinds goes with the first one in US_PLACE_TOPICS.
      const order = Object.keys(US_PLACE_TOPICS), groups = {};
      for (const e of map.values()) {
        if (e.states.size !== 1 || count[e.name] !== 1 || namesPlace(e.name, e.places)) continue;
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
    // American cars, by brand: "Which car brand makes the Camaro?", "Which of these cars is made by
    // Jeep?". The brand is left out of the model's name (it would give the answer away), and models
    // built abroad for other markets (the Ford Mondeo, by Ford of Europe) are skipped. No "what year"
    // questions: Wikidata often dates a later generation (one "Camaro" says 2015), not the first car.
    id: 'us cars',
    topics: ['cars'],
    query: `SELECT ?item ?itemLabel ?brand ?brandLabel ?n ?enI ?enV WHERE { hint:Query hint:optimizer "None".
      VALUES ?cls { wd:Q3231690 wd:Q59773381 } ?item wdt:P31 ?cls. ?item wdt:P1716 ?brand. ?brand wdt:P17 wd:Q30.
      ?item wikibase:sitelinks ?n. FILTER(?n >= 18) FILTER NOT EXISTS { ?item wdt:P495 ?origin. FILTER(?origin != wd:Q30) }
      FILTER NOT EXISTS { ?item wdt:P176 ?maker. ?maker wdt:P17 ?makerCountry. FILTER(?makerCountry != wd:Q30) }
      ${enTitle()} ${enTitle('?brand', 'enV')} ${LABELS} }`,
    build(rows, out) {
      const brandName = (b) => String(b).replace(/,? (Motor (Car )?Company|Motors?( Corporation| Company)?|Automobile Company|Division|Inc\.?)$/, '');
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.brandLabel)) continue;
        const brand = brandName(r.brandLabel);
        const e = map.get(r.item) || { id: qid(r.item), label: r.itemLabel, brands: new Set(), n: +r.n || 0, en: r.enI };
        e.brands.add(brand);
        map.set(r.item, e);
      }
      const list = [];
      for (const e of map.values()) {
        if (e.brands.size !== 1) continue;
        const brand = [...e.brands][0];
        // "Chevrolet Camaro" -> "Camaro"; a name that doesn't start with its brand, or names a market
        // ("Ford Fusion Europe"), is skipped.
        if (!e.label.startsWith(brand + ' ')) continue;
        const model = e.label.slice(brand.length + 1).trim();
        if (!/[A-Za-z]/.test(model) || model.length < 3 || /\b(Europe|Asia|Americas|Australia|China|India|Brazil|concept)\b/i.test(model)) continue;
        list.push({ ...e, brand, model });
      }
      // One car per name: generations of a model ("Camaro") keep the best-known item; a name used by
      // two brands is skipped as ambiguous.
      const byName = new Map();
      for (const e of list.sort((a, b) => b.n - a.n)) {
        const seen = byName.get(e.model);
        if (!seen) byName.set(e.model, e); else if (seen.brand !== e.brand) seen.clash = true;
      }
      const cars = [...byName.values()].filter((e) => !e.clash);
      const R = easyRange([18, 60], cars.map((e) => e.n)), brands = [...new Set(cars.map((e) => e.brand))];
      const named = (e) => `the ${e.model}`;
      cars.forEach((e, i) => {
        const o = obscurity(e.n, R), nearList = near(cars, i, 20);
        const others = (pool) => [...new Set(pool.filter((x) => x.brand !== e.brand).map((x) => x.brand))];
        out.push(rate(make(`Which car brand makes ${named(e)}?`, e.brand, [others(nearList), others(cars), brands.filter((b) => b !== e.brand)], e.id, 1 + 6 * o, 'cars'), [e.en], 1, 6, 1));
        const otherCars = (pool) => pool.filter((x) => x.brand !== e.brand).map((x) => x.model);
        out.push(rate(make(`Which of these cars is made by ${e.brand}?`, e.model, [otherCars(nearList), otherCars(cars)], e.id, 1.5 + 6 * o, 'cars'), [e.en], 1.5, 6, 1));
      });
    }
  },
  {
    // American holidays by month (and exact date when fixed): "In which month do Americans observe
    // Labor Day?", "On what date do Americans celebrate Independence Day?", "Which of these holidays
    // is observed in November?". Wikidata gives each holiday's day ("July 4", "first Monday of September").
    id: 'holidays',
    topics: ['holidays'],
    // Holidays and observances only, not annual events (Met Gala, Village Halloween Parade).
    query: `SELECT ?item ?itemLabel ?day ?dayLabel ?n ?enI WHERE { ?item wdt:P17 wd:Q30; wdt:P837 ?day; wikibase:sitelinks ?n. FILTER(?n >= 8)
      FILTER EXISTS { ?item wdt:P31/wdt:P279* ?holidayKind. VALUES ?holidayKind { wd:Q1445650 wd:Q2558684 wd:Q1197685 } } ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.dayLabel) || /^\d{4} /.test(r.itemLabel)) continue; // not "1939 New York World's Fair"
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
    query: `SELECT DISTINCT ?item ?itemLabel ?cls ?city ?cityLabel ?n ?enI WHERE { VALUES ?cls { ${Object.keys(LANDMARK_KINDS).map((c) => 'wd:' + c).join(' ')} }
      hint:Query hint:optimizer "None".
      ?item wdt:P31 ?cls. ?item wdt:P17 wd:Q30. ?item wikibase:sitelinks ?n. FILTER(?n >= 20)
      ?item wdt:P131+ ?city. ?city wdt:P31 ?ct. FILTER(?ct IN (${US_CITY_CLASSES.map((c) => 'wd:' + c).join(', ')}) || ?city = wd:Q61)
      ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.cityLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, cities: new Set(), kinds: new Set(), n: +r.n || 0, en: r.enI };
        e.cities.add(r.cityLabel); e.kinds.add(qid(r.cls)); map.set(r.item, e);
      }
      const order = Object.keys(LANDMARK_KINDS), groups = {};
      // Every landmark city (both topics) plus big cities, for wrong choices: monuments alone sit in
      // only a handful of cities, too few to offer three wrong ones.
      const allCities = [...new Set([...[...map.values()].filter((e) => e.cities.size === 1).map((e) => [...e.cities][0]), ...BIG_US_CITIES])];
      const named = {};
      for (const e of map.values()) named[e.name] = (named[e.name] || 0) + 1;
      for (const e of map.values()) {
        if (e.cities.size !== 1 || named[e.name] > 1 || /\(/.test(e.name)) continue; // not "Tacoma Narrows Bridge (2007)" // "Bank of America Plaza" (Atlanta and Dallas)
        const kind = order.find((c) => e.kinds.has(c)), [topic, noun] = LANDMARK_KINDS[kind];
        (groups[topic] = groups[topic] || []).push({ ...e, city: [...e.cities][0], noun });
      }
      for (const [topic, all] of Object.entries(groups)) {
        // At most 12 subjects per city (the most famous), so New York's many skyscrapers don't
        // make "New York City" the answer to most landmark questions.
        all.sort((a, b) => b.n - a.n);
        const perCity = {}, list = all.filter((e) => (perCity[e.city] = (perCity[e.city] || 0) + 1) <= 12);
        const R = easyRange([20, 150], list.map((e) => e.n)), cities = [...new Set([...list.map((e) => e.city), ...allCities])];
        const plural = topic === 'monuments' ? 'monuments' : 'landmarks';
        list.forEach((e, i) => {
          const o = obscurity(e.n, R), base = topic === 'monuments' ? 2 : 2, span = 7;
          // Say what it is unless the name already does ("the Lincoln Memorial", "the Space Needle").
          const kind = kindOf([e.noun], e.name, e.city), name = kind ? `${aka(kind, e.name)}` : the(e.name);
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
    query: `SELECT ?item ?itemLabel ?itemDescription ?n ?d1 ?inf ?infLabel ?in ?enI ?enV WHERE {
      ?item wdt:P737 ?inf; (wdt:P27|wdt:P495) wd:Q30; wikibase:sitelinks ?n. FILTER(?n >= 40)
      FILTER EXISTS { { ?item wdt:P264 ?recordLabel } UNION { ?item wdt:P31 wd:Q215380 } }${FAMILY}
      ?inf wikibase:sitelinks ?in. FILTER(?in >= 40)
      OPTIONAL { ?item wdt:P569|wdt:P571 ?born. BIND(YEAR(?born) AS ?d1) }
      ${enTitle()} ${enTitle('?inf', 'enV')} ${LABELS} }`,
    build(rows, out) {
      const people = new Map();
      for (const r of rows) {
        if (!good(r.itemLabel) || !good(r.infLabel)) continue;
        const e = people.get(r.item) || { id: qid(r.item), name: r.itemLabel, n: +r.n || 0, year: 9999, inf: new Map(), en: r.enI, desc: r.itemDescription };
        if (+r.d1) e.year = Math.min(e.year, +r.d1);
        const f = e.inf.get(r.inf) || { name: r.infLabel, n: +r.in || 0, en: r.enV, id: qid(r.inf) };
        e.inf.set(r.inf, f); people.set(r.item, e);
      }
      const list = [...people.values()].filter((e) => e.year < 9999 && musicFirst(e.desc) && primaryName(e.en, e.name)).sort((a, b) => b.n - a.n);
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
    query: `SELECT ?item ?itemLabel ?top ?n ?year ?precision ?endYear ?place ?placeLabel ?org ?orgLabel ?enI ?enO WHERE {
      VALUES ?top { wd:Q49773 wd:Q273120 wd:Q175331 wd:Q124757 }
      hint:Query hint:optimizer "None".
      ?cls wdt:P279* ?top. ?item wdt:P31 ?cls. ?item (wdt:P17|wdt:P495) wd:Q30. ?item wikibase:sitelinks ?n. FILTER(?n >= 12)
      FILTER NOT EXISTS { ?item wdt:P31 wd:Q188451. } FILTER NOT EXISTS { ?item wdt:P495 ?origin. FILTER(?origin != wd:Q30) }
      FILTER NOT EXISTS { ?item wdt:P17 ?land. FILTER(?land != wd:Q30) }
      FILTER NOT EXISTS { ?item wdt:P31 ?notSociety. VALUES ?notSociety { wd:Q1530022 wd:Q9174 wd:Q191087 wd:Q13414953 wd:Q968159 wd:Q7278 wd:Q1393724 wd:Q17149090 wd:Q2061186
        wd:Q477544 wd:Q19097 wd:Q11038979 wd:Q2270606 wd:Q163740 wd:Q79913 wd:Q48204 wd:Q20857065 wd:Q708676 wd:Q996839 wd:Q7210356 wd:Q989265 wd:Q1248258 wd:Q692412 wd:Q43229 } }
      FILTER NOT EXISTS { ?item wdt:P31/wdt:P279* ?faith. VALUES ?faith { wd:Q9174 wd:Q13414953 wd:Q1530022 wd:Q1826286 wd:Q477544 } }
      OPTIONAL { { ?item p:P580/psv:P580 ?when } UNION { ?item p:P585/psv:P585 ?when } UNION { ?item p:P571/psv:P571 ?when }
        ?when wikibase:timeValue ?date; wikibase:timePrecision ?precision. BIND(YEAR(?date) AS ?year) }
      OPTIONAL { ?item wdt:P582 ?ended. BIND(YEAR(?ended) AS ?endYear) }
      OPTIONAL { ?item wdt:P276 ?spot. ?spot wdt:P131* ?place. ?place wdt:P31 ?ct. FILTER(?ct IN (${US_CITY_CLASSES.map((c) => 'wd:' + c).join(', ')}) || ?place = wd:Q61) }
      OPTIONAL { ?item wdt:P112|wdt:P664 ?org. ?org wdt:P31 wd:Q5. ${enTitle('?org', 'enO')} }
      ${enTitle()} ${LABELS} }`,
    build(rows, out) {
      const map = new Map();
      for (const r of rows) {
        // Not generic labels ("protests against Donald Trump") or ones naming another country.
        if (!good(r.itemLabel) || /^[a-z]/.test(r.itemLabel) || /\b(Bulgarian|Canadian|Mexican|British|French|Iranian|Chinese)\b/.test(r.itemLabel)) continue;
        const e = map.get(r.item) || { id: qid(r.item), name: r.itemLabel, movement: false, year: 9999, places: new Set(), orgs: new Map(), n: +r.n || 0, en: r.enI };
        // A massacre, riot or attack is an event that took place, even if filed under movements.
        if (qid(r.top || '') === 'Q49773' && !EVENT_WORD.test(r.itemLabel)) e.movement = true;
        if (+r.endYear) e.endYear = Math.max(e.endYear || 0, +r.endYear);
        // Only years recorded to the year (precision 9): "1800" for the Underground Railroad is a century.
        // A round century ("1800") is a guess too, whatever its precision says.
        if (r.year && (+r.precision < 9 || +r.year % 100 === 0)) e.rough = true;
        if (+r.year > 1600 && +r.year <= new Date().getFullYear()) { e.year = Math.min(e.year, +r.year); (e.years = e.years || new Set()).add(+r.year); }
        if (r.placeLabel && good(r.placeLabel)) e.places.add(r.placeLabel);
        if (r.orgLabel && good(r.orgLabel)) e.orgs.set(r.orgLabel, { id: qid(r.org), en: r.enO });
        map.set(r.item, e);
      }
      const list = [...map.values()].sort((a, b) => b.n - a.n);
      const R = easyRange([12, 120], list.map((e) => e.n));
      const named = (e) => theEvent(e.name), us = (q, ids) => { if (q) { q.us = 1; q.e = ids; } return q; };
      list.forEach((e, i) => {
        const topic = e.movement ? 'movements' : 'protests', o = obscurity(e.n, R), nearList = near(list, i, 25);
        // Skip the year when Wikidata gives different ones (the American Revolution: 1763 and 1765).
        // Events spanning several years (protests 2015-2021) have no single year to ask about.
        if (e.year < 9999 && e.years.size === 1 && !e.rough && (e.movement || !e.endYear || e.endYear === e.year)) {
          const verb = e.movement ? 'begin' : 'take place';
          out.push(us(rate(make(`In what year did ${named(e)} ${verb}?`, String(e.year), [yearChoices(e.year, 4)], e.id, 3 + 6 * o, topic), [e.en], 3, 6), [e.id]));
          // Which of these took place in a year: wrong choices are at least 3 years away.
          // Names with a year in them ("Red Summer of 1919") would make the choice too easy to rule out.
          const others = (pool) => pool.filter((x) => x.year < 9999 && Math.abs(x.year - e.year) >= 3 && !/\b\d{4}\b/.test(x.name)).map((x) => x.name);
          out.push(us(rate(make(`Which of these ${e.movement ? 'began' : 'took place'} in ${e.year}?`, e.name, [others(nearList), others(list)], e.id, 3.5 + 6 * o, topic), [e.en], 3.5, 6), [e.id]));
        }
        if (!e.movement && e.places.size === 1) {
          const place = [...e.places][0], places = [...new Set(list.flatMap((x) => (x.places.size === 1 ? [...x.places] : [])))];
          out.push(us(rate(make(`In which city did ${named(e)} take place?`, place, [nearList.flatMap((x) => [...x.places]), places], e.id, 2 + 6 * o, topic), [e.en], 2, 6), [e.id]));
        }
        // Founders of movements only: who "organized" an event is often disputed.
        if (e.movement && e.orgs.size === 1) {
          const [org, info] = [...e.orgs][0], verb = 'founded';
          const orgs = list.filter((x) => x !== e && x.movement && x.orgs.size && !x.orgs.has(org)).flatMap((x) => [...x.orgs.keys()]);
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
    // Only the most famous cases (Roe v. Wade, Brown v. Board of Education...), by the date of the
    // decision (Wikidata's other dates can be when a case began: Plessy v. Ferguson 1886, not 1896).
    query: `SELECT ?item ?itemLabel (SAMPLE(?links) AS ?n) (MIN(YEAR(?date)) AS ?year) (MAX(YEAR(?date)) AS ?last) (SAMPLE(?enI) AS ?en) WHERE {
      ?item wdt:P4884 wd:Q11201; wikibase:sitelinks ?links. FILTER(?links >= 17)
      ?item wdt:P577 ?date. ${enTitle()}
      ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`,
    build(rows, out) {
      const now = new Date().getFullYear();
      const list = rows.filter((r) => good(r.itemLabel) && +r.year > 1789 && +r.year <= now && (!r.last || +r.last === +r.year)).map((r) => ({ id: qid(r.item), name: r.itemLabel, year: +r.year, n: +r.n || 0, en: r.en }))
        .sort((a, b) => b.n - a.n);
      const R = easyRange([17, 60], list.map((e) => e.n)), us = (q) => { if (q) { q.us = 1; } return q; };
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
  { us: `?item wdt:P17 ${US}.`, topic: 'landmarks', classes: LANDMARK_CLASSES, date: 'P571', min: 40, q: (n) => `In what year was ${the(n)} completed?`, qk: (n, k) => `In what year was ${aka(k, n)} completed?`, base: 6, span: 4 },
  { us: `?item wdt:P170/wdt:P27 ${US}.`, topic: 'sculptures', classes: ['Q860861'], date: 'P571', min: 20, fame: [15, 90], q: (n) => `In what year was the sculpture "${n}" made?`, base: 6, span: 4 },
  { us: `?item wdt:P50/wdt:P27 ${US}.`, topic: 'books', classes: ['Q7725634'], date: 'P577', min: 35, q: (n) => `In what year was "${n}" first published?`, base: 5, span: 5 },
  { topic: 'videogames', classes: ['Q7889'], date: 'P577', min: 40, fame: [30, 110], q: (n) => `In what year was the video game "${n}" first released?`, base: 5, span: 5 },
  { topic: 'tv', classes: ['Q5398426'], date: 'P580', min: 50, fame: [40, 130], extra: US_FILM, q: (n) => `In what year did the TV series "${n}" first air?`, base: 5, span: 5 },
  { topic: 'us states', classes: ['Q35657'], date: 'P571', min: 0, from: 1776, fame: [150, 300], q: (n) => `In what year did ${n} become a US state?`, base: 5, span: 4 },
  { us: `?item wdt:P17 ${US}.`, topic: 'founders', date: 'P571', min: 60, extra: '?item wdt:P112 ?founder. ?founder wdt:P31 wd:Q5.', q: (n) => `In what year was ${the(n)} founded?`, qk: (n, k) => `In what year was ${aka(k, n)} founded?`, base: 5, span: 5 },
  { us: `?item wdt:P17 ${US}.`, topic: 'stadiums', classes: ['Q483110'], date: 'P1619|wdt:P571', min: 30, from: 1850, fame: [25, 100], q: (n) => `In what year did ${the(n)} open?`, qk: (n, k) => `In what year did ${aka(k, n)} open?`, base: 6, span: 4 },
  { us: `?item wdt:P176/wdt:P17 ${US}.`, topic: 'products', date: 'P571|wdt:P577', min: 40, from: 1850, fame: [25, 120], extra: '?item wdt:P176 ?maker. ?maker wdt:P31 ?vt. ' + COMPANY + ' ' + NOT_SPACECRAFT,
    // Structures are not products ("the Statue of Unity"); a filter in the query would be too slow here.
    skip: (name, r) => /\b(Statue|Tower|Bridge|Building|Dam|Stadium|Arena|Monument|Memorial)\b/.test(name) ||
      (+r.n < AIRCRAFT_FAMOUS && AIRCRAFT.test(String(r.kinds || ''))), qk: (n, k) => `In what year was the ${n} ${k} first released?`, q: (n) => `In what year was the ${n} first released?`, base: 5, span: 5 },
  { topic: 'musicals', classes: ['Q2743', 'Q58483083'], date: 'P1191', min: 15, fame: [12, 60], extra: US_FILM, q: (n) => `In what year did the musical "${n}" premiere?`, base: 6, span: 4 },
  { topic: 'moons', classes: ['Q2537'], classProp: 'wdt:P31/wdt:P279*', date: 'P575', min: 15, from: 1600, skip: (name) => /^S\/\d{4}|conspiracy|hypothe/i.test(name), fame: [12, 80], extra: `?item wdt:P397 ?planet. VALUES ?planet { ${PLANET_IDS.map((p) => 'wd:' + p).join(' ')} }`, skip: (n) => n === 'Moon', q: (n) => `In what year was ${n} discovered?`, base: 6, span: 4 },
  { us: `?item (wdt:P17|wdt:P710) ${US}.`, topic: 'wars', classes: ['Q198'], date: 'P580', min: 50, from: 1500, fame: [50, 200], q: (n) => `In what year did ${the(n)} begin?`, base: 4, span: 5 },
  { us: `?item (wdt:P17|wdt:P710) ${US}.`, topic: 'wars', classes: ['Q198'], date: 'P582', min: 50, from: 1500, fame: [50, 200], q: (n) => `In what year did ${the(n)} end?`, base: 3, span: 6 },
  { topic: 'chemistry', classes: ['Q11344'], date: 'P575', min: 0, from: 1600, fame: [100, 220], q: (n) => `In what year was ${n} discovered?`, base: 7, span: 3 }
];
function yearQuery(t) {
  const cls = t.classes ? `VALUES ?cls { ${t.classes.map((c) => 'wd:' + c).join(' ')} } ?item ${t.classProp || 'wdt:P31'} ?cls.` : '';
  return `SELECT ?item ?itemLabel (MIN(YEAR(?date)) AS ?year) (SAMPLE(?links) AS ?n) (SAMPLE(?enI) AS ?en)${t.us ? ' (MAX(?usb) AS ?us)' : ''}${t.qk ? ' (GROUP_CONCAT(DISTINCT ?kl; separator="|") AS ?kinds)' : ''} WHERE { ${cls} ${enTitle()} ${t.qk ? KIND_LABELS : ''}
    ?item wdt:${t.date} ?date; wikibase:sitelinks ?links. FILTER(?links >= ${t.min}) ${t.extra || ''} ${usFlag(t.us, '?usb')}
    ?item rdfs:label ?itemLabel. FILTER(LANG(?itemLabel) = "en") } GROUP BY ?item ?itemLabel`;
}
function buildYears(t, rows, out) {
  const now = new Date().getFullYear(), count = {};
  const list = rows.filter((r) => good(r.itemLabel) && +r.year >= (t.from || 1000) && +r.year <= now && !(t.skip && t.skip(r.itemLabel, r)));
  list.forEach((r) => { count[r.itemLabel] = (count[r.itemLabel] || 0) + 1; });
  const R = easyRange(t.fame, list.map((r) => +r.n));
  topForeign(list.filter((r) => count[r.itemLabel] === 1), (r) => (t.us ? r.us : undefined), (r) => +r.n).forEach((r) => {
    const us = t.us ? r.us : undefined, world = obscurity(+r.n, R);
    if (tooObscureAbroad(world, us)) return;
    const y = +r.year, d = t.base + t.span * familiar(world, us);
    const kind = t.qk && /^[A-Z0-9"']/.test(r.itemLabel) ? kindOf(String(r.kinds || '').split('|'), r.itemLabel, String(y)) : '';
    const q = rate(make(kind ? t.qk(r.itemLabel, kind) : t.q(r.itemLabel), String(y), [yearChoices(y, d >= 8 ? 2 : 4)], qid(r.item), d, t.topic), [r.en], t.base, t.span, us);
    if (q && us !== undefined) q.us = +us;
    out.push(q);
  });
}

let SPARQL_WORKERS = 2;
async function loadLiveQuestions(onProgress) {
  const out = [];
  const jobs = [
    ...TOPICS.map((t) => ({ id: t.id, query: topicQuery(t), build: (rows) => buildTopic(t, rows, out) })),
    ...SPECIAL.map((s) => ({ id: s.id, topics: s.topics, query: s.query, build: (rows) => s.build(rows, out) })),
    ...YEAR_TOPICS.map((t, k) => ({ id: `${t.topic} (years ${k})`, topics: [t.topic], query: yearQuery(t), build: (rows) => buildYears(t, rows, out) }))
  ];
  let next = 0, done = 0, loaded = 0;
  const finished = new Set(), failed = [];
  sparqlState.ok = 0; sparqlState.throttled = false;
  const run = async (job) => {
    try { job.build(await sparql(job.query)); loaded++; (job.topics || [job.id]).forEach((t) => finished.add(t)); return true; }
    catch (e) { console.warn('Could not load ' + job.id, e); return false; }
  };
  // Two queries at a time, or one once Wikidata has asked us to slow down.
  async function worker(k) {
    while (next < jobs.length && (k === 0 || !sparqlState.throttled)) {
      const job = jobs[next++];
      if (!(await run(job))) failed.push(job);
      done++;
      // No internet: if the first few queries all fail, stop instead of trying all 75.
      if (!loaded && failed.length >= 4) { done = jobs.length; next = jobs.length; }
      if (onProgress) onProgress(done, jobs.length, out.filter(Boolean), finished);
    }
  }
  await Promise.all(Array.from({ length: SPARQL_WORKERS }, (_, k) => worker(k)));
  // Queries that failed (often a busy moment at Wikidata) get one more try, one at a time.
  if (loaded) for (const job of failed) {
    if (await run(job) && onProgress) onProgress(done, jobs.length, out.filter(Boolean), finished);
  }
  let pool = out.filter(Boolean);
  // Then re-rate every question by how often English Wikipedia readers visit what it's about.
  // If page views can't be fetched, questions keep the rating from Wikidata.
  if (loaded) {
    try {
      const views = await fetchViews(pool.flatMap((q) => (q.f ? [...q.f.en, ...(q.fx || []).filter(Boolean)] : [])), (d, t) => onProgress && onProgress(d, t, pool, finished, 'views'));
      pool = rateByViews(pool, views);
    } catch (e) { console.warn('Could not fetch page views', e); pool = withoutForeign(pool); pool.forEach((q) => { delete q.f; }); }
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

// Fetches average daily views over the last 60 days, 50 articles per request, one request at a time
// (Wikimedia asks apps in a browser to identify themselves and not to run requests in parallel).
const VIEWS_BUDGET_MS = 6 * 60 * 1000;
async function fetchViews(titles, onBatch) {
  const views = new Map(), list = [...new Set(titles)], batches = [];
  for (let i = 0; i < list.length; i += 50) batches.push(list.slice(i, i + 50));
  let next = 0, done = 0, ok = 0;
  // A time budget: if Wikipedia keeps asking us to slow down, stop and keep the Wikidata rating for
  // the rest, rather than leaving "Update questions" running for hours.
  const deadline = Date.now() + VIEWS_BUDGET_MS;
  async function worker() {
    while (next < batches.length) {
      const batch = batches[next++];
      try { await viewsBatch(batch, views, deadline); ok++; } catch (e) {
        console.warn('Page views failed for a batch', e);
        if (e && e.outOfTime) { next = batches.length; done = batches.length - 1; }
      }
      done++;
      if (onBatch) onBatch(done, batches.length);
      if (Date.now() > deadline) { next = batches.length; if (onBatch) onBatch(batches.length, batches.length); }
    }
  }
  await worker();
  if (batches.length && !ok) throw new Error('No page views could be fetched');
  return views;
}
async function viewsBatch(titles, views, deadline = Infinity) {
  let slowDowns = 0;
  let params = { action: 'query', prop: 'pageviews', pvipdays: '60', titles: titles.join('|'), redirects: '1', format: 'json', formatversion: '2', origin: '*' };
  for (let k = 0; k < 20; k++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
    let data;
    try {
      const r = await fetch(WIKI_API + '?' + new URLSearchParams(params), { signal: ctl.signal, headers: { 'Api-User-Agent': 'WhoWantsToBeATriviaPro/1.0 (Android TV trivia game)' } });
      if (r.status === 429 || r.status === 503) {
        // Asked to slow down: wait as told (at least 5 seconds) and try this batch again.
        const after = +(r.headers && r.headers.get && r.headers.get('Retry-After')) || 0;
        clearTimeout(timer);
        if (++slowDowns > 4) throw new Error('HTTP ' + r.status);
        const pause = Math.max(5, after) * 1000 * slowDowns;
        if (Date.now() + pause > deadline) throw Object.assign(new Error('Out of time for page views (HTTP ' + r.status + ')'), { outOfTime: true });
        await wait(pause);
        k--; continue;
      }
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
    // Non-American subjects only when English Wikipedia readers know them well (see FOREIGN_MIN_VIEWS).
    const bar = Math.min(FOREIGN_MIN_VIEWS, 0.6 * (famousAt[q.topic] || VIEWS_FAMOUS));
    if (isForeign(q) && !(q.f && q.f.v >= bar)) continue;
    if (q.fx && !q.fx.every((title) => title && views.get(title) >= bar)) continue;
    delete q.fx;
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
  return foreignNotEarly(kept);
}
// Players are American. A question about a non-American subject (a foreign city, painting, war or
// team) is asked only if every subject it names gets at least this many English Wikipedia views a
// day - the Mona Lisa, the Palace of Versailles, Arsenal, the London Olympics - (in topics whose
// best-known subjects get fewer views, like cheeses, 60% of what counts as very famous there), and never in the
// first five questions. Without page views there is no fair way to judge that, so such questions are
// left out (worldwide fame is not a guide: the Mahabharata is famous, but not to most Americans).
const FOREIGN_MIN_VIEWS = 2500, FOREIGN_MIN_LEVEL = 5;
const isForeign = (q) => q.us !== undefined && q.us !== null && q.us !== '' && !+q.us;
// In each topic only the 15 best-known foreign subjects (the Eiffel Tower, Wembley, Isaac Newton) are
// used at all, as subjects or as wrong choices: an American question shouldn't offer the Mordovia
// Arena or the Potala Palace as choices either.
const FOREIGN_PER_TOPIC = 15;
function topForeign(list, usOf, fameOf) {
  const foreign = (e) => { const u = usOf(e); return u !== undefined && u !== null && u !== '' && !+u; };
  const keep = new Set(list.filter(foreign).sort((a, b) => fameOf(b) - fameOf(a)).slice(0, FOREIGN_PER_TOPIC));
  return list.filter((e) => !foreign(e) || keep.has(e));
}
const foreignNotEarly = (pool) => pool.map((q) => { if (isForeign(q) && q.d < FOREIGN_MIN_LEVEL) q.d = FOREIGN_MIN_LEVEL; return q; });
const withoutForeign = (pool) => pool.filter((q) => !isForeign(q) && !(q.fx && q.fx.length));

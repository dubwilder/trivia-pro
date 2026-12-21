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
const Q = { console, Quality };
vm.createContext(Q);
vm.runInContext(fs.readFileSync(path.join(assets, 'questions.js'), 'utf8') +
  '\nthis.TOPICS = TOPICS; this.SPECIAL = SPECIAL; this.buildTopic = buildTopic; this.topicQuery = topicQuery;' +
  ' this.YEAR_TOPICS = YEAR_TOPICS; this.yearQuery = yearQuery; this.buildYears = buildYears; this.the = the;' +
  ' this.withoutForeign = withoutForeign; this.FAMILIAR_COUNTRIES = FAMILIAR_COUNTRIES; this.rateByViews = rateByViews; this.fetchViews = fetchViews; this.good = good; this.sparql = sparql; this.make = make; this.plain = plain;', Q);

const errors = [];
const pending = []; // async checks, awaited before reporting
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

// 1b. Players are American: American subjects count as easier, other countries' subjects as harder
//     unless world-famous, and countries go by how familiar they are to Americans.
{
  const W0 = 'http://www.wikidata.org/entity/';
  const capitals = Q.TOPICS.find((t) => t.id === 'capitals');
  const countries = [['Q142', 'France', 'Paris'], ['Q230', 'Georgia', 'Tbilisi'], ['Q16', 'Canada', 'Ottawa'], ['Q36', 'Poland', 'Warsaw'], ['Q1009', 'Cameroon', 'Yaoundé'],
    ['Q183', 'Germany', 'Berlin'], ['Q17', 'Japan', 'Tokyo'], ['Q96', 'Mexico', 'Mexico City']];
  const out = [];
  Q.buildTopic(capitals, countries.map(([id, name, cap], i) => ({ item: W0 + id, itemLabel: name, val: W0 + 'C' + i, valLabel: cap, n: String(300 - i) })), out);
  const dOf = (a) => (out.find((x) => x && x.a === a && x.q.startsWith('What')) || {}).d;
  if (dOf('Paris') > 2 || dOf('Ottawa') > 2) fail('Capitals of very familiar countries should be easy.');
  if (!dOf('Warsaw')) fail('Countries Americans know fairly well (Poland) should still be asked about.');
  // Countries Americans don't know well aren't asked about at all ("What is the capital of Cameroon?").
  if (out.some((x) => x && /Georgia|Cameroon|Tbilisi|Yaound/.test(x.q + x.a + x.w.join()))) fail('Unfamiliar countries (Georgia, Cameroon) must be left out.');
  const teams = Q.TOPICS.find((t) => t.id === 'team cities'), rows = [];
  // 20 pairs of teams, each pair equally famous worldwide: one American, one not.
  const tag2 = (i) => String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26));
  for (let i = 0; i < 40; i++) rows.push({ item: W0 + 'TM' + i, itemLabel: 'Rovers ' + tag2(i), val: W0 + 'CT' + i, valLabel: 'Port ' + tag2(i), n: String(125 - Math.floor(i / 2) * 5), us: String(i % 2) });
  const tq = []; Q.buildTopic(teams, rows, tq);
  const dOfTeam = (i) => { const x = tq.find((y) => y && y.src === 'Wikidata TM' + i && y.q.startsWith('In which')); return x ? x.d : null; };
  let pairs = 0, easier = 0;
  for (let p = 0; p < 20; p++) { const f = dOfTeam(2 * p), u = dOfTeam(2 * p + 1); if (f !== null && u !== null) { pairs++; if (u < f) easier++; } }
  if (!pairs || easier < pairs * 0.7) fail(`American teams should be easier than equally famous foreign ones (${easier} of ${pairs} pairs).`);
  // Little-known foreign teams are left out altogether, even as wrong choices; American ones stay.
  const team38 = 'Rovers ' + tag2(38);
  if (dOfTeam(38) !== null || tq.some((x) => x && (x.a === team38 || x.w.includes(team38)))) fail('A little-known foreign team should be left out entirely.');
  if (dOfTeam(39) === null) fail('A little-known American team should still be asked about.');

  // American places are asked by state, not "In which country...?" (always "United States").
  const lm = Q.TOPICS.find((t) => t.id === 'landmarks'), lq = [];
  Q.buildTopic(lm, [0, 1, 2, 3, 4, 5].map((i) => ({ item: W0 + 'LM' + i, itemLabel: 'Place ' + i, val: W0 + 'CO' + (i % 2 ? 30 : i), valLabel: i % 2 ? 'United States' : 'Country ' + i, n: String(200 - i), us: String(i % 2) })), lq);
  if (lq.some((x) => x && x.q.startsWith('In which country') && x.a === 'United States')) fail('"In which country is <American place>?" should not be asked.');
  const places = Q.SPECIAL.find((x) => x.id === 'us places'), pq = [];
  places.build([['Golden Gate Bridge', 'California', 'Q570116', 150], ['Hoover Dam', 'Nevada', 'Q570116', 120], ['Hoover Dam', 'Arizona', 'Q570116', 120],
    ['Space Needle', 'Washington', 'Q570116', 110], ['Gateway Arch', 'Missouri', 'Q570116', 100], ['Alamo Mission', 'Texas', 'Q570116', 90]]
    .map(([name, st, cls, n], i) => ({ item: W0 + 'UP' + name.length + name[0], itemLabel: name, state: W0 + 'ST' + st, stateLabel: st, cls: W0 + cls, n: String(n) })), pq);
  if (!pq.some((x) => x && x.q === 'In which US state is the Golden Gate Bridge?' && x.a === 'California')) fail('"In which US state is the Golden Gate Bridge?" was not built.');
  if (pq.some((x) => x && (x.a === 'Hoover Dam' || x.q.includes('Hoover Dam') || x.w.includes('Hoover Dam')))) fail('A place in two states must be skipped.');
}

// 1c. Movie questions only use real acting roles. A famous person who appears only in archive footage
//     or as themselves (Gerald Ford in "Forrest Gump") is never the answer, and is never offered as a
//     wrong choice for that film either.
{
  const W0 = 'http://www.wikidata.org/entity/';
  const movies = Q.SPECIAL.find((s) => s.id === 'movies and actors'), rows = [];
  if (!/pq:P3831/.test(movies.query) || !/wdt:P106/.test(movies.query)) fail('Movie query must check acting roles and occupations.');
  // Film 0 "Gump": the best-known person in its cast (Ford) only appears in archive footage.
  rows.push({ item: W0 + 'F0', itemLabel: 'Gump', n: '300', actor: W0 + 'Ford', actorLabel: 'Ford', an: '400', role: '0' });
  rows.push({ item: W0 + 'F0', itemLabel: 'Gump', n: '300', actor: W0 + 'Hanks', actorLabel: 'Hanks', an: '250', role: '1' });
  for (let f = 1; f < 30; f++) for (let s = 0; s < 3; s++) {
    const a = (f * 5 + s * 7) % 40;
    rows.push({ item: W0 + 'F' + f, itemLabel: 'Film ' + f, n: String(300 - f), actor: W0 + 'A' + a, actorLabel: String.fromCharCode(66 + (a % 20)) + String.fromCharCode(97 + Math.floor(a / 20) * 5 + (a % 5)) + 'rmond', an: String(240 - a), role: '1' });
  }
  // Ford also has a real role nowhere, so no "Which of these movies starred Ford?" question.
  const out = []; movies.build(rows, out);
  const gump = out.filter((x) => x && x.q.includes('"Gump"'));
  if (!gump.length || gump.some((x) => x.a !== 'Hanks' || x.w.includes('Ford'))) fail('Archive-footage appearances must not count as starring in a film.');
  if (out.some((x) => x && /starred Ford\?/.test(x.q))) fail('A person with no real acting role must not get a "which movie starred" question.');
}

// 1d. Every "Who ..." topic must check that its answers are people (or the right kind of person),
//     and "Which of these athletes / musicians" topics that their subjects are athletes / musicians.
for (const t of Q.TOPICS) {
  const query = Q.topicQuery(t), asksWho = /^Who\b/.test(t.q('X'));
  if (asksWho && !/\?val wdt:P31 wd:Q5\b|\?val wdt:P27 wd:Q30; wdt:P106/.test(query)) fail(`"${t.id}" asks "Who" but doesn't check that the answer is a person.`);
  if (t.rev && /of these athletes/.test(t.rev('X')) && !/Q2066131/.test(query)) fail(`"${t.id}" offers athletes but doesn't check they are athletes.`);
  if (t.rev && /of these musicians/.test(t.rev('X')) && !/Q639669/.test(query)) fail(`"${t.id}" offers musicians but doesn't check they are musicians.`);
}

// 1e. Familiarity comes from English Wikipedia page views of everything a player must know.
{
  const W0 = 'http://www.wikidata.org/entity/';
  const inv = Q.TOPICS.find((t) => t.id === 'inventions');
  if (!/enI/.test(Q.topicQuery(inv)) || !/en\.wikipedia\.org/.test(Q.topicQuery(inv))) fail('Topic queries must fetch English Wikipedia titles.');
  // [invention, inventor, American?, invention views, inventor views]
  const cases = [['Light bulb', 'Thomas Edison', 1, 5000, 6000], ['Computer mouse', 'Douglas Engelbart', 1, 1500, 150],
    ['Esperanto', 'L. L. Zamenhof', 0, 2500, 250], ['Telephone', 'Alexander Graham Bell', 1, 4000, 4000],
    ['Penicillin', 'Alexander Fleming', 0, 4500, 4000], ['World Wide Web', 'Tim Berners-Lee', 0, 4000, 3000]];
  const rows = cases.map(([a, b, us], i) => ({ item: W0 + 'IN' + i, itemLabel: a, val: W0 + 'PE' + i, valLabel: b, n: '200', vn: '200', us: String(us), enI: a, enV: b }));
  const views = new Map(cases.flatMap(([a, b, , va, vb]) => [[a, va], [b, vb]]));
  const built = []; Q.buildTopic(inv, rows, built);
  const rated = Q.rateByViews(built.filter(Boolean), views);
  const dOf = (re) => { const x = rated.find((q) => re.test(q.q)); return x ? x.d : null; };
  if (dOf(/Engelbart credited/) === null || dOf(/Engelbart credited/) < 5) fail(`"Which of these is Douglas Engelbart credited with...?" should be a later question (difficulty ${dOf(/Engelbart credited/)}).`);
  if (dOf(/Edison credited/) === null || dOf(/Edison credited/) > 3) fail(`Edison's invention should be an early question (difficulty ${dOf(/Edison credited/)}).`);
  if (rated.some((q) => /Esperanto|Zamenhof/.test(q.q) || q.a === 'Esperanto')) fail('A foreign subject few English readers visit (Zamenhof) should be left out.');
  if (rated.some((q) => q.f)) fail('Rating marks should be removed after rating.');

  // Fictional characters come only from American, British or Canadian works (the query filters by the
  // work's country), so epics few Americans know (the Mahabharata, Journey to the West) never appear.
  const chars = Q.TOPICS.find((t) => t.id === 'fictional characters');
  if (!/wdt:P495 \?workOrigin\. FILTER\(\?workOrigin IN \(wd:Q30, wd:Q145, wd:Q16\)\)/.test(Q.topicQuery(chars))) fail('Fictional characters must come from US, UK or Canadian works only.');
  const cc = [['Hermione Granger', 'Harry Potter series', 9000, 8000], ['Batman', 'DC Comics', 9000, 4000], ['Spider-Man', 'Marvel Comics', 8000, 4000],
    ['Mickey Mouse', 'Disney', 5000, 9000], ['Sherlock Holmes', 'Sherlock Holmes stories', 6000, 3000], ['Darth Vader', 'Star Wars', 6000, 9000]];
  const crows = cc.map(([a, b], i) => ({ item: W0 + 'CH' + i, itemLabel: a, val: W0 + 'WK' + i, valLabel: b, n: '150', enI: a, enV: b }));
  const cq = []; Q.buildTopic(chars, crows, cq);
  const cr = Q.rateByViews(cq.filter(Boolean), new Map(cc.flatMap(([a, b, va, vb]) => [[a, va], [b, vb]])));
  if (!cr.some((q) => /Hermione Granger/.test(q.q))) fail('Characters from British works Americans know (Hermione Granger) should stay.');
  // The American flag must survive Wikidata's query-order hint (it was silently empty with EXISTS).
  if (/EXISTS/.test(Q.topicQuery(Q.TOPICS.find((t) => t.id === 'food')))) fail('The American flag must not use EXISTS (empty with the query-order hint).');
  // Foreign subjects and foreign wrong choices need English Wikipedia fame; never before question 6.
  const fq = (q, us, en, fx, d) => ({ q, a: 'A', w: ['x', 'y', 'z'], d, topic: 'landmarks', us, f: { en, b: 2, s: 6, c: 0 }, fx });
  const fviews = new Map([['Hollywood Sign', 5000], ['Christ the Redeemer', 4000], ['Stonehenge', 6000], ['Potala Palace', 700], ['Eiffel Tower', 9000], ['France', 8000], ['Accra', 1500], ['Ghana', 3000]]);
  const fpool = () => [fq('US famous', 1, ['Hollywood Sign'], ['Christ the Redeemer', 'Stonehenge'], 3), fq('US Potala', 1, ['Hollywood Sign'], ['Potala Palace', 'Stonehenge'], 3),
    fq('Eiffel', 0, ['Eiffel Tower', 'France'], undefined, 2), fq('Accra', 0, ['Accra', 'Ghana'], undefined, 3), ...Array.from({ length: 6 }, (_, k) => fq('filler' + k, 1, ['Hollywood Sign'], undefined, 3))];
  const fr = Q.rateByViews(fpool(), fviews), has = (p, n) => p.some((q) => q.q === n);
  if (!has(fr, 'US famous') || has(fr, 'US Potala')) fail('An American question may offer famous foreign choices, but not little-known ones (the Potala Palace).');
  if (!has(fr, 'Eiffel') || has(fr, 'Accra')) fail('Famous foreign subjects (the Eiffel Tower) stay; little-known ones (Accra) go.');
  if ((fr.find((q) => q.q === 'Eiffel') || {}).d < 5) fail('A foreign question must never come before question 6.');
  const nv = Q.withoutForeign(fpool());
  if (has(nv, 'Eiffel') || has(nv, 'US famous') || !has(nv, 'filler0')) fail('Without page views, questions with foreign subjects or choices are left out.');
  if (Q.good('Godzilla movies at a glance') || Q.good('List of Marvel films') || !Q.good('Star Wars')) fail('List and overview article titles must not be used as choices.');
  // Subjects are described where their name alone may not say what they are, without giving away answers.
  {
    const inv2 = [['Deimos', 'Asaph Hall', 'smaller and outer natural satellite of Mars', 'American astronomer (1829–1907)'], ['telephone', 'Alexander Graham Bell', 'telecommunications device', 'Scottish-born inventor, scientist, and engineer'],
      ['Esperanto', 'L. L. Zamenhof', 'language created by L. L. Zamenhof', 'Polish ophthalmologist'], ['light bulb', 'Thomas Edison', 'electric light', 'American inventor'], ['Uranus', 'William Herschel', 'seventh planet from the Sun', 'German-British astronomer']];
    const dq = []; Q.buildTopic(inv, inv2.map(([a, b, da, db], i) => ({ item: W0 + 'DI' + i, itemLabel: a, val: W0 + 'DP' + i, valLabel: b, n: '200', vn: '200', itemDescription: da, valDescription: db })), dq);
    const has = (text) => dq.some((q) => q && q.q === text);
    if (!has('Who is credited with inventing or discovering the smaller and outer moon of Mars known as Deimos?')) fail('Deimos should be described as a moon of Mars.');
    if (!has('Which of these is the American astronomer Asaph Hall credited with inventing or discovering?')) fail('Asaph Hall should be described.');
    if (!has('Who is credited with inventing or discovering Esperanto?')) fail('A description naming the answer must not be used.');
    if (!has('Who is credited with inventing or discovering the telephone?')) fail('Everyday things (the telephone) need no description.');
    if (!has('Which of these is the Scottish-born inventor Alexander Graham Bell credited with inventing or discovering?')) fail('Lists of roles should keep only the first.');
  }
  // ...or what kind of thing it is, from its Wikidata class, when no description can be used.
  {
    const kindRows = (id, list) => { const out = []; Q.buildTopic(Q.TOPICS.find((t) => t.id === id), list.flatMap(([a, b, kinds], i) => kinds.map((kl) => ({ item: W0 + 'K' + id.length + i, itemLabel: a, val: W0 + 'KV' + id.length + i, valLabel: b, n: String(200 - i), vn: '200', kl }))), out); return out.filter(Boolean).map((q) => q.q); };
    const pq2 = kindRows('products', [['Phoenix', 'Rauch', ['aircraft model']], ['PlayStation 4', 'Sony', ['home video game console', 'product']], ['Walkman', 'Sony Electronics', ['brand', 'portable media player']], ['Zune', 'Microsoft', ['portable media player']], ['iPhone', 'Apple', ['smartphone model']]]);
    if (!pq2.includes('Which company made the Phoenix aircraft?')) fail('"Which company made the Phoenix aircraft?" was not built.');
    if (!pq2.includes('Which company made the PlayStation 4 video game console?')) fail('Kinds should be made plain ("video game console").');
    if (!pq2.includes('Which company made the iPhone?')) fail('Everyday product names need no kind.');
    const sq2 = kindRows('stadiums', [['Lambeau Field', 'Green Bay', ['stadium']], ['Wembley Stadium', 'London', ['stadium']], ['Wrigley Field', 'Chicago', ['baseball park']], ['Soldier Field', 'Chicago2', ['stadium']], ['Fenway Park', 'Boston', ['baseball park']]]);
    if (!sq2.includes('In which city is the stadium Lambeau Field?')) fail('Stadiums should say they are stadiums, in plain English ("the stadium Lambeau Field").');
    if (!sq2.includes('In which city is Wembley Stadium?')) fail('A name that already says what it is needs no kind.');
  }
  // A country's adjective gives the country away ("Which of these countries uses the Cuban peso?").
  {
    const gave = (q, a) => Quality.check({ q, a, w: ['Jamaica', 'Myanmar', 'Burkina Faso'], d: 3 }).length > 0;
    for (const [q, a] of [['Which of these countries uses the Cuban peso?', 'Cuba'], ['Which country gave the world French fries?', 'France'],
      ['Which country uses the British pound?', 'United Kingdom'], ['Which country gave the world Scotch whisky?', 'United Kingdom'],
      ['Which country gave the world Thai curry?', 'Thailand'], ['Which country gave the world the Chinese lantern?', 'China']]) if (!gave(q, a)) fail(`Not caught as a giveaway: "${q}" -> ${a}`);
    if (gave('What is the capital of Cuba?', 'Havana')) fail('A normal question was wrongly flagged as a giveaway.');
    // Shortened names, compound words, initials and years in titles.
    for (const [q, a2, w2] of [['Which US city is nicknamed "Philly"?', 'Philadelphia', ['Boston', 'Chicago', 'Denver']],
      ['In which month do Americans observe Juneteenth?', 'June', ['July', 'May', 'August']], ['What kind of animal is the catfish?', 'Fish', ['Bird', 'Mammal', 'Reptile']],
      ['Which US city is nicknamed "NYC"?', 'New York City', ['Boston', 'Chicago', 'Denver']], ['In what year was the album "1989" by Taylor Swift released?', '1989', ['1991', '1987', '1990']]]) {
      if (!Quality.check({ q, a: a2, w: w2, d: 3 }).length) fail(`Not caught as a giveaway: "${q}" -> ${a2}`);
    }
    for (const [q, a2, w2] of [['Which US city is nicknamed "The Windy City"?', 'Chicago', ['Boston', 'Denver', 'Seattle']], ['What kind of animal is the bald eagle?', 'Bird', ['Fish', 'Mammal', 'Reptile']],
      ['Who was the 1st President of the United States?', 'George Washington', ['John Adams', 'Thomas Jefferson', 'James Madison']], ['In which month do Americans observe Labor Day?', 'September', ['October', 'August', 'May']],
      ['Which franchise does the character Darth Vader come from?', 'Star Wars', ['Star Trek', 'Marvel', 'Harry Potter']]]) {
      if (Quality.check({ q, a: a2, w: w2, d: 3 }).length) fail(`Wrongly flagged as a giveaway: "${q}"`);
    }
    // A city in a name gives away its state: the band Chicago.
    // Wrong choices never repeat the question's own subject or contain/sit inside the answer.
    for (let k = 0; k < 20; k++) {
      const m1 = Q.make('Which of these celebrities has been married to Eleanor Roosevelt?', 'Franklin Delano Roosevelt', [['Eleanor Roosevelt', 'Pat Nixon', 'Laura Bush', 'Barbara Bush', 'Mamie Eisenhower']], 'Q1', 4, 'celebrity couples');
      if (m1 && m1.w.includes('Eleanor Roosevelt')) fail('A question must not offer its own subject as a choice.');
      const m2 = Q.make('Which company made the F-15 Eagle aircraft?', 'Boeing', [['Boeing Commercial Airplanes', 'Ford Motor Company', 'Mattel', 'Nintendo', 'Sony Group']], 'Q2', 4, 'products');
      if (!m2 || m2.w.includes('Boeing Commercial Airplanes')) fail('"Boeing Commercial Airplanes" must not be a wrong choice when the answer is "Boeing".');
    }
    // Choices must be clearly different: never "Airbus Helicopters" next to "Airbus Commercial Aircraft".
    if (!Quality.check({ q: 'Which company made the A340?', a: 'Airbus', w: ['Airbus Helicopters', 'Kamov', 'Berkshire Hathaway'], d: 2 }).length) fail('Two "Airbus" choices must be rejected.');
    if (!Quality.check({ q: 'Who was married to George H. W. Bush?', a: 'Barbara Bush', w: ['Laura Bush', 'Pat Nixon', 'Nancy Reagan'], d: 2 }).length) fail('"Barbara Bush" and "Laura Bush" are too alike.');
    if (Quality.check({ q: 'Who was the 6th President of the United States?', a: 'John Quincy Adams', w: ['John Tyler', 'James Monroe', 'Andrew Jackson'], d: 2 }).length) fail('Shared first names ("John") are fine.');
    for (let k = 0; k < 20; k++) {
      const m3 = Q.make('Which company made the 747?', 'Boeing', [['Airbus Helicopters', 'Airbus Commercial Aircraft', 'Airbus Defence and Space', 'Kamov', 'Mattel', 'Nintendo']], 'Q3', 3, 'products');
      if (!m3 || m3.w.filter((x) => /Airbus/.test(x)).length > 1) fail('make() must pick clearly different wrong choices.');
    }
    // Towns and cities are named plainly: "In what year was Philadelphia founded?", not "the county seat known as".
    const fy = []; Q.buildYears(Q.YEAR_TOPICS.find((t) => t.topic === 'founders'), [['Philadelphia', 1682, 'county seat'], ['Harvard University', 1636, 'private university'], ['Ford Motor Company', 1903, 'automobile manufacturer'], ['Boston', 1630, 'city'], ['Yale University', 1701, 'private university']]
      .map(([n2, y, kl], i) => ({ item: W0 + 'FY' + i, itemLabel: n2, year: String(y), n: String(150 - i), kinds: kl })), fy);
    if (fy.some((x) => x && /county seat|city known as/.test(x.q))) fail('Founding-year questions must not call a city "the county seat known as".');
    if (Q.plain('Pecorino Romano PDO') !== 'Pecorino Romano' || Q.plain('association football') !== 'soccer') fail('Labels should be plain ("Pecorino Romano", "soccer").');
    // Cars: the brand is left out of the model's name; generations of one model count once.
    const carQ = []; Q.SPECIAL.find((x) => x.id === 'us cars').build([['Chevrolet Camaro', 'Chevrolet', 90], ['Chevrolet Camaro', 'Chevrolet', 40], ['Ford Mustang', 'Ford Motor Company', 95],
      ['Jeep Wrangler', 'Jeep', 60], ['Dodge Charger', 'Dodge', 50], ['Cadillac Escalade', 'Cadillac', 45], ['Daewoo Lacetti', 'Chevrolet', 30], ['Tesla Model S', 'Tesla, Inc.', 80]]
      .map(([n2, b, n], i) => ({ item: W0 + 'CR' + i, itemLabel: n2, brand: W0 + 'BR' + b.length, brandLabel: b, n: String(n) })), carQ);
    if (!carQ.some((x) => x && x.q === 'Which car brand makes the Mustang?' && x.a === 'Ford')) fail('"Which car brand makes the Mustang?" (answer "Ford") was not built.');
    if (carQ.some((x) => x && /Chevrolet Camaro|Lacetti/.test(x.q + x.w.join()))) fail('Car names must leave out the brand, and models named for another brand are skipped.');
    if (carQ.filter((x) => x && x.q === 'Which car brand makes the Camaro?').length !== 1) fail('Generations of one model must give one question.');
    // Athletes are people Wikidata describes as athletes, not presidents who played college football.
    const athQ = []; Q.buildTopic(Q.TOPICS.find((t) => t.id === 'athletes'), [['Gerald Ford', 'president of the United States from 1974 to 1977', 'American football'],
      ['Tom Brady', 'American football quarterback', 'American football'], ['Serena Williams', 'American tennis player', 'tennis'], ['Muhammad Ali', 'American boxer and activist', 'boxing'],
      ['John Wayne', 'American actor (1907–1979)', 'American football'], ['Babe Ruth', 'American baseball player (1895–1948)', 'baseball'],
      ['Shawn Michaels', 'American professional wrestler', 'American football'], ['Hulk Hogan', 'American professional wrestler', 'professional wrestling']]
      .map(([n2, desc, sp], i) => ({ item: W0 + 'AT' + i, itemLabel: n2, itemDescription: desc, val: W0 + 'SP' + sp.length, valLabel: sp, n: String(200 - i), us: '1' })), athQ);
    if (athQ.some((x) => x && /Gerald Ford|John Wayne/.test(x.q + x.w.join()))) fail('Presidents and actors who played college sports are not athletes.');
    if (athQ.some((x) => x && /Shawn Michaels/.test(x.q + x.a + x.w.join()))) fail('Shawn Michaels is a wrestler: a "football" answer from Wikidata must be skipped.');
    // Genres: every genre an artist has must be in one family (Jerry Garcia: rock, bluegrass, folk, R&B -> skipped).
    const gq = []; Q.SPECIAL.find((x) => x.id === 'music genres').build([
      ...[['Q45981', 'rhythm and blues'], ['Q45981', 'bluegrass music'], ['Q45981', 'psychedelic rock'], ['Q45981', 'folk rock']].map(([g, lbl], k) => ({ item: W0 + 'JG', itemLabel: 'Jerry Garcia', itemDescription: 'American guitarist and singer (1942–1995)', g: W0 + g, any: W0 + 'AN' + k, anyLabel: lbl, n: '120', enI: 'Jerry Garcia' })),
      ...[['Q8341', 'jazz'], ['Q8341', 'swing music']].map(([g, lbl], k) => ({ item: W0 + 'CB', itemLabel: 'Count Basie', itemDescription: 'American jazz pianist and bandleader', g: W0 + g, any: W0 + 'AZ' + k, anyLabel: lbl, n: '90', enI: 'Count Basie' })),
      ...[['Q83440', 'country music']].map(([g, lbl], k) => ({ item: W0 + 'MH', itemLabel: 'Merle Haggard', itemDescription: 'American country singer', g: W0 + g, any: W0 + 'AC' + k, anyLabel: lbl, n: '80', enI: 'Merle Haggard' })),
      ...[['Q37073', 'pop music']].map(([g, lbl], k) => ({ item: W0 + 'BS', itemLabel: 'Brenda Song', itemDescription: 'American actress and singer', g: W0 + g, any: W0 + 'AP' + k, anyLabel: lbl, n: '85', enI: 'Brenda Song' }))], gq);
    if (gq.some((x) => x && /Jerry Garcia|Brenda Song/.test(x.q))) fail('Artists with genres in several families, or known mainly as actors, get no genre question.');
    if (!gq.some((x) => x && /Count Basie/.test(x.q) && x.a === 'Jazz')) fail('Count Basie should be asked about (Jazz).');
    if (!athQ.some((x) => x && x.q === 'Which sport is Tom Brady best known for?' && x.a === 'football')) fail('"association football"/"American football" should read "soccer"/"football", and real athletes stay.');
    const bandQ = []; Q.buildTopic(Q.TOPICS.find((t) => t.id === 'bands'), [['Chicago', 'Illinois', 'Chicago'], ['Eagles', 'California', 'Los Angeles'], ['Nirvana', 'Washington', 'Aberdeen'],
      ['Aerosmith', 'Massachusetts', 'Boston'], ['R.E.M.', 'Georgia', 'Athens']].map(([n2, st, pl], i) => ({ item: W0 + 'BD' + i, itemLabel: n2, val: W0 + 'BS' + st.length + st[0], valLabel: st, n: String(100 - i), viaLabel: pl })), bandQ);
    if (bandQ.some((x) => x && /^In which US state was Chicago/.test(x.q))) fail('The band Chicago (formed in Chicago) must be skipped.');
    if (!bandQ.some((x) => x && x.q === 'In which US state were the Eagles formed?')) fail('Plural band names need "were the" ("were the Eagles").');
    const cur = []; Q.buildTopic(Q.TOPICS.find((t) => t.id === 'currencies'), [['Q241', 'Cuba', 'Cuban peso'], ['Q30', 'United States', 'United States dollar'], ['Q17', 'Japan', 'Japanese yen'],
      ['Q142', 'France', 'Euro'], ['Q145', 'United Kingdom', 'Pound sterling'], ['Q96', 'Mexico', 'Mexican peso']].map(([id, n, c]) => ({ item: W0 + id, itemLabel: n, val: W0 + 'CU' + c.length + c[0], valLabel: c, n: '200' })), cur);
    const cuba = cur.find((x) => x && x.q === 'What is the official currency of Cuba?');
    if (!cuba || cuba.a !== 'Peso' || Quality.check(cuba).length) fail('"What is the official currency of Cuba?" should answer "Peso".');
    if (cur.some((x) => x && /Cuban peso|Japanese yen|Mexican peso/.test(x.q) && !Quality.check(x).length)) fail('Reverse currency questions naming the country\'s adjective must be rejected.');
  }
  const prod = Q.topicQuery(Q.TOPICS.find((t) => t.id === 'products'));
  if (!/wd:Q8142/.test(prod) || !/wd:Q483110/.test(prod)) fail('Products must exclude currencies and stadiums.');

  // Page views are read from the Wikipedia API, following normalized titles and continuation.
  const answers = [
    { batchcomplete: false, continue: { pvipcontinue: 'x', continue: '||' }, query: { normalized: [{ from: 'computer mouse', to: 'Computer mouse' }],
      pages: [{ title: 'Computer mouse', pageviews: { '2026-12-01': 1000, '2026-12-02': 2000, '2026-12-03': null } }, { title: 'Thomas Edison' }] } },
    { batchcomplete: true, query: { pages: [{ title: 'Thomas Edison', pageviews: { '2026-12-01': 6000 } }, { title: 'Nothing here', missing: true }] } }
  ];
  let calls = 0;
  Q.fetch = async (url) => { calls++; if (!/prop=pageviews/.test(url) || !/origin=\*/.test(url) && !/origin=%2A/.test(url)) throw new Error('bad url ' + url); return { ok: true, json: async () => answers[calls - 1] }; };
  Q.AbortController = AbortController; Q.setTimeout = setTimeout; Q.clearTimeout = clearTimeout; Q.URLSearchParams = URLSearchParams;
  pending.push(Q.fetchViews(['computer mouse', 'Thomas Edison', 'Nothing here']).then((v) => {
    if (v.get('computer mouse') !== 1500 || v.get('Computer mouse') !== 1500) fail('Page views were not averaged or matched to the asked title.');
    if (v.get('Thomas Edison') !== 6000) fail('Page views from a continued request were lost.');
    if (v.has('Nothing here')) fail('A missing page should have no views.');
    // If Wikipedia asks to wait longer than the time budget, give up at once (the game then keeps
    // the Wikidata rating) instead of leaving "Update questions" running for hours.
    let slow = 0; Q.console = { ...console, warn() {} }; // the failures below are expected
    Q.fetch = async () => { slow++; return { ok: false, status: 429, headers: { get: () => '1000' } }; };
    const t0 = Date.now();
    return Q.fetchViews(Array.from({ length: 500 }, (_, i) => 'T' + i)).then(() => fail('Rate-limited page views should fail.'), () => {
      if (slow > 1 || Date.now() - t0 > 2000) fail('Rate-limited page views must give up at once, not wait (' + slow + ' requests).');
    });
  }).then(() => {
    // A Wikidata query whose connection drops is tried again (home Wi-Fi blips).
    let tries = 0;
    Q.fetch = async () => { if (++tries < 2) throw new TypeError('fetch failed'); return { ok: true, status: 200, json: async () => ({ results: { bindings: [{ a: { value: 'x' } }] } }) }; };
    return Q.sparql('SELECT ?a WHERE { }').then((rows) => { if (rows.length !== 1) fail('A retried query lost its rows.'); },
      (e) => fail('A dropped Wikidata connection should be retried, not fail: ' + e.message));
  }).catch((e) => fail('Fetching page views failed: ' + e.message)));
}

// 2. Every Wikidata topic must have a well-formed query and turn sample facts into valid questions.
const W = 'http://www.wikidata.org/entity/';
const uri = (v) => W + v;
const word = (n, s) => { let w = ''; n += s * 1000; do { w += String.fromCharCode(98 + (n % 20)); n = Math.floor(n / 20); } while (n); return w[0].toUpperCase() + w.slice(1) + 'o'; };
// Queries that mark American subjects get every third subject marked American.
function sampleRows(query, seed) {
  let rows = sampleRowsRaw(query, seed);
  // Country topics only ask about countries Americans know well, so sample countries use their real ids.
  if (query.includes('VALUES ?cls { wd:Q3624078 }')) { const ids = [].concat(...Q.FAMILIAR_COUNTRIES); rows = rows.map((r, i) => ({ ...r, item: uri(ids[i % ids.length] + (i < ids.length ? '' : 'x' + i)) })); }
  return / \?us\b/.test(query) ? rows.map((r, i) => ({ ...r, us: String(i % 3 ? 0 : 1) })) : rows;
}
function sampleRowsRaw(query, seed) {
  if (query.includes('MIN(YEAR')) return Array.from({ length: 60 }, (_, i) => ({ item: uri('F' + i), itemLabel: word(i, seed), year: String(1950 + i), n: String(200 - i) }));
  if (query.includes('P246')) return Array.from({ length: 92 }, (_, i) => ({ item: uri('E' + i), itemLabel: word(i, seed), val: 'S' + word(i, seed + 1), num: String(i + 1) }));
  if (query.includes('P166')) return Array.from({ length: 60 }, (_, i) => ({ item: uri('N' + i), itemLabel: word(i, seed), prize: uri(['Q37922', 'Q35637', 'Q38104', 'Q44585'][i % 4]), year: String(1990 + i), n: String(200 - i) }));
  if (query.includes('VALUES ?top { wd:Q49773')) return Array.from({ length: 120 }, (_, i) => ({ item: uri('SO' + (i % 60)), itemLabel: word(i % 60, seed) + (i % 3 ? ' march' : ' movement'), top: uri(i % 3 ? 'Q273120' : 'Q49773'),
    n: String(120 - (i % 60)), year: String(1900 + (i % 60) * 2), place: uri('PL' + (i % 12)), placeLabel: word(i % 12, seed + 4), org: uri('OR' + (i % 60)), orgLabel: word(i % 60, seed + 6) }));
  if (query.includes('wdt:P837')) return Array.from({ length: 40 }, (_, i) => ({ item: uri('HO' + i), itemLabel: word(i, seed), day: uri('DY' + i),
    dayLabel: i % 3 ? 'first Monday of ' + ['January', 'May', 'September', 'November'][i % 4] : ['July', 'December', 'February', 'October'][i % 4] + ' ' + (1 + i), n: String(80 - i) }));
  if (query.includes('?cityLabel')) {
    const kinds = ['Q5003624', 'Q179700', 'Q570116', 'Q12518'];
    return Array.from({ length: 160 }, (_, i) => ({ item: uri('LC' + i), itemLabel: word(i, seed), cls: uri(kinds[i % 4]), city: uri('CY' + (i % 40)), cityLabel: word(i % 40, seed + 9), n: String(160 - i) }));
  }
  if (query.includes('wdt:P1716')) { const B = ['Ford', 'Chevrolet', 'Dodge', 'Jeep', 'Cadillac', 'Chrysler', 'Lincoln', 'Tesla', 'Buick', 'Pontiac'];
    return Array.from({ length: 200 }, (_, i) => ({ item: uri('CR' + i), itemLabel: B[i % 10] + ' ' + word(i, seed), brand: uri('BR' + (i % 10)), brandLabel: B[i % 10], n: String(70 - (i >> 2)) })); }
  if (query.includes('wdt:P1449')) return Array.from({ length: 120 }, (_, i) => ({ item: uri('NC' + (i >> 1)), itemLabel: word(i >> 1, seed), nick: 'The ' + word(i, seed + 3) + ' City', n: String(250 - i) }));
  if (query.includes('wdt:P737')) return Array.from({ length: 150 }, (_, i) => ({ item: uri('IN' + (i >> 1)), itemLabel: word(i >> 1, seed), n: String(200 - i), d1: String(1930 + ((i >> 1) % 60)),
    inf: uri('IF' + (i % 50)), infLabel: word(i % 50, seed + 5), in: String(150 - (i % 50)) }));
  if (query.includes('wdt:P1071')) {
    const kinds = ['Q10943', 'Q746549', 'Q40050'];
    return Array.from({ length: 150 }, (_, i) => ({ item: uri('UF' + i), itemLabel: word(i, seed), kind: uri(kinds[i % 3]), state: uri('ST' + (i % 50)), stateLabel: word(i % 50, seed + 7), n: String(90 - Math.floor(i / 2)) }));
  }
  if (query.includes('wdt:P131+ ?state')) {
    const classes = ['Q570116', 'Q483110', 'Q8502', 'Q23442', 'Q1549591'];
    return Array.from({ length: 200 }, (_, i) => ({ item: uri('UP' + i), itemLabel: word(i, seed), cls: uri(classes[i % 5]), state: uri('ST' + (i % 50)), stateLabel: word(i % 50, seed + 7), n: String(220 - i) }));
  }
  if (query.includes('quantityAmount ?h')) return Array.from({ length: 100 }, (_, i) => ({ item: uri('H' + i), itemLabel: word(i, seed), h: String(1000 + i * 75), n: String(200 - i) }));
  if (query.includes('wdt:P1083 ?cap')) return Array.from({ length: 100 }, (_, i) => ({ item: uri('C' + i), itemLabel: word(i, seed), cap: String(20000 + i * 900), n: String(150 - i) }));
  if (query.includes('wdt:P136 ?g')) {
    const ids = ['Q11399', 'Q37073', 'Q11401', 'Q83440', 'Q8341', 'Q131272', 'Q43343'];
    return Array.from({ length: 140 }, (_, i) => ({ item: uri('G' + i), itemLabel: word(i, seed), g: uri(ids[i % ids.length]), n: String(200 - i) }));
  }
  if (query.includes('wdt:P571 ?d')) return Array.from({ length: 120 }, (_, i) => ({ item: uri('BY' + i), itemLabel: word(i, seed), year: String(1960 + (i % 50)), n: String(200 - i) }));
  if (query.includes('?year >= 1950')) return Array.from({ length: 150 }, (_, i) => ({ item: uri('MY' + i), itemLabel: word(i, seed), cls: uri(i % 3 ? 'Q7366' : 'Q482994'), val: uri('Ar' + (i % 50)), valLabel: word(i % 50, seed + 1), year: String(i % 2 ? 1955 + (i % 25) : 2010 + (i % 14)), n: String(300 - i) }));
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
  if (query.includes('pq:P1545')) return Array.from({ length: 46 }, (_, i) => ({ item: uri('P' + i), itemLabel: word(i, seed), ord: String(i + 1), start: (1789 + i * 4) + '-03-04T00:00:00Z' }));
  if (query.includes('P171+')) return Array.from({ length: 80 }, (_, i) => ({ item: uri('A' + i), itemLabel: word(i, seed).toLowerCase(), taxon: 'Genus species' + i, cls: uri(['Q5113', 'Q7377', 'Q10908', 'Q127282', 'Q10811'][i % 5]), n: String(300 - i) }));
  return Array.from({ length: 120 }, (_, i) => ({ item: uri('I' + seed + '_' + i), itemLabel: word(i, seed), val: uri('V' + (i % 30)),
    valLabel: query.includes('P397') ? ['Jupiter', 'Saturn', 'Uranus', 'Neptune'][i % 4] : word(i % 30, seed + 500), n: String(400 - i), vn: String(400 - i) }));
}
const pool = [];
const jobs = [...Q.TOPICS.map((t) => [t.id, Q.topicQuery(t), (rows, out) => Q.buildTopic(t, rows, out)]),
              ...Q.SPECIAL.map((s) => [s.id, s.query, (rows, out) => s.build(rows, out), s.topics]),
              ...Q.YEAR_TOPICS.map((t, k) => [`${t.topic} (years ${k})`, Q.yearQuery(t), (rows, out) => Q.buildYears(t, rows, out), [t.topic]])];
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

// 2b. Wording: every question reads as a sentence, with no doubled or stray articles.
for (const x of pool) {
  const q = x.q;
  if (!/^[A-Z0-9"]/.test(q) || !q.endsWith('?') || /\s{2}/.test(q) || /\b(the|a|an) (the|a|an)\b/i.test(q) || /\bthe The\b/.test(q) || /\b(\w+) \1\b/i.test(q.replace(/"[^"]*"/g, '""')))
    { fail(`Badly worded question: ${q}`); break; }
}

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

// 3b. Games must mix the kinds of question: who, what, when, where and how.
{
  const formCount = {}; let distinct = 0, repeats = 0, runs = 1000;
  for (let r = 0; r < runs; r++) {
    const forms = Ladder.pick(pool, [], []).map((x) => Ladder.formOf(x));
    forms.forEach((f) => { formCount[f] = (formCount[f] || 0) + 1; });
    distinct += new Set(forms).size;
    forms.forEach((f, i) => { if (i && f === forms[i - 1]) repeats++; });
  }
  const total = Object.values(formCount).reduce((a, b) => a + b, 0);
  for (const f of ['who', 'what', 'when', 'where', 'how']) if (!formCount[f] || formCount[f] / total < 0.04) fail(`Games rarely ask "${f}" questions (${Math.round(((formCount[f] || 0) * 100) / total)}%).`);
  if (distinct / runs < 4) fail(`Games use only ${(distinct / runs).toFixed(1)} kinds of question on average.`);
  console.log('Kinds of question across games: ' + Object.entries(formCount).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${Math.round((100 * n) / total)}%`).join(', ') +
    ` | ${(distinct / runs).toFixed(1)} kinds per game | same kind twice in a row: ${Math.round((100 * repeats) / (runs * 14))}% of steps`);
}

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

  // Questions 1-5 must come from a spread of categories, both as estimated and when subjects turn out
  // to be less famous than expected (as with real Wikidata).
  // The same subject (a singer, an actor, a landmark) must not appear twice in one game, and should
  // rarely come back in the next few games (music topics share one list of artists in the simulation,
  // as Lady Gaga appears in songs, albums, 80s-2000s music, genres and birth states).
  {
    let twice = 0, back = 0, total = 0, games = 0;
    for (let t = 0; t < 4; t++) {
      let seenQ = [], seenS = []; const history = [];
      for (let g = 0; g < 20; g++, games++) {
        const game = Ladder.pick(sim, [], seenQ, seenS), flat = game.flatMap((x) => Ladder.subjectsOf(x));
        if (new Set(flat).size < flat.length) twice++;
        const last3 = new Set(history.slice(-3).flat());
        flat.forEach((x) => { total++; if (last3.has(x)) back++; });
        history.push(flat);
        seenQ = [...seenQ, ...game.map((x) => x.q)].slice(-2000); seenS = [...seenS, ...game.flatMap((x) => Ladder.rememberOf(x))].slice(-Ladder.RECENT_MEMORY);
      }
    }
    if (twice > games * 0.02) fail(`${twice} of ${games} games used the same subject twice.`);
    if (back / total > 0.03) fail(`${(100 * back / total).toFixed(1)}% of subjects came back within 3 games.`);
    console.log(`Subjects: ${twice} of ${games} games used one twice; ${(100 * back / total).toFixed(1)}% came back within 3 games.`);
  }

  // A very common answer (in real data, "New York City" answers many city questions) must not keep
  // coming back: here it answers a quarter of all city questions.
  {
    const skewed = sim.map((x) => ({ ...x })); let k = 0;
    skewed.forEach((x) => { if (/^(In which city|Where did|Where is)/.test(x.q) && (k++) % 4 === 0 && !x.w.includes('New York City')) x.a = 'New York City'; });
    let withNyc = 0, again = 0, games = 0;
    for (let t = 0; t < 4; t++) {
      let seenQ = [], seenS = []; const hist = [];
      for (let g = 0; g < 20; g++, games++) {
        const game = Ladder.pick(skewed, [], seenQ, seenS), has = game.some((x) => x.a === 'New York City');
        if (has) { withNyc++; if (hist.slice(-3).some(Boolean)) again++; }
        hist.push(has);
        seenQ = [...seenQ, ...game.map((x) => x.q)].slice(-2000); seenS = [...seenS, ...game.flatMap((x) => Ladder.rememberOf(x))].slice(-Ladder.RECENT_MEMORY);
      }
    }
    if (withNyc / games > 0.12) fail(`A very common answer appeared in ${Math.round(100 * withNyc / games)}% of games.`);
    if (again > Math.max(1, withNyc * 0.1)) fail(`A very common answer came back within 3 games ${again} times.`);
    console.log(`Common answers: "New York City" (a quarter of city questions) in ${Math.round(100 * withNyc / games)}% of games, back within 3 games ${again} times.`);
  }

  for (const [label, pool] of [['estimated', sim], ['real-world', simulate(0.6)]]) {
    const counts = {}; let distinct = 0, slots = 0; const runs = 300;
    for (let g = 0; g < runs; g++) {
      const first5 = Ladder.pick(pool, [], []).slice(0, 5).map((x) => Ladder.categoryOf(x));
      first5.forEach((c) => { counts[c] = (counts[c] || 0) + 1; slots++; });
      distinct += new Set(first5).size;
    }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (distinct / runs < 4.5) fail(`Questions 1-5 (${label}) come from only ${(distinct / runs).toFixed(1)} categories per game.`);
    if (top[1] / slots > 0.2) fail(`Questions 1-5 (${label}) are ${Math.round((100 * top[1]) / slots)}% ${top[0]}.`);
    if (Object.keys(counts).length < Object.keys(Ladder.CATEGORIES).length) fail(`Questions 1-5 (${label}) never use: ${Object.keys(Ladder.CATEGORIES).filter((c) => !counts[c]).join(', ')}.`);
    console.log(`Questions 1-5 (${label}): ${(distinct / runs).toFixed(1)} categories per game; largest ${top[0]} ${Math.round((100 * top[1]) / slots)}%.`);
  }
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

(async () => {
await Promise.all(pending);
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\nCheck FAILED: ${errors.length} problem(s).`);
  process.exit(1);
}
console.log(`Check passed: all ${jobs.length} Wikidata queries build valid questions (${pool.length} from sample data).`);
console.log(`Difficulty climb by question 1-15: ${Array.from({ length: Ladder.LEVELS }, (_, i) => Ladder.target(i)).join(', ')}`);
console.log('1,000 sample games all got harder from start to finish, with at most 2 questions per topic.');
})();

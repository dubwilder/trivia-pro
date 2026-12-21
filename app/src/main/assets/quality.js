// Question quality checks. Used by the game (live and built-in questions)
// and by tools/check-questions.js during the build.
const Quality = (() => {
  const NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    hundred: 100, thousand: 1000, million: 1000000,
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
    single: 1, double: 2, triple: 3, dozen: 12, pair: 2, twice: 2, once: 1 };
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'at', 'to', 'for', 'by', 'with', 'from',
    'is', 'are', 'was', 'de', 'la', 'le', 'el', 'von', 'van', 'der', 'du', 'des', 'di', 'da',
    // general category words that a question's wording can share with an answer without giving it away
    'city', 'company', 'state', 'country', 'island', 'islands', 'river', 'lake', 'mount', 'band', 'team', 'club',
    'inc', 'ltd', 'corporation', 'group', 'republic', 'kingdom', 'united',
    // kinds of works and places named in a question's wording ("Which of these buildings...",
    // "Which of these shows...", "Which network first aired...")
    'building', 'buildings', 'show', 'shows', 'series', 'network', 'film', 'films', 'movie', 'movies', 'album', 'albums', 'song', 'songs',
    'game', 'games', 'novel', 'book', 'books', 'tower', 'stadium', 'arena', 'park', 'museum', 'church', 'cathedral', 'palace', 'castle', 'bridge']);

  // Lowercase, strip accents, split into words, and turn number words into digits.
  function words(text) {
    return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/(\d),(\d)/g, '$1$2').split(/[^a-z0-9]+/).filter(Boolean)
      .map((w) => (w in NUM ? String(NUM[w]) : w.replace(/^(\d+)(st|nd|rd|th|s)$/, '$1')));
  }
  // Country and state names whose adjective isn't spelled like the name ("France" / "French").
  const DEMONYM = { france: 'french', spain: 'spanish', netherlands: 'dutch', holland: 'dutch', britain: ['british', 'brit'], england: 'english',
    scotland: ['scottish', 'scotch', 'scots'], wales: 'welsh', greece: 'greek', switzerland: 'swiss', sweden: 'swedish', denmark: 'danish', finland: 'finnish',
    poland: 'polish', turkey: 'turkish', ireland: 'irish', norway: 'norwegian', china: 'chinese', italy: 'italian', cyprus: 'cypriot',
    madagascar: 'malagasy', laos: 'lao', philippines: 'filipino', iceland: 'icelandic', lebanon: 'lebanese', sudan: 'sudanese',
    malta: 'maltese', portugal: 'portuguese', vietnam: 'vietnamese', japan: 'japanese', taiwan: 'taiwanese', nepal: 'nepalese',
    bhutan: 'bhutanese', senegal: 'senegalese', congo: 'congolese', burma: 'burmese', myanmar: 'burmese', yemen: 'yemeni', kuwait: 'kuwaiti',
    bahrain: 'bahraini', qatar: 'qatari', bangladesh: 'bangladeshi', pakistan: 'pakistani', afghanistan: 'afghan', uzbekistan: 'uzbek',
    kazakhstan: 'kazakh', tajikistan: 'tajik', kyrgyzstan: 'kyrgyz', turkmenistan: 'turkmen', croatia: 'croat', serbia: 'serb', bosnia: 'bosnian',
    slovakia: 'slovak', slovenia: 'slovene', czechia: 'czech', belarus: 'belarusian', peru: 'peruvian', monaco: 'monegasque', mexico: 'mexican',
    argentina: 'argentine', ghana: 'ghanaian', madrid: 'madrileno', texas: 'texan', hawaii: 'hawaiian', paris: 'parisian' };
  // Endings that turn a place name into its adjective or people: Cuba -> Cuban, Peru -> Peruvian, Thai -> Thailand.
  const SUFFIX = /^(n|an|ian|ean|ese|i|ish|ic|er|ers|s|es|ns|ans|ians|land|ia|vian|ite|ites)$/;
  const extends_ = (short, long) => short.length >= 4 && long.startsWith(short) && SUFFIX.test(long.slice(short.length));
  // Shared start covering most of the shorter word: "Philly" / "Philadelphia", "Juneteenth" / "June".
  const sharedStart = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; return k >= 4 && k >= (2 / 3) * Math.min(a.length, b.length); };
  // Two words point to the same thing: same word, same first 5 letters, mostly the same start, a place
  // and its adjective.
  const related = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5)) || sharedStart(a, b) ||
    extends_(a, b) || extends_(b, a) || [].concat(DEMONYM[a] || []).includes(b) || [].concat(DEMONYM[b] || []).includes(a);
  // A question word ending in an answer word gives it away: "catfish" -> fish, "blackbird" -> bird.
  const endsIn = (qw, aw) => aw.length >= 4 && qw.length >= aw.length + 2 && qw.endsWith(aw);
  // A multi-word answer's initials: "New York City" -> nyc, "Los Angeles" -> la.
  const initials = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/)
    .filter((x) => x && !['the', 'of', 'and', 'a', 'an'].includes(x)).map((x) => x[0]).join('');
  // Extra words a multi-word answer is known by: "United Kingdom" -> British, "United States" -> American.
  const ALSO = [[/\bunited kingdom\b/, ['british', 'english', 'scottish', 'scotch', 'welsh']], [/\bunited states\b/, ['american']],
    [/\bnew zealand\b/, ['zealander', 'kiwi']], [/\bsouth korea\b|\bnorth korea\b/, ['korean']], [/\bsaudi arabia\b/, ['saudi']]];

  // Choices must be clearly different from one another: no two may share a distinctive word
  // ("Airbus Helicopters" / "Airbus Commercial Aircraft", "Laura Bush" / "Barbara Bush", "Niger" /
  // "Nigeria"). Generic words ("Memorial", "Stadium", "Summer Olympics") and common first names
  // ("John Adams" / "John Tyler") don't count.
  const GENERIC = new Set([...STOP, 'states', 'olympics', 'summer', 'winter', 'memorial', 'monument', 'statue', 'center', 'centre',
    'square', 'plaza', 'national', 'international', 'american', 'house', 'hall', 'avenue', 'street', 'fountain', 'theatre', 'theater',
    'school', 'university', 'college', 'airport', 'station', 'county', 'mountain', 'peak', 'valley', 'falls', 'beach', 'harbor', 'canyon',
    'desert', 'forest', 'ocean', 'gulf', 'cape', 'point', 'records', 'entertainment', 'studios', 'pictures', 'television', 'broadcasting',
    'channel', 'media', 'productions', 'airlines', 'motors', 'motor', 'systems', 'technologies', 'foods', 'brothers', 'sons', 'company',
    'football', 'basketball', 'baseball', 'hockey', 'soccer', 'tennis', 'cheese', 'sauce', 'cake', 'bread', 'soup', 'salad', 'wine', 'beer',
    'music', 'award', 'prize', 'cup', 'championship', 'world', 'great', 'little', 'saint', 'santa', 'port', 'fort', 'north', 'south', 'east', 'west',
    'upper', 'lower', 'central', 'grand', 'royal', 'golden', 'star', 'super', 'black', 'white', 'blue', 'green', 'first', 'last', 'young', 'boys', 'girls',
    'field', 'garden', 'gardens', 'dome', 'bowl', 'coliseum', 'ballpark', 'speedway',
    // everyday words in titles ("When You Wish Upon a Star" / "When Johnny Comes Marching Home")
    'when', 'what', 'where', 'which', 'while', 'your', 'that', 'this', 'there', 'they', 'them', 'then', 'than', 'have', 'will',
    'been', 'were', 'into', 'over', 'under', 'about', 'just', 'like', 'come', 'came', 'more', 'some', 'only', 'also', 'back', 'down',
    'here', 'each', 'every', 'never', 'ever', 'still', 'very', 'much', 'make', 'made', 'upon', 'without', 'within', 'tonight', 'today', 'river', 'lake', 'island', 'islands', 'bay', 'day', 'night', 'love', 'life', 'time', 'part']);
  const GIVEN = new Set(['john', 'james', 'george', 'william', 'thomas', 'charles', 'robert', 'michael', 'david', 'richard', 'joseph',
    'edward', 'henry', 'mary', 'elizabeth', 'anne', 'jane', 'sarah', 'frank', 'paul', 'peter', 'mark', 'andrew', 'harry', 'jack',
    'steven', 'stephen', 'chris', 'christopher', 'daniel', 'matthew', 'anthony', 'kevin', 'brian', 'jennifer', 'jessica', 'linda',
    'susan', 'margaret', 'karen', 'nancy', 'lisa', 'betty', 'helen', 'ruth', 'dorothy', 'alice', 'grace', 'lucy', 'louis', 'arthur',
    'albert', 'walter', 'frederick', 'francis', 'samuel', 'benjamin', 'jacob', 'adam', 'ryan', 'justin', 'taylor', 'kelly', 'martin',
    'scott', 'eric', 'jason', 'jeff', 'jeffrey', 'larry', 'gary', 'jerry', 'billy', 'bill', 'bobby', 'tommy', 'jimmy', 'johnny', 'joe',
    'emily', 'emma', 'olivia', 'anna', 'julia', 'laura', 'rachel', 'rebecca', 'diana', 'catherine', 'katherine', 'kate', 'ellen', 'carol']);
  const distinctive = (text) => words(text).filter((x) => x.length >= 4 && /^[a-z]+$/.test(x) && !GENERIC.has(x) && !GIVEN.has(x));
  // The shared distinctive word of two choices, or '' when they are clearly different.
  function alike(x, y) {
    const wy = distinctive(y);
    for (const a of distinctive(x)) for (const b of wy) if (related(a, b)) return a;
    return '';
  }

  // Returns a list of problems; an empty list means the question is fine.
  function check(item) {
    const problems = [];
    const { q, a, w } = item;
    if (!q || !a || !Array.isArray(w) || w.length !== 3) return ['needs a question, an answer and exactly 3 wrong choices'];
    if (!(Number.isInteger(item.d) && item.d >= 1 && item.d <= 10)) problems.push('needs a difficulty from 1 to 10');
    const choices = [a, ...w].map((c) => String(c).trim());
    if (choices.some((c) => !c)) problems.push('has an empty choice');
    if (new Set(choices.map((c) => words(c).join(' '))).size !== 4) problems.push('has duplicate choices');
    if (choices.some((c) => c.length > 60)) problems.push('has a choice too long to fit on screen');
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const shared = alike(choices[i], choices[j]);
      if (shared) { problems.push(`choices "${choices[i]}" and "${choices[j]}" are too alike (both "${shared}")`); i = j = 4; }
    }

    const qWords = words(q);
    const qText = ' ' + qWords.join(' ') + ' ';
    const aWords = words(a);
    const aText = ' ' + aWords.join(' ') + ' ';
    for (const [re, extra] of ALSO) if (re.test(aText)) aWords.push(...extra);
    const wrongWords = new Set(w.flatMap(words));
    // 1. The whole answer appears in the question ("seven-continent model" -> 7).
    if (aWords.length && qText.includes(aText)) problems.push(`question contains the answer "${a}"`);
    // 2. A word that only the right answer has also appears in the question
    //    ("capital of Mexico?" -> "Mexico City", "Portugal" -> "Portuguese").
    else {
      const clue = aWords.find((aw) => !STOP.has(aw) && (aw.length > 2 || /^\d+$/.test(aw)) &&
        ![...wrongWords].some((ww) => related(aw, ww)) && qWords.some((qw) => related(aw, qw) || endsIn(qw, aw)));
      if (clue) problems.push(`question gives away the answer "${a}" (shares "${clue}")`);
      // 3. The answer's initials appear in the question ("NYC" -> New York City).
      const ini = initials(a);
      // Initials count only when written in capitals in the question ("NYC", not the word "did").
      const capsWords = (String(q).match(/\b[A-Z](?:\.?[A-Z])+\.?(?=\W|$)/g) || []).map((x) => x.replace(/\./g, '').toLowerCase());
      if (!clue && words(a).length >= 2 && ini.length >= 2 && capsWords.includes(ini) && !w.some((x) => initials(x) === ini)) {
        problems.push(`question gives away the answer "${a}" (its initials "${ini.toUpperCase()}")`);
      }
    }
    return problems;
  }
  return { check, words, related, alike };
})();
if (typeof module !== 'undefined') module.exports = Quality;

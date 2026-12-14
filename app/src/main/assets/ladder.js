// Builds the 15-question climb. Question 1 targets difficulty 1 and question 15
// targets difficulty 10; each question is never easier than the one before it.
//
// To keep games varied, each question is chosen in three steps:
// 1. a category (Geography, Music, Sports...), each equally likely, avoiding categories used in
//    the last few questions (so questions 1-5 come from five different categories when possible)
//    and using at most 3 questions from one category per game;
// 2. a topic within that category, preferring topics not yet used (at most 2 per topic per game);
// 3. a question within that topic, preferring a different kind (who, what, when, where, how)
//    from the previous question.
// Most of the time, foreign subjects are left out before these steps when anything else fits,
// since players are American.
const Ladder = (() => {
  const LEVELS = 15, MAX_D = 10;
  const target = (i) => Math.round(1 + (i * (MAX_D - 1)) / (LEVELS - 1));
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const PER_TOPIC = 2, PER_CATEGORY = 3, CATEGORY_GAP = 4;
  // How often foreign subjects (us: 0) are passed over when something else fits.
  const US_PREFERENCE = 0.8;

  const CATEGORIES = {
    'Geography': ['capitals', 'continents', 'currencies', 'languages', 'landmarks', 'monuments', 'mountains', 'us states', 'cities', 'islands'],
    'Science & nature': ['moons', 'chemistry', 'animal types'],
    'History & people': ['us presidents', 'nobel prizes', 'inventions', 'wars'],
    'Arts & literature': ['paintings', 'sculptures', 'books', 'fictional characters', 'architecture', 'classical'],
    'Movies & TV': ['films', 'film years', 'what movie', 'who starred', 'tv', 'tv networks', 'sitcoms'],
    'Music': ['songs', 'albums', '80s music', '90s music', '2000s music', 'bands', 'band members', 'musician states',
      'music genres', 'band years', 'music years', 'musicals', 'influences'],
    'Sports': ['athletes', 'athlete countries', 'stadiums', 'team cities', 'olympics'],
    'Food & drink': ['food', 'cheeses', 'drinks'],
    'Business & technology': ['products', 'videogames', 'founders'],
    'Pop culture & Americana': ['holidays', 'city nicknames', 'franchises', 'celebrity couples'],
    'American history & society': ['movements', 'protests', 'court cases']
  };
  const CATEGORY_OF = {};
  for (const [c, topics] of Object.entries(CATEGORIES)) topics.forEach((t) => { CATEGORY_OF[t] = c; });
  const categoryOf = (x) => CATEGORY_OF[x.topic] || 'Other';

  // The kind of question: who, what, when, where or how.
  const formOf = (x) => {
    const q = x.q || '';
    if (/^(In what year|When|In which month|On what date)\b/i.test(q) || /\bin which year\?$/i.test(q) || /\bis observed in\b/i.test(q)) return 'when';
    if (/^(How|About how)\b/i.test(q)) return 'how';
    if (/^(Where|In which (country|city|US state)|On which continent|Which country|Which US city)\b/i.test(q) ||
        /\b(is the capital of which|is in|are in|belongs to|comes from|come from|was formed in|was born in|is based in|were held in|in which of these countries)\b/i.test(q)) return 'where';
    if (/^(Who|Which (artist|company|band|of these (actors|athletes|musicians|characters|celebrities)))\b/i.test(q) || /\bwho is credited\b|\bwas a major influence on\b/i.test(q)) return 'who';
    return 'what';
  };

  // The people and things a question is about (Wikidata ids): its subject, plus the person, band or
  // work in its answer where that matters ("Which artist recorded "Poker Face"?" is about the song and
  // Lady Gaga). Countries, states and other category-like answers aren't counted.
  const subjectsOf = (x) => x.e || (x.src ? [String(x.src).replace('Wikidata ', '')] : []);
  // What a shown question adds to the recent-subjects memory: its subjects, and when its answer is a
  // person, band or work, that name too (marked "@"), so it isn't offered again soon as a wrong choice.
  const rememberOf = (x) => [...subjectsOf(x), ...(subjectsOf(x).length > 1 ? ['@' + x.a] : [])];

  const groupBy = (list, key) => {
    const m = new Map();
    for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
    return m;
  };
  // Keeps the preferred subset if it isn't empty.
  const prefer = (list, test) => { const p = list.filter(test); return p.length ? p : list; };

  function choose(cands, state) {
    if (!cands.length) return null;
    const { topics, cats, recent, lastForm } = state;
    // Most of the time, leave out foreign subjects (us: 0) when anything else fits.
    if (Math.random() < US_PREFERENCE) cands = prefer(cands, (x) => String(x.us) !== '0');
    // 1. Category: avoid recently used ones and full ones, if possible.
    const byCat = groupBy(cands, categoryOf);
    let catNames = [...byCat.keys()];
    catNames = prefer(catNames, (c) => (cats[c] || 0) < PER_CATEGORY);
    catNames = prefer(catNames, (c) => !recent.includes(c));
    const cat = any(catNames);
    // 2. Topic within the category: prefer unused topics, and ones offering a different kind of question.
    const byTopic = groupBy(byCat.get(cat), (x) => x.topic);
    let topicNames = [...byTopic.keys()];
    topicNames = prefer(topicNames, (t) => !topics[t]);
    if (lastForm) topicNames = prefer(topicNames, (t) => byTopic.get(t).some((x) => formOf(x) !== lastForm));
    // 3. Question within the topic: prefer a different kind from the previous question, and usually
    //    an American subject (questions marked us: 1) over a foreign one (us: 0).
    return any(prefer(byTopic.get(any(topicNames)), (x) => formOf(x) !== lastForm));
  }

  // live and bank are lists of { q, a, w, d, topic }. seen lists recently asked questions, oldest
  // first. Unseen questions are preferred; when every question at a level has been seen, the
  // one seen longest ago is reused. recentSubjects lists the subjects of recent games' questions:
  // questions about them are passed over when anything else fits, so the same star doesn't keep
  // coming back in different questions. Within a game, no subject is used twice.
  function pick(live, bank, seen = [], recentSubjects = []) {
    const order = new Map();
    [...seen].forEach((q, i) => order.set(q, i));
    const recent = new Set(recentSubjects), usedSubjects = new Set();
    const fresh = (x) => !subjectsOf(x).some((s) => recent.has(s)) && ![x.a, ...(x.w || [])].some((n) => recent.has('@' + n));
    const byD = groupBy(live.concat(bank), (x) => x.d);
    const used = new Set(), topics = {}, cats = {}, game = [];
    const low = (s) => String(s).toLowerCase();
    // Don't put two questions in one game where one's text contains the other's answer.
    const clash = (x) => game.some((y) => (y.a.length > 3 && low(x.q).includes(low(y.a))) || (x.a.length > 3 && low(y.q).includes(low(x.a))));
    // Also try not to offer an earlier answer as a wrong choice, or an earlier wrong choice as the answer.
    const echoes = (x) => game.some((y) => (x.w || []).includes(y.a) || (y.w || []).includes(x.a));
    let prev = 1;
    for (let i = 0; i < LEVELS; i++) {
      const want = Math.max(target(i), prev);
      const state = { topics, cats, recent: game.slice(-CATEGORY_GAP).map(categoryOf), lastForm: game.length ? formOf(game[game.length - 1]) : null };
      let choice = null;
      // First try keeping to the per-topic limit; relax it only if nothing else fits.
      for (const strict of [true, false]) {
        if (choice) break;
        const ok = (x) => !used.has(x.q) && !used.has(x.a) && !clash(x) && !(strict && ((topics[x.topic] || 0) >= PER_TOPIC || subjectsOf(x).some((s) => usedSubjects.has(s)) || echoes(x)));
        // Exact difficulty first; otherwise the nearest one, trying harder before easier,
        // but never easier than the previous question.
        for (let dist = 0; dist <= MAX_D && !choice; dist++) {
          for (const d of dist ? [want + dist, want - dist] : [want]) {
            if (d < prev || d > MAX_D) continue;
            const atD = byD.get(d) || [];
            choice = choose(prefer(atD.filter((x) => !order.has(x.q) && ok(x)), fresh), state);
            if (!choice) {
              const old = prefer(atD.filter(ok), fresh);
              for (const x of old) if (!choice || order.get(x.q) < order.get(choice.q)) choice = x;
            }
            if (choice) break;
          }
        }
      }
      if (!choice) break;
      topics[choice.topic] = (topics[choice.topic] || 0) + 1;
      cats[categoryOf(choice)] = (cats[categoryOf(choice)] || 0) + 1;
      used.add(choice.q); used.add(choice.a);
      subjectsOf(choice).forEach((s) => usedSubjects.add(s));
      prev = choice.d;
      game.push(choice);
    }
    return game;
  }
  return { pick, target, formOf, categoryOf, subjectsOf, rememberOf, CATEGORIES, LEVELS, MAX_D, US_PREFERENCE };
})();
if (typeof module !== 'undefined') module.exports = Ladder;

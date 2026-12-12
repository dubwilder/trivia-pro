// Builds the 15-question climb. Question 1 targets difficulty 1 and question 15
// targets difficulty 10; each question is never easier than the one before it.
// To keep games varied, at most 2 questions come from any one live topic.
const Ladder = (() => {
  const LEVELS = 15, MAX_D = 10;
  const target = (i) => Math.round(1 + (i * (MAX_D - 1)) / (LEVELS - 1));
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const PER_TOPIC = 2;

  // Picks a topic first, then a question within it, so no single topic dominates any
  // question slot. Built-in questions (general knowledge of every kind) count as one topic
  // with double weight. Topics not yet used in this game are preferred.
  const BUILT_IN = 'built-in', BUILT_IN_WEIGHT = 2;
  function pickByTopic(cands, topics) {
    if (!cands.length) return null;
    const byTopic = new Map();
    for (const x of cands) {
      const t = x.topic || BUILT_IN;
      if (!byTopic.has(t)) byTopic.set(t, []);
      byTopic.get(t).push(x);
    }
    let names = [...byTopic.keys()];
    const unused = names.filter((t) => t === BUILT_IN || !topics[t]);
    if (unused.length) names = unused;
    const weight = (t) => (t === BUILT_IN ? BUILT_IN_WEIGHT : 1);
    let r = Math.random() * names.reduce((s, t) => s + weight(t), 0);
    for (const t of names) { r -= weight(t); if (r < 0) return any(byTopic.get(t)); }
    return any(byTopic.get(names[names.length - 1]));
  }

  // live and bank are lists of { q, a, w, d, topic }. seen lists recently asked questions, oldest
  // first. Unseen questions are preferred; when every question at a level has been seen, the
  // one seen longest ago is reused.
  function pick(live, bank, seen = []) {
    const order = new Map();
    [...seen].forEach((q, i) => order.set(q, i));
    const used = new Set(), topics = {}, game = [];
    const low = (s) => String(s).toLowerCase();
    // Don't put two questions in one game where one's text contains the other's answer.
    const clash = (x) => game.some((y) => (y.a.length > 3 && low(x.q).includes(low(y.a))) || (x.a.length > 3 && low(y.q).includes(low(x.a))));
    let prev = 1;
    for (let i = 0; i < LEVELS; i++) {
      const want = Math.max(target(i), prev);
      let choice = null;
      // First try keeping to the per-topic limit; relax it only if nothing else fits.
      for (const strict of [true, false]) {
        if (choice) break;
        const ok = (x) => !used.has(x.q) && !used.has(x.a) && !clash(x) && !(strict && x.topic && (topics[x.topic] || 0) >= PER_TOPIC);
        // Exact difficulty first; otherwise the nearest one, trying harder before easier,
        // but never easier than the previous question.
        for (let dist = 0; dist <= MAX_D && !choice; dist++) {
          for (const d of dist ? [want + dist, want - dist] : [want]) {
            if (d < prev || d > MAX_D) continue;
            choice = pickByTopic(live.concat(bank).filter((x) => x.d === d && !order.has(x.q) && ok(x)), topics);
            if (!choice) {
              for (const x of live.concat(bank)) {
                if (x.d === d && ok(x) && (!choice || order.get(x.q) < order.get(choice.q))) choice = x;
              }
            }
            if (choice) break;
          }
        }
      }
      if (!choice) break;
      if (choice.topic) topics[choice.topic] = (topics[choice.topic] || 0) + 1;
      used.add(choice.q); used.add(choice.a);
      prev = choice.d;
      game.push(choice);
    }
    return game;
  }
  return { pick, target, LEVELS, MAX_D };
})();
if (typeof module !== 'undefined') module.exports = Ladder;

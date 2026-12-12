// Builds the 15-question climb. Question 1 targets difficulty 1 and question 15
// targets difficulty 10; each question is never easier than the one before it.
// To keep games varied, at most 2 questions come from any one live topic.
const Ladder = (() => {
  const LEVELS = 15, MAX_D = 10;
  const target = (i) => Math.round(1 + (i * (MAX_D - 1)) / (LEVELS - 1));
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const PER_TOPIC = 2;

  // live and bank are lists of { q, a, w, d }. seen is a Set of recently asked questions.
  // Live (fresh) questions are preferred, then unseen ones, then anything left.
  function pick(live, bank, seen = new Set()) {
    const groups = [live.filter((x) => !seen.has(x.q)), bank.filter((x) => !seen.has(x.q)), live, bank];
    const used = new Set(), topics = {}, game = [];
    let prev = 1;
    for (let i = 0; i < LEVELS; i++) {
      const want = Math.max(target(i), prev);
      let choice = null;
      // First try keeping to the per-topic limit; relax it only if nothing else fits.
      for (const strict of [true, false]) {
        if (choice) break;
        const ok = (x) => !used.has(x.q) && !used.has(x.a) && !(strict && x.topic && (topics[x.topic] || 0) >= PER_TOPIC);
        // Exact difficulty first; otherwise the nearest one, trying harder before easier,
        // but never easier than the previous question.
        for (let dist = 0; dist <= MAX_D && !choice; dist++) {
          for (const d of dist ? [want + dist, want - dist] : [want]) {
            if (d < prev || d > MAX_D) continue;
            for (const g of groups) {
              const c = g.filter((x) => x.d === d && ok(x));
              if (c.length) { choice = any(c); break; }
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

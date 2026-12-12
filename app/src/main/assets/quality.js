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
    'inc', 'ltd', 'corporation', 'group', 'republic', 'kingdom', 'united']);

  // Lowercase, strip accents, split into words, and turn number words into digits.
  function words(text) {
    return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/(\d),(\d)/g, '$1$2').split(/[^a-z0-9]+/).filter(Boolean)
      .map((w) => (w in NUM ? String(NUM[w]) : w.replace(/^(\d+)(st|nd|rd|th|s)$/, '$1')));
  }
  const related = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));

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

    const qWords = words(q);
    const qText = ' ' + qWords.join(' ') + ' ';
    const aWords = words(a);
    const wrongWords = new Set(w.flatMap(words));
    // 1. The whole answer appears in the question ("seven-continent model" -> 7).
    if (aWords.length && qText.includes(' ' + aWords.join(' ') + ' ')) problems.push(`question contains the answer "${a}"`);
    // 2. A word that only the right answer has also appears in the question
    //    ("capital of Mexico?" -> "Mexico City", "Portugal" -> "Portuguese").
    else {
      const clue = aWords.find((aw) => !STOP.has(aw) && (aw.length > 2 || /^\d+$/.test(aw)) &&
        ![...wrongWords].some((ww) => related(aw, ww)) && qWords.some((qw) => related(aw, qw)));
      if (clue) problems.push(`question gives away the answer "${a}" (shares "${clue}")`);
    }
    return problems;
  }
  return { check, words };
})();
if (typeof module !== 'undefined') module.exports = Quality;

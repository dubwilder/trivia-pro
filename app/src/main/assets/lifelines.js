// Call Isaiah J. Milo: a simulated friend whose answer comes with a human sense of how sure he is.
// He sounds more confident on easier questions. His confidence is a hint, never a guarantee:
// "sure" is right about 85% of the time, "fairly sure" about 74%, "I think" about 57%,
// "not sure" about 30%, and "guessing" is a random pick.
const Pal = (() => {
  const LINES = {
    sure: [
      'Oh, I know this one! It\'s {X}. I\'m sure of it.',
      'That\'s {X}. I\'m certain. I\'d bet my house on it.',
      'Easy, it\'s {X}. I\'m 100% sure.',
      '{X}. No doubt about it, I\'m sure.'
    ],
    fairly: [
      'I\'m pretty sure it\'s {X}.',
      'I\'m fairly confident it\'s {X}. I\'d go with that.',
      'I\'d say {X}. Yeah, I\'m pretty sure.',
      'I think I remember this... it\'s {X}. Pretty sure.'
    ],
    think: [
      'Hmm... I think it\'s {X}, but don\'t hold me to it.',
      'I think it\'s {X}. That\'s my best guess.',
      'I want to say {X}... yes, I think so.',
      'It rings a bell... I think {X}?'
    ],
    unsure: [
      'Ooh, that\'s a tough one. Maybe {X}? I\'m not sure.',
      'I\'m really not sure. If I had to pick, {X}?',
      'I\'m going back and forth here... maybe {X}?',
      'I don\'t really know, but something tells me {X}.'
    ],
    guessing: [
      'Honestly, I have no idea. I\'d just be guessing {X}.',
      'Sorry, that\'s way out of my league. Maybe {X}, but it\'s a total guess.',
      'I\'ve got nothing, I\'m afraid. If you made me choose... {X}?',
      'No clue, sorry! Pure guess: {X}.'
    ]
  };
  const any = (a) => a[Math.floor(Math.random() * a.length)];

  // How often Isaiah is right at each level of confidence. "Guessing" is a true random pick.
  const ACCURACY = { sure: 0.85, fairly: 0.74, think: 0.57, unsure: 0.3 };
  // How likely each level of confidence is at a given difficulty (1 easy - 10 expert).
  function confidenceFor(d) {
    const k = d - 1;
    const w = { sure: Math.max(0.05, 0.55 - 0.05 * k), fairly: 0.3, think: 0.12 + 0.012 * k, unsure: 0.03 + 0.025 * k, guessing: 0.02 + 0.022 * k };
    let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const [level, x] of Object.entries(w)) { r -= x; if (r < 0) return level; }
    return 'guessing';
  }

  // d: question difficulty 1-10. choices: answer positions still showing.
  // right: position of the right answer. label(i): how to say an answer, e.g. "B, Paris".
  function advise(d, choices, right, label) {
    const level = confidenceFor(d);
    const wrongs = choices.filter((i) => i !== right);
    const p = level === 'guessing' ? 1 / choices.length : ACCURACY[level];
    const guess = Math.random() < p || !wrongs.length ? right : any(wrongs);
    return { guess, level, text: any(LINES[level]).replace('{X}', label(guess)) };
  }
  return { advise, LINES };
})();
if (typeof module !== 'undefined') module.exports = Pal;

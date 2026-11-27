// Voice follow: works out which word of the answer you are saying right now.
// It compares the last few words you said with a small window of the script
// and allows misheard words, skipped words and ad-libs.
(function (root) {
  const norm = (w) => w.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');
  const words = (text) => (text || '').split(/\s+/).map(norm).filter(Boolean);

  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[a.length][b.length];
  }

  // Close enough? Exact, one typo for words of 4+ letters, or same 5-letter start.
  function same(a, b) {
    if (a === b) return true;
    if (a.length >= 4 && b.length >= 4 && lev(a, b) <= 1) return true;
    return a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5);
  }

  // How many of the spoken words (newest first) line up with the script ending at index j.
  // Allows one skipped word in the script and one extra word in speech.
  function score(script, j, tail) {
    let s = 0; let i = tail.length - 1; let k = j; let skips = 0;
    while (i >= 0 && k >= 0) {
      if (same(tail[i], script[k])) { s++; i--; k--; }
      else if (skips < 2 && k > 0 && same(tail[i], script[k - 1])) { skips++; k--; }
      else if (skips < 2 && i > 0 && same(tail[i - 1], script[k])) { skips++; i--; }
      else break;
    }
    return s;
  }

  class Follower {
    constructor(text = '') { this.setScript(text); }
    setScript(text) { this.script = words(text); this.pos = Math.min(this.pos || 0, this.script.length); }
    reset(text) { this.pos = 0; this.setScript(text); }

    // heard: the words you said since the answer appeared. Returns the next word index to read.
    update(heard) {
      const tail = words(heard).slice(-6);
      if (!tail.length || !this.script.length) return this.pos;
      let best = -1; let bestScore = 0;
      const from = Math.max(0, this.pos - 3); const to = Math.min(this.script.length - 1, this.pos + 25);
      for (let j = from; j <= to; j++) {
        const s = score(this.script, j, tail);
        // Prefer more matched words, then the spot closest to where you were.
        if (s > bestScore || (s === bestScore && s > 0 && Math.abs(j - this.pos) < Math.abs(best - this.pos))) { best = j; bestScore = s; }
      }
      const need = tail.length >= 2 ? 2 : 1;
      const nearEnough = bestScore === 1 ? best >= this.pos - 1 && best <= this.pos + 2 && this.script[best].length >= 3 : true;
      if (bestScore >= need || (bestScore === 1 && nearEnough && tail.length === 1)) {
        if (best + 1 > this.pos || bestScore >= 4) this.pos = best + 1; // only jump back on a strong match
        return this.pos;
      }
      // Re-anchor: lost nearby, so search the whole answer. Needs 3+ words in a row to jump (back or far ahead).
      let far = -1; let farScore = 0;
      for (let j = 0; j < this.script.length; j++) {
        const s = score(this.script, j, tail);
        if (s > farScore) { far = j; farScore = s; }
      }
      if (farScore >= 3) this.pos = far + 1;
      return this.pos;
    }

    // Click-to-snap: you pick the word yourself.
    jump(index) { this.pos = Math.max(0, Math.min(index, this.script.length)); return this.pos; }
  }

  const api = { Follower, words, same };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Follow = api;
})(typeof window !== 'undefined' ? window : globalThis);

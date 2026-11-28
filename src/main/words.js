// Local, free word counters for the "me" channel.
const STOP = new Set(('a an the and or but if then so to of in on at for with from by as is are was were be been being ' +
  'i you he she it we they me my your our their this that these those it\'s i\'m we\'re you\'re do does did not no yes ' +
  'have has had will would can could should just very really there here what which who how when where why all any some ' +
  'about into out up down over than too also them his her its us am get got go going').split(' '));

class WordCounter {
  constructor(fillers) { this.setFillers(fillers); this.reset(); }
  setFillers(list) {
    this.fillers = (list || []).map((f) => f.toLowerCase().trim()).filter(Boolean);
  }
  reset() { this.filler = {}; this.words = {}; this.totalWords = 0; this.talkMs = { me: 0, them: 0 }; }

  add(text) {
    const lower = ` ${text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ')} `;
    for (const f of this.fillers) {
      const re = new RegExp(` ${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `, 'g');
      const n = (lower.match(re) || []).length;
      if (n) this.filler[f] = (this.filler[f] || 0) + n;
    }
    for (const w of lower.trim().split(' ')) {
      if (!w) continue;
      this.totalWords++;
      if (w.length < 3 || STOP.has(w)) continue;
      this.words[w] = (this.words[w] || 0) + 1;
    }
  }

  snapshot(top = 8) {
    const fillerTotal = Object.values(this.filler).reduce((a, b) => a + b, 0);
    const repeated = Object.entries(this.words).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, top);
    return { filler: this.filler, fillerTotal, repeated, totalWords: this.totalWords, talkMs: this.talkMs };
  }
}

module.exports = { WordCounter };

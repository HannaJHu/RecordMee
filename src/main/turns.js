// Builds speaker turns from speech-to-text segments and keeps the transcript.
// Also drops "echo": when you're on speakers, your mic hears the other person too.
function norm(s) { return s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim(); }

function similar(a, b) {
  const A = new Set(norm(a).split(' ')); const B = new Set(norm(b).split(' '));
  if (!A.size || !B.size) return 0;
  let both = 0; for (const w of A) if (B.has(w)) both++;
  return both / Math.min(A.size, B.size);
}

class Turns {
  constructor(onTurn) { this.onTurn = onTurn; this.reset(); }
  reset() {
    this.buf = { me: [], them: [] }; this.start = { me: 0, them: 0 }; this.transcript = []; this.recentThem = [];
    this.interim = { me: '', them: '' }; this.flushed = { me: null, them: null };
  }

  // segment: { speaker:'me'|'them', text, isFinal, endOfTurn, interim }
  segment({ speaker, text, isFinal, endOfTurn, interim }) {
    const now = Date.now();
    if (interim && text) { if (!this.buf[speaker].length && !this.interim[speaker]) this.start[speaker] = now; this.interim[speaker] = text; }
    if (isFinal && text) {
      this.interim[speaker] = '';
      // Already shown when you tapped (flush). Don't add the same words twice.
      const f = this.flushed[speaker];
      if (f && now - f.t < 15000 && similar(text, f.text) > 0.6) { if (endOfTurn) this.flushed[speaker] = null; return { dup: true }; }
      if (speaker === 'me' && this.isEcho(text, now)) return { echo: true };
      if (!this.buf[speaker].length) this.start[speaker] = now;
      this.buf[speaker].push(text);
      if (speaker === 'them') this.recentThem.push({ text, t: now });
    }
    if (endOfTurn) this.close(speaker);
    return {};
  }

  isEcho(text, now) {
    this.recentThem = this.recentThem.filter((r) => now - r.t < 6000);
    return this.recentThem.some((r) => similar(text, r.text) > 0.7 && norm(text).split(' ').length >= 3);
  }

  // When you tap, the question may still be "in progress" (no pause yet). Close it now with the words so far.
  flush(speaker) {
    const text = [...this.buf[speaker], this.interim[speaker]].join(' ').trim();
    if (!text) return null;
    this.flushed[speaker] = { text: this.interim[speaker] || text, t: Date.now() };
    this.interim[speaker] = '';
    this.buf[speaker] = [text];
    return this.close(speaker);
  }

  close(speaker) {
    const text = this.buf[speaker].join(' ').trim();
    this.buf[speaker] = [];
    if (!text) return;
    const turn = { speaker, text, start: this.start[speaker], end: Date.now() };
    this.transcript.push(turn);
    this.onTurn(turn);
    return turn;
  }

  // Last N seconds of transcript as plain text, plus any words still in progress.
  recent(seconds = 90) {
    const since = Date.now() - seconds * 1000;
    const lines = this.transcript.filter((t) => t.end >= since).map((t) => `${t.speaker === 'me' ? 'ME' : 'THEM'}: ${t.text}`);
    for (const s of ['them', 'me']) {
      const live = [...this.buf[s], this.interim[s]].join(' ').trim();
      if (live) lines.push(`${s === 'me' ? 'ME' : 'THEM'}: ${live}`);
    }
    return lines.join('\n');
  }

  full() { return this.transcript.map((t) => `${t.speaker === 'me' ? 'ME' : 'THEM'}: ${t.text}`).join('\n'); }
  lastThem() { for (let i = this.transcript.length - 1; i >= 0; i--) if (this.transcript[i].speaker === 'them') return this.transcript[i]; return null; }
}

module.exports = { Turns, similar };

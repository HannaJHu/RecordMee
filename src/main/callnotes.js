// Small helpers for Call reports: a name and a one-line summary for each saved call,
// and turning "ME: ..." lines into turns.
const firstSentence = (t) => (String(t).match(/^[\s\S]*?[.!?](\s|$)/) || [String(t)])[0].trim();

// The report's "Summary" section, first sentence. '' if there is no report.
function summaryLine(report) {
  const m = String(report || '').match(/\*{0,2}Summary\*{0,2}:?\s*\n+([^\n]+)/i);
  return m ? firstSentence(m[1]).slice(0, 160) : '';
}

// A name for a call: the one you gave it, else the first question asked, else "Call".
function autoTitle(rec) {
  if (rec.title && String(rec.title).trim()) return String(rec.title).trim();
  const q = String(rec.report || '').match(/Questions they asked\**:?\s*\n+\s*1\.\s*([^\n(]+)/i);
  if (q) return q[1].trim().replace(/[?.]\s*$/, '?');
  const them = String(rec.transcript || '').split('\n').find((l) => /^THEM:/.test(l));
  if (them) return firstSentence(them.replace(/^THEM:\s*/, '')).slice(0, 80);
  return rec.mode === 'interview-practice' ? 'Interview call' : 'Call';
}

// "ME: hi\nTHEM: hello" -> [{ who: 'ME', text: 'hi' }, ...]. Lines without a label join the line before.
function turns(transcript) {
  const out = [];
  for (const line of String(transcript || '').split('\n')) {
    const m = line.match(/^(ME|THEM):\s?(.*)$/);
    if (m) out.push({ who: m[1], text: m[2] }); else if (line.trim() && out.length) out[out.length - 1].text += ` ${line.trim()}`;
  }
  return out;
}

module.exports = { summaryLine, autoTitle, turns };

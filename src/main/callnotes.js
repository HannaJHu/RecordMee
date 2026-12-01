// Small helpers for Call reports: a name and a one-line summary for each saved call,
// and turning "ME: ..." lines into turns.
// First sentence, not fooled by "Mr." or "e.g." or "2.3%".
const firstSentence = (t) => (String(t).match(/^[\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|vs|etc|e\.g|i\.e))[.!?](?=\s+[A-Z"(]|\s*$)/) || [String(t)])[0].trim();
const noStars = (t) => String(t).replace(/\*+/g, '').trim();

// The report's "Summary" section, first sentence. '' if there is no report.
function summaryLine(report) {
  // "**Summary**" on its own line, or "**Summary:** text" on the same line
  const m = String(report || '').match(/\*{0,2}Summary:?\*{0,2}:?[ \t]*\n*[ \t]*([^\n]+)/i);
  return m ? noStars(firstSentence(m[1])).slice(0, 160) : '';
}

// A name for a call: the one you gave it, else the first question asked, else "Call".
// Real interview or Practice. Older calls without a tag count as practice unless they were tied to an interview.
const callKind = (rec) => (rec.kind === 'real' || rec.kind === 'practice' ? rec.kind : rec.ivId ? 'real' : 'practice');

function autoTitle(rec) {
  if (rec.title && String(rec.title).trim()) return String(rec.title).trim();
  if (rec.name && String(rec.name).trim() && rec.name !== 'Practice call') return String(rec.name).trim();
  // First item under "Questions they asked", numbered or bulleted, skipping your own "(You asked)" ones
  const sec = String(rec.report || '').match(/Questions they asked\**:?\**\s*\n([\s\S]*?)(\n\s*\n|$)/i);
  const item = sec && sec[1].split('\n').map((l) => l.match(/^\s*(?:\d+[.)]|[-*•])\s*(.+)$/)).find((m) => m && !/^\(?You asked/i.test(m[1]));
  if (item) return noStars(item[1].replace(/\s*\((?:answered|not answered|started|asked)[^)]*\)\s*$/i, '')).slice(0, 90);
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

// A call report and transcript as a printable page (made into a PDF by main.js).
function callHtml(rec, title, turnsOf = turns) {
  const { mdLite } = require('../renderer/mdlite');
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lines = turnsOf(rec.transcript); const sp = rec.speakers && rec.speakers.length === lines.length ? rec.speakers : null;
  const allMe = !sp && lines.every((l) => l.who === 'ME');
  const who = (l, i) => (allMe ? '' : `<b>${(sp ? sp[i] : l.who) === 'ME' ? 'You' : 'Them'}</b> `);
  const when = rec.startedAt ? new Date(rec.startedAt).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const a = rec.analysis;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body { font-family: Georgia, 'Times New Roman', serif; color: #1F1B2E; font-size: 12pt; line-height: 1.55; margin: 0; }
    h1 { font-weight: normal; font-size: 22pt; margin: 0 0 2px; } .sub { color: #6E6987; font: 10pt 'Segoe UI', Arial, sans-serif; margin-bottom: 16px; }
    h2 { font-size: 15pt; color: #4B3A9A; margin: 20px 0 6px; border-top: 1px solid #E6E2F0; padding-top: 12px; }
    h3 { font-size: 12.5pt; margin: 14px 0 4px; } ul, ol { margin: 4px 0 10px 20px; padding: 0; } p { margin: 4px 0 8px; }
    .turn { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; margin: 0 0 7px; } .turn b { color: #4B3A9A; }
  </style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(when)}</div>
  <h2>Report</h2>${rec.report ? mdLite(rec.report) : '<p>No report for this call.</p>'}
  ${a && (a.improve || []).length ? `<h2>What to work on</h2><ul>${a.improve.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  <h2>Transcript</h2>${lines.map((l, i) => `<p class="turn">${who(l, i)}${esc(l.text)}</p>`).join('') || '<p>No transcript.</p>'}
  </body></html>`;
}

module.exports = { summaryLine, autoTitle, turns, callHtml, callKind };

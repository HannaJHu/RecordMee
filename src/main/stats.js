// Your speaking stats for the Home screen, from practice tries (interviews.json) and real calls (calls/*.json).
// Everything is read from files on this laptop. Nothing is sent anywhere.
const fs = require('fs');
const path = require('path');

const day = (iso) => String(iso || '').slice(0, 10);
const words = (t) => (String(t || '').match(/\b[\w']+\b/g) || []).length;

function readCalls(dir) {
  const out = [];
  let files = []; try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return out; }
  for (const f of files) {
    try { const c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (c && typeof c === 'object' && !Array.isArray(c)) out.push(c); } catch { /* skip a broken file */ }
  }
  return out;
}

// Days in a row with any practice or call, counting back from today (or yesterday, if nothing yet today).
function streak(days, today = new Date()) {
  const set = new Set(days);
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  if (!set.has(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  while (set.has(d.toISOString().slice(0, 10))) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

function summary({ interviews, callsDir, fillerWords = [], today }) {
  const activity = []; let totalWords = 0; let speakSeconds = 0; let fillers = 0; const days = [];
  const fillerRe = fillerWords.length ? new RegExp(`\\b(${fillerWords.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi') : null;

  const sets = [...(interviews.interviews || []), ...Object.values(interviews.drills || {})]; // tech questions and resume roast count too
  for (const iv of sets) {
    for (const q of iv.questions || []) {
      for (const a of q.attempts || []) {
        const w = words(a.transcript);
        totalWords += w; speakSeconds += a.seconds || 0; days.push(day(a.at));
        if (fillerRe) fillers += (String(a.transcript).match(fillerRe) || []).length;
        activity.push({ kind: 'practice', at: a.at, title: q.text, detail: `${iv.company} · ${Math.round(a.seconds || 0)} s${a.fix ? ` · Fix: ${a.fix}` : ''}` });
      }
    }
  }
  for (const c of readCalls(callsDir)) {
    const s = c.stats || {};
    // Older calls (or ones where every line was saved as theirs) have no word count: count your lines in the transcript.
    const mine = s.totalWords || String(c.transcript || '').split('\n').filter((l) => /^ME:/.test(l)).reduce((n, l) => n + words(l.slice(3)), 0);
    totalWords += mine; speakSeconds += (s.talkMs?.me || 0) / 1000; days.push(day(c.startedAt));
    fillers += s.fillerTotal || 0;
    const { autoTitle, callKind } = require('./callnotes');
    const t = autoTitle(c);
    const title = callKind(c) === 'real' ? t : (t === 'Interview call' || t === 'Call' ? 'Practice call' : /^practice\b/i.test(t) ? t : `Practice · ${t}`);
    const detail = [mine ? `${mine.toLocaleString('en-US')} words you said` : '', s.fillerTotal ? `${s.fillerTotal} filler words` : ''].filter(Boolean).join(' · ');
    activity.push({ kind: 'call', at: c.startedAt, title, detail });
  }
  activity.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const kept = sets.reduce((n, iv) => n + iv.questions.filter((q) => q.answer?.approved).length, 0);
  return {
    totalWords,
    wpm: speakSeconds > 20 ? Math.round(totalWords / (speakSeconds / 60)) : 0,
    fillersPer100: totalWords ? Math.round((fillers / totalWords) * 1000) / 10 : 0,
    streak: streak(days.filter(Boolean), today),
    practiceTries: activity.filter((a) => a.kind === 'practice').length,
    answersKept: kept,
    recent: activity.slice(0, 8),
  };
}

module.exports = { summary, streak };

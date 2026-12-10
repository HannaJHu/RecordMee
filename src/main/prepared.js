// Which recent line of the call to look up in her saved answers (her Q&A banks).
// In practice calls she often reads the question out loud herself, so it is labeled ME, not THEM.
// Her own lines only count when they look like a question, and only the question part is matched,
// so her answer (which shares words with many saved questions) never pulls up a different saved answer.
const { similar } = require('./turns');
const { isQuestion } = require('./question');

const LEAD = /^(?:(?:so|okay|ok|alright|all right|great|and|now|um|uh|well|next|first|then|question|(?:the|my|next|first|this|here is the|here's the) question(?: is)?|question is)[,.:]?\s+)*/i;
const QWORD = /^(what|what's|whats|how|how's|why|when|where|which|who|whose|can|could|would|will|do|does|did|is|are|was|were|have|has|should|tell me|walk me through|describe|explain|give me an example|talk (?:to me )?about)\b/i;

const sentences = (t) => String(t || '').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
// "What I did was..." and "How we fixed it..." start like questions but are her answer.
const STATEMENT = /^(?:what|how|why|when|where|which|who)\s+(?:i|we|my|our|i'm|im|i've)\b/i;
const isAsk = (s) => { const t = s.replace(LEAD, ''); return /\?\s*$/.test(s) || (QWORD.test(t) && !STATEMENT.test(t)); };

// The question in one of her lines ('' when there is none). Only the first 3 sentences are looked at:
// she reads the question first and then starts her answer. With no punctuation (free speech-to-text)
// the start of the line is used, if it starts like a question.
function questionPart(text) {
  const all = sentences(text);
  if (!all.length) return '';
  if (all.length === 1 && !/[.!?]/.test(all[0].slice(0, -1))) {
    const s = all[0];
    if (!isAsk(s)) return '';
    return s.split(/\s+/).slice(0, 30).join(' ');
  }
  const asks = all.slice(0, 3).filter(isAsk);
  return asks.join(' ');
}

// Is this line of hers a question worth looking up by itself (hands-free mode)?
const looksLikeQuestion = (text) => Boolean(questionPart(text)) && String(text).trim().split(/\s+/).length >= 3;

// turns: the call transcript [{ speaker, text }]. match(text) -> saved answer or null.
// source: 'auto' (they just finished a line), 'auto-me' (she just finished a line), anything else = she tapped.
// lastAnswer: the answer on screen now, so reading it out loud never triggers another one.
// Returns { prepared, heard, from: 'them'|'me' } or null.
const RECENT_MS = 30000; // their question counts for about 30 s
function findPrepared({ turns, source, match, lastAnswer = '', now = Date.now() }) {
  const list = turns || [];
  const reading = (t) => lastAnswer && similar(t, lastAnswer) > 0.5;
  if (source === 'auto') {
    let last = null; for (let i = list.length - 1; i >= 0; i--) if (list[i].speaker === 'them') { last = list[i]; break; }
    const m = last && match(last.text);
    return m ? { prepared: m, heard: last.text, from: 'them' } : null;
  }
  if (source === 'auto-me') {
    const t = list[list.length - 1];
    if (!t || t.speaker !== 'me' || reading(t.text)) return null;
    const q = questionPart(t.text); if (!q) return null;
    const m = match(q);
    return m ? { prepared: m, heard: q, from: 'me' } : null;
  }
  // Tapped. Their newest question in the last ~30 s is the one to answer, even when she has started answering
  // ("So what I did was..."): her line is never picked over their question.
  // Only when they asked nothing lately does her own line count, and only if it reads as a question
  // (in practice calls she reads the question out loud herself).
  // An older question is never answered instead, so a new question with no saved answer gets a fresh AI answer.
  const recent = list.slice(-6).reverse();
  const fresh = (t) => !t.end || now - t.end <= RECENT_MS;
  const theirs = recent.filter((t) => t.speaker === 'them' && fresh(t));
  const ask = theirs.find((t) => isQuestion(t.text) !== 'no');
  if (ask) { const m = match(ask.text); return m ? { prepared: m, heard: ask.text, from: 'them' } : null; }
  for (const t of recent) {
    if (t.speaker !== 'me' || reading(t.text)) continue;
    const q = questionPart(t.text); if (!q) continue;
    const m = match(q);
    return m ? { prepared: m, heard: q, from: 'me' } : null;
  }
  // No line looks like a question: try their recent lines whole, newest first (a question without question words).
  // Her whole lines only when they said nothing lately (their voice can land in her mic on laptop speakers).
  for (const t of theirs) { const m = match(t.text); if (m) return { prepared: m, heard: t.text, from: 'them' }; }
  if (!theirs.length) {
    for (const t of recent) {
      if (t.speaker !== 'me' || reading(t.text) || !fresh(t)) continue;
      const m = match(t.text);
      if (m) return { prepared: m, heard: t.text, from: 'me' };
    }
  }
  return null;
}

module.exports = { questionPart, looksLikeQuestion, findPrepared, RECENT_MS };

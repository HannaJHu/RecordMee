// Which recent line of the call to look up in her saved answers (her Q&A banks).
// In practice calls she often reads the question out loud herself, so it is labeled ME, not THEM.
// Her own lines only count when they look like a question, and only the question part is matched,
// so her answer (which shares words with many saved questions) never pulls up a different saved answer.
const { similar } = require('./turns');
const { isQuestion } = require('./question');

const LEAD = /^(?:(?:so|okay|ok|alright|all right|great|and|now|um|uh|well|next|first|then|question)[,.]?\s+)*/i;
const QWORD = /^(what|what's|whats|how|how's|why|when|where|which|who|whose|can|could|would|will|do|does|did|is|are|was|were|have|has|should|tell me|walk me through|describe|explain|give me an example|talk (?:to me )?about)\b/i;

const sentences = (t) => String(t || '').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
const isAsk = (s) => /\?\s*$/.test(s) || QWORD.test(s.replace(LEAD, ''));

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
function findPrepared({ turns, source, match, lastAnswer = '' }) {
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
  // Tapped: the newest question in the last 4 lines is the one to answer (their line, or the question part of hers).
  // An older question is never answered instead, so a new question with no saved answer gets a fresh AI answer.
  // If no line looks like a question at all, try whole lines, newest first (their voice can land in her mic
  // without question words).
  const recent = list.slice(-4).reverse();
  for (const t of recent) {
    const text = t.speaker === 'them' ? (isQuestion(t.text) !== 'no' ? t.text : '') : (reading(t.text) ? '' : questionPart(t.text));
    if (!text) continue;
    const m = match(text);
    return m ? { prepared: m, heard: text, from: t.speaker } : null;
  }
  for (const t of recent) {
    if (t.speaker === 'me' && reading(t.text)) continue;
    const m = match(t.text);
    if (m) return { prepared: m, heard: t.text, from: t.speaker };
  }
  return null;
}

module.exports = { questionPart, looksLikeQuestion, findPrepared };

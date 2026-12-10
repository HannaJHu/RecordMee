// Fast local check: is this turn a question aimed at me?
// Returns 'yes' | 'no' | 'maybe'. 'maybe' means ask Claude to decide.
const STARTERS = /^(what|what's|whats|how|why|when|where|which|who|whose|can|could|would|will|do|does|did|is|are|was|were|have|has|should|shall|may|might)\b/i;
const ASKS = /\b(tell me|walk me through|explain|describe|i'?m curious|i was wondering|any idea|give me an example|talk about|what about|how about)\b/i;

function lastSentence(text) {
  const parts = text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

function isQuestion(text) {
  const t = (text || '').trim();
  // "Why SpaceX?" "Why us?" "Why engineering?": a classic two-word interview question ("Why not?" is not one).
  if (/^why\s+(?!not\b)[\w.&'-]+\s*\?$/i.test(t)) return 'yes';
  if (t.split(/\s+/).length < 3) return 'no';
  const last = lastSentence(t);
  if (/\?\s*$/.test(last)) return 'yes';
  if (STARTERS.test(last)) return 'yes';
  // "Tell me about yourself." "Walk me through your project." A request, so answer it.
  if (/^(so,?\s+|okay,?\s+|ok,?\s+|great,?\s+|and\s+|now,?\s+)?(tell me|walk me through|explain|describe|give me an example|talk (to me )?about|share)\b/i.test(last)) return 'yes';
  if (ASKS.test(t)) return 'maybe';
  if (/\?/.test(t)) return 'maybe';
  return 'no';
}

module.exports = { isQuestion, lastSentence };

// The AI parts of interview prep: likely questions, your stories, cue cards, and practice coaching.
// Uses a free AI first (Groq, then Gemini), so practice doesn't spend your Claude credit.
// Every prompt includes the interview skill (interview-skill.md) and your voice rules.
const fs = require('fs');
const path = require('path');
const providers = require('./providers');
const { STAGES, TARGET } = require('./interviews');

const SKILL = fs.readFileSync(path.join(__dirname, 'interview-skill.md'), 'utf8');

// Pulls the first JSON object or array out of an AI reply (some AIs wrap it in text or code fences).
function parseJson(text) {
  const t = String(text).replace(/```(?:json)?/gi, '');
  const starts = [t.indexOf('{'), t.indexOf('[')].filter((i) => i >= 0);
  if (!starts.length) throw new Error('The AI did not return the expected format. Try again.');
  const s = Math.min(...starts); const open = t[s]; const close = open === '{' ? '}' : ']';
  const e = t.lastIndexOf(close);
  return JSON.parse(t.slice(s, e + 1));
}

// Tries each model in order until one works. models: list of model ids you have keys for.
async function ask({ keys, models, geminiKind, system, user, maxTokens = 2000 }) {
  let last = null;
  for (const model of models) {
    try {
      const r = await providers.stream({ model, keys, geminiKind, system, user, maxTokens });
      return { json: parseJson(r.text), model, usd: r.usd || 0 };
    } catch (e) { last = e; }
  }
  throw last || new Error('No AI key works yet. Add a Groq or Gemini key in Settings.');
}

const aboutInterview = (iv) => [
  `Company: ${iv.company}`, iv.role && `Role: ${iv.role}`, `Stage: ${STAGES[iv.stage] || iv.stage}`,
  iv.interviewer && `Interviewer (name and title only): ${iv.interviewer}`,
  iv.posting && `Job posting:\n${String(iv.posting).slice(0, 6000)}`,
].filter(Boolean).join('\n');

const meText = (settings, notes = [], stories = []) => [
  `ME'S FACT SHEET:\n${settings.factSheet?.trim() || '(empty)'}`,
  (settings.voiceSamples || []).length ? `ME'S RECORDED SAMPLE ANSWERS (how ME really talks):\n${settings.voiceSamples.map((s) => `Q: ${s.q}\nME: ${s.a}`).join('\n\n')}` : '',
  stories.length ? `ME'S STORY BANK:\n${stories.map((s) => `[${s.id}] ${s.title}: S ${s.situation} | T ${s.task} | A ${s.action} | R ${s.result} | number ${s.number || '-'}`).join('\n')}` : '',
  notes.length ? `LIBRARY NOTES (ME's past chats and prep):\n${notes.map((n, i) => `[note ${i + 1}] ${n.title}\n${n.text}`).join('\n\n')}` : '',
].filter(Boolean).join('\n\n');

const SYSTEM = `You are RecordMee's interview coach for ME, a college engineering student.
Follow this interview skill exactly:

${SKILL}

Reply with JSON only, no other text.`;

// 1. Likely questions (AI guesses from its own knowledge; the free tier has no live web search).
async function guessQuestions({ keys, models, geminiKind, interview }) {
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `${aboutInterview(interview)}

List the 12 questions this interviewer is most likely to ask at this stage, most likely first.
Mix in the company's known style and values, and the skills in the job posting.
These are common questions, not leaked ones.
Return JSON: {"questions":[{"text":"...","type":"intro|behavioral|project|technical|motivation|logistics|weakness|general"}]}` });
  return { questions: (r.json.questions || []).filter((q) => q && q.text), model: r.model };
}

// 2. Story bank: ME's 6 to 10 best real stories in STAR form, each fact tied to a source line.
async function draftStories({ keys, models, geminiKind, settings, notes }) {
  const r = await ask({ keys, models, geminiKind, maxTokens: 4000, system: SYSTEM, user: `${meText(settings, notes)}

Find ME's 6 to 10 strongest real stories for interviews (projects ME owned, problems solved, teamwork, failure, leadership).
Use ONLY facts in the material above. Copy numbers exactly. If a part is unknown, write [check].
For each story give the exact source sentences you used, copied word for word.
Return JSON: {"stories":[{"title":"short name","tags":["ownership","failure","teamwork","leadership","technical","conflict","why-company"],"situation":"1-2 sentences","task":"1 sentence, ME's job","action":"what ME did, in first person","result":"what changed, with the number","number":"the key number","sources":["exact quote", "..."]}]}` });
  return { stories: (r.json.stories || []).filter((s) => s && s.title), model: r.model };
}

// 3. Draft an answer: a cue card (always) plus an optional full version in ME's voice.
async function draftAnswer({ keys, models, geminiKind, settings, interview, question, notes, stories }) {
  const [lo, hi] = TARGET[question.type] || TARGET.general;
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `${meText(settings, notes, stories)}

INTERVIEW:
${aboutInterview(interview)}

QUESTION (${question.type}): ${question.text}

Write ME's answer for this question, using the right shape for its type.
- cues: 3 to 5 very short cue lines ME can glance at (a few words each), in the order ME would say them.
- number: the one key number to mention (copied exactly), or "".
- storyId: the id of the story used from the story bank, or "".
- full: the full spoken answer in ME's voice, about ${lo} to ${hi} seconds (${Math.round(lo * 2.5)} to ${Math.round(hi * 2.5)} words). Reuse ME's own phrases from the sample answers and notes where they fit.
- sources: the exact sentences from the material that the facts came from.
Return JSON: {"cues":["..."],"number":"","storyId":"","full":"...","sources":["..."]}` });
  return { ...r.json, model: r.model };
}

// 4. Coach one practice try: which beats she hit, her best line, ONE fix, a stronger version built
//    from her own sentences, and one follow-up question. Technical stage: ask "why / what if", never give the answer.
async function grade({ keys, models, geminiKind, settings, interview, question, transcript, seconds }) {
  const [lo, hi] = TARGET[question.type] || TARGET.general;
  const technical = interview.stage === 'technical' || question.type === 'technical';
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `ME'S FACT SHEET:
${settings.factSheet?.trim() || '(empty)'}
${question.answer ? `\nME'S KEPT CUE CARD FOR THIS QUESTION: ${question.answer.cues.join(' / ')}` : ''}

INTERVIEW: ${interview.company}, ${STAGES[interview.stage] || interview.stage}
QUESTION (${question.type}): ${question.text}
TARGET LENGTH: ${lo} to ${hi} seconds. ME spoke for ${Math.round(seconds)} seconds.
ME'S ANSWER (speech-to-text, may have small mistakes):
${transcript}

Coach this try using the coaching rules.
- beats: the parts this question type needs (for STAR: Situation, Task, Action, Result; for intro: Present, Past, Future; for technical: Answer, Reasoning, Assumptions, Tradeoffs, Check), each marked hit true or false.
- goodLine: ME's single best sentence, copied word for word from the answer.
- praise: one honest sentence about what worked.
- fix: the ONE most important thing to fix next time. Short and concrete.
- better: ${technical ? 'leave empty "" (technical rounds: never hand ME the answer).' : `a stronger version of ME's answer that keeps ME's own sentences and changes at most 2 of them, in ME's voice, about ${lo} to ${hi} seconds. Never add facts that are not in ME's answer or fact sheet.`}
- changed: the sentences you changed or added in "better", copied exactly (empty if none).
- followUp: ${technical ? 'a probing "why" or "what if" question about ME\'s reasoning (for example what if the load doubles).' : 'one natural follow-up the interviewer would ask next (for example "Which part did you fully own?").'}
Return JSON: {"beats":[{"name":"...","hit":true}],"goodLine":"...","praise":"...","fix":"...","better":"...","changed":["..."],"followUp":"..."}` });
  return { ...r.json, model: r.model };
}

module.exports = { guessQuestions, draftStories, draftAnswer, grade, parseJson, SKILL };

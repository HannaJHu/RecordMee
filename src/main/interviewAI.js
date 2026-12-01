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
  throw last || new Error('No AI key works yet. Add your Claude API key in Settings, or a free Groq or Gemini key.');
}

const aboutInterview = (iv) => [
  `Company: ${iv.company}`, iv.role && `Role: ${iv.role}`, `Stage: ${STAGES[iv.stage] || iv.stage}`,
  iv.interviewer && `Interviewer (name and title only): ${iv.interviewer}`,
  iv.posting && `Relevant notes (job posting, research, rough notes):\n${String(iv.posting).slice(0, 14000)}`,
  iv.rules && `ME's rules for answers in this interview (always follow them):\n${String(iv.rules).slice(0, 3000)}`,
  iv.notes && `ME's own notes for this interview:\n${String(iv.notes).slice(0, 6000)}`,
].filter(Boolean).join('\n');

const meText = (settings, notes = [], stories = []) => [
  `ME'S FACT SHEET:\n${settings.factSheet?.trim() || '(empty)'}`,
  (settings.voiceSamples || []).length ? `ME'S RECORDED SAMPLE ANSWERS (how ME really talks):\n${settings.voiceSamples.map((s) => `Q: ${s.q}\nME: ${s.a}`).join('\n\n')}` : '',
  (settings.styleNotes || []).length ? `HOW ME LIKES TO SAY THINGS (learned from practice):\n${settings.styleNotes.map((n) => `- ${n.text}`).join('\n')}` : '',
  (settings.bestLines || []).length ? `ME'S BEST LINES FROM PRACTICE (copy this phrasing and rhythm):\n${settings.bestLines.slice(-15).map((b) => `- ${b.line}`).join('\n')}` : '',
  (settings.interviewLessons?.worked || []).length ? `WHAT WORKED IN ME'S INTERVIEWS THAT MOVED ON (do more of this):\n${settings.interviewLessons.worked.map((x) => `- ${x}`).join('\n')}` : '',
  (settings.interviewLessons?.avoid || []).length ? `WHAT TO AVOID, FROM INTERVIEWS THAT DID NOT MOVE ON:\n${settings.interviewLessons.avoid.map((x) => `- ${x}`).join('\n')}` : '',
  settings.resumeText?.trim() ? `ME'S RESUME:\n${settings.resumeText.trim().slice(0, 6000)}` : '',
  settings.background?.trim() ? `ME'S EXTRA NOTES AND FILES (project files, design docs, board summaries):\n${settings.background.trim().slice(0, 12000)}` : '',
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

// Questions ME should ask the interviewers: specific to the company, role and stage, never answerable by the website.
async function askThemQuestions({ keys, models, geminiKind, settings, interview, avoid = [] }) {
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `${meText(settings)}

INTERVIEW:
${aboutInterview(interview)}

Write 8 thoughtful questions ME can ask the interviewers at the end of this ${STAGES[interview.stage] || interview.stage}.
Make them specific to this company, team and role, curious and warm, the kind a strong engineering intern asks
(the actual project, how success is measured, tools and test setups, design reviews, mentorship, what great interns did).
Never ask something the company website already answers, or about pay. Short, natural, in ME's voice.
Do not repeat: ${avoid.join(' | ') || '(none)'}
Return JSON: {"questions":["..."]}` });
  return { questions: (r.json.questions || []).map(String).filter(Boolean).slice(0, 10), model: r.model };
}

const TOPIC_NAMES = {
  resume: "deep questions about the engineering projects and work in ME's resume and fact sheet (how it works, why that design, what ME would change)",
  ee: 'electrical engineering fundamentals (circuits, op-amps, filters, signals, power electronics, digital logic)',
  embedded: 'embedded systems and firmware (microcontrollers like STM32, ADCs, PWM, timers, SPI/I2C/UART, interrupts, control loops)',
  job: 'the technical skills in the job posting and role',
};

// 1b. Technical drill: a fresh mix of technical questions, avoiding ones ME already has.
async function techQuestions({ keys, models, geminiKind, settings, interview, topics, avoid = [], notes = [] }) {
  const want = (topics && topics.length ? topics : Object.keys(TOPIC_NAMES)).filter((t) => TOPIC_NAMES[t]);
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `${meText(settings, notes)}
${interview && interview.company && interview.id !== 'tech' ? `\nTHE JOB ME IS PREPARING FOR:\n${aboutInterview(interview)}` : ''}

Write 6 technical interview questions for ME to practice out loud, in a random mix of these areas:
${want.map((t) => `- ${TOPIC_NAMES[t]}`).join('\n')}
Make them the kind a real engineering interviewer asks: one clear question each, answerable out loud in 1 to 2 minutes.
Mix easy and hard. Do not repeat or rephrase any of these: ${avoid.slice(-40).join(' | ') || '(none)'}
Return JSON: {"questions":[{"text":"...","type":"technical","topic":"resume|ee|embedded|job"}]}` });
  return { questions: (r.json.questions || []).filter((q) => q && q.text).map((q) => ({ ...q, type: 'technical' })), model: r.model };
}

// 1c. Resume roast: a tough recruiter picks one resume line at a time and pushes on it.
async function roastQuestions({ keys, models, geminiKind, settings, avoid = [], notes = [] }) {
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `${meText(settings, notes)}

You are a tough, skeptical recruiter doing a resume roast. Pick 6 specific lines from ME's resume (or fact sheet if there is no resume).
For each, ask ONE hard question that makes ME defend it: what ME personally did (not the team), proof for any number,
how it actually worked, what went wrong, or why it matters for the job. Quote the resume line you are attacking.
Be direct, not rude. Do not repeat any of these: ${avoid.slice(-40).join(' | ') || '(none)'}
Return JSON: {"questions":[{"text":"the question, starting with the quoted line, e.g. You wrote \"...\". What exactly did YOU do?","type":"project","line":"the resume line"}]}` });
  return { questions: (r.json.questions || []).filter((q) => q && q.text).map((q) => ({ ...q, type: q.type || 'project' })), model: r.model };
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

// The shape each kind of question should take. STAR for anything about a past experience.
const SHAPES = `SHAPE:
- Behavioral, project, teamwork, conflict, leadership, failure or weakness questions ("tell me about a time", "describe a challenge", "walk me through a project"): use STAR. Situation in 1 sentence, Task (ME's own job) in 1 sentence, Action as most of the answer with "I" not "we", Result with the number and what ME learned. The cues should follow S, T, A, R in order.
- "Tell me about yourself": Present (who ME is and what ME focuses on), Past (the main project, with one example of what makes it special), Future (why this role and company). Keep it light on technical detail and full of ME's personality.
- "Why this company / role": what the company does that ME cares about, how ME's experience fits, what ME wants to learn there.
- Technical questions: direct answer first, then the reasoning, one example from ME's work if it fits, and one tradeoff.`;

// 3. Draft an answer: a cue card (always) plus an optional full version in ME's voice.
async function draftAnswer({ keys, models, geminiKind, settings, interview, question, notes, stories }) {
  const [lo, hi] = TARGET[question.type] || TARGET.general;
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `${meText(settings, notes, stories)}

INTERVIEW:
${aboutInterview(interview)}

QUESTION (${question.type}): ${question.text}

${question.draft?.full ? `AN EARLIER SAMPLE ME DID NOT LIKE (write a clearly different version, with a different opening and different wording; keep only the true facts):\n${question.draft.full}\n\n` : ''}${question.answer?.full ? `ME'S CURRENT KEPT ANSWER (ME wrote or approved this; write a fresh take that keeps ME's voice, order and favorite lines):\n${question.answer.full}\n\n` : ''}Write ME's answer for this question, using the right shape for its type.
${SHAPES}
${require('./claude').VOICE_RULES}
- Sound like ME talking: first person, plain words, warm and a little excited. Pick the 2 or 3 details that matter most and leave the rest for follow-up questions. ${question.type === 'technical' ? '' : 'No more than one or two technical terms.'}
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
const PERSONAS = {
  recruiter: 'THE INTERVIEWER IS A RECRUITER: cares about clear, friendly communication, motivation for the company, and a short, easy-to-follow story. Light on technical depth. The follow-up should be about fit, interest or logistics.',
  lead: 'THE INTERVIEWER IS AN ENGINEERING LEAD: cares about technical depth, what ME personally built, numbers, tradeoffs and how ME debugged. Be strict on vague parts. The follow-up should dig into a technical detail ("why that part?", "how did you measure it?").',
  manager: 'THE INTERVIEWER IS A HIRING MANAGER: cares about ownership, results, teamwork, and whether ME would do well on the team this summer. The follow-up should be about impact, a hard moment, or working with others.',
};
async function grade({ keys, models, geminiKind, settings, interview, question, transcript, seconds, persona = '' }) {
  const [lo, hi] = TARGET[question.type] || TARGET.general;
  const technical = question.type === 'technical';
  const roast = interview.id === 'roast';
  const mine = question.answer?.approved ? question.answer.full || '' : '';
  const sample = mine ? '' : question.draft?.full || '';
  const learned = (settings.styleNotes || []).map((n) => `- ${n.text}`).join('\n');
  const r = await ask({ keys, models, geminiKind, system: SYSTEM, user: `ME'S FACT SHEET:
${settings.factSheet?.trim() || '(empty)'}
${question.answer ? `\nME'S KEPT CUE CARD FOR THIS QUESTION: ${question.answer.cues.join(' / ')}` : ''}
${mine ? `\nME'S OWN KEPT ANSWER (ME wrote or approved this. It is ME's target and ME's real voice. Judge whether ME covered its points; "better" must stay close to it and to ME's spoken words):\n${mine}` : ''}
${sample ? `\nSAMPLE ANSWER THE APP WROTE EARLIER (ME may stray from it on purpose):\n${sample}` : ''}
${learned ? `\nWHAT THE APP ALREADY LEARNED ABOUT ME'S STYLE:\n${learned}` : ''}

INTERVIEW: ${interview.company}, ${STAGES[interview.stage] || interview.stage}
QUESTION (${question.type}): ${question.text}
TARGET LENGTH: ${lo} to ${hi} seconds. ME spoke for ${Math.round(seconds)} seconds.
ME'S ANSWER (speech-to-text, may have small mistakes):
${transcript}

Coach this try using the coaching rules.
${PERSONAS[persona] ? `${PERSONAS[persona]}\n` : ''}- beats: the parts this question type needs (for STAR: Situation, Task, Action, Result; for intro: Present, Past, Future; for technical: Answer, Reasoning, Assumptions, Tradeoffs, Check), each marked hit true or false.
- scores: rate 1 to 5 each, honestly and strictly (3 = fine, 5 = could not be better): answered (did ME answer the actual question), structure (right shape for the type), specific (real project, actions, numbers), impact (clear result and why it mattered), delivery (length, filler words, clarity).
- goodLine: ME's single best sentence, copied word for word from the answer.
- praise: one honest sentence about what worked.
- fix: the ONE most important thing to fix next time. Short and concrete.
- better: ${technical ? 'a correct, clear model answer ME could say out loud in 45 to 90 seconds, in ME\'s voice, that fixes any mistakes in ME\'s reasoning. Use correct engineering facts; never invent facts about ME.' : `a stronger version of ME's answer that keeps ME's own sentences and changes at most 2 of them, in ME's voice, about ${lo} to ${hi} seconds. Never add facts that are not in ME's answer or fact sheet.`}
- changed: the sentences you changed or added in "better", copied exactly (empty if none).
- styleNotes: compare ME's answer with ME's kept answer or the sample answer (if there is one) and with ME's usual style. List 0 to 3 NEW, short, lasting observations about how ME likes to say things that future sample answers should copy (for example "Starts with the result, then explains how" or "Says 'so basically' instead of 'additionally'"). Only real patterns, not one-off content. Skip anything already in the learned list. Empty if nothing new.
${roast ? '- This is a RESUME ROAST: judge whether ME defended the resume line with personal ownership, proof for numbers, and how it worked. beats: Ownership, Proof, How it worked, Result.\n' : ''}- followUp: ${technical ? 'a probing "why" or "what if" question about ME\'s reasoning (for example what if the load doubles).' : 'one natural follow-up the interviewer would ask next (for example "Which part did you fully own?").'}
Return JSON: {"beats":[{"name":"...","hit":true}],"goodLine":"...","praise":"...","fix":"...","better":"...","changed":["..."],"styleNotes":["..."],"scores":{"answered":3,"structure":3,"specific":3,"impact":3,"delivery":3},"followUp":"..."}` });
  return { ...r.json, model: r.model };
}

// Talking points before ME answers: 3 or 4 short bullets from ME's own facts, in the order to say them.
async function talkingPoints({ keys, models, geminiKind, settings, interview, question, notes = [], stories = [] }) {
  const technical = question.type === 'technical';
  const r = await ask({ keys, models, geminiKind, maxTokens: 600, system: SYSTEM, user: `${meText(settings, notes, stories)}

${interview && interview.company ? `INTERVIEW:\n${aboutInterview(interview)}\n` : ''}
QUESTION (${question.type}): ${question.text}
${question.answer?.full ? `\nME'S OWN KEPT ANSWER (follow it: same points, same order, ME's words):\n${question.answer.full}\n` : ''}
Give ME 3 or 4 talking points for this question, in the order ME should say them. Each is a few words, like a cue card.${question.answer?.full ? ' Take them from ME\'s kept answer.' : ''} For a question about a past experience, follow STAR (Situation, Task, Action, Result).
${technical ? 'For a technical question, give the key ideas to cover (definition, principle, example, tradeoff), correct from engineering knowledge.' : "Use only ME's real facts and stories. Copy numbers exactly; if unknown write [check]."}
Return JSON: {"points":["..."],"number":"the one key number or empty"}` });
  return { points: (r.json.points || []).filter(Boolean).slice(0, 5), number: r.json.number || '', model: r.model };
}

// Key points: turn ME's full answer into 3 to 5 short cue lines, in order. Used by "Rewrite key points".
async function keyPoints({ keys, models, geminiKind, question, full }) {
  const r = await ask({ keys, models, geminiKind, maxTokens: 500, system: SYSTEM, user: `QUESTION (${question.type}): ${question.text}

ME'S ANSWER:
${full}

Summarize ME's answer into 3 to 5 cue lines ME can glance at while talking, in the same order as the answer. Each is 3 to 7 words, in ME's words where possible.${/behavioral|project|weakness/.test(question.type) ? ' Follow STAR: Situation, Task, Action, Result.' : ''} Also give the one key number in the answer, copied exactly, or "".
Return JSON: {"cues":["..."],"number":""}` });
  return { cues: (r.json.cues || []).map((c) => String(c).trim()).filter(Boolean).slice(0, 6), number: String(r.json.number || ''), model: r.model };
}

module.exports = { askThemQuestions, keyPoints, talkingPoints, techQuestions, roastQuestions, TOPIC_NAMES, guessQuestions, draftStories, draftAnswer, grade, parseJson, SKILL };

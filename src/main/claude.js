// All Claude calls. Runs in the main process so the API key never reaches the UI.
//
// RecordMee 0.2 answer pipeline (from the council review):
//   On tap, two calls start at the same moment.
//   1. HEADLINE  - fast model (Haiku 5.5). One bold line with the key fact. Shows in about 1 s and never changes.
//   2. SCRIPT    - smart model (Sonnet 5.5). 2 to 4 spoken sentences in your voice. Added below the headline.
//   Both share one cached prefix: rules, your voice, your fact sheet and your recorded sample answers.
//   Every number in the answer is checked against your sources. Unknown numbers are flagged "check".
const Anthropic = require('@anthropic-ai/sdk');
const providers = require('./providers');

const PRICES = { // USD per million tokens: [input, output, cache read]
  'claude-haiku-5-5': [0.10, 0.50, 0.01],
  'claude-sonnet-5-5': [2, 10, 0.10],
  'claude-opus-5-5': [4, 20, 0.20],
};

let client = null; let clientKey = '';
const usage = { usd: 0, calls: 0 };

function getClient(apiKey) {
  if (!apiKey) throw new Error('Add your Claude API key in Settings first.');
  if (!client || clientKey !== apiKey) { client = new Anthropic({ apiKey, maxRetries: 1 }); clientKey = apiKey; }
  return client;
}

function track(model, u) {
  if (!u) return;
  const [i, o, c] = PRICES[model] || PRICES['claude-sonnet-5-5'];
  const cacheWrite = (u.cache_creation_input_tokens || 0) * i * 1.25;
  const usd = ((u.input_tokens || 0) * i + (u.output_tokens || 0) * o + (u.cache_read_input_tokens || 0) * c + cacheWrite) / 1e6;
  usage.usd += usd; usage.calls++;
  require('./spending').record('claude', usd); // the money tracker (Settings)
}

// Fastest settings: no thinking, low effort.
// Haiku 5.5 takes thinking "disabled". Sonnet 5.5 and Opus 5.5 reject "disabled"; Sonnet uses "between_tools".
function fast(model) {
  if (model.startsWith('claude-haiku')) return { thinking: { type: 'disabled' }, output_config: { effort: 'low' } };
  if (model.startsWith('claude-sonnet')) return { thinking: { type: 'between_tools' }, output_config: { effort: 'low' } };
  return { output_config: { effort: 'low' } }; // Opus 5.5: thinking can't be turned off, low effort keeps it quick
}

// Coaching, reports and fact-sheet drafts use Claude. If you picked another AI for answers, use a Claude model here.
const claudeOnly = (model, fallback) => (/^claude-/.test(model || '') ? model : fallback);

const text = (msg) => msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');

// Plain-language error for the screen. Out of credit is the one she is most likely to hit.
// Names the right AI. Errors from providers.js start with "Gemini error", "OpenAI error" or "Groq error".
function friendlyError(e) {
  let m = String(e?.message || e);
  // Errors often hold JSON like {"error":{"message":"..."}}. Keep just the message.
  const inner = m.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (inner) m = `${m.split(/[:{]/)[0].trim()}: ${inner[1].replace(/\\n/g, ' ').replace(/\\"/g, '"')}`;
  const who = /^Gemini/.test(m) ? 'Gemini' : /^OpenAI/.test(m) ? 'ChatGPT (OpenAI)' : /^Groq/.test(m) ? 'Groq' : 'Claude';
  if (/^No .* key yet/.test(m) || /^Codex/.test(m)) return m; // Codex messages are already in plain words
  if (/404|not_found|no longer available|does not exist|model_not_found/i.test(m)) return `That ${who} model was retired or isn't open to you. Click "Test my keys" in Settings to switch to a current one.`;
  if (/credit balance|insufficient_quota|exceeded your current quota|billing/i.test(m)) return `Out of ${who} credit, or billing is not set up.`;
  if (/api.key|authentication|unauthori[sz]ed|permission|invalid.*key|401|403/i.test(m)) return `Your ${who} key was rejected. Use "Test my keys" in Settings.`;
  if (/overloaded|high demand|UNAVAILABLE|503|529|rate|429|RESOURCE_EXHAUSTED/i.test(m)) return `${who} is busy right now (not your key). It usually clears in a few minutes.`;
  if (/fetch failed|ENOTFOUND|ECONNRESET|network|timed? ?out/i.test(m)) return `No internet connection to ${who}.`;
  if (/empty answer/i.test(m)) return `${who} returned an empty answer. Try again, or pick another AI.`;
  if (/\b400\b/.test(m)) return `${who} couldn't handle that request. Try another AI. (${m.replace(/^[^:]*:\s*/, '').slice(0, 140)})`;
  return m;
}

// ---------- the shared, cached prefix ----------
const VOICE_RULES = `HOW ME TALKS (match this voice):
- Sound like ME in a real interview: a warm, curious engineering student talking, not writing. First person.
- Every sentence must make sense on its own and follow from the one before. Full thoughts, never fragments,
  never a list of buzzwords. If a sentence would not make sense said out loud to a person, rewrite it.
- Natural spoken sentences. Mix short and medium ones. Contractions are good.
- ME shows real feeling in ME's own words: "I resonate with", "I think that's so cool", "what I find really exciting",
  "I love", "I'm really interested in". Use them where they are true, not in every sentence.
- ME connects things: a company detail, then a project of ME's that is like it, then what ME can bring. And ME's future goals.
- ME's connectors: "For example,", "Also,", "So overall,", "One other thing that stood out to me", "I think".
- Give real details: what ME did, why, and the result. Say numbers the way ME would say them out loud.
- Never use: leverage, delve, circle back, touch base, synergy, additionally, utilize, robust, seamless, spearheaded,
  "passionate about", "in today's world", "I'm excited to", "aligns with", "drive impact", "cutting-edge", or "honestly" as filler.
- No dashes, no semicolons, no lists, no markdown in what ME says.
- ME's own answers below (recorded and kept answers) are the best guide. Copy their rhythm, phrases and level of detail.`;

// What the app learned about how ME talks, from practice (the "What I learned" page). ME can edit or delete these.
function styleText(settings) {
  const notes = (settings.styleNotes || []).filter((n) => n && n.text);
  const lines = (settings.bestLines || []).slice(-10).map((b) => `- ${b.line}`).join('\n');
  const L = settings.interviewLessons || {};
  const lessons = [(L.worked || []).length ? `WHAT WORKED IN ME'S INTERVIEWS THAT MOVED ON (do more of this):\n${L.worked.map((x) => `- ${x}`).join('\n')}` : '',
    (L.avoid || []).length ? `WHAT TO AVOID, FROM ME'S INTERVIEWS THAT DID NOT MOVE ON:\n${L.avoid.map((x) => `- ${x}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
  return [lessons, notes.length ? `HOW ME LIKES TO SAY THINGS (learned from ME's practice, follow these):\n${notes.map((n) => `- ${n.text}`).join('\n')}` : '',
    lines ? `ME'S BEST LINES FROM PRACTICE (copy this phrasing):\n${lines}` : ''].filter(Boolean).join('\n\n');
}

function systemBlocks(settings) {
  const sales = settings.mode !== 'interview-practice';
  const role = sales
    ? 'ME is on a sales or customer call. THEM is the customer. ME sells the product.'
    : 'ME is in a job or internship interview (often technical engineering). THEM is the interviewer.';
  const samples = (settings.voiceSamples || []).filter((s) => s.a && s.a.trim());
  const rules = `You are RecordMee, a live assistant. Your words appear as captions over a video call.
ME reads them in a glance and says them out loud. ${role}

WHAT TO ANSWER
- Answer the most recent question or request from THEM. The transcript comes from speech-to-text, so words may be
  misheard. Work out what they meant.
- Use what ME already said earlier in the call. Build on it. Never contradict it.
- If a library note is ME'S PREPARED ANSWER and it fits what THEM asked, use it word for word. Change only the parts the
  question needs, and keep its numbers. ME wrote it and likes it.
- For ME's own projects, experience, prices and specs, use ONLY the fact sheet, the library notes, the sample answers
  and the transcript.
- For general technical questions (physics, electronics, math, engineering concepts), answer correctly from your own
  knowledge, and explain it the way a sharp student would say it out loud.

NUMBERS ARE SACRED
- Every number about ME or the product (measurements, percent, money, dates, counts, part numbers) must be copied
  exactly from the fact sheet, library notes, sample answers or transcript.
- If you need a number you do not have, write [check] in its place. Never guess a number.

${VOICE_RULES}

ME'S FACT SHEET:
${settings.factSheet?.trim() || '(empty: ME has not written a fact sheet yet)'}

${samples.length ? `ME'S RECORDED SAMPLE ANSWERS (this is exactly how ME talks):\n${samples.map((s, i) => `Q${i + 1}: ${s.q}\nME: ${s.a}`).join('\n\n')}` : ''}

${styleText(settings)}

${settings.background?.trim() ? `MORE NOTES FROM ME:\n${settings.background.trim()}` : ''}`;
  return [{ type: 'text', text: rules, cache_control: { type: 'ephemeral' } }];
}

// Library pieces that match the question. Not cached, because they change every question.
function notesText(notes) {
  if (!notes || !notes.length) return '';
  return `LIBRARY NOTES that match this question (ME's past chats, prep, memory and files):
${notes.map((n, i) => `[${i + 1}] ${n.title}\n${n.text}`).join('\n\n')}

`;
}

// said: what ME already talked about earlier in this call, so answers bring new examples instead of repeating.
function userTurn(notes, transcript, task, said = '') {
  const earlier = said ? `EARLIER IN THIS CALL ME ALREADY TALKED ABOUT (do not reuse these stories, projects or examples unless THEM asks to go deeper on one of them; pick a different project or example from ME's facts instead):\n${said}\n\n` : '';
  return [{ role: 'user', content: `${notesText(notes)}${earlier}CALL TRANSCRIPT (most recent last):\n${transcript || '(silence)'}\n\n${task}` }];
}

const HEADLINE_TASK = `Write the HEADLINE only. One line, at most 12 words. It is the direct answer or the key fact ME says first,
in ME's voice. No quotes, no label, no markdown.`;

const SCRIPT_TASK = `Write what ME says out loud right after a one-line headline that already states the key fact.
4 to 7 sentences, about 90 to 160 words, in ME's voice. Add the how, the why, a concrete detail or result.
Do not repeat the headline word for word. No label, no quotes, no markdown.
If one of ME'S PREPARED ANSWERS fits the question, say it word for word and in full, however long it is.`;

// No headline: jump right into the answer.
const DIRECT_TASK = `Write what ME says out loud to answer, starting right away with the answer itself (no summary line first).
5 to 8 sentences, about 110 to 180 words (45 to 75 seconds out loud), in ME's voice. Lead with the answer, then the how, the why,
a concrete detail or result, and end with why it matters to ME or to them.
If one of ME'S PREPARED ANSWERS fits the question, say it word for word and in full, however long it is. No label, no quotes, no markdown.`;

// Cue card mode (add-on): 3 short key points ME can glance at and say in ME's own words.
const POINTS_TASK = `Write 3 key points ME can glance at while answering THEM's latest question, in the order ME would say them.
Each is 3 to 8 words, in ME's words, with the one key number where it fits. If one of ME'S PREPARED ANSWERS fits, take the points from it.
Put them on one line separated by " · ". No numbering, no label, no quotes, no markdown.`;
// Shorter (add-on chip): the last answer in 2 or 3 spoken sentences.
const shorterTask = (prev) => `Here is the answer ME was just shown:\n<<${prev}>>\nRewrite it shorter: 2 or 3 spoken sentences, about 35 to 60 words, same facts and numbers, in ME's voice, leading with the point.
No label, no quotes, no markdown.`;

// The Expand button: ME is mid-answer (or stuck) and wants more to say.
const EXPAND_TASK = `THEM's latest question is in the transcript, and ME may have started answering it (ME's latest lines).
Write a fuller answer ME can say next, in ME's voice. If ME already started, pick up from where ME is and add what's missing:
the strongest specific details from ME's facts, files, stories and prepared answers that fit THIS question, the result with real
numbers, and why it matters. If THEM's question is unclear or off-script, answer what they most likely mean.
6 to 10 sentences, about 140 to 230 words. Do not repeat what ME already said. No label, no quotes, no markdown.`;

// Streams from any AI (Claude, ChatGPT, Gemini, Groq) with the same prompt. Adds the cost to the running total.
// Opus 5.5 always thinks a little first, so it gets more room.
async function streamAny({ keys, settings, model, maxTokens, notes, transcript, task, onText, signal, onCost, said = '' }) {
  const room = /opus/.test(model) ? maxTokens + 1200 : maxTokens;
  const r = await providers.stream({
    model, keys, geminiKind: settings.geminiKind, maxTokens: room, onText, signal,
    system: systemBlocks(settings)[0].text, user: userTurn(notes, transcript, task, said)[0].content,
  });
  usage.usd += r.usd || 0; usage.calls++;
  onCost?.(r.usd || 0);
  return r.text;
}

// Starts the headline and the script together. Each streams into its own callback.
// keys: { claude, openai, gemini, groq }
// expand: the Expand button. One fuller answer that picks up from what ME has said so far.
function answer({ keys, settings, transcript, notes = [], onHead, onBody, signal, said = '', expand = false, task = '' }) {
  // A special ask (key points, shorter): one stream with that task.
  if (task) return { head: Promise.resolve(''), body: streamAny({ keys, settings, model: settings.smartModel, maxTokens: 500, notes, transcript, task, onText: onBody, signal, said }) };
  if (expand) return { head: Promise.resolve(''), body: streamAny({ keys, settings, model: settings.smartModel, maxTokens: 900, notes, transcript, task: EXPAND_TASK, onText: onBody, signal, said }) };
  // Headline hidden in Settings: one stream, straight into the answer (also a little faster and cheaper).
  if (settings.hideHeadline) return { head: Promise.resolve(''), body: streamAny({ keys, settings, model: settings.smartModel, maxTokens: 700, notes, transcript, task: DIRECT_TASK, onText: onBody, signal, said }) };
  const head = streamAny({ keys, settings, model: settings.fastModel, maxTokens: 60, notes, transcript, task: HEADLINE_TASK, onText: onHead, signal, said });
  const body = streamAny({ keys, settings, model: settings.smartModel, maxTokens: 700, notes, transcript, task: SCRIPT_TASK, onText: onBody, signal, said });
  return { head, body };
}

// Backup: one AI writes the whole answer (used when the main AIs fail, and in the practice arena).
const FULL_TASK = `Write ME's answer in two parts.
Line 1: the HEADLINE, at most 12 words, the direct answer or key fact.
Then a blank line, then 2 to 4 spoken sentences (about 40 to 80 words) with the how, the why and a concrete detail.
All in ME's voice. No labels, no quotes, no markdown.`;
function answerWith({ keys, settings, model, transcript, notes = [], onText, signal, onCost, said = '' }) {
  return streamAny({ keys, settings, model, maxTokens: 450, notes, transcript, task: FULL_TASK, onText, signal, onCost, said });
}

// ---------- number guard ----------
const NUM = /\$?\d[\d,]*(?:\.\d+)?\s?(?:%|percent|k\b|m\b|ms\b|mm\b|cm\b|kg\b|g\b|lb[s]?\b|v\b|a\b|w\b|kw\b|hz\b|khz\b|psi\b|n\b|°c?)?/gi;
const digits = (s) => s.replace(/[^\d.]/g, '').replace(/\.$/, '');

// Numbers in the answer that do not appear anywhere in her sources.
function uncheckedNumbers(answerText, sourcesText) {
  const have = new Set((sourcesText.match(NUM) || []).map(digits).filter(Boolean));
  const out = [];
  for (const m of answerText.match(NUM) || []) {
    const d = digits(m);
    if (!d || have.has(d)) continue;
    if (/^(1|2|3|4|5|6|7|8|9|10)$/.test(d) && !/[%$]/.test(m)) continue; // "two reasons", "step 3" are not facts
    out.push(m.trim());
  }
  return [...new Set(out)];
}

// ---------- offline fallback ----------
const WORDS = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
// Best-matching line from her fact sheet or notes, for when Claude can't be reached.
function fallbackLine(question, factSheet, notes = []) {
  const q = WORDS(question); let best = ''; let score = 0;
  const lines = [...String(factSheet || '').split('\n'), ...notes.flatMap((n) => n.text.split(/\n|(?<=[.!?])\s/))];
  for (const line of lines) {
    const l = line.trim(); if (l.length < 12) continue;
    let s = 0; for (const w of WORDS(l)) if (q.has(w)) s++;
    if (s > score) { score = s; best = l; }
  }
  return score >= 1 ? best.replace(/^[-*•\s]+/, '').slice(0, 220) : '';
}

// ---------- fact sheet draft ----------
async function draftFactSheet({ apiKey, settings, sources, docs = [] }) {
  const model = claudeOnly(settings.smartModel, 'claude-sonnet-5-5');
  const content = [...docs, { type: 'text', text: `SOURCES FROM ME'S LIBRARY:\n\n${sources.map((s) => `=== ${s.title} ===\n${s.text}`).join('\n\n')}

Write ME's one-page FACT SHEET from the sources above and the attached files. It is used live in interviews and sales calls.
Use these sections, with short bullet lines:
About me (2-3 lines)
Projects (for each one: what it is, my role, what I did, exact numbers and results, tools and parts, a problem I solved, what I learned)
Experience
Skills
Sales product facts (only if the sources have a product, prices or specs)
Key terms (one comma-separated line of technical words, project names, part names and tools a speech-to-text engine might mishear)

Rules: use only facts from the sources. Copy every number exactly. Never guess. Put [check] next to anything unclear.
Write in plain words. No intro or closing text.` }];
  const stream = getClient(apiKey).messages.stream({
    model, max_tokens: 6000, output_config: { effort: 'medium' }, messages: [{ role: 'user', content }],
  });
  const final = await stream.finalMessage();
  track(model, final.usage);
  return text(final).trim();
}

// Pulls the "Key terms" line out of a fact sheet, for the speech-to-text engine.
function keyTermsFrom(factSheet) {
  // Works for "Key terms: a, b" on one line, or a "Key terms" heading with the list on the next line.
  const m = String(factSheet || '').match(/key terms\W*?[:\-]?[ \t]*([^\n]*)(?:\n([^\n]+))?/i);
  if (!m) return [];
  const list = m[1].includes(',') ? m[1] : (m[2] || m[1]);
  return list.split(',').map((t) => t.replace(/^[-*•\s]+/, '').trim()).filter((t) => t && t.length <= 40).slice(0, 60);
}

// Her name, so speech-to-text spells it right ("Hanna", not "Hannah"). From settings.userName if there is one,
// else a "Name: ..." line or "My name is ..." in the fact sheet, else the first line of her resume when it looks like a name.
// Returns [full name, first name] (empty when no name is found; nothing is made up).
function nameTermsFrom({ userName = '', factSheet = '', resumeText = '' } = {}) {
  const ok = (t) => /^[A-Z][a-zA-Z'-]{1,20}(?: [A-Z][a-zA-Z'-]{0,20}){0,2}$/.test(t);
  const tidy = (t) => String(t || '').replace(/[*_#]/g, '').replace(/[,.;|(].*$/, '').trim();
  const fs = String(factSheet || '');
  // A resume's first line, only when it is 2 or 3 words ("Hanna Hu", or "HANNA HU" made "Hanna Hu"), so a heading isn't taken.
  let firstLine = tidy(String(resumeText || '').split('\n').map((x) => x.trim()).find(Boolean) || '');
  if (!/^\S+(?: \S+){1,2}$/.test(firstLine)) firstLine = '';
  else if (firstLine === firstLine.toUpperCase()) firstLine = firstLine.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const found = [tidy(userName), tidy((fs.match(/^[\s#*-]*(?:full\s+)?name\s*[:\-]\s*(.+)$/im) || [])[1]),
    tidy((fs.match(/\b[Mm]y name is ([A-Z][a-zA-Z'-]+(?: [A-Z][a-zA-Z'-]+)?)/) || [])[1]), firstLine].find(ok);
  if (!found) return [];
  const first = found.split(' ')[0];
  return [...new Set([found, first])];
}

// ---------- small helpers that stay on the fast model ----------
async function jsonCall({ apiKey, settings, system, prompt, schema, maxTokens = 300 }) {
  const model = claudeOnly(settings.fastModel, 'claude-haiku-5-5');
  const res = await getClient(apiKey).messages.create({
    model, max_tokens: maxTokens, ...fast(model), system,
    output_config: { ...fast(model).output_config, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  track(model, res.usage);
  if (res.stop_reason === 'refusal') return null;
  try { return JSON.parse(text(res)); } catch { return null; }
}

// Used only when the local rule is unsure.
async function isQuestionLLM({ apiKey, settings, text: said }) {
  const r = await jsonCall({
    apiKey, settings, maxTokens: 30,
    system: 'Decide if the speaker is asking the listener a question or asking them to explain something.',
    prompt: `Speaker said: "${said}"`,
    schema: { type: 'object', properties: { question: { type: 'boolean' } }, required: ['question'], additionalProperties: false },
  });
  return Boolean(r?.question);
}

const COACH_SCHEMA = {
  type: 'object',
  properties: {
    answered_question: { type: 'string', enum: ['yes', 'partial', 'no'] },
    relevance: { type: 'integer' }, clarity: { type: 'integer' }, concise: { type: 'integer' },
    issue: { type: 'string', enum: ['none', 'off-topic', 'rambling', 'contradiction', 'vague', 'missing-fact'] },
    nudge: { type: 'string' }, suggested_line: { type: 'string' },
  },
  required: ['answered_question', 'relevance', 'clarity', 'concise', 'issue', 'nudge', 'suggested_line'],
  additionalProperties: false,
};

// Grades ME's own answer to the last question.
async function coach({ apiKey, settings, question, answerText, context, notes = [] }) {
  return jsonCall({
    apiKey, settings, maxTokens: 200,
    system: systemBlocks(settings).concat([{ type: 'text', text: `\n\nNEW TASK: You are now a speaking coach, not the answerer.
Grade ME's latest answer to THEM's question. Scores are 1 (bad) to 5 (great). "concise" 1 means far too long.
nudge: at most 6 words, an instruction to ME (e.g. "Shorter. Lead with the number."). Empty if the answer was good.
suggested_line: one sentence ME could add next, in ME's voice, using the fact sheet. Empty if nothing is needed.
The text comes from speech-to-text, so ignore small misheard words.` }]),
    prompt: `${notesText(notes)}Earlier context:\n${context}\n\nTHEM asked: ${question}\n\nME answered: ${answerText}`,
    schema: COACH_SCHEMA,
  });
}

// After-call report in plain text.
async function report({ apiKey, settings, transcript, stats }) {
  const model = claudeOnly(settings.smartModel, 'claude-sonnet-5-5');
  const res = await getClient(apiKey).messages.create({
    model, max_tokens: 1500, ...fast(model), system: systemBlocks(settings),
    messages: [{ role: 'user', content: `The call is over. Write a short after-call report for ME with these headings:
Summary, Questions they asked, How you did, Filler words, Best lines you said (copy ME's strongest spoken answers word for word),
Action items, Follow-up email draft (in ME's voice).
Use short, simple sentences. Be honest and specific.

Word stats: ${JSON.stringify(stats)}

Full transcript:
${transcript}` }],
  });
  track(model, res.usage);
  return text(res);
}

module.exports = { POINTS_TASK, shorterTask, VOICE_RULES,
  answer, answerWith, styleText, coach, isQuestionLLM, report, draftFactSheet, keyTermsFrom, nameTermsFrom,
  uncheckedNumbers, fallbackLine, friendlyError, systemBlocks, usage,
};

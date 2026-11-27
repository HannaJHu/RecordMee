// All Claude calls. Runs in the main process so the API key never reaches the UI.
const Anthropic = require('@anthropic-ai/sdk');

const PRICES = { // USD per million tokens: [input, output, cache read]
  'claude-haiku-5-5': [0.10, 0.50, 0.01],
  'claude-sonnet-5-5': [2, 10, 0.10],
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
  const [i, o, c] = PRICES[model] || PRICES['claude-haiku-5-5'];
  const cacheWrite = (u.cache_creation_input_tokens || 0) * i * 1.25;
  usage.usd += ((u.input_tokens || 0) * i + (u.output_tokens || 0) * o + (u.cache_read_input_tokens || 0) * c + cacheWrite) / 1e6;
  usage.calls++;
}

// Speed settings: thinking off, low effort. Haiku 5.5 allows thinking off at effort "high" or lower.
function fast(model) {
  return model.startsWith('claude-haiku') ? { thinking: { type: 'disabled' }, output_config: { effort: 'low' } }
    : { thinking: { type: 'between_tools' }, output_config: { effort: 'low' } };
}

// The system prompt holds the user's background. It stays identical across calls so it can be cached.
// Caching needs at least 512 tokens, so the stable instructions are written out in full.
function systemBlocks(settings) {
  const role = settings.mode === 'interview-practice'
    ? 'The user is practicing for a job interview. THEM is the interviewer. ME is the user.'
    : 'The user is on a sales or customer call. THEM is the customer. ME is the user, who sells the product.';
  const rules = `You are RecordMee, a live call assistant. Your text appears as see-through captions on top of a video call,
so the user reads it in one glance while talking. ${role}

How to answer:
- Answer only the most recent question THEM asked. Write it the way ME would say it out loud, in first person.
- Start with the direct answer (the number, the yes or no, the fact). Then at most one short supporting line.
- ${settings.answerLength === 'medium' ? 'Use at most 4 short sentences and at most 80 words.' : 'Use at most 2 short sentences and at most 40 words.'} No greetings, no lists, no markdown, no preamble.
- Write in plain spoken words the user can read aloud from a teleprompter. Short sentences.
- Use facts from the user's background below and from their attached documents (resume, spec sheets, notes).
  Never make up prices, specs, dates, names or numbers.
- If the background does not contain the fact, give a safe, honest line ME can say, such as offering to follow up,
  and start it with "(not in your notes)".
- The transcript comes from speech-to-text, so words may be misheard. Guess the intended meaning.
- Never mention that you are an AI.

USER BACKGROUND (product, prices, FAQs, resume, stories):
`;
  return [{ type: 'text', text: rules + (settings.background || '(none yet)'), cache_control: { type: 'ephemeral' } }];
}

// Your documents go first and are cached, so after the first answer they cost almost nothing and add little delay.
function withDocs(docs, text) {
  const content = docs.map((d) => ({ ...d }));
  if (content.length) content[content.length - 1].cache_control = { type: 'ephemeral' };
  content.push({ type: 'text', text });
  return content;
}

// Streams an answer. onText gets each piece of text as it arrives.
// Library notes that match the question. Not cached, because they change with each question.
function notesText(notes) {
  if (!notes || !notes.length) return '';
  return `Notes from the user's own library that match this question (their past chats, prep, memory, files).
Use exact numbers and facts from here when they fit:
${notes.map((n, i) => `[${i + 1}] ${n.title}\n${n.text}`).join('\n\n')}

`;
}

async function answer({ apiKey, settings, transcript, docs = [], notes = [], onText, signal }) {
  const model = settings.model;
  const stream = getClient(apiKey).messages.stream({
    model, max_tokens: settings.answerLength === 'medium' ? 300 : 200, ...fast(model),
    system: systemBlocks(settings),
    messages: [{ role: 'user', content: withDocs(docs, `${notesText(notes)}Recent call transcript:\n${transcript || '(silence)'}\n\nGive ME the answer to say now.`) }],
  }, { signal });
  for await (const ev of stream) {
    if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') onText(ev.delta.text);
  }
  const final = await stream.finalMessage();
  track(model, final.usage);
  return final.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function jsonCall({ apiKey, settings, system, prompt, schema, maxTokens = 300 }) {
  const model = settings.model;
  const res = await getClient(apiKey).messages.create({
    model, max_tokens: maxTokens, ...fast(model), system,
    output_config: { ...fast(model).output_config, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  track(model, res.usage);
  if (res.stop_reason === 'refusal') return null;
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return JSON.parse(text); } catch { return null; }
}

// Used only when the local rule is unsure.
async function isQuestionLLM({ apiKey, settings, text }) {
  const r = await jsonCall({
    apiKey, settings, maxTokens: 30,
    system: 'Decide if the speaker is asking the listener a question or asking them to explain something.',
    prompt: `Speaker said: "${text}"`,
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

// Grades the user's own answer to the last question.
async function coach({ apiKey, settings, question, answerText, context, notes = [] }) {
  return jsonCall({
    apiKey, settings, maxTokens: 200,
    system: systemBlocks(settings).concat([{ type: 'text', text: `\n\nNEW TASK: You are now a speaking coach, not the answerer.
Grade ME's latest answer to THEM's question. Scores are 1 (bad) to 5 (great). "concise" 1 means far too long.
nudge: at most 6 words, an instruction to ME (e.g. "Shorter. Lead with the price."). Empty if the answer was good.
suggested_line: one sentence ME could add next, using the background. Empty if nothing is needed.
The text comes from speech-to-text, so ignore small misheard words.` }]),
    prompt: `${notesText(notes)}Earlier context:\n${context}\n\nTHEM asked: ${question}\n\nME answered: ${answerText}`,
    schema: COACH_SCHEMA,
  });
}

// After-call report in plain text.
async function report({ apiKey, settings, transcript, stats }) {
  const model = settings.model;
  const res = await getClient(apiKey).messages.create({
    model, max_tokens: 1500, ...fast(model), system: systemBlocks(settings),
    messages: [{ role: 'user', content: `The call is over. Write a short after-call report for ME with these headings:
Summary, Questions they asked, How you did, Filler words, Action items, Follow-up email draft.
Use short, simple sentences. Be honest and specific.

Word stats: ${JSON.stringify(stats)}

Full transcript:
${transcript}` }],
  });
  track(model, res.usage);
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

module.exports = { answer, coach, isQuestionLLM, report, usage };

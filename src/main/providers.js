// One way to talk to every AI. Each provider streams text back the same way, so the rest of the app
// (live answers, the practice arena) does not care which AI wrote it.
//
// Providers:
//   claude  - Anthropic API (official SDK)
//   openai  - OpenAI API (Responses API). Needs an API key from platform.openai.com. A ChatGPT plan is not an API key.
//   gemini  - Google Gemini. Two kinds of keys work:
//             "vertex" = Google Cloud express mode key (free for 90 days)
//             "studio" = Google AI Studio key (your Google AI Pro plan gives monthly API credit here)
//   groq    - Groq free plan, very fast open models (OpenAI-compatible API)
const Anthropic = require('@anthropic-ai/sdk');

// Prices in USD per million tokens [input, output]. Used for the cost estimates on screen.
const PRICES = {
  'claude-haiku-5-5': [0.10, 0.50], 'claude-sonnet-5-5': [2, 10], 'claude-opus-5-5': [4, 20],
  'gpt-5-nano': [0.05, 0.40], 'gpt-5-mini': [0.25, 2.00], 'gpt-6-luna': [0.10, 0.50],
  'gemini-2.5-flash': [0.30, 2.50], 'gemini-2.5-flash-lite': [0.10, 0.40], 'gemini-2.5-pro': [1.25, 10],
};

// What each provider offers in the app. The first model is the default.
const CATALOG = {
  claude: { name: 'Claude', models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'], keyUrl: 'https://console.anthropic.com' },
  openai: { name: 'ChatGPT (OpenAI)', models: ['gpt-5-mini', 'gpt-5-nano', 'gpt-6-luna'], keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { name: 'Gemini', models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'], keyUrl: 'https://aistudio.google.com/apikey' },
  groq: { name: 'Groq (free)', models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant'], keyUrl: 'https://console.groq.com/keys' },
};

const providerOf = (model) => {
  for (const [p, c] of Object.entries(CATALOG)) if (c.models.includes(model)) return p;
  if (/^claude-/.test(model)) return 'claude';
  if (/^gpt-|^o\d/.test(model)) return 'openai';
  if (/^gemini-/.test(model)) return 'gemini';
  return 'groq';
};

function cost(model, inTok = 0, outTok = 0, cachedTok = 0) {
  const [i, o] = PRICES[model] || [0, 0];
  return ((inTok - cachedTok) * i + cachedTok * i * 0.1 + outTok * o) / 1e6;
}

// Reads a Server-Sent Events stream and calls onData for each JSON "data:" line.
async function readSSE(res, onData) {
  const decoder = new TextDecoder(); let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let json; try { json = JSON.parse(data); } catch { continue; } // skip a broken line
      onData(json); // errors from the provider are allowed to bubble up
    }
  }
}

async function checkOk(res, who) {
  if (res.ok) return;
  let detail = ''; try { detail = (await res.text()).slice(0, 300); } catch {}
  throw new Error(`${who} error ${res.status}: ${detail}`);
}

// ---------- Claude ----------
let anthropic = null; let anthropicKey = '';
function claudeClient(key) {
  if (!anthropic || anthropicKey !== key) { anthropic = new Anthropic({ apiKey: key, maxRetries: 1 }); anthropicKey = key; }
  return anthropic;
}
function claudeSpeed(model) {
  if (model.startsWith('claude-haiku')) return { thinking: { type: 'disabled' }, output_config: { effort: 'low' } };
  if (model.startsWith('claude-sonnet')) return { thinking: { type: 'between_tools' }, output_config: { effort: 'low' } };
  return { output_config: { effort: 'low' } };
}
async function streamClaude({ key, model, system, user, maxTokens, onText, signal }) {
  const stream = claudeClient(key).messages.stream({
    model, max_tokens: maxTokens, ...claudeSpeed(model),
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: user }],
  }, { signal });
  for await (const ev of stream) if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') onText(ev.delta.text);
  const m = await stream.finalMessage();
  if (m.stop_reason === 'refusal') throw new Error('Claude declined this one.');
  const u = m.usage || {};
  const inTok = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  return { text: m.content.filter((b) => b.type === 'text').map((b) => b.text).join(''), usd: cost(model, inTok, u.output_tokens, u.cache_read_input_tokens) };
}

// ---------- OpenAI (Responses API) ----------
async function streamOpenAI({ key, model, system, user, maxTokens, onText, signal, base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1' }) {
  const body = { model, instructions: system, input: user, max_output_tokens: maxTokens + 400, stream: true };
  if (/^gpt-5/.test(model)) body.reasoning = { effort: 'minimal' }; // fastest setting on GPT-5 models
  const res = await fetch(`${base}/responses`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body),
  });
  await checkOk(res, 'OpenAI');
  let text = ''; let usage = {};
  await readSSE(res, (d) => {
    if (d.type === 'response.output_text.delta' && d.delta) { text += d.delta; onText(d.delta); }
    if (d.type === 'response.completed') usage = d.response?.usage || {};
    if (d.type === 'error' || d.type === 'response.failed') throw new Error(`OpenAI: ${d.error?.message || d.response?.error?.message || 'failed'}`);
  });
  return { text, usd: cost(model, usage.input_tokens, usage.output_tokens, usage.input_tokens_details?.cached_tokens) };
}

// ---------- Gemini ----------
function geminiUrl(model, kind) {
  const base = process.env.GEMINI_BASE_URL;
  if (base) return `${base}/models/${model}:streamGenerateContent?alt=sse`;
  return kind === 'vertex'
    ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:streamGenerateContent?alt=sse`
    : `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
}
async function streamGemini({ key, kind = 'studio', model, system, user, maxTokens, onText, signal }) {
  const generationConfig = { maxOutputTokens: maxTokens };
  if (/flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 }; // no thinking = fastest on Flash
  const res = await fetch(geminiUrl(model, kind), {
    method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig }),
  });
  await checkOk(res, 'Gemini');
  let text = ''; let usage = {};
  await readSSE(res, (d) => {
    for (const p of d.candidates?.[0]?.content?.parts || []) if (p.text && !p.thought) { text += p.text; onText(p.text); }
    if (d.usageMetadata) usage = d.usageMetadata;
  });
  // Express mode and the AI Studio credit are free to you, but show the list price so you can compare.
  return { text, usd: cost(model, usage.promptTokenCount, usage.candidatesTokenCount, usage.cachedContentTokenCount) };
}

// ---------- Groq (OpenAI-compatible chat completions) ----------
async function streamGroq({ key, model, system, user, maxTokens, onText, signal, base = process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1' }) {
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, stream: true, max_tokens: maxTokens + 300, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  await checkOk(res, 'Groq');
  let text = '';
  await readSSE(res, (d) => { const t = d.choices?.[0]?.delta?.content; if (t) { text += t; onText(t); } });
  return { text, usd: 0 }; // free plan
}

// Streams from whichever provider owns the model. keys: { claude, openai, gemini, groq }, geminiKind: 'vertex' | 'studio'.
async function stream({ model, keys, geminiKind, system, user, maxTokens = 400, onText = () => {}, signal }) {
  const p = providerOf(model);
  const key = keys[p];
  if (!key) throw new Error(`No ${CATALOG[p].name} key yet. Add it in Settings.`);
  const args = { key, model, system, user, maxTokens, onText, signal };
  if (p === 'claude') return streamClaude(args);
  if (p === 'openai') return streamOpenAI(args);
  if (p === 'gemini') return streamGemini({ ...args, kind: geminiKind });
  return streamGroq(args);
}

module.exports = { stream, providerOf, CATALOG, PRICES, cost, readSSE };

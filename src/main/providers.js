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
//   codex   - OpenAI Codex installed on this laptop and signed in with your ChatGPT plan (see codex.js).
//             Not an API key and not in CATALOG: it is slow to start, so it is only used for interview prep.
const Anthropic = require('@anthropic-ai/sdk');
const codex = require('./codex');
const spending = require('./spending');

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
  gemini: { name: 'Gemini', models: ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'], keyUrl: 'https://aistudio.google.com/apikey' },
  groq: { name: 'Groq (free)', models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'], keyUrl: 'https://console.groq.com/keys' },
};
// The lists above are only a starting point. AI companies rename and retire models often,
// so listModels() asks each service which models your key can use right now.

// Puts the best models for live answers first: fast, current, text chat models.
function rankModels(provider, ids) {
  const ver = (id) => { const m = id.match(/(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
  const keep = ids.filter((id) => {
    if (provider === 'gemini') return /^gemini-/.test(id) && !/(image|tts|audio|embedding|live|vision|robotics|computer|native|thinking-exp|aqa)/.test(id);
    if (provider === 'groq') return !/(whisper|tts|guard|prompt-guard|playai|orpheus|distil|compound)/i.test(id);
    if (provider === 'openai') return /^(gpt-|o\d)/.test(id) && !/(audio|realtime|transcribe|tts|image|search|instruct|codex|-\d{4}-\d{2}-\d{2}$)/.test(id);
    return /^claude-/.test(id);
  });
  const score = (id) => {
    let s = ver(id) * 10;
    if (provider === 'gemini') s += /flash(?!-lite)/.test(id) ? 50 : /flash-lite/.test(id) ? 20 : /pro/.test(id) ? 10 : 0;
    if (provider === 'groq') s += /gpt-oss-120b/.test(id) ? 60 : /gpt-oss-20b/.test(id) ? 50 : /llama/.test(id) ? 20 : 0;
    if (provider === 'openai') s += /mini/.test(id) ? 30 : /nano/.test(id) ? 20 : 0;
    if (/preview|exp/.test(id)) s -= 3;
    return s;
  };
  return [...new Set(keep)].sort((a, b) => score(b) - score(a));
}

// Asks a service which models this key can use. Returns null if it can't tell (then the starting list is used).
async function listModels(provider, key, { kind = 'studio' } = {}) {
  const get = async (url, headers) => { const r = await fetch(url, { headers }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); };
  try {
    if (provider === 'gemini') {
      if (kind === 'vertex') return null; // express mode has no simple list, so keep the starting list
      const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
      const j = await get(`${base}/models?pageSize=200`, { 'x-goog-api-key': key });
      const ids = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
      return rankModels('gemini', ids);
    }
    if (provider === 'groq') {
      const j = await get(`${process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/models`, { authorization: `Bearer ${key}` });
      return rankModels('groq', (j.data || []).filter((m) => m.active !== false).map((m) => m.id));
    }
    if (provider === 'openai') {
      const j = await get(`${process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/models`, { authorization: `Bearer ${key}` });
      return rankModels('openai', (j.data || []).map((m) => m.id));
    }
    if (provider === 'claude') {
      const list = []; for await (const m of claudeClient(key).models.list()) list.push(m.id);
      const known = CATALOG.claude.models.filter((m) => list.includes(m));
      return known.length ? known : rankModels('claude', list);
    }
  } catch { return null; }
  return null;
}

const providerOf = (model) => {
  if (model === 'codex') return 'codex';
  for (const [p, c] of Object.entries(CATALOG)) if (c.models.includes(model)) return p;
  if (/^(openai|meta-llama|qwen|moonshotai|deepseek|llama)\b|\//.test(model)) return 'groq';
  if (/^claude-/.test(model)) return 'claude';
  if (/^gpt-|^o\d/.test(model)) return 'openai';
  if (/^gemini-/.test(model)) return 'gemini';
  return 'groq';
};

// A model that isn't in the price list gets its family's price, so the money tracker never shows $0 by mistake.
// Groq and Codex are free.
function priceOf(model) {
  if (PRICES[model]) return PRICES[model];
  const m = String(model || '').toLowerCase(); const p = providerOf(model);
  if (p === 'groq' || p === 'codex') return [0, 0];
  if (p === 'gemini') return /lite/.test(m) ? [0.10, 0.40] : /pro/.test(m) ? [1.25, 10] : [0.30, 2.50];
  if (p === 'claude') return /haiku/.test(m) ? PRICES['claude-haiku-5-5'] : /opus/.test(m) ? PRICES['claude-opus-5-5'] : PRICES['claude-sonnet-5-5'];
  if (p === 'openai') return /nano/.test(m) ? PRICES['gpt-5-nano'] : PRICES['gpt-5-mini'];
  return [0, 0];
}
function cost(model, inTok = 0, outTok = 0, cachedTok = 0) {
  const [i, o] = priceOf(model);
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
// Thinking settings to try, fastest first. Models differ in what they accept, so if Gemini says a setting
// is not supported, the next one is tried. The last one sends no thinking setting at all.
function geminiThinking(model) {
  if (/^gemini-([3-9]|\d{2})/.test(model)) return [{ thinkingLevel: 'low' }, null];
  if (/^gemini-2\.5-flash/.test(model)) return [{ thinkingBudget: 0 }, null];
  return [null];
}
async function streamGemini({ key, kind = 'studio', model, system, user, maxTokens, onText, signal }) {
  let res = null;
  for (const thinking of geminiThinking(model)) {
    // Thinking uses up output room, so give room for it on top of the answer.
    const generationConfig = { maxOutputTokens: maxTokens + 2000 };
    if (thinking) generationConfig.thinkingConfig = thinking;
    res = await fetch(geminiUrl(model, kind), {
      method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig }),
    });
    if (res.status === 400 && thinking) {
      const body = await res.text();
      if (/thinking/i.test(body)) continue; // this model wants a different thinking setting
      throw new Error(`Gemini error 400: ${body.slice(0, 300)}`);
    }
    break;
  }
  await checkOk(res, 'Gemini');
  let text = ''; let usage = {};
  await readSSE(res, (d) => {
    for (const p of d.candidates?.[0]?.content?.parts || []) if (p.text && !p.thought) { text += p.text; onText(p.text); }
    if (d.usageMetadata) usage = d.usageMetadata;
  });
  if (!text.trim()) throw new Error('Gemini error 204: returned an empty answer');
  // Express mode and the AI Studio credit are free to you, but show the list price so you can compare.
  return { text, usd: cost(model, usage.promptTokenCount, usage.candidatesTokenCount, usage.cachedContentTokenCount) };
}

// ---------- Groq (OpenAI-compatible chat completions) ----------
async function streamGroq({ key, model, system, user, maxTokens, onText, signal, base = process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1' }) {
  // GPT-OSS models reason before they answer. Keep that short and give it room, or nothing is left for the answer.
  const reasoner = /gpt-oss|qwen3|deepseek-r1|reason/i.test(model);
  const body = { model, stream: true, max_tokens: maxTokens + (reasoner ? 2500 : 300), messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (/gpt-oss/i.test(model)) body.reasoning_effort = 'low';
  let res = await fetch(`${base}/chat/completions`, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  if (res.status === 400 && body.reasoning_effort) { // this model doesn't take that setting: try once without it
    delete body.reasoning_effort;
    res = await fetch(`${base}/chat/completions`, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  }
  await checkOk(res, 'Groq');
  let text = ''; let inThink = false;
  await readSSE(res, (d) => {
    let t = d.choices?.[0]?.delta?.content; if (!t) return;
    // Some models write their thinking inside <think> tags. Don't show that.
    if (t.includes('<think>')) { inThink = true; t = t.split('<think>')[0]; }
    if (inThink) { if (!t.includes('</think>')) return; inThink = false; t = t.split('</think>').pop(); }
    if (t) { text += t; onText(t); }
  });
  if (!text.trim()) throw new Error('Groq error 204: returned an empty answer');
  return { text, usd: 0 }; // free plan
}

// Streams from whichever provider owns the model. keys: { claude, openai, gemini, groq }, geminiKind: 'vertex' | 'studio'.
async function stream({ model, keys, geminiKind, system, user, maxTokens = 400, onText = () => {}, signal, timeoutMs = 25000 }) {
  const p = providerOf(model);
  const key = keys[p];
  if (p === 'codex') {
    if (!key) throw new Error('Codex is not set up yet. See Settings.');
    const r = await codex.run({ found: key, system, user, signal, timeoutMs: Math.max(timeoutMs, 90000) }); // Codex is slow to start
    onText(r.text); return r;
  }
  if (!key) throw new Error(`No ${CATALOG[p].name} key yet. Add it in Settings.`);
  // Never wait forever: if no text arrives in time, stop and say the AI is busy.
  const ctrl = new AbortController();
  const stopAll = () => ctrl.abort();
  if (signal) { if (signal.aborted) stopAll(); else signal.addEventListener('abort', stopAll, { once: true }); }
  let timedOut = false; let gotText = false;
  const timer = setTimeout(() => { if (!gotText) { timedOut = true; ctrl.abort(); } }, timeoutMs);
  const args = { key, model, system, user, maxTokens, signal: ctrl.signal, onText: (t) => { gotText = true; onText(t); } };
  const name = { claude: 'Claude', openai: 'OpenAI', gemini: 'Gemini', groq: 'Groq' }[p];
  try {
    const r = p === 'claude' ? await streamClaude(args) : p === 'openai' ? await streamOpenAI(args)
      : p === 'gemini' ? await streamGemini({ ...args, kind: geminiKind }) : await streamGroq(args);
    spending.record(p, r?.usd || 0); // the money tracker (Settings)
    return r;
  } catch (e) {
    if (timedOut) throw new Error(`${name} error 503: no answer after ${Math.round(timeoutMs / 1000)} seconds (busy)`);
    throw e;
  } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stopAll); }
}

// Plain names for the screen, with free or paid, so nobody has to read model codes.
function label(model) {
  const p = providerOf(model);
  if (p === 'codex') return 'Codex on your ChatGPT plan (no extra cost)';
  const pretty = (x) => x.replace(/^(openai|meta-llama|qwen|moonshotai|deepseek)\//, '').replace(/-/g, ' ')
    .replace(/\b(\d+)b\b/i, '$1B').replace(/\bgpt oss\b/i, 'GPT-OSS').replace(/\bqwen/i, 'Qwen').replace(/\bllama/i, 'Llama')
    .replace(/\bkimi/i, 'Kimi').replace(/\bdeepseek/i, 'DeepSeek').replace(/\binstruct\b|\bversatile\b|\binstant\b|\bpreview\b/gi, '').replace(/\s+/g, ' ').trim();
  if (p === 'claude') {
    const tier = /haiku/.test(model) ? 'Haiku, fastest' : /sonnet/.test(model) ? 'Sonnet, smart' : /opus/.test(model) ? 'Opus, smartest' : model;
    return `Claude ${tier} (paid, cents)`;
  }
  if (p === 'gemini') {
    const m = model.match(/gemini-([\d.]+)-?(flash-lite|flash|pro)?/);
    return `Gemini ${m ? `${m[1]} ${m[2] ? m[2].replace('flash-lite', 'Flash Lite').replace('flash', 'Flash').replace('pro', 'Pro') : ''}`.trim() : model} (free)`;
  }
  if (p === 'openai') return `ChatGPT ${model.replace(/^gpt-/, 'GPT-')} (paid)`;
  return `${pretty(model)} on Groq (free)`;
}
const isFree = (model) => ['gemini', 'groq', 'codex'].includes(providerOf(model));

// Reads the text out of a screenshot, once, so every AI can use it afterwards.
// Tries Claude, then Gemini, then ChatGPT, then Codex (slow, but free on a ChatGPT plan).
const READ_PROMPT = 'Copy all the text in this screenshot exactly, as plain text. Keep lists, headings and line breaks. If something is a table, keep one row per line. No comments, no summary, only the text.';
async function readImage({ keys, geminiKind = 'studio', bytes, mime = 'image/png' }) {
  const data = Buffer.from(bytes).toString('base64'); const errors = [];
  if (keys.claude) {
    try {
      const r = await claudeClient(keys.claude).messages.create({ model: 'claude-haiku-5-5', max_tokens: 4000,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: READ_PROMPT }] }] });
      const text = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (text) return { text, model: 'Claude Haiku' };
    } catch (e) { errors.push(`Claude: ${e.message}`); }
  }
  if (keys.gemini) {
    try {
      const url = geminiUrl(CATALOG.gemini.models[0], geminiKind).replace(':streamGenerateContent?alt=sse', ':generateContent');
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': keys.gemini },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data } }, { text: READ_PROMPT }] }] }) });
      await checkOk(res, 'Gemini');
      const j = await res.json();
      const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      if (text) return { text, model: 'Gemini' };
    } catch (e) { errors.push(`Gemini: ${e.message}`); }
  }
  if (keys.openai) {
    try {
      const res = await fetch(`${process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/responses`, { method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${keys.openai}` },
        body: JSON.stringify({ model: CATALOG.openai.models[0], input: [{ role: 'user', content: [{ type: 'input_image', image_url: `data:${mime};base64,${data}` }, { type: 'input_text', text: READ_PROMPT }] }] }) });
      await checkOk(res, 'OpenAI');
      const j = await res.json();
      const text = (j.output || []).flatMap((o) => o.content || []).map((c) => c.text || '').join('').trim();
      if (text) return { text, model: 'ChatGPT' };
    } catch (e) { errors.push(`OpenAI: ${e.message}`); }
  }
  if (keys.codex) {
    try {
      const fs = require('fs'); const os = require('os'); const path = require('path');
      const file = path.join(os.tmpdir(), `recordmee-shot-${Date.now()}.${mime.split('/')[1] || 'png'}`);
      fs.writeFileSync(file, Buffer.from(bytes));
      try { const r = await codex.run({ found: keys.codex, system: READ_PROMPT, user: 'The screenshot is attached.', images: [file] }); if (r.text.trim()) return { text: r.text.trim(), model: 'Codex' }; }
      finally { try { fs.unlinkSync(file); } catch { /* gone */ } }
    } catch (e) { errors.push(`Codex: ${e.message}`); }
  }
  throw new Error(errors.length ? `Couldn't read the screenshot. ${errors[0].slice(0, 200)}` : 'Reading a screenshot needs a Claude, Gemini or ChatGPT key, or Codex. Add one in Settings.');
}

module.exports = { priceOf, readImage, stream, providerOf, CATALOG, PRICES, cost, readSSE, listModels, rankModels, label, isFree };

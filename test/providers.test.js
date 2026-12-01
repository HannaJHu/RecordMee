// Each provider is tested against a small fake server that streams the way the real API does.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

function fakeServer(handler) {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = ''; req.on('data', (c) => { body += c; });
      req.on('end', () => { seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') }); handler(req, res); });
    });
    server.listen(0, () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` }));
  });
}
const sse = (res, events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end('data: [DONE]\n\n'); };

test('OpenAI Responses API streaming', async () => {
  const f = await fakeServer((req, res) => sse(res, [
    { type: 'response.output_text.delta', delta: 'It costs ' }, { type: 'response.output_text.delta', delta: '$299.' },
    { type: 'response.completed', response: { usage: { input_tokens: 1000, output_tokens: 10 } } }]));
  process.env.OPENAI_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  let live = '';
  const r = await stream({ model: 'gpt-5-mini', keys: { openai: 'k' }, system: 'S', user: 'U', onText: (t) => { live += t; } });
  assert.equal(r.text, 'It costs $299.'); assert.equal(live, r.text);
  assert.equal(f.seen[0].url, '/responses');
  assert.equal(f.seen[0].headers.authorization, 'Bearer k');
  assert.deepEqual(f.seen[0].body.reasoning, { effort: 'minimal' });
  assert.ok(r.usd > 0);
  f.server.close();
});

test('Gemini streaming with an API key header', async () => {
  const f = await fakeServer((req, res) => sse(res, [
    { candidates: [{ content: { parts: [{ text: 'Hello ' }] } }] },
    { candidates: [{ content: { parts: [{ text: 'there.' }] } }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 3 } }]));
  process.env.GEMINI_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  const r = await stream({ model: 'gemini-2.5-flash', keys: { gemini: 'g' }, geminiKind: 'vertex', system: 'S', user: 'U' });
  assert.equal(r.text, 'Hello there.');
  assert.equal(f.seen[0].headers['x-goog-api-key'], 'g');
  assert.match(f.seen[0].url, /gemini-2\.5-flash:streamGenerateContent\?alt=sse/);
  assert.equal(f.seen[0].body.generationConfig.thinkingConfig.thinkingBudget, 0);
  f.server.close();
});

test('Groq chat completions streaming', async () => {
  const f = await fakeServer((req, res) => sse(res, [{ choices: [{ delta: { content: 'Fast ' } }] }, { choices: [{ delta: { content: 'answer.' } }] }]));
  process.env.GROQ_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  const r = await stream({ model: 'openai/gpt-oss-20b', keys: { groq: 'q' }, system: 'S', user: 'U' });
  assert.equal(r.text, 'Fast answer.');
  assert.equal(f.seen[0].body.messages[0].role, 'system');
  f.server.close();
});

test('clear errors for a missing key and a failed request', async () => {
  const { stream } = require('../src/main/providers');
  await assert.rejects(stream({ model: 'gpt-5-mini', keys: {}, system: 'S', user: 'U' }), /No ChatGPT \(OpenAI\) key/);
  const f = await fakeServer((req, res) => { res.writeHead(401); res.end('{"error":"bad key"}'); });
  process.env.GROQ_BASE_URL = f.url;
  await assert.rejects(stream({ model: 'openai/gpt-oss-20b', keys: { groq: 'x' }, system: 'S', user: 'U' }), /Groq error 401/);
  f.server.close();
});

test('asks Gemini and Groq which models the key can use, best first', async () => {
  const g = await fakeServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ models: [
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.8-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.8-flash-image', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }] })); });
  process.env.GEMINI_BASE_URL = g.url;
  const { listModels } = require('../src/main/providers');
  const gl = await listModels('gemini', 'g');
  assert.equal(gl[0], 'gemini-3.8-flash');
  assert.ok(!gl.includes('gemini-3.8-flash-image') && !gl.includes('text-embedding-004'));
  g.server.close();

  const q = await fakeServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [
    { id: 'whisper-large-v3' }, { id: 'openai/gpt-oss-20b' }, { id: 'openai/gpt-oss-120b' }, { id: 'llama-4-scout' }] })); });
  process.env.GROQ_BASE_URL = q.url;
  const ql = await listModels('groq', 'q');
  assert.equal(ql[0], 'openai/gpt-oss-120b');
  assert.ok(!ql.includes('whisper-large-v3'));
  q.server.close();
});

test('a retired model gets a clear message', () => {
  const { friendlyError } = require('../src/main/claude');
  assert.match(friendlyError(new Error('Gemini error 404: This model models/gemini-2.5-flash is no longer available to new users.')), /That Gemini model was retired/);
});

test('an AI that never answers times out with a clear message', async () => {
  const f = await fakeServer(() => { /* never responds */ });
  process.env.GROQ_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  await assert.rejects(stream({ model: 'openai/gpt-oss-20b', keys: { groq: 'q' }, system: 'S', user: 'U', timeoutMs: 300 }), /Groq error 503: no answer after 0 seconds/);
  f.server.closeAllConnections?.(); f.server.close();
});

test('Gemini 3 uses a low thinking level, not a zero budget', async () => {
  const f = await fakeServer((req, res) => sse(res, [{ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }]));
  process.env.GEMINI_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  await stream({ model: 'gemini-3.8-flash', keys: { gemini: 'g' }, system: 'S', user: 'U', maxTokens: 100 });
  assert.deepEqual(f.seen[0].body.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.equal(f.seen[0].body.generationConfig.maxOutputTokens, 2100);
  f.server.close();
});

test('Gemini says a thinking setting is not supported: retry without it (her 0.5.1 error)', async () => {
  let n = 0;
  const f = await fakeServer((req, res) => {
    n++;
    if (n === 1) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 400, message: 'Thinking level MINIMAL is not supported for this model. Please retry with other thinking level.', status: 'INVALID_ARGUMENT' } })); return; }
    sse(res, [{ candidates: [{ content: { parts: [{ text: 'It worked.' }] } }] }]);
  });
  process.env.GEMINI_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  const r = await stream({ model: 'gemini-3.8-flash', keys: { gemini: 'g' }, system: 'S', user: 'U' });
  assert.equal(r.text, 'It worked.');
  assert.equal(f.seen.length, 2);
  assert.equal(f.seen[1].body.generationConfig.thinkingConfig, undefined);
  f.server.close();
});

test('GPT-OSS on Groq: short reasoning, room for the answer, and a blank answer is an error (her 0.5.1 bug)', async () => {
  const f = await fakeServer((req, res) => sse(res, [{ choices: [{ delta: { reasoning: 'thinking...' } }] }]));
  process.env.GROQ_BASE_URL = f.url;
  const { stream } = require('../src/main/providers');
  await assert.rejects(stream({ model: 'openai/gpt-oss-120b', keys: { groq: 'q' }, system: 'S', user: 'U', maxTokens: 450 }), /empty answer/);
  assert.equal(f.seen[0].body.reasoning_effort, 'low');
  assert.equal(f.seen[0].body.max_tokens, 2950);
  f.server.close();
});

test('error messages show the real reason, not raw code', () => {
  const { friendlyError } = require('../src/main/claude');
  const m = friendlyError(new Error('Gemini error 400: { "error": { "code": 400, "message": "Request contains an invalid argument.", "status": "INVALID_ARGUMENT" } }'));
  assert.match(m, /Gemini couldn't handle that request/);
  assert.doesNotMatch(m, /[{}]/);
});

test('a screenshot is read into text by the first AI with a key (fake Gemini)', async () => {
  const http = require('http');
  let body = null;
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { body = { url: req.url, json: JSON.parse(b) }; res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Summer EE Intern\nCAD experience' }] } }] })); });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  const { readImage } = require('../src/main/providers');
  const r = await readImage({ keys: { gemini: 'k' }, bytes: new Uint8Array([137, 80, 78, 71]), mime: 'image/png' });
  assert.equal(r.text, 'Summer EE Intern\nCAD experience');
  assert.match(body.url, /:generateContent$/);
  assert.equal(body.json.contents[0].parts[0].inline_data.mime_type, 'image/png');
  await assert.rejects(readImage({ keys: {}, bytes: new Uint8Array([1]), mime: 'image/png' }), /needs a Claude, Gemini or ChatGPT key/);
  delete process.env.GEMINI_BASE_URL; server.close();
});

test('every model has a price, so the money tracker never shows $0 by mistake (free ones stay free)', () => {
  const { priceOf, cost } = require('../src/main/providers');
  assert.deepEqual(priceOf('gemini-3.8-flash'), [0.30, 2.50]);
  assert.deepEqual(priceOf('gemini-3-flash-lite-preview'), [0.10, 0.40]);
  assert.deepEqual(priceOf('gemini-3-pro'), [1.25, 10]);
  assert.deepEqual(priceOf('claude-sonnet-6'), priceOf('claude-sonnet-5-5'));
  assert.deepEqual(priceOf('openai/gpt-oss-120b'), [0, 0]); // Groq, free
  assert.deepEqual(priceOf('codex'), [0, 0]);
  assert.ok(cost('gemini-3.8-flash', 1000, 100) > 0);
});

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

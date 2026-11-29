const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { WebSocketServer } = require('ws');
const { DeepgramStream, cleanKeyterms } = require('../src/main/deepgram');

// A local stand-in for Deepgram. onUpgrade decides how to answer each connection.
async function fakeDeepgram(onUpgrade) {
  const server = http.createServer(); const wss = new WebSocketServer({ noServer: true });
  const seen = [];
  server.on('upgrade', (req, socket, head) => {
    seen.push(req.url);
    const answer = onUpgrade(req, seen.length);
    if (answer) { socket.end(`HTTP/1.1 ${answer}\r\nContent-Length: 0\r\n\r\n`); return; }
    wss.handleUpgrade(req, socket, head, (ws) => ws.on('message', () => {}));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `ws://127.0.0.1:${server.address().port}/v1/listen`, seen, close: () => { wss.close(); server.close(); } };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a rejected Deepgram key stops instead of reconnecting every second', async () => {
  const d = await fakeDeepgram(() => '401 Unauthorized');
  const statuses = [];
  const s = new DeepgramStream({ apiKey: 'bad', speaker: 'me', url: d.url, onSegment: () => {}, onStatus: (_sp, st) => statuses.push(st) });
  await wait(2500); s.close(); d.close();
  assert.equal(d.seen.length, 1);
  assert.ok(statuses.some((st) => /rejected the key/.test(st)));
});

test('if Deepgram refuses the special words, it reconnects without them', async () => {
  const d = await fakeDeepgram((req) => (/keyterm=/.test(req.url) ? '400 Bad Request' : null));
  const statuses = [];
  const s = new DeepgramStream({ apiKey: 'k', speaker: 'them', url: d.url, keyterms: ['Halbach array', 'Ansys'], onSegment: () => {}, onStatus: (_sp, st) => statuses.push(st) });
  await wait(1200); s.close(); d.close();
  assert.equal(d.seen.length, 2);
  assert.ok(!/keyterm=/.test(d.seen[1]));
  assert.ok(statuses.includes('connected'));
  assert.ok(!statuses.some((st) => /^error/.test(st)));
});

test('ending a call while it is still connecting shows no error (her 0.5.2 message)', async () => {
  const d = await fakeDeepgram(() => null);
  const statuses = [];
  const s = new DeepgramStream({ apiKey: 'k', speaker: 'them', url: d.url, onSegment: () => {}, onStatus: (_sp, st) => statuses.push(st) });
  s.close(); // right away, before the connection opens
  await wait(1200); d.close();
  assert.ok(!statuses.some((st) => /^error|reconnecting/.test(st)), statuses.join(' | '));
});

test('special words are cleaned before sending', () => {
  assert.deepEqual(cleanKeyterms(['Halbach array', 'Ansys', 'a', '"PID loop"', 'x'.repeat(60), 'Ansys']), ['Halbach array', 'Ansys', 'PID loop']);
});

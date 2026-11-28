const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

test('a rejected Deepgram key stops instead of reconnecting every second', async () => {
  let tries = 0;
  const server = http.createServer();
  // Answer every WebSocket upgrade with 401, like Deepgram does for a bad key.
  server.on('upgrade', (_req, socket) => { tries++; socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  // Send the stream to this local server instead of Deepgram.
  const RealWS = require('ws');
  class LocalWS extends RealWS { constructor(url, opts) { super(url.replace('wss://api.deepgram.com', `ws://127.0.0.1:${port}`), opts); } }
  require.cache[require.resolve('ws')].exports = LocalWS;
  delete require.cache[require.resolve('../src/main/deepgram')];
  const { DeepgramStream } = require('../src/main/deepgram');

  const statuses = [];
  const s = new DeepgramStream({ apiKey: 'bad', speaker: 'me', onSegment: () => {}, onStatus: (_sp, st) => statuses.push(st) });
  await new Promise((r) => setTimeout(r, 2500));
  s.close();
  require.cache[require.resolve('ws')].exports = RealWS;
  server.close();

  assert.equal(tries, 1);
  assert.ok(statuses.some((st) => /rejected the key/.test(st)));
});

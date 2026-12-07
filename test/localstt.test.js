// Free speech-to-text runs in its own helper process, so the app (and the mouse over the captions) never freezes
// while the model loads or listens. This checks the helper's messages with a stand-in engine.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

test('the speech helper opens streams, passes audio and words, and reports a failed start', () => {
  const lib = path.join(__dirname, '../src/main/localstt.js');
  const host = path.join(__dirname, '../src/main/localstt-host.js');
  const real = require(lib);
  const got = []; let handler = null;
  class FakeEngine {
    constructor({ root, speaker, onSegment }) { if (root === 'missing') throw new Error('no model'); this.speaker = speaker; this.onSegment = onSegment; }
    write(pcm) { this.onSegment({ speaker: this.speaker, text: `got ${pcm.length} bytes`, interim: true }); }
  }
  require.cache[require.resolve(lib)].exports = { ...real, Engine: FakeEngine, getRecognizer: () => {} };
  process.parentPort = { on: (_ev, fn) => { handler = fn; }, postMessage: (m) => got.push(m) };
  try {
    delete require.cache[require.resolve(host)];
    require(host);
    const send = (data) => handler({ data });
    send({ type: 'open', id: 1, root: 'models', speaker: 'me' });
    const pcm = Buffer.alloc(3200);
    send({ type: 'write', id: 1, pcm: new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) });
    send({ type: 'close', id: 1 });
    send({ type: 'write', id: 1, pcm: new Uint8Array(10) }); // after close: ignored
    send({ type: 'open', id: 2, root: 'missing', speaker: 'them' });
    assert.deepEqual(got[0], { type: 'status', id: 1, status: 'connected (on this laptop)' });
    assert.deepEqual(got[1], { type: 'segment', id: 1, seg: { speaker: 'me', text: 'got 3200 bytes', interim: true } });
    assert.equal(got.length, 3);
    assert.equal(got[2].id, 2); assert.match(got[2].status, /^error: .*no model/);
  } finally {
    delete process.parentPort; require.cache[require.resolve(lib)].exports = real; delete require.cache[require.resolve(host)];
  }
});

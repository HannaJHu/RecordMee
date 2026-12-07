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

test('in the installed app the speech helper runs from the unpacked copy, not from inside app.asar', () => {
  const { hostScript } = require('../src/main/localstt');
  const win = 'C:\\Users\\h\\AppData\\Local\\Programs\\RecordMee\\resources\\app.asar\\src\\main';
  const got = hostScript(win, () => true);
  assert.match(got, /app\.asar\.unpacked[\\/]src[\\/]main[\\/]localstt-host\.js$/);
  // Windows joins paths with \, Linux with /: accept either.
  assert.match(hostScript('/opt/RecordMee/resources/app.asar/src/main', () => true), /[\\/]resources[\\/]app\.asar\.unpacked[\\/]src[\\/]main[\\/]localstt-host\.js$/);
  assert.match(hostScript('/opt/RecordMee/resources/app.asar/src/main', () => false), /[\\/]app\.asar[\\/]src[\\/]main[\\/]localstt-host\.js$/); // not unpacked: use the archive path
  assert.equal(hostScript('/home/me/RecordMee/src/main', () => true), require('path').join('/home/me/RecordMee/src/main', 'localstt-host.js')); // running from source
  const pkg = require('../package.json');
  for (const f of ['src/main/localstt.js', 'src/main/localstt-host.js']) assert.ok(pkg.build.asarUnpack.includes(f), `${f} must be unpacked`);
});

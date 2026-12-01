const test = require('node:test');
const assert = require('node:assert');
const { EchoGate } = require('../src/renderer/echo');

// Simulates 100 ms chunks. "them" is a YouTube video; the mic hears it at about 30% loudness.
test('laptop speakers: the video in your mic is not counted as you, and the You meter stays flat', () => {
  const g = new EchoGate(); let t = 0; let countedAsYou = 0; let meterSum = 0;
  for (let i = 0; i < 100; i++) {
    t += 100; const them = 0.1 + 0.05 * Math.sin(i);
    g.them(them, t);
    const r = g.me(them * 0.3, t);
    if (r.you) countedAsYou++; meterSum += r.level;
  }
  assert.equal(countedAsYou, 0);
  assert.equal(meterSum, 0);
});

test('you talking over the video still counts as you', () => {
  const g = new EchoGate(); let t = 0;
  for (let i = 0; i < 50; i++) { t += 100; g.them(0.1, t); g.me(0.03, t); } // learn the echo
  t += 100; g.them(0.1, t);
  assert.equal(g.me(0.25, t).you, true);
});

test('when nothing is playing, all mic audio is sent (quiet speech too), and the meter ignores room noise', () => {
  const g = new EchoGate();
  assert.equal(g.me(0.1, 5000).you, true);
  assert.deepEqual(g.me(0.003, 5000), { you: true, level: 0 }); // a quiet laptop mic still reaches speech-to-text
});

test('echo that trails right after the video stops is still filtered', () => {
  const g = new EchoGate(); g.them(0.1, 1000);
  assert.equal(g.me(0.03, 1500).you, false);
  assert.equal(g.me(0.03, 2000).you, true); // 1 second later it's really you
});

test('the filter can be turned off (headphones)', () => {
  const g = new EchoGate(); g.enabled = false; g.them(0.1, 1000);
  assert.equal(g.me(0.03, 1050).you, true);
});

test('silence saver: pauses after 8 s of quiet, sends the last 2 s first when sound comes back', () => {
  const { SilenceGate } = require('../src/main/deepgram');
  const chunk = (amp) => { const b = Buffer.alloc(3200); for (let i = 0; i < 1600; i++) b.writeInt16LE(Math.round(Math.sin(i / 5) * amp * 32767), i * 2); return b; };
  const g = new SilenceGate(); let t = 0; let sent = 0;
  for (let i = 0; i < 80; i++) { t += 100; sent += g.push(chunk(0), t).length; } // 8 s of silence: still sent
  assert.equal(sent, 80);
  for (let i = 0; i < 100; i++) { t += 100; sent += g.push(chunk(0), t).length; } // 10 more seconds: paused
  assert.ok(sent < 85, `sent ${sent}`);
  const back = g.push(chunk(0.01), t + 100); // a soft voice (about -40 dB)
  assert.equal(back.length, 21); // 2 s saved + this chunk
  assert.ok(g.skipped > 7, `skipped ${g.skipped}`);
});

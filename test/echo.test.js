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

// ---------- 0.8.9: the shape check (envelope correlation between their sound and your mic) ----------
// Synthetic speech-like loudness: syllables of 80 to 250 ms with short gaps, in 10 ms steps.
function speech(seed, steps, level) {
  let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const out = []; let i = 0;
  while (out.length < steps) {
    const on = 8 + Math.floor(rnd() * 17); const amp = level * (0.5 + rnd());
    for (i = 0; i < on; i++) out.push(amp * Math.sin((Math.PI * (i + 0.5)) / on));
    const off = 2 + Math.floor(rnd() * 12); for (i = 0; i < off; i++) out.push(level * 0.02);
  }
  return out.slice(0, steps);
}
const rmsOf = (env) => Math.sqrt(env.reduce((s, v) => s + v * v, 0) / env.length);
// Feeds 100 ms chunks. echo: their sound in the mic (gain, delay in 10 ms steps). voice: her own loudness (or null).
// Each chunk is labeled: full = her voice louder than the echo in 8 of 10 steps; none = no voice at all.
function simulate(gate, { steps = 3000, gain = 0.35, lag = 12, voice = null, seed = 7, noise = 0.002 }) {
  const them = speech(seed, steps + 50, 0.12);
  const res = [];
  for (let c = 0; c * 10 < steps; c++) {
    const t = (c + 1) * 100 + 5000;
    const te = them.slice(c * 10 + 50, c * 10 + 60);
    gate.them(rmsOf(te), t, te);
    const me = []; let full = 0; let none = 0;
    for (let i = 0; i < 10; i++) {
      const k = c * 10 + i + 50;
      const e = gain * them[k - lag]; const v = voice ? voice[k] : 0;
      me.push(Math.sqrt(e * e + v * v + noise * noise)); if (v > e) full++; if (v < 0.003) none++;
    }
    const r = gate.me(rmsOf(me), t, me);
    res.push({ you: r.you, full: full >= 8, none: none === 10, playing: rmsOf(te) > 0.01 });
  }
  return res.slice(20); // after the first 2 s
}
const share = (list) => list.filter((x) => x.you).length / list.length;
const oldGate = () => { const { EchoGate } = require('../src/renderer/echo'); const g = new EchoGate(); g.minLag = 0; g.maxLag = -1; return g; }; // shape check off

test('shape check: their voice coming back through the speakers is dropped (0 to 300 ms late)', () => {
  const { EchoGate } = require('../src/renderer/echo');
  for (const [gain, lag] of [[0.35, 12], [0.6, 3], [0.9, 25], [0.2, 0], [0.35, 29]]) {
    const leaked = share(simulate(new EchoGate(), { gain, lag }));
    assert.ok(leaked <= 0.05, `gain ${gain}, lag ${lag * 10} ms: ${Math.round(leaked * 100)}% of echo counted as you`);
  }
});

test('shape check: her voice over theirs is kept far more often than before, and echo still is not', () => {
  const { EchoGate } = require('../src/renderer/echo');
  for (const level of [0.03, 0.045, 0.06, 0.09]) { // the echo is about 0.04 loud
    // She talks for 3 s, then is quiet for 4 s, while they keep talking.
    const voice = speech(99, 3100, level).map((v, i) => ((Math.floor(i / 100) % 7) < 3 && i > 400 ? v : 0));
    const n = simulate(new EchoGate(), { voice }); const o = simulate(oldGate(), { voice });
    const hers = (r) => share(r.filter((x) => x.full && x.playing)); const echo = (r) => share(r.filter((x) => x.none && x.playing));
    assert.ok(hers(n) >= 0.6, `level ${level}: new keeps ${Math.round(hers(n) * 100)}%`);
    assert.ok(hers(n) >= hers(o) + 0.3, `level ${level}: new ${Math.round(hers(n) * 100)}% vs old ${Math.round(hers(o) * 100)}%`);
    assert.ok(echo(n) <= 0.05, `level ${level}: echo-only chunks counted as you ${Math.round(echo(n) * 100)}%`);
  }
});

test('envelope: ten 10 ms loudness steps per 100 ms chunk', () => {
  const { envelope } = require('../src/renderer/echo');
  const a = new Int16Array(1600); for (let i = 800; i < 1600; i++) a[i] = 16384;
  const env = envelope(a);
  assert.equal(env.length, 10); assert.equal(env[0], 0); assert.ok(Math.abs(env[9] - 0.5) < 0.01);
});

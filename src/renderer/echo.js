// Echo filter for laptop speakers.
// Your mic hears the other person's voice (or a YouTube video) coming out of your speakers.
// The app also gets that same sound directly from the computer ("them"). So when "them" is playing,
// it checks whether your mic is just that sound coming back, and only counts your mic as YOU when it is not.
//
// Two checks:
// 1. Shape (0.8.9). The loudness of the echo in your mic rises and falls exactly like their sound, a little later
//    (0 to 300 ms: the speakers, the room, the sound card). The filter finds that delay and how loud the echo is,
//    then predicts the echo in each moment. Mic sound well above the predicted echo is you, even when you talk
//    over them at a normal volume. Mic sound that only follows their sound is echo.
// 2. Loudness (the old check, used until the shape is learned, or when their sound is too steady to learn from):
//    it learns how loud the echo usually is, and counts the mic as you only when it is clearly louder.
// Everything that is not you is sent as silence and the You meter stays flat.
(function (root) {
  const FRAME = 10; // ms per loudness step (the capture sends 10 of these per 100 ms chunk)

  // How alike two loudness curves are (-1 to 1), and the echo gain that best turns `t` into `m`.
  function fit(m, t) {
    const n = m.length; if (n < 8) return null;
    let sm = 0; let st = 0; for (let i = 0; i < n; i++) { sm += m[i]; st += t[i]; }
    sm /= n; st /= n;
    let mm = 0; let tt = 0; let mt = 0; let t2 = 0; let m1 = 0;
    for (let i = 0; i < n; i++) { const a = m[i] - sm; const b = t[i] - st; mm += a * a; tt += b * b; mt += a * b; t2 += t[i] * t[i]; m1 += m[i] * t[i]; }
    if (tt < 1e-8 || mm < 1e-10) return null; // too steady to learn a shape from
    return { r: mt / Math.sqrt(mm * tt), gain: t2 > 0 ? m1 / t2 : 0 };
  }

  class EchoGate {
    constructor({ holdMs = 700, floor = 0.008, minLagMs = -50, maxLagMs = 300, windowMs = 500 } = {}) {
      this.holdMs = holdMs;   // echo can trail a little after their sound stops
      this.floor = floor;     // quieter than this is just room noise
      this.themAt = -1e9; this.themLevel = 0;
      this.echoGain = 0.5;    // learned (loudness check): echo loudness in your mic / their loudness. Starts careful.
      this.enabled = true;
      this.minLag = Math.round(minLagMs / FRAME); this.maxLag = Math.round(maxLagMs / FRAME); this.win = Math.round(windowMs / FRAME);
      this.themF = new Map(); this.micF = new Map(); // loudness per 10 ms step, keyed by step number
      this.model = null;      // learned (shape check): { lag (steps), gain, at }
      this.lastThemAt = null; this.lastMeAt = null;
    }

    // Loudness steps for one chunk that ends at `now`. env: 10 ms loudness values, oldest first.
    // Without env (older callers), the chunk's loudness fills every step since the last chunk.
    store(map, rms, now, env, lastKey) {
      const end = Math.round(now / FRAME);
      let vals = env && env.length ? env : null;
      if (!vals) { const last = this[lastKey]; const n = Math.max(1, Math.min(10, last === null ? 10 : Math.round((now - last) / FRAME))); vals = new Array(n).fill(rms); }
      for (let i = 0; i < vals.length; i++) map.set(end - (vals.length - 1 - i), vals[i]);
      this[lastKey] = now;
      const old = end - (this.win + this.maxLag + 40);
      for (const k of map.keys()) { if (k < old) map.delete(k); else break; }
      return { end, n: vals.length };
    }

    // Call for every chunk of "them" audio (rms is the loudness, 0 to 1; env is optional, see store()).
    them(rms, now, env) {
      if (rms > 0.01) { this.themAt = now; this.themLevel = Math.max(rms, this.themLevel * 0.9); }
      this.store(this.themF, rms, now, env, 'lastThemAt');
    }

    // The shape check: learns the echo's delay and loudness when the mic clearly follows their sound.
    learn(end) {
      const m = []; for (let k = end - this.win + 1; k <= end; k++) m.push(this.micF.has(k) ? this.micF.get(k) : null);
      if (m.filter((x) => x !== null).length < this.win * 0.8) return null;
      // Every delay must be testable (their sound from 300 ms before the window), or a wrong short delay could win.
      if (!this.themF.has(end - this.win + 1 - this.maxLag) && this.maxLag >= this.minLag) return null;
      let best = null;
      for (let L = this.minLag; L <= this.maxLag; L++) {
        const a = []; const b = [];
        for (let i = 0; i < m.length; i++) { const t = this.themF.get(end - this.win + 1 + i - L); if (m[i] !== null && t !== undefined) { a.push(m[i]); b.push(t); } }
        if (a.length < this.win * 0.8) continue;
        const f = fit(a, b); if (f && (!best || f.r > best.r)) best = { ...f, lag: L, a, b };
      }
      if (best) {
        // The echo gain from the loud moments of their sound, low side: your voice only ever adds to the mic,
        // so the lower ratios are the echo alone.
        const top = Math.max(...best.b); const ratios = [];
        for (let i = 0; i < best.a.length; i++) if (best.b[i] > top * 0.3) ratios.push(best.a[i] / best.b[i]);
        ratios.sort((x, y) => x - y);
        if (ratios.length >= 5) best.gain = ratios[Math.floor(ratios.length * 0.3)];
      }
      if (best && best.r >= 0.88 && best.gain > 0) {
        const prev = this.model;
        this.model = prev && Math.abs(prev.lag - best.lag) <= 2
          ? { lag: best.lag, gain: prev.gain * 0.7 + Math.min(best.gain, prev.gain * 1.2) * 0.3, at: end } // grows slowly: your voice only adds
          : { lag: best.lag, gain: best.gain, at: end };
      }
      return best;
    }

    // Call for every chunk of mic audio. Returns { you: true/false, level } where level is what the meter shows.
    me(rms, now, env) {
      const { end, n } = this.store(this.micF, rms, now, env, 'lastMeAt');
      const themActive = now - this.themAt < this.holdMs;
      // Nothing playing (or filter off): always send the mic. Quiet sound only keeps the meter flat.
      if (!this.enabled || !themActive) return { you: true, level: rms < this.floor ? 0 : rms };
      if (rms < this.floor) return { you: false, level: 0 };
      const ratio = rms / Math.max(this.themLevel, 1e-4);
      const loudYou = ratio > Math.max(this.echoGain * 3, 0.35); // the loudness check
      // Learn the echo's shape only while you are quiet (your voice in the window would make the echo look louder).
      if (!this.model || this.youRun === 0) this.learn(end);
      // The shape check, when it knows the echo (learned in the last 20 s) and has their sound for this chunk.
      const md = this.model && end - this.model.at < 2000 ? this.model : null;
      let shapeYou = null;
      if (md) {
        let micE = 0; let extra = 0; let have = 0;
        for (let k = end - n + 1; k <= end; k++) {
          const mv = this.micF.get(k); if (mv === undefined || !this.themF.has(k - md.lag)) continue;
          // Their loudest moment within 20 ms of the delay: the delay is only known to about 10 to 20 ms.
          let tv = 0; for (let d = -2; d <= 2; d++) tv = Math.max(tv, this.themF.get(k - md.lag + d) || 0);
          have++;
          const e = md.gain * tv * 1.2; // the predicted echo, with some room for error
          micE += mv * mv; extra += Math.max(0, mv * mv - e * e);
        }
        if (have >= n * 0.6 && micE > 0) shapeYou = extra / micE > 0.35; // over a third of the sound is not the echo: you
      }
      const you = shapeYou === null ? loudYou : shapeYou;
      this.youRun = you ? 6 : Math.max(0, (this.youRun || 0) - 1); // about half a second after you stop
      // Learn the echo level (loudness check) only from chunks that look like echo, slowly.
      if (!you) this.echoGain = Math.min(2, Math.max(0.02, this.echoGain * 0.95 + ratio * 0.05));
      return you ? { you: true, level: rms } : { you: false, level: 0 };
    }
  }

  // 10 ms loudness steps of a chunk of 16-bit samples at 16 kHz (for EchoGate's env).
  function envelope(samples, step = 160) {
    const out = [];
    for (let i = 0; i + step <= samples.length; i += step) {
      let s = 0; for (let j = i; j < i + step; j += 2) s += samples[j] * samples[j];
      out.push(Math.sqrt(s / (step / 2)) / 32768);
    }
    return out;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { EchoGate, envelope };
  else { root.EchoGate = EchoGate; root.echoEnvelope = envelope; }
})(typeof window !== 'undefined' ? window : globalThis);

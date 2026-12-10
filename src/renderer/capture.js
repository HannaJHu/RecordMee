// Captures the mic ("me") and system audio ("them"), turns them into 16 kHz 16-bit PCM,
// and sends small chunks (about 100 ms) to the main process.
//
// Fast start:
// - warm() runs once when the app opens: it makes the audio engine and loads the converter (the worklet),
//   then pauses it. It never turns on the mic.
// - start() asks for the mic and for their audio at the same time. It says "listening" as soon as the mic works;
//   their audio joins a moment later. The speech service connects in the main process meanwhile, and keeps the
//   sound until it is ready, so nothing is lost.
// Timings of each step go to perf.log (numbers only).
const WORKLET = `
class Pcm extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(1600); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.buffer.slice(0)); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('pcm', Pcm);`;

// The mic: the Windows default device (no deviceId, so no extra device lookup), one channel (speech is mono; this
// skips a stereo open and downmix), and Chromium's own clean-up kept on for quality. No sampleRate: forcing one can make
// Windows reopen the device at a rate it doesn't run at. Opening a mic on Windows can still take 1 to 2 s (the audio
// stack, and Bluetooth headsets switching to their call mode), so Start call opens it early (see open()).
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: { ideal: 1 } } };
// The browser insists on a video track for system audio, so ask for the smallest, slowest one and stop it at once:
// copying a big screen 30 times a second slows the laptop and can make the mouse stutter.
const SYS = { video: { width: { max: 320 }, height: { max: 180 }, frameRate: { max: 1 } }, audio: true };

let micOpens = 0; // how many times the mic was opened since the app started (for perf.log)

const Capture = {
  ctx: null, ready: null, streams: [], nodes: [], run: 0, pending: null,

  // Make the audio engine and load the converter ahead of time (no mic). Safe to call many times.
  warm() {
    if (this.ctx?.state === 'closed') { this.ready = null; this.ctx = null; } // make a new one if it was closed
    if (this.ready) return this.ready;
    const t0 = performance.now();
    this.ready = (async () => {
      const ctx = new AudioContext({ sampleRate: 16000 });
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      try { await ctx.suspend(); } catch { /* fine */ }
      this.ctx = ctx;
      // Asking for the device list once wakes Windows' audio service up, so the first mic request is quicker.
      try { await navigator.mediaDevices.enumerateDevices(); } catch { /* fine */ }
      window.rm?.perf?.('audio.warm', { ms: performance.now() - t0, at: Date.now() });
      return ctx;
    })().catch((e) => { this.ready = null; throw e; });
    return this.ready;
  },

  // Step 1: ask Windows for the mic (and, for a call, their audio) right away, but send nothing anywhere yet.
  // Start call does this the moment it is clicked, so the slow first mic open happens while she reads the
  // "Before you start" check. start() then uses these streams; stop() (Cancel) turns them off.
  open({ micOnly = false, label = micOnly ? 'mic' : 'call' } = {}) {
    if (this.streams.length || this.pending) this.stop(); // never leave an old mic running
    const run = ++this.run; // a Stop (or a newer Start) while this one is still starting cancels it
    const t0 = performance.now(); const steps = {};
    const mark = (k) => { steps[k] = performance.now() - t0; };
    // All at the same time: audio engine, mic, and (for a call) their audio.
    const ctxP = this.warm().then((c) => { mark('engine'); return c; });
    ctxP.catch(() => {}); // handled where it is awaited; never an unhandled rejection after Cancel
    const n = ++micOpens;
    const micP = navigator.mediaDevices.getUserMedia(MIC).then((s) => {
      mark('mic');
      // The first mic open after the app starts is the slow one on Windows; later ones show if it stays slow.
      window.rm?.perf?.('mic.open', { ms: steps.mic, n, first: n === 1, label, at: Date.now() });
      return s;
    });
    const sysP = micOnly ? null : navigator.mediaDevices.getDisplayMedia(SYS).then((s) => { mark('system'); return s; });
    micP.catch(() => {}); sysP?.catch(() => {}); // handled in start(); never an unhandled rejection
    this.pending = { run, t0, steps, mark, ctxP, micP, sysP, micOnly, label };
    return this.pending;
  },

  // micOnly: for recording a sample answer (no system audio needed).
  // onMic(): called the moment the mic is capturing. onWarn(text): their audio could not be captured.
  // Resolves true when the mic is listening, false when a Stop came first.
  // Uses the streams from open() when it was called just before (Start call); otherwise opens them now.
  async start(onLevel, { micOnly = false, onWarn, label = micOnly ? 'mic' : 'call' } = {}) {
    const early = this.pending && this.pending.micOnly === micOnly && this.pending.run === this.run;
    const p = early ? this.pending : this.open({ micOnly, label });
    this.pending = null;
    const { run, steps, mark, ctxP, micP, sysP } = p;
    if (early) mark('confirm'); // how long she spent on the Before you start check (the mic was opening meanwhile)
    const stale = (...got) => { if (run === this.run) return false; got.forEach((st) => st && st.getTracks().forEach((t) => t.stop())); return true; };

    let mic;
    try { [, mic] = await Promise.all([ctxP, micP]); }
    catch (e) { sysP?.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {}); window.rm?.perf?.(`${label}.fail`, { ...steps, step: 'mic', at: Date.now() }); throw e; }
    if (stale(mic)) { sysP?.then((s) => stale(s)).catch(() => {}); return false; }
    this.gate = new EchoGate(); this.gate.enabled = this.echoFilter;
    try { await this.ctx.resume(); } catch { /* resumes on first sound */ }
    if (stale(mic)) { sysP?.then((s) => stale(s)).catch(() => {}); return false; } // stopped while starting
    this.streams = [mic];
    this.attach(mic, 'me', onLevel, () => { mark('firstSound'); });
    mark('live');
    if (micOnly) { this.report(label, steps); return true; }

    // Their audio joins when it is ready. If it fails, the mic keeps working and you get a warning.
    sysP.then((sys) => {
      sys.getVideoTracks().forEach((t) => t.stop());
      if (stale(sys)) return;
      if (!sys.getAudioTracks().length) { sys.getTracks().forEach((t) => t.stop()); throw new Error('No system audio. Windows 10 or newer is needed.'); }
      this.streams.push(sys);
      this.attach(new MediaStream(sys.getAudioTracks()), 'them', onLevel);
    }).catch((e) => {
      if (run !== this.run) return;
      steps.systemFailed = true;
      onWarn?.(`Can't hear their side of the call (${e.message || 'no system audio'}). Your mic still works.`);
    }).finally(() => this.report(label, steps));
    return true;
  },

  // One perf line per start, a few seconds in (so the first-sound time is in it).
  report(label, steps) {
    const at = Date.now(); // stamped now, though it is sent a moment later
    setTimeout(() => window.rm?.perf?.(`${label}.start`, { ...steps, at }), 1500);
  },

  // Echo filter (see echo.js). On laptop speakers, your mic also hears their sound.
  // That echo is sent as silence and does not move the You meter.
  gate: null, // the echo filter (echo.js), made when a capture starts
  set echoFilter(on) { this._echo = on; if (this.gate) this.gate.enabled = on; },
  get echoFilter() { return this._echo !== false; },

  attach(stream, speaker, onLevel, onFirst) {
    const src = this.ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(this.ctx, 'pcm');
    let first = Boolean(!onFirst);
    node.port.onmessage = (e) => {
      if (!first) { first = true; onFirst(); }
      const a = new Int16Array(e.data); let sum = 0;
      for (let i = 0; i < a.length; i += 4) sum += a[i] * a[i];
      const rms = Math.sqrt(sum / (a.length / 4)) / 32768;
      const now = performance.now(); let out = e.data; let level = rms;
      // 10 ms loudness steps, so the echo filter can match the shape of their sound in your mic (echo.js)
      const env = typeof window.echoEnvelope === 'function' ? window.echoEnvelope(a) : undefined;
      if (speaker === 'them') this.gate.them(rms, now, env);
      else {
        const g = this.gate.me(rms, now, env);
        level = g.level;
        if (!g.you) out = new ArrayBuffer(e.data.byteLength); // send silence: this is their sound coming back through your mic
      }
      window.rm.audio(speaker, out);
      onLevel?.(speaker, Math.min(1, level * 4)); // the meter shows only what counts as you
    };
    src.connect(node);
    this.nodes.push(src, node);
  },

  // Turns the mic off. The audio engine stays loaded (paused) so the next Start is quick.
  stop() {
    this.run++; // cancels a start that is still waiting for the mic
    const p = this.pending; this.pending = null; // opened early (Start call) but never started: turn those off too
    if (p) [p.micP, p.sysP].forEach((x) => x?.then((st) => st.getTracks().forEach((t) => t.stop())).catch(() => {}));
    this.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.streams = [];
    for (const n of this.nodes) { try { n.disconnect(); } catch { /* gone */ } if (n.port) n.port.onmessage = null; }
    this.nodes = [];
    try { this.ctx?.suspend(); } catch { /* fine */ }
  },
};
window.Capture = Capture;

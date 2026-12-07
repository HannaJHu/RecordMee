// Captures the mic ("me") and system audio ("them"), turns them into 16 kHz 16-bit PCM,
// and sends small chunks (about 100 ms) to the main process.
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

const Capture = {
  ctx: null, streams: [], levels: { me: 0, them: 0 },

  // micOnly: for recording a sample answer (no system audio needed).
  // Resolves true when listening, false when a Stop came first.
  async start(onLevel, { micOnly = false } = {}) {
    if (this.ctx) this.stop(); // never leave an old mic or audio context running
    const run = ++this.run; // a Stop (or a newer Start) while this one is still starting cancels it
    const ctx = new AudioContext({ sampleRate: 16000 }); this.ctx = ctx;
    this.gate = new EchoGate(); this.gate.enabled = this.echoFilter;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const stale = (...got) => { if (run === this.run) return false; got.forEach((st) => st.getTracks().forEach((t) => t.stop())); return true; };
    if (stale()) return false;

    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (stale(mic)) return false;
    this.streams = [mic]; // so stop() turns the mic off even if system audio fails below
    if (micOnly) { this.attach(mic, 'me', onLevel); return true; }
    // The main process answers this request with system "loopback" audio, so no picker shows.
    // Only the sound is used. The browser insists on a video track too, so ask for the smallest, slowest one
    // and stop it at once: copying a big screen 30 times a second slows the laptop and can make the mouse stutter.
    const sys = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 320 }, height: { max: 180 }, frameRate: { max: 1 } }, audio: true });
    sys.getVideoTracks().forEach((t) => t.stop());
    if (stale(sys)) return false;
    if (!sys.getAudioTracks().length) { sys.getTracks().forEach((t) => t.stop()); throw new Error('No system audio. Windows 10 or newer is needed.'); }

    this.streams = [mic, sys];
    this.attach(mic, 'me', onLevel);
    this.attach(new MediaStream(sys.getAudioTracks()), 'them', onLevel);
    return true;
  },
  run: 0,

  // Echo filter (see echo.js). On laptop speakers, your mic also hears their sound.
  // That echo is sent as silence and does not move the You meter.
  gate: null, // the echo filter (echo.js), made when a capture starts
  set echoFilter(on) { this._echo = on; if (this.gate) this.gate.enabled = on; },
  get echoFilter() { return this._echo !== false; },

  attach(stream, speaker, onLevel) {
    const src = this.ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(this.ctx, 'pcm');
    node.port.onmessage = (e) => {
      const a = new Int16Array(e.data); let sum = 0;
      for (let i = 0; i < a.length; i += 4) sum += a[i] * a[i];
      const rms = Math.sqrt(sum / (a.length / 4)) / 32768;
      const now = performance.now(); let out = e.data; let level = rms;
      if (speaker === 'them') this.gate.them(rms, now);
      else {
        const g = this.gate.me(rms, now);
        level = g.level;
        if (!g.you) out = new ArrayBuffer(e.data.byteLength); // send silence: this is their sound coming back through your mic
      }
      window.rm.audio(speaker, out);
      onLevel?.(speaker, Math.min(1, level * 4)); // the meter shows only what counts as you
    };
    src.connect(node);
  },

  stop() {
    this.run++; // cancels a start that is still waiting for the mic
    this.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.streams = [];
    this.ctx?.close(); this.ctx = null;
  },
};
window.Capture = Capture;

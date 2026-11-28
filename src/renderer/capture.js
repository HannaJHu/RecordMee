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
  async start(onLevel, { micOnly = false } = {}) {
    if (this.ctx) this.stop(); // never leave an old mic or audio context running
    this.ctx = new AudioContext({ sampleRate: 16000 });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);

    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (micOnly) { this.streams = [mic]; this.attach(mic, 'me', onLevel); return; }
    // The main process answers this request with system "loopback" audio, so no picker shows.
    const sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    sys.getVideoTracks().forEach((t) => t.stop());
    if (!sys.getAudioTracks().length) throw new Error('No system audio. Windows 10 or newer is needed.');

    this.streams = [mic, sys];
    this.attach(mic, 'me', onLevel);
    this.attach(new MediaStream(sys.getAudioTracks()), 'them', onLevel);
  },

  attach(stream, speaker, onLevel) {
    const src = this.ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(this.ctx, 'pcm');
    node.port.onmessage = (e) => {
      window.rm.audio(speaker, e.data);
      const a = new Int16Array(e.data); let peak = 0;
      for (let i = 0; i < a.length; i += 8) peak = Math.max(peak, Math.abs(a[i]));
      onLevel?.(speaker, peak / 32768);
    };
    src.connect(node);
  },

  stop() {
    this.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.streams = [];
    this.ctx?.close(); this.ctx = null;
  },
};
window.Capture = Capture;

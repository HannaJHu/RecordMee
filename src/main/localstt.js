// Free, offline speech-to-text with sherpa-onnx (runs on your laptop, no internet, no cost).
// Same interface as DeepgramStream, so the rest of the app doesn't care which one is used.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const MODEL = {
  name: 'sherpa-onnx-streaming-zipformer-en-2023-06-26',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-en-2023-06-26.tar.bz2',
  sizeMB: 310,
  files: { // the files we keep, with their SHA-256 fingerprints
    'encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx': '5022b2eca5b19d1bc104fcf33e26bc32604b7df553cd2e1f62e31dc7b05e9c87',
    'decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx': '780c63ee94c7cfa314211172e5d09b406c0da2beab5c40ea2f54cc95670b76a5',
    'joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx': 'abd5e30f3f16fc510605c6029dba33f10e4386bd75c5bdc30cf94076864db10d',
    'tokens.txt': '49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb',
  },
};

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const modelDir = (root) => path.join(root, MODEL.name);

function modelReady(root) {
  const dir = modelDir(root);
  return Object.keys(MODEL.files).every((f) => fs.existsSync(path.join(dir, f)));
}

// Downloads the model once (about 310 MB), unpacks it with the tar tool built into Windows 10+, checks fingerprints.
async function downloadModel(root, onProgress) {
  fs.mkdirSync(root, { recursive: true });
  const archiveName = `${MODEL.name}.tar.bz2`;
  const archive = path.join(root, archiveName);
  let out = null;
  try {
    const res = await fetch(MODEL.url);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const total = Number(res.headers.get('content-length')) || MODEL.sizeMB * 1e6;
    out = fs.createWriteStream(archive); let got = 0;
    let writeError = null; out.on('error', (e) => { writeError = e; }); // e.g. disk full. Without this the app would crash.
    for await (const chunk of res.body) {
      if (writeError) throw writeError;
      got += chunk.length;
      // Wait when the disk is slower than the download, so 310 MB doesn't pile up in memory.
      if (!out.write(chunk)) await new Promise((r) => { out.once('drain', r); out.once('error', r); });
      onProgress?.({ stage: 'download', pct: Math.round((got / total) * 100) });
    }
    await new Promise((r) => { out.once('error', r); out.end(r); });
    if (writeError) throw writeError;
    onProgress?.({ stage: 'unpack', pct: 100 });
    const wanted = Object.keys(MODEL.files).map((f) => `${MODEL.name}/${f}`);
    // On Windows use the tar built into Windows, not one from Git that reads "C:" as a network address.
    // Running inside the folder with a short file name avoids drive letters altogether.
    const sysTar = process.platform === 'win32' && path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const tar = sysTar && fs.existsSync(sysTar) ? sysTar : 'tar';
    await new Promise((resolve, reject) => execFile(tar, ['-xjf', archiveName, ...wanted], { cwd: root }, (err) => (err ? reject(err) : resolve())));
    for (const [f, hash] of Object.entries(MODEL.files)) {
      const p = path.join(modelDir(root), f);
      if (!fs.existsSync(p) || sha256(p) !== hash) throw new Error(`Model file ${f} did not match its fingerprint.`);
    }
  } catch (e) {
    out?.destroy(); // close the file so Windows lets us delete it
    // Remove half-done files, so the app never thinks a broken model is ready.
    fs.rmSync(modelDir(root), { recursive: true, force: true });
    throw e;
  } finally {
    try { fs.rmSync(archive, { force: true }); } catch { /* still in use; it is replaced next time */ }
  }
  onProgress?.({ stage: 'done', pct: 100 });
}

let recognizer = null;
function getRecognizer(root) {
  if (recognizer) return recognizer;
  const sherpa = require('sherpa-onnx-node');
  const dir = modelDir(root); const f = (n) => path.join(dir, Object.keys(MODEL.files).find((k) => k.startsWith(n)));
  recognizer = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    // One thread: fast enough for two voices, and it leaves the rest of the laptop (and the call app) free.
    modelConfig: { transducer: { encoder: f('encoder'), decoder: f('decoder'), joiner: f('joiner') }, tokens: f('tokens'), numThreads: 1, provider: 'cpu', debug: 0 },
    decodingMethod: 'greedy_search',
    // End of a turn: 0.8 s of silence after speech, or 2.4 s of silence with no speech, or 20 s max.
    enableEndpoint: true, rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 0.8, rule3MinUtteranceLength: 20,
  });
  return recognizer;
}

// The model writes ALL CAPS with no punctuation. Make it readable.
const tidy = (t) => { const s = t.trim().toLowerCase().replace(/\bi\b/g, 'I'); return s ? s[0].toUpperCase() + s.slice(1) : ''; };

// The speech engine itself. It runs in its own helper process (localstt-host.js), never in the app's main process:
// loading the model takes seconds and listening uses real CPU, and a busy main process makes the whole app,
// and the mouse over the captions, stutter on Windows.
class Engine {
  constructor({ root, speaker, onSegment }) {
    Object.assign(this, { speaker, onSegment });
    this.rec = getRecognizer(root); this.stream = this.rec.createStream();
    this.last = '';
  }

  // pcm: Buffer of 16-bit samples at 16 kHz
  write(pcm) {
    const n = Math.floor(pcm.length / 2); const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = pcm.readInt16LE(i * 2) / 32768;
    this.stream.acceptWaveform({ samples: f, sampleRate: 16000 });
    while (this.rec.isReady(this.stream)) this.rec.decode(this.stream);
    const text = tidy(this.rec.getResult(this.stream).text);
    if (this.rec.isEndpoint(this.stream)) {
      if (text) this.onSegment({ speaker: this.speaker, text, isFinal: true, endOfTurn: true });
      this.rec.reset(this.stream); this.last = '';
    } else if (text !== this.last) {
      if (!this.last) this.onSegment({ speaker: this.speaker, text: '', speechStarted: true });
      this.last = text;
      this.onSegment({ speaker: this.speaker, text, isFinal: false, interim: true });
    }
  }
}

// One helper process for all local speech-to-text, started the first time it is needed and kept for the next one.
// If the helper can't start on this laptop, listening falls back to the main process (slower, but it still works).
// In the installed app the helper and the speech engine are unpacked next to app.asar (see "asarUnpack" in package.json),
// so the helper runs from real files on disk and never has to read inside the app archive.
function hostScript(dir = __dirname, exists = fs.existsSync) {
  const unpacked = dir.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
  const p = path.join(unpacked, 'localstt-host.js');
  return unpacked !== dir && exists(p) ? p : path.join(dir, 'localstt-host.js');
}
let host = null; let hostBroken = false; let nextId = 1; const live = new Map(); // id -> LocalStream
function getHost() {
  if (host) return host;
  const { utilityProcess } = require('electron');
  host = utilityProcess.fork(hostScript(), [], { serviceName: 'RecordMee speech' });
  host.on('message', (m) => {
    const s = m && live.get(m.id); if (!s) return;
    if (m.type === 'segment') s.onSegment?.(m.seg); // last words can arrive just after Stop: keep them
    else if (m.type === 'status') { s.ready = s.ready || !/^error/.test(m.status); if (/^error/.test(m.status) && !s.ready) s.fallback(m.status); else s.onStatus?.(s.speaker, m.status); }
  });
  host.on('exit', () => {
    host = null;
    for (const s of live.values()) if (!s.closed && !s.inProcess) { if (s.ready) s.onStatus?.(s.speaker, 'error: The free speech engine stopped. End the call and start again.'); else s.fallback('the helper closed'); }
    live.clear();
  });
  return host;
}

// Same interface as DeepgramStream: new LocalStream({...}), write(pcm), close(), seconds.
class LocalStream {
  constructor({ root, speaker, onSegment, onStatus }) {
    Object.assign(this, { root, speaker, onSegment, onStatus });
    this.id = nextId++; this.seconds = 0; this.closed = false; this.ready = false; this.inProcess = null;
    if (hostBroken) { this.startInProcess(); return; }
    live.set(this.id, this);
    try { getHost().postMessage({ type: 'open', id: this.id, root, speaker }); } catch (e) { this.fallback(e.message); }
  }

  startInProcess() {
    this.inProcess = new Engine({ root: this.root, speaker: this.speaker, onSegment: (seg) => { if (!this.closed) this.onSegment?.(seg); } });
    this.ready = true; this.onStatus?.(this.speaker, 'connected (on this laptop)');
  }

  // The helper failed before it was ready: listen in this process instead, and for the rest of this session.
  fallback(why) {
    if (this.inProcess || this.closed) return;
    hostBroken = true; live.delete(this.id);
    try { this.startInProcess(); } catch (e) { this.onStatus?.(this.speaker, `error: The free speech engine could not start (${e.message || why}).`); }
  }

  write(pcm) {
    if (this.closed) return;
    this.seconds += pcm.length / 32000;
    if (this.inProcess) { this.inProcess.write(pcm); return; }
    host?.postMessage({ type: 'write', id: this.id, pcm: new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (!this.inProcess) host?.postMessage({ type: 'close', id: this.id });
    setTimeout(() => live.delete(this.id), 3000); // last words can still arrive
  }
}

// Load the model ahead of time (in the helper process), so the first Start is instant.
function warm(root) { if (!hostBroken && modelReady(root)) getHost().postMessage({ type: 'warm', root }); }

module.exports = { LocalStream, Engine, warm, hostScript, getRecognizer, modelReady, downloadModel, MODEL, tidy };

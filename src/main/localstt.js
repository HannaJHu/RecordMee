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
    modelConfig: { transducer: { encoder: f('encoder'), decoder: f('decoder'), joiner: f('joiner') }, tokens: f('tokens'), numThreads: 2, provider: 'cpu', debug: 0 },
    decodingMethod: 'greedy_search',
    // End of a turn: 0.8 s of silence after speech, or 2.4 s of silence with no speech, or 20 s max.
    enableEndpoint: true, rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 0.8, rule3MinUtteranceLength: 20,
  });
  return recognizer;
}

// The model writes ALL CAPS with no punctuation. Make it readable.
const tidy = (t) => { const s = t.trim().toLowerCase().replace(/\bi\b/g, 'I'); return s ? s[0].toUpperCase() + s.slice(1) : ''; };

class LocalStream {
  constructor({ root, speaker, onSegment, onStatus }) {
    Object.assign(this, { speaker, onSegment });
    this.rec = getRecognizer(root); this.stream = this.rec.createStream();
    this.last = ''; this.seconds = 0; this.closed = false;
    onStatus?.(speaker, 'connected (on this laptop)');
  }

  // pcm: Buffer of 16-bit samples at 16 kHz
  write(pcm) {
    if (this.closed) return;
    const n = pcm.length / 2; const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = pcm.readInt16LE(i * 2) / 32768;
    this.seconds += n / 16000;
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

  close() { this.closed = true; }
}

module.exports = { LocalStream, modelReady, downloadModel, MODEL, tidy };

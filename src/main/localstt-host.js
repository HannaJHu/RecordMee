// The helper process for free, offline speech-to-text (started by localstt.js with Electron's utilityProcess).
// The model loads here and listening happens here, so the app's main process stays quick.
const { Engine, getRecognizer } = require('./localstt');

const streams = new Map(); // id -> Engine
const say = (msg) => process.parentPort.postMessage(msg);

process.parentPort.on('message', (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'open') {
      const id = m.id;
      streams.set(id, new Engine({ root: m.root, speaker: m.speaker, onSegment: (seg) => say({ type: 'segment', id, seg }) }));
      say({ type: 'status', id, status: 'connected (on this laptop)' });
    } else if (m.type === 'write') {
      const s = streams.get(m.id); if (!s) return;
      const u = m.pcm; s.write(Buffer.from(u.buffer, u.byteOffset, u.byteLength));
    } else if (m.type === 'close') streams.delete(m.id);
    else if (m.type === 'warm') getRecognizer(m.root);
  } catch (err) {
    if (m.id) say({ type: 'status', id: m.id, status: `error: The free speech engine could not start (${err.message}).` });
    streams.delete(m.id);
  }
});

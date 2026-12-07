// The helper process for your library search (started by library.js with Electron's utilityProcess).
// Reading a big Claude export, building its search index (a minute for 100,000 pieces on a laptop) and searching it
// all happen here, so the app's main process stays free for the call's audio, transcripts and the answer key.
// The index is saved to library-index.json and only loaded at the next start, unless the library changed.
const fs = require('fs');
const path = require('path');
const L = require('./libindex');

let dir = ''; // %APPDATA%\RecordMee\library
let cur = null; // { ms, p }: the index searches use now (the old one keeps working while a new one builds)
let running = false; let again = false; let lastSearch = 0; let saveTimer = null;
let quietMs = 60000; // no search for this long = not in a call: safe to save
const port = process.parentPort;
const say = (msg) => { try { port.postMessage(msg); } catch { /* the app is closing */ } };
const tick = () => new Promise((r) => setImmediate(r));

async function refresh() {
  if (running) { again = true; return; }
  running = true;
  try { do { again = false; await refreshOnce(); } while (again); } catch (e) { say({ type: 'error', message: String(e && e.message || e).slice(0, 200) }); }
  running = false;
}

async function refreshOnce() {
  const t0 = Date.now();
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8')); } catch { data = { chats: [], notes: [], folders: [], packs: [], activePack: '' }; }
  say({ type: 'catalog', catalog: L.catalogOf(data) });
  await tick(); // let waiting searches answer (from the old index) before the slow part
  if (again) return;
  const p = L.piecesOf(L.docsForPack(data)); data = null;
  if (cur && cur.p.key === p.key) { say({ type: 'ready', pieces: p.count, ms: Date.now() - t0, source: 'same' }); return; }
  const file = path.join(dir, 'library-index.json');
  let source = 'disk'; let ms = L.loadIndex(file, p);
  if (!ms) {
    source = 'build';
    say({ type: 'building', pieces: p.count });
    ms = await L.buildIndexAsync(p, { shouldStop: () => again });
    if (!ms) return; // the library changed again while building: start over with the new one
  }
  cur = { ms, p };
  say({ type: 'ready', pieces: p.count, ms: Date.now() - t0, source });
  if (source === 'build') saveWhenQuiet(file, cur);
}

// Saving a big index takes a few seconds, and searches wait meanwhile. So it waits until no search came for a minute
// (not during a call).
function saveWhenQuiet(file, which) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (cur !== which) return; // a newer index replaced it
    if (Date.now() - lastSearch < quietMs) { saveWhenQuiet(file, which); return; }
    const t0 = Date.now();
    try { L.saveIndex(file, which.p, which.ms); say({ type: 'saved', ms: Date.now() - t0 }); }
    catch (e) { say({ type: 'error', message: `Could not save the search index: ${String(e.message).slice(0, 120)}` }); }
  }, lastSearch ? Math.min(15000, Math.max(50, quietMs / 4)) : 1000); saveTimer.unref?.(); // never keeps the helper alive by itself
}

port.on('message', (e) => {
  const m = e.data || {};
  if (m.type === 'open') { dir = m.dir; if (m.quietMs >= 0) quietMs = m.quietMs; refresh(); }
  else if (m.type === 'sync') refresh();
  else if (m.type === 'search') {
    lastSearch = Date.now();
    if (!cur) { say({ type: 'result', id: m.id, hits: [], ready: false }); return; }
    const t0 = Date.now();
    let hits = []; try { hits = L.searchIndex(cur.ms, cur.p, m.query, m.opts || {}); } catch { hits = []; }
    say({ type: 'result', id: m.id, hits, ready: true, took: Date.now() - t0, pieces: cur.p.count });
  }
});

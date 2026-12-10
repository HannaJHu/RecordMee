// Your library: claude.ai chats (from the data export), Claude Code memory and CLAUDE.md files,
// and folders of notes (Google Drive, Documents). Everything stays on your laptop.
// During a call it searches the active prep pack and sends only the best-matching pieces to the AI.
// The search index is built, saved and searched in a helper process (library-host.js), never in the app's main
// process: a big Claude export (100,000 pieces) took a minute to index and froze the call while it did.
const fs = require('fs');
const path = require('path');
const os = require('os');
const L = require('./libindex');

const SMALL = 5000; // pieces: a library this small may be searched in the main process if the helper can't start
const EMPTY = () => ({ chats: [], notes: [], folders: [], packs: [], activePack: '' });

class Library {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'library.json');
    this._data = null; // read from disk the first time it is needed (a big export takes a moment to read)
    this.local = null; // { ms, p }: the in-process index (tests, or a small library when the helper can't start)
    this.helper = null; this.helperBroken = false; this.restarts = 0;
    this.pending = new Map(); this.nextId = 1;
    this.count = 0; this.ready = false; this.helperCatalog = null; this.log = () => {};
  }

  get data() { if (!this._data) this._data = this.load(); return this._data; }
  set data(v) { this._data = v; }

  load() {
    if (!fs.existsSync(this.file)) return EMPTY();
    try {
      const v = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
      return { ...EMPTY(), ...v };
    } catch {
      // Damaged file: keep a copy before anything is saved over it, so an import is never lost without a trace.
      try { fs.copyFileSync(this.file, `${this.file}.damaged-${Date.now()}`); } catch { /* ignore */ }
      return EMPTY();
    }
  }
  save() {
    // Temp file first, then swap it in: a crash in the middle of saving a big library can't leave half a file.
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data)); fs.renameSync(`${this.file}.tmp`, this.file);
    this.local = null; this.gen = (this.gen || 0) + 1;
    this.helperCatalog = null;
    this.helper?.postMessage({ type: 'sync' }); // the helper reads the new library and rebuilds its index in the background
  }

  // ---------- import the claude.ai export ----------
  // Accepts the downloaded .zip or the unzipped conversations.json.
  // Accepts what Claude sends you, however it is packed: one or more .zip files (conversations-000.zip,
  // conversations-001.zip ...), .json files, or an unzipped folder. It looks inside every JSON file it finds
  // and keeps anything that looks like chats, projects or memory. New imports add to what is already there.
  importClaudeExport(paths) {
    const list = Array.isArray(paths) ? paths : [paths];
    const found = { files: 0, json: 0, names: [] };
    const texts = [];
    const take = (name, readText) => {
      found.files++; if (found.names.length < 12) found.names.push(name);
      if (/\.json$/i.test(name)) { found.json++; try { texts.push(readText()); } catch { /* unreadable */ } }
    };
    const fromZip = (zipPath, buffer) => {
      const AdmZip = require('adm-zip');
      for (const e of new AdmZip(buffer || zipPath).getEntries()) {
        if (e.isDirectory) continue;
        if (/\.zip$/i.test(e.entryName)) { fromZip(e.entryName, e.getData()); continue; } // a zip inside the zip
        take(e.entryName, () => e.getData().toString('utf8'));
      }
    };
    const fromFolder = (dir, depth = 0) => {
      if (depth > 8) return;
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) fromFolder(p, depth + 1);
        else if (/\.zip$/i.test(ent.name)) fromZip(p);
        else take(path.relative(dir, p) || ent.name, () => fs.readFileSync(p, 'utf8'));
      }
    };
    for (const p of list) {
      if (fs.statSync(p).isDirectory()) fromFolder(p);
      else if (/\.zip$/i.test(p)) fromZip(p);
      else take(path.basename(p), () => fs.readFileSync(p, 'utf8'));
    }

    const convs = []; const projects = []; const memories = [];
    for (const t of texts) {
      let j; try { j = JSON.parse(t.replace(/^﻿/, '')); } catch { continue; }
      sortExportJson(j, convs, projects, memories);
    }
    if (!convs.length && !projects.length && !memories.length) {
      throw new Error(found.json
        ? `Looked in ${found.json} JSON files but found no chats. Files seen: ${found.names.join(', ')}`
        : `No JSON files found. Files seen: ${found.names.join(', ') || 'none'}. Pick the .zip files Claude emailed you.`);
    }

    // Add to what is already imported. Same chat twice = keep the newest copy.
    const byId = new Map(this.data.chats.map((c) => [c.uuid, c]));
    for (const c of parseConversations(convs)) byId.set(c.uuid, c);
    const chats = [...byId.values()].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const newNotes = [...parseProjects(projects), ...parseMemories(memories)];
    const keep = this.data.notes.filter((n) => !newNotes.some((x) => x.id === n.id));
    this.data.chats = chats; this.data.notes = [...keep, ...newNotes]; this.save();
    return { chats: chats.length, added: convs.length, notes: this.data.notes.filter((n) => n.source === 'claude-export').length, files: found.files };
  }

  // ---------- folders ----------
  addFolder(folder, kind = 'folder') {
    if (!this.data.folders.some((f) => f.path === folder)) this.data.folders.push({ path: folder, kind });
    this.save();
  }
  removeFolder(folder) { this.data.folders = this.data.folders.filter((f) => f.path !== folder); this.save(); }
  claudeCodeFolder() { return path.join(os.homedir(), '.claude'); }

  // ---------- prep packs ----------
  // A pack is a named list of item ids: chat:<uuid>, note:<id>, folder:<path>. Empty pack id = everything.
  savePack(pack) {
    const i = this.data.packs.findIndex((p) => p.id === pack.id);
    if (i >= 0) this.data.packs[i] = pack; else this.data.packs.push({ ...pack, id: pack.id || `pack-${Date.now()}` });
    this.save(); return this.data.packs;
  }
  deletePack(id) { this.data.packs = this.data.packs.filter((p) => p.id !== id); if (this.data.activePack === id) this.data.activePack = ''; this.save(); }
  setActive(id) { this.data.activePack = id; this.save(); }

  // Everything the user can choose from, without the full text (for the UI).
  catalog() { return L.catalogOf(this.data); }
  // The same, without reading the whole library in this process when the helper already did.
  async catalogAsync(waitMs = 8000) {
    if (this._data || !this.helper) return this.catalog();
    if (!this.helperCatalog) await new Promise((r) => { const t0 = Date.now(); const check = () => (this.helperCatalog || !this.helper || Date.now() - t0 > waitMs ? r() : setTimeout(check, 50)); check(); });
    return this.helperCatalog || this.catalog();
  }

  // ---------- search ----------
  docsForPack() { return L.docsForPack(this.data); }
  readFolder(f) { return L.readFolder(f); }

  // In-process index (tests, and the small-library fallback). Kept until something changes (save() clears it).
  build(force = false) {
    if (this.local && !force && this.local.pack === this.data.activePack) return this.local.ms;
    const p = L.piecesOf(this.docsForPack());
    this.local = { ms: L.buildIndex(p), p, pack: this.data.activePack }; this.count = p.count;
    return this.local.ms;
  }
  async buildAsync() {
    const p = L.piecesOf(this.docsForPack()); const gen = this.gen || 0; const pack = this.data.activePack;
    const ms = await L.buildIndexAsync(p);
    if ((this.gen || 0) === gen && this.data.activePack === pack) { this.local = { ms, p, pack }; this.count = p.count; }
    return p.count;
  }

  // Best-matching pieces for a question, within a character budget. In this process: only for tests and small libraries.
  search(query, opts = {}) {
    if (!String(query || '').trim()) return [];
    this.build();
    return L.searchIndex(this.local.ms, this.local.p, query, opts);
  }

  // ---------- the helper process ----------
  // fork(): starts library-host.js (Electron's utilityProcess). log(event, data): perf.log.
  // quietMs: how long without a search before a newly built index is saved (tests use a short one).
  startHelper({ fork, log, quietMs } = {}) {
    if (log) this.log = log;
    if (quietMs !== undefined) this.quietMs = quietMs;
    if (fork) this.fork = fork;
    if (this.helper || this.helperBroken || !this.fork) return;
    let h;
    try { h = this.fork(); } catch { this.helperBroken = true; this.log('library.helper', { ok: false }); return; }
    this.helper = h;
    h.on('error', () => {}); // a fatal error also ends in 'exit', which restarts it
    h.on('message', (m) => this.onHelper(m || {}));
    h.on('exit', () => {
      if (this.helper !== h) return;
      this.helper = null; this.ready = false;
      for (const [, w] of this.pending) w.done([], { ready: false });
      this.pending.clear();
      this.log('library.helper', { exited: true, restarts: this.restarts });
      if (this.stopping) return; // the app is quitting
      if (this.restarts++ < 2) setTimeout(() => { if (!this.stopping) this.startHelper(); }, 2000); else this.helperBroken = true;
    });
    h.postMessage({ type: 'open', dir: this.dir, quietMs: this.quietMs });
  }

  // App quitting: stop the helper and never start it again.
  stopHelper() { this.stopping = true; const h = this.helper; this.helper = null; try { h?.kill(); } catch { /* already gone */ } }

  onHelper(m) {
    if (m.type === 'catalog') { if (!this._data) this.helperCatalog = m.catalog; }
    else if (m.type === 'ready') { this.ready = true; this.count = m.pieces; this.log('library.ready', { ms: m.ms, pieces: m.pieces, source: m.source }); }
    else if (m.type === 'building') { this.log('library.building', { pieces: m.pieces }); }
    else if (m.type === 'saved') { this.log('library.saved', { ms: m.ms }); }
    else if (m.type === 'error') { this.log('library.error', {}); }
    else if (m.type === 'result') { const w = this.pending.get(m.id); if (w) { this.pending.delete(m.id); w.done(m.hits || [], m); } }
  }

  // A rough count of pieces without reading folders: only to decide if the in-process fallback is safe.
  smallEnough() {
    if (this.small && this.small.gen === (this.gen || 0)) return this.small.ok;
    const d = this.data; let chars = 0;
    for (const c of d.chats) chars += c.text.length;
    for (const n of d.notes) chars += n.text.length;
    const ok = d.folders.length === 0 && chars / L.CHUNK < SMALL * 0.8;
    this.small = { gen: this.gen || 0, ok };
    return ok;
  }

  // The search used by the app. Never waits longer than timeoutMs: if the index isn't ready (still loading or
  // building) or the helper is slow, it answers with no notes, and the AI answers without them.
  // live: logged as a live search (perf.log: time and number of hits only, never the text).
  searchAsync(query, opts = {}, { timeoutMs = 400, live = false } = {}) {
    if (!String(query || '').trim()) return Promise.resolve([]);
    const t0 = Date.now();
    const logIt = (hits, extra) => { if (live) this.log('library.search', { ms: Date.now() - t0, hits: hits.length, ...extra }); };
    if (!this.helper) {
      // No helper (tests), or it could not start: search here only when the library is small.
      if (!this.fork || (this.helperBroken && this.smallEnough())) {
        try { const hits = this.search(query, opts); logIt(hits, { local: true }); return Promise.resolve(hits); } catch { return Promise.resolve([]); }
      }
      logIt([], { ready: false });
      return Promise.resolve([]);
    }
    return new Promise((resolve) => {
      const id = this.nextId++;
      const timer = setTimeout(() => { this.pending.delete(id); logIt([], { timeout: true }); resolve([]); }, timeoutMs);
      this.pending.set(id, { done: (hits, m = {}) => { clearTimeout(timer); logIt(hits, { took: m.took, ready: m.ready !== false }); resolve(hits); } });
      try { this.helper.postMessage({ type: 'search', id, query: String(query).slice(0, 4000), opts }); }
      catch { this.pending.delete(id); clearTimeout(timer); resolve([]); }
    });
  }
}

// ---------- parsing helpers ----------
const isConversation = (o) => o && typeof o === 'object' && Array.isArray(o.chat_messages);
const isProject = (o) => o && typeof o === 'object' && ('prompt_template' in o || Array.isArray(o.docs)) && !isConversation(o);
const isMemory = (o) => o && typeof o === 'object' && ('conversations_memory' in o || 'project_memories' in o);

// Puts one parsed JSON file into the right pile, whatever its file name.
function sortExportJson(j, convs, projects, memories) {
  const items = Array.isArray(j) ? j : [j];
  for (const o of items) {
    if (isConversation(o)) convs.push(o);
    else if (isMemory(o)) memories.push(o);
    else if (isProject(o)) projects.push(o);
    else if (o && typeof o === 'object' && Array.isArray(o.conversations)) sortExportJson(o.conversations, convs, projects, memories);
  }
}

function messageText(m) {
  if (Array.isArray(m.content) && m.content.length) {
    return m.content.filter((b) => b.type === 'text' && b.text).map((b) => b.text).join('\n');
  }
  return m.text || '';
}

function parseConversations(list) {
  return (Array.isArray(list) ? list : []).map((c) => {
    const lines = (c.chat_messages || []).map((m) => {
      const t = messageText(m).trim();
      return t ? `${m.sender === 'human' ? 'ME' : 'CLAUDE'}: ${t}` : '';
    }).filter(Boolean);
    return { uuid: c.uuid, name: c.name || '', date: (c.updated_at || c.created_at || '').slice(0, 10), text: [c.summary, ...lines].filter(Boolean).join('\n\n') };
  }).filter((c) => c.text.length > 40)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function parseProjects(list) {
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    const parts = [p.description, p.prompt_template].filter(Boolean);
    for (const d of p.docs || []) if (d.content) parts.push(`--- ${d.filename || 'doc'} ---\n${d.content}`);
    if (parts.length) out.push({ id: `project-${p.uuid}`, source: 'claude-export', title: `Claude project: ${p.name}`, text: parts.join('\n\n') });
  }
  return out;
}

function parseMemories(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : [list]) {
    if (m?.conversations_memory) out.push({ id: 'memory-main', source: 'claude-export', title: 'Claude memory about me', text: m.conversations_memory });
    for (const [k, v] of Object.entries(m?.project_memories || {})) if (v) out.push({ id: `memory-${k}`, source: 'claude-export', title: 'Claude project memory', text: String(v) });
  }
  return out;
}

module.exports = { Library, parseConversations, parseProjects, parseMemories, chunk: L.chunk, sortExportJson };

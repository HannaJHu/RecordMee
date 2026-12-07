// Your library: claude.ai chats (from the data export), Claude Code memory and CLAUDE.md files,
// and folders of notes (Google Drive, Documents). Everything stays on your laptop.
// During a call it searches the active prep pack and sends only the best-matching pieces to the AI.
const fs = require('fs');
const path = require('path');
const os = require('os');
const MiniSearch = require('minisearch');

const TEXT_EXT = new Set(['.md', '.txt', '.csv', '.json']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.cache', 'AppData']);
const MAX_FILE = 2 * 1024 * 1024; // skip text files over 2 MB
const CHUNK = 900;               // characters per searchable piece

class Library {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'library.json');
    this.data = this.load();
    this.index = null; this.indexKey = '';
  }

  load() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return { chats: [], notes: [], folders: [], packs: [], activePack: '' }; }
  }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.data)); this.index = null; this.gen = (this.gen || 0) + 1; }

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

  // Reads text files in a folder. For the Claude Code folder it reads only CLAUDE.md and memory notes,
  // not the large session transcripts.
  readFolder({ path: root, kind }) {
    const out = [];
    const walk = (dir, depth) => {
      if (depth > 6 || out.length > 2000) return;
      let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !(kind === 'claude-code' && e.name === 'todos')) walk(p, depth + 1); continue; }
        const ext = path.extname(e.name).toLowerCase();
        if (kind === 'claude-code' && !(e.name === 'CLAUDE.md' || (ext === '.md' && /[\\/]memory[\\/]/.test(p)))) continue;
        if (!TEXT_EXT.has(ext)) continue;
        try {
          if (fs.statSync(p).size > MAX_FILE) continue;
          out.push({ id: `file:${p}`, title: path.relative(root, p), text: fs.readFileSync(p, 'utf8') });
        } catch { /* unreadable file */ }
      }
    };
    walk(root, 0);
    return out;
  }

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
  catalog() {
    return {
      chats: this.data.chats.map((c) => ({ id: `chat:${c.uuid}`, title: c.name || 'Untitled chat', date: c.date, size: c.text.length })),
      notes: this.data.notes.map((n) => ({ id: `note:${n.id}`, title: n.title, size: n.text.length })),
      folders: this.data.folders.map((f) => ({ id: `folder:${f.path}`, title: f.path, kind: f.kind })),
      packs: this.data.packs, activePack: this.data.activePack,
    };
  }

  // ---------- search ----------
  docsForPack() {
    const pack = this.data.packs.find((p) => p.id === this.data.activePack);
    const want = pack ? new Set(pack.items) : null;
    const docs = [];
    for (const c of this.data.chats) if (!want || want.has(`chat:${c.uuid}`)) docs.push({ id: `chat:${c.uuid}`, title: `Claude chat: ${c.name}`, text: c.text });
    for (const n of this.data.notes) if (!want || want.has(`note:${n.id}`)) docs.push({ id: `note:${n.id}`, title: n.title, text: n.text });
    for (const f of this.data.folders) if (!want || want.has(`folder:${f.path}`)) docs.push(...this.readFolder(f));
    return docs;
  }

  // Builds the search index for the active pack. Kept until something changes (save() clears it).
  build(force = false) {
    if (this.index && !force && this.indexKey === this.data.activePack) return this.index;
    const key = this.data.activePack;
    const ms = new MiniSearch({ fields: ['title', 'text'], storeFields: ['title', 'text'], searchOptions: { boost: { title: 2 }, fuzzy: 0.15, prefix: true } });
    let n = 0;
    for (const d of this.docsForPack()) for (const piece of chunk(d.text)) ms.add({ id: n++, title: d.title, text: piece });
    this.index = ms; this.indexKey = key; this.count = n;
    return ms;
  }

  // The same as build(true), but in small steps that let the app keep working in between (a big Claude export can
  // take many seconds to index, and doing it in one go froze the call's audio and buttons while it started).
  // The old search keeps working until the new one is ready. Resolves with the number of pieces.
  async buildAsync() {
    const key = this.data.activePack; const gen = this.gen || 0;
    const ms = new MiniSearch({ fields: ['title', 'text'], storeFields: ['title', 'text'], searchOptions: { boost: { title: 2 }, fuzzy: 0.15, prefix: true } });
    const docs = []; let n = 0;
    for (const d of this.docsForPack()) for (const piece of chunk(d.text)) docs.push({ id: n++, title: d.title, text: piece });
    await ms.addAllAsync(docs, { chunkSize: 200 });
    if (this.data.activePack !== key || (this.gen || 0) !== gen) return this.count; // something changed meanwhile: the next search builds the right one
    this.index = ms; this.indexKey = key; this.count = n;
    return n;
  }

  // Best-matching pieces for a question, within a character budget.
  search(query, { limit = 6, maxChars = 6000 } = {}) {
    if (!query.trim()) return [];
    const hits = this.build().search(query, { combineWith: 'OR' });
    const out = []; let used = 0;
    for (const h of hits) {
      if (out.length >= limit || used + h.text.length > maxChars) break;
      out.push({ title: h.title, text: h.text, score: Math.round(h.score * 10) / 10 }); used += h.text.length;
    }
    return out;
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

// Split long text into pieces on paragraph breaks, about CHUNK characters each.
function chunk(text) {
  const paras = String(text).split(/\n\s*\n/); const out = []; let cur = '';
  for (const p of paras) {
    if (cur && cur.length + p.length > CHUNK) { out.push(cur); cur = ''; }
    if (p.length > CHUNK * 2) { for (let i = 0; i < p.length; i += CHUNK) out.push(p.slice(i, i + CHUNK)); continue; }
    cur = cur ? `${cur}\n\n${p}` : p;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

module.exports = { Library, parseConversations, parseProjects, parseMemories, chunk, sortExportJson };

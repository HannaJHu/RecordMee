// Files and screenshots you attach to a notes box (Relevant notes, My facts, Extra notes, Resume).
// Each one shows as a small chip. Its text is read once and kept, so every AI can use it.
// Saved in %APPDATA%\RecordMee\attachments (files) and attachments.json (names and text). Only ever added to.
const fs = require('fs');
const path = require('path');

const KINDS = { '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.pdf': 'pdf', '.txt': 'text', '.md': 'text', '.csv': 'text' };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/plain', '.csv': 'text/plain' };
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'application/pdf': '.pdf', 'text/plain': '.txt' };
const MAX_CHARS = 30000; // per box, so prompts stay fast (a 13-page prep guide is about 22,000)

// Plain text out of a PDF, on this laptop (no AI needed). Scanned PDFs have no text; then it returns ''.
async function pdfText(bytes) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(doc, { mergePages: true });
  return String(text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

class Attachments {
  constructor(dir) {
    this.dir = path.join(dir, 'attachments'); this.file = path.join(dir, 'attachments.json');
    try { this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.items = []; }
    if (!Array.isArray(this.items)) this.items = [];
  }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.items, null, 1)); fs.renameSync(`${this.file}.tmp`, this.file); }
  list(box) { return this.items.filter((a) => a.box === box).map(({ id, name, kind, text }) => ({ id, name, kind, chars: (text || '').length })); }

  // readImage(bytes, mime) -> text, from an AI. Throws a plain-English error if it can't.
  async add(box, { name, bytes, mime }, readImage) {
    const ext = (path.extname(name || '').toLowerCase()) || EXT[mime] || '';
    const kind = KINDS[ext]; if (!kind) throw new Error('Attach a PDF, a picture (PNG, JPG, WEBP) or a text file.');
    const buf = Buffer.from(bytes);
    if (buf.length > 25 * 1024 * 1024) throw new Error('That file is over 25 MB. Try a smaller one.');
    let text = '';
    if (kind === 'text') text = buf.toString('utf8');
    else if (kind === 'pdf') { text = await pdfText(buf); if (!text) throw new Error('That PDF has no text in it (it may be a scan). Try a screenshot of it instead.'); }
    else text = await readImage(buf, MIME[ext] || mime);
    const id = `at-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, `${id}${ext}`), buf);
    const shown = name && !/^image\.(png|jpe?g|webp)$/i.test(name) ? name : `Screenshot ${new Date().toLocaleString()}`;
    this.items.push({ id, box, name: shown, kind, ext, text: text.slice(0, MAX_CHARS * 2), at: new Date().toISOString() });
    this.save();
    return this.list(box);
  }
  remove(id) {
    const a = this.items.find((x) => x.id === id); if (!a) return [];
    try { fs.unlinkSync(path.join(this.dir, `${a.id}${a.ext}`)); } catch { /* already gone */ }
    this.items = this.items.filter((x) => x.id !== id); this.save();
    return this.list(a.box);
  }
  bytes(id) {
    const a = this.items.find((x) => x.id === id); if (!a || a.kind !== 'image') return null;
    try { return { mime: MIME[a.ext] || 'image/png', bytes: fs.readFileSync(path.join(this.dir, `${a.id}${a.ext}`)) }; } catch { return null; }
  }
  // A new interview's notes are attached before it has an id; give them to the interview once it's saved.
  move(fromBox, toBox) { let n = 0; for (const a of this.items) if (a.box === fromBox) { a.box = toBox; n++; } if (n) this.save(); return n; }
  // All the text attached to a box, labeled by file, capped so prompts stay fast.
  text(box) {
    let out = ''; for (const a of this.items.filter((x) => x.box === box)) {
      if (out.length >= MAX_CHARS) break;
      out += `\n\n[Attached: ${a.name}]\n${a.text}`.slice(0, MAX_CHARS - out.length);
    }
    return out.trim();
  }
}

module.exports = { Attachments, pdfText, MAX_CHARS };

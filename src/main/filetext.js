// Turns a file into text an AI can read. PDFs and text files as they are; KiCad board and
// schematic files as a short summary (parts, what each pin connects to, nets, track widths, copper pours),
// because the raw file is mostly coordinates and would fill the prompt with numbers.
const path = require('path');

const TEXT_EXT = new Set(['.txt', '.md', '.csv', '.json', '.ino', '.c', '.h', '.cpp', '.py', '.m']);
const KICAD_EXT = new Set(['.kicad_pcb', '.kicad_sch']);

// A tiny reader for KiCad's (nested (lists "of" words)) format.
function parseSexpr(text) {
  const root = []; const stack = [root]; let i = 0; const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '(') { const l = []; stack[stack.length - 1].push(l); stack.push(l); i++; }
    else if (c === ')') { if (stack.length > 1) stack.pop(); i++; }
    else if (c === '"') {
      let j = i + 1; let s = '';
      while (j < n && text[j] !== '"') { if (text[j] === '\\' && j + 1 < n) { s += text[j + 1]; j += 2; } else s += text[j++]; }
      stack[stack.length - 1].push(s); i = j + 1;
    } else if (/\s/.test(c)) i++;
    else { let j = i; while (j < n && !/[\s()"]/.test(text[j])) j++; stack[stack.length - 1].push(text.slice(i, j)); i = j; }
  }
  return root[0] || [];
}
const kids = (l, head) => (Array.isArray(l) ? l.filter((x) => Array.isArray(x) && x[0] === head) : []);
const kid = (l, head) => kids(l, head)[0];
const prop = (l, name) => kids(l, 'property').find((p) => p[1] === name)?.[2] || '';
const lastStr = (l) => (l ? [...l].reverse().find((x) => typeof x === 'string' && x !== l[0] && !/^-?\d+(\.\d+)?$/.test(x)) || '' : '');

function pcbSummary(tree, name) {
  const netName = {};
  for (const nt of kids(tree, 'net')) netName[nt[1]] = nt[2] || '';
  const netOf = (l) => { const x = kid(l, 'net'); if (!x) return ''; return x.length > 2 ? x[2] : (netName[x[1]] ?? x[1]); };
  const layers = (kid(tree, 'layers') || []).slice(1).filter((l) => Array.isArray(l) && /\.Cu$/.test(l[1])).map((l) => l[1]);
  const thick = kid(kid(tree, 'general'), 'thickness')?.[1];
  const parts = [...kids(tree, 'footprint'), ...kids(tree, 'module')].map((f) => {
    const texts = kids(f, 'fp_text');
    const ref = prop(f, 'Reference') || texts.find((t) => t[1] === 'reference')?.[2] || '?';
    const value = prop(f, 'Value') || texts.find((t) => t[1] === 'value')?.[2] || '';
    const pads = kids(f, 'pad').map((p) => [p[1], netOf(p)]).filter(([, net]) => net);
    return { ref, value, fp: String(f[1] || ''), pads };
  }).sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  const widths = {};
  for (const s of [...kids(tree, 'segment'), ...kids(tree, 'arc')]) {
    const net = netOf(s) || '(no net)'; const w = Number(kid(s, 'width')?.[1]);
    if (w) (widths[net] = widths[net] || new Set()).add(w);
  }
  const zones = kids(tree, 'zone').map((z) => `${kid(z, 'net_name')?.[1] || netOf(z) || '(no net)'} on ${kid(z, 'layer')?.[1] || (kid(z, 'layers') || []).slice(1).join('+')}`);
  const vias = kids(tree, 'via').length;
  const nets = new Set([...Object.values(netName), ...parts.flatMap((p) => p.pads.map(([, net]) => net))].filter(Boolean));
  const out = [`KiCad board file ${name}: ${layers.length} copper layers (${layers.join(', ')})${thick ? `, ${thick} mm thick` : ''}, ${parts.length} parts, ${nets.size} nets, ${vias} vias.`,
    '', 'PARTS (reference, value, footprint, then pin = net):',
    ...parts.map((p) => `${p.ref} ${p.value} [${p.fp}]${p.pads.length ? `: ${p.pads.map(([pin, net]) => `${pin}=${net}`).join(', ')}` : ''}`),
    '', 'TRACK WIDTHS BY NET (mm):',
    ...Object.entries(widths).map(([net, set]) => `${net}: ${[...set].sort((a, b) => a - b).join(', ')}`)];
  if (zones.length) out.push('', 'COPPER POURS (zones):', ...[...new Set(zones)]);
  return out.join('\n');
}

function schSummary(tree, name) {
  const syms = kids(tree, 'symbol').filter((s) => kid(s, 'lib_id')).map((s) => ({ ref: prop(s, 'Reference') || '?', value: prop(s, 'Value'), lib: kid(s, 'lib_id')[1] }))
    .filter((s) => !s.ref.startsWith('#')) // power symbols
    .sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  const labels = [...new Set([...kids(tree, 'label'), ...kids(tree, 'global_label'), ...kids(tree, 'hierarchical_label')].map((l) => l[1]))];
  const sheets = kids(tree, 'sheet').map((s) => prop(s, 'Sheetname') || prop(s, 'Sheet name')).filter(Boolean);
  return [`KiCad schematic ${name}: ${syms.length} parts.`, '', 'PARTS (reference, value, symbol):', ...syms.map((s) => `${s.ref} ${s.value} [${s.lib}]`),
    ...(labels.length ? ['', `NET LABELS: ${labels.join(', ')}`] : []), ...(sheets.length ? ['', `SUB-SHEETS: ${sheets.join(', ')}`] : [])].join('\n');
}

function kicadText(text, name = 'file') {
  const tree = parseSexpr(String(text));
  if (tree[0] === 'kicad_pcb') return pcbSummary(tree, name);
  if (tree[0] === 'kicad_sch') return schSummary(tree, name);
  return String(text).slice(0, 20000);
}

// Plain text out of a PDF, on this laptop (no AI needed). Scanned PDFs have no text; then it returns ''.
async function pdfText(bytes) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(doc, { mergePages: true });
  return String(text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Any supported file -> text. Returns null for types it can't read.
async function fileText(name, buf) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') return pdfText(buf);
  if (KICAD_EXT.has(ext)) return kicadText(buf.toString('utf8'), path.basename(name));
  if (TEXT_EXT.has(ext)) return buf.toString('utf8');
  return null;
}

module.exports = { parseSexpr, kicadText, pdfText, fileText, TEXT_EXT, KICAD_EXT };

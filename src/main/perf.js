// Timing log for fixing slow starts on her laptop: %APPDATA%\RecordMee\logs\perf.log
// Only step names and milliseconds (plus a few short yes/no facts) are written. Never transcripts, keys or notes.
// Writes are batched and done off the main thread's hot path (async append once a second), and the file keeps
// only the last MAX_LINES lines.
const fs = require('fs');
const path = require('path');

const MAX_LINES = 500;
let file = null; let pending = []; let timer = null; let writes = 0;

function init(dir) { file = path.join(dir, 'logs', 'perf.log'); }

// Only short safe values: numbers, booleans and short words. Anything else is dropped, so text can never leak in.
function clean(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (!/^[a-zA-Z][\w.-]{0,30}$/.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 10) / 10;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && /^[\w .:/+-]{0,40}$/.test(v)) out[k] = v;
  }
  return out;
}

// at: when it happened (ms since 1970). The windows send it with each event, so a line that reaches the
// main process late (a busy or hidden window) still gets the real time, not the time it arrived or was written.
// A missing or odd value (more than a day off) uses now.
function stamp(at) {
  const now = Date.now();
  return typeof at === 'number' && Number.isFinite(at) && Math.abs(now - at) < 864e5 ? at : now;
}
function line(event, data, at) {
  const ev = String(event).replace(/[^\w.:-]/g, '').slice(0, 40) || 'event';
  const { at: _skip, ...rest } = data || {};
  const parts = Object.entries(clean(rest)).map(([k, v]) => `${k}=${v}`);
  return `${new Date(stamp(at ?? (data && data.at))).toISOString()} ${ev}${parts.length ? ` ${parts.join(' ')}` : ''}`;
}

function log(event, data, at) {
  pending.push(line(event, data, at));
  if (!timer) timer = setTimeout(flush, 1000);
}

function flush() {
  clearTimeout(timer); timer = null;
  if (!file || !pending.length) return;
  const text = `${pending.sort().join('\n')}\n`; pending = [];
  fs.mkdir(path.dirname(file), { recursive: true }, () => {
    fs.appendFile(file, text, () => { if (++writes % 20 === 0) trim(); });
  });
}

function trim() {
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length > MAX_LINES) fs.writeFileSync(file, `${lines.slice(-MAX_LINES).join('\n')}\n`);
  } catch { /* no log yet */ }
}

// The last n lines, for "Copy diagnostics".
function tail(n = 80) {
  flushSync();
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-n); } catch { return []; }
}
function flushSync() {
  clearTimeout(timer); timer = null;
  if (!file || !pending.length) return;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${pending.sort().join('\n')}\n`); } catch { /* ignore */ }
  pending = [];
  trim();
}

// A stopwatch: t = perf.timer('call'); t.step('mic'); t.done({ ok: true })
function stopwatch(event) {
  const t0 = Date.now(); const steps = {};
  return {
    step(name) { steps[name] = Date.now() - t0; return steps[name]; },
    done(extra = {}) { log(event, { ...steps, total: Date.now() - t0, ...extra }, t0); }, // stamped with when it started
  };
}

module.exports = { init, log, flush: flushSync, tail, clean, line, stopwatch, MAX_LINES, _trim: trim };

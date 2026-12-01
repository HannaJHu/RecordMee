// Money spent on paid AIs and speech-to-text, added up over time. Saved in %APPDATA%\RecordMee\spending.json.
// These are estimates from each service's published prices. Your real bill is on each service's own website.
// Free choices (Groq and Gemini free tiers, Codex on your ChatGPT plan, the on-laptop speech model) add $0.
const fs = require('fs');
const path = require('path');

let file = ''; let data = null;
const fresh = () => ({ since: new Date().toISOString(), total: 0, byAi: {}, months: {}, days: {} });
const day = (d = new Date()) => d.toISOString().slice(0, 10);

function init(dir) {
  file = path.join(dir, 'spending.json');
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = null; }
  if (!data || typeof data !== 'object') data = fresh();
  for (const k of ['byAi', 'months', 'days']) if (!data[k] || typeof data[k] !== 'object') data[k] = {};
  if (typeof data.total !== 'number') data.total = 0;
}

let timer = null;
function save() {
  if (!file || timer) return;
  timer = setTimeout(() => { timer = null; try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file); } catch { /* try next time */ } }, 1500);
}

// who: 'claude', 'openai', 'gemini', 'groq' or 'deepgram'. usd: the estimated cost of one request.
function record(who, usd) {
  if (!data || !(usd > 0) || !Number.isFinite(usd)) return;
  const d = day(); const m = d.slice(0, 7);
  data.total += usd; data.byAi[who] = (data.byAi[who] || 0) + usd;
  data.months[m] = (data.months[m] || 0) + usd; data.days[d] = (data.days[d] || 0) + usd;
  const keep = Object.keys(data.days).sort().slice(-62); data.days = Object.fromEntries(keep.map((k) => [k, data.days[k]])); // about 2 months
  save();
}

function summary() {
  if (!data) return { since: '', total: 0, today: 0, month: 0, byAi: {}, months: {} };
  const d = day();
  return { since: data.since, total: data.total, today: data.days[d] || 0, month: data.months[d.slice(0, 7)] || 0, byAi: { ...data.byAi }, months: { ...data.months } };
}

function flush() { if (timer) { clearTimeout(timer); timer = null; } if (file && data) try { fs.writeFileSync(file, JSON.stringify(data)); } catch { /* ignore */ } }

module.exports = { init, record, summary, flush };

// Control panel: settings, background, live transcript, stats, coach tips, report.
const $ = (id) => document.getElementById(id);
const api = window.rm;
let S = null; let inCall = false;

// ---------- tabs ----------
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === `tab-${name}`));
}

function warn(msg) { $('warn').hidden = !msg; $('warn').textContent = msg || ''; }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- settings ----------
const CHECKS = ['alwaysAnswer', 'coachLive', 'coachReport', 'triggerRightCtrl', 'showButton', 'hideFromShare'];
const SELECTS = ['mode', 'model', 'sttEngine', 'answerLength'];
const LOOK = { color: (v) => v, fontSize: Number, width: Number, lines: Number, opacity: Number, buttonSize: Number, buttonFade: Number,
  scrollMode: (v) => v, wpm: Number, resumeAfter: Number, glide: Number };

function fill(s) {
  S = s;
  CHECKS.forEach((k) => { $(k).checked = Boolean(s[k]); });
  SELECTS.forEach((k) => { $(k).value = s[k]; });
  $('triggerMouseButton').value = String(s.triggerMouseButton || 0);
  $('triggerAccelerator').value = s.triggerAccelerator || '';
  $('panicAccelerator').value = s.panicAccelerator || '';
  $('dailyCapUSD').value = s.dailyCapUSD;
  if (document.activeElement !== $('background')) $('background').value = s.background || '';
  if (document.activeElement !== $('fillerWords')) $('fillerWords').value = (s.fillerWords || []).join('\n');
  for (const k of Object.keys(LOOK)) {
    if (document.activeElement !== $(k)) $(k).value = s.overlay[k];
    const v = $(`${k}V`); if (v) v.textContent = s.overlay[k];
  }
  $('showRules').checked = Boolean(s.overlay.showRules);
}
const save = (patch) => api.saveSettings(patch).then(fill);

CHECKS.forEach((k) => $(k).addEventListener('change', () => save({ [k]: $(k).checked })));
SELECTS.forEach((k) => $(k).addEventListener('change', () => save({ [k]: $(k).value })));
$('triggerMouseButton').addEventListener('change', () => save({ triggerMouseButton: Number($('triggerMouseButton').value) }));
$('dailyCapUSD').addEventListener('change', () => save({ dailyCapUSD: Number($('dailyCapUSD').value) || 0 }));
for (const [k, conv] of Object.entries(LOOK)) {
  $(k).addEventListener('input', () => {
    const v = $(`${k}V`); if (v) v.textContent = $(k).value;
    save({ overlay: { [k]: conv($(k).value) } });
  });
}
$('showRules').addEventListener('change', () => save({ overlay: { showRules: $('showRules').checked } }));
$('resetPos').addEventListener('click', () => save({ overlay: { x: null, y: null, buttonX: null, buttonY: null } }));
$('saveFillers').addEventListener('click', () => save({ fillerWords: $('fillerWords').value.split('\n').map((w) => w.trim()).filter(Boolean) }));

// Key recorder: click the box, press a key. Turns it into an Electron accelerator. Backspace clears it.
const NAMES = { ' ': 'Space', ScrollLock: 'Scrolllock', NumLock: 'Numlock', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc' };
for (const id of ['triggerAccelerator', 'panicAccelerator']) {
  $(id).addEventListener('keydown', (e) => {
    e.preventDefault();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    if (e.key === 'Backspace' || e.key === 'Delete') { $(id).value = ''; save({ [id]: '' }); return; }
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
    const key = NAMES[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
    const acc = [...mods, key].join('+');
    $(id).value = acc; save({ [id]: acc });
  });
}

// ---------- keys ----------
async function refreshKeys() {
  const k = await api.keyStatus();
  $('kA').textContent = k.anthropic ? '(saved)' : '(missing)';
  $('kD').textContent = k.deepgram ? '(saved)' : '(missing)';
  warn(!k.anthropic || !k.deepgram ? 'Add your Claude and Deepgram keys in Settings to start.' : '');
}
$('saveKeys').addEventListener('click', async () => {
  for (const [name, id] of [['anthropic', 'keyAnthropic'], ['deepgram', 'keyDeepgram']]) {
    const v = $(id).value.trim(); if (!v) continue;
    const r = await api.setKey(name, v);
    if (!r.ok) warn(r.error || 'Could not save key.');
    $(id).value = '';
  }
  refreshKeys();
});

// ---------- background ----------
$('saveBg').addEventListener('click', async () => {
  await save({ background: $('background').value });
  $('bgSaved').textContent = 'Saved'; setTimeout(() => { $('bgSaved').textContent = ''; }, 2000);
});
$('bgFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  $('background').value = `${$('background').value}\n\n--- ${f.name} ---\n${text}`.trim();
});

// ---------- my files ----------
function showFiles(files) {
  const total = files.reduce((a, f) => a + f.bytes, 0);
  $('kFiles').innerHTML = files.length ? files.map((f) => `<div class="row"><span>${esc(f.name)}</span><span class="muted">${(f.bytes / 1024).toFixed(0)} KB</span><button class="ghost" data-rm="${esc(f.name)}">Remove</button></div>`).join('') : 'No files yet';
  $('kFiles').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => showFiles(await api.removeKnowledge(b.dataset.rm))));
  $('kNote').textContent = total > 3 * 1024 * 1024 ? 'Large files slow the first answer. Keep only what you need for calls.' : '';
}
$('addFiles').addEventListener('click', async () => {
  const r = await api.addKnowledge(); showFiles(r.files);
  if (r.skipped.length) $('kNote').textContent = `Skipped ${r.skipped.join(', ')}. Save Word files as PDF first.`;
});
$('copyPrompt').addEventListener('click', () => {
  $('exportPrompt').select(); document.execCommand('copy');
  $('copied').textContent = 'Copied'; setTimeout(() => { $('copied').textContent = ''; }, 2000);
});
api.listKnowledge().then(showFiles);

// ---------- call ----------
$('callBtn').addEventListener('click', () => {
  if (inCall) { stopCall(); return; }
  $('interviewNote').hidden = S.mode !== 'interview-practice';
  $('consentOk').checked = false; $('consentGo').disabled = true; $('consent').showModal();
});
$('consentOk').addEventListener('change', () => { $('consentGo').disabled = !$('consentOk').checked; });
$('consentCancel').addEventListener('click', () => $('consent').close());
$('consentGo').addEventListener('click', async () => {
  $('consent').close();
  const r = await api.startCall();
  if (!r.ok) { warn(r.error); showTab('settings'); return; }
  $('transcript').innerHTML = '';
  $('tips').innerHTML = '<span class="muted">Tips show here after you answer a question.</span>';
});
$('askBtn').addEventListener('click', () => api.trigger());

async function stopCall() { Capture.stop(); setLive(false); await api.stopCall(); }
function setLive(on) {
  inCall = on; $('callBtn').textContent = on ? 'End call' : 'Start call';
  $('callState').textContent = on ? 'Live' : 'Not in a call'; $('callState').classList.toggle('live', on);
}

api.onCapture(async (c) => {
  if (c.start) {
    try {
      await Capture.start((sp, lv) => $(sp === 'me' ? 'lvMe' : 'lvThem').style.setProperty('--lv', `${Math.min(100, lv * 300)}%`));
      setLive(true);
    } catch (e) { warn(`Could not capture audio: ${e.message}`); await api.stopCall(); setLive(false); }
  }
  if (c.stop) { Capture.stop(); setLive(false); }
});

// ---------- live data ----------
const interim = { me: null, them: null };
api.onTranscript((t) => {
  const box = $('transcript'); const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  if (!interim[t.speaker]) {
    const el = document.createElement('div'); el.className = `line ${t.speaker}`;
    el.innerHTML = `<b>${t.speaker === 'me' ? 'You' : 'Them'}</b><span></span>`;
    box.appendChild(el); interim[t.speaker] = el;
  }
  const el = interim[t.speaker];
  el.querySelector('span').textContent = t.text; el.classList.toggle('interim', !t.final);
  if (t.final) interim[t.speaker] = null;
  if (atBottom) box.scrollTop = box.scrollHeight;
});

api.onStats((s) => {
  const f = Object.entries(s.filler).sort((a, b) => b[1] - a[1]);
  $('fillers').innerHTML = f.length ? f.map(([w, n]) => `<span class="chip ${n >= 5 ? 'hot' : ''}">${esc(w)} ${n}</span>`).join('') : 'None yet';
  $('repeats').innerHTML = s.repeated.length ? s.repeated.map(([w, n]) => `<span class="chip">${esc(w)} ${n}</span>`).join('') : 'None yet';
  const total = s.talkMs.me + s.talkMs.them; const me = total ? Math.round((s.talkMs.me / total) * 100) : 0;
  $('talkMe').style.width = `${me}%`;
  $('talkText').textContent = `You ${me}% · Them ${total ? 100 - me : 0}%${me > 65 ? ' · let them talk more' : ''}`;
  $('spend').textContent = `This call about $${s.spendUSD.toFixed(3)}`;
});

let answerText = '';
api.onAnswer((a) => {
  if (a.state === 'start') { answerText = ''; $('answer').textContent = '...'; }
  if (a.state === 'delta') { answerText += a.text; $('answer').textContent = answerText; }
  if (a.state === 'done') $('answer').textContent = `${a.text}\n\n(first word in ${(a.firstMs / 1000).toFixed(1)}s)`;
  if (a.state === 'error') $('answer').textContent = a.text;
});

api.onNudge((n) => {
  const el = document.createElement('div'); el.className = 'tip';
  el.textContent = `${n.nudge}${n.line ? ` · Try: ${n.line}` : ''}`;
  if ($('tips').querySelector('.muted')) $('tips').innerHTML = '';
  $('tips').prepend(el);
});

api.onStatus((st) => {
  if (st.triggers) $('trigNotes').textContent = st.triggers.length ? st.triggers.join('. ') : (st.hasHook ? 'All triggers ready.' : '');
  if (st.stt && st.stt.status.startsWith('error')) warn(`Speech-to-text (${st.stt.speaker}) ${st.stt.status}`);
});

api.onReport((r) => {
  if (r.loading) { $('report').textContent = 'Writing your report...'; showTab('report'); return; }
  $('report').textContent = `${r.text || 'Report is turned off.'}\n\nSaved to ${r.file}`;
  showTab('report');
});

api.onSettings(fill);
api.getSettings().then(fill);
refreshKeys();

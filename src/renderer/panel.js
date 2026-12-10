// Control panel: settings, background, live transcript, stats, coach tips, report.
const $ = (id) => document.getElementById(id);
const api = window.rm;
let S = null; let inCall = false;
let factsDirty = false; // the fact sheet box has changes that are not saved yet

// ---------- logos ----------
// Fills every <i data-logo="..."> with the real app logo (logos.js).
function paintLogos(root = document) { root.querySelectorAll('[data-logo]').forEach((el) => { if (!el.dataset.done) { el.innerHTML = window.Logos ? Logos.logo(el.dataset.logo, Number(el.dataset.size) || 18) : ''; el.dataset.done = '1'; } }); }
paintLogos();

// ---------- your page photos ----------
// Each page's banner can show your own photo. The bytes come from %APPDATA%\RecordMee\photos through the main process.
const PHOTO_SLOTS = [['celebrate', 'Celebration (your own GIF or video when you move on)'], ['home', 'Home'], ['practice', 'Practice'], ['questions', 'Interview questions'], ['stories', 'My stories'],
  ['learned', 'What the app learned'], ['live', 'Live call'], ['facts', 'My facts'], ['settings', 'Settings'], ['background', 'Whole app background (soft and blurred)']];
const photoUrls = {}; let photoKey = '';
async function applyPhotos(photos = {}) {
  const key = JSON.stringify(photos); if (key === photoKey) return; photoKey = key;
  for (const [slot] of [...PHOTO_SLOTS, ...SQUAD_SLOTS]) {
    if (photoUrls[slot]) { URL.revokeObjectURL(photoUrls[slot]); delete photoUrls[slot]; }
    if (photos[slot]) {
      const r = await api.photoGet(slot);
      if (r && r.bytes) photoUrls[slot] = URL.createObjectURL(new Blob([r.bytes], { type: r.mime }));
    }
    document.querySelectorAll(`[data-photo="${slot}"]`).forEach((el) => {
      el.classList.toggle('has-photo', Boolean(photoUrls[slot]));
      if (photoUrls[slot]) el.style.setProperty('--photo', `url("${photoUrls[slot]}")`); else el.style.removeProperty('--photo');
    });
  }
  document.body.classList.toggle('has-backdrop', Boolean(photoUrls.background));
  renderPhotoList(photos);
}
// ---------- cheer squad picker ----------
const SQUAD_SLOTS = [['cheer1', 'Your cheerleader 1'], ['cheer2', 'Your cheerleader 2'], ['cheer3', 'Your cheerleader 3']];
function renderSquad(s = S) {
  if (!s || !window.Squad) return;
  const picks = s.squadPicks || [];
  $('squadOn').checked = s.squadOn !== false; $('squadCount').value = String(s.squadCount || 3);
  $('squadGrid').innerHTML = Squad.CAST.map((c) => `<button class="squadtile" data-squad="${c.id}" aria-pressed="${picks.includes(c.id)}" aria-label="${esc(c.name)}. ${esc(c.line)}">
    <span class="sqart">${Squad.svg(c.id)}</span><b>${esc(c.name)}</b><span class="muted">${esc(c.line)}</span></button>`).join('');
  const photos = s.photos || {};
  $('squadOwn').innerHTML = SQUAD_SLOTS.map(([slot]) => photos[slot] && photoUrls[slot]
    ? `<div class="squadtile ownpic" aria-pressed="${picks.includes(slot)}"><button class="sqpick" data-squad="${slot}" title="Tap to pick"><img src="${photoUrls[slot]}" alt=""></button>
        <span class="row small"><button class="ghost small" data-own="${slot}">Change</button><button class="ghost small" data-ownx="${slot}">Remove</button></span></div>`
    : `<button class="squadtile add" data-own="${slot}"><span class="plus">+</span><span class="muted">Add a picture</span></button>`).join('');
  const box = $('squadCard');
  box.querySelectorAll('[data-squad]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.squad; const cur = new Set(S.squadPicks || []);
    if (cur.has(id)) cur.delete(id); else cur.add(id);
    await save({ squadPicks: [...cur] });
    box.querySelector(`[data-squad="${id}"]`)?.focus(); // keep your place
  }));
  box.querySelectorAll('[data-own]').forEach((b) => b.addEventListener('click', async () => { const r = await api.photoPick(b.dataset.own); if (r && r.error) warn(r.error); }));
  box.querySelectorAll('[data-ownx]').forEach((b) => b.addEventListener('click', () => api.photoClear(b.dataset.ownx)));
  document.querySelectorAll('#squadGrid .sqart').forEach((el) => Squad.joints(el));
}
$('squadOn').addEventListener('change', () => save({ squadOn: $('squadOn').checked }));
$('squadCount').addEventListener('change', () => save({ squadCount: Number($('squadCount').value) }));
$('squadClear').addEventListener('click', () => save({ squadPicks: [] }));
$('squadTry').addEventListener('click', () => window.celebrate({ title: 'Whoop whoop!', text: 'This is how your squad cheers for you.' }));

function renderPhotoList(photos = {}) {
  renderSquad();
  $('photoList').innerHTML = PHOTO_SLOTS.map(([slot, name]) => `<div class="photorow"><span class="thumb" style="${photoUrls[slot] ? `background-image:url('${photoUrls[slot]}')` : ''}"></span>
    <span class="grow">${esc(name)}</span><button class="ghost" data-pick="${slot}">${photos[slot] ? 'Change' : 'Choose'}</button>${photos[slot] ? `<button class="ghost" data-unpick="${slot}">Remove</button>` : ''}</div>`).join('');
  $('photoList').querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', async () => { const r = await api.photoPick(b.dataset.pick); if (r && r.error) warn(r.error); }));
  $('photoList').querySelectorAll('[data-unpick]').forEach((b) => b.addEventListener('click', () => api.photoClear(b.dataset.unpick)));
}

// ---------- attachments: paste a screenshot or attach a file, shown as chips ----------
// Boxes marked data-attach get an "Attach file" button and Ctrl+V for screenshots, like a chat box.
// The file is saved on this laptop and its text is read once, so every AI can use it.
const CLIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>';
const boxKey = (box) => (box.dataset.attach === 'posting' ? `posting:${(window.IV && window.IV.postingId()) || 'new'}` : box.dataset.attach);
const thumbUrls = {};
async function renderChips(box, list) {
  const wrap = box._chips; if (!wrap) return;
  if (!list) list = await api.attach.list(boxKey(box));
  wrap.innerHTML = list.map((a) => `<span class="chip" data-id="${esc(a.id)}" title="${esc(a.name)} · ${a.chars.toLocaleString()} characters read">
    ${a.kind === 'image' ? `<i class="cthumb" data-thumb="${esc(a.id)}"></i>` : `<i class="cfile">${a.kind === 'pdf' ? 'PDF' : /\.kicad_/i.test(a.name) ? 'PCB' : 'TXT'}</i>`}
    <span class="cname">${esc(a.name)}</span><button type="button" class="cx" data-del="${esc(a.id)}" title="Remove">×</button></span>`).join('');
  wrap.hidden = !list.length;
  for (const el of wrap.querySelectorAll('[data-thumb]')) {
    const id = el.dataset.thumb;
    if (!thumbUrls[id]) { const r = await api.attach.bytes(id); if (r && r.bytes) thumbUrls[id] = URL.createObjectURL(new Blob([r.bytes], { type: r.mime })); }
    if (thumbUrls[id]) el.style.backgroundImage = `url("${thumbUrls[id]}")`;
  }
  wrap.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => renderChips(box, await api.attach.remove(b.dataset.del))));
}
function pendingChip(box, name) {
  const el = document.createElement('span'); el.className = 'chip busy'; el.innerHTML = `<i class="cfile">…</i><span class="cname">Reading ${esc(name)}...</span>`;
  box._chips.hidden = false; box._chips.appendChild(el); return el;
}
async function attachFiles(box, files) {
  for (const f of files) {
    const busy = pendingChip(box, f.name || 'screenshot');
    const r = await api.attach.add(boxKey(box), { name: f.name || '', mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) });
    busy.remove();
    if (!r.ok) { warn(r.error); continue; }
    await renderChips(box, r.list);
  }
}
document.querySelectorAll('textarea[data-attach]').forEach((box) => {
  const label = box.closest('label');
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'attachbtn'; btn.innerHTML = `${CLIP} Attach file`;
  btn.title = 'Attach a PDF, a picture or a text file. You can also paste a screenshot with Ctrl+V.';
  if (label) { label.classList.add('haslink'); label.insertBefore(btn, box); }
  else { const row = document.createElement('div'); row.className = 'attachrow'; row.appendChild(btn); box.before(row); } // a box without a label gets its own small row
  const chips = document.createElement('div'); chips.className = 'chips'; chips.hidden = true; box.after(chips); box._chips = chips;
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    const busy = pendingChip(box, 'your file');
    const r = await api.attach.pick(boxKey(box)); busy.remove();
    if (!r.ok && !r.canceled) warn(r.error);
    renderChips(box, r.list);
  });
  box.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return; // plain text pastes as usual
    e.preventDefault(); attachFiles(box, files);
  });
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  box.addEventListener('drop', (e) => { const files = [...(e.dataTransfer?.files || [])]; if (files.length) { e.preventDefault(); attachFiles(box, files); } });
  renderChips(box);
});
// Re-draw the chips for one kind of box (the interview notes change when you switch interviews).
window.refreshAttach = (kind) => document.querySelectorAll(`textarea[data-attach="${kind}"]`).forEach((b) => renderChips(b));
// Add my own questions: a pasted screenshot becomes question lines you can edit.
document.querySelectorAll('textarea[data-pastetext]').forEach((box) => box.addEventListener('paste', async (e) => {
  const item = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/'));
  if (!item) return;
  e.preventDefault(); const file = item.getAsFile(); const was = box.placeholder; box.placeholder = 'Reading the screenshot...';
  const r = await api.imageText(new Uint8Array(await file.arrayBuffer()), file.type); box.placeholder = was;
  if (!r.ok) { warn(r.error); return; }
  box.value = `${box.value ? `${box.value.trim()}\n` : ''}${r.text.trim()}\n`;
}));

// ---------- pages ----------
// One page per item in the sidebar. Practice pages share one section; interview.js shows the right part.
// ---------- collapsible sidebar: icons only, remembered on this laptop. Ctrl+B toggles it, like other apps. ----------
function setNavMini(on) {
  document.body.classList.toggle('navmini', on);
  const t = $('navToggle'); t.title = on ? 'Expand the sidebar (Ctrl+B)' : 'Collapse the sidebar (Ctrl+B)'; t.setAttribute('aria-label', t.title);
  // In icon-only mode each button shows its name when you hover over it.
  document.querySelectorAll('#sidenav button').forEach((b) => { b.title = on ? (b.querySelector('span')?.textContent || '') : ''; });
  try { localStorage.setItem('rmNavMini', on ? '1' : '0'); } catch { /* ignore */ }
}
$('navToggle').addEventListener('click', () => setNavMini(!document.body.classList.contains('navmini')));
addEventListener('keydown', (e) => { if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) { e.preventDefault(); setNavMini(!document.body.classList.contains('navmini')); } });
try { if (localStorage.getItem('rmNavMini') === '1') setNavMini(true); } catch { /* ignore */ }
// Ctrl+A selects text inside a box only. On the page itself it would grey out every word.
addEventListener('keydown', (e) => { if (e.ctrlKey && e.key.toLowerCase() === 'a' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') && !document.activeElement?.isContentEditable) e.preventDefault(); });

const PAGES = {
  home: { title: 'Home' },
  interviews: { title: 'My interviews' },
  practice: { title: 'Practice', sec: 'interview', sub: 'practice', group: 'practice', tab: 'Say it out loud' },
  questions: { title: 'Interview questions', sec: 'interview', sub: 'questions' },
  tech: { title: 'Practice', sec: 'interview', sub: 'tech', group: 'practice', tab: 'Tech questions' },
  roast: { title: 'Practice', sec: 'interview', sub: 'roast', group: 'practice', tab: 'Resume roast' },
  stories: { title: 'My stories', sec: 'interview', sub: 'stories' },
  learned: { title: 'My voice', group: 'voice', tab: 'What it learned' },
  live: { title: 'Live call' },
  report: { title: 'Call reports' },
  facts: { title: 'My facts', group: 'facts', tab: 'Fact sheet' },
  voice: { title: 'My voice', group: 'voice', tab: 'Record answers' },
  library: { title: 'My facts', group: 'facts', tab: 'Claude chats' },
  background: { title: 'My facts', group: 'facts', tab: 'Files and notes' },
  arena: { title: 'Compare AIs', group: 'settings' }, // opened from Settings
  settings: { title: 'Settings' },
};
const ALIAS = { interview: 'practice' };
const DESC = { facts: "What's true about you. The AI only says what is here.", voice: 'How you talk, so answers sound like you.', stories: '8 to 10 real stories that answer most questions.' };
var page = 'home'; // var: warn() may read it before this line runs
document.querySelectorAll('#sidenav button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  name = ALIAS[name] || name; if (!PAGES[name]) name = 'home';
  const pg = PAGES[name]; const sec = pg.sec || name; page = name;
  if (sec === 'interview' && window.IV && window.IV.leaveNew) window.IV.leaveNew();
  if ((sec === 'home' || sec === 'live') && S && S.addonBrief) renderBrief();
  document.querySelectorAll('#sidenav button').forEach((x) => x.classList.toggle('on', x.dataset.tab === (pg.group || name)));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === `tab-${sec}`));
  if (name === 'settings' && window.showSpending) { window.showSpending(); showPlans(); } // fresh numbers each time
  // The call controls in the top bar show on Home, Live call and Call reports (and on every page during a call).
  document.body.dataset.group = name === 'home' ? 'home' : ['live', 'report'].includes(name) ? 'live' : name;
  $('pageTitle').textContent = pg.title;
  // My facts and My voice each hold a few pages, shown as small tabs at the top.
  const ORDER = ['practice', 'tech', 'roast', 'facts', 'background', 'library', 'voice', 'learned'];
  const groupPages = pg.group ? ORDER.filter((k) => PAGES[k].group === pg.group).map((k) => [k, PAGES[k]]) : [];
  $('pageTabs').innerHTML = groupPages.map(([k, v]) => `<button data-page="${k}" class="${k === name ? 'on' : ''}">${v.tab}</button>`).join('');
  $('pageTabs').querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.page)));
  $('pageTabs').hidden = !groupPages.length;
  const desc = DESC[pg.group || name] || ''; $('pageDesc').textContent = desc; $('pageDesc').hidden = !desc;
  if (warnGo) warn(warnMsg, warnGo); // the setup banner hides on Settings itself
  if (pg.sub && window.IV) window.IV.sub(pg.sub);
  if (name === 'interviews' && window.IV) window.IV.reload();
  if (name === 'home') refreshHome();
  if (name === 'report' && !reportLoading) { showCalls(callId, false); showTally(); }
  if (name === 'interviews') showTally();
  if (name === 'settings' && !window.codexChecked) { window.codexChecked = true; api.codexStatus().then((r) => showCodex(r)).catch(() => {}); }
}

// The banner at the top. Setup problems get a button that goes to Settings; it hides while you're on Settings.
let warnMsg = ''; let warnGo = '';
function warn(msg, go = '') {
  if (!go && /in Settings/.test(msg || '')) go = 'settings'; // every "in Settings" message gets the button
  warnMsg = msg || ''; warnGo = go;
  const onSettings = page === 'settings' && go === 'settings';
  // On Home, the setup checklist already says what is missing: no second yellow note about it.
  const setupShown = page === 'home' && go === 'settings' && $('setupCard') && !$('setupCard').hidden;
  $('warn').hidden = !warnMsg || onSettings || setupShown;
  $('warn').innerHTML = warnMsg ? `<span>${esc(warnMsg)}</span>${go ? '<button class="ghost small" id="warnGo">Go to Settings</button>' : ''}` : '';
  if (go && $('warnGo')) $('warnGo').addEventListener('click', () => showTab(go));
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- settings ----------
const CHECKS = ['addonCueCards', 'addonChips', 'addonBrief', 'addonRoundModes', 'learnFromCalls', 'avoidRepeats', 'skipSilence', 'alwaysAnswer', 'coachLive', 'coachReport', 'triggerRightCtrl', 'showButton', 'hideFromShare', 'useCodex'];
const SELECTS = ['mode', 'fastModel', 'smartModel', 'backupModel', 'geminiKind', 'sttEngine', 'buttonStyle'];
const LOOK = { color: (v) => v, fontSize: Number, width: Number, lines: Number, opacity: Number, buttonSize: Number, buttonFade: Number,
  scrollMode: (v) => v, wpm: Number, resumeAfter: Number, glide: Number };

let lastSquadKey = ''; let lastBrief = null;
function fill(s) {
  S = s;
  CHECKS.forEach((k) => { $(k).checked = Boolean(s[k]); });
  $('consentAgain').hidden = !s.consentRemembered;
  showAddons(s);
  const sqKey = JSON.stringify([s.squadPicks, s.squadOn, s.squadCount, s.photos]); if (sqKey !== lastSquadKey) { lastSquadKey = sqKey; renderSquad(s); }
  SELECTS.forEach((k) => { $(k).value = s[k]; });
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === s.mode));
  $('modeNote').textContent = s.mode === 'sales' ? 'Answers like a helpful seller, using your product facts and prices.' : 'Answers like you in an interview, using your stories and saved answers.';
  $('skipSilenceRow').hidden = s.sttEngine !== 'deepgram';
  $('triggerMouseButton').value = String(s.triggerMouseButton || 0);
  $('triggerAccelerator').value = s.triggerAccelerator || ''; $('expandAccelerator').value = s.expandAccelerator || '';
  $('panicAccelerator').value = s.panicAccelerator || ''; $('nextMatchAccelerator').value = s.nextMatchAccelerator || '';
  const nk = s.nextMatchAccelerator ? ` (${s.nextMatchAccelerator})` : ''; $('nextMatchBtn').title = `Show the next saved answer for this question${nk}`;
  $('dailyCapUSD').value = s.dailyCapUSD;
  document.documentElement.dataset.theme = s.theme === 'dark' ? 'dark' : 'light';
  $('themeBtn').textContent = s.theme === 'dark' ? '☀ Light' : '☾ Dark';
  document.querySelectorAll('#themeSeg [data-theme-pick]').forEach((b) => b.classList.toggle('on', b.dataset.themePick === (s.theme === 'dark' ? 'dark' : 'light')));
  $('liveAuto').checked = Boolean(s.alwaysAnswer); $('liveHideHead').checked = Boolean(s.hideHeadline); $('liveExpand').checked = Boolean(s.expandPoints); $('liveEcho').checked = s.echoFilter !== false;
  $('talkCard').hidden = s.echoFilter !== false; // on laptop speakers both voices reach your mic, so talk time would be wrong
  if (window.Capture) Capture.echoFilter = s.echoFilter !== false;
  if (document.activeElement !== $('keyterms')) $('keyterms').value = s.keyterms || '';
  if (document.activeElement !== $('factSheet') && !factsDirty) $('factSheet').value = s.factSheet || '';
  showSamples(s.voiceSamples || []);
  if (document.activeElement !== $('background')) $('background').value = s.background || '';
  if (document.activeElement !== $('fillerWords')) $('fillerWords').value = (s.fillerWords || []).join('\n');
  for (const k of Object.keys(LOOK)) {
    if (document.activeElement !== $(k)) $(k).value = s.overlay[k];
    const v = $(`${k}V`); if (v) v.textContent = s.overlay[k];
  }
  $('showRules').checked = Boolean(s.overlay.showRules);
  applyPhotos(s.photos || {});
  renderLearned(s.styleNotes || []); renderBest(s.bestLines || []);
  if (document.activeElement !== $('resumeText')) $('resumeText').value = s.resumeText || '';
  document.querySelectorAll('#techTopics input').forEach((c) => { c.checked = (s.techTopics || []).includes(c.value); });
}

// ---------- what I learned (style notes from practice) ----------
function renderLearned(list) {
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#learnedList')) return; // don't redraw while you type
  $('learnedList').innerHTML = list.length ? list.map((n) => `<div class="learned" data-id="${esc(n.id)}"><input value="${esc(n.text)}" title="${esc(n.from ? `Learned from: ${n.from}` : '')}"><button class="ghost" data-ldel="${esc(n.id)}">Delete</button></div>`).join('')
    : '<p class="muted">Nothing yet. Practice a few questions and this list fills in by itself.</p>';
  $('learnedList').querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => {
    const id = inp.closest('.learned').dataset.id; const text = inp.value.trim();
    save({ styleNotes: (S.styleNotes || []).map((n) => (n.id === id ? { ...n, text } : n)).filter((n) => n.text) });
  }));
  $('learnedList').querySelectorAll('[data-ldel]').forEach((b) => b.addEventListener('click', () => save({ styleNotes: (S.styleNotes || []).filter((n) => n.id !== b.dataset.ldel) })));
}
function renderBest(list) {
  $('bestList').innerHTML = list.length ? list.slice().reverse().map((b, i) => `<div class="bestline"><div class="grow"><div>“${esc(b.line)}”</div><div class="qsrc">${esc(b.q || '')}</div></div><button class="ghost" data-bdel="${list.length - 1 - i}">Delete</button></div>`).join('')
    : '<p class="muted">Nothing yet. Your best line from each practice shows up here.</p>';
  $('bestList').querySelectorAll('[data-bdel]').forEach((b) => b.addEventListener('click', () => save({ bestLines: (S.bestLines || []).filter((_, i) => i !== Number(b.dataset.bdel)) })));
}
$('learnedAdd').addEventListener('click', () => {
  const text = $('learnedNew').value.trim(); if (!text) return;
  save({ styleNotes: [...(S.styleNotes || []), { id: `sn-${Date.now().toString(36)}`, text, from: 'added by you', at: new Date().toISOString() }] });
  $('learnedNew').value = '';
});
$('resumeText').addEventListener('change', () => save({ resumeText: $('resumeText').value }));
document.querySelectorAll('#techTopics input').forEach((c) => c.addEventListener('change', () => save({ techTopics: [...document.querySelectorAll('#techTopics input:checked')].map((x) => x.value) })));
const save = (patch) => api.saveSettings(patch).then(fill);

CHECKS.forEach((k) => $(k).addEventListener('change', () => save({ [k]: $(k).checked })));
SELECTS.forEach((k) => $(k).addEventListener('change', () => save({ [k]: $(k).value, ...(/Model$/.test(k) ? { aiPlan: '' } : {}) }).then(() => { if (k === 'sttEngine') { refreshKeys(); modelState(); } if (/Model$/.test(k)) showPlans(); })));
// ---------- money-saving switch ----------
const PLAN_TEXT = { cheapest: 'Free AIs first (Groq, then Gemini).', balanced: 'Claude Haiku: fast, careful, very cheap.', best: 'Claude Sonnet: the most natural answers.' };
const perAnswerText = (usd) => (usd <= 0 ? 'free' : usd < 0.001 ? 'under 0.1 cent per answer' : `about ${(usd * 100).toFixed(usd < 0.01 ? 2 : 1)} cents per answer`);
async function showPlans() {
  const { plans, chosen } = await api.aiPlans();
  document.querySelectorAll('#aiPlan button').forEach((b) => b.classList.toggle('on', b.dataset.plan === chosen));
  const p = plans[chosen];
  $('aiPlanNote').textContent = chosen && p && p.smart
    ? `${PLAN_TEXT[chosen]} Answers from ${p.smartName.replace(/\s*\(.*\)$/, '').split(',')[0]}, ${perAnswerText(p.usd)}. If it runs out of credit, the backup AI answers instead.`
    : !(plans.cheapest.smart || plans.balanced.smart || plans.best.smart) ? 'Pick one and the app chooses the AIs for you. Add a key in the Keys section to see prices.'
    : `Pick one and the app chooses the AIs for you. Save money is ${perAnswerText(plans.cheapest.usd)}, Balanced ${perAnswerText(plans.balanced.usd)}, Best answers ${perAnswerText(plans.best.usd)}.`;
}
document.querySelectorAll('#aiPlan button').forEach((b) => b.addEventListener('click', async () => {
  const r = await api.setAiPlan(b.dataset.plan);
  if (!r.ok) { warn(r.error, 'settings'); return; }
  showPlans();
}));
$('triggerMouseButton').addEventListener('change', () => save({ triggerMouseButton: Number($('triggerMouseButton').value) }));
$('liveAuto').addEventListener('change', () => save({ alwaysAnswer: $('liveAuto').checked }));
$('liveHideHead').addEventListener('change', () => save({ hideHeadline: $('liveHideHead').checked }));
$('liveExpand').addEventListener('change', () => save({ expandPoints: $('liveExpand').checked }));
$('resetCaptions').addEventListener('click', () => save({ overlay: { x: null, y: null, width: 620, lines: 3, buttonX: null, buttonY: null } }));
$('liveEcho').addEventListener('change', () => save({ echoFilter: $('liveEcho').checked }));
$('keyterms').addEventListener('change', () => save({ keyterms: $('keyterms').value }));
// ---------- money spent ----------
const SPEND_NAMES = { claude: 'Claude', openai: 'ChatGPT (OpenAI)', gemini: 'Gemini', groq: 'Groq', deepgram: 'Deepgram (hearing the call)' };
const money = (n) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${(n || 0).toFixed(2)}`);
async function showSpending() {
  const s = await api.spending(); if (!s) return;
  const rows = Object.entries(s.byAi).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  $('spendBox').innerHTML = `<div class="spendtop"><div><b>${money(s.total)}</b><span>In total</span></div><div><b>${money(s.month)}</b><span>This month</span></div><div><b>${money(s.today)}</b><span>Today</span></div></div>
    ${rows.length ? `<div class="spendrows">${rows.map(([k, v]) => `<div class="row"><span>${esc(SPEND_NAMES[k] || k)}</span><span class="muted">${money(v)}</span></div>`).join('')}</div>` : ''}
    ${s.since ? `<p class="muted small">Counting since ${new Date(s.since).toLocaleDateString()}.</p>` : ''}`;
}
window.showSpending = showSpending;
showSpending();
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

// ---------- Settings layout: a list of sections on the left, one section on the right (like macOS and Linear) ----------
const SET_SECS = [...document.querySelectorAll('#setNav [data-sec]')].map((b) => b.dataset.sec);
const foldWasOpen = new Map(); // folds that search opened, so they close again after
function setSection(name, focus = false) {
  if (!SET_SECS.includes(name)) name = SET_SECS[0];
  if ($('setSearch').value) { $('setSearch').value = ''; filterSettings(''); }
  document.querySelectorAll('#setNav [data-sec]').forEach((b) => {
    const on = b.dataset.sec === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  document.querySelectorAll('#setBody .setsec').forEach((s) => s.classList.toggle('on', s.dataset.sec === name));
  try { localStorage.setItem('rmSetSec', name); } catch { /* ignore */ }
  const c = document.querySelector('.content'); if (c) c.scrollTop = 0;
}
window.setSection = setSection;
// Search shows every matching row from every section. Folds with a match open while you search.
function filterSettings(raw) {
  const q = raw.trim().toLowerCase(); const body = $('setBody'); let any = false;
  body.classList.toggle('searching', Boolean(q));
  const has = (el) => Boolean(el) && el.textContent.toLowerCase().includes(q);
  body.querySelectorAll('.setsec').forEach((sec) => {
    const secHit = q && has(sec.querySelector('.sethead')); let secAny = false;
    sec.querySelectorAll('.setgroup').forEach((g) => {
      const title = g.previousElementSibling && g.previousElementSibling.matches('.setgtitle') ? g.previousElementSibling : null;
      const gHit = secHit || (q && has(title)); let gAny = false;
      g.querySelectorAll('.setrow').forEach((r) => {
        const hit = !q || gHit || has(r); r.classList.toggle('nomatch', !hit);
        if (hit && !r.hidden) gAny = true;
      });
      g.querySelectorAll('details.setfold').forEach((d) => {
        const inside = [...d.querySelectorAll('.setrow')].some((r) => !r.classList.contains('nomatch')) || (q && has(d.querySelector('summary')));
        d.classList.toggle('nomatch', Boolean(q) && !inside && !gHit);
        if (q && inside && !d.open) { foldWasOpen.set(d, false); d.open = true; }
        if (!q && foldWasOpen.has(d)) { d.open = foldWasOpen.get(d); foldWasOpen.delete(d); }
        if (q && inside) gAny = true;
      });
      g.classList.toggle('nomatch', Boolean(q) && !gAny); if (title) title.classList.toggle('nomatch', Boolean(q) && !gAny);
      if (gAny) secAny = true;
    });
    sec.classList.toggle('found', Boolean(q) && secAny); if (secAny) any = true;
  });
  $('setNoMatch').hidden = !q || any;
}
document.querySelectorAll('#setNav [data-sec]').forEach((b) => b.addEventListener('click', () => setSection(b.dataset.sec)));
$('setNav').addEventListener('keydown', (e) => { // arrow keys move through the list
  const i = SET_SECS.indexOf(document.activeElement && document.activeElement.dataset.sec); if (i < 0) return;
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!step) return;
  e.preventDefault(); setSection(SET_SECS[(i + step + SET_SECS.length) % SET_SECS.length], true);
});
$('setSearch').addEventListener('input', () => filterSettings($('setSearch').value));
$('setSearch').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('setSearch').value = ''; filterSettings(''); } });
let savedSec = 'general'; try { savedSec = localStorage.getItem('rmSetSec') || 'general'; } catch { /* ignore */ }
setSection(savedSec);
// "Go to Settings" for a missing key opens the Keys section.
$('warn').addEventListener('click', (e) => { if (e.target.id === 'warnGo' && /key/i.test(warnMsg)) setSection('keys'); });
$('readiness').addEventListener('click', (e) => { if (e.target.closest('[data-go="settings"]')) setSection('keys'); });
// The Codex logo's color comes from a gradient with a fixed id. The same logo also sits in hidden menus,
// and a gradient inside a hidden copy paints nothing, so the logo looked like an empty square. Give it its own id.
document.querySelectorAll('#tab-settings [data-logo="codex"] svg').forEach((svg, i) => {
  svg.querySelectorAll('[id]').forEach((el) => {
    const old = el.id; el.id = `${old}-set${i}`;
    svg.querySelectorAll(`[fill="url(#${old})"]`).forEach((x) => x.setAttribute('fill', `url(#${el.id})`));
  });
});

// Key recorder: click the box, press a key. Turns it into an Electron accelerator. Backspace clears it.
const NAMES = { ' ': 'Space', ScrollLock: 'Scrolllock', NumLock: 'Numlock', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc' };
for (const id of ['triggerAccelerator', 'panicAccelerator', 'expandAccelerator', 'nextMatchAccelerator']) {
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
let KEYS = {};
async function refreshKeys() {
  const k = await api.keyStatus(); KEYS = k;
  const h = await api.keyHints();
  const tag = (name, need) => (k[name] ? `(saved: ${h[name]})` : need ? '(needed)' : '(optional)');
  $('kA').textContent = tag('anthropic', true); $('kD').textContent = tag('deepgram', S ? S.sttEngine === 'deepgram' : true);
  $('kG').textContent = tag('gemini'); $('kO').textContent = tag('openai'); $('kQ').textContent = tag('groq');
  if (S && Object.keys(CATALOG).length) renderArenaPicks();
  refreshHome();
  const needDg = S && S.sttEngine === 'deepgram' && !k.deepgram;
  warn(!k.anthropic ? 'Add your Claude API key in Settings to start.' : needDg ? 'Add your Deepgram key, or switch speech-to-text to "On this laptop (free)" in Settings.' : '', 'settings');
}
$('saveKeys').addEventListener('click', async () => {
  for (const [name, id] of [['anthropic', 'keyAnthropic'], ['deepgram', 'keyDeepgram'], ['gemini', 'keyGemini'], ['openai', 'keyOpenai'], ['groq', 'keyGroq']]) {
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
  const read = (f) => (f.chars == null ? 'reading...' : f.chars ? `read ${f.chars.toLocaleString()} letters` : 'no text found (a scan? attach a screenshot instead)');
  $('kFiles').innerHTML = files.length ? files.map((f) => `<div class="row"><span>${esc(f.name)}</span><span class="muted">${(f.bytes / 1024).toFixed(0)} KB · ${read(f)}</span><button class="ghost" data-rm="${esc(f.name)}">Remove</button></div>`).join('') : 'No files yet';
  $('kFiles').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => showFiles(await api.removeKnowledge(b.dataset.rm))));
  $('kNote').textContent = total > 3 * 1024 * 1024 ? 'Large files slow the first answer. Keep only what you need for calls.' : '';
}
$('addFiles').addEventListener('click', async () => {
  const r = await api.addKnowledge(); showFiles(r.files);
  if (r.skipped.length) $('kNote').textContent = `Skipped ${r.skipped.join(', ')}. Save Word files as PDF first.`;
});
$('copyDiag').addEventListener('click', async () => {
  $('copyDiag').disabled = true;
  try { await api.copyDiagnostics(); $('diagState').textContent = 'Copied. Paste it in your message to us.'; }
  catch { $('diagState').textContent = 'Could not copy. Try again.'; }
  finally { $('copyDiag').disabled = false; setTimeout(() => { $('diagState').textContent = ''; }, 6000); }
});
$('copyPrompt').addEventListener('click', () => {
  $('exportPrompt').select(); document.execCommand('copy');
  $('copied').textContent = 'Copied'; setTimeout(() => { $('copied').textContent = ''; }, 2000);
});
api.listKnowledge().then(showFiles);
// Get the audio engine ready a moment after the window opens (the mic stays off), so Start is quick.
setTimeout(() => { Capture.warm().catch(() => {}); }, 600);

// ---------- call ----------
// Start call: the mic and their audio start opening the moment she clicks, while she reads the "Before you start"
// check (opening a mic on Windows can take over a second). Nothing is sent anywhere until she clicks Start;
// Cancel turns them off again. With "Don't ask me again" ticked, the call starts right away.
let consentGoing = false;
let goPending = false; // Start was clicked in the check and the interview pick is being saved (a few ms): a second click waits
$('callBtn').addEventListener('click', () => {
  if (goPending) return;
  if (inCall || starting) { stopCall(); return; }
  if (Capture.streams.length) { warn('Stop the sample recording first.'); return; }
  Capture.open();
  // One question first: which interview is this? (Its answer holds for this call only.)
  // Sales calls have no interview, so there is nothing to ask.
  const ask = S.mode !== 'sales' && window.IV;
  if (S && S.consentRemembered) {
    if (!ask) { beginCall(); return; }
    window.IV.renderCallPick($('callPickBox')); consentGoing = false; $('callPickDlg').showModal(); $('callPickGo').focus(); return;
  }
  $('interviewNote').hidden = S.mode !== 'interview-practice';
  $('consentPick').hidden = !ask; if (ask) window.IV.renderCallPick($('consentPick'));
  $('consentOk').checked = false; $('consentRemember').checked = false; $('consentGo').disabled = true;
  consentGoing = false; $('consent').showModal();
});
$('consentOk').addEventListener('change', () => { $('consentGo').disabled = !$('consentOk').checked; });
$('consentCancel').addEventListener('click', () => $('consent').close());
// Closed without Start (Cancel or Esc): the mic that was opening early goes off.
for (const d of ['consent', 'callPickDlg']) $(d).addEventListener('close', () => { if (!consentGoing && !inCall && !starting) { Capture.stop(); window.IV?.clearPreselect(); } });
$('consentGo').addEventListener('click', async () => {
  if (goPending) return;
  consentGoing = true; goPending = true; $('consent').close();
  try {
    if ($('consentRemember').checked) save({ consentRemembered: true });
    if (!$('consentPick').hidden) await window.IV.applyCallPick($('consentPick'));
  } finally { goPending = false; }
  beginCall();
});
$('callPickCancel').addEventListener('click', () => $('callPickDlg').close());
$('callPickGo').addEventListener('click', async () => {
  if (goPending) return;
  consentGoing = true; goPending = true; $('callPickDlg').close();
  try { await window.IV.applyCallPick($('callPickBox')); } finally { goPending = false; }
  beginCall();
});
$('consentAgain').addEventListener('click', () => save({ consentRemembered: false }));
// "Live" shows as soon as the mic works. The speech service keeps the first seconds until it is connected.
let starting = false;
const callMeter = (sp, lv) => $(sp === 'me' ? 'lvMe' : 'lvThem').style.setProperty('--lv', `${Math.min(100, lv * 300)}%`);
let startRun = 0; // Cancel (or End call) while a call is still starting bumps this, so the start stops where it is
async function beginCall() {
  if (starting || inCall) return;
  starting = true; const t0 = performance.now(); const run = ++startRun;
  const cancelled = () => run !== startRun;
  $('callState').textContent = 'Starting your mic...'; $('callBtn').textContent = 'Cancel';
  document.body.classList.add('incall'); // the call buttons and the bank picker show right away
  try {
    // The call in the app first (a few ms; the captions and the button appear now), then the mic that is already opening,
    // so no sound is lost before the call is ready for it.
    const r = await api.startCall();
    const ipcMs = performance.now() - t0;
    if (cancelled()) { if (r.ok) await api.stopCall(); return; } // she clicked Cancel meanwhile: never open the mic again
    if (!r.ok) {
      Capture.stop(); setLive(false);
      warn(r.error); if (/key|Settings|model/i.test(r.error || '')) showTab('settings'); return;
    }
    warn(r.warning || '');
    interim.me = null; interim.them = null; // lines from the last call are gone
    $('transcript').innerHTML = '';
    $('tips').innerHTML = '<span class="muted">Tips show here after you answer a question.</span>';
    $('matchLine').hidden = true;
    const c = await Capture.start(callMeter, { onWarn: (t) => warn(t) }).then((ok) => ({ ok }), (e) => ({ ok: false, error: e }));
    if (c.ok && cancelled()) { Capture.stop(); await api.stopCall(); return; }
    if (c.ok) { setLive(true); api.perf('call.live', { ms: performance.now() - t0, ipc: ipcMs, at: Date.now() }); }
    else {
      Capture.stop(); setLive(false); await api.stopCall();
      if (c.error) warn(`Could not capture audio: ${c.error.message}`);
    }
  } catch (e) { Capture.stop(); setLive(false); warn(e?.message || 'The call could not start.'); } finally { starting = false; }
}
$('askBtn').addEventListener('click', () => api.trigger());
$('expandBtn').addEventListener('click', () => api.expand());
$('nextMatchBtn').addEventListener('click', () => api.nextMatch());
$('recapBtn').addEventListener('click', () => { closeCallMore(); api.recap(); });
$('shorterBtn').addEventListener('click', () => { closeCallMore(); api.shorter(); });
// More: What they asked and Shorter sit in a small menu on smaller windows (on wide windows they show in the bar).
function closeCallMore() { $('callMore').classList.remove('open'); $('callMoreBtn').setAttribute('aria-expanded', 'false'); }
$('callMoreBtn').addEventListener('click', (e) => {
  e.stopPropagation(); const open = !$('callMore').classList.contains('open');
  $('callMore').classList.toggle('open', open); $('callMoreBtn').setAttribute('aria-expanded', String(open));
  if (open) { const first = $('callMoreList').querySelector('button:not([hidden])'); if (first) first.focus(); }
});
document.addEventListener('click', (e) => { if (!$('callMore').contains(e.target)) closeCallMore(); });
$('callMore').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('callMore').classList.contains('open')) { closeCallMore(); $('callMoreBtn').focus(); } });
document.querySelectorAll('#cueMode button').forEach((b) => b.addEventListener('click', () => save({ cueMode: b.dataset.cue })));

// ---------- add-ons ----------
function showAddons(s) {
  $('recapBtn').hidden = !s.addonChips; $('shorterBtn').hidden = !s.addonChips; $('callMore').classList.toggle('none', !s.addonChips);
  $('cueModeRow').hidden = !s.addonCueCards;
  document.querySelectorAll('#cueMode button').forEach((b) => b.classList.toggle('on', b.dataset.cue === (s.cueMode || 'full')));
  $('ivRoundTypeWrap').hidden = !s.addonRoundModes;
  if (lastBrief !== Boolean(s.addonBrief)) { lastBrief = Boolean(s.addonBrief); renderBrief(s); }
}
// Before you join: a calm summary card for the interview that is next (or picked for this call).
async function renderBrief(s = S) {
  const boxes = [$('homeBrief'), $('liveBrief')];
  if (!s || !s.addonBrief) { boxes.forEach((b) => { b.hidden = true; }); return; }
  let b = null; try { b = await api.iv.brief(); } catch { b = null; }
  if (!b) { boxes.forEach((x) => { x.hidden = true; }); return; }
  const when = b.when ? new Date(b.when).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const list = (items) => `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const html = `<h2>Before you join</h2>
    <p class="brieftop"><b>${esc(b.company)}</b> · ${esc(b.stage)}${b.interviewer ? ` · with ${esc(b.interviewer)}` : ''}${when ? ` · ${esc(when)}` : ''}</p>
    <div class="briefgrid">
      ${b.tips.length ? `<div><h3>From last time</h3>${list(b.tips)}</div>` : ''}
      ${b.stories.length ? `<div><h3>Your top stories</h3>${list(b.stories.map((x) => x.number ? `${x.title} (${x.number})` : x.title))}</div>` : ''}
      ${b.askThem.length ? `<div><h3>Ask them</h3>${list(b.askThem)}</div>` : ''}
    </div>
    <p class="muted small">Breathe. Lead with the point. You know this.</p>`;
  boxes.forEach((x) => { x.innerHTML = html; x.hidden = false; });
}

$('expandBtn').disabled = true;
$('askBtn').textContent = 'Answer now'; $('askBtn').disabled = true; $('askBtn').title = 'Start a call first';
$('recapBtn').disabled = true; $('shorterBtn').disabled = true;

async function stopCall() { startRun++; Capture.stop(); setLive(false); await api.stopCall(); }
function setLive(on) {
  inCall = on; $('callBtn').textContent = on ? 'End call' : 'Start call'; $('homeStart').textContent = on ? 'End call' : 'Start call';
  $('askBtn').disabled = !on; $('askBtn').title = on ? 'Show an answer to their last question now (Right Ctrl)' : 'Start a call first'; $('expandBtn').disabled = !on;
  $('callState').textContent = on ? 'Live' : 'Not in a call'; $('callState').classList.toggle('live', on);
  document.body.classList.toggle('incall', on); // during a call, Answer now and End call stay on every page
  $('recapBtn').disabled = !on; $('shorterBtn').disabled = !on; if (!on) closeCallMore();
  $('transcriptEmpty').hidden = on || $('transcript').childElementCount > 0;
  if (!on) $('nextMatchBtn').hidden = true;
  window.IV?.reload(); // the call's interview shows during the call and is cleared after it
}

// The call ended from the app side (for example the window closed): turn the mic off.
api.onCapture((c) => { if (c.stop) { Capture.stop(); setLive(false); } });

// ---------- live data ----------
const interim = { me: null, them: null };
api.onTranscript((t) => {
  const box = $('transcript'); const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  if (!interim[t.speaker]) {
    const el = document.createElement('div'); el.className = `line ${t.speaker}`;
    el.innerHTML = `<b>${t.speaker === 'me' ? 'You' : 'Them'}</b><span></span>`;
    box.appendChild(el); interim[t.speaker] = el;
  }
  const el = interim[t.speaker]; $('transcriptEmpty').hidden = true;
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

// The answer comes in two parts: a headline (fast model) and the script below it (smart model).
let headText = ''; let bodyText = '';
const showAnswer = (extra = '') => { $('answer').textContent = `${headText}${bodyText ? `\n\n${bodyText}` : ''}${extra}` || '...'; };
api.onAnswer((a) => {
  $('answer').classList.remove('muted'); // real text: full contrast
  if (a.state === 'start') { headText = ''; bodyText = ''; $('answer').textContent = a.heard ? `Heard: ${a.heard}\n\n...` : '...'; }
  if ((a.state === 'start' && a.source !== 'recap') || (a.state === 'error' && a.match)) showMatch(a.match);
  if (a.state === 'head') { headText += a.text; showAnswer(); }
  if (a.state === 'body') { bodyText += a.text; showAnswer(); }
  if (a.state === 'done') {
    const check = a.unchecked && a.unchecked.length ? `\nCheck these numbers: ${a.unchecked.join(', ')}` : '';
    // A saved answer: the match line above already says where it came from, so it is not repeated here.
    const part = a.partial && a.partial !== 'recap' && !$('matchLine').classList.contains('hit') ? a.partial : '';
    if (check || part) showAnswer(`\n${check}${part ? `\n${part}` : ''}`);
  }
  if (a.state === 'fallback') $('answer').textContent = `${a.text ? `From your notes: ${a.text}` : 'Nothing in your notes matches.'}\n\n(${a.reason || 'offline'})`;
  if (a.state === 'error') $('answer').textContent = a.text;
});

// Why this answer: which saved question matched (and how closely), or the closest one when none did.
function showMatch(m) {
  const el = $('matchLine');
  if (!m) { el.hidden = true; $('nextMatchBtn').hidden = true; return; }
  el.hidden = false; el.classList.toggle('hit', Boolean(m.matched));
  const q = (t) => `<b>${esc(t.length > 120 ? `${t.slice(0, 117)}...` : t)}</b>`;
  const of = m.total > 1 ? ` · ${m.n + 1} of ${m.total}` : '';
  // "ASP · Tell me about yourself · 92%", then where it came from.
  el.innerHTML = m.matched
    ? `${q(`${m.line || `${m.question} · ${m.pct}%`}${of}`)}${m.from === 'me' ? ' · heard in your voice' : ''}${m.where ? `<br>${esc(m.where)}${m.kind === 'draft' ? '. Keep it on the Interview page to make it yours.' : ''}` : ''}`
    : `${m.viaNext ? 'New AI answer. ' : ''}${m.question ? `No saved answer matched. Closest ${q(m.question)} (${m.pct}%)` : 'No saved answers to match yet.'}`;
  const btn = $('nextMatchBtn');
  btn.hidden = !inCall || !(m.matched || m.total);
  btn.textContent = m.matched && m.n + 1 >= m.total ? 'Fresh AI answer' : 'Next match';
}

api.onNudge((n) => {
  const el = document.createElement('div'); el.className = 'tip';
  el.textContent = `${n.nudge}${n.line ? ` · Try: ${n.line}` : ''}`;
  if ($('tips').querySelector('.muted')) $('tips').innerHTML = '';
  $('tips').prepend(el);
});

let sttWarned = false;
api.onStatus((st) => {
  if (st.keyHeard) { $('trigNotes').textContent = `Your answer key works. Heard it at ${new Date(st.keyHeard).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}.${inCall ? '' : ' Start a call to get answers.'}`; if (!inCall) warn('Your answer key works. Start a call first to get answers.'); return; }
  if (st.triggers) $('trigNotes').textContent = st.triggers.length ? st.triggers.join('. ') : (st.hasHook ? 'All triggers ready.' : '');
  if (st.model) $('modelState').textContent = st.model.stage === 'download' ? `Downloading ${st.model.pct}%` : st.model.stage === 'unpack' ? 'Unpacking...' : 'Checking...';
  if (st.catalog) buildModelMenus(st.catalog);
  if (st.modelChanges && st.modelChanges.length) warn(`Some AI models were retired, so RecordMee switched to current ones: ${st.modelChanges.join(', ')}.`);
  if (st.update) showUpdate(st.update);
  if (st.stt) {
    const who = st.stt.speaker === 'me' ? 'your mic' : 'their audio';
    if (st.stt.status.startsWith('error')) { sttWarned = true; warn(`Listening to ${who}: ${st.stt.status.replace(/^error:\s*/, '')}`); }
    else if (st.stt.status.startsWith('connected') && sttWarned) { sttWarned = false; warn(''); } // fixed itself
  }
});

// ---------- call reports: the newest call shows first; pick any earlier call from the list ----------
var reportLoading = false; // var: showTab may run before this line
let CALLS = []; let callId = '';
const callWhen = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// Call reports: a list of cards; click one to open it, "All call reports" goes back.
function callView(detail) { $('callListView').hidden = detail; $('callDetailView').hidden = !detail; }
async function showCalls(pick, open = false) {
  CALLS = await api.callsList();
  if (pick && CALLS.some((c) => c.id === pick)) callId = pick;
  if (!CALLS.some((c) => c.id === callId)) callId = '';
  renderCallCards();
  if (open && callId) { callView(true); showCall(callId); } else callView(false);
}
// One row per call, in groups: Real interviews first, then Practice (then other calls), each newest first.
// Search looks at the name, the summary and the date. The tag on each row switches Practice and Real interview.
const OUTCOME_WORD = { next: 'Moved on', rejected: "Didn't move on", offer: 'Got the job 🎉' };
const callGroup = (c) => (c.kind === 'real' ? 'real' : c.mode === 'sales' ? 'other' : 'practice');
function callRow(c) {
  const real = c.kind === 'real'; const canTag = !c.broken && c.mode !== 'sales';
  const meta = `${esc(callWhen(c.startedAt))}${CALLS[0].id === c.id ? ' · latest' : ''}${c.broken ? '' : ` · ${c.words.toLocaleString()} words`}${c.outcome ? ` · ${OUTCOME_WORD[c.outcome] || ''}` : ''}`;
  const tag = canTag ? `<button type="button" class="kindtoggle ${real ? 'real' : 'practice'}" data-kind-toggle="${real ? 'real' : 'practice'}" aria-label="${real ? 'Real interview' : 'Practice'}. Click to mark it as ${real ? 'practice' : 'a real interview'}." title="Click to mark it as ${real ? 'practice' : 'a real interview'}">${real ? 'Real interview' : 'Practice'}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4h7.5M7.5 2l2 2-2 2M10 8H2.5M4.5 6l-2 2 2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : '<span></span>';
  return `<div class="callcard ${c.id === callId ? 'on' : ''}" data-call="${esc(c.id)}">
      <button type="button" class="callopen" title="${esc(c.title)}"><b class="ctitle">${esc(c.title)}</b></button>
      <span class="cmeta muted small">${meta}</span>${tag}
      ${c.summary ? `<span class="small sum">${esc(c.summary)}</span>` : ''}</div>`;
}
function renderCallCards(focusId) {
  const term = $('callSearch').value.trim().toLowerCase();
  const minW = Number($('fWords').value) || 0; const from = $('fFrom').value; const to = $('fTo').value;
  const list = CALLS.filter((c) => (!term || `${c.title} ${c.summary} ${callWhen(c.startedAt)}`.toLowerCase().includes(term))
    && ((c.kind === 'real' && $('fReal').checked) || (c.kind !== 'real' && $('fPractice').checked))
    && (c.words || 0) >= minW && (!from || String(c.startedAt).slice(0, 10) >= from) && (!to || String(c.startedAt).slice(0, 10) <= to));
  const filtered = minW || from || to || !$('fReal').checked || !$('fPractice').checked;
  $('callFilterBtn').textContent = filtered ? 'Filters on' : 'Filters'; $('callFilterBtn').classList.toggle('active', filtered);
  const groups = [['real', 'Real interviews'], ['practice', 'Practice'], ['other', 'Other calls']]
    .map(([k, name]) => [name, list.filter((c) => callGroup(c) === k)]).filter(([, l]) => l.length);
  $('callCards').innerHTML = list.length ? groups.map(([name, l]) => `<section class="callgroup"><h3>${name} <span class="muted">${l.length}</span></h3><div class="callrows">${l.map(callRow).join('')}</div></section>`).join('')
    : `<p class="muted small">${CALLS.length ? 'No calls match that search.' : 'No calls yet. Your calls show here after they end.'}</p>`;
  $('callCards').querySelectorAll('[data-call]').forEach((b) => {
    b.addEventListener('click', () => { callId = b.dataset.call; callView(true); showCall(callId); });
  });
  $('callCards').querySelectorAll('[data-kind-toggle]').forEach((t) => t.addEventListener('click', (e) => { e.stopPropagation(); tagFromList(t.closest('[data-call]').dataset.call); }));
  if (typeof focusId === 'string') { const t = [...$('callCards').querySelectorAll('[data-call]')].find((x) => x.dataset.call === focusId); if (t && t.querySelector('[data-kind-toggle]')) t.querySelector('[data-kind-toggle]').focus(); }
}
// Switch a call between Practice and Real interview right from the list. It moves to its group at once.
async function tagFromList(id) {
  const c = CALLS.find((x) => x.id === id); if (!c) return;
  const kind = c.kind === 'real' ? 'practice' : 'real'; const was = c.kind;
  c.kind = kind; renderCallCards(id);
  const r = await api.callTag(id, kind);
  if (!r || !r.ok) { c.kind = was; renderCallCards(id); warn((r && r.error) || 'Could not change the tag.'); return; }
  if (CALL && CALL.id === id) { CALL.kind = kind; renderKind(CALL); }
}
let CALL = null;
async function showCall(id) {
  const c = await api.callGet(id);
  if (!c) { CALL = null; $('callTitle').textContent = 'Damaged call file'; $('report').textContent = 'This call file could not be read. Your other calls are fine.'; $('callMeta').textContent = ''; ['callRename', 'callPdfBtn', 'callAnalyzeBtn', 'callTranscriptBox', 'callAnalysis', 'callLengths', 'callKindRow', 'callOutcome', 'callNextPick'].forEach((x) => { $(x).hidden = true; }); return; }
  CALL = c; $('callNextPick').hidden = true; $('callOutcome').hidden = false;
  $('callKindRow').hidden = c.mode === 'sales'; // real or practice is only for interviews
  $('callTitle').textContent = c.title; ['callRename', 'callPdfBtn', 'callAnalyzeBtn'].forEach((x) => { $(x).hidden = false; }); $('callRenameRow').hidden = true;
  renderAnalysis(c.analysis); renderOutcome(c); renderKind(c);
  $('report').classList.toggle('muted', !c.report);
  $('report').innerHTML = c.report ? window.mdLite(c.report) : '<p>No report for this call. Turn on "After-call report" in Settings to get one next time.</p>';
  $('callMeta').textContent = `${callWhen(c.startedAt)} · ${String(c.transcript).split(/\s+/).filter(Boolean).length.toLocaleString()} words`;
  $('callTranscriptBox').hidden = !c.transcript;
  renderTranscript();
}
// The transcript as turns. When every line came through your mic (so it all says ME), names are hidden,
// unless a free AI has guessed who said what.
function renderTranscript() {
  const lines = []; for (const l of String(CALL.transcript || '').split('\n')) { const m = l.match(/^(ME|THEM):\s?(.*)$/); if (m) lines.push({ who: m[1], text: m[2] }); else if (l.trim() && lines.length) lines[lines.length - 1].text += ` ${l.trim()}`; }
  const sp = CALL.speakers && CALL.speakers.length === lines.length ? CALL.speakers : null;
  const allMe = !sp && lines.every((x) => x.who === 'ME');
  const name = (w) => (w === 'ME' ? 'You' : 'Them');
  $('callTranscript').innerHTML = lines.map((x, i) => { const w = sp ? sp[i] : x.who; return `<p class="turn ${allMe ? '' : w === 'ME' ? 'me' : 'them'}">${allMe ? '' : `<b>${name(w)}${sp ? '*' : ''}</b> `}${esc(x.text)}</p>`; }).join('');
  // Your answers: how long each one was (at about 150 words a minute) and the words you used most.
  const mine = lines.filter((x, i) => (sp ? sp[i] : x.who) === 'ME').map((x) => x.text).filter((t) => t.split(/\s+/).length >= 8);
  if (!allMe && mine.length) {
    const secs = mine.map((t) => Math.round(t.split(/\s+/).length / 2.5));
    const fmt = (n) => (n >= 60 ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` : `${n} s`);
    const fill = (S && S.fillerWords) || []; const count = {};
    for (const t of mine) for (const f of fill) { const n = (t.toLowerCase().match(new RegExp(`\\b${f.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g')) || []).length; if (n) count[f] = (count[f] || 0) + n; }
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, n]) => `${w} ${n}`).join(', ');
    const long = secs.filter((x) => x > 120).length;
    $('callLengths').innerHTML = `<b>Your answers</b> · ${mine.length} answers · about ${fmt(Math.round(secs.reduce((a, b) => a + b, 0) / secs.length))} each · longest ${fmt(Math.max(...secs))}${long ? ` · <span class="warnword">${long} over 2 minutes</span>` : ''}${top ? ` · filler words ${esc(top)}` : ''}`;
    $('callLengths').hidden = false;
  } else $('callLengths').hidden = true;
  $('callWho').hidden = !(allMe || sp);
  $('callWho').textContent = sp ? 'Guess again' : 'Guess who said what (free AI)';
  $('callWhoState').textContent = sp ? '* Guessed by AI. It can be wrong.' : allMe ? 'Both voices came through your mic, so the app could not tell who spoke.' : '';
}
$('callWho').addEventListener('click', async () => {
  if (!CALL) return; $('callWho').disabled = true; $('callWhoState').textContent = 'Reading the transcript...';
  const r = await api.callSpeakers(CALL.id); $('callWho').disabled = false;
  if (!r.ok) { $('callWhoState').textContent = ''; warn(r.error); return; }
  CALL.speakers = r.speakers; renderTranscript();
});
function startRename() { $('callRenameRow').hidden = false; $('callRenameInput').value = CALL?.title || ''; $('callRenameInput').focus(); $('callRenameInput').select(); }
async function saveRename() {
  if (!CALL) return; const r = await api.callRename(CALL.id, $('callRenameInput').value);
  if (!r.ok) { warn(r.error); return; } $('callRenameRow').hidden = true; showCalls(CALL.id, true); // stay on this call
}
$('callRename').addEventListener('click', startRename);
$('callBack').addEventListener('click', () => { callView(false); renderCallCards(); });
$('callPdfBtn').addEventListener('click', async () => {
  if (!CALL) return; const b = $('callPdfBtn'); b.disabled = true; b.textContent = 'Making it...';
  const r = await api.callPdf(CALL.id); b.disabled = false; b.textContent = 'Make into PDF'; if (!r.ok) warn(r.error);
});
// What the app learned from this call (Find questions and tips runs by itself after each call, or with the button).
function renderAnalysis(a) {
  $('callAnalysis').hidden = !a;
  if (!a) return;
  $('callAnalysis').innerHTML = `<b>What the app learned from this call</b>
    <p class="small">${a.learned.lines} strong lines and ${a.learned.notes} style notes went to My voice${a.learned.samples ? `, plus ${a.learned.samples} of your real answers as voice samples` : ''}. ${a.addedQuestions ? `${a.addedQuestions} questions (the ones they asked, plus likely next ones) were added to your interview, with what you said as a sample.` : ''}</p>
    ${(a.improve || []).length ? `<b>What to work on</b><ul>${a.improve.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
}
// How did it go? One tap. It moves the interview along and teaches the AI what works for you.
const OUTCOME_NOTE = { next: 'Nice! The interview moved to its next round, and the app learned what worked.', rejected: "Sorry. The app will learn from this so it doesn't happen again.", offer: 'Congratulations! 🎉' };
function renderOutcome(c) {
  $('callOutcome').hidden = !c || c.mode !== 'interview-practice';
  document.querySelectorAll('#callOutcome [data-co]').forEach((b) => b.classList.toggle('on', Boolean(c) && b.dataset.co === c.outcome));
  $('callOutcomeNote').textContent = c && c.outcome ? (c.analysis ? OUTCOME_NOTE[c.outcome] : `${OUTCOME_NOTE[c.outcome]} Click Find questions and tips so the app can learn from it.`.replace('and the app learned what worked. ', '')) : '';
}
// Real interview or Practice (set by itself when the call started; tap to change)
function renderKind(c) { document.querySelectorAll('#callKind [data-kind]').forEach((b) => b.classList.toggle('on', Boolean(c) && b.dataset.kind === c.kind)); }
document.querySelectorAll('#callKind [data-kind]').forEach((b) => b.addEventListener('click', async () => {
  if (!CALL) return; const r = await api.callTag(CALL.id, b.dataset.kind); if (!r.ok) { warn(r.error); return; }
  CALL.kind = b.dataset.kind; renderKind(CALL); const c = CALLS.find((x) => x.id === CALL.id); if (c) c.kind = CALL.kind; renderCallCards();
}));
async function setCallOutcome(next, stage) {
  const r = await api.callOutcome(CALL.id, next, stage); if (!r.ok) { warn(r.error); return; }
  $('callNextPick').hidden = true; CALL.outcome = next; renderOutcome(CALL); window.IV && window.IV.reload(); showTally();
  if (next === 'next') { const st = await api.iv.state(); const iv = st.interviews.find((x) => x.id === CALL.ivId); window.celebrate({ title: 'Congratulations!', text: iv ? `You made it to the ${st.stages[iv.stage] || 'next round'} at ${iv.company}. All that prep paid off!` : 'You made it to the next round. All that prep paid off!' }); }
  if (next === 'offer') window.celebrate({ title: 'You got the job!', text: 'Congratulations! You earned every bit of this.' });
}
document.querySelectorAll('#callOutcome [data-co]').forEach((b) => b.addEventListener('click', async () => {
  if (!CALL) return; const next = CALL.outcome === b.dataset.co ? '' : b.dataset.co; // tap again to undo
  if (next !== 'next') { setCallOutcome(next); return; }
  // Moved on: pick the next round (the final round is first, since it's the most common next step after a screen)
  const st = await api.iv.state(); const iv = st.interviews.find((x) => x.id === CALL.ivId);
  if (!iv) { setCallOutcome('next'); return; }
  const keys = Object.keys(st.stages); const order = ['final', ...keys.filter((k) => k !== 'final' && k !== iv.stage)];
  $('callNextStage').innerHTML = order.map((k) => `<option value="${k}">${esc(st.stages[k])}</option>`).join('');
  $('callNextPick').hidden = false;
}));
$('callNextGo').addEventListener('click', () => setCallOutcome('next', $('callNextStage').value));
async function showTally() {
  const t = await api.callTally(); const n = t.next + t.rejected + t.offer;
  const text = n ? `So far ${t.next + t.offer} moved on, ${t.rejected} didn't${t.offer ? `, ${t.offer} offer${t.offer === 1 ? '' : 's'} 🎉` : ''}.` : '';
  $('callTally').textContent = text; $('ivTally').textContent = text; $('ivTally').hidden = !text;
}
showTally();
$('callAnalyzeBtn').addEventListener('click', async () => {
  if (!CALL) return; const b = $('callAnalyzeBtn'); b.disabled = true; b.textContent = 'Analyzing...';
  const r = await api.callAnalyze(CALL.id); b.disabled = false; b.textContent = 'Find questions and tips';
  if (!r.ok) { warn(r.error); return; } renderAnalysis(r); CALL.analysis = r; renderOutcome(CALL); window.IV && window.IV.reload();
});
api.onCallAnalyzed((d) => { if (CALL && d.file && d.file.endsWith(CALL.id)) renderAnalysis(d); window.IV && window.IV.reload(); });
$('callRenameSave').addEventListener('click', saveRename);
$('callRenameCancel').addEventListener('click', () => { $('callRenameRow').hidden = true; });
$('callRenameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveRename(); if (e.key === 'Escape') $('callRenameRow').hidden = true; });
$('callSearch').addEventListener('input', renderCallCards);
$('callFilterBtn').addEventListener('click', () => { $('callFilters').hidden = !$('callFilters').hidden; });
['fReal', 'fPractice', 'fWords', 'fFrom', 'fTo'].forEach((id) => $(id).addEventListener('input', renderCallCards));
$('fClear').addEventListener('click', () => { $('fReal').checked = true; $('fPractice').checked = true; $('fWords').value = ''; $('fFrom').value = ''; $('fTo').value = ''; renderCallCards(); });
['brandHome', 'brandName'].forEach((id) => $(id).addEventListener('click', () => showTab('home')));
api.onReport((r) => {
  if (r.loading) {
    // A brand-new call: don't show the last call's name, buttons or transcript while its report is written.
    reportLoading = true; showTab('report'); CALL = null; callView(true);
    $('callTitle').textContent = 'New call'; $('callMeta').textContent = ''; $('report').textContent = 'Writing your report...';
    ['callRename', 'callRenameRow', 'callPdfBtn', 'callAnalyzeBtn', 'callTranscriptBox', 'callAnalysis', 'callLengths', 'callKindRow', 'callOutcome', 'callNextPick'].forEach((x) => { $(x).hidden = true; });
    return;
  }
  reportLoading = false; showTab('report'); showCalls(r.file ? r.file.split(/[\\/]/).pop() : '', true);
});

api.onSettings((s) => { fill(s); refreshHome(); });
// Load the list of AIs first, so the model menus have their options before settings fill them in.
let CATALOG = {}; let PRACTICED = 0;
function buildModelMenus(catalog) {
  CATALOG = catalog;
  for (const sel of document.querySelectorAll('.modelpick')) {
    const keep = sel.id === 'backupModel' ? '<option value="">None</option>' : '';
    sel.innerHTML = keep + Object.entries(catalog).map(([, c]) => `<optgroup label="${esc(c.name)}">${c.models.map((m) => `<option value="${esc(m)}">${esc((c.labels && c.labels[m]) || m)}</option>`).join('')}</optgroup>`).join('');
  }
  if (S) { fill(S); renderArenaPicks(); }
}
api.aiCatalog().then(({ catalog, version }) => {
  buildModelMenus(catalog); $('version').textContent = `Version ${version}`;
  return api.getSettings();
}).then((s) => { fill(s); refreshKeys(); renderArenaPicks(); renderBoard(); });

// ---------- library and prep packs ----------
let CAT = { chats: [], notes: [], folders: [], packs: [], activePack: '' };
let checked = new Set();

function allItems() {
  return [
    ...CAT.folders.map((f) => ({ ...f, kind: f.kind === 'claude-code' ? 'Claude Code' : 'Folder' })),
    ...CAT.notes.map((n) => ({ ...n, kind: 'Memory' })),
    ...CAT.chats.map((c) => ({ ...c, kind: 'Chat' })),
  ];
}

function showCatalog(cat) {
  CAT = cat;
  $('libSummary').textContent = cat.chats.length || cat.notes.length || cat.folders.length
    ? `${cat.chats.length} chats, ${cat.notes.length} project and memory notes, ${cat.folders.length} folders` : 'Nothing imported yet';
  $('libFolders').innerHTML = cat.folders.map((f) => `<div class="row small"><span>${esc(f.title)}</span><button class="ghost" data-folder="${esc(f.title)}">Remove</button></div>`).join('');
  $('libFolders').querySelectorAll('[data-folder]').forEach((b) => b.addEventListener('click', async () => showCatalog(await api.lib.removeFolder(b.dataset.folder))));
  const opts = cat.packs.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  // Topics with the same name get a number, so "spacex" saved twice doesn't look like one choice.
  const seen = {}; const named = cat.packs.map((p) => { seen[p.name] = (seen[p.name] || 0) + 1; return { ...p, shown: seen[p.name] > 1 ? `${p.name} (${seen[p.name]})` : p.name }; });
  $('activePack').innerHTML = `<option value="">All my chats (best for most calls)</option>${named.map((p) => `<option value="${esc(p.id)}">Only the topic ${esc(p.shown)}</option>`).join('')}`;
  $('activePack').value = cat.activePack || '';
  $('activePack').closest('label').hidden = !named.length; $('packNote').hidden = !named.length;
  const act = named.find((p) => p.id === cat.activePack);
  $('packNote').textContent = act ? `Only the chats in your "${act.shown}" topic are searched during calls. Topics are made on My facts, Claude chats.` : 'Live answers search all your imported Claude chats. You can narrow it to one topic here.';
  const pick = $('packPick').value;
  $('packPick').innerHTML = `<option value="">New topic</option>${opts}`;
  $('packPick').value = cat.packs.some((p) => p.id === pick) ? pick : '';
  renderItems();
}

function renderItems() {
  const f = $('packFilter').value.toLowerCase().trim();
  const items = allItems().filter((i) => !f || i.title.toLowerCase().includes(f));
  $('packItems').innerHTML = items.slice(0, 400).map((i) => `<label><input type="checkbox" data-id="${esc(i.id)}" ${checked.has(i.id) ? 'checked' : ''}><span class="kind">${i.kind}</span><span>${esc(i.title)}</span><span class="date">${i.date || ''}</span></label>`).join('')
    || '<p class="muted">Nothing yet. Import your Claude chats or add a folder.</p>';
  $('packItems').querySelectorAll('input').forEach((c) => c.addEventListener('change', () => { c.checked ? checked.add(c.dataset.id) : checked.delete(c.dataset.id); countChecked(); }));
  countChecked();
}
function countChecked() { $('packCount').textContent = `${checked.size} selected`; }

$('packFilter').addEventListener('input', renderItems);
$('checkShown').addEventListener('click', () => { $('packItems').querySelectorAll('input').forEach((c) => checked.add(c.dataset.id)); renderItems(); });
$('uncheckAll').addEventListener('click', () => { checked = new Set(); renderItems(); });
$('packPick').addEventListener('change', () => {
  const p = CAT.packs.find((x) => x.id === $('packPick').value);
  $('packName').value = p ? p.name : ''; checked = new Set(p ? p.items : []); renderItems();
});
$('savePack').addEventListener('click', async () => {
  const name = $('packName').value.trim(); if (!name) { $('packName').focus(); return; }
  const id = $('packPick').value || `pack-${Date.now()}`;
  const cat = await api.lib.savePack({ id, name, items: [...checked] });
  $('packPick').value = id; showCatalog(cat);
});
$('deletePack').addEventListener('click', async () => { if ($('packPick').value) { showCatalog(await api.lib.deletePack($('packPick').value)); checked = new Set(); $('packName').value = ''; renderItems(); } });
$('activePack').addEventListener('change', async () => showCatalog(await api.lib.setActive($('activePack').value)));

async function importChats(kind) {
  $('importMsg').textContent = 'Reading your export. Big exports can take a minute...';
  const r = await api.lib.importExport(kind);
  $('importMsg').textContent = r.canceled ? '' : r.ok ? `Done. You now have ${r.chats} chats in your library.` : '';
  if (r.ok === false) warn(r.error);
  showCatalog(await api.lib.catalog()); refreshHome();
}
$('importExport').addEventListener('click', () => importChats('files'));
$('importFolder').addEventListener('click', () => importChats('folder'));
$('addClaudeCode').addEventListener('click', async () => { const r = await api.lib.addFolder('claude-code'); if (r.ok === false) warn(r.error); showCatalog(await api.lib.catalog()); });
$('addFolder').addEventListener('click', async () => { await api.lib.addFolder('folder'); showCatalog(await api.lib.catalog()); });

let qTimer = null;
$('libQuery').addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(async () => {
    const r = await api.lib.test($('libQuery').value);
    $('libHits').innerHTML = r.hits.length
      ? `<p class="muted small">Found in ${r.ms} ms, searching ${r.pieces} pieces in the active pack.</p>${r.hits.map((h) => `<div class="hit"><b>${esc(h.title)}</b>${esc(h.text.slice(0, 500))}${h.text.length > 500 ? '...' : ''}</div>`).join('')}`
      : 'No matches in the active pack.';
  }, 250);
});

api.lib.catalog().then(showCatalog);

// ---------- free speech model ----------
async function modelState() {
  const m = await api.modelStatus();
  $('modelState').textContent = m.ready ? 'Installed. Speech-to-text can run free on this laptop.' : `Not installed (one-time ${m.sizeMB} MB download).`;
  $('dlModel').hidden = m.ready || !S || S.sttEngine !== 'local';
  $('modelState').hidden = !S || S.sttEngine !== 'local';
}
$('dlModel').addEventListener('click', async () => {
  $('dlModel').disabled = true;
  const r = await api.downloadModel();
  $('dlModel').disabled = false;
  if (!r.ok) warn(`Model download failed: ${r.error}`);
  modelState();
});
modelState();

// ---------- my facts ----------
$('factSheet').addEventListener('input', () => { factsDirty = true; $('factsSaved').textContent = 'Not saved yet'; });
$('saveFacts').addEventListener('click', async () => {
  factsDirty = false; await save({ factSheet: $('factSheet').value });
  $('factsSaved').textContent = 'Saved'; setTimeout(() => { $('factsSaved').textContent = ''; }, 2000);
});
$('draftFacts').addEventListener('click', async () => {
  if ($('factSheet').value.trim() && !confirm('Replace what is in the box with a new draft? (It is not saved until you click Save.)')) return;
  $('draftFacts').disabled = true; $('factsState').textContent = 'Reading your library. This takes about 30 to 60 seconds...';
  const r = await api.draftFacts();
  $('draftFacts').disabled = false;
  if (!r.ok) { $('factsState').textContent = ''; warn(r.error); return; }
  $('factSheet').value = r.text; factsDirty = true;
  $('factsState').textContent = 'Draft ready. Check every number, then click Save.';
});

// ---------- my voice ----------
// Record (My voice) and Start answering (Practice): the speech service and the mic start at the same time.
// True when listening. Shows the problem and cleans up when either one fails.
async function startMic(meter, label) {
  if (inCall || starting) { warn('End the call before recording a sample.'); return false; }
  const t0 = performance.now();
  const capP = Capture.start(meter, { micOnly: true, label }).then((ok) => ({ ok }), (e) => ({ ok: false, error: e }));
  const r = await api.voiceStart();
  if (!r.ok) { Capture.stop(); await capP; Capture.stop(); warn(r.error); return false; }
  const c = await capP;
  if (!c.ok) { Capture.stop(); await api.voiceStop(); if (c.error) warn(`Could not use the mic: ${c.error.message}`); return false; }
  api.perf(`${label}.live`, { ms: performance.now() - t0, at: Date.now() });
  return true;
}
window.startMic = startMic;
let recording = false;
function showSamples(list) {
  $('vList').innerHTML = list.length ? list.map((x, i) => `<div class="tip"><b>${esc(x.q)}</b><br>${esc(x.a)}<div class="row sampleact"><button class="linkbtn small" data-del="${i}">Delete</button></div></div>`).join('') : 'None yet.';
  $('vList').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const next = (S.voiceSamples || []).filter((_, i) => i !== Number(b.dataset.del)); save({ voiceSamples: next });
  }));
}
let vStarting = false;
$('vRec').addEventListener('click', async () => {
  if (vStarting) return; // a second click while the mic is still starting
  if (!recording) {
    vStarting = true; $('vRec').textContent = 'Starting your mic...';
    try {
      if (!(await startMic((sp, lv) => $('lvMe').style.setProperty('--lv', `${Math.min(100, lv * 300)}%`), 'voice'))) { $('vRec').textContent = 'Start recording'; return; }
    } finally { vStarting = false; }
    recording = true; $('vText').value = ''; $('vRec').textContent = 'Stop recording'; $('vState').textContent = 'Listening. Answer like you would in a real interview.';
  } else {
    Capture.stop(); recording = false; $('vRec').textContent = 'Start recording'; $('vState').textContent = 'Finishing...';
    const r = await api.voiceStop();
    $('vText').value = r.text || $('vText').value; vSaveState(); $('vState').textContent = 'Fix any misheard words, then Save.';
  }
});
api.onVoice((v) => { if (recording) { $('vText').value = v.text; vSaveState(); } });
// Save this sample: only when there is something to save.
function vSaveState() { $('vSave').disabled = !$('vText').value.trim(); }
$('vText').addEventListener('input', vSaveState);
$('vSave').addEventListener('click', () => {
  const a = $('vText').value.trim(); if (!a) return;
  const q = $('vqCustom').value.trim() || $('vq').value;
  save({ voiceSamples: [...(S.voiceSamples || []), { q, a }] });
  $('vText').value = ''; vSaveState(); $('vqCustom').value = ''; $('vState').textContent = 'Saved.';
});

// ---------- home: what's ready and what's left ----------
const providerOf = (m) => { for (const [p, c] of Object.entries(CATALOG)) if (c.models.includes(m)) return p; return 'claude'; };
const keyName = { claude: 'anthropic', openai: 'openai', gemini: 'gemini', groq: 'groq' };
function readiness() {
  if (!S) return [];
  const aiOk = [S.fastModel, S.smartModel].every((m) => m === 'codex' ? Boolean(CATALOG.codex) : KEYS[keyName[providerOf(m)]]);
  const sttOk = S.sttEngine === 'deepgram' ? KEYS.deepgram : true;
  return [
    { ok: aiOk, title: 'AI key', text: aiOk ? 'Your answer AIs are ready.' : 'Add the key for the AI that writes answers.', tab: 'settings' },
    { ok: sttOk, title: 'Speech-to-text', text: S.sttEngine !== 'deepgram' ? 'Free speech-to-text on this laptop.' : sttOk ? 'Deepgram hears the call.' : 'Add a Deepgram key, or switch to free speech-to-text in Settings.', tab: 'settings' },
    { ok: (S.factSheet || '').trim().length >= 200, title: 'Fact sheet', text: 'Your projects, numbers and products. The most important step.', tab: 'facts' },
    { ok: (S.voiceSamples || []).length >= 3, title: 'Your voice', text: `${(S.voiceSamples || []).length} of 3 sample answers recorded.`, tab: 'voice' },
    { ok: (CAT.chats || []).length > 0, title: 'Your Claude chats', text: (CAT.chats || []).length ? `${CAT.chats.length} chats imported.` : 'Import the export .zip when the email arrives.', tab: 'library', optional: true },
    { ok: PRACTICED > 0 || Object.keys(S.arenaWins || {}).length > 0, title: 'Practice one question', text: 'Answer a question out loud and get one thing to fix.', tab: 'practice', optional: true },
  ];
}
function refreshHome() {
  refreshHomeExtras();
  const items = readiness(); if (!items.length) return;
  // Not set up yet? Put "Start here" at the top of Home, above the call banner.
  const needed = items.filter((x) => !x.optional && !x.ok).length;
  const card = $('setupCard'); const main = card.parentElement;
  if (needed) { $('setupTitle').textContent = 'Start here'; if (main.firstElementChild !== card) main.insertBefore(card, main.firstElementChild); }
  else { $('setupTitle').textContent = 'Your setup'; if (main.lastElementChild !== card) main.appendChild(card); }
  card.hidden = !needed && Boolean(S && S.setupHidden); // all set: you can hide it; opening the Setup guide brings it back
  $('setupHide').hidden = Boolean(needed);
  placeGuideButton(!needed);
  $('readiness').innerHTML = items.map((x, i) => `<div class="step ${x.ok ? 'ok' : x.optional ? '' : 'todo'}"><span class="icon">${x.ok ? '✓' : i + 1}</span>
    <span class="grow"><b>${esc(x.title)}${x.optional ? ' <span class="muted small">(optional)</span>' : ''}</b><span class="muted small">${esc(x.text)}</span></span>
    ${x.ok ? '' : `<button class="ghost" data-go="${x.tab}">Set up</button>`}</div>`).join('');
  $('readiness').querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.go)));
  const dot = (id, ok) => { $(id).className = `dot ${ok ? 'ok' : 'todo'}`; };
  dot('dotKeys', items[0].ok && items[1].ok); dot('dotFacts', items[2].ok); dot('dotVoice', items[3].ok); dot('dotLib', items[4].ok);
}
$('homeStart').addEventListener('click', () => $('callBtn').click());
$('openGuide').addEventListener('click', () => { if (S && S.setupHidden) save({ setupHidden: false }); if (window.Guide) window.Guide.open(0); });
$('setupHide').addEventListener('click', () => save({ setupHidden: true }).then(refreshHome));
// The Setup guide button sits in the sidebar until you are set up, then moves to Settings.
function placeGuideButton(done) {
  // Settings, Look and help always has "Open setup guide" too.
  document.querySelector('.sidebtns').hidden = done;
}
$('openArena').addEventListener('click', () => showTab('arena'));
document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => save({ mode: b.dataset.mode })));

// ---------- practice arena ----------
const nameOf = (m) => { for (const c of Object.values(CATALOG)) if (c.labels && c.labels[m]) return c.labels[m]; return m; };
// Shows only AIs you have a key for: the best two from each company.
function renderArenaPicks() {
  const keyed = Object.entries(CATALOG).filter(([p]) => p === 'codex' || KEYS[keyName[p]]);
  const offer = keyed.flatMap(([, c]) => c.models.slice(0, 2));
  const saved = (S.arenaModels || []).filter((m) => offer.includes(m));
  const chosen = new Set(saved.length ? saved : keyed.map(([, c]) => c.models[0]));
  const missing = Object.entries(CATALOG).filter(([p]) => p !== 'codex' && !KEYS[keyName[p]]).map(([, c]) => c.name);
  $('arenaModels').innerHTML = offer.map((m) =>
    `<label class="check aipick"><input type="checkbox" value="${esc(m)}" ${chosen.has(m) ? 'checked' : ''}> ${window.Logos ? Logos.logo(Logos.forProvider[providerOf(m)], 18) : ''} ${esc(nameOf(m))}</label>`).join('')
    + (missing.length ? `<p class="muted small" style="width:100%">To try ${esc(missing.join(', '))}, add a key in Settings.</p>` : '');
  $('arenaModels').querySelectorAll('input').forEach((c) => c.addEventListener('change', () => {
    save({ arenaModels: [...$('arenaModels').querySelectorAll('input:checked')].map((x) => x.value) });
  }));
}
function renderBoard() {
  const wins = Object.entries((S && S.arenaWins) || {}).sort((a, b) => b[1] - a[1]);
  $('arenaBoard').innerHTML = wins.length ? `<table class="board"><tr><th>AI</th><th>Times picked</th><th></th></tr>${wins.map(([m, n]) =>
    `<tr><td>${esc(nameOf(m))}</td><td>${n}</td><td><button class="ghost" data-use="${esc(m)}">${S.smartModel === m ? 'Writing live answers' : 'Use for live answers'}</button></td></tr>`).join('')}</table>` : 'Pick a winner to start keeping score.';
  $('arenaBoard').querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => save({ smartModel: b.dataset.use }).then(renderBoard)));
}
const arenaCards = {};
$('arenaRun').addEventListener('click', async () => {
  const q = $('arenaQ').value.trim(); if (!q) { $('arenaQ').focus(); return; }
  const models = [...$('arenaModels').querySelectorAll('input:checked')].map((x) => x.value);
  Object.keys(arenaCards).forEach((k) => delete arenaCards[k]); // late words from an earlier run go nowhere
  if (!models.length) { $('arenaState').textContent = 'Check at least one AI.'; return; }
  $('arenaOut').innerHTML = '';
  for (const m of models) {
    const card = document.createElement('div'); card.className = 'ans';
    card.innerHTML = `<div class="who"><span>${esc(nameOf(m))}</span><span class="muted small">thinking...</span></div><div class="txt"></div><div class="stats"></div><button class="ghost">This one sounds most like me</button>`;
    const pick = card.querySelector('button');
    pick.disabled = true;
    pick.addEventListener('click', async () => {
      document.querySelectorAll('.ans').forEach((c) => c.classList.toggle('win', c === card));
      fill(await api.arenaPick(m)); renderBoard(); refreshHome();
    });
    $('arenaOut').appendChild(card); arenaCards[m] = card;
  }
  $('arenaState').textContent = 'Asking...';
  await api.arenaRun(q, models);
  const worked = models.filter((m) => arenaCards[m] && !arenaCards[m].classList.contains('failed')).length;
  $('arenaState').textContent = worked ? 'Done. Pick the one that sounds most like you.' : 'None of them worked. Click "Test my keys" in Settings to see why.';
});
api.onArena((a) => {
  const card = arenaCards[a.model]; if (!card) return;
  const txt = card.querySelector('.txt');
  if (a.text) txt.textContent += a.text;
  if (a.error) { card.classList.add('failed'); card.querySelector('.who span:last-child').textContent = ''; txt.innerHTML = `<span class="err">${esc(a.error)}</span>`; card.querySelector('button').hidden = true; }
  if (a.done) {
    card.querySelector('.who span:last-child').textContent = '';
    card.querySelector('button').disabled = false;
    const flags = a.unchecked && a.unchecked.length ? ` · check ${a.unchecked.join(', ')}` : '';
    const price = (a.usd || 0) > 0 ? `about $${a.usd.toFixed(4)}` : 'free';
    card.querySelector('.stats').textContent = `First word ${((a.firstMs || 0) / 1000).toFixed(1)} s · done in ${((a.totalMs || 0) / 1000).toFixed(1)} s · ${price}${a.used && a.used !== a.asked ? ` · used ${nameOf(a.used)}` : ''}${flags}`;
  }
});

// Shared with the setup guide (guide.js).
window.RM = { save, showTab, refreshKeys, refreshHome, warn, get S() { return S; }, get KEYS() { return KEYS; } };

// ---------- test my keys ----------
$('testKeys').addEventListener('click', async () => {
  $('keyTest').textContent = 'Testing each key...';
  const r = await api.testKeys();
  const names = { claude: 'Claude', gemini: 'Gemini', openai: 'ChatGPT (OpenAI)', groq: 'Groq', deepgram: 'Deepgram' };
  $('keyTest').innerHTML = Object.entries(names).map(([k, n]) => {
    const x = r[k] || { ok: false, msg: '' };
    return `<div class="row" style="margin-top:6px"><b style="min-width:130px">${n}</b><span style="color:${x.ok ? 'var(--good)' : x.msg === 'No key saved.' ? 'var(--muted)' : 'var(--warn)'}">${x.ok ? '✓ ' : ''}${esc(x.msg)}</span></div>${x.detail && x.detail !== x.msg ? `<div class="muted small">${esc(x.detail)}</div>` : ''}`;
  }).join('');
});

// ---------- Codex with your ChatGPT plan ----------
function showCodex(r, extra = '') {
  const line = !r.found ? 'Not installed on this laptop yet. Open "How to install Codex" below.'
    : r.signedIn ? `✓ Installed and signed in. ${r.msg && r.msg !== 'Signed in.' ? r.msg : ''}` : 'Installed, but not signed in. Click Sign in with ChatGPT.';
  $('codexState').innerHTML = `<span style="color:${r.found && r.signedIn ? 'var(--good)' : 'var(--warn)'}">${esc(line)}</span>${extra ? `<div class="muted">${esc(extra)}</div>` : ''}`;
  $('codexHow').open = !r.found;
}
$('codexCheck').addEventListener('click', async () => { $('codexState').textContent = 'Checking...'; showCodex(await api.codexStatus()); });
$('codexSignIn').addEventListener('click', async () => {
  $('codexState').textContent = 'A ChatGPT sign-in page opens in your browser. Finish signing in there, then come back.';
  const r = await api.codexLogin(); showCodex(r, r.ok ? '' : r.msg);
});
$('codexTest').addEventListener('click', async () => {
  $('codexState').textContent = 'Asking Codex a tiny question. This can take up to a minute...';
  const r = await api.codexTest();
  $('codexState').innerHTML = `<span style="color:${r.ok ? 'var(--good)' : 'var(--warn)'}">${r.ok ? '✓ ' : ''}${esc(r.msg)}</span>`;
});

// ---------- updates ----------
function showUpdate(u) {
  $('updateState').textContent = u.status === 'ready' ? 'An update is ready.' : (u.message && u.message.length < 40 ? u.message : '');
  $('updateInstall').hidden = u.status !== 'ready';
  $('version').textContent = `Version ${u.current}${u.status === 'ready' ? ` (${u.latest} ready)` : ''}`;
}
$('updateCheck').addEventListener('click', async () => { $('updateState').textContent = 'Checking for updates...'; showUpdate(await api.updateCheck()); });
$('updateInstall').addEventListener('click', async () => { $('updateState').textContent = 'Restarting to update...'; await api.updateInstall(); });
api.updateState().then(showUpdate);

// ---------- Home: upcoming interviews, recent activity, stats (like Wispr Flow's home) ----------
let upMode = 'upcoming';
const ago = (iso) => {
  const d = new Date(iso); if (Number.isNaN(+d)) return '';
  const days = Math.floor((Date.now() - d) / 86400000);
  return days <= 0 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
async function refreshHomeExtras() {
  const [st, iv] = await Promise.all([api.statsSummary(), api.iv.state()]);
  PRACTICED = st.practiceTries || 0;
  $('stWords').textContent = st.totalWords.toLocaleString(); $('stWpm').textContent = st.wpm || 0;
  $('stStreak').textContent = st.streak; $('stFillers').textContent = st.fillersPer100; $('stKept').textContent = st.answersKept; $('stKeptWord').textContent = st.answersKept === 1 ? 'answer' : 'answers';
  // Upcoming = interviews you're still preparing. Past = ones where every question has a kept answer.
  const past = (x) => x.when && new Date(x.when) < new Date(Date.now() - 3 * 3600000);
  // Ready = the date has passed, or (no date set) every question has a kept answer. A future date is always upcoming.
  const closed = (x) => ['done', 'rejected', 'offer'].includes(x.status);
  const done = (x) => closed(x) || past(x);
  const at = (x) => (x.when ? +new Date(x.when) : Infinity);
  const list = iv.interviews.filter((x) => (upMode === 'past' ? done(x) : !done(x))).sort((a, b) => at(a) - at(b));
  $('upList').innerHTML = list.length ? list.map((x) => {
    const p = iv.progress[x.id] || {};
    return `<div class="up"><span class="bar2"></span><span class="ava">${esc(x.company[0] || '?')}</span>
      <span class="grow"><div class="t">${esc(x.company)}${x.role ? `, ${esc(x.role)}` : ''}</div><div class="s">${x.when ? `${esc(new Date(x.when).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · ` : ''}${esc(iv.stages[x.stage] || x.stage)} · ${p.kept || 0} of ${p.questions || 0} answers ready · ${p.tries || 0} practice tries</div></span>
      ${upMode === 'past' ? '' : `<button class="primary" data-join="${x.id}">Join call</button>`}<button class="ghost" data-open="${x.id}">${upMode === 'past' ? 'Review' : 'Practice'}</button></div>`;
  }).join('') : `<p class="muted">${upMode === 'past' ? 'No finished interviews yet. Ones you mark done, or whose date has passed, show here.' : 'No interviews yet. Click "+ New interview" to start preparing.'}</p>`;
  $('upList').querySelectorAll('[data-join]').forEach((b) => b.addEventListener('click', () => window.IV && window.IV.joinCall(b.dataset.join)));
  $('upList').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => { await api.iv.setActive(b.dataset.open); window.IV && await window.IV.reload(b.dataset.open); showTab('practice'); }));
  $('recentList').innerHTML = st.recent.length ? st.recent.map((r) => `<div class="item"><span class="when">${esc(ago(r.at))}</span><span class="what"><b>${r.kind === 'practice' && !/^practic/i.test(r.title) ? 'Practiced · ' : ''}${esc(r.title)}</b>${r.detail && !/^0 words/.test(r.detail) ? `<span>${esc(r.detail)}</span>` : ''}</span></div>`).join('')
    : 'Nothing yet. Practice a question or start a call.';
}
document.querySelectorAll('#upSeg button').forEach((b) => b.addEventListener('click', () => {
  upMode = b.dataset.up; document.querySelectorAll('#upSeg button').forEach((x) => x.classList.toggle('on', x === b)); refreshHomeExtras();
}));
$('homeNewIv').addEventListener('click', () => { window.IV && window.IV.startNew(); });
try { if (localStorage.getItem('rmTipHidden') === '1') $('homeTip').hidden = true; } catch { /* ignore */ }
$('tipClose').addEventListener('click', () => { $('homeTip').hidden = true; try { localStorage.setItem('rmTipHidden', '1'); } catch { /* ignore */ } });
$('themeBtn').addEventListener('click', () => save({ theme: (S && S.theme === 'dark') ? 'light' : 'dark' }));
document.querySelectorAll('#themeSeg [data-theme-pick]').forEach((b) => b.addEventListener('click', () => save({ theme: b.dataset.themePick })));
$('guideAgain').addEventListener('click', () => $('openGuide').click());

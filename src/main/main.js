// RecordMee main process: windows, call flow, speech-to-text, Claude, coach.
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, screen, session, desktopCapturer, dialog, shell, clipboard } = require('electron');
const os = require('os');
const store = require('./store');
const claude = require('./claude');
const triggers = require('./triggers');
const { DeepgramStream, costPerMinute } = require('./deepgram');
const { Turns, waitForWords } = require('./turns');
const { WordCounter } = require('./words');
const { isQuestion } = require('./question');
const { Library } = require('./library');
const { helperScript } = require('./helperpath');
const providers = require('./providers');
const codex = require('./codex');
const { Attachments, EXTENSIONS: ATTACH_EXT } = require('./attachments');
const { fileText } = require('./filetext');
const spending = require('./spending');
const { qaHtml } = require('./qapdf');
const { calendarEvent } = require('./calendar');
const { autoTitle, summaryLine, turns, callHtml, callKind } = require('./callnotes');
const updater = require('./updater');
const { addBestLine, mergeStyleNotes, DRILLS, Interviews, STAGES, TARGET } = require('./interviews');
const interviewAI = require('./interviewAI');
const stats = require('./stats');
let interviews = null;
const localstt = require('./localstt');
const perf = require('./perf');
const { Overlay } = require('./overlay');
const { findPrepared, looksLikeQuestion } = require('./prepared');
const modelsRoot = () => path.join(app.getPath('userData'), 'models');
let library = null;
let voice = null; // a sample-answer recording in progress

let panel = null; let ov = null; // ov: the captions and the "Get answer" button (overlay.js)
let settings = null;
let call = null; // state of the current call

const NUDGE_GAP_MS = 120000; // at most one live nudge every 2 minutes

function send(win, ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }
const both = (ch, data) => { send(panel, ch, data); ov?.send(ch, data); };

function createWindows() {
  const webPreferences = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false };

  panel = new BrowserWindow({ width: 1000, height: 760, title: 'RecordMee', backgroundColor: '#0f1115',
    icon: path.join(__dirname, '../../build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), webPreferences });
  panel.removeMenu();
  panel.loadFile(path.join(__dirname, '../renderer/panel.html'));

  // The captions and the button: two small windows made now (hidden), so they show instantly when a call starts.
  ov = new Overlay({ getSettings: () => settings, perf, onClick: () => askAnswer('button'),
    onSave: (patch) => { settings = store.saveSettings({ overlay: patch }); both('settings', settings); } });
  ov.create();
  applyShareHiding();
  // A monitor plugged in or out, or a new scaling setting: keep the captions on a screen you can see.
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => { ov.place(); cacheScreens(); });

  panel.on('closed', () => { stopCall(); app.quit(); });
}

// Only the captions over the call are hidden from screen share (and from screenshots).
// The main window stays visible, so you can take screenshots of it.
function applyShareHiding() {
  ov?.applyShareHiding();
  if (panel && !panel.isDestroyed()) panel.setContentProtection(false);
}

// System audio ("them") without a screen picker: pick the screen in code, return loopback audio.
// Finding the screens can take a second on Windows, so they are looked up ahead of time (at launch and when a monitor
// changes) and the request is answered at once with the saved one.
let screens = null; let screensAt = 0;
function cacheScreens() {
  const t0 = Date.now();
  // No thumbnails: making a picture of every screen is slow and only a picker would show them.
  return desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
    .then((sources) => { screens = sources; screensAt = Date.now(); perf.log('loopback.sources', { ms: Date.now() - t0, count: sources.length }); return sources; })
    .catch(() => { screens = null; return []; });
}
function setupLoopback() {
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    const t0 = Date.now();
    // If no screen is found, say no (an empty answer) instead of leaving the request hanging.
    const answer = (sources, cached) => { perf.log('loopback.request', { ms: Date.now() - t0, cached }); callback(sources[0] ? { video: sources[0], audio: 'loopback' } : {}); };
    // The saved screen is used as is: looking the screens up again here (0.8.6) took 2.5 s of the call's start.
    // They are looked up again when a monitor changes, and after a call ends.
    if (screens && screens.length) { answer(screens, true); return; }
    cacheScreens().then((sources) => answer(sources, false)).catch(() => callback({}));
  });
}

function setupTriggers() {
  triggers.setup(settings, {
    onTrigger: () => { send(panel, 'status', { keyHeard: Date.now() }); askAnswer('manual'); },
    onExpand: () => askAnswer('expand'),
    onNextMatch: () => nextMatch(),
    onPanic: () => ov?.panic(),
    onStatus: (notes) => send(panel, 'status', { triggers: notes, hasHook: triggers.hasHook() }),
  });
}

// ---------- the call ----------
function spend() {
  if (!call) return claude.usage.usd;
  const dgMin = settings.sttEngine === 'local' ? 0 : (call.streams.me?.seconds || 0) / 60 + (call.streams.them?.seconds || 0) / 60;
  return claude.usage.usd - call.usdAtStart + dgMin * costPerMinute;
}
const overCap = () => settings.dailyCapUSD > 0 && spend() >= settings.dailyCapUSD;

// The main window starts the mic and their audio itself, at the same time as this (see panel.js), so nothing here waits for it.
function startCall() {
  if (call) return { ok: true };
  const sw = perf.stopwatch('call.main');
  if (voice) return { ok: false, error: 'Stop the sample recording on the "My voice" tab first.' };
  const local = settings.sttEngine === 'local';
  if (local && !localstt.modelReady(modelsRoot())) return { ok: false, error: 'Download the free speech model in Settings first (one time, about 310 MB).' };
  const dgKey = local ? '' : store.getKey('deepgram');
  if (!local && !dgKey) return { ok: false, error: 'Add your Deepgram key in Settings, or switch speech-to-text to "On this laptop (free)".' };

  const counter = new WordCounter(settings.fillerWords);
  call = {
    startedAt: Date.now(), counter, coachLog: [], lastNudge: 0, answering: null, usdAtStart: claude.usage.usd,
    turns: new Turns(onTurn, { textEcho: settings.echoFilter !== false }), streams: {}, meSpeakingAt: 0, flushing: false,
    // "Which interview is this?" was answered when Start call was clicked: it holds for this call only (see beginCall).
    ivAtStart: '',
  };
  const pick = interviews ? interviews.beginCall(settings.mode === 'sales' ? { ivId: '', kind: 'practice' } : null) : null;
  call.ivAtStart = pick && pick.kind === 'real' ? pick.ivId : '';
  // The library search is NOT built here. Its helper process loads the saved index when the app opens and
  // rebuilds it in the background only when the library changes (0.8.6 built it here: a minute of frozen call).
  library.startHelper(); // in case it stopped; does nothing when it is running
  const onSegment = (seg) => {
    if (!call) return;
    if (seg.speaker === 'me' && (seg.interim || seg.speechStarted)) call.meSpeakingAt = Date.now();
    const r = call.turns.segment(seg);
    if (!r.echo && seg.text) {
      send(panel, 'transcript', { speaker: seg.speaker, text: seg.text, final: seg.isFinal });
      if (seg.speaker === 'me') ov?.sendCaptions('heard', { text: seg.text, final: seg.isFinal }); // moves the teleprompter
    }
  };
  // How long each speech service takes to be ready (Deepgram connect, or the free model in its helper).
  const opened = {}; const engine = local ? 'local' : 'deepgram';
  const onStatus = (speaker, status) => {
    if (opened[speaker] && /^connected/.test(status)) { perf.log('stt.ready', { speaker, engine, ms: Date.now() - opened[speaker] }); opened[speaker] = 0; }
    else if (/^error/.test(status)) perf.log('stt.error', { speaker, engine });
    send(panel, 'status', { stt: { speaker, status } });
  };
  try {
    for (const speaker of ['me', 'them']) {
      opened[speaker] = Date.now();
      call.streams[speaker] = local
        ? new localstt.LocalStream({ root: modelsRoot(), speaker, onSegment, onStatus })
        : new DeepgramStream({ apiKey: dgKey, speaker, onSegment, onStatus, keyterms: keyterms(), skipSilence: settings.skipSilence !== false });
    }
  } catch (e) {
    for (const s of Object.values(call.streams)) s.close(); // don't leave the first one open
    interviews?.endCall(); call = null; return { ok: false, error: `Speech-to-text could not start: ${e.message}` };
  }
  sw.step('streams');
  // Answers without a fact sheet are generic. Say so up front.
  const warning = (settings.factSheet || '').trim().length < 200
    ? 'Your fact sheet is empty or very short, so answers will be generic. Fill it in on the "My facts" tab.' : '';
  ov?.startCall(); // the captions and the button appear for the call
  const keyNotes = []; triggers.setCallKeys(true, keyNotes); // Next match key, during calls only
  const keyWarn = keyNotes.length ? `The Next match key could not be set (${keyNotes[0]}). Use the Next match button, or pick another key in Settings.` : '';
  sw.done({ engine });
  return { ok: true, warning: [warning, keyWarn].filter(Boolean).join(' ') };
}

async function stopCall() {
  if (!call) return;
  const ended = call; call = null;
  // The call's interview, as it was at the end (she can switch it during the call). Cleared now: nothing lingers.
  const pick = interviews ? interviews.endCall() : null;
  ov?.endCall(); // call over: captions and button go away
  triggers.setCallKeys(false);
  setTimeout(() => { if (!call && Date.now() - screensAt > 10 * 60000) cacheScreens(); }, 5000); // fresh for the next call, never during one
  send(panel, 'capture', { stop: true });
  ended.answering?.abort();
  for (const s of Object.values(ended.streams)) s.close();
  if (settings.sttEngine !== 'local') spending.record('deepgram', ((ended.streams.me?.seconds || 0) + (ended.streams.them?.seconds || 0)) / 60 * costPerMinute);
  // Words heard but not yet closed as a line (she tapped End right after speaking) still belong in the transcript.
  // Closed quietly: no hands-free answer or coaching for a call that is over.
  ended.turns.onTurn = () => {};
  try { ended.turns.flush('them'); ended.turns.flush('me'); } catch { /* keep what is there */ }
  const transcript = ended.turns.full();
  if (!transcript) return;
  const stats = ended.counter.snapshot(15);
  const pickIv = pick && pick.ivId && interviews ? interviews.get(pick.ivId) : null;
  const realIv = pickIv && pick.kind === 'real' ? pickIv : null;
  const record = { startedAt: new Date(ended.startedAt).toISOString(), mode: settings.mode, transcript, stats, coachLog: ended.coachLog,
    ivId: pickIv ? pickIv.id : '', kind: realIv ? 'real' : 'practice',
    // A clear name: "ASP Recruiter or HR screen", "ASP practice", or "Practice call"
    name: realIv ? `${realIv.company} ${STAGES[realIv.stage] || realIv.stage}` : pickIv ? `${pickIv.company} practice` : 'Practice call' };
  const dir = path.join(app.getPath('userData'), 'calls');
  const file = path.join(dir, `${record.startedAt.replace(/[:.]/g, '-')}.json`);
  // Save the transcript right away, so closing the app while the report is written doesn't lose the call.
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
  let text = '';
  if (settings.coachReport && store.hasKey('anthropic')) {
    send(panel, 'report', { loading: true });
    try { text = await claude.report({ apiKey: store.getKey('anthropic'), settings: aiSettings(), transcript, stats }); }
    catch (e) { text = `Could not make the report: ${e.message}`; }
  }
  // Re-read first: you may have renamed the call (or guessed speakers) while the report was being written.
  let saved = record; try { saved = { ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* keep record */ }
  saved.report = text;
  fs.writeFileSync(file, JSON.stringify(saved, null, 2));
  send(panel, 'report', { text, stats, file });
  // Learn from the call: your strongest lines and style go to My voice; questions asked go to the interview.
  if (settings.learnFromCalls !== false && transcript.split(/\s+/).length > 80) analyzeCall(file).then((r) => send(panel, 'callAnalyzed', { file, ...r })).catch(() => {});
}

// Smart analyze: one AI pass over a finished call.
// - Your strongest sentences become best lines, and a few of your real answers become voice samples (My voice).
// - Lasting style patterns become style notes.
// - The questions they asked (with your answer, cleaned of filler words) and likely next questions go to the interview.
// - What to improve is saved with the call report.
async function analyzeCall(file) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  // The interview picked for this call (real or practice). "Just practice, any bank": no interview gets its questions.
  const iv = interviews && r.ivId ? interviews.get(r.ivId) : null;
  const { keys, models, geminiKind } = (() => { const k = aiKeys(); const cat = liveCatalog(); return { keys: k, geminiKind: settings.geminiKind,
    models: [...new Set([settings.sampleWriter, cat.groq?.models[0], cat.gemini?.models[0], 'claude-haiku-5-5'].filter((m) => m && k[providers.providerOf(m)]))] }; })();
  if (!models.length) throw new Error('Add an AI key in Settings first (Groq and Gemini are free).');
  const words = String(r.transcript).split(/\s+/); const transcript = words.slice(-9000).join(' ');
  const user = `This is the transcript of ME's ${r.mode === 'interview-practice' ? 'job interview' : 'call'}${iv ? ` with ${iv.company} (${STAGES[iv.stage] || iv.stage})` : ''}.
Speaker labels may all say ME even when the interviewer was talking, because both voices went through one mic. Work out who said what from the content.
TRANSCRIPT:
${transcript}

Return JSON only:
{"asked":[{"q":"each question the interviewer asked, cleanly worded","answer":"ME's actual answer, in ME's own words, with filler words (like, um, uh, you know, kind of) removed and nothing invented, 60 to 220 words"}],
 "bestLines":["ME's 3 to 6 strongest, most natural sentences, copied word for word except filler words removed"],
 "styleNotes":["1 to 4 lasting patterns in how ME talks that future answers should copy, e.g. 'Opens with why it's cool, then the physics'"],
 "likelyNext":["6 to 10 questions the next round will likely ask, based on what came up"],
 "improve":["3 to 5 specific, kind tips for next time"],
 "worked":["2 to 4 specific things ME did well that likely helped (e.g. 'Gave the physics simply, then the 2.3% result')"]}`;
  let out = null; let last = null;
  for (const model of models) {
    try { const t = await providers.stream({ model, keys, geminiKind, system: 'You analyze interview transcripts for a student. Reply with JSON only.', user, maxTokens: 4000, timeoutMs: 90000 }); out = { ...interviewAI.parseJson(t.text), model }; break; } catch (e) { last = e; }
  }
  if (!out) throw last || new Error('No AI could read this call.');
  const asked = (out.asked || []).filter((a) => a && a.q && a.answer);
  // My voice
  let best = settings.bestLines || [];
  for (const line of (out.bestLines || []).slice(0, 6)) best = addBestLine(best, String(line), 'From a real call') || best;
  const { all: styleNotes } = mergeStyleNotes(settings.styleNotes || [], (out.styleNotes || []).slice(0, 4), 'a real call');
  const samples = (settings.voiceSamples || []).filter((x) => !asked.some((a) => a.q === x.q));
  const fresh = asked.filter((a) => String(a.answer).split(/\s+/).length >= 40).slice(0, 3).map((a) => ({ q: a.q, a: String(a.answer) }));
  settings = store.saveSettings({ bestLines: best, styleNotes, voiceSamples: [...samples, ...fresh].slice(-12) }); both('settings', settings);
  // The interview: questions asked (your answer as a sample to keep or edit), then likely next questions
  let addedQ = 0;
  if (iv) {
    for (const a of asked) {
      const [q] = interviews.addQuestions(iv.id, [{ text: a.q }], 'heard');
      const target = q || iv.questions.find((x) => x.text.toLowerCase() === a.q.toLowerCase());
      if (q) addedQ++;
      if (target) target.heardIn = [...new Set([...(target.heardIn || []), path.basename(file)])]; // for the "Asked in N calls" tag
      if (target && !target.answer?.approved && !target.draft) interviews.saveDraft(iv.id, target.id, { cues: cueLinesOf(a.answer), full: a.answer, model: 'What you said in the call', fromCall: true });
    }
    addedQ += interviews.addQuestions(iv.id, (out.likelyNext || []).slice(0, 10).map(String), 'ai').length;
    interviews.save();
  }
  const analysis = { at: new Date().toISOString(), model: providers.label(out.model).replace(/\s*\(.*\)$/, ''), asked: asked.map((a) => a.q), improve: (out.improve || []).map(String).slice(0, 5), worked: (out.worked || []).map(String).slice(0, 4),
    learned: { lines: (out.bestLines || []).length, notes: (out.styleNotes || []).length, samples: fresh.length }, addedQuestions: addedQ, ivId: iv?.id || '' };
  const cur = JSON.parse(fs.readFileSync(file, 'utf8')); cur.analysis = analysis; fs.writeFileSync(file, JSON.stringify(cur, null, 2));
  return analysis;
}
// Lessons across interviews, from calls you marked: what worked when you moved on, what to avoid when you didn't.
function lessonsFromCalls() {
  const dir = path.join(app.getPath('userData'), 'calls'); const worked = []; const avoid = [];
  let files = []; try { files = fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort().reverse(); } catch { return { worked, avoid }; }
  for (const f of files) {
    let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (!r || typeof r !== 'object') continue; // a damaged call file
    const a = r.analysis; if (!a || !r.outcome) continue;
    if (r.outcome === 'next' || r.outcome === 'offer') worked.push(...(a.worked || []));
    if (r.outcome === 'rejected') avoid.push(...(a.improve || []));
  }
  const uniq = (l) => [...new Set(l.map((x) => String(x).trim()).filter(Boolean))].slice(0, 10);
  return { worked: uniq(worked), avoid: uniq(avoid) };
}
const cueLinesOf = (full) => String(full).split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 5).map((x) => x.split(/\s+/).slice(0, 7).join(' ').replace(/[,.;]$/, ''));

function pushStats() {
  if (!call) return;
  both('stats', { ...call.counter.snapshot(), spendUSD: spend() });
}

async function onTurn(turn) {
  const ms = turn.end - turn.start;
  call.counter.talkMs[turn.speaker] += ms;
  if (turn.speaker === 'me') {
    call.counter.add(turn.text);
    pushStats();
    maybeCoach(turn);
    maybeExpand(turn);
    // Practice calls: she often reads the question out loud herself. If her line is a question that matches
    // a saved answer, show it (hands-free mode only, and only for question-like lines).
    if (settings.alwaysAnswer && !overCap() && !call.flushing && !call.answering && looksLikeQuestion(turn.text)) askAnswer('auto-me');
  } else {
    pushStats();
    if (!settings.alwaysAnswer || overCap() || call.flushing) return;
    let q = isQuestion(turn.text);
    if (q === 'maybe' && store.hasKey('anthropic')) {
      try { q = (await claude.isQuestionLLM({ apiKey: store.getKey('anthropic'), settings, text: turn.text })) ? 'yes' : 'no'; } catch { q = 'no'; }
    } else if (q === 'maybe') q = 'yes'; // no Claude key to decide: answering by mistake beats staying quiet
    if (q === 'yes' && call) askAnswer('auto'); // the call may have ended while Claude was deciding
  }
}

// Search the active prep pack with their last question plus the last few lines.
// The search runs in the library helper and never takes longer than LIVE_SEARCH_MS: if the index is still loading
// (or slow), the answer comes without library notes instead of waiting.
const LIVE_SEARCH_MS = 400;
async function findNotes(heard) {
  try {
    const q = [heard || call.turns.lastThem()?.text || '', call.turns.recent(30)].join(' ');
    return await library.searchAsync(q, {}, { timeoutMs: LIVE_SEARCH_MS, live: true });
  } catch { return []; }
}

// Words the speech-to-text engine should expect: your fact sheet's key terms plus any you typed in Settings.
function keyterms() {
  const typed = String(settings.keyterms || '').split(',').map((t) => t.trim()).filter(Boolean);
  // Her own name first, so it is spelled right in transcripts and in answers saved from calls.
  return [...new Set([...claude.nameTermsFrom(settings), ...claude.keyTermsFrom(settings.factSheet), ...typed])].slice(0, 80);
}

// The model lists, using what each service says your key can use (saved in settings.liveModels).
function liveCatalog() {
  const live = settings.liveModels || {};
  const out = {};
  const gone = new Set(settings.retiredModels || []);
  for (const [p, c] of Object.entries(providers.CATALOG)) {
    const list = (live[p] && live[p].length ? live[p] : c.models).filter((m) => !gone.has(m));
    const models = (list.length ? list : c.models).slice(0, 12);
    out[p] = { ...c, models, labels: Object.fromEntries(models.map((m) => [m, providers.label(m)])) };
  }
  // Codex on your ChatGPT plan, when it's installed: pick it in any AI menu. It takes 5 to 15 seconds.
  if (codexFound()) out.codex = { name: 'Codex (your ChatGPT plan, 5 to 15 seconds)', models: ['codex'], labels: { codex: providers.label('codex') } };
  return out;
}

// Asks each service with a saved key which models it offers. If a model you were using was retired,
// it switches to the best one that still exists and tells you. Everything else you chose stays the same.
async function refreshModels() {
  const keys = aiKeys(); const live = { ...(settings.liveModels || {}) };
  await Promise.all(Object.keys(providers.CATALOG).map(async (p) => {
    if (!keys[p]) return;
    const list = await providers.listModels(p, keys[p], { kind: settings.geminiKind });
    if (list && list.length) live[p] = list;
  }));
  const cat = { ...liveCatalog(), ...Object.fromEntries(Object.entries(live).map(([p, l]) => [p, { models: l }])) };
  const fix = (m) => {
    if (!m) return m;
    const p = providers.providerOf(m);
    const gone = (settings.retiredModels || []).includes(m);
    return gone || (live[p] && !live[p].includes(m)) ? (liveCatalog()[p].models.find((x) => x !== m) || m) : m;
  };
  const patch = { liveModels: live };
  const changed = [];
  for (const k of ['fastModel', 'smartModel', 'backupModel']) { const n = fix(settings[k]); if (n !== settings[k]) { patch[k] = n; changed.push(`${settings[k]} → ${n}`); } }
  const arena = [...new Set((settings.arenaModels || []).map(fix))];
  if (arena.join() !== (settings.arenaModels || []).join()) patch.arenaModels = arena;
  settings = store.saveSettings(patch);
  both('settings', settings);
  send(panel, 'status', { catalog: liveCatalog(), modelChanges: changed });
}

// All your AI keys, by provider.
function aiKeys() {
  return { claude: store.getKey('anthropic'), openai: store.getKey('openai'), gemini: store.getKey('gemini'), groq: store.getKey('groq'),
    codex: codex.paused() ? null : codexFound() };
}
// Codex on this laptop (your ChatGPT plan). Looked up once, again when you press Check in Settings.
let codexCache;
function codexFound(fresh = false) {
  if (fresh || codexCache === undefined) codexCache = codex.find({ override: settings.codexPath });
  return codexCache;
}
// Everything a number is allowed to come from.
// Your settings as the AI sees them: each box plus the files and screenshots attached to it.
let attachments = null;
const joinText = (a, b) => [a, b].map((x) => String(x || '').trim()).filter(Boolean).join('\n\n');
// "My files" (Notes and files page): their text is read once and kept here, so every AI can use it.
let filesText = { all: '', chars: {} };
async function readMyFiles() {
  const chars = {}; let all = '';
  for (const { name } of store.listKnowledge()) {
    let t = '';
    try { t = (await fileText(name, fs.readFileSync(store.knowledgePath(name)))) || ''; } catch { t = ''; }
    chars[name] = t.length;
    if (t && all.length < 30000) all += `\n\n[My file: ${name}]\n${t}`.slice(0, 30000 - all.length);
  }
  filesText = { all: all.trim(), chars };
}
const filesList = () => store.listKnowledge().map((f) => ({ ...f, chars: filesText.chars[f.name] ?? null }));
// Live answers: your settings plus the rules you wrote for the interview this call is for.
// Round modes (add-on): shape live answers for the kind of round.
const ROUND_SHAPES = {
  behavioral: 'THIS IS A BEHAVIORAL ROUND: answer experience questions as a short story (what happened, what ME did, the result with a number, what ME learned).',
  technical: "THIS IS A TECHNICAL ROUND: give the direct answer first, then the reasoning step by step, the key equation with units, and any assumption. Tie it to ME's project where it fits.",
  design: 'THIS IS A DESIGN REVIEW ROUND: state the goal and limits, the design choice, the tradeoffs ME weighed, and how ME would test it.',
};
function liveSettings() {
  const base = aiSettings({ live: true });
  const iv = interviews && interviews.get(interviews.liveId());
  if (!iv) return base;
  const shape = settings.addonRoundModes ? ROUND_SHAPES[iv.roundType] || '' : '';
  const rules = iv.rules ? `RULES ME SET FOR THIS INTERVIEW (${iv.company}). Always follow them:\n${iv.rules}` : '';
  return shape || rules ? { ...base, background: joinText(joinText(shape, rules), base.background) } : base;
}
// live: a shorter slice of your files, so live answers stay fast (the library search adds the best bits).
function aiSettings({ live = false } = {}) {
  const files = live ? filesText.all.slice(0, 12000) : filesText.all;
  if (!attachments) return files ? { ...settings, background: joinText(settings.background, files) } : settings;
  return { ...settings, factSheet: joinText(settings.factSheet, attachments.text('facts')),
    background: joinText(joinText(settings.background, attachments.text('background')), files), resumeText: joinText(settings.resumeText, attachments.text('resume')) };
}
// An interview with the files attached to its Relevant notes added in.
function withAttach(iv) {
  if (!iv || !attachments) return iv;
  const extra = attachments.text(`posting:${iv.id}`);
  return extra ? { ...iv, posting: joinText(iv.posting, extra) } : iv;
}
function sourcesFor(notes, transcript) {
  return [aiSettings().factSheet, aiSettings().background, ...(settings.voiceSamples || []).map((x) => x.a),
    ...notes.map((n) => n.text), transcript].join('\n');
}

// What ME already said earlier in this call (before the last 2.5 minutes the AI sees anyway), short, so new answers
// bring new examples. About 1,200 words at most.
function alreadySaid(c) {
  const since = Date.now() - 150000; const out = []; let words = 0;
  for (const t of c.turns.transcript) {
    if (t.speaker !== 'me' || t.end >= since) continue;
    const w = t.text.split(/\s+/); if (w.length < 6) continue;
    out.push(`- ${w.slice(0, 40).join(' ')}${w.length > 40 ? '...' : ''}`); words += Math.min(w.length, 40);
    if (words > 1200) break;
  }
  return out.join('\n');
}

// Where a saved answer came from, for the match line and the captions' status line:
// "From your ASP bank · your kept answer" or "From your SpaceX bank · AI draft (not kept yet)".
function whereFrom(p) {
  const co = String(p.company || '').split('(')[0].trim() || p.company;
  const bank = co ? `From your ${co} bank` : 'From your saved answers';
  return `${bank}${p.otherBank ? ' (another interview)' : ''} · ${p.kind === 'kept' ? 'your kept answer' : 'AI draft (not kept yet)'}`;
}

// The short match line: "ASP · Tell me about yourself · 92%", plus which of the saved answers this is.
const shortCo = (c) => String(c || '').split('(')[0].trim();
function matchOf(p, from, n) {
  const pct = Math.round(Math.min(1, p.score) * 100);
  return { matched: true, question: p.question.text, pct, from, bank: p.company, kind: p.kind, otherBank: p.otherBank, where: whereFrom(p),
    line: [shortCo(p.company), p.question.text, `${pct}%`].filter(Boolean).join(' · '), n, total: call && call.match ? call.match.cands.length : 1 };
}
// A saved answer on screen: her own words, no AI call.
function showPrepared(prepared, { source, heard, matchInfo, from }) {
  const a = prepared.answer; const cues = Array.isArray(a.cues) ? a.cues : [];
  const points = settings.addonCueCards && settings.cueMode === 'points';
  call.answering?.abort(); call.answering = null;
  call.lastPreparedQ = prepared.question.id;
  ov?.showCaptions(); // hidden with the X: show again
  both('answer', { state: 'start', source, heard, match: matchInfo });
  if (!settings.hideHeadline) both('answer', { state: 'head', text: cues[0] || prepared.question.text });
  // Your own full answer, word for word, so you can read it out. Just the key points if there is no full answer.
  const rest = a.full && !points ? a.full : [...(points ? cues : cues.slice(1)), a.number && `Number ${a.number}`].filter(Boolean).join(' · ');
  call.lastAnswer = rest;
  if (rest) both('answer', { state: 'body', text: rest });
  both('answer', { state: 'done', firstMs: 0, totalMs: 0, unchecked: [], partial: whereFrom(prepared) });
  perf.log('answer.prepared', { source, from, pct: matchInfo.pct, bank: prepared.ivId, kind: prepared.kind, other: prepared.otherBank, n: matchInfo.n });
}
// "Next match" (key or the chip on the captions): the next saved answer for the same question, up to 3,
// then a fresh AI answer, then back to the first.
function nextMatch() {
  if (!call) { both('answer', { state: 'error', text: 'Start a call first.' }); return; }
  const m = call.match;
  if (!m || !m.heard) { both('answer', { state: 'error', text: 'Ask for an answer first. Then Next match shows other saved answers.' }); return; }
  const show = (i) => { m.idx = i; const p = m.cands[i]; showPrepared(p, { source: 'next', heard: m.heard, from: m.from, matchInfo: matchOf(p, m.from, i) }); };
  // m.idx: the saved answer on screen (0, 1, 2), -1 = an AI answer came first, cands.length = the AI answer after them.
  if (m.idx >= m.cands.length || m.idx < 0) {
    if (m.cands.length) { show(0); return; }
    ov?.sendCaptions('nudge', { nudge: 'No saved answer is close to this question.' }); return; // the answer on screen stays
  }
  if (m.idx + 1 < m.cands.length) { show(m.idx + 1); return; }
  m.idx = m.cands.length; askAnswer('next-ai'); // a fresh AI answer to the same question
}

async function askAnswer(source) {
  if (!call) { both('answer', { state: 'error', text: 'Start a call first.' }); return; }
  if (overCap()) { both('answer', { state: 'error', text: 'Spend limit reached for this call. Raise it in Settings.' }); return; }

  // You tapped, so the question just ended. Close it now instead of waiting for the speech engine's pause.
  // If only a few words were heard so far ("Tell me"), the rest is probably still coming: wait for it (1.2 s at most).
  if (source !== 'auto' && source !== 'auto-me' && source !== 'next-ai') {
    const c = call; const tap = (c.taps = (c.taps || 0) + 1);
    // Wait for a cut-off question only on the first tap, and not for Expand or Shorter. A second tap answers right away.
    if (!c.waiting && source !== 'expand' && source !== 'shorter') {
      c.waiting = true;
      let waited = 0;
      try { waited = await waitForWords(c.turns, { maxMs: 1200, alive: () => call === c && c.taps === tap }); } finally { c.waiting = false; }
      if (call !== c || c.taps !== tap) return; // the call ended, or you tapped again (that tap answers)
      if (waited) perf.log('answer.wait', { ms: waited, source });
    }
    call.flushing = true; try { call.turns.flush('them'); call.turns.flush('me'); } finally { call.flushing = false; }
  }
  let heard = call.turns.lastThem()?.text || '';

  // Your saved answer for this question (a Q&A bank: kept answers and answers prepared before the call).
  // Shows instantly, no AI call. This call's interview first (see matchCandidates in interviews.js).
  // source 'next-ai': "Next match" ran out of saved answers, so write a fresh AI answer to the same question.
  const expand = source === 'expand';
  const shorter = source === 'shorter';
  const nextAi = source === 'next-ai';
  const points = settings.addonCueCards && settings.cueMode === 'points';
  if (shorter && !call.lastAnswer) { both('answer', { state: 'error', text: 'There is no answer to shorten yet.' }); return; }
  let asked = ''; // the text that was looked up (their question, or the question part of her line)
  const found = !expand && !shorter && !nextAi && interviews
    ? findPrepared({ turns: call.turns.transcript, source, match: (t) => { asked = t; return interviews.matchAnswer(t); }, lastAnswer: source === 'auto-me' ? call.lastAnswer : '' })
    : null;
  if (source === 'auto-me' && !found) return; // her own line only ever brings up a saved answer, never a new AI answer
  const prepared = found && found.prepared;
  if (found) heard = found.heard;
  if (nextAi && call.match) heard = call.match.heard;
  if (source === 'auto-me' && prepared && prepared.question.id === call.lastPreparedQ) return; // she repeated the question while answering
  // "Next match": up to 3 saved answers for this question, best first, then a fresh AI answer.
  if (!expand && !shorter && !nextAi && interviews) {
    // Nothing matched: the question on screen is their last line, not an older line that was tried.
    const q = found ? asked : heard;
    const cands = interviews.matchCandidates(q, 3);
    call.match = { heard: q, from: found ? found.from : 'them', cands, idx: prepared ? 0 : -1 };
  }
  // Why this answer: shown under "Latest answer" on the Live call page and on top of the captions.
  const matchInfo = expand || shorter || !interviews ? null
    : prepared ? matchOf(prepared, found.from, 0)
    : (() => {
      const total = call.match ? call.match.cands.length : 0;
      const c = interviews.closest(heard);
      return { matched: false, question: c ? c.question : '', pct: c ? c.pct : 0, total, n: 0, viaNext: nextAi };
    })();
  if (prepared) { showPrepared(prepared, { source, heard, matchInfo, from: found.from }); return; }
  const transcript = call.turns.recent(150);
  // A new AI answer needs your AI keys (your own prepared answers above don't).
  const keys = aiKeys();
  const needed = [settings.fastModel, settings.smartModel].map(providers.providerOf).filter((p) => !keys[p]);
  if (needed.length) { both('answer', { state: 'error', match: matchInfo, text: needed[0] === 'codex' ? 'Codex is not ready. Check it in Settings, or pick another AI.' : `Add your ${providers.CATALOG[needed[0]].name} key in Settings.` }); return; }

  call.answering?.abort();
  const ctrl = new AbortController(); call.answering = ctrl;
  const t0 = Date.now(); let first = 0; let headText = ''; let bodyText = '';
  const mark = () => { if (!first) first = Date.now() - t0; };
  ov?.showCaptions(); // hidden with the X: show again for a new answer
  both('answer', { state: 'start', source, heard, match: matchInfo });
  // Your library notes for this question: at most LIVE_SEARCH_MS, never longer (see findNotes).
  const libNotes = await findNotes(heard);
  if (ctrl.signal.aborted || call?.answering !== ctrl) { if (!call) both('answer', { state: 'clear' }); return; } // the call ended, or a newer answer started
  // Your kept answers that are close to this question come first, so the AI can reuse your words.
  const notes = [...(interviews ? interviews.closeAnswers(heard) : []), ...libNotes];
  const said = settings.avoidRepeats === false ? '' : alreadySaid(call);
  const { head, body } = claude.answer({
    keys, settings: liveSettings(), transcript, notes, signal: ctrl.signal, said, expand,
    task: shorter ? claude.shorterTask(call.lastAnswer) : points && !expand ? claude.POINTS_TASK : '',
    onHead: (t) => { mark(); headText += t; both('answer', { state: 'head', text: t }); },
    onBody: (t) => { mark(); bodyText += t; both('answer', { state: 'body', text: t }); },
  });
  const [h, b] = await Promise.allSettled([head, body]);
  // Stopped. If the call ended (not a newer answer), clear the "thinking..." state on screen.
  if (ctrl.signal.aborted) { if (!call) both('answer', { state: 'clear' }); return; }
  if (call && call.answering === ctrl) call.answering = null;

  if (h.status === 'rejected' && b.status === 'rejected') {
    const reason = claude.friendlyError(h.reason);
    // 1. Try backups for the whole answer: your backup AI first, then any other AI you have a key for.
    //    If one is busy or out of credit, the next one gets a turn.
    const cat = liveCatalog();
    const backups = [...new Set([settings.backupModel, ...Object.keys(cat).filter((p) => p !== 'codex').map((p) => cat[p].models[0])])]
      .filter((m) => m && keys[providers.providerOf(m)] && ![settings.fastModel, settings.smartModel].includes(m));
    for (const bm of backups) {
      both('answer', { state: 'backup', model: bm, reason });
      let all = '';
      try {
        await claude.answerWith({ keys, settings: liveSettings(), model: bm, transcript, notes, signal: ctrl.signal, said, onText: (t) => {
          mark(); const before = all; all += t;
          if (settings.hideHeadline) { const b = t.replace(/\n+/g, ' '); bodyText += b; both('answer', { state: 'body', text: b }); return; } // no headline: all one answer
          // Line 1 is the headline, the rest is the script.
          const cut = all.indexOf('\n'); const was = before.indexOf('\n');
          if (cut < 0) { headText += t; both('answer', { state: 'head', text: t }); }
          else if (was >= 0) { bodyText += t; both('answer', { state: 'body', text: t }); }
          else { const h1 = all.slice(before.length, cut); const b1 = all.slice(cut).trimStart();
            if (h1) { headText += h1; both('answer', { state: 'head', text: h1 }); }
            if (b1) { bodyText += b1; both('answer', { state: 'body', text: b1 }); } }
        } });
        const unchecked = claude.uncheckedNumbers(all, sourcesFor(notes, transcript));
        if (call && all.trim()) call.lastAnswer = all.trim(); // so Shorter works on a backup AI's answer too
        both('answer', { state: 'done', firstMs: first, totalMs: Date.now() - t0, unchecked, partial: `backup: ${providers.CATALOG[providers.providerOf(bm)].name}` });
        pushStats(); return;
      } catch (e) {
        if (ctrl.signal.aborted) return;
        if (all) break; // it already showed part of an answer; don't mix two answers on screen
      }
    }
    // 2. No AI can be reached. Show the closest line from your own notes instead.
    const line = claude.fallbackLine(heard, settings.factSheet, notes);
    both('answer', { state: 'fallback', text: line, reason });
    pushStats(); return;
  }
  // Flag numbers that are not in your fact sheet, notes, samples or the call itself.
  const unchecked = claude.uncheckedNumbers(`${headText} ${bodyText}`, sourcesFor(notes, transcript));
  if (call && (headText || bodyText)) call.lastAnswer = `${headText} ${bodyText}`.trim();
  both('answer', { state: 'done', firstMs: first, totalMs: Date.now() - t0, unchecked,
    partial: h.status === 'rejected' || b.status === 'rejected' ? claude.friendlyError((h.reason || b.reason)) : '' });
  pushStats();
}

// Free AIs first (Groq, then Gemini), Claude Haiku last.
function freeModels() {
  const keys = aiKeys(); const cat = liveCatalog();
  return { keys, geminiKind: settings.geminiKind, models: [cat.groq.models[0], cat.gemini.models[0], 'claude-haiku-5-5'].filter((m) => m && keys[providers.providerOf(m)]) };
}

// Hands-free hint while you talk: when you pause mid-answer, one short next point (at most every 20 seconds).
async function maybeExpand(turn) {
  if (!settings.expandPoints || !call) return;
  const q = call.turns.lastThem();
  if (!q || turn.text.split(/\s+/).length < 10 || Date.now() - (call.lastExpand || 0) < 20000) return;
  call.lastExpand = Date.now();
  const { keys, models, geminiKind } = freeModels();
  for (const model of models) {
    try {
      const r = await providers.stream({ model, keys, geminiKind, maxTokens: 40,
        system: 'You help ME during a live interview or call. Reply with ONE short next point ME could add, at most 10 words, using only facts from the fact sheet. If ME already answered well, reply NONE. No quotes, no labels.',
        user: `FACT SHEET:\n${settings.factSheet || '(empty)'}\n\nTHEY ASKED: ${q.text}\n\nME SO FAR: ${call.turns.recent(60)}` });
      const hint = r.text.trim().replace(/^["'-]+|["']+$/g, '');
      if (call && hint && !/^none\b/i.test(hint) && hint.length < 120) both('nudge', { nudge: `Next point: ${hint}`, kind: 'hint' });
      return;
    } catch { /* try the next free AI */ }
  }
}

async function maybeCoach(turn) {
  if (!settings.coachLive && !settings.coachReport) return;
  const q = call.turns.lastThem();
  if (!q || turn.text.split(/\s+/).length < 12 || overCap()) return;
  const apiKey = store.getKey('anthropic'); if (!apiKey) return;
  let r;
  try {
    const notes = await library.searchAsync(q.text, { limit: 3, maxChars: 2500 }, { timeoutMs: 400 });
    if (!call) return;
    r = await claude.coach({ apiKey, settings: aiSettings(), question: q.text, answerText: turn.text, context: call.turns.recent(120), notes });
  } catch { return; }
  if (!r || !call) return;
  call.coachLog.push({ question: q.text, answer: turn.text, ...r });
  const bad = r.answered_question === 'no' || r.relevance <= 2 || r.clarity <= 2 || r.concise <= 2;
  if (!settings.coachLive || !bad || Date.now() - call.lastNudge < NUDGE_GAP_MS) return;
  // Wait until you stop talking, so the tip never pops up mid-sentence.
  const show = () => {
    if (!call) return;
    if (Date.now() - call.meSpeakingAt < 1500) return setTimeout(show, 700);
    call.lastNudge = Date.now();
    both('nudge', { nudge: r.nudge, line: r.suggested_line, issue: r.issue });
  };
  show();
}

function warmLocal() {
  const t0 = Date.now();
  try { localstt.warm(modelsRoot()); perf.log('stt.warm', { ms: Date.now() - t0 }); } catch { /* loads on first use instead */ }
}

// The "Copy diagnostics" text: versions, screens, speech engine, which keys are set (yes or no), and the last timing lines.
function diagnostics() {
  const yn = (b) => (b ? 'yes' : 'no');
  const lines = [
    `RecordMee ${require('../../package.json').version}`,
    `Windows ${process.platform === 'win32' ? process.getSystemVersion() : `n/a (${process.platform} ${os.release()})`} · Electron ${process.versions.electron} · ${os.cpus().length} CPU threads · ${Math.round(os.totalmem() / 1073741824)} GB RAM`,
    ...screen.getAllDisplays().map((d, i) => `Screen ${i + 1}: ${d.size.width}x${d.size.height} points, scaling ${Math.round(d.scaleFactor * 100)}%${d.id === screen.getPrimaryDisplay().id ? ' (main)' : ''}`),
    `Speech engine: ${settings.sttEngine === 'local' ? 'on this laptop' : 'Deepgram'} · free model downloaded: ${yn(localstt.modelReady(modelsRoot()))}`,
    `Keys set: Deepgram ${yn(store.hasKey('deepgram'))}, Claude ${yn(store.hasKey('anthropic'))}, OpenAI ${yn(store.hasKey('openai'))}, Gemini ${yn(store.hasKey('gemini'))}, Groq ${yn(store.hasKey('groq'))}`,
    `Answer AIs: ${settings.fastModel} / ${settings.smartModel} · hands-free ${yn(settings.alwaysAnswer)} · hide from share ${yn(settings.hideFromShare)}`,
    `Right Ctrl ${yn(settings.triggerRightCtrl)} · mouse button ${settings.triggerMouseButton || 'off'} · key hook ${triggers.hookMode()}${triggers.hookError() ? ` (${triggers.hookError().slice(0, 80)})` : ''}`,
    `Library search: ${library.helper ? 'helper running' : library.helperBroken ? 'helper could not start' : 'helper not started'} · ready ${yn(library.ready)} · ${library.count} pieces`,
    '', 'Last timings (perf.log):', ...perf.tail(80),
  ];
  return lines.join('\n');
}

// ---------- IPC ----------
function setupIPC() {
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:save', (_e, patch) => {
    const was = settings;
    settings = store.saveSettings(patch);
    applyShareHiding(); setupTriggers();
    if ('factSheet' in patch) interviews?.setFacts(settings.factSheet);
    if (patch.overlay || 'showButton' in patch || 'buttonStyle' in patch) ov?.place();
    if (patch.sttEngine === 'local' && was.sttEngine !== 'local') warmLocal();
    if (call) { call.counter.setFillers(settings.fillerWords); call.turns.textEcho = settings.echoFilter !== false; }
    if (patch.useCodex) codex.status(codexFound(true)).catch(() => {}); // turned on: see if it's signed in
    both('settings', settings);
    return settings;
  });
  ipcMain.handle('key:set', (_e, name, value) => {
    if (!['anthropic', 'deepgram', 'openai', 'gemini', 'groq'].includes(name)) return { ok: false };
    const key = String(value || '').replace(/\s+/g, '').replace(/^['"`]+|['"`]+$/g, '');
    const problem = store.keyProblem(name, key);
    if (problem) return { ok: false, error: problem }; // the old saved key stays
    try { store.setKey(name, key); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('key:status', () => Object.fromEntries(['anthropic', 'deepgram', 'openai', 'gemini', 'groq'].map((k) => [k, store.hasKey(k)])));
  ipcMain.handle('key:hints', () => Object.fromEntries(['anthropic', 'deepgram', 'openai', 'gemini', 'groq'].map((k) => [k, store.keyHint(k)])));

  // ---------- Test my keys: a tiny request to each service ----------
  ipcMain.handle('keys:test', async () => {
    const keys = aiKeys(); const out = {};
    const retired = new Set(settings.retiredModels || []);
    // Tries the best model first. If the service says that model is retired, notes it and tries the next one.
    const tryAi = async (p, candidates) => {
      if (!keys[p]) { out[p] = { ok: false, msg: 'No key saved.' }; return; }
      let last = null;
      for (const model of candidates.slice(0, 4)) {
        try {
          await providers.stream({ model, keys, geminiKind: settings.geminiKind, system: 'Reply with OK.', user: 'Say OK.', maxTokens: 20 });
          out[p] = { ok: true, msg: `Works (using ${model}).` }; return;
        } catch (e) {
          last = e;
          if (/404|not_found|no longer available|does not exist|model_not_found/i.test(String(e.message))) { retired.add(model); continue; }
          if (/503|529|high demand|UNAVAILABLE|overloaded|empty answer/i.test(String(e.message))) continue; // busy or empty: try the next model
          break; // a key or billing problem: trying other models won't help
        }
      }
      out[p] = { ok: false, msg: claude.friendlyError(last), detail: String(last?.message || last).slice(0, 300) };
    };
    const dg = async () => {
      const k = store.getKey('deepgram');
      if (!k) { out.deepgram = { ok: false, msg: 'No key saved.' }; return; }
      try {
        const r = await fetch('https://api.deepgram.com/v1/projects', { headers: { Authorization: `Token ${k}` } });
        out.deepgram = r.ok ? { ok: true, msg: 'Works.' } : { ok: false, msg: `Deepgram rejected the key (${r.status}).` };
      } catch (e) { out.deepgram = { ok: false, msg: `No internet connection to Deepgram. ${e.message}` }; }
    };
    await refreshModels();
    const cat = liveCatalog();
    await Promise.all([tryAi('claude', cat.claude.models), tryAi('gemini', cat.gemini.models),
      tryAi('openai', cat.openai.models), tryAi('groq', cat.groq.models), dg()]);
    if (retired.size !== (settings.retiredModels || []).length) {
      settings = store.saveSettings({ retiredModels: [...retired] });
      await refreshModels(); // moves anything you had picked off a retired model
    }
    return out;
  });

  // ---------- AIs and the practice arena ----------
  // ---------- Interview prep ----------
  // Free AIs first (Groq, then Gemini), Claude Haiku last, so practice doesn't use your Claude credit.
  // Interview prep: Codex on your ChatGPT plan first (if turned on), then the free AIs, then Claude Haiku.
  // The AIs that write samples and coach practice. The one you picked goes first; the rest are backups.
  const prepModels = (only = '') => {
    const keys = aiKeys(); const cat = liveCatalog();
    const usable = (m) => m && keys[providers.providerOf(m)];
    if (only) { if (!usable(only)) throw new Error(only === 'codex' ? 'Codex is not ready. Check it in Settings, or pick another AI.' : `Add your ${providers.CATALOG[providers.providerOf(only)]?.name || 'AI'} key in Settings, or pick another AI.`); return { keys, geminiKind: settings.geminiKind, models: [only] }; }
    const list = [settings.sampleWriter, settings.useCodex && 'codex', cat.groq.models[0], cat.gemini.models[0], 'claude-haiku-5-5'];
    return { keys, geminiKind: settings.geminiKind, models: [...new Set(list.filter(usable))] };
  };
  // The menu of AIs that can write a sample answer: the best model from each service you have a key for.
  const writers = () => {
    const keys = aiKeys(); const cat = liveCatalog(); const out = [];
    for (const p of ['codex', 'groq', 'gemini', 'claude', 'openai']) {
      if (!cat[p] || !keys[p]) continue;
      const ms = p === 'claude' ? ['claude-haiku-5-5', 'claude-sonnet-5-5'] : cat[p].models.slice(0, p === 'gemini' ? 2 : 1);
      for (const m of ms) out.push({ id: m, label: providers.label(m) });
    }
    return out;
  };
  const writerName = (m) => providers.label(m).replace(/\s*\(.*\)$/, '');
  // Money-saving switch: pick the AIs for live answers by how you want to spend.
  //   cheapest: free AIs first (Groq, then Gemini).  balanced: Claude Haiku.  best: Claude Sonnet.
  // Whatever runs out of credit, the backup AI answers instead.
  const planModels = (plan) => {
    const keys = aiKeys(); const cat = liveCatalog(); const has = (p) => Boolean(keys[p] && cat[p]);
    const free = [has('groq') && cat.groq.models[0], has('gemini') && cat.gemini.models[0]].filter(Boolean);
    const haiku = has('claude') && 'claude-haiku-5-5'; const sonnet = has('claude') && 'claude-sonnet-5-5'; const gpt = has('openai') && cat.openai.models[0];
    const pick = (...l) => l.find(Boolean) || '';
    const smart = plan === 'cheapest' ? pick(free[0], haiku, gpt) : plan === 'balanced' ? pick(haiku, gpt, free[0]) : pick(sonnet, gpt, haiku, free[0]);
    const fast = plan === 'cheapest' ? pick(free[0], haiku, gpt) : pick(haiku, free[0], gpt);
    const backup = pick(...[...free, haiku, gpt].filter((m) => m && m !== smart));
    return { smart, fast, backup };
  };
  // About how much one live answer costs with a model (most of the prompt is cached after the first answer).
  const perAnswer = (m) => providers.cost(m, 6000, 350, 5000);
  const planInfo = () => Object.fromEntries(['cheapest', 'balanced', 'best'].map((p) => {
    const m = planModels(p); const usd = m.smart ? perAnswer(m.smart) + (settings.hideHeadline ? 0 : perAnswer(m.fast)) : 0;
    return [p, { ...m, smartName: m.smart ? providers.label(m.smart) : '', usd }];
  }));
  ipcMain.handle('ai:plans', () => ({ plans: planInfo(), chosen: settings.aiPlan || '' }));
  ipcMain.handle('ai:plan', (_e, plan) => {
    if (!['cheapest', 'balanced', 'best'].includes(plan)) return { ok: false, error: 'Unknown choice.' };
    const m = planModels(plan);
    if (!m.smart) return { ok: false, error: 'Add an AI key in Settings first (Groq and Gemini are free).' };
    settings = store.saveSettings({ aiPlan: plan, smartModel: m.smart, fastModel: m.fast || m.smart, backupModel: m.backup || '' }); both('settings', settings);
    return { ok: true, settings, plans: planInfo() };
  });
  ipcMain.handle('iv:writers', () => ({ list: writers(), chosen: settings.sampleWriter || '' }));
  ipcMain.handle('codex:status', async () => {
    const found = codexFound(true);
    return { ...(await codex.status(found)), path: found ? found.exe : '', on: Boolean(settings.useCodex) };
  });
  ipcMain.handle('codex:login', async () => {
    const r = await codex.login(codexFound(true));
    return { ...r, ...(await codex.status(codexFound())) };
  });
  ipcMain.handle('codex:test', async () => {
    const found = codexFound(true); codex.resume(); // a test always really tries
    const t0 = Date.now();
    try {
      const r = await codex.run({ found, system: 'Reply with the single word OK.', user: 'Say OK.', timeoutMs: 120000 });
      return { ok: true, msg: `Works. It answered "${r.text.trim().slice(0, 40)}" in ${Math.round((Date.now() - t0) / 1000)} seconds.` };
    } catch (e) { return { ok: false, msg: e.message }; }
  });
  const ivState = () => {
    for (const d of Object.keys(DRILLS)) interviews.get(d); // make sure both practice sets exist
    return { ...interviews.data, stages: STAGES, targets: TARGET, callPick: interviews.inCall ? interviews.callPick : null, inCall: Boolean(interviews.inCall),
      progress: Object.fromEntries([...interviews.data.interviews.map((iv) => iv.id), ...Object.keys(DRILLS)].map((id) => [id, interviews.progress(id)])) };
  };
  const wrap = (fn) => async (...a) => { try { return { ok: true, ...(await fn(...a)) }; } catch (e) { return { ok: false, error: claude.friendlyError(e) }; } };
  ipcMain.handle('iv:state', () => ivState());
  ipcMain.handle('stats:summary', () => stats.summary({ interviews: interviews.data, callsDir: path.join(app.getPath('userData'), 'calls'), fillerWords: settings.fillerWords }));
  ipcMain.handle('iv:save', (_e, iv) => {
    const saved = interviews.upsertInterview(iv);
    if (!iv.id) attachments.move('posting:new', `posting:${saved.id}`); // files attached while the interview was new
    return ivState();
  });
  ipcMain.handle('iv:delete', (_e, id) => { interviews.deleteInterview(id); return ivState(); });
  ipcMain.handle('iv:active', (_e, id) => { interviews.setActive(id); return ivState(); });
  // The interview this call is for (Start call question, Join call, or the switcher during a call). kind: 'real' | 'practice'.
  ipcMain.handle('iv:live', (_e, id, kind) => { interviews.setLive(id, kind === 'practice' ? 'practice' : 'real'); return ivState(); });
  ipcMain.handle('iv:bank', (_e, id) => { interviews.setBank(id); return ivState(); });
  // Add an interview to your calendar: a calendar file (opens Outlook or Windows Calendar), or Google Calendar in your browser.
  ipcMain.handle('iv:calendar', wrap(async (_e, ivId, kind) => {
    const iv = interviews.get(ivId); if (!iv) throw new Error('That interview was removed.');
    if (!iv.when || Number.isNaN(+new Date(iv.when))) throw new Error('Set a date and time for this interview first.');
    const ev = calendarEvent(iv, STAGES);
    if (kind === 'google') { await shell.openExternal(ev.googleUrl); return {}; }
    const dir = path.join(app.getPath('userData'), 'calendar'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${iv.company.replace(/[^\w -]/g, '').trim() || 'interview'} interview.ics`);
    fs.writeFileSync(file, ev.ics); const err = await shell.openPath(file);
    if (err) throw new Error(`Could not open your calendar app (${err}). The file is saved in ${dir}.`);
    return {};
  }));
  // Your questions and answers as a PDF, to keep open next to the call.
  ipcMain.handle('iv:pdf', wrap(async (_e, ivId) => {
    const iv = interviews.get(ivId); if (!iv) throw new Error('Pick an interview first.');
    const r = await dialog.showSaveDialog(panel, { title: 'Save your questions and answers', defaultPath: path.join(app.getPath('documents'), `${iv.company.replace(/[\\/:*?"<>|]/g, '')} questions and answers.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(qaHtml(iv, STAGES))}`);
      fs.writeFileSync(r.filePath, await win.webContents.printToPDF({ pageSize: 'Letter', printBackground: true, margins: { marginType: 'default' }, generateTaggedPDF: true, generateDocumentOutline: true }));
    } finally { win.destroy(); }
    shell.openPath(r.filePath);
    return { file: r.filePath };
  }));
  ipcMain.handle('iv:addQuestions', (_e, ivId, text) => {
    // A pasted prep guide ("### Q:" blocks) brings its answers and questions-to-ask along. Anything else is one question per line.
    if (/^###\s*(Q|Ask):/m.test(String(text))) { const r = interviews.importGuide(ivId, text); return { ...ivState(), imported: r }; }
    interviews.addQuestions(ivId, String(text).split(/\n+/), 'mine'); return ivState();
  });
  ipcMain.handle('iv:outcome', (_e, ivId, outcome, nextStage) => { if (outcome === 'undo') interviews.undoOutcome(ivId); else interviews.setOutcome(ivId, outcome, nextStage); return ivState(); });
  ipcMain.handle('iv:askThem', wrap(async (_e, ivId) => {
    const iv = interviews.get(ivId); if (!iv) throw new Error('Pick an interview first.');
    const r = await interviewAI.askThemQuestions({ ...prepModels(), settings: aiSettings(), interview: withAttach(iv), avoid: (iv.askThem || []).map((x) => x.text) });
    const list = [...(iv.askThem || [])]; for (const t of r.questions) if (!list.some((x) => x.text.toLowerCase() === t.toLowerCase())) list.push({ id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: t });
    interviews.upsertInterview({ id: ivId, askThem: list });
    return { state: ivState(), model: writerName(r.model) };
  }));
  ipcMain.handle('iv:removeQuestion', (_e, ivId, qId) => { interviews.removeQuestion(ivId, qId); return ivState(); });
  ipcMain.handle('iv:guess', wrap(async (_e, ivId) => {
    if (!interviews.get(ivId)) throw new Error('Pick an interview first.');
    const r = await interviewAI.guessQuestions({ ...prepModels(), interview: withAttach(interviews.get(ivId)) });
    interviews.addQuestions(ivId, r.questions, 'ai'); return { state: ivState(), model: r.model };
  }));
  ipcMain.handle('iv:draftStories', wrap(async () => {
    const notes = await library.searchAsync('project built designed led team problem result failed learned internship', { limit: 10, maxChars: 14000 }, { timeoutMs: 3000 });
    const r = await interviewAI.draftStories({ ...prepModels(), settings: aiSettings(), notes });
    interviews.saveStories(r.stories.map((s) => ({ ...s, kept: false }))); return { state: ivState(), model: r.model };
  }));
  ipcMain.handle('iv:saveStory', (_e, story) => { interviews.saveStories([story]); return ivState(); });
  ipcMain.handle('iv:deleteStory', (_e, id) => { interviews.deleteStory(id); return ivState(); });
  ipcMain.handle('iv:draftAnswer', wrap(async (_e, ivId, qId, model) => {
    const q = interviews.question(ivId, qId); if (!q) throw new Error('That question was removed.');
    const notes = await library.searchAsync(q.text, { limit: 6, maxChars: 7000 }, { timeoutMs: 3000 });
    const stories = interviews.data.stories.filter((s) => s.kept !== false);
    if (model === 'codex') codex.resume(); // you picked Codex on purpose: really try it
    const r0 = await interviewAI.draftAnswer({ ...prepModels(model || ''), settings: aiSettings(), interview: withAttach(interviews.get(ivId)), question: q, notes, stories });
    const r = { ...r0, model: writerName(r0.model) };
    const unchecked = claude.uncheckedNumbers(`${(r.cues || []).join(' ')} ${r.number || ''} ${r.full || ''}`, sourcesFor(notes, stories.map((s) => `${s.result} ${s.number}`).join('\n')));
    interviews.saveDraft(ivId, qId, { ...r, unchecked });
    return { draft: { ...r, unchecked }, state: ivState() };
  }));
  // New technical questions, or resume roast questions, added to their practice set.
  ipcMain.handle('iv:drill', wrap(async (_e, kind, ivId) => {
    if (!DRILLS[kind]) throw new Error('Unknown practice set.');
    const set = interviews.get(kind); const avoid = set.questions.map((q) => q.text);
    // "Matched to my interview" uses the interview you picked on the Tech questions page (else the live or open one).
    const job = interviews.data.interviews.find((x) => x.id === (ivId || interviews.liveId()));
    const notes = await library.searchAsync(kind === 'roast' ? 'resume project internship built designed result' : 'project design circuit firmware sensor test', { limit: 6, maxChars: 8000 }, { timeoutMs: 3000 });
    const r = kind === 'roast'
      ? await interviewAI.roastQuestions({ ...prepModels(), settings: aiSettings(), avoid, notes })
      : await interviewAI.techQuestions({ ...prepModels(), settings: aiSettings(), interview: withAttach(job), topics: settings.techTopics, avoid, notes });
    const added = interviews.addQuestions(kind, r.questions, kind === 'roast' ? 'roast' : 'tech');
    return { state: ivState(), model: writerName(r.model), firstId: added[0]?.id || '' };
  }));
  // Prepare before the call: sample answers for every question in this interview, saved so they show instantly live.
  ipcMain.handle('iv:prepare', wrap(async (_e, ivId) => {
    const iv = interviews.get(ivId); if (!iv) throw new Error('Pick an interview first.');
    const todo = iv.questions.filter((q) => !q.answer?.approved && (!q.draft || q.draft.fromCall)); // her call words are not a prepared answer (saved in q.callAnswer)
    const stories = interviews.data.stories.filter((s) => s.kept !== false);
    let done = 0; let model = ''; let lastErr = null;
    for (const q of todo) {
      send(panel, 'prep', { done, total: todo.length, text: q.text });
      const notes = await library.searchAsync(q.text, { limit: 6, maxChars: 7000 }, { timeoutMs: 3000 });
      try {
        const r = await interviewAI.draftAnswer({ ...prepModels(), settings: aiSettings(), interview: withAttach(iv), question: q, notes, stories });
        const unchecked = claude.uncheckedNumbers(`${(r.cues || []).join(' ')} ${r.number || ''} ${r.full || ''}`, sourcesFor(notes, stories.map((s) => `${s.result} ${s.number}`).join('\n')));
        interviews.saveDraft(ivId, q.id, { ...r, model: writerName(r.model), unchecked }); model = writerName(r.model); done++;
      } catch (e) { lastErr = e; }
    }
    send(panel, 'prep', { done, total: todo.length, finished: true });
    if (todo.length && !done) throw new Error(lastErr ? claude.friendlyError(lastErr) : 'No sample answers could be written. Check your AI keys in Settings.');
    return { state: ivState(), done, total: todo.length, model };
  }));
  // Style notes learned automatically after each practice. Kept short, no repeats, newest 30.
  const learnStyle = (list, from) => {
    const { all, fresh } = mergeStyleNotes(settings.styleNotes || [], list, from);
    if (fresh.length) { settings = store.saveSettings({ styleNotes: all }); both('settings', settings); }
    return fresh.map((n) => n.text);
  };
  ipcMain.handle('iv:points', wrap(async (_e, setId, qId) => {
    const q = interviews.question(setId, qId); if (!q) throw new Error('That question was removed.');
    const notes = await library.searchAsync(q.text, { limit: 5, maxChars: 6000 }, { timeoutMs: 3000 });
    const stories = interviews.data.stories.filter((s) => s.kept !== false);
    return await interviewAI.talkingPoints({ ...prepModels(), settings: aiSettings(), interview: withAttach(interviews.get(setId)), question: q, notes, stories });
  }));
  ipcMain.handle('iv:keep', (_e, ivId, qId, answer) => {
    const q = interviews.keepAnswer(ivId, qId, answer);
    // Your kept answer is in your own voice, so the AI learns from it too (not for technical questions).
    if (q && q.type !== 'technical' && answer.full && String(answer.full).split(/\s+/).length > 25) {
      const samples = (settings.voiceSamples || []).filter((x) => x.q !== q.text);
      settings = store.saveSettings({ voiceSamples: [...samples, { q: q.text, a: String(answer.full) }].slice(-12) }); both('settings', settings);
    }
    return ivState();
  });
  ipcMain.handle('iv:editDraft', (_e, ivId, qId, fields) => { interviews.editDraft(ivId, qId, fields || {}); return ivState(); });
  ipcMain.handle('iv:dropDraft', (_e, ivId, qId) => { interviews.dropDraft(ivId, qId); return ivState(); });
  // "Rewrite key points": your full answer turned into 3 to 5 short cue lines.
  ipcMain.handle('iv:cues', wrap(async (_e, ivId, qId, full) => {
    const q = interviews.question(ivId, qId); if (!q) throw new Error('That question was removed.');
    if (!String(full || '').trim()) throw new Error('Write the full answer first.');
    return await interviewAI.keyPoints({ ...prepModels(), question: q, full: String(full) });
  }));
  ipcMain.handle('iv:grade', wrap(async (_e, ivId, qId, transcript, seconds) => {
    const iv = interviews.get(ivId); const q = interviews.question(ivId, qId); if (!q) throw new Error('That question was removed.');
    const prev = (q.attempts || [])[q.attempts.length - 1] || null;
    const r = await interviewAI.grade({ ...prepModels(), settings: aiSettings(), interview: withAttach(iv), question: q, transcript, seconds, persona: settings.practicePersona || '' });
    const fillerCount = (() => { const c = new WordCounter(settings.fillerWords); c.add(transcript); return Object.values(c.snapshot().filler || {}).reduce((a, b) => a + (Number(b) || 0), 0); })();
    interviews.addAttempt(ivId, qId, { transcript, seconds, beats: r.beats, fix: r.fix, scores: r.scores || null, fillers: fillerCount });
    // What you fixed since your last try at this question: shown as small pills.
    const hits = (b) => (b || []).filter((x) => x.hit).length;
    const avg = (s) => { const v = Object.values(s || {}).map(Number).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
    const fixed = [];
    if (prev) {
      if (typeof prev.fillers === 'number' && fillerCount < prev.fillers) fixed.push(`${prev.fillers - fillerCount} fewer filler words`);
      const [lo, hi] = TARGET[q.type] || TARGET.general;
      const off = (s) => (s < lo ? lo - s : s > hi ? s - hi : 0);
      if (off(seconds) + 5 < off(prev.seconds || 0)) fixed.push(`Closer to ${lo} to ${hi} seconds`);
      if (hits(r.beats) > hits(prev.beats)) fixed.push(`Hit ${hits(r.beats) - hits(prev.beats)} more part${hits(r.beats) - hits(prev.beats) > 1 ? 's' : ''}`);
      if (prev.scores && avg(r.scores) - avg(prev.scores) >= 0.4) fixed.push(`Score up ${(avg(r.scores) - avg(prev.scores)).toFixed(1)}`);
    }
    const learnedNow = learnStyle(r.styleNotes, q.text);
    const best = addBestLine(settings.bestLines || [], r.goodLine, q.text);
    if (best) { settings = store.saveSettings({ bestLines: best }); both('settings', settings); }
    // Count filler words in this try, for free, on this laptop.
    const counter = new WordCounter(settings.fillerWords); counter.add(transcript);
    return { result: { ...r, fillers: counter.snapshot().filler, learnedNow, fixed, firstTry: !prev }, state: ivState() };
  }));
  ipcMain.handle('iv:followUp', (_e, ivId, text) => { const [q] = interviews.addQuestions(ivId, [text], 'followup'); return { state: ivState(), qId: q?.id }; });

  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:state', () => updater.getState());
  ipcMain.handle('update:install', () => updater.installNow());
  ipcMain.handle('ai:catalog', () => ({ catalog: liveCatalog(), version: require('../../package.json').version }));
  ipcMain.handle('ai:refreshModels', async () => { await refreshModels(); return liveCatalog(); });
  ipcMain.handle('arena:run', async (_e, question, models) => {
    const keys = aiKeys(); const notes = await library.searchAsync(question, {}, { timeoutMs: 1500 });
    const transcript = `THEM: ${question}`; const sources = sourcesFor(notes, transcript);
    await Promise.all(models.map(async (model) => {
      const p = providers.providerOf(model);
      if (!keys[p]) { send(panel, 'arena', { model, error: p === 'codex' ? 'Codex is not ready. Check it in Settings.' : `No ${providers.CATALOG[p].name} key yet. Add it in Settings.` }); return; }
      const t0 = Date.now(); let first = 0; let usd = 0; let last = null;
      // If this model is retired or busy, quietly try the next one from the same company.
      const tries = [model, ...liveCatalog()[p].models.filter((m) => m !== model)].slice(0, 3);
      for (const m of tries) {
        try {
          const out = await claude.answerWith({ keys, settings: aiSettings({ live: true }), model: m, transcript, notes, onCost: (c) => { usd = c; },
            onText: (t) => { if (!first) first = Date.now() - t0; send(panel, 'arena', { model, text: t }); } });
          send(panel, 'arena', { model, asked: model, done: true, firstMs: first, totalMs: Date.now() - t0, usd, used: m, unchecked: claude.uncheckedNumbers(out, sources) });
          return;
        } catch (e) {
          last = e;
          if (first || !/404|not_found|no longer available|does not exist|model_not_found|503|529|high demand|UNAVAILABLE|overloaded|empty answer/i.test(String(e.message))) break;
        }
      }
      send(panel, 'arena', { model, error: claude.friendlyError(last) });
    }));
    return { ok: true };
  });
  // You picked a winner. Keep score, and offer it for live answers.
  ipcMain.handle('arena:pick', (_e, model) => {
    const wins = { ...(settings.arenaWins || {}) }; wins[model] = (wins[model] || 0) + 1;
    settings = store.saveSettings({ arenaWins: wins }); both('settings', settings); return settings;
  });
  ipcMain.handle('spending:summary', () => spending.summary());
  // Call reports: every saved call, newest first, and one call in full.
  const callsDir = () => path.join(app.getPath('userData'), 'calls');
  const readCall = (id) => { const f = path.join(callsDir(), path.basename(String(id || ''))); return { f, r: JSON.parse(fs.readFileSync(f, 'utf8')) }; };
  // Before you join (add-on): the interview picked for this call, or one starting within about 2 hours.
  // Company, round, who you meet, tips from your last call for it, your top 3 stories and 2 questions to ask.
  ipcMain.handle('iv:brief', () => {
    if (!interviews) return null;
    const open = (x) => x && !['rejected', 'offer', 'done'].includes(x.status);
    const now = Date.now();
    let iv = interviews.get(interviews.liveId());
    let soon = false;
    if (!open(iv)) {
      iv = interviews.data.interviews.filter((x) => open(x) && x.when).map((x) => ({ x, t: +new Date(x.when) }))
        .filter(({ t }) => t - now < 2 * 3600e3 && now - t < 3600e3).sort((a, b) => a.t - b.t)[0]?.x;
      soon = Boolean(iv);
    }
    if (!iv) return null;
    let tips = [];
    try {
      const files = fs.readdirSync(callsDir()).filter((f) => f.endsWith('.json')).sort().reverse();
      for (const f of files.slice(0, 200)) {
        let r; try { r = JSON.parse(fs.readFileSync(path.join(callsDir(), f), 'utf8')); } catch { continue; }
        if (r && r.ivId === iv.id && r.analysis?.improve?.length) { tips = r.analysis.improve.slice(0, 3); break; }
      }
    } catch { /* no calls yet */ }
    const st = interviews.data.stories || [];
    const stories = [...st.filter((x) => x.kept), ...st.filter((x) => !x.kept)].slice(0, 3).map((x) => ({ title: x.title, number: x.number || '' }));
    return { id: iv.id, company: iv.company, stage: STAGES[iv.stage] || iv.stage, interviewer: iv.interviewer || '', when: iv.when || '', soon,
      tips, stories, askThem: (iv.askThem || []).slice(0, 2).map((x) => x.text) };
  });
  ipcMain.handle('calls:list', () => {
    let names = []; try { names = fs.readdirSync(callsDir()).filter((f) => f.endsWith('.json')); } catch { return []; }
    return names.sort().reverse().slice(0, 300).map((f) => {
      try {
        const r = JSON.parse(fs.readFileSync(path.join(callsDir(), f), 'utf8'));
        return { id: f, startedAt: r.startedAt, mode: r.mode || '', title: autoTitle(r), named: Boolean(r.title), summary: summaryLine(r.report), outcome: r.outcome || '', kind: callKind(r),
          hasReport: Boolean(r.report), words: String(r.transcript || '').split(/\s+/).filter(Boolean).length };
      } catch { // a damaged file still shows, so a call never disappears without a word
        const t = (f.match(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)/) || []); return { id: f, startedAt: t[1] ? `${t[1]}T${t[2]}:${t[3]}:00Z` : new Date(0).toISOString(), title: 'Damaged call file', broken: true, summary: 'This file could not be read.', words: 0 };
      }
    }).filter(Boolean);
  });
  ipcMain.handle('calls:get', (_e, id) => {
    try { const { f, r } = readCall(id); return { id: path.basename(f), startedAt: r.startedAt, mode: r.mode, title: autoTitle(r), report: r.report || '', transcript: r.transcript || '', speakers: r.speakers || null, analysis: r.analysis || null, outcome: r.outcome || '', ivId: r.ivId || '', kind: callKind(r), stats: r.stats || null, file: f }; } catch { return null; }
  });
  // How did it go? Marks the call, moves the interview to its next round (or closes it), and updates what the AI
  // learned across all your interviews: what worked in ones that moved on, and what to avoid from ones that didn't.
  ipcMain.handle('calls:outcome', (_e, id, outcome, stage) => {
    if (!['next', 'rejected', 'offer', ''].includes(outcome)) return { ok: false, error: 'Unknown choice.' };
    let f; let r; try { ({ f, r } = readCall(id)); } catch { return { ok: false, error: 'This call file could not be read.' }; }
    const was = r.outcome || '';
    r.outcome = outcome; fs.writeFileSync(f, JSON.stringify(r, null, 2));
    const iv = interviews.get(r.ivId);
    if (iv && !outcome && was) interviews.undoOutcome(iv.id); // you took the choice back
    else if (iv && outcome && outcome !== was) {
      if (was) interviews.undoOutcome(iv.id); // changed your mind: replace the earlier choice
      const keys = Object.keys(STAGES); const next = keys[Math.min(keys.indexOf(iv.stage) + 1, keys.length - 1)];
      interviews.setOutcome(iv.id, outcome, outcome === 'next' ? (STAGES[stage] ? stage : next === iv.stage ? 'final' : next) : undefined);
    }
    settings = store.saveSettings({ interviewLessons: lessonsFromCalls() }); both('settings', settings);
    return { ok: true, state: ivState(), lessons: settings.interviewLessons };
  });
  // Real interview or Practice: set by itself when the call starts, and you can change it.
  ipcMain.handle('calls:tag', (_e, id, kind) => {
    if (!['real', 'practice'].includes(kind)) return { ok: false, error: 'Unknown tag.' };
    try { const { f, r } = readCall(id); r.kind = kind; fs.writeFileSync(f, JSON.stringify(r, null, 2)); return { ok: true }; } catch { return { ok: false, error: 'This call file could not be read.' }; }
  });
  ipcMain.handle('calls:tally', () => {
    const t = { next: 0, rejected: 0, offer: 0 };
    for (const f of (() => { try { return fs.readdirSync(callsDir()).filter((x) => x.endsWith('.json')); } catch { return []; } })()) {
      try { const o = JSON.parse(fs.readFileSync(path.join(callsDir(), f), 'utf8')).outcome; if (t[o] !== undefined) t[o]++; } catch { /* skip */ }
    }
    return t;
  });
  ipcMain.handle('calls:analyze', wrap(async (_e, id) => analyzeCall(readCall(id).f)));
  // A call report and its transcript as a PDF.
  ipcMain.handle('calls:pdf', wrap(async (_e, id) => {
    const { r } = readCall(id); const title = autoTitle(r);
    const out = await dialog.showSaveDialog(panel, { title: 'Save this call report', defaultPath: path.join(app.getPath('documents'), `${title.replace(/[\\/:*?"<>|]/g, '').slice(0, 60)} call report.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (out.canceled || !out.filePath) return { canceled: true };
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(callHtml(r, title, turns))}`);
      fs.writeFileSync(out.filePath, await win.webContents.printToPDF({ pageSize: 'Letter', printBackground: true, margins: { marginType: 'default' }, generateTaggedPDF: true, generateDocumentOutline: true }));
    } finally { win.destroy(); }
    shell.openPath(out.filePath);
    return { file: out.filePath };
  }));
  // Rename a call (empty name = back to the automatic one). Only the name changes; the transcript stays as it was.
  ipcMain.handle('calls:rename', (_e, id, title) => {
    try { const { f, r } = readCall(id); r.title = String(title || '').trim().slice(0, 120); fs.writeFileSync(f, JSON.stringify(r, null, 2)); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });
  // Who said what: when both voices came through the mic, every line says ME. A free AI guesses each line's speaker.
  // The guess is saved next to the transcript (the original lines are never changed).
  ipcMain.handle('calls:speakers', wrap(async (_e, id) => {
    const { f, r } = readCall(id);
    const lines = turns(r.transcript);
    if (!lines.length) throw new Error('This call has no transcript.');
    const { keys, models, geminiKind } = prepModels(); if (!models.length) throw new Error('Add an AI key in Settings first (Groq and Gemini are free).');
    const user = `This is a speech-to-text transcript of a ${r.mode === 'interview-practice' ? 'job interview' : 'call'} between ME (the student) and THEM (the other person). The speaker labels may be wrong, because both voices went through one mic.
For each numbered line, say who most likely said it: ME or THEM. Questions and prompts are usually THEM; answers about ME's own background are ME.
${lines.map((l, i) => `${i + 1}. ${l.text}`).join('\n')}
Return JSON only: {"speakers":["ME","THEM", ...]} with exactly ${lines.length} items.`;
    // Long calls go in parts of 250 lines, so every line gets a guess.
    const all = []; let used = '';
    for (let i = 0; i < lines.length; i += 250) {
      const part = lines.slice(i, i + 250); let got = null; let last = null;
      const ask = user.replace(/\n(\d+\. [\s\S]*)Return JSON only/, () => `\n${part.map((l, j) => `${j + 1}. ${l.text}`).join('\n')}\nReturn JSON only`).replace(/exactly \d+ items/, () => `exactly ${part.length} items`); // a function, so "$1,000" stays as typed
      for (const model of models) {
        try {
          const out = await providers.stream({ model, keys, geminiKind, system: 'You label speakers in transcripts. Reply with JSON only.', user: ask, maxTokens: 2500, timeoutMs: 90000 });
          const sp = (interviewAI.parseJson(out.text).speakers || []).map((x) => (/them/i.test(x) ? 'THEM' : 'ME'));
          // A count that is a little off: pad or trim, so one slip doesn't throw the whole guess away
          if (Math.abs(sp.length - part.length) > Math.max(3, part.length * 0.1)) throw new Error('The AI returned the wrong number of lines. Try again.');
          got = part.map((_, j) => sp[j] || sp[sp.length - 1] || 'ME'); used = model; break;
        } catch (e) { last = e; }
      }
      if (!got) throw last || new Error('No AI could read this transcript.');
      all.push(...got);
    }
    const cur = JSON.parse(fs.readFileSync(f, 'utf8')); cur.speakers = all; fs.writeFileSync(f, JSON.stringify(cur, null, 2));
    return { speakers: all, model: writerName(used) };
  }));
  ipcMain.handle('knowledge:list', () => filesList());
  ipcMain.handle('knowledge:add', async () => {
    const r = await dialog.showOpenDialog(panel, { properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documents and KiCad files', extensions: ['pdf', 'txt', 'md', 'csv', 'json', 'kicad_pcb', 'kicad_sch'] }] });
    const skipped = r.canceled ? [] : store.addKnowledge(r.filePaths);
    await readMyFiles();
    return { files: filesList(), skipped };
  });
  // Your own page photos. Copied into %APPDATA%\RecordMee\photos, so they stay on this laptop only.
  const PHOTO_SLOTS = ['home', 'practice', 'live', 'questions', 'stories', 'learned', 'facts', 'settings', 'background', 'celebrate', 'cheer1', 'cheer2', 'cheer3'];
  const MOVING = (slot) => slot === 'celebrate' || /^cheer/.test(slot); // GIFs allowed
  const photoDir = () => path.join(app.getPath('userData'), 'photos');
  // The celebration slot also takes a GIF or a short video (your own congratulations animation).
  const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm' };
  ipcMain.handle('photo:pick', async (_e, slot) => {
    if (!PHOTO_SLOTS.includes(slot)) return { ok: false };
    const exts = slot === 'celebrate' ? ['gif', 'mp4', 'webm', 'png', 'jpg', 'jpeg', 'webp'] : MOVING(slot) ? ['png', 'gif', 'webp', 'jpg', 'jpeg'] : ['jpg', 'jpeg', 'png', 'webp'];
    const title = slot === 'celebrate' ? 'Pick your celebration GIF or video' : MOVING(slot) ? 'Pick your cheerleader (a PNG with a see-through background looks best)' : 'Pick a photo';
    const r = await dialog.showOpenDialog(panel, { title, properties: ['openFile'], filters: [{ name: MOVING(slot) ? 'GIF or picture' : 'Photos', extensions: exts }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    const ext = path.extname(r.filePaths[0]).toLowerCase(); if (!MIME[ext] || !exts.includes(ext.slice(1))) return { ok: false, error: MOVING(slot) ? 'Pick a PNG, GIF, WEBP or JPG.' : 'Pick a JPG, PNG or WEBP photo.' };
    if (fs.statSync(r.filePaths[0]).size > 40 * 1024 * 1024) return { ok: false, error: 'That file is over 40 MB. Try a shorter clip.' };
    fs.mkdirSync(photoDir(), { recursive: true });
    const name = `${slot}-${Date.now().toString(36)}${ext}`;
    fs.copyFileSync(r.filePaths[0], path.join(photoDir(), name));
    const old = (settings.photos || {})[slot]; if (old) try { fs.unlinkSync(path.join(photoDir(), path.basename(old))); } catch { /* already gone */ }
    settings = store.saveSettings({ photos: { ...(settings.photos || {}), [slot]: name } }); both('settings', settings);
    return { ok: true };
  });
  ipcMain.handle('photo:get', (_e, slot) => {
    const name = (settings.photos || {})[slot]; if (!name) return null;
    try { const file = path.join(photoDir(), path.basename(name)); return { mime: MIME[path.extname(file).toLowerCase()] || 'image/jpeg', bytes: fs.readFileSync(file) }; } catch { return null; }
  });
  ipcMain.handle('photo:clear', (_e, slot) => {
    const name = (settings.photos || {})[slot];
    if (name) try { fs.unlinkSync(path.join(photoDir(), path.basename(name))); } catch { /* already gone */ }
    const photos = { ...(settings.photos || {}) }; delete photos[slot];
    settings = store.saveSettings({ photos }); both('settings', settings); return { ok: true };
  });
  // ---------- attachments: files and screenshots on a notes box (shown as chips) ----------
  const readShot = async (bytes, mime) => (await providers.readImage({ keys: aiKeys(), geminiKind: settings.geminiKind, bytes, mime })).text;
  const okBox = (box) => /^(facts|background|resume|posting:[\w-]+)$/.test(String(box));
  ipcMain.handle('attach:list', (_e, box) => (okBox(box) ? attachments.list(box) : []));
  ipcMain.handle('attach:add', async (_e, box, file) => {
    if (!okBox(box)) return { ok: false, error: 'Unknown box.' };
    try { return { ok: true, list: await attachments.add(box, file, readShot) }; } catch (e) { return { ok: false, error: claude.friendlyError(e) }; }
  });
  ipcMain.handle('attach:pick', async (_e, box) => {
    if (!okBox(box)) return { ok: false, error: 'Unknown box.' };
    const r = await dialog.showOpenDialog(panel, { title: 'Attach files', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF, pictures, KiCad and text', extensions: ATTACH_EXT }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    let list = attachments.list(box);
    try { for (const f of r.filePaths.slice(0, 10)) list = await attachments.add(box, { name: path.basename(f), bytes: fs.readFileSync(f) }, readShot); }
    catch (e) { return { ok: false, error: claude.friendlyError(e), list: attachments.list(box) }; }
    return { ok: true, list };
  });
  ipcMain.handle('attach:remove', (_e, id) => attachments.remove(id));
  ipcMain.handle('attach:bytes', (_e, id) => attachments.bytes(id));
  // Screenshot to text: pick image files (or paste one), and an AI copies the text out of it.
  ipcMain.handle('image:pickText', async () => {
    const r = await dialog.showOpenDialog(panel, { title: 'Pick screenshots', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const parts = []; let model = '';
    try {
      for (const f of r.filePaths.slice(0, 6)) {
        const ext = path.extname(f).toLowerCase().replace('.', '').replace('jpg', 'jpeg');
        const out = await providers.readImage({ keys: aiKeys(), geminiKind: settings.geminiKind, bytes: fs.readFileSync(f), mime: `image/${ext}` });
        parts.push(out.text); model = out.model;
      }
    } catch (e) { return { ok: false, error: claude.friendlyError(e) }; }
    return { ok: true, text: parts.join('\n\n'), model };
  });
  ipcMain.handle('image:text', async (_e, bytes, mime) => {
    try { const out = await providers.readImage({ keys: aiKeys(), geminiKind: settings.geminiKind, bytes, mime }); return { ok: true, ...out }; }
    catch (e) { return { ok: false, error: claude.friendlyError(e) }; }
  });
  ipcMain.handle('knowledge:remove', async (_e, name) => { store.removeKnowledge(name); await readMyFiles(); return filesList(); });
  // Free local speech model
  ipcMain.handle('model:status', () => ({ ready: localstt.modelReady(modelsRoot()), sizeMB: localstt.MODEL.sizeMB }));
  ipcMain.handle('model:download', async () => {
    try { await localstt.downloadModel(modelsRoot(), (p) => send(panel, 'status', { model: p })); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  // Library and prep packs
  ipcMain.handle('lib:catalog', () => library.catalogAsync()); // from the helper, so a big library isn't read here at start
  // kind 'files': pick one or more .zip or .json files. kind 'folder': pick an unzipped export folder.
  ipcMain.handle('lib:importExport', async (_e, kind = 'files') => {
    const r = kind === 'folder'
      ? await dialog.showOpenDialog(panel, { title: 'Pick the folder you unzipped', properties: ['openDirectory'] })
      : await dialog.showOpenDialog(panel, { title: 'Pick your Claude export files (you can pick several)', properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Claude export', extensions: ['zip', 'json'] }] });
    if (r.canceled) return { canceled: true };
    try { return { ok: true, ...library.importClaudeExport(r.filePaths) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('lib:addFolder', async (_e, kind) => {
    if (kind === 'claude-code') {
      const p = library.claudeCodeFolder();
      if (!fs.existsSync(p)) return { ok: false, error: `No Claude Code folder at ${p}` };
      library.addFolder(p, 'claude-code'); return { ok: true };
    }
    const r = await dialog.showOpenDialog(panel, { title: 'Pick a folder of notes', properties: ['openDirectory'] });
    if (r.canceled) return { canceled: true };
    library.addFolder(r.filePaths[0]); return { ok: true };
  });
  ipcMain.handle('lib:removeFolder', (_e, p) => { library.removeFolder(p); return library.catalog(); });
  ipcMain.handle('lib:savePack', (_e, pack) => { library.savePack(pack); return library.catalog(); });
  ipcMain.handle('lib:deletePack', (_e, id) => { library.deletePack(id); return library.catalog(); });
  ipcMain.handle('lib:setActive', (_e, id) => { library.setActive(id); return library.catalog(); });
  ipcMain.handle('lib:test', async (_e, q) => { const t0 = Date.now(); const hits = await library.searchAsync(q, {}, { timeoutMs: 5000 }); return { hits, ms: Date.now() - t0, pieces: library.count }; });
  ipcMain.handle('call:start', () => startCall());
  ipcMain.handle('call:stop', () => stopCall());
  ipcMain.on('audio', (_e, speaker, buf) => {
    const pcm = Buffer.from(buf);
    if (voice && speaker === 'me') voice.stream.write(pcm);
    else if (call?.streams[speaker]) call.streams[speaker].write(pcm);
  });

  // ---------- My voice: record a sample answer out loud ----------
  ipcMain.handle('voice:start', () => {
    if (call) return { ok: false, error: 'End the call before recording a sample.' };
    if (voice) { voice.stream.close(); voice = null; } // a second click before the first finished
    const dgKey = store.getKey('deepgram');
    const useLocal = settings.sttEngine === 'local' || !dgKey; // follow your Settings choice
    if (useLocal && !localstt.modelReady(modelsRoot())) return { ok: false, error: dgKey ? 'Download the free speech model in Settings first, or switch speech-to-text to Deepgram.' : 'Add a Deepgram key or download the free speech model first.' };
    const finals = []; let live = '';
    const onSegment = (seg) => {
      if (!seg.text) return;
      if (seg.isFinal) { finals.push(seg.text); live = ''; } else live = seg.text;
      send(panel, 'voice', { text: [...finals, live].join(' ').trim() });
    };
    // Speech-to-text problems (no credit, rejected key, no internet) show on screen instead of failing silently.
    const opened = Date.now(); let readyLogged = false;
    const opts = { speaker: 'me', onSegment, onStatus: (_sp, status) => {
      if (!readyLogged && /^connected/.test(status)) { readyLogged = true; perf.log('stt.ready', { speaker: 'voice', engine: useLocal ? 'local' : 'deepgram', ms: Date.now() - opened }); }
      if (/^error/.test(status)) send(panel, 'voice', { error: status.replace(/^error:\s*/, '') });
    } };
    try {
      const stream = useLocal ? new localstt.LocalStream({ root: modelsRoot(), ...opts }) : new DeepgramStream({ apiKey: dgKey, keyterms: keyterms(), ...opts });
      voice = { stream, text: () => [...finals, live].join(' ').trim() };
    } catch (e) { return { ok: false, error: `Speech-to-text could not start: ${e.message}` }; }
    return { ok: true };
  });
  ipcMain.handle('voice:stop', async () => {
    if (!voice) return { text: '' };
    const v = voice; voice = null;
    v.stream.close(); // asks Deepgram to send its last words now
    await new Promise((r) => setTimeout(r, 900)); // let the last words arrive
    return { text: v.text() };
  });

  // ---------- My facts: draft a fact sheet from your library ----------
  ipcMain.handle('facts:draft', async () => {
    const apiKey = store.getKey('anthropic');
    if (!apiKey) return { ok: false, error: 'Add your Claude API key in Settings first.' };
    let budget = 300000; const sources = [];
    for (const d of library.docsForPack()) {
      if (budget <= 0) break;
      const t = d.text.slice(0, Math.min(20000, budget)); budget -= t.length;
      sources.push({ title: d.title, text: t });
    }
    const docs = store.knowledgeBlocks();
    if (!sources.length && !docs.length) return { ok: false, error: 'Import your Claude chats or add files first, so there is something to read.' };
    try { return { ok: true, text: await claude.draftFactSheet({ apiKey, settings, sources, docs }) }; }
    catch (e) { return { ok: false, error: claude.friendlyError(e) }; }
  });
  ipcMain.on('trigger', () => askAnswer('button'));
  ipcMain.on('expand', () => askAnswer('expand'));
  ipcMain.on('nextMatch', () => nextMatch());
  ipcMain.on('shorter', () => askAnswer('shorter'));
  // A link you clicked in a text box opens in your browser (web links only).
  ipcMain.on('link:open', (_e, url) => { try { const u = new URL(String(url)); if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href); } catch { /* not a link */ } });
  // Recap: show what they just asked, from the transcript (no AI, instant).
  ipcMain.on('recap', () => {
    if (!call) { both('answer', { state: 'error', text: 'Start a call first.' }); return; }
    call.flushing = true; try { call.turns.flush('them'); } finally { call.flushing = false; }
    const all = call.turns.transcript || [];
    const last = [...all].reverse().find((t) => t.speaker === 'them') || [...all].reverse().find((t) => /\?\s*$/.test(t.text)) || all[all.length - 1];
    ov?.showCaptions();
    both('answer', { state: 'start', source: 'recap', heard: last?.text || '' });
    both('answer', { state: 'body', text: last ? `They asked: ${last.text}` : 'Nothing heard yet.' });
    both('answer', { state: 'done', firstMs: 0, totalMs: 0, unchecked: [], partial: 'recap' });
  });
  // The captions and the button: drag (main follows the cursor only while the mouse is down), fit to what they show,
  // and the X. No mouse watching outside a drag.
  ipcMain.on('overlay:drag', (e, phase, kind) => {
    const win = ov?.which(e.sender); if (!win) return;
    if (phase === 'start') ov.startDrag(win, kind); else if (phase === 'end') ov.endDrag(win);
  });
  ipcMain.on('overlay:fit', (e, size) => { const win = ov?.which(e.sender); if (win) ov.fit(win, size); });
  ipcMain.on('overlay:dismiss', () => both('answer', { state: 'clear' }));
  // The X on the captions: clear and hide them. They come back with the next answer (Right Ctrl or the panel).
  ipcMain.on('overlay:hide', () => { both('answer', { state: 'clear' }); ov?.hideCaptions(); });
  // Timings from the windows (mic, system audio, first sound). Only step names and numbers are kept.
  ipcMain.on('perf:log', (_e, event, data) => { if (typeof event === 'string') perf.log(`ui.${event}`, data); });
  // Settings, Advanced, Help us fix it: a short report she can paste to us. No transcripts, keys or notes.
  ipcMain.handle('diag:copy', () => { const text = diagnostics(); clipboard.writeText(text); return text; });
}

// Your keys, settings, library and call history always live in %APPDATA%\RecordMee.
// Pinned here so an update or a rename can never move them or start you from an empty folder.
// Never change this line.
app.setPath('userData', path.join(app.getPath('appData'), 'RecordMee'));

if (process.platform === 'win32') app.setAppUserModelId('com.recordmee.app'); // taskbar shows the RecordMee icon

// Only one copy of the app. A second double-click shows the first window instead of a second overlay.
const firstCopy = app.requestSingleInstanceLock();
if (!firstCopy) app.quit();
app.on('second-instance', () => { if (panel && !panel.isDestroyed()) { if (panel.isMinimized()) panel.restore(); panel.focus(); } });

// The windows only show our own pages. A dropped file or a link can't load another page or open a window.
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
});

app.whenReady().then(() => {
  if (!firstCopy) return;
  settings = store.getSettings();
  library = new Library(path.join(app.getPath('userData'), 'library'));
  interviews = new Interviews(app.getPath('userData'));
  interviews.setFacts(settings.factSheet); // her project words fix misheard words in questions
  attachments = new Attachments(app.getPath('userData'));
  readMyFiles().catch(() => {});
  spending.init(app.getPath('userData'));
  app.on('before-quit', () => spending.flush());
  setupLoopback();
  perf.init(app.getPath('userData'));
  perf.log('app.start', { version: require('../../package.json').version, displays: screen.getAllDisplays().length });
  app.on('will-quit', () => perf.flush());
  updater.startUpdater((state) => send(panel, 'status', { update: state })); setupIPC(); createWindows(); setupTriggers();
  // The library search lives in its own helper process: it loads the saved index (or builds it once) off the main process.
  library.startHelper({ log: perf.log, fork: () => require('electron').utilityProcess.fork(helperScript('library-host.js'), [], { serviceName: 'RecordMee library' }) });
  setTimeout(() => refreshModels().catch(() => {}), 3000); // check which models your keys can use
  // Free speech-to-text: load the model in its helper process soon after start, so Start call and Record are instant.
  setTimeout(() => { if (settings.sttEngine === 'local' || !store.hasKey('deepgram')) warmLocal(); }, 1500);
  setTimeout(() => cacheScreens(), 2000); // so their audio starts at once when a call starts
  setTimeout(() => perf.log('keys.hook', { mode: triggers.hookMode(), rightCtrl: Boolean(settings.triggerRightCtrl), mouse: Boolean(settings.triggerMouseButton) }), 4000);
  if (settings.useCodex) codex.status(codexFound()).catch(() => {}); // skips Codex in prep if it isn't signed in
});
app.on('will-quit', () => triggers.stop());
app.on('will-quit', () => { try { library?.stopHelper?.(); } catch { /* not started */ } });

// RecordMee main process: windows, call flow, speech-to-text, Claude, coach.
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, screen, session, desktopCapturer, dialog } = require('electron');
const store = require('./store');
const claude = require('./claude');
const triggers = require('./triggers');
const { DeepgramStream, costPerMinute } = require('./deepgram');
const { Turns } = require('./turns');
const { WordCounter } = require('./words');
const { isQuestion } = require('./question');
const { Library } = require('./library');
const localstt = require('./localstt');
const modelsRoot = () => path.join(app.getPath('userData'), 'models');
let library = null;

let panel = null; let overlay = null;
let settings = null;
let call = null; // state of the current call

const NUDGE_GAP_MS = 120000; // at most one live nudge every 2 minutes

function send(win, ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }
const both = (ch, data) => { send(panel, ch, data); send(overlay, ch, data); };

function createWindows() {
  const webPreferences = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false };

  panel = new BrowserWindow({ width: 1000, height: 760, title: 'RecordMee', backgroundColor: '#0f1115',
    icon: path.join(__dirname, '../../build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), webPreferences });
  panel.removeMenu();
  panel.loadFile(path.join(__dirname, '../renderer/panel.html'));

  const { bounds } = screen.getPrimaryDisplay();
  overlay = new BrowserWindow({
    ...bounds, transparent: true, frame: false, resizable: false, movable: false, hasShadow: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, webPreferences,
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true);
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.loadFile(path.join(__dirname, '../renderer/overlay.html'));
  overlay.once('ready-to-show', () => overlay.showInactive());
  applyShareHiding();

  panel.on('closed', () => { stopCall(); app.quit(); });
}

function applyShareHiding() {
  for (const w of [overlay, panel]) if (w && !w.isDestroyed()) w.setContentProtection(Boolean(settings.hideFromShare));
}

// System audio ("them") without a screen picker: pick the screen in code, return loopback audio.
function setupLoopback() {
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => callback({ video: sources[0], audio: 'loopback' }));
  });
}

function setupTriggers() {
  triggers.setup(settings, {
    onTrigger: () => askAnswer('manual'),
    onPanic: () => { if (!overlay) return; overlay.isVisible() ? overlay.hide() : overlay.showInactive(); },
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

function startCall() {
  if (call) return { ok: true };
  const local = settings.sttEngine === 'local';
  if (local && !localstt.modelReady(modelsRoot())) return { ok: false, error: 'Download the free speech model in Settings first (one time, about 310 MB).' };
  const dgKey = local ? '' : store.getKey('deepgram');
  if (!local && !dgKey) return { ok: false, error: 'Add your Deepgram key in Settings, or switch speech-to-text to "On my laptop".' };

  const counter = new WordCounter(settings.fillerWords);
  call = {
    startedAt: Date.now(), counter, coachLog: [], lastNudge: 0, answering: null, usdAtStart: claude.usage.usd,
    turns: new Turns(onTurn), streams: {}, meSpeakingAt: 0, docs: store.knowledgeBlocks(),
  };
  try { library.build(true); } catch (e) { send(panel, 'status', { library: `Library error: ${e.message}` }); }
  const onSegment = (seg) => {
    if (!call) return;
    if (seg.speaker === 'me' && (seg.interim || seg.speechStarted)) call.meSpeakingAt = Date.now();
    const r = call.turns.segment(seg);
    if (!r.echo && seg.text) {
      send(panel, 'transcript', { speaker: seg.speaker, text: seg.text, final: seg.isFinal });
      if (seg.speaker === 'me') send(overlay, 'heard', { text: seg.text, final: seg.isFinal }); // moves the teleprompter
    }
  };
  const onStatus = (speaker, status) => send(panel, 'status', { stt: { speaker, status } });
  try {
    for (const speaker of ['me', 'them']) {
      call.streams[speaker] = local
        ? new localstt.LocalStream({ root: modelsRoot(), speaker, onSegment, onStatus })
        : new DeepgramStream({ apiKey: dgKey, speaker, onSegment, onStatus });
    }
  } catch (e) { call = null; return { ok: false, error: `Speech-to-text could not start: ${e.message}` }; }
  send(panel, 'capture', { start: true });
  return { ok: true };
}

async function stopCall() {
  if (!call) return;
  const ended = call; call = null;
  send(panel, 'capture', { stop: true });
  ended.answering?.abort();
  for (const s of Object.values(ended.streams)) s.close();
  const transcript = ended.turns.full();
  if (!transcript) return;
  const stats = ended.counter.snapshot(15);
  const record = { startedAt: new Date(ended.startedAt).toISOString(), mode: settings.mode, transcript, stats, coachLog: ended.coachLog };
  let text = '';
  if (settings.coachReport && store.hasKey('anthropic')) {
    send(panel, 'report', { loading: true });
    try { text = await claude.report({ apiKey: store.getKey('anthropic'), settings, transcript, stats }); }
    catch (e) { text = `Could not make the report: ${e.message}`; }
  }
  record.report = text;
  const dir = path.join(app.getPath('userData'), 'calls');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${record.startedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
  send(panel, 'report', { text, stats, file });
}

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
  } else {
    pushStats();
    if (!settings.alwaysAnswer || overCap()) return;
    let q = isQuestion(turn.text);
    if (q === 'maybe' && store.hasKey('anthropic')) {
      try { q = (await claude.isQuestionLLM({ apiKey: store.getKey('anthropic'), settings, text: turn.text })) ? 'yes' : 'no'; } catch { q = 'no'; }
    }
    if (q === 'yes') askAnswer('auto');
  }
}

// Search the active prep pack with their last question plus the last few lines.
function findNotes() {
  try {
    const q = [call.turns.lastThem()?.text || '', call.turns.recent(30)].join(' ');
    return library.search(q);
  } catch { return []; }
}

async function askAnswer(source) {
  if (!call) { both('answer', { state: 'error', text: 'Start a call first.' }); return; }
  if (overCap()) { both('answer', { state: 'error', text: 'Spend limit reached for this call. Raise it in Settings.' }); return; }
  const apiKey = store.getKey('anthropic');
  if (!apiKey) { both('answer', { state: 'error', text: 'Add your Claude API key in Settings.' }); return; }
  call.answering?.abort();
  const ctrl = new AbortController(); call.answering = ctrl;
  const t0 = Date.now(); let first = 0;
  both('answer', { state: 'start', source });
  try {
    const full = await claude.answer({
      apiKey, settings, transcript: call.turns.recent(90), docs: call.docs, notes: findNotes(), signal: ctrl.signal,
      onText: (text) => { if (!first) first = Date.now() - t0; both('answer', { state: 'delta', text }); },
    });
    both('answer', { state: 'done', text: full, firstMs: first, totalMs: Date.now() - t0 });
  } catch (e) {
    if (!ctrl.signal.aborted) both('answer', { state: 'error', text: e.message });
  } finally {
    if (call && call.answering === ctrl) call.answering = null;
    pushStats();
  }
}

async function maybeCoach(turn) {
  if (!settings.coachLive && !settings.coachReport) return;
  const q = call.turns.lastThem();
  if (!q || turn.text.split(/\s+/).length < 12 || overCap()) return;
  const apiKey = store.getKey('anthropic'); if (!apiKey) return;
  let r;
  try {
    r = await claude.coach({ apiKey, settings, question: q.text, answerText: turn.text, context: call.turns.recent(120), notes: library.search(q.text, { limit: 3, maxChars: 2500 }) });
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

// ---------- IPC ----------
function setupIPC() {
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:save', (_e, patch) => {
    settings = store.saveSettings(patch);
    applyShareHiding(); setupTriggers();
    if (call) call.counter.setFillers(settings.fillerWords);
    both('settings', settings);
    return settings;
  });
  ipcMain.handle('key:set', (_e, name, value) => {
    if (!['anthropic', 'deepgram'].includes(name)) return { ok: false };
    try { store.setKey(name, (value || '').trim()); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('key:status', () => ({ anthropic: store.hasKey('anthropic'), deepgram: store.hasKey('deepgram') }));
  ipcMain.handle('knowledge:list', () => store.listKnowledge());
  ipcMain.handle('knowledge:add', async () => {
    const r = await dialog.showOpenDialog(panel, { properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documents', extensions: ['pdf', 'txt', 'md', 'csv', 'json'] }] });
    const skipped = r.canceled ? [] : store.addKnowledge(r.filePaths);
    return { files: store.listKnowledge(), skipped };
  });
  ipcMain.handle('knowledge:remove', (_e, name) => { store.removeKnowledge(name); return store.listKnowledge(); });
  // Free local speech model
  ipcMain.handle('model:status', () => ({ ready: localstt.modelReady(modelsRoot()), sizeMB: localstt.MODEL.sizeMB }));
  ipcMain.handle('model:download', async () => {
    try { await localstt.downloadModel(modelsRoot(), (p) => send(panel, 'status', { model: p })); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  // Library and prep packs
  ipcMain.handle('lib:catalog', () => library.catalog());
  ipcMain.handle('lib:importExport', async () => {
    const r = await dialog.showOpenDialog(panel, { title: 'Pick your Claude data export (.zip)', properties: ['openFile'],
      filters: [{ name: 'Claude export', extensions: ['zip', 'json'] }] });
    if (r.canceled) return { canceled: true };
    try { return { ok: true, ...library.importClaudeExport(r.filePaths[0]) }; } catch (e) { return { ok: false, error: e.message }; }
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
  ipcMain.handle('lib:test', (_e, q) => { const t0 = Date.now(); const hits = library.search(q); return { hits, ms: Date.now() - t0, pieces: library.count }; });
  ipcMain.handle('call:start', () => startCall());
  ipcMain.handle('call:stop', () => stopCall());
  ipcMain.on('audio', (_e, speaker, buf) => { if (call?.streams[speaker]) call.streams[speaker].write(Buffer.from(buf)); });
  ipcMain.on('trigger', () => askAnswer('button'));
  ipcMain.on('overlay:mouse', (_e, inside) => overlay?.setIgnoreMouseEvents(!inside, { forward: true }));
  ipcMain.on('overlay:save', (_e, patch) => { settings = store.saveSettings({ overlay: patch }); send(panel, 'settings', settings); });
  ipcMain.on('overlay:dismiss', () => both('answer', { state: 'clear' }));
}

if (process.platform === 'win32') app.setAppUserModelId('com.recordmee.app'); // taskbar shows the RecordMee icon

app.whenReady().then(() => {
  settings = store.getSettings();
  library = new Library(path.join(app.getPath('userData'), 'library'));
  setupLoopback(); setupIPC(); createWindows(); setupTriggers();
});
app.on('will-quit', () => triggers.stop());

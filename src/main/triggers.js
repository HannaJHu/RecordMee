// Ways to ask for an answer: tap Right Ctrl alone, a mouse side button, an extra key, or the on-screen button.
// Keys like Ctrl+Shift+Space use Electron's globalShortcut (no hook needed).
// Right Ctrl and the mouse button need a system-wide hook (uiohook-napi). It runs in its own helper process
// (hook-host.js), so a busy main process can never hold up her mouse or keyboard. If the helper can't start,
// the hook runs here instead (the old way) so the triggers still work.
const { globalShortcut } = require('electron');
const { helperScript } = require('./helperpath');

// Is the hook package installed? (Checked without loading it here: the helper loads it.)
let found;
function available() {
  if (found === undefined) { try { found = !process.env.RECORDMEE_NO_HOOK && Boolean(require.resolve('uiohook-napi')); } catch { found = false; } }
  return found;
}
let hookLib;
function lib() {
  if (hookLib !== undefined) return hookLib;
  try { hookLib = process.env.RECORDMEE_NO_HOOK ? null : require('uiohook-napi'); } catch { hookLib = null; }
  return hookLib;
}

let host = null; let hostBroken = false; let inProcess = null; let current = null; let handlers = null; let lastError = '';
let mode = 'off'; // 'helper' | 'in-process' | 'off'

const want = (s) => ({ rightCtrl: Boolean(s.triggerRightCtrl), mouseButton: Number(s.triggerMouseButton) || 0 });

function startHost() {
  if (host || hostBroken) return host;
  const { utilityProcess } = require('electron');
  try {
    host = utilityProcess.fork(helperScript('hook-host.js', __dirname), [], { serviceName: 'RecordMee keys' });
  } catch (e) { hostBroken = true; lastError = e.message; return null; }
  let ready = false;
  host.on('message', (m) => {
    if (!m) return;
    if (m.type === 'trigger') handlers?.onTrigger();
    else if (m.type === 'status') {
      if (m.ok) { ready = true; mode = m.running ? 'helper' : 'off'; lastError = ''; }
      else { lastError = m.error || 'unknown'; if (!ready) fallback(); }
    }
  });
  host.on('exit', () => {
    host = null;
    if (!ready) { fallback(); return; }
    // It stopped after working: start it again, at most twice, then hook in this process.
    restarts++;
    if (restarts > 2) { fallback(); return; }
    if (!stopped) setTimeout(() => { if (!stopped && current) configure(current); }, 1000);
  });
  return host;
}

// The helper could not start: hook in this process (only when a hook trigger is on).
function fallback() {
  try { host?.kill(); } catch { /* already gone */ }
  hostBroken = true; host = null;
  if (current && !stopped) configure(current);
}

let stopped = false; let restarts = 0;
function configure(settings) {
  const w = want(settings);
  const needed = w.rightCtrl || w.mouseButton;
  if (!available()) { mode = 'off'; return; }
  if (!hostBroken) {
    if (!needed && !host) { mode = 'off'; return; }
    const h = startHost();
    if (h) { h.postMessage({ type: 'config', ...w }); return; }
  }
  // In-process fallback.
  if (!inProcess && needed && lib()) {
    const { createWatcher } = require('./hookwatch');
    try { inProcess = createWatcher(lib(), () => handlers?.onTrigger()); } catch (e) { lastError = e.message; return; }
  }
  if (inProcess) { try { inProcess.configure(w); mode = inProcess.running ? 'in-process' : 'off'; } catch (e) { lastError = e.message; mode = 'off'; } }
}

function setup(settings, h) {
  handlers = h; current = settings; stopped = false;
  globalShortcut.unregisterAll();
  const notes = [];
  for (const [acc, fn, label] of [[settings.triggerAccelerator, h.onTrigger, 'answer key'], [settings.panicAccelerator, h.onPanic, 'hide key'], [settings.expandAccelerator, h.onExpand, 'expand key']]) {
    if (!fn || !acc) continue;
    try { if (!globalShortcut.register(acc, fn)) notes.push(`${label} "${acc}" is used by another app`); }
    catch { notes.push(`${label} "${acc}" is not a valid key`); }
  }
  if (callKeysOn) setCallKeys(true, notes);
  configure(settings);
  if (!available() && (settings.triggerRightCtrl || settings.triggerMouseButton)) notes.push('Right Ctrl and mouse buttons need the uiohook-napi package');
  h.onStatus(notes);
}

// Keys that only work during a call, so they never take a key from another app the rest of the time:
// Next match (default Ctrl+Shift+N, which is also Chrome's private window key).
let callKeysOn = false; let callKeys = [];
function setCallKeys(on, notes = null) {
  for (const acc of callKeys) { try { globalShortcut.unregister(acc); } catch { /* not ours */ } }
  callKeys = []; callKeysOn = on;
  if (!on || !current || !handlers) return;
  for (const [acc, fn, label] of [[current.nextMatchAccelerator, handlers.onNextMatch, 'next match key']]) {
    if (!fn || !acc) continue;
    try { if (globalShortcut.register(acc, fn)) callKeys.push(acc); else notes?.push(`${label} "${acc}" is used by another app`); }
    catch { notes?.push(`${label} "${acc}" is not a valid key`); }
  }
}

function stop() {
  stopped = true;
  globalShortcut.unregisterAll();
  try { host?.postMessage({ type: 'stop' }); host?.kill(); } catch { /* already gone */ }
  host = null;
  inProcess?.stop();
}

module.exports = { setup, stop, setCallKeys, hasHook: () => available(), hookMode: () => mode, hookError: () => lastError };

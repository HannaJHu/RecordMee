// Helper process for the Right Ctrl tap and the mouse side button (started by triggers.js with Electron's utilityProcess).
// The keyboard and mouse hook (uiohook-napi) is system wide: Windows waits for it on every key press and every mouse move.
// Running it here, away from the app's main process, means a busy app can never make her mouse or keyboard stutter.
const { createWatcher } = require('./hookwatch');

const say = (msg) => process.parentPort.postMessage(msg);
let watcher = null;

process.parentPort.on('message', (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'config') {
      if (!watcher) watcher = createWatcher(require('uiohook-napi'), () => say({ type: 'trigger' }));
      watcher.configure({ rightCtrl: Boolean(m.rightCtrl), mouseButton: Number(m.mouseButton) || 0 });
      say({ type: 'status', ok: true, running: watcher.running });
    } else if (m.type === 'stop') { watcher?.stop(); say({ type: 'status', ok: true, running: false }); }
  } catch (err) { say({ type: 'status', ok: false, error: String(err && err.message || err).slice(0, 200) }); }
});

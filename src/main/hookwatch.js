// Watches for a Right Ctrl tap (alone, under 400 ms) and an optional mouse button, with uiohook-napi.
// Used by the helper process (hook-host.js), and in the main process only if the helper cannot start.
// The hook only runs while one of these triggers is on: with both off, no system-wide hook is installed at all.
function createWatcher(lib, onTrigger, now = () => Date.now()) {
  const { uIOhook } = lib;
  const RIGHT_CTRL = lib.UiohookKey?.CtrlRight ?? 3613;
  const cfg = { rightCtrl: false, mouseButton: 0 };
  let ctrlDown = false; let otherKey = false; let downAt = 0; let mouseOn = false;
  const w = { running: false };

  uIOhook.on('keydown', (e) => {
    if (e.keycode === RIGHT_CTRL) { if (!ctrlDown) { ctrlDown = true; otherKey = false; downAt = now(); } }
    else if (ctrlDown) otherKey = true; // Right Ctrl + another key = a normal shortcut, ignore it
  });
  uIOhook.on('keyup', (e) => {
    if (e.keycode !== RIGHT_CTRL) return;
    const tap = ctrlDown && !otherKey && now() - downAt < 400;
    ctrlDown = false;
    if (tap && cfg.rightCtrl) onTrigger();
  });
  const onMouse = (e) => { if (cfg.mouseButton && e.button === cfg.mouseButton) onTrigger(); };

  w.configure = ({ rightCtrl, mouseButton }) => {
    cfg.rightCtrl = Boolean(rightCtrl); cfg.mouseButton = Number(mouseButton) || 0;
    // Mouse events are only listened to when a mouse button is picked.
    if (cfg.mouseButton && !mouseOn) { uIOhook.on('mousedown', onMouse); mouseOn = true; }
    if (!cfg.mouseButton && mouseOn) { uIOhook.removeListener?.('mousedown', onMouse); mouseOn = false; }
    const want = cfg.rightCtrl || Boolean(cfg.mouseButton);
    if (want && !w.running) { uIOhook.start(); w.running = true; }
    else if (!want && w.running) { uIOhook.stop(); w.running = false; }
  };
  w.stop = () => { if (w.running) { try { uIOhook.stop(); } catch { /* already stopped */ } w.running = false; } };
  return w;
}

module.exports = { createWatcher };

// Ways to ask for an answer: tap Right Ctrl alone, a mouse side button, an extra key, or the on-screen button.
const { globalShortcut } = require('electron');

let hook = null;
try { hook = process.env.RECORDMEE_NO_HOOK ? null : require('uiohook-napi'); } catch { hook = null; }

const RIGHT_CTRL = hook?.UiohookKey?.CtrlRight ?? 3613; // Right Ctrl

function setup(settings, { onTrigger, onPanic, onStatus, onExpand }) {
  globalShortcut.unregisterAll();
  const notes = [];

  for (const [acc, fn, label] of [[settings.triggerAccelerator, onTrigger, 'answer key'], [settings.panicAccelerator, onPanic, 'hide key'], [settings.expandAccelerator, onExpand, 'expand key']]) {
    if (!fn) continue;
    if (!acc) continue;
    try { if (!globalShortcut.register(acc, fn)) notes.push(`${label} "${acc}" is used by another app`); }
    catch { notes.push(`${label} "${acc}" is not a valid key`); }
  }

  if (hook && !setup.started) {
    const { uIOhook } = hook;
    let ctrlDown = false; let otherKey = false; let downAt = 0;
    uIOhook.on('keydown', (e) => {
      if (e.keycode === RIGHT_CTRL) { if (!ctrlDown) { ctrlDown = true; otherKey = false; downAt = Date.now(); } }
      else if (ctrlDown) otherKey = true; // Right Ctrl + another key = a normal shortcut, ignore it
    });
    uIOhook.on('keyup', (e) => {
      if (e.keycode !== RIGHT_CTRL) return;
      const tap = !otherKey && Date.now() - downAt < 400;
      ctrlDown = false;
      if (tap && setup.current.triggerRightCtrl) onTrigger();
    });
    uIOhook.on('mousedown', (e) => {
      const b = setup.current.triggerMouseButton;
      if (b && e.button === b) onTrigger();
    });
    try { uIOhook.start(); setup.started = true; } catch (err) { notes.push(`keyboard hook failed: ${err.message}`); }
  }
  setup.current = settings;
  if (!hook && (settings.triggerRightCtrl || settings.triggerMouseButton)) notes.push('Right Ctrl and mouse buttons need the uiohook-napi package');
  onStatus(notes);
}

function stop() { globalShortcut.unregisterAll(); if (hook && setup.started) { try { hook.uIOhook.stop(); } catch {} setup.started = false; } }

module.exports = { setup, stop, hasHook: () => Boolean(hook) };

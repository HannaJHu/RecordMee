// Settings and secret keys, saved in the app's user-data folder.
// Keys are encrypted with Electron safeStorage (Windows DPAPI).
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const DEFAULTS = {
  mode: 'sales',              // 'sales' | 'interview-practice'
  alwaysAnswer: false,        // auto-answer when they ask a question
  coachLive: true,            // small live nudges
  coachReport: true,          // after-call report
  sttEngine: 'deepgram',      // 'deepgram' | 'local' (local = later phase)
  model: 'claude-haiku-5-5',  // fastest Claude model; can switch to claude-sonnet-5-5
  triggerRightCtrl: true,     // tap Right Ctrl alone (needs uiohook-napi)
  triggerMouseButton: 0,      // 0 = off, 4 or 5 = mouse side button, 3 = middle
  triggerAccelerator: '',     // optional extra key, e.g. 'F9' or 'Scroll Lock'
  panicAccelerator: 'Ctrl+Shift+H', // hide/show overlay
  hideFromShare: true,
  showButton: true,
  fillerWords: ['um', 'uh', 'like', 'basically', 'you know', 'kind of', 'sort of', 'literally', 'actually', 'so yeah'],
  background: '',
  overlay: {
    color: '#ffffff', fontSize: 22, width: 520, opacity: 0.35, // background opacity
    x: null, y: null, height: 160, buttonX: null, buttonY: null, buttonSize: 44, buttonFade: 0.3,
  },
  dailyCapUSD: 2,
};

const dir = () => app.getPath('userData');
const settingsFile = () => path.join(dir(), 'settings.json');
const keysFile = () => path.join(dir(), 'keys.json');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function getSettings() {
  const saved = readJSON(settingsFile(), {});
  return { ...DEFAULTS, ...saved, overlay: { ...DEFAULTS.overlay, ...(saved.overlay || {}) } };
}

function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  if (patch.overlay) next.overlay = { ...getSettings().overlay, ...patch.overlay };
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}

function setKey(name, value) {
  const keys = readJSON(keysFile(), {});
  if (!value) delete keys[name];
  else if (safeStorage.isEncryptionAvailable()) keys[name] = { enc: safeStorage.encryptString(value).toString('base64') };
  else throw new Error('Windows encryption is not available, so the key was not saved.');
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(keysFile(), JSON.stringify(keys));
}

function getKey(name) {
  const k = readJSON(keysFile(), {})[name];
  if (!k) return '';
  try { return safeStorage.decryptString(Buffer.from(k.enc, 'base64')); } catch { return ''; }
}

const hasKey = (name) => Boolean(readJSON(keysFile(), {})[name]);

module.exports = { getSettings, saveSettings, setKey, getKey, hasKey, DEFAULTS };

// Updates must never lose what the user typed: keys, settings, fact sheet, voice samples.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-store-'));
// A tiny stand-in for Electron, so the real store code runs in plain Node.
const fakeElectron = {
  app: { getPath: () => dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`),
    decryptString: (b) => b.toString().replace(/^enc:/, ''),
  },
};
const realLoad = Module._load;
Module._load = function load(request, ...rest) { return request === 'electron' ? fakeElectron : realLoad.call(this, request, ...rest); };
const store = require('../src/main/store');
Module._load = realLoad;

test('keys and settings survive an update that adds new settings', () => {
  for (const [k, v] of [['anthropic', 'sk-ant-1'], ['gemini', 'g-2'], ['openai', 'sk-3'], ['groq', 'gsk-4'], ['deepgram', 'dg-5']]) store.setKey(k, v);
  store.saveSettings({ factSheet: 'My facts', voiceSamples: [{ q: 'Q', a: 'A' }], smartModel: 'gemini-2.5-flash', sttEngine: 'local', overlay: { fontSize: 30 } });

  // A future version adds a brand-new setting with a default.
  store.DEFAULTS.someNewFeature = 'on';
  store.DEFAULTS.overlay.someNewLook = 1;
  const s = store.getSettings();
  assert.equal(s.factSheet, 'My facts');
  assert.equal(s.voiceSamples[0].a, 'A');
  assert.equal(s.smartModel, 'gemini-2.5-flash');
  assert.equal(s.sttEngine, 'local'); // the 0.1 to 0.2 migration must not run again and reset this
  assert.equal(s.overlay.fontSize, 30);
  assert.equal(s.someNewFeature, 'on');
  assert.equal(s.overlay.someNewLook, 1);
  for (const [k, v] of [['anthropic', 'sk-ant-1'], ['gemini', 'g-2'], ['openai', 'sk-3'], ['groq', 'gsk-4'], ['deepgram', 'dg-5']]) assert.equal(store.getKey(k), v);
});

test('a damaged settings file is backed up, not thrown away', () => {
  fs.writeFileSync(path.join(dir, 'settings.json'), '{ broken');
  const s = store.getSettings();
  assert.equal(s.mode, store.DEFAULTS.mode);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('settings.json.damaged-')));
});

test('catches common key paste mistakes', () => {
  assert.match(store.keyProblem('anthropic', 'sk-ant-oat01-abc'), /Claude Code login token/);
  assert.match(store.keyProblem('anthropic', 'sk-ant-admin01-abc'), /admin key/);
  assert.match(store.keyProblem('anthropic', 'RecordMee'), /should start with sk-ant-api/);
  assert.match(store.keyProblem('anthropic', 'sk-ant-api03-short'), /cut off/);
  assert.equal(store.keyProblem('anthropic', `sk-ant-api03-${'x'.repeat(90)}`), '');
  assert.equal(store.keyProblem('gemini', 'AIzaSomething'), '');
});

test('shows only the start and end of a saved key', () => {
  store.setKey('anthropic', `sk-ant-api03-${'x'.repeat(80)}WXYZ`);
  assert.equal(store.keyHint('anthropic'), 'sk-ant-api…WXYZ');
});

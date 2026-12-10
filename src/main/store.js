// Settings and secret keys, saved in the app's user-data folder.
// Keys are encrypted with Electron safeStorage (Windows DPAPI).
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const KNOWLEDGE_TYPES = { '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/plain', '.csv': 'text/plain', '.json': 'text/plain', '.kicad_pcb': 'text/plain', '.kicad_sch': 'text/plain' };

const DEFAULTS = {
  settingsVersion: 5,
  mode: 'interview-practice', // 'interview-practice' | 'sales'
  sampleWriter: '',          // which AI writes sample answers ('' = automatic, free first)
  addonCueCards: false, addonChips: false, addonBrief: false, addonRoundModes: false, // add-ons, off until you turn them on
  cueMode: 'full',           // cue card mode: 'full' answer or 'points'
  setupHidden: false,        // you hid the setup checklist on Home
  practicePersona: '',      // practice interviewer: '', 'recruiter', 'lead' or 'manager'
  squadOn: true, squadPicks: [], squadCount: 3, // cheer squad: [] picks = surprise me
  interviewLessons: { worked: [], avoid: [] }, // learned from calls you marked moved on / didn't move on
  learnFromCalls: true,      // after each call, learn your voice from it and add the questions asked to the interview
  avoidRepeats: true,        // live answers bring new examples instead of repeating what you already said in the call
  expandAccelerator: 'Ctrl+Shift+E', // key for Expand my answer
  nextMatchAccelerator: 'Ctrl+Shift+N', // key for Next match: the next saved answer for the same question
  skipSilence: true,         // pause sending audio to Deepgram after 8 s of silence (saves credit)
  aiPlan: '',                // money-saving switch: 'cheapest', 'balanced', 'best', or '' (picked by hand)
  hideHeadline: true,        // true: captions jump right into the answer, no one-line summary first
  alwaysAnswer: true,         // hands-free: answer by itself when they ask a question
  expandPoints: true,         // small hint with your next point when you pause mid-answer
  echoFilter: true,           // on laptop speakers, ignore their voice coming back through your mic
  coachLive: true,            // small live nudges
  coachReport: true,          // after-call report
  sttEngine: 'deepgram',      // 'deepgram' (cloud, best for interviews) | 'local' (free, sherpa-onnx on this laptop)
  fastModel: 'claude-haiku-5-5',   // writes the bold headline in about 1 s
  smartModel: 'claude-sonnet-5-5', // writes the spoken script below it (or claude-opus-5-5)
  factSheet: '',                   // your one-page facts: projects, numbers, product info
  voiceSamples: [],                // [{ q, a }] answers you recorded out loud
  keyterms: '',                    // extra words for speech-to-text, comma separated
  backupModel: 'gemini-3.8-flash', // takes over when the main AIs fail or run out of credit
  photos: {},                      // { slot: file name } your own page photos, kept in %APPDATA%\\RecordMee\\photos
  styleNotes: [],
  bestLines: [],                   // [{ q, line, at }] your best sentence from each practice, copied by every AI                  // [{ id, text, from, at }] what practice taught the app about how you talk
  resumeText: '',                  // your resume, pasted, for Resume roast
  techTopics: ['resume', 'ee', 'embedded', 'job'], // which technical questions to practice
  useCodex: false,                 // interview prep runs on Codex with your ChatGPT plan first (codex.js)
  codexPath: '',                   // where codex is, if the app can't find it by itself
  geminiKind: 'studio',            // 'studio' (Google AI Studio key) | 'vertex' (Google Cloud express mode key)
  arenaModels: ['claude-sonnet-5-5', 'gemini-3.8-flash', 'gpt-5-mini', 'openai/gpt-oss-120b'],
  liveModels: {},                  // { provider: [models your key can use] }, checked with each service
  retiredModels: [],               // models a service said are gone; never offered again
  arenaWins: {},                   // { model: number of times you picked it }
  theme: 'light',                 // 'light' | 'dark'
  setupDone: false,                // the setup guide was finished or skipped
  triggerRightCtrl: true,     // tap Right Ctrl alone (needs uiohook-napi)
  triggerMouseButton: 0,      // 0 = off, 4 or 5 = mouse side button, 3 = middle
  triggerAccelerator: 'Ctrl+Shift+Space', // second answer key (many laptops have no Right Ctrl)
  panicAccelerator: 'Ctrl+Shift+H', // hide/show overlay
  hideFromShare: true,
  showButton: true,
  buttonStyle: 'words',      // on-screen button: 'words' (Get answer) or 'round' (AI)
  fillerWords: ['um', 'uh', 'like', 'basically', 'you know', 'kind of', 'sort of', 'literally', 'actually', 'so yeah'],
  background: '',
  overlay: {
    color: '#ffffff', fontSize: 26, width: 620, opacity: 0, // opacity = darkness behind the text (0 = no box)
    lines: 3,                  // lines visible at once
    scrollMode: 'voice',       // 'voice' | 'auto' | 'manual'
    wpm: 150,                  // pace for auto mode
    resumeAfter: 4,            // seconds after you scroll before it follows again (0 = stay paused)
    glide: 0.45,               // how smoothly it slides, in seconds
    showRules: true,           // thin lines above and below the text
    x: null, y: null, buttonX: null, buttonY: null, buttonSize: 44, buttonFade: 0.3,
  },
  dailyCapUSD: 2,
  consentRemembered: false,   // "Don't ask me again on this laptop" in the Before you start check (Start call)
};

const dir = () => app.getPath('userData');
const settingsFile = () => path.join(dir(), 'settings.json');
const keysFile = () => path.join(dir(), 'keys.json');

function readJSON(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    // A file that reads as "null", a list or plain text (a bad sync or hand edit) is damaged too: never crash on it.
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    throw new Error('not an object');
  } catch {
    // Damaged file: keep a copy so nothing you typed is lost, then carry on with the defaults.
    try { fs.copyFileSync(file, `${file}.damaged-${Date.now()}`); } catch { /* ignore */ }
    return fallback;
  }
}

// Writes a file safely: write a temp copy first, then swap it in, so a crash mid-save can't empty your settings.
function writeSafe(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function getSettings() {
  const saved = readJSON(settingsFile(), {});
  // 0.1 to 0.2: one "model" became a fast and a smart model, and Deepgram is now the default for interviews.
  if (!saved.settingsVersion) { delete saved.model; delete saved.answerLength; saved.sttEngine = 'deepgram'; saved.settingsVersion = 2; }
  // 0.5: she asked for hands-free mode, so it is switched on once. She can turn it off on the Live call page.
  if (saved.settingsVersion < 3) { saved.alwaysAnswer = true; saved.expandPoints = true; saved.settingsVersion = 3; }
  // Many laptops have no Right Ctrl key. Give everyone a second answer key, unless they already picked one.
  // 0.7.0: answers jump right in (one AI writes the whole answer, so it reads as one clear thought). Untick to bring the headline back.
  if (saved.settingsVersion < 4) { if (!saved.triggerAccelerator) saved.triggerAccelerator = 'Ctrl+Shift+Space'; saved.settingsVersion = 4; }
  if (saved.settingsVersion < 5) { saved.hideHeadline = true; saved.settingsVersion = 5; }
  return { ...DEFAULTS, ...saved, overlay: { ...DEFAULTS.overlay, ...(saved.overlay || {}) } };
}

function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  if (patch.overlay) next.overlay = { ...getSettings().overlay, ...patch.overlay };
  fs.mkdirSync(dir(), { recursive: true });
  writeSafe(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}

function setKey(name, value) {
  const keys = readJSON(keysFile(), {});
  if (!value) delete keys[name];
  else if (safeStorage.isEncryptionAvailable()) keys[name] = { enc: safeStorage.encryptString(value).toString('base64') };
  else throw new Error('Windows encryption is not available, so the key was not saved.');
  fs.mkdirSync(dir(), { recursive: true });
  writeSafe(keysFile(), JSON.stringify(keys));
}

function getKey(name) {
  const k = readJSON(keysFile(), {})[name];
  if (!k) return '';
  try { return safeStorage.decryptString(Buffer.from(k.enc, 'base64')); } catch { return ''; }
}

const hasKey = (name) => Boolean(readJSON(keysFile(), {})[name]);

// The start and end of a saved key (like "sk-ant-api…wXyZ"), so you can match it with the key list on the website.
function keyHint(name) {
  const k = getKey(name);
  return k ? `${k.slice(0, 10)}…${k.slice(-4)}` : '';
}

// Catches common paste mistakes before saving. Returns a plain-English problem, or '' if it looks fine.
function keyProblem(name, k) {
  if (!k) return 'The box is empty.';
  if (name === 'anthropic') {
    if (/^sk-ant-oat/.test(k)) return 'That is a Claude Code login token, not an API key. Make an API key at console.anthropic.com, API keys.';
    if (/^sk-ant-admin/.test(k)) return 'That is an admin key. It cannot write answers. Make a normal API key at console.anthropic.com, API keys.';
    if (!/^sk-ant-api/.test(k)) return 'That does not look like a Claude API key. It should start with sk-ant-api.';
    if (k.length < 60) return 'That Claude key looks cut off. Copy the whole key again.';
  }
  if (name === 'openai' && !/^sk-/.test(k)) return 'That does not look like an OpenAI key. It should start with sk-.';
  if (name === 'groq' && !/^gsk_/.test(k)) return 'That does not look like a Groq key. It should start with gsk_.';
  return '';
}

// Knowledge files: your resume, spec docs, price sheets. Copied into the app's folder.
const knowledgeDir = () => path.join(dir(), 'knowledge');

function listKnowledge() {
  fs.mkdirSync(knowledgeDir(), { recursive: true });
  return fs.readdirSync(knowledgeDir())
    .filter((f) => KNOWLEDGE_TYPES[path.extname(f).toLowerCase()])
    .sort()
    .map((name) => ({ name, bytes: fs.statSync(path.join(knowledgeDir(), name)).size }));
}

function addKnowledge(files) {
  fs.mkdirSync(knowledgeDir(), { recursive: true });
  const skipped = [];
  for (const f of files) {
    if (!KNOWLEDGE_TYPES[path.extname(f).toLowerCase()]) { skipped.push(path.basename(f)); continue; }
    fs.copyFileSync(f, path.join(knowledgeDir(), path.basename(f)));
  }
  return skipped;
}

function removeKnowledge(name) {
  const file = path.join(knowledgeDir(), path.basename(name));
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

// Claude "document" blocks, in a fixed order so the prompt cache keeps working.
function knowledgeBlocks() {
  return listKnowledge().map(({ name }) => {
    const ext = path.extname(name).toLowerCase(); const buf = fs.readFileSync(path.join(knowledgeDir(), name));
    const source = ext === '.pdf'
      ? { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') }
      : { type: 'text', media_type: 'text/plain', data: /^\.kicad_/.test(ext) ? require('./filetext').kicadText(buf.toString('utf8'), name) : buf.toString('utf8') };
    return { type: 'document', source, title: name };
  });
}

const knowledgePath = (name) => path.join(knowledgeDir(), path.basename(name));

module.exports = { knowledgePath, getSettings, saveSettings, setKey, getKey, hasKey, keyHint, keyProblem, DEFAULTS, listKnowledge, addKnowledge, removeKnowledge, knowledgeBlocks };

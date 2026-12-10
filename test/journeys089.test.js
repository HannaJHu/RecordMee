// 0.8.9 user journeys, as tests: upgrading from older versions keeps everything, damaged files never crash the app
// or lose data, Windows paths, very long calls, non-English text, and the bugs found by the user-journey runs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { Interviews, fromCall } = require('../src/main/interviews');
const { Library } = require('../src/main/library');
const L = require('../src/main/libindex');
const { Turns } = require('../src/main/turns');
const { isQuestion } = require('../src/main/question');
const { questionKind } = require('../src/main/qmatch');
const { findPrepared } = require('../src/main/prepared');
const { helperScript } = require('../src/main/helperpath');

const tmp = (p = 'rm-j-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ivDir = (data) => { const d = tmp(); fs.writeFileSync(path.join(d, 'interviews.json'), typeof data === 'string' ? data : JSON.stringify(data)); return d; };
const K = (id, text, full, extra = {}) => ({ id, text, type: 'general', source: 'mine', attempts: [], answer: { approved: true, cues: [full.split(' ').slice(0, 3).join(' ')], full }, ...extra });
const D = (id, text, full, extra = {}) => ({ id, text, type: 'general', source: 'ai', attempts: [], draft: { cues: [full.split(' ').slice(0, 3).join(' ')], full, model: 'Claude' }, ...extra });

// The real store with a stand-in for Electron, in its own folder.
function freshStore() {
  const dir = tmp('rm-js-');
  const fake = { app: { getPath: () => dir }, safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`enc:${s}`), decryptString: (b) => b.toString().replace(/^enc:/, '') } };
  const real = Module._load; const file = require.resolve('../src/main/store');
  delete require.cache[file];
  Module._load = function load(r, ...rest) { return r === 'electron' ? fake : real.call(this, r, ...rest); };
  try { return { store: require('../src/main/store'), dir }; } finally { Module._load = real; delete require.cache[file]; }
}

// ---------- upgrade path ----------
const ASP = 'ASP (Advanced Sterilization Products)';
const V084 = { activeInterview: 'iv1', liveInterview: 'iv1', stories: [{ id: 'st1', title: 'Pod magnets', kept: true }], interviews: [
  { id: 'iv1', company: ASP, stage: 'recruiter', status: 'active', notes: 'Bring water', rounds: [{ stage: 'recruiter', outcome: 'next', at: '2026-09-01' }], futureField: { keep: 1 }, questions: [
    K('q1', 'Tell me about yourself.', 'My kept ASP intro.', { history: [{ cues: ['old'], number: '', full: 'Old intro', keptAt: '2026-08-01' }] }),
    { id: 'q2', text: 'Why ASP?', type: 'motivation', source: 'heard', attempts: [{ at: '2026-09-02', transcript: 'um because', seconds: 20 }], heardIn: ['2026-09-01T10-00-00-000Z.json'],
      draft: { cues: ['Because'], full: 'um because ASP is cool i guess', model: 'What you said in the call' } }] }] };
const V086 = { activeInterview: 'iv2', liveInterview: 'none', bankInterview: 'iv2', stories: [], drills: { tech: { id: 'tech', company: 'Technical practice', stage: 'technical', questions: [K('t1', 'What is an op-amp?', 'An amplifier with very high gain.')] } },
  interviews: [{ id: 'iv2', company: 'SpaceX', stage: 'technical', status: 'active', questions: [D('s1', 'Why SpaceX?', 'SpaceX draft why, Mars.')] }] };
const V088 = { activeInterview: 'iv2', liveInterview: 'iv1', bankInterview: 'iv1', stories: [], interviews: [...V084.interviews, ...V086.interviews] };

test('upgrade from 0.8.4: every field kept, the call draft is marked, and the live interview only becomes the default pick', () => {
  const d = ivDir(V084); const iv = new Interviews(d);
  const q2 = iv.question('iv1', 'q2');
  assert.equal(q2.draft.fromCall, true, 'the old call draft is marked as from a call');
  assert.ok(fromCall(q2.draft));
  assert.deepEqual(iv.data.lastCallPick, { ivId: 'iv1', kind: 'real' });
  assert.equal(iv.bankId(), 'iv1');
  iv.save();
  const saved = JSON.parse(fs.readFileSync(path.join(d, 'interviews.json'), 'utf8'));
  assert.equal(saved.liveInterview, 'iv1', 'old field kept');
  assert.deepEqual(saved.interviews[0].futureField, { keep: 1 }, 'unknown fields kept');
  assert.equal(saved.interviews[0].rounds.length, 1);
  assert.equal(saved.interviews[0].questions[0].history[0].full, 'Old intro');
  assert.equal(saved.interviews[0].questions[1].attempts.length, 1);
  assert.equal(saved.stories[0].title, 'Pod magnets');
  // What she said in a call is never shown live as a prepared answer.
  iv.beginCall();
  assert.equal(iv.matchAnswer('Why do you want to work at ASP?'), null);
  assert.match(iv.matchAnswer('Tell me about yourself.').answer.full, /kept ASP intro/);
  iv.endCall();
});

test('upgrade from 0.8.6: "none" live interview, the bank becomes a practice pick, drills kept', () => {
  const iv = new Interviews(ivDir(V086));
  assert.deepEqual(iv.data.lastCallPick, { ivId: 'iv2', kind: 'practice' });
  assert.equal(iv.get('tech').questions[0].answer.full, 'An amplifier with very high gain.');
  iv.beginCall();
  assert.match(iv.matchAnswer('Why SpaceX?').answer.full, /Mars/);
  assert.equal(iv.endCall().kind, 'practice');
});

test('upgrade from 0.8.8: the old live interview wins over the bank and over the last opened interview', () => {
  const iv = new Interviews(ivDir(V088));
  assert.deepEqual(iv.validPick(iv.data.lastCallPick), { ivId: 'iv1', kind: 'real' });
  assert.notEqual(iv.liveId(), iv.data.activeInterview);
  // A pick of a deleted interview is dropped, never kept as a ghost.
  iv.deleteInterview('iv1');
  assert.equal(iv.data.lastCallPick, null);
  assert.equal(iv.liveId(), '');
});

test('upgrade: an old settings.json keeps every saved value and only gains defaults', () => {
  const { store, dir } = freshStore();
  const old = { settingsVersion: 5, factSheet: 'Name: Hanna Hu', alwaysAnswer: false, theme: 'dark', overlay: { fontSize: 31, x: 40 }, voiceSamples: [{ q: 'Q', a: 'A' }], triggerAccelerator: 'Ctrl+F9', liveInterview: 'iv1', someOldThing: 7 };
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(old));
  const s = store.getSettings();
  for (const k of ['factSheet', 'alwaysAnswer', 'theme', 'triggerAccelerator', 'someOldThing']) assert.deepEqual(s[k], old[k], k);
  assert.equal(s.overlay.fontSize, 31); assert.equal(s.overlay.x, 40); assert.equal(s.overlay.lines, 3, 'new look default');
  assert.equal(s.nextMatchAccelerator, 'Ctrl+Shift+N', 'a new setting gets its default');
  assert.equal(s.consentRemembered, false);
  store.saveSettings({ theme: 'light' });
  const back = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(back.factSheet, 'Name: Hanna Hu'); assert.equal(back.someOldThing, 7); assert.equal(back.voiceSamples[0].a, 'A');
});

// ---------- damaged files ----------
test('a damaged settings.json or keys.json never crashes the app ("null", a list, half a file)', () => {
  const { store, dir } = freshStore();
  for (const bad of ['null', '[]', '"text"', '', '{"factSheet": "Name: Hanna', '{"overlay": null}']) {
    fs.writeFileSync(path.join(dir, 'settings.json'), bad);
    const s = store.getSettings();
    assert.equal(s.overlay.fontSize, 26, `defaults for ${JSON.stringify(bad)}`);
  }
  assert.ok(fs.readdirSync(dir).some((f) => /^settings\.json\.damaged-/.test(f)), 'a copy of the damaged file is kept');
  fs.writeFileSync(path.join(dir, 'keys.json'), 'null');
  assert.equal(store.getKey('groq'), ''); assert.equal(store.hasKey('groq'), false);
  store.setKey('groq', 'gsk_1'); assert.equal(store.getKey('groq'), 'gsk_1');
});

test('a hand-edited or half-synced interviews.json loads without crashing, and nothing that is there is dropped', () => {
  const cases = ['null', '[]', '{"interviews":null}', '{"interviews":{}}', '{"stories":null,"interviews":[]}',
    JSON.stringify({ interviews: [{ id: 'a', company: 'ASP' }] }),
    JSON.stringify({ interviews: [{ id: 'a', company: 'ASP', questions: [{ id: 'q', text: 'Tell me about yourself', answer: { approved: true, full: 'hi' } }] }] }),
    JSON.stringify({ interviews: [{ id: 'a', questions: [{ id: 'q', answer: { approved: true, full: 'x' } }, null] }, null] })];
  for (const c of cases) {
    const iv = new Interviews(ivDir(c));
    assert.ok(Array.isArray(iv.data.interviews), c);
    iv.matchCandidates('tell me about yourself please'); iv.closest('why do you want to work here');
    const a = iv.get('a');
    if (a) {
      iv.addQuestions('a', ['What is your greatest weakness?'], 'mine');
      const q = a.questions[0]; iv.addAttempt('a', q.id, { seconds: 10 }); iv.keepAnswer('a', q.id, { full: 'new', cues: ['n'] });
      assert.ok(iv.progress('a').tries >= 1);
    }
    iv.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }); iv.saveStories([{ title: 't' }]);
    iv.choose(iv.data.interviews[0].id, 'real'); iv.beginCall(); iv.bankId(); iv.endCall();
  }
  const iv = new Interviews(ivDir(cases[6]));
  assert.equal(iv.question('a', 'q').answer.full, 'hi', 'her answer is still there');
  // A file that is not JSON at all: a copy is kept before anything is saved over it.
  const d = ivDir('{ "interviews": [ broken');
  const iv2 = new Interviews(d); iv2.upsertInterview({ company: 'SpaceX', stage: 'recruiter' });
  assert.ok(fs.readdirSync(d).some((f) => /^interviews\.json\.damaged-/.test(f)));
});

test('keeping an answer over an old one with no cue list does not crash, and history is kept', () => {
  const iv = new Interviews(ivDir({ interviews: [{ id: 'a', company: 'ASP', questions: [{ id: 'q', text: 'Why ASP?', attempts: [], answer: { approved: true, full: 'old answer' }, history: [{ full: 'older' }] }] }] }));
  const q = iv.keepAnswer('a', 'q', { full: 'new answer', cues: ['New'] });
  assert.equal(q.answer.full, 'new answer');
  assert.equal(q.history[0].full, 'old answer');
  assert.equal(q.history[1].full, 'older');
});

test('a damaged library.json is copied before anything is saved over it, and saving never leaves half a file', () => {
  const d = tmp('rm-lib-');
  fs.writeFileSync(path.join(d, 'library.json'), '{"chats":[{"uuid":"c1","name":"x","text":"hello"');
  const lib = new Library(d);
  assert.deepEqual(lib.data.chats, []);
  lib.addFolder(path.join(d, 'notes'));
  const files = fs.readdirSync(d);
  assert.ok(files.some((f) => /^library\.json\.damaged-/.test(f)), 'damaged copy kept');
  assert.ok(!files.includes('library.json.tmp'), 'no temp file left');
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'library.json'), 'utf8')).folders.length, 1);
  // A missing library is not "damaged": no copy.
  const d2 = tmp('rm-lib-'); const lib2 = new Library(d2); lib2.data; // eslint-disable-line no-unused-expressions
  assert.ok(!fs.readdirSync(d2).some((f) => /damaged/.test(f)));
});

test('a damaged or old library-index.json is never used (rebuilt instead), and chats with no text still list', () => {
  const d = tmp('rm-idx-'); const file = path.join(d, 'library-index.json');
  const p = L.piecesOf([{ title: 'Chat', text: 'levitation magnets on the hyperloop pod' }]);
  for (const bad of ['', 'garbage', '{"v":1,"key":"x","count":1}\n{', `${JSON.stringify({ v: L.INDEX_VERSION, key: p.key, count: p.count })}\n{not json`, `${JSON.stringify({ v: 0, key: p.key, count: p.count })}\n{}`]) {
    fs.writeFileSync(file, bad);
    assert.equal(L.loadIndex(file, p), null, JSON.stringify(bad.slice(0, 30)));
  }
  L.saveIndex(file, p, L.buildIndex(p));
  assert.ok(L.loadIndex(file, p));
  const cat = L.catalogOf({ chats: [{ uuid: 'c', name: 'No text' }], notes: [{ id: 'n', title: 'Empty' }] });
  assert.equal(cat.chats[0].size, 0); assert.equal(cat.notes[0].size, 0);
});

// ---------- found by the user-journey runs ----------
test('"Why SpaceX?" and "Why us?" are questions (tap and hands-free answer them); "Why not?" is not', () => {
  for (const q of ['Why SpaceX?', 'Why ASP?', 'Why us?', 'why a.s.p.?', 'Why engineering?']) assert.equal(isQuestion(q), 'yes', q);
  for (const q of ['Why not?', 'Why?', 'Okay great.', 'Sounds good.']) assert.equal(isQuestion(q), 'no', q);
  // Tapped after "Why SpaceX?": her SpaceX answer, not the older "tell me about yourself".
  const now = Date.now();
  const turns = [{ speaker: 'them', text: 'Walk me through your background, tell me about yourself.', end: now - 8000 }, { speaker: 'them', text: 'Why SpaceX?', end: now - 500 }];
  const r = findPrepared({ turns, source: 'button', match: (t) => (/why spacex/i.test(t) ? { id: 'why' } : /yourself/i.test(t) ? { id: 'intro' } : null), now });
  assert.equal(r.prepared.id, 'why');
});

test('"What made you want to apply to ASP?" is a why-this-company question and finds her ASP answer', () => {
  assert.equal(questionKind('what made you want to apply to asp', ['asp']), 'whyCompany');
  assert.equal(questionKind('what made you want to intern at spacex', ['spacex']), 'whyCompany');
  assert.equal(questionKind('what made you want to apply for this role', []), 'whyRole');
  const iv = new Interviews(ivDir({ interviews: [{ id: 'spx', company: 'SpaceX', questions: [] },
    { id: 'asp', company: 'ASP (Advanced Sterilization Products) Manufacturing Engineering Intern, Irvine California', questions: [K('q4', 'Why ASP?', 'ASP makes sterilization safer.'), K('q1', 'Tell me about yourself.', 'intro')] }] }));
  iv.choose('asp', 'real'); iv.beginCall();
  for (const h of ['What made you want to apply to A S P?', 'What made you want to apply to ASP?', 'Why do you want to work at ASP?']) {
    assert.match(iv.matchAnswer(h)?.answer.full || '', /sterilization safer/, h);
  }
  iv.endCall();
});

test('words heard but not closed as a line when the call ends are still saved (no hands-free answer for them)', () => {
  let answered = 0;
  const t = new Turns(() => { answered++; });
  t.segment({ speaker: 'them', text: 'Tell me about yourself.', isFinal: true, endOfTurn: true });
  t.segment({ speaker: 'me', text: 'Thank you so much for your time today', isFinal: true, endOfTurn: false });
  t.segment({ speaker: 'me', text: 'bye', interim: true });
  assert.doesNotMatch(t.full(), /Thank you/);
  const before = answered;
  // What stopCall does: quiet the turn handler, then close what is left.
  t.onTurn = () => {}; t.flush('them'); t.flush('me');
  assert.match(t.full(), /ME: Thank you so much for your time today bye/);
  assert.equal(answered, before);
});

// ---------- Windows paths ----------
test('path logic works with Windows separators', () => {
  const W = path.win32;
  // A call id can't climb out of the calls folder on Windows either (main.js uses path.basename on the id).
  assert.equal(W.basename('..\\..\\settings.json'), 'settings.json');
  assert.equal(W.basename('..\\../keys.json'), 'keys.json');
  // Call file names made from the start time are valid Windows file names.
  const name = `${new Date('2026-12-10T07:30:01.123Z').toISOString().replace(/[:.]/g, '-')}.json`;
  assert.doesNotMatch(name, /[<>:"/\\|?*]/);
  // PDF names from call titles and company names: no characters Windows refuses.
  const title = 'ASP: screen with Dana / "final" | round? *';
  assert.doesNotMatch(title.replace(/[\\/:*?"<>|]/g, ''), /[<>:"/\\|?*]/);
  // The installed app runs its helpers from app.asar.unpacked, with either separator.
  const winDir = 'C:\\Users\\Hanna\\AppData\\Local\\Programs\\RecordMee\\resources\\app.asar\\src\\main';
  assert.equal(helperScript('library-host.js', winDir, () => true).replace(/\//g, '\\'), 'C:\\Users\\Hanna\\AppData\\Local\\Programs\\RecordMee\\resources\\app.asar.unpacked\\src\\main\\library-host.js');
  assert.equal(helperScript('library-host.js', winDir, () => false).replace(/\//g, '\\'), `${winDir}\\library-host.js`);
  // Claude Code memory notes are found with Windows separators too (libindex.readFolder).
  assert.ok(/[\\/]memory[\\/]/.test('C:\\Users\\Hanna\\.claude\\projects\\x\\memory\\note.md'));
  assert.equal(W.relative('C:\\Users\\Hanna\\Notes', 'C:\\Users\\Hanna\\Notes\\HyperXite\\magnets.md'), 'HyperXite\\magnets.md');
});

test('a notes folder is read with this system\'s separators, and file titles are relative', () => {
  const root = tmp('rm-fold-'); fs.mkdirSync(path.join(root, 'HyperXite', 'memory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'HyperXite', 'magnets.md'), 'Halbach array notes');
  fs.writeFileSync(path.join(root, 'HyperXite', 'memory', 'm.md'), 'memory note');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'claude md');
  const docs = L.readFolder({ path: root, kind: 'folder' });
  assert.ok(docs.some((x) => x.title === path.join('HyperXite', 'magnets.md')));
  const cc = L.readFolder({ path: root, kind: 'claude-code' }).map((x) => x.title).sort();
  assert.deepEqual(cc, ['CLAUDE.md', path.join('HyperXite', 'memory', 'm.md')].sort());
});

// ---------- long calls and other languages ----------
test('a two-hour call stays quick: transcript, recent lines and matching', () => {
  const t = new Turns(() => {}, { textEcho: false }); // headphones: every line is kept
  const t0 = Date.now();
  for (let i = 0; i < 3000; i++) t.segment({ speaker: i % 2 ? 'me' : 'them', text: `Line ${i} about the levitation magnets and the hyperloop pod test number ${i}.`, isFinal: true, endOfTurn: true });
  assert.equal(t.transcript.length, 3000);
  assert.ok(t.recent(150).split('\n').length >= 1);
  assert.equal(t.full().split('\n').length, 3000);
  const iv = new Interviews(ivDir(V088)); iv.beginCall();
  const long = 'Tell me about yourself. '.repeat(400);
  iv.matchCandidates(long, 3); iv.closest(long);
  assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`);
});

test('non-English text in questions, answers and the transcript never crashes matching', () => {
  const iv = new Interviews(ivDir({ interviews: [{ id: 'a', company: 'Société Générale 日本', questions: [K('q', '自己紹介をしてください', '私はハンナです。'), K('q2', 'Tell me about yourself.', 'Résumé: Hanna, électrique.')] }] }));
  iv.choose('a', 'real'); iv.beginCall();
  assert.doesNotThrow(() => iv.matchCandidates('自己紹介をしてください 🙂', 3));
  assert.doesNotThrow(() => iv.closest('¿Por qué quieres trabajar aquí?'));
  assert.match(iv.matchAnswer('Could you tell me about yourself? 🙂').answer.full, /électrique/);
  const t = new Turns(() => {});
  t.segment({ speaker: 'them', text: 'Ünïcödé 质量 question?', isFinal: true, endOfTurn: true });
  assert.match(t.full(), /质量/);
});

test('a call file that reads as "null" or a list does not break Home stats', () => {
  const stats = require('../src/main/stats');
  const d = tmp('rm-calls-');
  fs.writeFileSync(path.join(d, '2026-09-01T10-00-00-000Z.json'), JSON.stringify({ startedAt: '2026-09-01T10:00:00.000Z', mode: 'interview-practice', transcript: 'ME: Hello there friend', stats: {} }));
  fs.writeFileSync(path.join(d, '2026-09-02T10-00-00-000Z.json'), 'null');
  fs.writeFileSync(path.join(d, '2026-09-03T10-00-00-000Z.json'), '[]');
  fs.writeFileSync(path.join(d, '2026-09-04T10-00-00-000Z.json'), '');
  const s = stats.summary({ interviews: { interviews: [] }, callsDir: d });
  assert.equal(s.totalWords, 3);
});

test('Deepgram network trouble is said in plain words', async () => {
  const { DeepgramStream } = require('../src/main/deepgram');
  const said = [];
  const s = new DeepgramStream({ apiKey: 'x', speaker: 'me', onSegment: () => {}, onStatus: (_sp, st) => said.push(st), url: 'ws://127.0.0.1:9/v1/listen' });
  // Windows takes about 2 s to refuse a connection: wait up to 8 s for the message.
  for (let i = 0; i < 80 && !said.some((x) => /^error/.test(x)); i++) await new Promise((r) => setTimeout(r, 100));
  s.close();
  assert.ok(said.some((x) => /Can't reach Deepgram\. Check your internet/.test(x)), said.join(' | '));
  assert.ok(!said.some((x) => /ECONNREFUSED/.test(x)));
});

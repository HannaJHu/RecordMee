// 0.8.5: small caption and button windows (placement on any screen), the key-hook helper, perf.log, prepared answers
// from her own voice, and the "closest saved question" line.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clampRect, captionsBounds, buttonBounds, captionsSave, buttonSave, resized, CAP_MARGIN, BTN_MARGIN } = require('../src/main/overlay');

const PRIMARY = { x: 0, y: 0, width: 1707, height: 1067 }; // 2560x1440 at 150%, taskbar at the bottom
const RIGHT = { x: 1707, y: 0, width: 1920, height: 1040 };
const pick = (p) => (p.x >= RIGHT.x ? RIGHT : PRIMARY);

test('first time: captions centered a bit below the middle, button top right, both inside the work area', () => {
  const c = captionsBounds({ x: null, y: null, width: 620 }, 160, pick, PRIMARY);
  assert.equal(c.width, 620 + CAP_MARGIN * 2);
  assert.ok(Math.abs(c.x + c.width / 2 - PRIMARY.width / 2) <= 1);
  assert.ok(c.y > PRIMARY.height / 2 && c.y + c.height <= PRIMARY.height);
  const b = buttonBounds({ buttonX: null, buttonY: null }, { width: 120, height: 36 }, pick, PRIMARY);
  assert.ok(b.x + b.width <= PRIMARY.width && b.x > PRIMARY.width / 2 && b.y >= 0);
});

test('old saved positions (0.8.4 and before) keep the captions in the same place', () => {
  // Before: x, y were the caption box's top-left inside a full-screen window on the main display (top-left 0,0).
  const c = captionsBounds({ x: 500, y: 700, width: 620 }, 160, pick, PRIMARY);
  assert.deepEqual(captionsSave(c), { x: 500, y: 700 });
  const b = buttonBounds({ buttonX: 1500, buttonY: 90 }, { width: 120, height: 36 }, pick, PRIMARY);
  assert.deepEqual(buttonSave(b), { buttonX: 1500, buttonY: 90 });
});

test('positions off screen (a monitor unplugged, new scaling) are pulled back onto the nearest screen', () => {
  // Saved on a 2560-wide screen at 100%, now at 150% the screen is 1707 points wide.
  const c = captionsBounds({ x: 2300, y: 1300, width: 620 }, 160, pick, PRIMARY);
  assert.ok(c.x + c.width <= PRIMARY.width + RIGHT.width);
  const onlyPrimary = () => PRIMARY;
  const c2 = captionsBounds({ x: 2300, y: 1300, width: 620 }, 160, onlyPrimary, PRIMARY);
  assert.ok(c2.x + c2.width <= PRIMARY.width && c2.y + c2.height <= PRIMARY.height, JSON.stringify(c2));
  const b = buttonBounds({ buttonX: -400, buttonY: -50 }, { width: 120, height: 36 }, onlyPrimary, PRIMARY);
  assert.deepEqual([b.x, b.y], [0, 0]);
  // Second monitor to the right: captions stay there.
  const c3 = captionsBounds({ x: 2000, y: 600, width: 620 }, 160, pick, PRIMARY);
  assert.ok(c3.x >= RIGHT.x - CAP_MARGIN && c3.x + c3.width <= RIGHT.x + RIGHT.width);
});

test('clampRect: bigger than the area lines up with its top-left; bad numbers fall back to the defaults', () => {
  assert.deepEqual(clampRect({ x: 50, y: 50, width: 3000, height: 3000 }, PRIMARY), { x: 0, y: 0, width: 3000, height: 3000 });
  const c = captionsBounds({ x: 'oops', y: 3, width: 620 }, 160, pick, PRIMARY);
  assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y));
  assert.equal(BTN_MARGIN > 0, true);
});

test('resize corner: width and lines follow the mouse, within limits', () => {
  const start = { width: 620, lines: 3, lineHeight: 35 };
  assert.deepEqual(resized(start, 100, 70), { width: 720, lines: 5 });
  assert.deepEqual(resized(start, -900, -900), { width: 220, lines: 1 });
  assert.deepEqual(resized(start, 0, 9000), { width: 620, lines: 10 });
});

test('the overlay page has no full-screen click-through code left, and keeps its ids', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const ovl = fs.readFileSync(path.join(root, 'src/main/overlay.js'), 'utf8');
  assert.doesNotMatch(main + ovl, /setIgnoreMouseEvents/);
  assert.doesNotMatch(main, /setInterval\([^)]*\n?[^]*?getCursorScreenPoint[^]*?\}, 80\)/);
  const html = fs.readFileSync(path.join(root, 'src/renderer/overlay.html'), 'utf8');
  for (const id of ['prompter', 'grip', 'closeX', 'heard', 'view', 'track', 'meta', 'state', 'timing', 'chips', 'chipRecap', 'chipShorter', 'resize', 'nudge']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(fs.readFileSync(path.join(root, 'src/renderer/button.html'), 'utf8'), /id="ask"/);
  const pre = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  assert.doesNotMatch(pre, /overlayMouse|overlayRects/);
});

test('the key hook helper runs from the unpacked copy in the installed app (Windows and Linux paths)', () => {
  const { helperScript } = require('../src/main/helperpath');
  const win = 'C:\\Users\\h\\AppData\\Local\\Programs\\RecordMee\\resources\\app.asar\\src\\main';
  assert.match(helperScript('hook-host.js', win, () => true), /app\.asar\.unpacked[\\/]src[\\/]main[\\/]hook-host\.js$/);
  assert.match(helperScript('hook-host.js', '/opt/R/resources/app.asar/src/main', () => true), /[\\/]app\.asar\.unpacked[\\/]src[\\/]main[\\/]hook-host\.js$/);
  assert.match(helperScript('hook-host.js', '/opt/R/resources/app.asar/src/main', () => false), /[\\/]app\.asar[\\/]src[\\/]main[\\/]hook-host\.js$/);
  assert.equal(helperScript('hook-host.js', '/home/me/R/src/main', () => true), path.join('/home/me/R/src/main', 'hook-host.js'));
  const pkg = require('../package.json');
  for (const f of ['node_modules/node-gyp-build/**', 'src/main/hook-host.js', 'src/main/hookwatch.js', 'src/main/helperpath.js', 'src/main/localstt.js', 'src/main/localstt-host.js']) assert.ok(pkg.build.asarUnpack.includes(f), `${f} must be unpacked`);
});

test('hook: Right Ctrl tap triggers, Right Ctrl + key does not, mouse only listened to when a button is picked, no hook when both are off', () => {
  const EventEmitter = require('events');
  const ee = new EventEmitter(); let started = 0; let stopped = 0;
  ee.start = () => { started++; }; ee.stop = () => { stopped++; };
  let t = 0; let fired = 0;
  const { createWatcher } = require('../src/main/hookwatch');
  const w = createWatcher({ uIOhook: ee, UiohookKey: { CtrlRight: 3613 } }, () => { fired++; }, () => t);
  w.configure({ rightCtrl: false, mouseButton: 0 });
  assert.equal(started, 0); assert.equal(w.running, false);
  w.configure({ rightCtrl: true, mouseButton: 0 });
  assert.equal(started, 1); assert.equal(ee.listenerCount('mousedown'), 0);
  ee.emit('keydown', { keycode: 3613 }); t = 100; ee.emit('keyup', { keycode: 3613 }); assert.equal(fired, 1);
  ee.emit('keydown', { keycode: 3613 }); ee.emit('keydown', { keycode: 30 }); ee.emit('keyup', { keycode: 3613 }); assert.equal(fired, 1);
  t = 1000; ee.emit('keydown', { keycode: 3613 }); t = 1600; ee.emit('keyup', { keycode: 3613 }); assert.equal(fired, 1); // held, not a tap
  w.configure({ rightCtrl: true, mouseButton: 4 });
  assert.equal(ee.listenerCount('mousedown'), 1);
  ee.emit('mousedown', { button: 4 }); assert.equal(fired, 2);
  ee.emit('mousedown', { button: 1 }); assert.equal(fired, 2);
  w.configure({ rightCtrl: false, mouseButton: 0 });
  assert.equal(ee.listenerCount('mousedown'), 0); assert.equal(stopped, 1); assert.equal(w.running, false);
});

test('perf.log: only names and numbers, never text; keeps the last 500 lines', () => {
  const perf = require('../src/main/perf');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-perf-'));
  perf.init(dir);
  assert.deepEqual(perf.clean({ ms: 12.345, ok: true, engine: 'deepgram', text: 'Tell me about yourself, I led the HyperXite pod team!', 'bad key': 1, key: { a: 1 } }),
    { ms: 12.3, ok: true, engine: 'deepgram' });
  for (let i = 0; i < 520; i++) perf.log('call.start', { ms: i });
  perf.flush();
  const lines = fs.readFileSync(path.join(dir, 'logs', 'perf.log'), 'utf8').trim().split('\n');
  assert.equal(lines.length, perf.MAX_LINES);
  assert.match(lines[lines.length - 1], /call\.start ms=519$/);
  assert.equal(perf.tail(80).length, 80);
});

test('her own line: the question part only', () => {
  const { questionPart, looksLikeQuestion } = require('../src/main/prepared');
  assert.equal(questionPart('Tell me about a time you worked with a team. So on HyperXite I led the pod build.'), 'Tell me about a time you worked with a team.');
  assert.equal(questionPart('So, what is your greatest weakness? I would say I over prepare.'), 'So, what is your greatest weakness?');
  assert.equal(questionPart('tell me about a time you worked on a team'), 'tell me about a time you worked on a team'); // free speech-to-text: no punctuation
  assert.equal(questionPart('On HyperXite I worked with twelve engineers on the pod.'), '');
  assert.equal(questionPart('so I think the team part was the hardest'), '');
  assert.equal(looksLikeQuestion('Why ASP?'), false); // too short to trust on its own
  assert.equal(looksLikeQuestion('Why do you want to work at ASP?'), true);
});

test('prepared answer when she reads the question herself (ME), on tap and hands-free', () => {
  const { Interviews } = require('../src/main/interviews');
  const { findPrepared } = require('../src/main/prepared');
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-prep-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q1, q2] = ivs.addQuestions(a, ['Tell me about a time you worked with a team.', 'What is your greatest weakness?'], 'mine');
  ivs.saveDraft(a, q1.id, { cues: ['Pod team'], full: 'On HyperXite I worked with twelve engineers.' });
  ivs.saveDraft(a, q2.id, { cues: ['Over prepare'], full: 'I over prepare.' });
  const match = (t) => ivs.matchAnswer(t);
  const me = (text) => ({ speaker: 'me', text }); const them = (text) => ({ speaker: 'them', text });

  // Hands-free, her own question
  let r = findPrepared({ turns: [me('Okay. Tell me about a time when you worked in a team?')], source: 'auto-me', match });
  assert.equal(r.prepared.answer.full, 'On HyperXite I worked with twelve engineers.'); assert.equal(r.from, 'me');
  // Hands-free, her answer (not a question) never triggers, even though it shares words with a saved question
  r = findPrepared({ turns: [me('So the team and I worked on the pod for a whole year and I led the build.')], source: 'auto-me', match });
  assert.equal(r, null);
  // Hands-free, reading the answer on screen out loud never triggers another answer
  r = findPrepared({ turns: [me('What I over prepare, and that is my greatest weakness.')], source: 'auto-me', match, lastAnswer: 'I over prepare, and that is my greatest weakness.' });
  assert.equal(r, null);
  // Tap: their question first
  r = findPrepared({ turns: [them('What would you say is your biggest weakness?'), me('Um, let me think.')], source: 'button', match });
  assert.equal(r.prepared.answer.full, 'I over prepare.'); assert.equal(r.from, 'them');
  // Tap: they asked no question lately, so her own question counts
  r = findPrepared({ turns: [them('Okay, sounds good.'), me('Tell me about a time you worked with a team. Um so on HyperXite')], source: 'manual', match });
  assert.equal(r.prepared.answer.full, 'On HyperXite I worked with twelve engineers.'); assert.equal(r.from, 'me');
  // 0.8.9: their question in the last 30 s always wins over her line, even when hers comes later and matches
  r = findPrepared({ turns: [them('What would you say is your biggest weakness?'), me('So tell me about a time you worked with a team, right?')], source: 'manual', match });
  assert.equal(r.prepared.answer.full, 'I over prepare.'); assert.equal(r.from, 'them');
  // ... but a question of theirs from more than 30 s ago does not
  const now = Date.now();
  r = findPrepared({ turns: [{ ...them('What would you say is your biggest weakness?'), end: now - 45000 }, { ...me('Tell me about a time you worked with a team.'), end: now - 1000 }], source: 'manual', match, now });
  assert.equal(r.prepared.answer.full, 'On HyperXite I worked with twelve engineers.'); assert.equal(r.from, 'me');
  // Her answer that starts like a question ("What I did was...") is never taken for a question
  r = findPrepared({ turns: [them('Tell me about a time you worked with a team.'), me('Yeah. What I did on HyperXite was lead the magnet team.')], source: 'manual', match });
  assert.equal(r.from, 'them');
  // Hands-free on their line: unchanged
  r = findPrepared({ turns: [them('so tell me about a time you had to work on a team')], source: 'auto', match });
  assert.equal(r.prepared.answer.full, 'On HyperXite I worked with twelve engineers.');
  // Old lines (more than 6 back, or their question from more than 30 s ago) are not used on tap
  r = findPrepared({ turns: [them('What is your greatest weakness?'), me('a'), me('b'), me('c'), me('d'), me('e'), me('f')], source: 'button', match });
  assert.equal(r, null);
  r = findPrepared({ turns: [{ ...them('What is your greatest weakness?'), end: now - 40000 }, { ...me('a'), end: now }], source: 'button', match, now });
  assert.equal(r, null);
});

test('closest saved question, for the "No saved answer matched" line', () => {
  const { Interviews } = require('../src/main/interviews');
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-close-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q] = ivs.addQuestions(a, ['Tell me about a time you worked with a team.'], 'mine');
  ivs.keepAnswer(a, q.id, { cues: ['x'], full: 'Team answer' });
  const m = ivs.matchAnswer('so tell me about a time you had to work on a team');
  assert.ok(m); assert.ok(m.score >= 0.45);
  const c = ivs.closest('Which team are you on?');
  assert.equal(ivs.matchAnswer('Which team are you on?'), null);
  assert.equal(c.question, 'Tell me about a time you worked with a team.');
  assert.ok(c.pct > 0 && c.pct < 100, String(c.pct));
  assert.equal(ivs.closest(''), null);
});

test('closest ignores the kept-answer tie break, and a new question on tap never brings back an older answer', () => {
  const { Interviews } = require('../src/main/interviews');
  const { findPrepared } = require('../src/main/prepared');
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-close2-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q1, q2] = ivs.addQuestions(a, ['Tell me about a time you worked with a team.', 'What is your greatest weakness?'], 'mine');
  ivs.saveDraft(a, q1.id, { cues: ['x'], full: 'Team answer' });
  ivs.keepAnswer(a, q2.id, { cues: ['y'], full: 'Weakness answer' });
  const c = ivs.closest('Which team are you on right now?');
  assert.equal(c.question, 'Tell me about a time you worked with a team.');
  const turns = [{ speaker: 'them', text: 'What is your greatest weakness?' }, { speaker: 'me', text: 'I over prepare.' }, { speaker: 'them', text: 'Which team are you on right now?' }];
  assert.equal(findPrepared({ turns, source: 'button', match: (t) => ivs.matchAnswer(t) }), null);
  // Not a question ("take your time"): the question before it still counts
  const turns2 = [{ speaker: 'them', text: 'What is your greatest weakness?' }, { speaker: 'them', text: 'Take your time.' }];
  assert.equal(findPrepared({ turns: turns2, source: 'button', match: (t) => ivs.matchAnswer(t) }).prepared.answer.full, 'Weakness answer');
});

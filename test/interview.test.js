const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Interviews, questionType } = require('../src/main/interviews');

test('spots the question type', () => {
  assert.equal(questionType('Tell me about yourself.'), 'intro');
  assert.equal(questionType('Tell me about a time you disagreed with a teammate.'), 'behavioral');
  assert.equal(questionType('Why SpaceX?'), 'motivation');
  assert.equal(questionType('How would you estimate the load on this bracket?'), 'technical');
  assert.equal(questionType('What is your biggest weakness?'), 'weakness');
  assert.equal(questionType('When can you start?'), 'logistics');
});

test('interviews, questions, kept answers and live matching', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-iv-'));
  const ivs = new Interviews(dir);
  const iv = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' });
  assert.equal(ivs.data.activeInterview, iv.id);
  const added = ivs.addQuestions(iv.id, ['1. Tell me about yourself.', 'Why SpaceX?', 'why spacex?', 'hi'], 'mine');
  assert.equal(added.length, 2); // duplicates and too-short lines skipped
  const q = added[0];
  ivs.keepAnswer(iv.id, q.id, { cues: ['UCI mech eng, HyperXite', 'Built test stand, 42 hot fires', 'Want to build engines'], number: '42' });
  ivs.addAttempt(iv.id, q.id, { transcript: 'So I am...', seconds: 70 });
  assert.deepEqual(ivs.progress(iv.id), { questions: 2, kept: 1, practiced: 1, tries: 1 });
  // Live: the interviewer says it a little differently.
  const m = ivs.matchAnswer('Great, so to start, can you tell me a little about yourself?');
  assert.equal(m.question.id, q.id);
  assert.equal(ivs.matchAnswer('What is the yield strength of aluminum?'), null);
  // Saved to disk and read back.
  assert.equal(new Interviews(dir).get(iv.id).questions.length, 2);
});

test('coaching a practice try with a free AI (fake server)', async () => {
  const reply = { beats: [{ name: 'Present', hit: true }, { name: 'Past', hit: true }, { name: 'Future', hit: false }], goodLine: 'I built the test stand.', praise: 'Clear start.', fix: 'End with why SpaceX is your next step.', better: 'I built the test stand. Next I want to build engines at SpaceX.', changed: ['Next I want to build engines at SpaceX.'], followUp: 'Which part did you fully own?' };
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '```json\n' + JSON.stringify(reply) + '\n```' } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  const ai = require('../src/main/interviewAI');
  const r = await ai.grade({ keys: { groq: 'k' }, models: ['openai/gpt-oss-120b'], settings: { factSheet: 'Test stand, 42 hot fires.' },
    interview: { company: 'SpaceX', stage: 'recruiter' }, question: { text: 'Tell me about yourself', type: 'intro' }, transcript: 'I built the test stand.', seconds: 40 });
  assert.equal(r.fix, reply.fix);
  assert.equal(r.followUp, 'Which part did you fully own?');
  assert.equal(r.model, 'openai/gpt-oss-120b');
  server.close();
});

test('the interview skill is loaded into every prompt', () => {
  const { SKILL } = require('../src/main/interviewAI');
  assert.match(SKILL, /STAR/);
  assert.match(SKILL, /Present → Past → Future/);
});

test('tech and resume roast sets, saved drafts, and drafts shown in a live call', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-drill-')));
  const [t] = ivs.addQuestions('tech', [{ text: 'How does a buck converter regulate its output?', type: 'technical' }], 'tech');
  assert.equal(ivs.get('tech').questions.length, 1);
  assert.equal(ivs.data.interviews.length, 0); // drills are not interviews
  ivs.addAttempt('tech', t.id, { transcript: 'it switches', seconds: 30 });
  assert.equal(ivs.progress('tech').tries, 1);

  const iv = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' });
  const [q] = ivs.addQuestions(iv.id, ['Why do you want to work at SpaceX?'], 'ai');
  ivs.saveDraft(iv.id, q.id, { cues: ['Mars', 'HyperXite levitation'], full: 'Because...' });
  const m = ivs.matchAnswer('so why do you want to work at spacex');
  assert.ok(m && m.prepared, 'a prepared draft shows in the call');
  assert.deepEqual(m.answer.cues, ['Mars', 'HyperXite levitation']);
  ivs.keepAnswer(iv.id, q.id, { cues: ['My kept line'] });
  const k = ivs.matchAnswer('why do you want to work at SpaceX');
  assert.equal(k.prepared, false);
  assert.deepEqual(k.answer.cues, ['My kept line']);
  assert.equal(ivs.question(iv.id, q.id).draft, undefined);
});

test('style notes from practice: new ones added, repeats and junk skipped, at most 3 at a time', () => {
  const { mergeStyleNotes } = require('../src/main/interviews');
  const have = [{ id: 'a', text: 'Starts with the result, then explains how' }];
  const r = mergeStyleNotes(have, ['starts with the result, then explains how', 'ok', 'Says "so basically" to connect ideas', 'Uses one number per answer', 'Keeps sentences short', 'Fourth one'], 'Why SpaceX?');
  assert.equal(r.fresh.length, 3);
  assert.equal(r.all.length, 4);
  assert.ok(!r.fresh.some((n) => /starts with the result/i.test(n.text)));
  assert.equal(mergeStyleNotes(have, 'not a list').fresh.length, 0);
});

test('tech questions, resume roast and style learning prompts (fake AI that checks the prompt)', async () => {
  let lastPrompt = '';
  const replyFor = (p) => (/resume roast/i.test(p) && /Pick 6 specific lines/.test(p)
    ? { questions: [{ text: 'You wrote "Led levitation". What did YOU do?', line: 'Led levitation' }] }
    : /technical interview questions/.test(p) ? { questions: [{ text: 'How does an op-amp follower work?', type: 'technical', topic: 'ee' }] }
      : { beats: [], fix: 'Say the number.', better: 'A model answer.', styleNotes: ['Starts with the result'], followUp: 'What if the gain doubles?' });
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      lastPrompt = JSON.parse(b).messages.map((m) => m.content).join('\n');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(replyFor(lastPrompt)) } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  const ai = require('../src/main/interviewAI');
  const base = { keys: { groq: 'k' }, models: ['openai/gpt-oss-120b'] };
  const settings = { factSheet: 'HyperXite levitation lead.', resumeText: 'Led levitation R&D at HyperXite', styleNotes: [{ text: 'Uses one number per answer' }] };

  const t = await ai.techQuestions({ ...base, settings, topics: ['ee', 'embedded'], avoid: ['What is Ohm law?'] });
  assert.equal(t.questions[0].type, 'technical');
  assert.match(lastPrompt, /electrical engineering fundamentals/);
  assert.match(lastPrompt, /What is Ohm law\?/); // told not to repeat
  assert.doesNotMatch(lastPrompt, /job posting and role/); // topic not picked

  const r = await ai.roastQuestions({ ...base, settings });
  assert.match(r.questions[0].text, /What did YOU do/);
  assert.match(lastPrompt, /Led levitation R&D at HyperXite/); // the pasted resume is used

  const g = await ai.grade({ ...base, settings, interview: { id: 'tech', company: 'Technical practice', stage: 'technical' },
    question: { text: 'How does an op-amp follower work?', type: 'technical', draft: { full: 'The output follows the input.' } }, transcript: 'It copies the voltage.', seconds: 30 });
  assert.equal(g.better, 'A model answer.'); // technical practice now gets a model answer
  assert.deepEqual(g.styleNotes, ['Starts with the result']);
  assert.match(lastPrompt, /The output follows the input/); // compared with the sample answer
  assert.match(lastPrompt, /Uses one number per answer/); // knows what it already learned

  // Her own kept answer is the target in practice, in talking points and in a new sample. STAR for past experiences.
  const mine = 'I am an electrical and biomedical engineering student at UC Irvine.';
  const kept = { text: 'Tell me about a time you fixed a hard bug.', type: 'behavioral', answer: { approved: true, cues: ['UCI EE'], full: mine } };
  const iv = { id: 'iv1', company: 'ASP', stage: 'recruiter' };
  await ai.grade({ ...base, settings, interview: iv, question: kept, transcript: 'So I study EE at UCI.', seconds: 40 });
  assert.match(lastPrompt, /ME'S OWN KEPT ANSWER/); assert.ok(lastPrompt.includes(mine));
  await ai.talkingPoints({ ...base, settings, interview: iv, question: kept });
  assert.ok(lastPrompt.includes(mine)); assert.match(lastPrompt, /STAR/);
  await ai.draftAnswer({ ...base, settings: { ...settings, background: '[My file: HX_board.kicad_pcb] U1 NUCLEO' }, interview: iv, question: kept, notes: [], stories: [] });
  assert.match(lastPrompt, /use STAR/); assert.ok(lastPrompt.includes(mine)); assert.match(lastPrompt, /HX_board\.kicad_pcb/); // her files reach prep
  const k = await ai.keyPoints({ ...base, question: kept, full: mine });
  assert.ok(Array.isArray(k.cues)); assert.ok(lastPrompt.includes(mine));
  server.close();
});

test('live interview answers come first, and close answers reach the live AI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-live-'));
  const ivs = new Interviews(dir);
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const b = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }).id;
  const [qa] = ivs.addQuestions(a, ['Why do you want to work here?'], 'mine');
  const [qb] = ivs.addQuestions(b, ['Why do you want to work here?'], 'mine');
  ivs.keepAnswer(a, qa.id, { cues: ['Mission'], full: 'ASP protects patients.' });
  ivs.keepAnswer(b, qb.id, { cues: ['Rockets'], full: 'SpaceX builds rockets.' });
  ivs.setLive(a); ivs.setActive(b); // browsing SpaceX does not change the live call
  assert.equal(ivs.matchAnswer('So why do you want to work here?').answer.full, 'ASP protects patients.');
  ivs.setLive(''); // "No interview": no interview comes first, so a question in two interviews is not shown as is
  assert.equal(ivs.liveId(), '');
  ivs.setLive(a);
  const close = ivs.closeAnswers('What drew you to our company and this work?');
  assert.ok(close.length >= 1); assert.match(close[0].title, /PREPARED ANSWER/); assert.equal(close[0].text, 'ASP protects patients.');
  const html = require('../src/main/qapdf').qaHtml(ivs.get(a), { recruiter: 'Recruiter screen' });
  assert.match(html, /ASP questions and answers/); assert.match(html, /ASP protects patients\./); assert.doesNotMatch(html, /<h[12][^>]*>[^<]*:/);
  assert.match(html, /<a href="#q1">/); assert.match(html, /<section id="q1">/); // clickable table of contents
});

test('close questions find her exact answer, different ones do not', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const qs = ivs.addQuestions(a, ['Walk me through a hands-on engineering project that best matches this role. What did you own, and what was the result?',
    'Why do you want to work at ASP, and what interests you about our work in infection prevention?', 'Tell me about your lab-on-a-chip project and how you measured the fluorescent signal.'], 'mine');
  qs.forEach((q, i) => ivs.keepAnswer(a, q.id, { cues: ['x'], full: `Answer ${i}` }));
  ivs.setLive(a);
  const said = (t) => ivs.matchAnswer(t)?.answer.full || null;
  assert.equal(said('Okay great. So can you tell me about a hands-on project you worked on that matches this role, and what you owned?'), 'Answer 0');
  assert.equal(said("So what made you want to work for ASP? What interests you about infection prevention?"), 'Answer 1');
  assert.equal(said('Can you describe your lab on a chip project? How did you measure the fluorescence signal?'), 'Answer 2');
  assert.equal(said('What is your biggest weakness?'), null);
  assert.equal(said('Do you have any questions for me?'), null);
  // One shared word is not a match (found in a bug hunt)
  const { matchScore } = require('../src/main/interviews');
  assert.equal(matchScore('Why ASP?', 'So what does an intern at ASP do day to day?'), 0);
  assert.equal(matchScore('Why ASP?', 'So why ASP?'), 1);
  assert.equal(matchScore('Tell me about yourself.', 'Make yourself comfortable'), 0);
  assert.equal(matchScore('Tell me about yourself.', 'Great, so to start, can you tell me a little about yourself?'), 1);
  assert.equal(matchScore('Tell me about the project you are most proud of.', 'Tell me about a project where you failed'), 0);
  ivs.setLive(''); // "No interview": none comes first
  assert.equal(ivs.liveId(), '');
});

test('sample answer edits are saved, and can be thrown away', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-iv-'));
  const store = new Interviews(dir);
  const ivId = store.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q] = store.addQuestions(ivId, ['Tell me about yourself.'], 'mine');
  store.keepAnswer(ivId, q.id, { cues: ['a'], full: 'Mine.' });
  store.saveDraft(ivId, q.id, { cues: ['x'], full: 'AI text.' });
  assert.equal(store.question(ivId, q.id).answer.full, 'Mine.'); // a new sample does not replace the kept answer
  store.editDraft(ivId, q.id, { full: 'AI text, my edit.', cues: ['y', '', 'z'] });
  assert.equal(store.question(ivId, q.id).draft.full, 'AI text, my edit.');
  assert.deepEqual(store.question(ivId, q.id).draft.cues, ['y', 'z']);
  assert.equal(new Interviews(dir).question(ivId, q.id).draft.full, 'AI text, my edit.'); // saved to disk
  // Replacing a kept answer keeps the old one in its history, newest first
  store.keepAnswer(ivId, q.id, { cues: ['b'], full: 'Mine, version 2.', by: 'Me', keepDraft: true });
  store.keepAnswer(ivId, q.id, { cues: ['b'], full: 'Mine, version 2.', by: 'Me', keepDraft: true }); // same again: no new history
  assert.deepEqual(store.question(ivId, q.id).history.map((h) => h.full), ['Mine.']);
  store.keepAnswer(ivId, q.id, { cues: ['c'], full: 'Version 3.', keepDraft: true });
  assert.deepEqual(store.question(ivId, q.id).history.map((h) => h.full), ['Mine, version 2.', 'Mine.']);
  assert.equal(store.question(ivId, q.id).history[0].by, 'Me');
  store.keepAnswer(ivId, q.id, { cues: ['b'], full: 'Mine, version 2.', keepDraft: true }); // restore version 2
  assert.deepEqual(store.question(ivId, q.id).history.map((h) => h.full), ['Version 3.', 'Mine.']);
  store.saveDraft(ivId, q.id, { cues: ['x'], full: 'AI text.' });
  store.dropDraft(ivId, q.id);
  assert.equal(store.question(ivId, q.id).draft, undefined);
  assert.equal(store.question(ivId, q.id).answer.full, 'Mine, version 2.');
});

test('best lines bank: keeps real sentences, skips short ones and repeats, newest 20', () => {
  const { addBestLine } = require('../src/main/interviews');
  let bank = addBestLine([], 'I cut the hover current from 8 A to 3 A by retuning the coil.', 'Biggest result?');
  assert.equal(bank.length, 1);
  assert.equal(addBestLine(bank, 'Too short.'), null);
  assert.equal(addBestLine(bank, 'i cut the hover current from 8 a to 3 a by retuning the coil.'), null);
  for (let i = 0; i < 25; i++) bank = addBestLine(bank, `Line number ${i} is a real full sentence here.`) || bank;
  assert.equal(bank.length, 20);
});

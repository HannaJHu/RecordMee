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

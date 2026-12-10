// Prepared answers during a live call: realistic speech-to-text paraphrases must find her saved answer,
// and different questions must not. Matching must work whichever interview is picked for the call (or none).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Interviews, matchScore, keyWords } = require('../src/main/interviews');

const SAVED = [
  'Tell me about yourself.',
  'Tell me about a time you worked with a team.',
  'Why do you want to work at ASP?',
  'What is your greatest weakness?',
  'Tell me about a time you had a conflict with a teammate and how you resolved it.',
  'Describe a challenge you faced on a project and how you overcame it.',
  'Tell me about a project you are most proud of.',
  'Tell me about a time you failed.',
  'Walk me through your HyperXite levitation magnet design.',
  'Where do you see yourself in five years?',
  'Tell me about a time you showed leadership.',
];

const COMPANY = [0, 2, 3, 9]; // about her or the company: yourself, why ASP, weakness, five years
// heard (as speech-to-text writes it) -> index of the saved question it must match
const MUST_MATCH = [
  ['so tell me about a time you had to work on a team', 1],
  ['Okay. Can you tell me about a time when you worked in a team?', 1],
  ['great to meet you. so to start can you tell me a little bit about yourself', 0],
  ['so why do you wanna work at asp', 2],
  ['What would you say is your biggest weakness?', 3],
  ['what are your biggest weaknesses', 3],
  ['what are your weaknesses', 3],
  ['So what would you say are your weaknesses?', 3],
  ['Tell me about a conflict you had with a coworker and how you resolved it.', 4],
  ['can you describe a time you disagreed with a teammate and how did you resolve that', 4],
  ['What was a challenge you faced in a project and how did you overcome it?', 5],
  ['tell me about some challenges you faced on your projects', 5],
  ["What's a project you're really proud of?", 6],
  ['Tell me about a time that you failed at something.', 7],
  ['tell me about a failure', 7],
  ['can you walk me through the design of your levitation magnets for hyperxite', 8],
  ['so where do you see yourself in like five years', 9],
  ['Can you give me an example of a time you showed leadership?', 10],
  ['Tell me about a time you led a team.', 10],
];
const MUST_NOT = [
  // short follow-ups must not pull up a prepared story (final review of 0.8.4)
  'Why did it fail?',
  'What failed?',
  'What was the mistake?',
  'Who led it?',
  'What was your strength there?',
  'What is the yield strength of aluminum?',
  'Do you have any questions for me?',
  'What does an intern at ASP do day to day?',
  'Make yourself comfortable, we will start in a minute.',
  'Can you hear me okay?',
  'How did you calculate the magnetic field in Ansys Maxwell?',
  'When can you start, and are you available this summer?',
  'What programming languages do you know?',
  'Explain how a capacitor stores energy.',
  'Thanks so much for your time today.',
  'Tell me about your experience with SolidWorks.',
  'How do you handle stress and tight deadlines?',
  'What do you know about our sterilization products?',
  'Why did you choose electrical engineering?',
  'Tell me about your classes this quarter.',
  'Is there anything else you would like to add?',
  'How big is the team you would join?',
  'What are your strengths?',
  'Which team are you on?',
];

function setup({ draftsOnly = false } = {}) {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match2-')));
  const asp = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const other = ivs.upsertInterview({ company: 'Tesla', stage: 'recruiter' }).id;
  const qs = ivs.addQuestions(asp, SAVED, 'mine');
  assert.equal(qs.length, SAVED.length);
  qs.forEach((q, i) => {
    if (draftsOnly) ivs.saveDraft(asp, q.id, { cues: [`Cue ${i}`], full: `My answer ${i}` });
    else ivs.keepAnswer(asp, q.id, { cues: [`Cue ${i}`], full: `My answer ${i}` });
  });
  return { ivs, asp, other };
}

for (const [label, pickLive] of [['the right interview is picked', (s) => s.ivs.setLive(s.asp)],
  ['no interview is picked', (s) => s.ivs.setLive('')],
  ['the wrong interview is picked', (s) => s.ivs.setLive(s.other)]]) {
  for (const draftsOnly of [false, true]) {
    test(`prepared answers match when ${label} (${draftsOnly ? 'prepared drafts' : 'kept answers'})`, () => {
      const s = setup({ draftsOnly }); pickLive(s);
      for (const [heard, i] of MUST_MATCH) {
        const m = s.ivs.matchAnswer(heard);
        // 0.8.9: questions about her or the company only use the picked interview's bank (Tesla has none saved).
        if (label === 'the wrong interview is picked' && COMPANY.includes(i)) { assert.equal(m, null, `"${heard}" used another company's answer`); continue; }
        assert.ok(m, `no match for "${heard}"`);
        assert.equal(m.answer.full, `My answer ${i}`, `"${heard}" matched "${m.question.text}"`);
        assert.equal(m.prepared, draftsOnly);
      }
      for (const heard of MUST_NOT) {
        const m = s.ivs.matchAnswer(heard);
        assert.equal(m, null, `"${heard}" wrongly matched "${m && m.question.text}"`);
      }
    });
  }
}

test('a draft with a full answer but no cue lines still counts', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match3-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q] = ivs.addQuestions(a, ['Tell me about a time you worked with a team.'], 'mine');
  ivs.saveDraft(a, q.id, { cues: [], full: 'We built the pod together.' });
  ivs.setLive('');
  assert.equal(ivs.matchAnswer('so tell me about a time you had to work on a team').answer.full, 'We built the pod together.');
});

test('word roots: plurals, endings and same-meaning words', () => {
  const same = (a, b) => assert.deepEqual([...keyWords(a)], [...keyWords(b)], `${a} / ${b}`);
  same('challenge', 'challenges'); same('weakness', 'weaknesses'); same('issue', 'issues'); same('study', 'studies');
  same('designed', 'design'); same('managing', 'managed'); same('teammate', 'coworker');
  assert.equal(matchScore('Why ASP?', 'So what does an intern at ASP do day to day?'), 0);
});

test('the same question in two interviews: the company they name wins, then an open interview', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match4-')));
  const a = ivs.upsertInterview({ company: 'ASP (Advanced Sterilization Products)', stage: 'recruiter' }).id;
  const b = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }).id;
  const [qa] = ivs.addQuestions(a, ['Why do you want to work here?'], 'mine');
  const [qb] = ivs.addQuestions(b, ['Why do you want to work here?'], 'mine');
  ivs.saveDraft(a, qa.id, { cues: ['Mission'], full: 'ASP protects patients.' });
  ivs.saveDraft(b, qb.id, { cues: ['Rockets'], full: 'SpaceX builds rockets.' });
  ivs.setLive('');
  assert.equal(ivs.matchAnswer('so why do you want to work here at asp').answer.full, 'ASP protects patients.');
  assert.equal(ivs.matchAnswer('so why do you want to work here at spacex').answer.full, 'SpaceX builds rockets.');
  ivs.upsertInterview({ id: b, status: 'rejected' });
  assert.equal(ivs.matchAnswer('why do you want to work here').answer.full, 'ASP protects patients.');
});

// 0.8.6: the wrong saved answer showed for "Tell me about yourself" (a draft from the last practiced interview won).
function twoBanks() {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match5-')));
  const asp = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const spx = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }).id; // practiced last: the active interview
  const [qa] = ivs.addQuestions(asp, ['Tell me about yourself.'], 'mine');
  const [qs] = ivs.addQuestions(spx, ['Tell me about yourself.'], 'ai');
  ivs.keepAnswer(asp, qa.id, { cues: ['Kept'], full: 'My kept intro.' });
  ivs.saveDraft(spx, qs.id, { cues: ['Draft'], full: 'AI draft intro.' });
  return { ivs, asp, spx, qa, qs };
}

test('two banks with the same question, no interview picked: her kept answer beats an AI draft', () => {
  const { ivs, asp, spx } = twoBanks();
  assert.equal(ivs.data.activeInterview, spx); // the last practiced interview does not decide it
  assert.equal(ivs.bankId(), ''); // never picked: Just practice, any bank
  const m = ivs.matchAnswer('Great, so to start, can you tell me a little about yourself?');
  assert.equal(m.answer.full, 'My kept intro.'); assert.equal(m.kind, 'kept'); assert.equal(m.ivId, asp);
  assert.equal(m.company, 'ASP'); assert.equal(m.otherBank, false);
  ivs.setBank(''); // picked on purpose
  assert.equal(ivs.matchAnswer('tell me about yourself').answer.full, 'My kept intro.');
});

test('0.8.9: company questions only use the picked interview; a SpaceX call never shows the ASP intro', () => {
  const { ivs, asp, spx } = twoBanks();
  ivs.setBank(spx);
  const m = ivs.matchAnswer('tell me about yourself');
  assert.equal(m.answer.full, 'AI draft intro.'); assert.equal(m.kind, 'draft'); assert.equal(m.ivId, spx); assert.equal(m.otherBank, false);
  // SpaceX with no saved intro: a fresh AI answer, not ASP's
  const sq = ivs.data.interviews.find((x) => x.id === spx).questions[0]; ivs.dropDraft(spx, sq.id);
  assert.equal(ivs.matchAnswer('tell me about yourself'), null);
  ivs.setBank(asp);
  assert.equal(ivs.matchAnswer('tell me about yourself').answer.full, 'My kept intro.');
});

test('0.8.9: other questions may use any bank, her kept answers first: this interview kept, other kept, this draft, other drafts', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match9-')));
  const asp = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const spx = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }).id;
  const tesla = ivs.upsertInterview({ company: 'Tesla', stage: 'recruiter' }).id;
  const [qa] = ivs.addQuestions(asp, ['Tell me about a time you failed.'], 'mine');
  const [qs] = ivs.addQuestions(spx, ['Tell me about a time you failed.'], 'ai');
  ivs.keepAnswer(asp, qa.id, { cues: ['K'], full: 'ASP kept failure.' });
  ivs.saveDraft(spx, qs.id, { cues: ['D'], full: 'SpaceX draft failure.' });
  const heard = 'tell me about a time you failed at something';
  ivs.setBank(spx); // her kept ASP answer beats SpaceX's AI draft, marked as another interview
  const m = ivs.matchAnswer(heard);
  assert.equal(m.answer.full, 'ASP kept failure.'); assert.equal(m.otherBank, true);
  assert.deepEqual(ivs.matchCandidates(heard, 3).map((x) => x.answer.full), ['ASP kept failure.', 'SpaceX draft failure.']); // Next match
  ivs.keepAnswer(spx, qs.id, { cues: ['K2'], full: 'SpaceX kept failure.' }); // this interview's kept answer first
  assert.equal(ivs.matchAnswer(heard).answer.full, 'SpaceX kept failure.');
  ivs.setBank(tesla);
  assert.equal(ivs.matchAnswer(heard).otherBank, true);
  // A draft is used only when no kept answer matches: this interview's draft before another's.
  const [d1] = ivs.addQuestions(tesla, ['How do you validate a simulation result?'], 'ai');
  const [d2] = ivs.addQuestions(asp, ['How do you validate a simulation result?'], 'ai');
  ivs.saveDraft(tesla, d1.id, { cues: ['T'], full: 'Tesla draft sim.' }); ivs.saveDraft(asp, d2.id, { cues: ['A'], full: 'ASP draft sim.' });
  assert.equal(ivs.matchAnswer('how do you validate your simulation results').answer.full, 'Tesla draft sim.');
});

test('0.8.9: a company they name picks that bank, never another company\'s "why" answer', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match10-')));
  const asp = ivs.upsertInterview({ company: 'ASP (Advanced Sterilization Products)', stage: 'recruiter' }).id;
  const spx = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }).id;
  const add = (iv, text, full) => { const [q] = ivs.addQuestions(iv, [text], 'mine'); ivs.keepAnswer(iv, q.id, { cues: ['c'], full }); };
  add(asp, 'Why ASP?', 'ASP why.'); add(spx, 'Why SpaceX?', 'SpaceX why.'); add(spx, 'Why do you want to work in aerospace?', 'Aerospace why.');
  ivs.setBank('');
  for (const t of ['why do you want to work at a s p', 'So why A.S.P.?', 'what made you apply to advanced sterilization products']) assert.equal(ivs.matchAnswer(t)?.answer.full, 'ASP why.', t);
  for (const t of ['why do you want to work at space x', 'why space ex', 'so why spacex']) assert.equal(ivs.matchAnswer(t)?.answer.full, 'SpaceX why.', t);
  ivs.setBank(spx);
  assert.equal(ivs.matchAnswer('why do you want to work at a s p'), null); // they named ASP in a SpaceX call: a fresh answer
  assert.equal(ivs.matchAnswer('why do you want to work in aerospace').answer.full, 'Aerospace why.');
  assert.equal(ivs.matchAnswer('how many spaces are in a line'), null); // "spaces" is not SpaceX
});

test('within the picked bank, a kept answer beats a draft of a close question', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match6-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [k, d] = ivs.addQuestions(a, ['Tell me about yourself.', 'Can you introduce yourself?'], 'mine');
  ivs.keepAnswer(a, k.id, { cues: ['K'], full: 'Kept.' });
  ivs.saveDraft(a, d.id, { cues: ['D'], full: 'Draft.' });
  ivs.setBank(a);
  assert.equal(ivs.matchAnswer('please introduce yourself, tell me about yourself').answer.full, 'Kept.');
});

test('what she said in an earlier call (a transcript draft) is never shown live; it stays on the Interview page', () => {
  const ivs = new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match7-')));
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q] = ivs.addQuestions(a, ['Tell me about yourself.'], 'heard');
  ivs.saveDraft(a, q.id, { cues: ['Hi, my name is Hannah'], full: 'Hi, my name is Hannah. I am an electrical engineering.', model: 'What you said in the call', fromCall: true });
  ivs.setBank(a);
  assert.equal(ivs.matchAnswer('tell me about yourself'), null);
  ivs.setBank('');
  assert.equal(ivs.matchAnswer('tell me about yourself'), null);
  assert.equal(ivs.question(a, q.id).draft.fromCall, true); // still there for her to keep, edit or drop
  // An AI draft in another bank is not used either: "Tell me about yourself" only uses this interview's bank.
  const b = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' }).id;
  const [qb] = ivs.addQuestions(b, ['Tell me about yourself.'], 'ai');
  ivs.saveDraft(b, qb.id, { cues: ['EE at UCI'], full: 'AI intro.' });
  ivs.setBank(a);
  assert.equal(ivs.matchAnswer('tell me about yourself'), null);
  // Once she keeps it, it is her answer and is used.
  ivs.keepAnswer(a, q.id, { cues: ['Hi, I am Hanna'], full: 'Hi, I am Hanna, an electrical engineering student.' });
  assert.equal(ivs.matchAnswer('tell me about yourself').answer.full, 'Hi, I am Hanna, an electrical engineering student.');
});

test('call drafts saved by 0.8.5 (label only) are marked on load and ignored live; an AI sample keeps her call words', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-match8-'));
  const ivs = new Interviews(dir);
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' }).id;
  const [q] = ivs.addQuestions(a, ['Tell me about yourself.'], 'heard');
  ivs.question(a, q.id).draft = { cues: ['Hi'], full: 'Hi, my name is Hannah.', model: 'What you said in the call' }; ivs.save();
  const again = new Interviews(dir);
  assert.equal(again.question(a, q.id).draft.fromCall, true);
  assert.equal(again.matchAnswer('tell me about yourself'), null);
  again.saveDraft(a, q.id, { cues: ['EE'], full: 'AI sample.', model: 'Claude' });
  assert.equal(again.question(a, q.id).callAnswer.full, 'Hi, my name is Hannah.');
  assert.equal(again.matchAnswer('tell me about yourself').answer.full, 'AI sample.');
});

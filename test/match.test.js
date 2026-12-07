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

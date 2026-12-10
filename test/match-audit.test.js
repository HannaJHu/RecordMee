// The matching audit as a test: 44 heard questions x 4 ways a call can be set up (see match-audit.js),
// plus 30 more paraphrases and look-alike questions written afterwards.
// Targets: at most 10% wrong or missing when an interview is picked, and never another company's answer
// to a question about her or the company.
const test = require('node:test');
const assert = require('node:assert');
const { run, build, choose } = require('./match-audit');

test('matching audit: 10% or fewer wrong when an interview is picked, no cross-company answers', () => {
  const r = run();
  const bad = r.rows.filter((x) => x.verdict !== 'OK').map((x) => `${x.state} | ${x.label} | ${x.verdict} | ${x.got}`);
  assert.ok(r.picked.bad / r.picked.n <= 0.1, `picked: ${r.picked.bad}/${r.picked.n}\n${bad.join('\n')}`);
  assert.equal(r.picked.cross, 0, bad.join('\n'));
  assert.equal(r.all.cross, 0);
  assert.ok(r.all.bad / r.all.n <= 0.1, bad.join('\n'));
});

// [heard, picked interview, the saved question that should show (null = a fresh AI answer)]
const MORE = [
 ['Could you give us a quick overview of your background?', 'asp', 'Tell me about yourself.'],
 ['So tell us a bit about yourself and how you got into engineering.', 'spx', 'Tell me about yourself.'],
 ['What drew you to SpaceX?', 'spx', 'Why SpaceX?'],
 ['why are you interested in working at ASP', 'asp', 'Why ASP?'],
 ['why space x and not blue origin', 'spx', 'Why SpaceX?'],
 ['What are your biggest weaknesses as an engineer?', 'spx', 'What is your greatest weakness?'],
 ['what is an area you would like to improve in', 'asp', 'What is your greatest weakness?'],
 ['tell me about a time when things did not go as planned', 'asp', null],
 ['describe a failure and what you learned', 'spx', 'Tell me about a time you failed.'],
 ['tell me about a time you led a project', 'asp', 'Tell me about a time you showed leadership.'],
 ['tell me about a time you had to learn a new tool quickly', 'asp', 'Tell me about a time you had to learn something quickly.'],
 ['how do you handle disagreements with teammates', 'asp', 'Tell me about a time you had a conflict with a teammate and how you resolved it.'],
 ['what project are you proudest of', 'spx', 'Tell me about a project you are most proud of.'],
 ['explain how the hal bock array on your pod works', 'spx', 'Explain how a Halbach array works.'],
 ['what questions do you have for me', 'asp', 'Do you have any questions for us?'],
 ['what questions do you have for me', 'spx', null],
 ['where do you want to be in ten years', 'asp', 'Where do you see yourself in five years?'],
 // must NOT match a saved answer
 ['what does a typical day look like for an intern at ASP', 'asp', null],
 ['how many people are on the hyperxite team', 'asp', null],
 ['what did you learn from that', 'asp', null],
 ['can you tell me more about that project', 'asp', null],
 ['why did you choose that magnet', 'spx', null],
 ['what is your favorite class', 'asp', null],
 ['how would you improve the design', 'spx', null],
 ['did that work out', 'asp', null],
 ['what tools did you use for the simulation', 'spx', null],
 ['how fast does the pod go', 'spx', null],
 ['what was your role on the team', 'asp', null],
 ['who else was on that team with you', 'spx', null],
 ['why aerospace and not medical devices', 'asp', null],
];

test('more paraphrases and look-alike questions', () => {
  const wrong = [];
  for (const [heard, pick, want] of MORE) {
    const ivs = build(); choose(ivs, { pick, kind: 'real' });
    const m = ivs.matchAnswer(heard); const got = m ? m.question.text : null;
    if (got !== want) wrong.push(`${pick} | ${heard} => ${got} (want ${want})`);
  }
  assert.deepEqual(wrong, []);
});

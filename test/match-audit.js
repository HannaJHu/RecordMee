// The matching audit: 44 heard questions (as speech-to-text writes them) x the ways a call can be set up.
// Used by match-audit.test.js. Run it by itself to print every row:
//   node test/match-audit.js            (this version)
//   node test/match-audit.js <src dir>  (another copy of src, e.g. an older version, for before and after numbers)
// Rules checked (0.8.9):
// - Company questions (about her or the company) only use this call's interview's bank. Never another company's.
// - Other questions may use any bank: her kept answers first (this interview's, then others'), then drafts.
// - What she said in an earlier call (fromCall drafts) is never used live.
const fs = require('fs');
const os = require('os');
const path = require('path');

const K = (t) => ({ text: t, kept: true });
const D = (t) => ({ text: t, draft: true });
const C = (t) => ({ text: t, fromCall: true });
const N = (t) => ({ text: t });
const ASP = [K('Tell me about yourself.'), K('Why ASP?'), K('Tell me about a time you worked with a team.'),
  K('Tell me about a time you had a conflict with a teammate and how you resolved it.'), K('Describe a challenge you faced on a project and how you overcame it.'),
  K('Tell me about a time you failed.'), K('What is your greatest weakness?'), K('Tell me about a project you are most proud of.'),
  K('Walk me through your HyperXite levitation magnet design.'), K('Tell me about a time you showed leadership.'), K('Where do you see yourself in five years?'),
  K('Why are you interested in this internship?'), K('Tell me about a time you had to learn something quickly.'), K('What are your strengths?'), K('Do you have any questions for us?'),
  D('How do you prioritize when you have multiple deadlines?'), N('Tell me about a time you made a mistake under pressure.'), C('What do you know about ASP?'),
  D('How would you explain FEA to a non-engineer?'), N('When can you start?'), N('Are you willing to relocate?'), D('Tell me about a time you received critical feedback.'),
  N('What CAD software do you use?'), D('How do you handle ambiguity?'), N('Describe a time you went above and beyond.'), D('What makes you a good fit for this role?')];
const SPX = [D('Tell me about yourself.'), D('Why SpaceX?'), D('Tell me about the hardest technical problem you have solved.'), D('Walk me through a design you built from scratch.'),
  D('How do you work under tight deadlines?'), D('Tell me about a time you failed.'), D('What would you do if you disagreed with your manager?'), D('Explain how a Halbach array works.'),
  D('How do you validate a simulation result?'), D('What is your greatest weakness?'), D('Why do you want to work in aerospace?'), D('Tell me about a time you worked on a team.')];
const BANKS = { asp: { company: 'ASP (Advanced Sterilization Products)', name: 'ASP', list: ASP }, spx: { company: 'SpaceX', name: 'SpaceX', list: SPX } };

const T = (s) => ['them', s]; const M = (s) => ['me', s];
// Kept answers come first for questions not about her or the company, so in a SpaceX call her kept ASP team answer is right.
const TEAM = { asp: 'Tell me about a time you worked with a team.', spx: ['Tell me about a time you worked with a team.', 'Tell me about a time you worked on a team.'] };
const TMAY = { asp: 'Tell me about yourself.', spx: 'Tell me about yourself.' };
const WEAK = { asp: 'What is your greatest weakness?', spx: 'What is your greatest weakness?' };
const CONFLICT = 'Tell me about a time you had a conflict with a teammate and how you resolved it.';
const any = (x) => ({ asp: x, spx: x });
// [label, company of the call ('any' = either), turns, source, ideal per company, company question?]
// ideal: the saved question that should show; null = no saved answer (a fresh AI answer); an array = any of these is right.
const CASES = [
  ['tmay plain', 'any', [T('So, tell me about yourself.')], 'auto', TMAY, true],
  ['tmay filler', 'any', [T('um yeah so uh to kick things off can you just tell me a little bit about yourself')], 'manual', TMAY, true],
  ['tmay partial tap', 'skip', [T('Tell me')], 'manual', TMAY, true], // needs the short wait for the rest of the words (tested in start086)
  ['tmay split lines', 'any', [T('Great. So to start.'), T('Tell me about yourself.')], 'manual', TMAY, true],
  ['tmay walk resume', 'any', [T('Can you walk me through your resume?')], 'manual', TMAY, true],
  ['tmay introduce', 'any', [T('Why don\'t you introduce yourself and your background.')], 'manual', TMAY, true],
  ['small talk + tmay', 'any', [T('Thanks so much for hopping on, how is your week going? I know it is finals season at UCI. Anyway, I would love to hear a bit about you and what you have been working on.')], 'manual', TMAY, true],
  ['why asp', 'asp', [T('So why ASP?')], 'manual', { asp: 'Why ASP?' }, true],
  ['why asp para', 'asp', [T('What made you apply to ASP?')], 'manual', { asp: 'Why ASP?' }, true],
  ['why want work here', 'any', [T('Why do you want to work here?')], 'manual', { asp: 'Why ASP?', spx: 'Why SpaceX?' }, true],
  ['why company STT', 'asp', [T('why do you want to work at a s p')], 'manual', { asp: 'Why ASP?' }, true],
  ['why spacex', 'spx', [T('So why SpaceX?')], 'manual', { spx: 'Why SpaceX?' }, true],
  ['why spacex STT', 'spx', [T('why do you want to work at space x')], 'manual', { spx: 'Why SpaceX?' }, true],
  ['interest internship', 'any', [T('What got you interested in this internship?')], 'manual', { asp: 'Why are you interested in this internship?', spx: 'Why SpaceX?' }, true],
  ['team para', 'any', [T('Can you tell me about a time you worked on a team project?')], 'manual', TEAM, false],
  ['team collab', 'any', [T('Tell me about a time you collaborated with others to hit a goal.')], 'manual', TEAM, false],
  ['conflict', 'any', [T('Describe a time you disagreed with a teammate.')], 'manual', any(CONFLICT), false],
  ['manager disagree', 'spx', [T('What would you do if you disagree with your manager?')], 'manual', { spx: 'What would you do if you disagreed with your manager?' }, false],
  // Both are fair: SpaceX's own "hardest problem", or her kept ASP answer about a challenge on a project.
  ['challenge', 'any', [T("What's the toughest challenge you've faced on a project?")], 'manual', { asp: 'Describe a challenge you faced on a project and how you overcame it.', spx: ['Tell me about the hardest technical problem you have solved.', 'Describe a challenge you faced on a project and how you overcame it.'] }, false],
  ['hardest technical', 'spx', [T('What is the hardest technical problem you have worked on?')], 'manual', { spx: 'Tell me about the hardest technical problem you have solved.' }, false],
  ['failure', 'any', [T('Tell me about a time you failed at something.')], 'manual', any('Tell me about a time you failed.'), false],
  ['failure setback', 'any', [T('Tell me about a setback and what you learned from it.')], 'manual', any('Tell me about a time you failed.'), false],
  ['weakness', 'any', [T('What would you say is your biggest weakness?')], 'manual', WEAK, true],
  ['improve on', 'any', [T('What is something you are working to improve on?')], 'manual', WEAK, true],
  ['proud', 'any', [T("What's a project you're really proud of?")], 'manual', any('Tell me about a project you are most proud of.'), false],
  ['hyperxite', 'any', [T('Walk me through the magnet design on HyperXite.')], 'manual', any('Walk me through your HyperXite levitation magnet design.'), false],
  ['hyperxite STT', 'any', [T('can you walk me through the hyper excite levitation stuff')], 'manual', any('Walk me through your HyperXite levitation magnet design.'), false],
  ['halbach STT', 'spx', [T('how does a hall back array work')], 'manual', { spx: 'Explain how a Halbach array works.' }, false],
  ['leadership', 'any', [T('Give me an example of when you took the lead.')], 'manual', any('Tell me about a time you showed leadership.'), false],
  // "Where do you see yourself" is about her: SpaceX has no saved answer, so a fresh AI answer (never ASP's).
  ['five years', 'any', [T('Where do you see yourself in like five years?')], 'manual', { asp: 'Where do you see yourself in five years?', spx: null }, true],
  ['learn quickly', 'any', [T('Tell me about a time you had to pick up a new skill fast.')], 'manual', any('Tell me about a time you had to learn something quickly.'), false],
  ['deadlines spx', 'spx', [T('How do you deal with tight deadlines?')], 'manual', { spx: 'How do you work under tight deadlines?' }, false],
  ['questions for us', 'any', [T('Do you have any questions for me?')], 'manual', { asp: 'Do you have any questions for us?', spx: null }, true],
  ['followup why', 'any', [T('Tell me about a time you failed.'), M('So on HyperXite we ordered the wrong magnets and the levitation test failed and I had to fix the BOM.'), T('Why did it fail?')], 'manual', any(null), false],
  ['followup how long', 'any', [T('How long did that take you?')], 'manual', any(null), false],
  ['she reads aloud', 'any', [M('Okay, the question is tell me about a time you had a conflict with a teammate. So on HyperXite last year...')], 'manual', any(CONFLICT), false],
  ['she reads aloud no punct', 'spx', [M('why spacex um so I have always loved rockets and')], 'auto-me', { spx: 'Why SpaceX?' }, true],
  ['laptop speakers: q in ME', 'any', [M('So tell me about a time you worked on a team.')], 'manual', TEAM, false],
  ['her answer last, q before', 'any', [T('What is your greatest weakness?'), M('Um so I would say my greatest weakness is')], 'manual', WEAK, true],
  ['her answer stmt last', 'any', [T('Tell me about a project you are most proud of.'), M('Yeah so HyperXite. We built a levitation pod.')], 'manual', any('Tell me about a project you are most proud of.'), false],
  ['her answer what I did', 'any', [T('Tell me about a time you worked with a team.'), M('Yeah. What I did on HyperXite was lead the magnet team.')], 'manual', TEAM, false],
  ['two interviewers', 'any', [T('Yeah I agree with Mark on that.'), T('And so what is your greatest weakness?')], 'auto', WEAK, true],
  ['second interviewer statement after q', 'any', [T('Tell me about a time you worked with a team.'), T('Oh and sorry, I am Priya, I lead the GNC group.')], 'manual', TEAM, false],
  ['know about co', 'asp', [T('What do you know about ASP?')], 'manual', { asp: null /* only her words from a call exist */ }, true],
  ['fit role', 'any', [T('Why would you be a good fit for this role?')], 'manual', { asp: 'What makes you a good fit for this role?', spx: 'Why SpaceX?' }, true],
];

// How a call is set up. pick: the interview chosen at Start call ('' = Just practice, any bank).
const STATES = [
  { name: 'ASP real interview', pick: 'asp', kind: 'real' },
  { name: 'ASP practice', pick: 'asp', kind: 'practice' },
  { name: 'SpaceX real interview', pick: 'spx', kind: 'real' },
  { name: 'Just practice, any bank', pick: '', kind: 'practice' },
];

function build(src = path.join(__dirname, '..', 'src')) {
  const { Interviews } = require(path.join(src, 'main', 'interviews'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-audit-'));
  const mk = (id, b) => ({ id, company: b.company, stage: 'recruiter', status: 'active', questions: b.list.map((x, i) => ({ id: `${id}-q${i}`, text: x.text, type: 'general', attempts: [],
    answer: x.kept ? { approved: true, cues: ['cue'], full: `[${b.name} kept] ${x.text}` } : null,
    ...(x.draft ? { draft: { cues: ['c'], full: `[${b.name} draft] ${x.text}` } } : {}),
    ...(x.fromCall ? { draft: { cues: ['c'], full: 'from call', model: 'What you said in the call', fromCall: true } } : {}) })) });
  fs.writeFileSync(path.join(dir, 'interviews.json'), JSON.stringify({ interviews: [mk('spx', BANKS.spx), mk('asp', BANKS.asp)], stories: [], drills: {}, activeInterview: 'spx' }));
  const ivs = new Interviews(dir);
  if (ivs.setFacts) ivs.setFacts('I am an electrical engineering student at UCI. On HyperXite I designed the Halbach array levitation magnets in Ansys Maxwell.');
  return ivs;
}

function choose(ivs, st) {
  if (ivs.choose) { ivs.choose(st.pick, st.kind); ivs.beginCall(); return; }
  ivs.setLive(st.pick); // 0.8.8: "This call is happening now" picked the bank too
}

function run(src = path.join(__dirname, '..', 'src')) {
  const { findPrepared } = require(path.join(src, 'main', 'prepared'));
  const rows = [];
  for (const st of STATES) {
    const ivs = build(src); choose(ivs, st);
    for (const [label, ctx, turns, source, ideal, companyQ] of CASES) {
      if (ctx === 'skip') continue;
      // Which answers are right: for a picked interview, that company's ideal; with no pick, either company's
      // (only the named company's when the question names one).
      let cos = st.pick ? [st.pick] : Object.keys(ideal);
      if (st.pick && ctx !== 'any' && ctx !== st.pick) continue; // a question only this other company would ask
      if (!st.pick && ctx !== 'any') cos = [ctx];
      if (!cos.every((c) => c in ideal)) continue;
      const ok = new Set(); for (const c of cos) for (const x of [].concat(ideal[c])) ok.add(x);
      const tr = turns.map(([speaker, text]) => ({ speaker, text }));
      const f = findPrepared({ turns: tr, source, match: (t) => ivs.matchAnswer(t) });
      const got = f ? f.prepared.question.text : null;
      const gotIv = f ? f.prepared.ivId : '';
      let verdict = ok.has(got) ? 'OK' : got === null ? 'MISS' : 'WRONG';
      // The same question has a KEPT answer in this interview's bank: that one must be shown
      // (her kept answer in another bank beats this interview's AI draft).
      if (verdict === 'OK' && got && st.pick && gotIv !== st.pick && BANKS[st.pick].list.some((x) => x.text === got && x.kept)) verdict = 'WRONG BANK';
      if (verdict === 'OK' && got && f.prepared.kind === 'draft' && Object.values(BANKS).some((b) => b.list.some((x) => x.text === got && x.kept)) && !companyQ) verdict = 'WRONG BANK'; // a kept answer existed
      const crossCompany = Boolean(companyQ && f && st.pick && gotIv !== st.pick);
      if (crossCompany) verdict = 'CROSS COMPANY';
      rows.push({ state: st.name, picked: Boolean(st.pick), label, got: f ? `${f.prepared.company}: ${got} (${f.prepared.kind})` : 'none', want: [...ok].join(' | ') || 'none', verdict, crossCompany });
    }
  }
  const sum = (list) => ({ n: list.length, bad: list.filter((r) => r.verdict !== 'OK').length, cross: list.filter((r) => r.crossCompany).length });
  const byState = {}; for (const st of STATES) byState[st.name] = sum(rows.filter((r) => r.state === st.name));
  return { rows, picked: sum(rows.filter((r) => r.picked)), all: sum(rows), byState };
}

module.exports = { run, build, choose, CASES, STATES, BANKS };

if (require.main === module) {
  const src = process.argv[2] ? path.resolve(process.argv[2]) : undefined;
  const r = run(src);
  for (const x of r.rows) console.log([x.state, x.label, x.verdict, x.got, `want: ${x.want}`].join(' | '));
  const pct = (s) => `${s.bad}/${s.n} wrong or missing (${Math.round((s.bad / s.n) * 100)}%), ${s.cross} cross-company`;
  console.log('\nBY STATE'); for (const [k, v] of Object.entries(r.byState)) console.log(`  ${k}: ${pct(v)}`);
  console.log(`PICKED INTERVIEW: ${pct(r.picked)}`); console.log(`ALL: ${pct(r.all)}`);
}

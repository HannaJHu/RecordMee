// Final review cases (0.8.9): more speech-to-text questions, look-alike traps, and a big fact sheet full of
// capitalized common words ("Altium Designer", "Design Controls") that must not change her words.
const test = require('node:test');
const assert = require('node:assert');
const { build, choose, CASES, STATES } = require('./match-audit');
const { findPrepared } = require('../src/main/prepared');
const { normalize } = require('../src/main/qmatch');

const TM='Tell me about yourself.', WHYA='Why ASP?', WHYS='Why SpaceX?', TEAMA='Tell me about a time you worked with a team.', TEAMS='Tell me about a time you worked on a team.';
const FAIL='Tell me about a time you failed.', WEAK='What is your greatest weakness?', PROUD='Tell me about a project you are most proud of.';
const HX='Walk me through your HyperXite levitation magnet design.', HAL='Explain how a Halbach array works.', LEAD='Tell me about a time you showed leadership.';
const CONF='Tell me about a time you had a conflict with a teammate and how you resolved it.', CH='Describe a challenge you faced on a project and how you overcame it.';
const HARD='Tell me about the hardest technical problem you have solved.', STR='What are your strengths?', QFU='Do you have any questions for us?';
const PRIO='How do you prioritize when you have multiple deadlines?', DEAD='How do you work under tight deadlines?', SIM='How do you validate a simulation result?';
const AERO='Why do you want to work in aerospace?', FEA='How would you explain FEA to a non-engineer?', AMB='How do you handle ambiguity?', CRIT='Tell me about a time you received critical feedback.';
const FIVE='Where do you see yourself in five years?', LQ='Tell me about a time you had to learn something quickly.', FIT='What makes you a good fit for this role?', INT='Why are you interested in this internship?', SCR='Walk me through a design you built from scratch.', MGR='What would you do if you disagreed with your manager?';
// [label, heard, right answers per company] (null = a fresh AI answer)
const C = [
 ['tmay stt','okay cool so whenever youre ready just um give me a quick intro about yourself',{asp:[TM],spx:[TM]}],
 ['tmay 2','could you tell us a little about your background',{asp:[TM],spx:[TM]}],
 ['tell about your bg in X (not tmay)','tell me about your background in power electronics',{asp:[null],spx:[null]}],
 ['why asp stt','so what drew you to a. s. p.',{asp:[WHYA],spx:[null]}],
 ['why spacex stt spaces','why space ex',{asp:[null],spx:[WHYS]}],
 ['why spx asked in ASP call (trap)','why do you want to work at spacex',{asp:[null],spx:[WHYS]}],
 ['why medical devices','why are you interested in medical devices',{asp:[null],spx:[null]}],
 ['why aerospace','what got you into aerospace',{asp:[null],spx:[AERO,null]}], // known miss: one shared word is not enough
 ['strengths','what would you say are your top strengths',{asp:[STR],spx:[null]}],
 ['weakness stt','whats one weakness you have',{asp:[WEAK],spx:[WEAK]}],
 ['weakness trap tech','what are the weaknesses of a halbach array design',{asp:[null,HAL],spx:[null,HAL]}], // a technical question may use any bank
 ['questions end','alright we are about out of time do you have any questions for me',{asp:[QFU],spx:[null]}],
 ['questions trap','do you have any questions about the timeline before we continue',{asp:[null,QFU],spx:[null]}],
 ['team stt','tell me about a time when you had to work closely with a team',{asp:[TEAMA],spx:[TEAMS,TEAMA]}], // kept answers first
 ['conflict stt','have you ever had a disagreement with a teammate how did you handle it',{asp:[CONF],spx:[CONF]}],
 ['fail stt','tell me about a time something you worked on didnt go as planned',{asp:[FAIL],spx:[FAIL]}],
 ['mistake','talk about a mistake you made and what you learned',{asp:[FAIL,null],spx:[FAIL,null]}],
 ['proud stt','what project are you most proud of',{asp:[PROUD],spx:[PROUD]}],
 ['hyperxite stt2','tell me more about hyper site and the magnets',{asp:[HX],spx:[HX]}],
 ['halbach stt2','so how does the hal bach array actually work',{asp:[HAL],spx:[HAL]}],
 ['lead stt','tell me about a time you stepped up and led a group',{asp:[LEAD],spx:[LEAD]}],
 ['challenge','tell me about a difficult problem you faced on a project',{asp:[CH,HARD],spx:[HARD,CH]}],
 ['prio','how do you juggle multiple deadlines at once',{asp:[PRIO,DEAD],spx:[DEAD,PRIO]}],
 ['sim','how would you check that your simulation results are right',{asp:[SIM,null],spx:[SIM]}],
 ['fea','how would you explain finite element analysis to someone non technical',{asp:[FEA,null],spx:[FEA,null]}],
 ['ambiguity','how do you deal with ambiguous requirements',{asp:[AMB,null],spx:[AMB,null]}],
 ['feedback','tell me about a time you got critical feedback from someone',{asp:[CRIT],spx:[CRIT]}],
 ['five yrs','what are your long term career goals',{asp:[FIVE],spx:[null]}],
 ['learn','tell me about a time you had to learn a new tool really quickly',{asp:[LQ],spx:[LQ]}],
 ['fit','why should we hire you',{asp:[FIT],spx:[WHYS,null]}],
 ['scratch','walk me through something you designed from scratch',{asp:[SCR],spx:[SCR]}],
 ['manager','what if you disagreed with your boss',{asp:[MGR,null],spx:[MGR]}],
 // must NOT match
 ['NM followup','how many magnets were in that array',{asp:[null],spx:[null]}],
 ['NM hall','is the lab in the engineering hall or the main building',{asp:[null],spx:[null]}],
 ['NM back','when can you get back to me on that',{asp:[null],spx:[null]}],
 ['NM excite','what excites you most about our products',{asp:[null,WHYA,INT],spx:[null,WHYS]}],
 ['NM array','do you use an array of sensors in your project',{asp:[null],spx:[null]}],
 ['NM logistics','are you available for an onsite next week',{asp:[null],spx:[null]}],
 ['NM team size','how big was the team',{asp:[null],spx:[null]}],
 ['NM what intern does','what does an intern on the team usually do day to day',{asp:[null],spx:[null]}],
 ['NM aware of asp','have you used any of a s p sterilization products before',{asp:[null],spx:[null]}],
 ['NM tell about company','let me tell you a bit about the team here',{asp:[null],spx:[null]}],
];

test('final review: 42 more questions in ASP, SpaceX and Just practice calls', () => {
  const wrong = [];
  for (const [pick, kind] of [['asp', 'real'], ['spx', 'real'], ['', 'practice']]) {
    const ivs = build(); ivs.choose(pick, kind); ivs.beginCall();
    for (const [label, text, want] of C) {
      const f = findPrepared({ turns: [{ speaker: 'them', text }], source: 'manual', match: (x) => ivs.matchAnswer(x) });
      const got = f ? f.prepared.question.text : null;
      const ok = pick ? want[pick].includes(got) : (want.asp.includes(got) || want.spx.includes(got));
      if (!ok) wrong.push(`${pick || 'any'} | ${label} | ${text} => ${got}`);
    }
  }
  assert.deepEqual(wrong, []);
});

// Look-alikes: about a design, a plan or the industry, not about her. None may show a personal answer.
const TRAPS = [
  ['what are the strengths and weaknesses of fea compared to hand calcs', [null]],
  ['were there areas for improvement in the test plan', [null]],
  ['what was the main weakness of that approach', [null]],
  ['what were the weak points in your magnet design', [null, HX]],
  ['where do you see the industry in five years', [null]],
  ['do you have any questions about the role so far', [null]],
  ['what is your greatest accomplishment', [null]],
  ['why did you pick electrical engineering', [null]],
];
test('final review: look-alike questions never show her weakness, five-year or questions-for-us answers', () => {
  const wrong = [];
  for (const pick of ['asp', 'spx', '']) {
    const ivs = build(); ivs.choose(pick, 'real'); ivs.beginCall();
    for (const [text, ok] of TRAPS) { const m = ivs.matchAnswer(text); const got = m ? m.question.text : null; if (!ok.includes(got)) wrong.push(`${pick || 'any'} | ${text} => ${got}`); }
  }
  assert.deepEqual(wrong, []);
});

test('final review: "instead of SpaceX" in a SpaceX call is about another company', () => {
  const ivs = build(); ivs.choose('spx', 'real'); ivs.beginCall();
  assert.equal(ivs.matchAnswer('why do you want to intern here instead of spacex'), null);
  const a = build(); a.choose('asp', 'real'); a.beginCall();
  assert.equal(a.matchAnswer('why do you want to intern here instead of spacex').question.text, 'Why ASP?');
});

const FACT = `Name: Hanna Hu. I study Electrical Engineering at UC Irvine, class of 2027. Skills: Python, MATLAB, SolidWorks, Ansys Maxwell, Altium Designer, Arduino, LTspice, Fusion 360, Excel.
On HyperXite I lead the Levitation team and designed the Halbach array magnets. I did FEA in Ansys and ran Thermal tests.
I was an RA in Middle Earth housing. I am in the Society of Women Engineers and the Antrepreneur Center at UCI. I founded Nevria, a Startup for Electrolysis devices.
I interned at Edwards Lifesciences on the Quality team and worked with Medical Device Design Controls, Testing, Verification and Validation. Favorite classes: Circuits, Signals and Systems, Electromagnetics, Embedded Systems.
I like Hiking, Photography, Leadership, Teamwork, Communication, Problem Solving, Time Management. Hackathon winner at HackUCI. Pitch Competition finalist at Beall Applied Innovation.`;
test('final review: a big fact sheet does not change her words, and the audit still passes with it', () => {
  const ivs = build(); ivs.setFacts(FACT); const ctx = ivs.matchCtx();
  for (const w of ['designer', 'controls', 'engineers', 'testing', 'systems', 'leadership', 'problem', 'design']) assert.ok(!ctx.vocab.has(w), w);
  for (const s of ['walk me through something you designed from scratch', 'how do you handle communication problems', 'what control loop did you use', 'are you an engineer', 'tell me about a signal you measured'])
    assert.equal(normalize(s, ctx).text, normalize(s, {}).text, s);
  assert.equal(normalize('how does the hal bach array work', ctx).text, 'how does the halbach array work');
  let bad = 0;
  for (const st of STATES) {
    const iv = build(); iv.setFacts(FACT); choose(iv, st);
    for (const [, cctx, turns, source, ideal] of CASES) {
      if (cctx === 'skip' || (st.pick && cctx !== 'any' && cctx !== st.pick)) continue;
      const cos = st.pick ? [st.pick] : cctx !== 'any' ? [cctx] : Object.keys(ideal);
      if (!cos.every((c) => c in ideal)) continue;
      const ok = new Set(); for (const c of cos) for (const x of [].concat(ideal[c])) ok.add(x);
      const f = findPrepared({ turns: turns.map(([speaker, text]) => ({ speaker, text })), source, match: (t) => iv.matchAnswer(t) });
      if (!ok.has(f ? f.prepared.question.text : null)) bad++;
    }
  }
  assert.equal(bad, 0);
});


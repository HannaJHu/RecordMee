const test = require('node:test');
const assert = require('node:assert');
const { isQuestion } = require('../src/main/question');
const { WordCounter } = require('../src/main/words');
const { Turns, similar } = require('../src/main/turns');

test('question detection', () => {
  assert.equal(isQuestion('What is the price of your device?'), 'yes');
  assert.equal(isQuestion('Okay great. How long does shipping take'), 'yes');
  assert.equal(isQuestion('Tell me about a time you led a team.'), 'yes');
  assert.equal(isQuestion('Great, thanks. So tell me about yourself.'), 'yes');
  assert.equal(isQuestion("I was wondering, I'm curious about your project, the motor one."), 'maybe');
  assert.equal(isQuestion('That sounds good to me.'), 'no');
  assert.equal(isQuestion('Okay'), 'no');
});

test('filler and repeated words', () => {
  const c = new WordCounter(['um', 'like', 'you know']);
  c.add('Um, so the device is, like, really light. You know, like super light. Um light light.');
  const s = c.snapshot();
  assert.equal(s.filler.um, 2);
  assert.equal(s.filler.like, 2);
  assert.equal(s.filler['you know'], 1);
  assert.deepEqual(s.repeated[0], ['light', 4]);
});

test('turns join segments and drop echo', () => {
  const got = [];
  const t = new Turns((turn) => got.push(turn));
  t.segment({ speaker: 'them', text: 'What is the price', isFinal: true });
  t.segment({ speaker: 'them', text: 'of your device?', isFinal: true, endOfTurn: true });
  assert.equal(got[0].text, 'What is the price of your device?');
  // Mic hears the speaker playing the same words: dropped.
  assert.deepEqual(t.segment({ speaker: 'me', text: 'what is the price of your device', isFinal: true }), { echo: true });
  t.segment({ speaker: 'me', text: 'It costs 299 dollars.', isFinal: true, endOfTurn: true });
  assert.equal(got[1].speaker, 'me');
  assert.match(t.recent(), /THEM: What is the price/);
  assert.ok(similar('a b c', 'x y z') === 0);
});

test('tap before the pause still includes the question, without repeating it later', () => {
  const got = [];
  const t = new Turns((turn) => got.push(turn));
  t.segment({ speaker: 'them', text: 'What was the hardest part of your test stand', interim: true });
  assert.match(t.recent(), /THEM: What was the hardest part of your test stand/);
  const turn = t.flush('them');
  assert.equal(turn.text, 'What was the hardest part of your test stand');
  // The engine sends the final version a moment later. It must not become a second turn.
  assert.deepEqual(t.segment({ speaker: 'them', text: 'What was the hardest part of your test stand?', isFinal: true, endOfTurn: true }), { dup: true });
  assert.equal(got.length, 1);
});

test('0.8.9: echo lines are dropped even when a few words were heard differently; her answer that reuses their words is kept', () => {
  const { Turns, echoShare } = require('../src/main/turns');
  const t = new Turns(() => {});
  t.segment({ speaker: 'them', text: 'Can you walk me through the HyperXite levitation magnets you designed last year?', isFinal: true, endOfTurn: true });
  // The mic heard their words through the laptop speakers, a little differently
  assert.deepEqual(t.segment({ speaker: 'me', text: 'can you walk me through the hyper excite levitation magnet you design last year', isFinal: true }), { echo: true });
  assert.deepEqual(t.segment({ speaker: 'me', text: 'walk me through the levitation magnets you designed', isFinal: true }), { echo: true });
  // Her own answer, using some of their words, is kept
  assert.deepEqual(t.segment({ speaker: 'me', text: 'Sure, so the levitation magnets were a Halbach array I designed in Ansys.', isFinal: true }), {});
  t.segment({ speaker: 'them', text: 'What is your greatest weakness?', isFinal: true, endOfTurn: true });
  assert.deepEqual(t.segment({ speaker: 'me', text: 'My greatest weakness is that I over prepare.', isFinal: true }), {});
  assert.ok(echoShare('my greatest weakness is', 'what is your greatest weakness') < 0.75);
  // Short lines are never dropped by their words alone
  t.segment({ speaker: 'them', text: 'Would you be interested in that?', isFinal: true, endOfTurn: true });
  assert.deepEqual(t.segment({ speaker: 'me', text: 'interested in that', isFinal: true }), {});
});

test('0.8.9: with headphones (laptop speakers off) her lines are never dropped as echo', () => {
  const { Turns } = require('../src/main/turns');
  const t = new Turns(() => {}, { textEcho: false });
  t.segment({ speaker: 'them', text: 'Tell me about a time you worked on a team project.', isFinal: true, endOfTurn: true });
  assert.deepEqual(t.segment({ speaker: 'me', text: 'Okay a time I worked on a team project', isFinal: true }), {});
  t.segment({ speaker: 'them', text: 'What would you say is your biggest weakness?', isFinal: true, endOfTurn: true });
  assert.deepEqual(t.segment({ speaker: 'me', text: 'What would I say is my biggest weakness? Hmm.', isFinal: true }), {});
});

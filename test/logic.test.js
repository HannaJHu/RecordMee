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

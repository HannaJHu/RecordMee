const test = require('node:test');
const assert = require('node:assert');
const { uncheckedNumbers, fallbackLine, keyTermsFrom, systemBlocks, friendlyError } = require('../src/main/claude');

const FACTS = `Projects
- HyperXite pod: built the test stand. Cut thrust error from 8% to 1.5%. Ran 42 hot fires. Budget $1,200.
Key terms: HyperXite, Halbach array, Maxwell, Ansys, PID loop`;

test('number guard flags only numbers missing from her sources', () => {
  const ans = 'I cut the error from 8% to 1.5% over 42 hot fires, and it saved about 30% on cost. We had two reasons.';
  assert.deepEqual(uncheckedNumbers(ans, FACTS), ['30%']);
  assert.deepEqual(uncheckedNumbers('The budget was $1,200.', FACTS), []);
});

test('offline backup finds the best fact-sheet line', () => {
  assert.match(fallbackLine('How many hot fires did your test stand run?', FACTS), /42 hot fires/);
  assert.equal(fallbackLine('xyz', FACTS), '');
});

test('reads key terms for the speech-to-text engine', () => {
  assert.deepEqual(keyTermsFrom(FACTS), ['HyperXite', 'Halbach array', 'Maxwell', 'Ansys', 'PID loop']);
});

test('prompt has her facts, voice samples and the number rule, and is cached', () => {
  const [b] = systemBlocks({ mode: 'interview-practice', factSheet: FACTS, voiceSamples: [{ q: 'Tell me about yourself', a: 'So I am a mechanical engineering student.' }] });
  assert.equal(b.cache_control.type, 'ephemeral');
  assert.match(b.text, /42 hot fires/);
  assert.match(b.text, /So I am a mechanical engineering student/);
  assert.match(b.text, /\[check\]/);
  assert.doesNotMatch(b.text, /40 words/);
});

test('plain error messages', () => {
  assert.match(friendlyError(new Error('Your credit balance is too low')), /Out of Claude credit/);
});

test('key errors name the right AI', () => {
  assert.match(friendlyError(new Error('Gemini error 400: API key not valid. Please pass a valid API key.')), /Your Gemini key was rejected/);
  assert.match(friendlyError(new Error('OpenAI error 401: Incorrect API key provided')), /Your ChatGPT \(OpenAI\) key was rejected/);
  assert.match(friendlyError(new Error('401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}')), /Your Claude key was rejected/);
  assert.match(friendlyError(new Error('OpenAI error 429: You exceeded your current quota')), /Out of ChatGPT \(OpenAI\) credit/);
});

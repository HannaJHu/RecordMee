// Add-ons: the cue card and Shorter tasks the live AI gets.
const test = require('node:test');
const assert = require('node:assert');
const claude = require('../src/main/claude');

test('cue card task asks for 3 short points on one line', () => {
  assert.match(claude.POINTS_TASK, /3 key points/);
  assert.match(claude.POINTS_TASK, /one line/);
});

test('shorter task carries the last answer and asks for 2 or 3 sentences', () => {
  const t = claude.shorterTask('I built the magnet model for HyperXite and it matched within 2.3%.');
  assert.match(t, /HyperXite/);
  assert.match(t, /2 or 3 spoken sentences/);
});

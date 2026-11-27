const test = require('node:test');
const assert = require('node:assert');
const { Follower } = require('../src/renderer/follow');

const SCRIPT = 'It costs $299, and that includes free shipping and a two-year warranty. Most customers set it up in under ten minutes.';

test('follows along word by word', () => {
  const f = new Follower(SCRIPT);
  assert.equal(f.update('it costs'), 2);
  assert.equal(f.update('it costs 299 and that includes'), 6);
  assert.equal(f.update('it costs 299 and that includes free shipping'), 8);
});

test('handles misheard and skipped words', () => {
  const f = new Follower(SCRIPT);
  f.update('it costs 299 and that includes');
  // "shiping" misheard, "and a" skipped
  assert.equal(f.update('includes free shiping two-year warranty'), 12);
});

test('ad-libs do not move it', () => {
  const f = new Follower(SCRIPT);
  f.update('it costs 299');
  const before = f.pos;
  assert.equal(f.update('um so yeah honestly'), before);
});

test('jumps ahead when you skip a sentence', () => {
  const f = new Follower(SCRIPT);
  f.update('it costs');
  assert.equal(f.update('most customers set it up'), 17);
});

test('never runs past the end', () => {
  const f = new Follower('short answer here');
  assert.equal(f.update('short answer here'), 3);
  assert.equal(f.update('short answer here and more words'), 3);
});

test('re-anchors when you go back to an earlier sentence', () => {
  const f = new Follower(SCRIPT);
  f.update('it costs 299 and that includes free shipping and a two-year warranty most customers set it up');
  assert.equal(f.pos, 17);
  assert.equal(f.update('sorry let me repeat that includes free shipping'), 8);
});

test('click to snap', () => {
  const f = new Follower(SCRIPT);
  assert.equal(f.jump(5), 5);
  assert.equal(f.update('includes free shipping'), 8);
});

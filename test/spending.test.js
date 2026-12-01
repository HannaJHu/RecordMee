const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const spending = require('../src/main/spending');

test('money tracker adds up by AI, month and day, and survives a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-spend-'));
  spending.init(dir);
  spending.record('claude', 0.02); spending.record('claude', 0.01); spending.record('deepgram', 0.005);
  spending.record('groq', 0); spending.record('gemini', NaN); // free or broken numbers add nothing
  let s = spending.summary();
  assert.ok(Math.abs(s.total - 0.035) < 1e-9); assert.ok(Math.abs(s.today - 0.035) < 1e-9); assert.ok(Math.abs(s.month - 0.035) < 1e-9);
  assert.deepEqual(Object.keys(s.byAi).sort(), ['claude', 'deepgram']);
  spending.flush(); spending.init(dir); s = spending.summary();
  assert.ok(Math.abs(s.total - 0.035) < 1e-9);
});

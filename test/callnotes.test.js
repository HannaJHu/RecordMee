const test = require('node:test');
const assert = require('node:assert');
const { summaryLine, autoTitle, turns } = require('../src/main/callnotes');
const { mdLite } = require('../src/renderer/mdlite');

const REPORT = `**After-Call Report**

**Summary**
You talked about yourself, then started answering the lab-on-a-chip question. The call got messy early on.

**Questions they asked**
1. Can you tell me about yourself? (answered)
2. Why do you want to work here? (not answered)`;

test('a call gets a name and a one-line summary from its report', () => {
  assert.equal(summaryLine(REPORT), 'You talked about yourself, then started answering the lab-on-a-chip question.');
  assert.equal(autoTitle({ report: REPORT }), 'Can you tell me about yourself?');
  assert.equal(autoTitle({ report: REPORT, title: 'ASP mock call' }), 'ASP mock call'); // your own name wins
  assert.equal(autoTitle({ transcript: 'ME: hi\nTHEM: So why ASP? Tell me.' }), 'So why ASP?');
  assert.equal(autoTitle({ mode: 'interview-practice' }), 'Interview call');
});

test('transcript lines become turns', () => {
  assert.deepEqual(turns('ME: hi\nTHEM: hello\nmore words'), [{ who: 'ME', text: 'hi' }, { who: 'THEM', text: 'hello more words' }]);
});

test('report markdown becomes safe HTML with bold headings and lists', () => {
  const h = mdLite(`${REPORT}\n- You said <script>x</script> **well**`);
  assert.match(h, /<h3>Summary<\/h3>/);
  assert.match(h, /<ol><li>Can you tell me about yourself\? \(answered\)<\/li>/);
  assert.match(h, /<ul><li>You said &lt;script&gt;x&lt;\/script&gt; <b>well<\/b><\/li><\/ul>/);
  assert.doesNotMatch(h, /\*\*/);
});

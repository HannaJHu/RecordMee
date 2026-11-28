const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { summary, streak } = require('../src/main/stats');

test('streak counts days in a row', () => {
  const today = new Date('2026-11-28T15:00:00Z');
  assert.equal(streak(['2026-11-28', '2026-11-27', '2026-11-25'], today), 2);
  assert.equal(streak(['2026-11-27', '2026-11-26'], today), 2); // nothing yet today still keeps the streak
  assert.equal(streak([], today), 0);
});

test('stats from practice tries and calls', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-stats-'));
  fs.writeFileSync(path.join(dir, 'c1.json'), JSON.stringify({ startedAt: '2026-11-27T20:00:00Z', mode: 'interview-practice', stats: { totalWords: 300, fillerTotal: 6, talkMs: { me: 120000 } } }));
  const interviews = { interviews: [{ company: 'SpaceX', questions: [{ text: 'Tell me about yourself.', answer: { approved: true },
    attempts: [{ at: '2026-11-28T10:00:00Z', transcript: 'um so I study mechanical engineering and I built a test stand like for my team', seconds: 6 }] }] }] };
  const s = summary({ interviews, callsDir: dir, fillerWords: ['um', 'like'], today: new Date('2026-11-28T15:00:00Z') });
  assert.equal(s.totalWords, 316);
  assert.equal(s.streak, 2);
  assert.equal(s.answersKept, 1);
  assert.equal(s.practiceTries, 1);
  assert.equal(s.recent[0].kind, 'practice');
  assert.ok(s.wpm > 100 && s.wpm < 200);
});

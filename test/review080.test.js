// Fixes from the 0.8.0 review.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { Interviews } = require('../src/main/interviews');
const { callKind } = require('../src/main/callnotes');

const fresh = () => new Interviews(fs.mkdtempSync(path.join(os.tmpdir(), 'rm-review-')));

test('pressing "Got an offer" twice keeps one round', () => {
  const ivs = fresh(); const iv = ivs.upsertInterview({ company: 'ASP', stage: 'final' });
  ivs.setOutcome(iv.id, 'offer'); ivs.setOutcome(iv.id, 'offer');
  assert.equal(ivs.get(iv.id).rounds.length, 1);
  assert.equal(ivs.get(iv.id).status, 'offer');
});

test('marking an interview done does not switch the one you are working on', () => {
  const ivs = fresh();
  const a = ivs.upsertInterview({ company: 'Tesla', stage: 'recruiter' });
  const b = ivs.upsertInterview({ company: 'ASP', stage: 'final' });
  assert.equal(ivs.data.activeInterview, b.id);
  ivs.upsertInterview({ id: a.id, status: 'done' });
  assert.equal(ivs.data.activeInterview, b.id);
  ivs.upsertInterview({ id: a.id, company: 'Tesla', role: 'Intern' }); // a real edit does switch
  assert.equal(ivs.data.activeInterview, a.id);
});

test('old calls tied to an interview count as real', () => {
  assert.equal(callKind({ ivId: 'iv1' }), 'real');
  assert.equal(callKind({}), 'practice');
  assert.equal(callKind({ ivId: 'iv1', kind: 'practice' }), 'practice');
});

test('undo takes back the last round', () => {
  const ivs = fresh(); const iv = ivs.upsertInterview({ company: 'ASP', stage: 'recruiter' });
  ivs.setOutcome(iv.id, 'next', 'final');
  assert.equal(ivs.get(iv.id).stage, 'final');
  ivs.undoOutcome(iv.id);
  assert.equal(ivs.get(iv.id).stage, 'recruiter');
  assert.equal(ivs.get(iv.id).rounds.length, 0);
  ivs.setOutcome(iv.id, 'rejected'); ivs.undoOutcome(iv.id);
  assert.equal(ivs.get(iv.id).status, 'active');
});

test('saving notes does not switch the interview you are on', () => {
  const ivs = fresh();
  const a = ivs.upsertInterview({ company: 'Tesla', stage: 'recruiter' });
  const b = ivs.upsertInterview({ company: 'ASP', stage: 'final' });
  ivs.upsertInterview({ id: a.id, notes: 'Bring up the PCB.' });
  assert.equal(ivs.data.activeInterview, b.id);
});

test('picking a Q&A bank does not mark the call as a real interview', () => {
  const ivs = fresh();
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'final' });
  const b = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' });
  ivs.setBank(a.id);
  assert.equal(ivs.liveId(), a.id); // exact answers come from ASP first
  assert.ok(!ivs.data.liveInterview || ivs.data.liveInterview === 'none'); // but the call is not "happening now"
  ivs.setLive(b.id); // "This call is happening now" also picks that bank
  assert.equal(ivs.liveId(), b.id);
  ivs.setBank(''); // All my banks
  assert.equal(ivs.liveId(), '');
  assert.equal(ivs.data.liveInterview, b.id); // the real call stays marked
});

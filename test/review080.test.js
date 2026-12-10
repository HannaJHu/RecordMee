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

test('0.8.9: one pick per call; it is the default next time but is cleared when the call ends', () => {
  const ivs = fresh();
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'final' });
  const b = ivs.upsertInterview({ company: 'SpaceX', stage: 'recruiter' });
  ivs.setBank(a.id); // the old bank picker: a practice pick
  assert.equal(ivs.liveId(), a.id); assert.equal(ivs.pick().kind, 'practice');
  ivs.setLive(b.id); // "This call is happening now": a real interview
  assert.deepEqual(ivs.pick(), { ivId: b.id, kind: 'real' });
  assert.deepEqual(ivs.beginCall(), { ivId: b.id, kind: 'real' });
  ivs.choose(a.id, 'practice'); // switched during the call
  assert.equal(ivs.bankId(), a.id);
  assert.deepEqual(ivs.endCall(), { ivId: a.id, kind: 'practice' }); // the call is saved with the last pick
  assert.equal(ivs.inCall, false); assert.equal(ivs.callPick, null); // nothing lingers
  assert.deepEqual(ivs.data.lastCallPick, { ivId: a.id, kind: 'practice' }); // only the default for next time
  ivs.choose('', 'real'); // Just practice, any bank
  assert.deepEqual(ivs.pick(), { ivId: '', kind: 'practice' }); assert.equal(ivs.liveId(), '');
});

test('0.8.9: an old live interview becomes the default pick, and the old fields are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-mig-'));
  fs.writeFileSync(path.join(dir, 'interviews.json'), JSON.stringify({ interviews: [{ id: 'asp', company: 'ASP', stage: 'final', questions: [] }], stories: [], liveInterview: 'asp', bankInterview: 'asp', activeInterview: 'asp' }));
  const ivs = new Interviews(dir);
  assert.deepEqual(ivs.data.lastCallPick, { ivId: 'asp', kind: 'real' });
  assert.equal(ivs.data.liveInterview, 'asp'); assert.equal(ivs.data.bankInterview, 'asp');
  ivs.beginCall(); assert.equal(ivs.bankId(), 'asp'); ivs.endCall();
  ivs.save(); const again = JSON.parse(fs.readFileSync(path.join(dir, 'interviews.json'), 'utf8'));
  assert.equal(again.liveInterview, 'asp'); assert.deepEqual(again.lastCallPick, { ivId: 'asp', kind: 'real' });
});

test('0.8.9: deleting the picked interview clears the pick', () => {
  const ivs = fresh();
  const a = ivs.upsertInterview({ company: 'ASP', stage: 'final' });
  ivs.choose(a.id, 'real'); ivs.beginCall();
  ivs.deleteInterview(a.id);
  assert.deepEqual(ivs.pick(), { ivId: '', kind: 'practice' }); assert.equal(ivs.data.lastCallPick, null);
  ivs.endCall();
});

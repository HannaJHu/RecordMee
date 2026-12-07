// 0.8.7: the library search moved to its own helper process, with a saved index; live searches never wait long;
// a tap right after "Tell me" waits for the rest of the question.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const L = require('../src/main/libindex');
const { Library } = require('../src/main/library');
const { Turns, waitForWords } = require('../src/main/turns');

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
function libData(n = 40) {
  const chats = [];
  for (let i = 0; i < n; i++) chats.push({ uuid: `c${i}`, name: `Chat ${i}`, date: '2026-10-01', text: `ME: question number ${i} about the weather and lunch.\n\nCLAUDE: answer ${i} about the weather.` });
  chats[7].text += '\n\nME: My levitation magnet test cut drag by 23 percent at the hyperloop competition.';
  return { chats, notes: [{ id: 'memory-main', source: 'claude-export', title: 'Claude memory about me', text: 'Hanna studies electrical engineering at UCI.' }], folders: [], packs: [], activePack: '' };
}

test('index: same pieces give the same fingerprint; saved index loads back and finds the same piece', () => {
  const dir = tmp('rm-idx-');
  const p = L.piecesOf(L.docsForPack(libData()));
  assert.equal(p.key, L.piecesOf(L.docsForPack(libData())).key);
  const ms = L.buildIndex(p);
  const file = path.join(dir, 'library-index.json');
  L.saveIndex(file, p, ms);
  assert.ok(!fs.existsSync(`${file}.tmp`));
  const back = L.loadIndex(file, p);
  assert.ok(back);
  const hits = L.searchIndex(back, p, 'What was your levitation magnet result?');
  assert.match(hits[0].text, /23 percent/);
  assert.equal(hits[0].title, 'Claude chat: Chat 7');
  // The library changed: the saved index no longer fits and is not used.
  const changed = libData(); changed.chats[3].text += ' new words';
  assert.equal(L.loadIndex(file, L.piecesOf(L.docsForPack(changed))), null);
  // Another pack: a different fingerprint too.
  const packed = { ...libData(), packs: [{ id: 'p', items: ['chat:c7'] }], activePack: 'p' };
  assert.notEqual(L.piecesOf(L.docsForPack(packed)).key, p.key);
  assert.equal(L.loadIndex(path.join(dir, 'missing.json'), p), null);
});

test('search keeps only useful words: no filler, rare words first, at most 10', () => {
  const p = L.piecesOf(L.docsForPack(libData(400)));
  const ms = L.buildIndex(p);
  assert.deepEqual(L.queryTerms(ms, 'Tell me about yourself'), []); // only filler: no library search
  assert.deepEqual(L.searchIndex(ms, p, 'Tell me'), []);
  const t = L.queryTerms(ms, 'So um tell me about the levitation magnet and the weather weather');
  assert.ok(t.includes('levitation') && t.includes('magnet'));
  assert.ok(!t.includes('tell') && !t.includes('the'));
  assert.ok(!t.includes('weather')); // in every piece: says nothing, and would only slow the search down
  assert.ok(L.queryTerms(ms, Array.from({ length: 40 }, (_, i) => `word${i}x`).join(' ')).length <= 10);
});

test('Library without a helper (tests) still searches in this process; the library file is read only when needed', async () => {
  const dir = tmp('rm-lib087-');
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(libData()));
  const lib = new Library(dir);
  assert.equal(lib._data, null); // nothing read at start
  const hits = await lib.searchAsync('levitation magnet hyperloop');
  assert.match(hits[0].text, /23 percent/);
  assert.equal(lib.catalog().chats.length, 40);
});

// A fake utilityProcess that runs library-host.js in this process (process.parentPort is faked).
function fakeHelper({ silent = false } = {}) {
  const toMain = new EventEmitter(); const toHost = new EventEmitter();
  const child = Object.assign(toMain, { postMessage: (m) => { if (!silent) setImmediate(() => toHost.emit('message', { data: m })); }, kill() {} });
  const before = process.parentPort;
  process.parentPort = { on: (ev, fn) => toHost.on(ev, fn), postMessage: (m) => setImmediate(() => toMain.emit('message', m)) };
  if (!silent) {
    delete require.cache[require.resolve('../src/main/library-host')];
    require('../src/main/library-host');
  }
  process.parentPort = before;
  return child;
}
const until = async (fn, ms = 10000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

test('helper: builds once, then loads the saved index at the next start; searches and the catalog come from it', async () => {
  const dir = tmp('rm-host-');
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(libData()));
  const logs = [];
  const lib = new Library(dir);
  lib.startHelper({ fork: () => fakeHelper(), log: (e, d) => logs.push([e, d]), quietMs: 200 });
  assert.deepEqual(await lib.searchAsync('levitation'), []); // not ready yet: no notes, no waiting
  await until(() => lib.ready);
  assert.ok(logs.some(([e, d]) => e === 'library.ready' && d.source === 'build' && d.pieces > 0));
  const hits = await lib.searchAsync('levitation magnet', {}, { live: true });
  assert.match(hits[0].text, /23 percent/);
  assert.ok(logs.some(([e, d]) => e === 'library.search' && d.hits === hits.length && !('query' in d)));
  assert.equal((await lib.catalogAsync()).chats.length, 40);
  assert.equal(lib._data, null); // the main process never read the big file
  await until(() => fs.existsSync(path.join(dir, 'library-index.json')), 30000);

  // Next start: the saved index is loaded, not built.
  const logs2 = [];
  const lib2 = new Library(dir);
  lib2.startHelper({ fork: () => fakeHelper(), log: (e, d) => logs2.push([e, d]), quietMs: 200 });
  await until(() => lib2.ready);
  assert.ok(logs2.some(([e, d]) => e === 'library.ready' && d.source === 'disk'));
  // A change (new pack) is picked up in the background.
  lib2.savePack({ id: 'p1', name: 'One', items: ['chat:c1'] }); lib2.setActive('p1');
  await until(() => logs2.filter(([e]) => e === 'library.ready').length >= 2);
  assert.deepEqual(await lib2.searchAsync('levitation magnet'), []);
});

test('a slow or silent helper never makes a live search wait longer than its time limit', async () => {
  const dir = tmp('rm-slow-');
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(libData()));
  const lib = new Library(dir);
  lib.startHelper({ fork: () => fakeHelper({ silent: true }), log: () => {} });
  const t0 = Date.now();
  assert.deepEqual(await lib.searchAsync('levitation', {}, { timeoutMs: 150 }), []);
  const took = Date.now() - t0;
  assert.ok(took >= 140 && took < 600, `took ${took} ms`);
});

test('helper cannot start: a small library is searched here, a big one is not (no freeze)', async () => {
  const dir = tmp('rm-broken-');
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(libData()));
  const lib = new Library(dir);
  lib.startHelper({ fork: () => { throw new Error('no helper'); }, log: () => {} });
  assert.equal(lib.helperBroken, true);
  assert.match((await lib.searchAsync('levitation magnet'))[0].text, /23 percent/);
  const big = libData(); big.chats[0].text = 'x'.repeat(L.CHUNK * 6000);
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(big));
  const lib2 = new Library(dir);
  lib2.startHelper({ fork: () => { throw new Error('no helper'); }, log: () => {} });
  assert.deepEqual(await lib2.searchAsync('levitation magnet'), []);
  assert.equal(lib2.local, null); // never built in this process
});

test('a tap right after "Tell me" waits for the rest of the question (1.2 s at most)', async () => {
  const t = new Turns(() => {});
  t.segment({ speaker: 'them', text: 'Tell me', interim: true });
  assert.equal(t.shortSpeaker(), 'them');
  setTimeout(() => t.segment({ speaker: 'them', text: 'Tell me about your', interim: true }), 100);
  setTimeout(() => t.segment({ speaker: 'them', text: 'Tell me about your levitation project', interim: true }), 250);
  const waited = await waitForWords(t, { maxMs: 1200, step: 20 });
  assert.ok(waited >= 200 && waited < 700, `waited ${waited}`);
  t.flush('them');
  assert.equal(t.lastThem().text, 'Tell me about your levitation project');

  // Nothing more comes: it gives up after maxMs and answers what it heard.
  const t2 = new Turns(() => {});
  t2.segment({ speaker: 'them', text: 'Tell me', interim: true });
  const w2 = await waitForWords(t2, { maxMs: 300, step: 20 });
  assert.ok(w2 >= 290 && w2 < 600);
  t2.flush('them'); assert.equal(t2.lastThem().text, 'Tell me');

  // A long enough line: no wait at all.
  const t3 = new Turns(() => {});
  t3.segment({ speaker: 'them', text: 'What is your greatest weakness', interim: true });
  assert.equal(t3.shortSpeaker(), null);
  assert.equal(await waitForWords(t3), 0);

  // "Tell me" was already a finished line: the next words join it into one question.
  const t4 = new Turns(() => {});
  t4.segment({ speaker: 'them', text: 'Tell me', isFinal: true, endOfTurn: true });
  assert.equal(t4.shortSpeaker(), 'them');
  setTimeout(() => t4.segment({ speaker: 'them', text: 'about a time you failed', interim: true }), 80);
  await waitForWords(t4, { maxMs: 1200, step: 20 });
  t4.flush('them');
  assert.equal(t4.lastThem().text, 'Tell me about a time you failed');
  assert.equal(t4.transcript.length, 1);
});

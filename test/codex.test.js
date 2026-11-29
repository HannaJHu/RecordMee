const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const codex = require('../src/main/codex');
const providers = require('../src/main/providers');

// A stand-in for the real "codex" program: prints the same JSON lines "codex exec --experimental-json" prints.
function fakeCodex(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-codex-'));
  const script = path.join(dir, 'codex.js');
  fs.writeFileSync(script, `const args = process.argv.slice(2);\nlet input = '';\nprocess.stdin.on('data', (d) => { input += d; });\nprocess.stdin.on('end', () => {\n${body}\n});\n`);
  return { exe: process.execPath, pre: [script], pathDirs: [] }; // runs on Windows too
}
const say = (o) => `console.log(JSON.stringify(${JSON.stringify(o)}));`;

test('Codex answer comes back as text, and the prompt and safe settings are passed', async () => {
  codex.resume();
  const found = fakeCodex(`
    if (!args.includes('exec') || !args.includes('read-only') || !args.includes('approval_policy=never')) { console.error('bad args ' + args.join(' ')); process.exit(2); }
    ${say({ type: 'thread.started', thread_id: 't1' })}
    ${say({ type: 'error', message: 'Reconnecting... 1/5' })}
    console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'Got: ' + (input.includes('Tell me about yourself') ? 'question' : 'nothing') } }));
    ${say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } })}`);
  const r = await codex.run({ found, system: 'SYSTEM', user: 'Tell me about yourself' });
  assert.equal(r.text, 'Got: question');
  assert.equal(r.usd, 0);
});

test('Codex not signed in gives a plain message', async () => {
  codex.resume();
  const found = fakeCodex(`${say({ type: 'turn.failed', error: { message: 'Not logged in' } })} process.exit(1);`);
  await assert.rejects(codex.run({ found, system: 's', user: 'u' }), /not signed in/);
});

test('Codex plan limit gives a plain message', async () => {
  codex.resume();
  const found = fakeCodex(`${say({ type: 'turn.failed', error: { message: 'You have hit your usage limit' } })}`);
  await assert.rejects(codex.run({ found, system: 's', user: 'u' }), /limit/);
});

test('A missing codex program says it is not installed', async () => {
  codex.resume();
  await assert.rejects(codex.run({ found: { exe: '/nope/codex', pathDirs: [] }, system: 's', user: 'u' }), /not installed/);
});

test('The app finds codex inside an npm global install on Windows', () => {
  const npm = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-'));
  const bin = path.join(npm, 'node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc');
  fs.mkdirSync(path.join(bin, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(bin, 'codex-path'));
  fs.writeFileSync(path.join(bin, 'bin', 'codex.exe'), '');
  fs.writeFileSync(path.join(bin, 'codex-package.json'), '{}');
  const f = codex.find({ env: { APPDATA: path.dirname(npm), PATH: npm }, platform: 'win32' });
  assert.equal(f.exe, path.join(bin, 'bin', 'codex.exe'));
  assert.deepEqual(f.pathDirs, [path.join(bin, 'codex-path')]);
  assert.equal(codex.find({ env: { PATH: '' }, platform: 'win32' }), null);
});

test('Interview prep can route to Codex through the shared AI code', async () => {
  codex.resume();
  const found = fakeCodex(`console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: '{"ok":true}' } }));`);
  let streamed = '';
  const r = await providers.stream({ model: 'codex', keys: { codex: found }, system: 's', user: 'u', onText: (t) => { streamed += t; } });
  assert.equal(r.text, '{"ok":true}');
  assert.equal(streamed, '{"ok":true}');
  assert.equal(providers.providerOf('codex'), 'codex');
  assert.ok(providers.isFree('codex'));
  assert.ok(!Object.keys(providers.CATALOG).includes('codex')); // never offered for live answers
  await assert.rejects(providers.stream({ model: 'codex', keys: {}, system: 's', user: 'u' }), /not set up/);
});

test('After a not-signed-in failure, Codex is skipped right away until a check or test', async () => {
  const found = fakeCodex(`${say({ type: 'turn.failed', error: { message: 'Not logged in' } })}`);
  await assert.rejects(codex.run({ found, system: 's', user: 'u' }), /not signed in/);
  assert.match(codex.paused(), /not signed in/);
  const t0 = Date.now();
  await assert.rejects(codex.run({ found, system: 's', user: 'u' }), /not signed in/);
  assert.ok(Date.now() - t0 < 50); // no waiting
  codex.resume();
  assert.equal(codex.paused(), '');
});

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { Library } = require('../src/main/library');

function fakeExport(dir) {
  const conversations = [
    { uuid: 'c1', name: 'SpaceX interview prep', created_at: '2026-10-01T00:00:00Z', chat_messages: [
      { sender: 'human', text: 'Help me prep my propulsion test stand story.', content: [{ type: 'text', text: 'Help me prep my propulsion test stand story.' }] },
      { sender: 'assistant', content: [{ type: 'text', text: 'Your test stand cut thrust measurement error from 8% to 1.5% and ran 42 hot fires.' },
        { type: 'tool_result', content: 'huge tool output that should be skipped' }] },
    ] },
    { uuid: 'c2', name: 'Pasta recipes', created_at: '2026-09-01T00:00:00Z', chat_messages: [
      { sender: 'human', text: 'Give me a carbonara recipe with guanciale and pecorino please.' } ] },
  ];
  const zip = new AdmZip();
  zip.addFile('data/conversations.json', Buffer.from(JSON.stringify(conversations)));
  zip.addFile('data/projects.json', Buffer.from(JSON.stringify([{ uuid: 'p1', name: 'Internship applications', prompt_template: 'Track applications. Applied to 63 internships, 9 interviews.', docs: [] }])));
  zip.addFile('data/memories.json', Buffer.from(JSON.stringify([{ conversations_memory: 'Hanna studies engineering and works on a hyperloop team.', project_memories: {} }])));
  const file = path.join(dir, 'export.zip'); zip.writeZip(file); return file;
}

test('imports the claude.ai export and finds the right numbers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-lib-'));
  const lib = new Library(path.join(dir, 'lib'));
  const r = lib.importClaudeExport(fakeExport(dir));
  assert.equal(r.chats, 2);
  assert.equal(r.notes, 2);
  assert.ok(!lib.data.chats[0].text.includes('huge tool output'));

  const hits = lib.search('What was the measurement error on your test stand?');
  assert.match(hits[0].text, /8% to 1\.5%/);
  assert.match(lib.search('how many internships did you apply to')[0].text, /63 internships/);
});

test('prep packs limit the search', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-lib-'));
  const lib = new Library(path.join(dir, 'lib'));
  lib.importClaudeExport(fakeExport(dir));
  lib.savePack({ id: 'spacex', name: 'SpaceX', items: ['chat:c1'] });
  lib.setActive('spacex');
  assert.equal(lib.search('carbonara guanciale').length, 0);
  assert.ok(lib.search('test stand hot fires').length > 0);
});

test('reads only CLAUDE.md and memory notes from the Claude Code folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-cc-'));
  fs.mkdirSync(path.join(dir, 'projects', 'x', 'memory'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'Always explain with short sentences.');
  fs.writeFileSync(path.join(dir, 'projects', 'x', 'memory', 'project_rover.md'), 'Rover project used a 24 V battery and 4 motors.');
  fs.writeFileSync(path.join(dir, 'projects', 'x', 'session.jsonl'), '{"big":"transcript"}');
  fs.writeFileSync(path.join(dir, 'projects', 'x', 'notes.md'), 'not a memory note');
  const lib = new Library(path.join(dir, 'lib'));
  const files = lib.readFolder({ path: dir, kind: 'claude-code' }).map((f) => f.title).sort();
  assert.deepEqual(files, ['CLAUDE.md', path.join('projects', 'x', 'memory', 'project_rover.md')]);
});

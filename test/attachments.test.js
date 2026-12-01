const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Attachments } = require('../src/main/attachments');

// A tiny one-page PDF that says "Hello ASP".
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 20 100 Td (Hello ASP) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');

test('attach a PDF, a screenshot and a text file; their text reaches the AI; remove and move work', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-att-'));
  const a = new Attachments(dir);
  const readImage = async (bytes, mime) => `text from a ${mime} screenshot`;
  await a.add('facts', { name: 'ASP prep.pdf', bytes: PDF }, readImage);
  await a.add('facts', { name: 'image.png', mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) }, readImage);
  const list = await a.add('facts', { name: 'notes.md', bytes: Buffer.from('STERRAD uses plasma.') }, readImage);
  assert.equal(list.length, 3);
  assert.equal(list[0].kind, 'pdf'); assert.match(list[1].name, /^Screenshot /); // pasted images get a friendly name
  const text = a.text('facts');
  assert.match(text, /\[Attached: ASP prep.pdf\]\nHello ASP/);
  assert.match(text, /text from a image\/png screenshot/);
  assert.match(text, /STERRAD uses plasma/);
  assert.ok(a.bytes(list[1].id).bytes.length === 4);
  assert.equal(a.remove(list[2].id).length, 2);
  await a.add('posting:new', { name: 'job.txt', bytes: Buffer.from('EE intern') }, readImage);
  assert.equal(a.move('posting:new', 'posting:iv-1'), 1);
  assert.match(a.text('posting:iv-1'), /EE intern/);
  assert.equal(new Attachments(dir).list('facts').length, 2); // saved to disk
  await assert.rejects(a.add('facts', { name: 'x.exe', bytes: Buffer.from('x') }, readImage), /Attach a PDF/);
});

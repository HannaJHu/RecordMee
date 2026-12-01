// Your questions and answers as a printable page, turned into a PDF by main.js.
// Kept answers first in their own words; samples you haven't kept are marked so you know.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function qaHtml(iv, stages = {}) {
  const items = iv.questions.map((q, i) => {
    const kept = q.answer?.approved ? q.answer : null; const a = kept || q.draft || null;
    const tag = kept ? '' : a ? '<span class="tag">Sample, not kept yet</span>' : '<span class="tag">No answer yet</span>';
    return `<section id="q${i + 1}"><h2>${i + 1}. ${esc(q.text)}</h2>${tag ? `<div>${tag}</div>` : ''}
      ${a && (a.cues || []).length ? `<ul>${a.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      ${a && a.number ? `<p class="num">Key number ${esc(a.number)}</p>` : ''}
      ${a && a.full ? `<p class="full">${esc(a.full).replace(/\n+/g, '</p><p class="full">')}</p>` : ''}
      <p class="back"><a href="#top">Back to all questions</a></p></section>`;
  }).join('');
  // Clickable list of every question at the top. Each one jumps to its answer.
  const toc = iv.questions.length ? `<nav class="toc"><h2 class="tochead">Questions</h2><ol>${iv.questions.map((q, i) => `<li><a href="#q${i + 1}">${esc(q.text)}</a></li>`).join('')}</ol>${(iv.askThem || []).length ? '<p><a href="#ask">Questions to ask them</a></p>' : ''}</nav>` : '';
  const sub = [iv.role, stages[iv.stage] || iv.stage, new Date().toLocaleDateString()].filter(Boolean).map(esc).join(' · ');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(iv.company)} questions and answers</title><style>
    body { font-family: Georgia, 'Times New Roman', serif; color: #1F1B2E; margin: 0; font-size: 12.5pt; line-height: 1.5; }
    h1 { font-weight: normal; font-size: 24pt; margin: 0 0 2px; }
    .sub { color: #6E6987; font-family: 'Segoe UI', Arial, sans-serif; font-size: 10pt; margin-bottom: 18px; }
    section { border-top: 1px solid #E6E2F0; padding: 12px 0 6px; break-inside: avoid-page; }
    h2 { font-size: 13.5pt; margin: 0 0 6px; color: #4B3A9A; }
    ul { margin: 4px 0 8px 18px; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; }
    li { margin: 1px 0; }
    .num { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; color: #4A4560; margin: 0 0 6px; }
    .full { margin: 0 0 6px; }
    a { color: #4B3A9A; text-decoration: none; }
    .toc { border: 1px solid #E6E2F0; border-radius: 10px; padding: 10px 16px 6px; margin-bottom: 14px; break-after: page; }
    .tochead { font-size: 12pt; color: #1F1B2E; margin: 0 0 4px; }
    .toc ol { margin: 0 0 6px 20px; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; }
    .toc li { margin: 3px 0; }
    .back { font-family: 'Segoe UI', Arial, sans-serif; font-size: 9pt; margin: 2px 0 0; }
    .tag { display: inline-block; margin: 0 0 6px; font-family: 'Segoe UI', Arial, sans-serif; font-size: 9pt; font-weight: normal; color: #8A6D1F; background: #FBF3DD; border-radius: 6px; padding: 1px 6px; }
  </style></head><body><h1 id="top">${esc(iv.company)} questions and answers</h1><div class="sub">${sub}</div>
  ${toc}${items || '<p>No questions yet.</p>'}
  ${(iv.askThem || []).length ? `<section id="ask"><h2>Questions to ask them</h2><ol>${iv.askThem.map((a) => `<li>${esc(a.text)}</li>`).join('')}</ol></section>` : ''}
  ${iv.notes ? `<section id="notes"><h2>My notes</h2><p class="full">${esc(iv.notes).replace(/\n/g, '<br>')}</p></section>` : ''}</body></html>`;
}

module.exports = { qaHtml };

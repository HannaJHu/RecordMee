// Interview prep tab: pick an interview, practice out loud, get one fix, keep your best version.
// Built from the council review: stories not scripts, one fix per try, retry without looking, follow-ups.
(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.rm;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TYPE_NAMES = { intro: 'Tell me about yourself', behavioral: 'Behavioral (STAR)', project: 'Project deep dive', technical: 'Technical', motivation: 'Why this company', logistics: 'Logistics', weakness: 'Weakness or failure', general: 'General' };
  const SRC = { mine: 'Mine', ai: 'AI guess', followup: 'Follow-up', heard: 'Asked in a real call' };

  let ST = null; let editing = false; let currentQ = ''; let drafts = {};

  const iv = () => ST && ST.interviews.find((x) => x.id === ST.activeInterview);
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const warn = (m) => window.RM && window.RM.warn(m);

  function render(state) {
    if (state) ST = state;
    if (!ST) return;
    $('ivStage').innerHTML = Object.entries(ST.stages).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('ivList').innerHTML = ST.interviews.map((x) => `<button class="ivchip ${x.id === ST.activeInterview ? 'on' : ''}" data-iv="${x.id}">${esc(x.company)} · ${esc(ST.stages[x.stage] || x.stage)}</button>`).join('')
      + (ST.interviews.length ? '<button class="ivchip" data-iv="">+ New interview</button>' : '');
    $('ivList').querySelectorAll('[data-iv]').forEach((b) => b.addEventListener('click', async () => {
      editing = false; render(b.dataset.iv ? await api.iv.setActive(b.dataset.iv) : (ST.activeInterview = '', ST));
    }));
    const cur = iv();
    $('ivNew').hidden = Boolean(cur) && !editing;
    $('ivMain').hidden = !cur;
    if (!cur) return;
    $('ivTitle').textContent = `${cur.company}${cur.role ? `, ${cur.role}` : ''}`;
    const p = ST.progress[cur.id] || {};
    $('ivProgress').textContent = progressText(cur.stage, p);
    // Practice question picker
    if (!cur.questions.some((q) => q.id === currentQ)) currentQ = (cur.questions.find((q) => !q.attempts.length) || cur.questions[0] || {}).id || '';
    $('ivPick').innerHTML = cur.questions.map((q, i) => `<option value="${q.id}">${i + 1}. ${esc(q.text.slice(0, 70))}${q.attempts.length ? ' ✓' : ''}</option>`).join('');
    $('ivPick').value = currentQ;
    showQuestion();
    renderQuestions(cur);
    renderStories();
  }

  const plural = (n, w) => `${n || 0} ${w}${n === 1 ? '' : 's'}`;
  function progressText(stage, p) { return `${ST.stages[stage] || stage} · ${plural(p.questions, 'question')} · ${plural(p.kept, 'answer')} kept · ${plural(p.tries, 'practice try')}`.replace('practice trys', 'practice tries'); }

  function question() { return iv()?.questions.find((q) => q.id === currentQ); }
  function target(q) { return (ST.targets[q.type] || ST.targets.general); }

  function showQuestion() {
    const q = question();
    $('ivQ').textContent = q ? q.text : 'Add or get questions first, in "Questions and answers".';
    $('ivQMeta').textContent = q ? `${TYPE_NAMES[q.type] || q.type} · aim for ${fmt(target(q)[0])} to ${fmt(target(q)[1])}${q.answer?.approved ? ' · you kept an answer for this' : ''}` : '';
    $('ivRec').disabled = !q;
  }

  // ---------- reading aloud (free, built into Windows) ----------
  function speak(text) {
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.98; speechSynthesis.speak(u); } catch { /* no voice installed */ }
  }
  $('ivSpeak').addEventListener('click', () => { const q = question(); if (q) speak(q.text); });
  $('ivPick').addEventListener('change', () => { currentQ = $('ivPick').value; $('ivResult').innerHTML = ''; showQuestion(); if ($('ivAutoRead').checked) speak(question().text); });
  $('ivNext').addEventListener('click', () => {
    const qs = iv()?.questions || []; if (!qs.length) return;
    const i = qs.findIndex((q) => q.id === currentQ);
    currentQ = qs[(i + 1) % qs.length].id; $('ivPick').value = currentQ; $('ivResult').innerHTML = ''; showQuestion();
    if ($('ivAutoRead').checked) speak(question().text);
  });

  // ---------- answering out loud ----------
  let recording = false; let started = 0; let tick = null;
  $('ivRec').addEventListener('click', async () => {
    const q = question(); if (!q) return;
    if (!recording) {
      speechSynthesis.cancel();
      const r = await api.voiceStart();
      if (!r.ok) { warn(r.error); return; }
      try { await Capture.start(() => {}, { micOnly: true }); } catch (e) { warn(`Could not use the mic: ${e.message}`); await api.voiceStop(); return; }
      recording = true; started = Date.now(); $('ivRec').textContent = 'Stop'; $('ivResult').innerHTML = ''; $('ivLive').textContent = 'Listening...';
      tick = setInterval(() => {
        const s = (Date.now() - started) / 1000; const [lo, hi] = target(q);
        $('ivTimer').textContent = fmt(s); $('ivTimer').className = `timer ${s >= lo && s <= hi ? 'good' : s > hi ? 'long' : ''}`;
      }, 250);
      return;
    }
    recording = false; clearInterval(tick); Capture.stop();
    const seconds = (Date.now() - started) / 1000;
    $('ivRec').textContent = 'Start answering'; $('ivLive').textContent = 'Writing down what you said...';
    const { text } = await api.voiceStop();
    if (!text || text.split(/\s+/).length < 4) { $('ivLive').textContent = "I didn't hear much. Try again, a bit closer to the mic."; return; }
    $('ivLive').textContent = 'Coaching your answer...';
    const r = await api.iv.grade(ST.activeInterview, q.id, text, seconds);
    $('ivLive').textContent = '';
    if (!r.ok) { warn(r.error); return; }
    ST = r.state; showResult(q, text, seconds, r.result);
    const p = ST.progress[ST.activeInterview] || {};
    $('ivProgress').textContent = progressText(iv().stage, p);
  });
  api.onVoice((v) => { if (recording) $('ivLive').textContent = v.text; });

  function showResult(q, said, seconds, r) {
    const [lo, hi] = target(q);
    const timeNote = seconds < lo ? `a bit short (${fmt(seconds)}, aim for ${fmt(lo)} to ${fmt(hi)})` : seconds > hi ? `a bit long (${fmt(seconds)}, aim for ${fmt(lo)} to ${fmt(hi)})` : `a good length (${fmt(seconds)})`;
    const fillers = Object.entries(r.fillers || {}).map(([w, n]) => `${w} ${n}`).join(', ');
    $('ivResult').innerHTML = `<div class="card">
      <div class="beats">${(r.beats || []).map((b) => `<span class="beat ${b.hit ? 'hit' : ''}">${b.hit ? '✓' : '○'} ${esc(b.name)}</span>`).join('')}</div>
      ${r.goodLine ? `<p class="muted small" style="margin:12px 0 4px">Your best line</p><div class="goodline">${esc(r.goodLine)}</div>` : ''}
      ${r.praise ? `<p>${esc(r.praise)}</p>` : ''}
      <p class="muted small" style="margin:12px 0 4px">One thing to fix</p><div class="fix">${esc(r.fix)}</div>
      <p class="muted small">Your answer was ${timeNote}.${fillers ? ` Filler words: ${esc(fillers)}.` : ''}</p>
      ${r.better ? `<details><summary>See a stronger version, built from your own words</summary>
        <textarea id="ivBetter" rows="6">${esc(r.better)}</textarea>
        ${(r.changed || []).length ? `<p class="muted small">Changed or added: ${r.changed.map(esc).join(' / ')}</p>` : ''}
        <div class="row"><button id="ivKeepBetter" class="primary">Keep this version</button></div></details>` : ''}
      <div class="row">
        <button id="ivRetry" class="primary">Try again without looking</button>
        ${r.followUp ? '<button id="ivFollow" class="ghost">Answer their follow-up</button>' : ''}
        <button id="ivNext2" class="ghost">Next question</button>
      </div>
      ${r.followUp ? `<p class="muted small">Follow-up: ${esc(r.followUp)}</p>` : ''}
      <p class="muted small">Coached by ${esc(r.model || 'AI')}.</p></div>`;
    $('ivRetry').addEventListener('click', () => { $('ivResult').innerHTML = ''; $('ivRec').click(); });
    $('ivNext2').addEventListener('click', () => $('ivNext').click());
    if (r.followUp) $('ivFollow').addEventListener('click', async () => {
      const f = await api.iv.followUp(ST.activeInterview, r.followUp);
      if (f.qId) currentQ = f.qId; render(f.state); $('ivResult').innerHTML = '';
      if ($('ivAutoRead').checked) speak(r.followUp);
    });
    if (r.better) $('ivKeepBetter').addEventListener('click', async () => {
      const full = $('ivBetter').value.trim();
      const cues = q.answer?.cues?.length ? q.answer.cues : cueLines(full);
      render(await api.iv.keep(ST.activeInterview, q.id, { cues, number: q.answer?.number || '', storyId: q.answer?.storyId || '', full }));
      // This version is built from your own spoken words, so it also teaches the AI how you talk.
      const S = window.RM.S; const samples = (S.voiceSamples || []).filter((x) => x.q !== q.text);
      await window.RM.save({ voiceSamples: [...samples, { q: q.text, a: full }].slice(-12) });
      $('ivLive').textContent = 'Kept. Your cue card is updated, and the AI learned from how you said it.';
    });
  }
  // A quick cue card from a full answer: the first few words of each sentence.
  const cueLines = (full) => full.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 5).map((s) => s.split(/\s+/).slice(0, 6).join(' ').replace(/[,.;]$/, ''));

  // ---------- questions and answers ----------
  function renderQuestions(cur) {
    $('ivQList').innerHTML = cur.questions.length ? cur.questions.map((q) => {
      const d = drafts[q.id]; const a = q.answer;
      return `<div class="card"><div class="qrow"><div class="grow"><b>${esc(q.text)}</b>
        <div class="row" style="margin-top:6px"><span class="badge">${esc(TYPE_NAMES[q.type] || q.type)}</span><span class="badge ${q.source === 'ai' ? 'ai' : ''}">${esc(SRC[q.source] || q.source)}</span>
        ${a?.approved ? '<span class="badge kept">✓ Answer kept</span>' : ''}${q.attempts.length ? `<span class="badge">${q.attempts.length} tries</span>` : ''}</div></div>
        <div class="row" style="margin:0"><button class="ghost" data-draft="${q.id}">${a ? 'Redo answer' : 'Draft my answer'}</button><button class="ghost" data-prac="${q.id}">Practice this one</button><button class="ghost" data-del="${q.id}">Remove</button></div></div>
        ${a?.approved && !d ? `<ul class="cues">${a.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>${a.number ? `<p class="small">Key number: <b>${esc(a.number)}</b></p>` : ''}${a.full ? `<details><summary>Sample answer</summary><p>${esc(a.full)}</p></details>` : ''}` : ''}
        ${d ? draftHtml(q, d) : ''}</div>`;
    }).join('') : '<div class="card muted">No questions yet. Click "Get likely questions", or add your own.</div>';
    $('ivQList').querySelectorAll('[data-draft]').forEach((b) => b.addEventListener('click', () => draft(b.dataset.draft, b)));
    $('ivQList').querySelectorAll('[data-prac]').forEach((b) => b.addEventListener('click', () => { currentQ = b.dataset.prac; sub('practice'); render(); if ($('ivAutoRead').checked) speak(question().text); }));
    $('ivQList').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => render(await api.iv.removeQuestion(ST.activeInterview, b.dataset.del))));
    $('ivQList').querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.keep; const box = b.closest('.card');
      const cues = box.querySelector('.dcues').value.split('\n').map((s) => s.trim()).filter(Boolean);
      const answer = { cues, number: box.querySelector('.dnum').value.trim(), storyId: drafts[id].storyId || '', full: box.querySelector('.dfull').value.trim() };
      delete drafts[id]; render(await api.iv.keep(ST.activeInterview, id, answer));
    }));
  }
  function draftHtml(q, d) {
    if (d.loading) return '<p class="muted">Drafting from your fact sheet, stories and chats...</p>';
    return `<div style="margin-top:10px">
      <label>Cue card (what you glance at, one line each)<textarea class="dcues" rows="5">${esc((d.cues || []).join('\n'))}</textarea></label>
      <label>Key number<input class="dnum" value="${esc(d.number || '')}"></label>
      <label>Sample answer (read it, then say it your own way)<textarea class="dfull" rows="8">${esc(d.full || '')}</textarea></label>
      ${(d.unchecked || []).length ? `<p class="small" style="color:var(--warn)">Check these numbers, they're not in your notes: ${d.unchecked.map(esc).join(', ')}</p>` : ''}
      ${(d.sources || []).length ? `<details><summary>Where the facts came from</summary>${d.sources.map((s) => `<div class="src">${esc(s)}</div>`).join('')}</details>` : ''}
      <div class="row"><button class="primary" data-keep="${q.id}">Keep this version</button><span class="muted small">Drafted by ${esc(d.model || 'AI')}. Change anything that isn't right.</span></div></div>`;
  }
  async function draft(qId) {
    drafts[qId] = { loading: true }; render();
    const r = await api.iv.draftAnswer(ST.activeInterview, qId);
    if (!r.ok) { delete drafts[qId]; render(); warn(r.error); return; }
    drafts[qId] = r.draft; render();
  }
  $('ivGuess').addEventListener('click', async () => {
    $('ivGuess').disabled = true; $('ivGuessState').textContent = 'Thinking of likely questions...';
    const r = await api.iv.guess(ST.activeInterview);
    $('ivGuess').disabled = false;
    $('ivGuessState').textContent = r.ok ? `Added questions (by ${r.model}). Common questions, not leaked ones.` : '';
    if (!r.ok) { warn(r.error); return; } render(r.state);
  });
  // Sample answers for every question that doesn't have one yet, one at a time.
  $('ivDraftAll').addEventListener('click', async () => {
    const todo = (iv()?.questions || []).filter((q) => !q.answer && !drafts[q.id]);
    if (!todo.length) { $('ivGuessState').textContent = 'Every question already has an answer or a draft.'; return; }
    $('ivDraftAll').disabled = true;
    for (let i = 0; i < todo.length; i++) {
      $('ivGuessState').textContent = `Writing sample answer ${i + 1} of ${todo.length}...`;
      await draft(todo[i].id);
    }
    $('ivDraftAll').disabled = false;
    $('ivGuessState').textContent = 'Done. Read each one, change anything that is not true, then click Keep this version.';
  });
  $('ivAddQs').addEventListener('click', async () => {
    const t = $('ivPaste').value.trim(); if (!t) return;
    render(await api.iv.addQuestions(ST.activeInterview, t)); $('ivPaste').value = '';
  });

  // ---------- my stories ----------
  function renderStories() {
    const list = ST.stories || [];
    $('ivStories').innerHTML = list.map((s) => `<div class="card story" data-st="${s.id}">
      <div class="qrow"><div class="grow"><h3>${esc(s.title)}</h3><div class="row" style="margin:0">${(s.tags || []).map((t) => `<span class="badge">${esc(t)}</span>`).join('')}${s.kept ? '<span class="badge kept">✓ Kept</span>' : ''}</div></div>
      <div class="row" style="margin:0"><button class="primary" data-skeep="${s.id}">${s.kept ? 'Save changes' : 'Keep this story'}</button><button class="ghost" data-sdel="${s.id}">Remove</button></div></div>
      ${['situation', 'task', 'action', 'result'].map((k) => `<label>${k[0].toUpperCase() + k.slice(1)}<textarea data-f="${k}" rows="2">${esc(s[k])}</textarea></label>`).join('')}
      <label>Key number<input data-f="number" value="${esc(s.number || '')}"></label>
      ${(s.sources || []).length ? `<details><summary>Where the facts came from</summary>${s.sources.map((x) => `<div class="src">${esc(x)}</div>`).join('')}</details>` : ''}</div>`).join('');
    $('ivStories').querySelectorAll('[data-skeep]').forEach((b) => b.addEventListener('click', async () => {
      const box = b.closest('.story'); const s = { id: b.dataset.skeep, kept: true };
      box.querySelectorAll('[data-f]').forEach((f) => { s[f.dataset.f] = f.value.trim(); });
      render(await api.iv.saveStory(s));
    }));
    $('ivStories').querySelectorAll('[data-sdel]').forEach((b) => b.addEventListener('click', async () => render(await api.iv.deleteStory(b.dataset.sdel))));
  }
  $('ivFindStories').addEventListener('click', async () => {
    $('ivFindStories').disabled = true; $('ivStoryState').textContent = 'Reading your fact sheet and chats. About 30 seconds...';
    const r = await api.iv.draftStories();
    $('ivFindStories').disabled = false;
    $('ivStoryState').textContent = r.ok ? `Drafted by ${r.model}. Check every fact before you keep a story.` : '';
    if (!r.ok) { warn(r.error); return; } render(r.state);
  });

  // ---------- new interview and sub-tabs ----------
  function sub(name) {
    document.querySelectorAll('#ivSubnav button').forEach((b) => b.classList.toggle('on', b.dataset.sub === name));
    document.querySelectorAll('.ivsub').forEach((s) => s.classList.toggle('on', s.id === `sub-${name}`));
  }
  document.querySelectorAll('#ivSubnav button').forEach((b) => b.addEventListener('click', () => sub(b.dataset.sub)));
  $('ivCreate').addEventListener('click', async () => {
    const company = $('ivCompany').value.trim(); if (!company) { $('ivCompany').focus(); return; }
    const data = { company, stage: $('ivStage').value, role: $('ivRole').value.trim(), posting: $('ivPosting').value.trim(), interviewer: $('ivInterviewer').value.trim() };
    if (editing && iv()) data.id = iv().id;
    const wasNew = !data.id; editing = false; $('ivCreate').textContent = 'Start practicing';
    render(await api.iv.save(data));
    if (wasNew) { // start with likely questions right away, so practice can begin
      sub('questions'); $('ivGuess').click();
    }
  });
  $('ivEdit').addEventListener('click', () => {
    const cur = iv(); editing = true;
    $('ivCompany').value = cur.company; $('ivStage').value = cur.stage; $('ivRole').value = cur.role || '';
    $('ivPosting').value = cur.posting || ''; $('ivInterviewer').value = cur.interviewer || '';
    $('ivCreate').textContent = 'Save details'; render();
  });

  // Used by the Home screen: open an interview, or start a new one.
  window.IV = {
    reload: () => api.iv.state().then(render),
    startNew: () => { ST.activeInterview = ''; editing = false; $('ivCreate').textContent = 'Start practicing'; render(); $('ivCompany').focus(); },
  };
  api.iv.state().then(render);
})();

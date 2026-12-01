// Practice pages: Practice, Questions and answers, Tech questions, Resume roast, My stories.
// Practice out loud, get one fix, see a sample answer, keep your best version. The app learns your style as you go.
(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.rm;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TYPE_NAMES = { intro: 'Tell me about yourself', behavioral: 'Behavioral (STAR)', project: 'Project deep dive', technical: 'Technical', motivation: 'Why this company', logistics: 'Logistics', weakness: 'Weakness or failure', general: 'General' };
  const SRC = { mine: 'Added by you', ai: 'Suggested by AI', followup: 'Follow-up', heard: 'Asked in a real call', tech: 'Tech question', roast: 'Resume roast' };
  const TOPIC = { resume: 'My projects', ee: 'EE fundamentals', embedded: 'Embedded and firmware', job: 'For my interview' };
  const DRILL_NAMES = { tech: 'Tech questions', roast: 'Resume roast' };

  let ST = null; let editing = false; let currentQ = ''; let pset = ''; let psetChosen = false; let page = 'practice';
  const loading = {}; // questions with an AI draft on the way

  const iv = () => ST && ST.interviews.find((x) => x.id === ST.activeInterview);
  const setObj = (id) => (ST && (DRILL_NAMES[id] ? (ST.drills || {})[id] : ST.interviews.find((x) => x.id === id))) || null;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const warn = (m) => window.RM && window.RM.warn(m);
  const go = (name) => window.showTab && window.showTab(name);

  function render(state) {
    if (state) ST = state;
    if (!ST) return;
    // Practice your current interview, unless you picked another set yourself.
    if (!psetChosen || !setObj(pset)) pset = ST.activeInterview || (ST.interviews[0] || {}).id || 'tech';
    if (!$('ivStage').options.length) $('ivStage').innerHTML = Object.entries(ST.stages).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''); // once, so Edit details keeps your pick
    $('ivList').innerHTML = ST.interviews.map((x) => `<button class="ivchip ${x.id === ST.activeInterview && !editing ? 'on' : ''}" data-iv="${x.id}">${esc(x.company)} · ${esc(ST.stages[x.stage] || x.stage)}</button>`).join('')
      + (ST.interviews.length ? '<button class="ivchip" data-iv="">+ New interview</button>' : '');
    $('ivList').querySelectorAll('[data-iv]').forEach((b) => b.addEventListener('click', async () => {
      if (!b.dataset.iv) { startNew(); return; }
      editing = false; $('ivCreate').textContent = 'Start practicing';
      pset = b.dataset.iv; psetChosen = false; render(await api.iv.setActive(b.dataset.iv));
    }));
    const cur = iv();
    $('ivNew').hidden = Boolean(cur) && !editing;
    $('ivMain').hidden = !cur || editing;
    const qTools = document.querySelector('#sub-questions > .card'); if (qTools) qTools.hidden = !cur || editing; // no question tools until the interview is saved
    if (cur) {
      $('ivTitle').textContent = `${cur.company}${cur.role ? `, ${cur.role}` : ''}`;
      $('ivProgress').textContent = progressText(cur.stage, ST.progress[cur.id] || {});
      renderQuestions(cur, $('ivQList'), cur.id);
    } else $('ivQList').innerHTML = '';
    renderDrill('tech'); renderDrill('roast');
    renderPractice();
    renderStories();
  }

  const plural = (n, w) => `${n || 0} ${w}${n === 1 ? '' : 's'}`;
  function progressText(stage, p) { return `${ST.stages[stage] || stage} · ${plural(p.questions, 'question')} · ${plural(p.kept, 'answer')} kept · ${plural(p.tries, 'practice try')}`.replace('practice trys', 'practice tries'); }
  function target(q) { return (ST.targets[q.type] || ST.targets.general); }

  // ---------- which part of the page shows ----------
  function sub(name) {
    page = name;
    document.querySelectorAll('#ivSubnav button').forEach((b) => b.classList.toggle('on', b.dataset.sub === name));
    document.querySelectorAll('.ivsub').forEach((s) => s.classList.toggle('on', s.id === `sub-${name}`));
    $('ivSetup').hidden = name !== 'questions'; // the interview details only matter on Questions and answers
  }

  // ---------- practice ----------
  function practiceSet() { return setObj(pset); }
  function question() { return practiceSet()?.questions.find((q) => q.id === currentQ); }

  function renderPractice() {
    const sets = [...ST.interviews.map((x) => [x.id, `${x.company} · ${ST.stages[x.stage] || x.stage}`]), ['tech', 'Tech questions'], ['roast', 'Resume roast']];
    $('ivSet').innerHTML = sets.map(([id, name]) => `<option value="${id}">${esc(name)}${(setObj(id)?.questions.length || 0) ? '' : ' (no questions yet)'}</option>`).join('');
    $('ivSet').value = pset;
    const set = practiceSet(); const qs = set ? set.questions : [];
    $('ivEmpty').hidden = qs.length > 0; $('ivPractice').hidden = qs.length === 0;
    if (!qs.length) {
      const what = pset === 'tech' ? 'Get some tech questions first.' : pset === 'roast' ? 'Paste your resume and get roast questions first.' : ST.interviews.length ? 'This interview has no questions yet.' : 'Start by adding an interview, or practice tech questions or a resume roast.';
      $('ivEmpty').innerHTML = `<p class="muted">${esc(what)}</p><div class="row">
        ${pset === 'tech' ? '<button class="primary" data-goto="tech">Get tech questions</button>' : pset === 'roast' ? '<button class="primary" data-goto="roast">Roast my resume</button>'
          : '<button class="primary" data-goto="questions">Get practice questions</button><button class="ghost" data-goto="tech">Tech questions</button><button class="ghost" data-goto="roast">Resume roast</button>'}</div>`;
      $('ivEmpty').querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => go(b.dataset.goto)));
      return;
    }
    if (!qs.some((q) => q.id === currentQ)) currentQ = (qs.find((q) => !q.attempts.length) || qs[0]).id;
    $('ivPick').innerHTML = qs.map((q, i) => `<option value="${q.id}">${i + 1}. ${esc(q.text.slice(0, 80))}${q.attempts.length ? ' ✓' : ''}</option>`).join('');
    $('ivPick').value = currentQ;
    showQuestion();
  }
  function showQuestion() {
    const q = question();
    $('ivQ').textContent = q ? q.text : '';
    $('ivQMeta').textContent = q ? `${TYPE_NAMES[q.type] || q.type} · aim for ${fmt(target(q)[0])} to ${fmt(target(q)[1])}${q.answer?.approved ? ' · you kept an answer for this' : q.draft ? ' · has a sample answer' : ''}` : '';
    $('ivRec').disabled = !q; $('ivPoints').disabled = !q;
    $('ivPointsBox').hidden = true; $('ivPointsBox').innerHTML = '';
  }
  $('ivSet').addEventListener('change', () => { if (recording) return; pset = $('ivSet').value; psetChosen = true; currentQ = ''; $('ivResult').innerHTML = ''; renderPractice(); });

  // Talking points before you answer: a few cue words, in order.
  $('ivPoints').addEventListener('click', async () => {
    const q = question(); if (!q) return;
    $('ivPointsBox').hidden = false; $('ivPointsBox').innerHTML = '<span class="muted">Thinking of talking points...</span>';
    const r = await api.iv.points(pset, q.id);
    if (!r.ok) { $('ivPointsBox').hidden = true; warn(r.error); return; }
    $('ivPointsBox').innerHTML = `<ol>${r.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>${r.number ? `<p class="small">Key number: <b>${esc(r.number)}</b></p>` : ''}<p class="muted small">Glance at these, then answer in your own words.</p>`;
  });

  // ---------- reading aloud (free, built into Windows) ----------
  function speak(text) {
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.98; speechSynthesis.speak(u); } catch { /* no voice installed */ }
  }
  $('ivSpeak').addEventListener('click', () => { const q = question(); if (q) speak(q.text); });
  $('ivPick').addEventListener('change', () => { currentQ = $('ivPick').value; $('ivResult').innerHTML = ''; showQuestion(); if ($('ivAutoRead').checked) speak(question().text); });
  $('ivNext').addEventListener('click', () => {
    const qs = practiceSet()?.questions || []; if (!qs.length || recording) return;
    const i = qs.findIndex((q) => q.id === currentQ);
    currentQ = qs[(i + 1) % qs.length].id; $('ivPick').value = currentQ; $('ivResult').innerHTML = ''; showQuestion();
    if ($('ivAutoRead').checked) speak(question().text);
  });
  function practice(setId, qId) {
    pset = setId; psetChosen = true; currentQ = qId || ''; $('ivResult').innerHTML = '';
    go('practice'); render();
    const q = question(); if (q && $('ivAutoRead').checked) speak(q.text);
  }

  // ---------- answering out loud ----------
  let recording = false; let started = 0; let tick = null; let recQ = null; let recSet = '';
  const meter = (speaker, level) => { if (speaker === 'me') $('ivMeter').style.setProperty('--lv', `${Math.round(level * 100)}%`); };
  $('ivRec').addEventListener('click', async () => {
    if (!recording) {
      const q = question(); if (!q) return;
      speechSynthesis.cancel();
      const r = await api.voiceStart();
      if (!r.ok) { warn(r.error); return; }
      try { await Capture.start(meter, { micOnly: true }); } catch (e) { Capture.stop(); warn(`Could not use the mic: ${e.message}`); await api.voiceStop(); return; }
      recording = true; recQ = q; recSet = pset; started = Date.now();
      $('ivPick').disabled = true; $('ivSet').disabled = true;
      $('ivRec').textContent = 'Stop'; $('ivResult').innerHTML = ''; $('ivLive').textContent = "Listening... Click Stop when you're done. Your feedback shows below.";
      tick = setInterval(() => {
        const s = (Date.now() - started) / 1000; const [lo, hi] = target(q);
        $('ivTimer').textContent = fmt(s); $('ivTimer').className = `timer ${s >= lo && s <= hi ? 'good' : s > hi ? 'long' : ''}`;
      }, 250);
      return;
    }
    recording = false; clearInterval(tick); Capture.stop(); meter('me', 0);
    $('ivPick').disabled = false; $('ivSet').disabled = false;
    const q = recQ; const setId = recSet; const seconds = (Date.now() - started) / 1000;
    $('ivRec').textContent = 'Start answering'; $('ivLive').textContent = 'Writing down what you said...';
    const { text } = await api.voiceStop();
    if (!text || text.split(/\s+/).length < 4) {
      $('ivLive').textContent = "I didn't hear much. Check that the Mic bar moves when you talk. If it doesn't, pick your mic in Windows sound settings.";
      return;
    }
    $('ivLive').textContent = 'Coaching your answer...';
    const r = await api.iv.grade(setId, q.id, text, seconds);
    $('ivLive').textContent = '';
    if (!r.ok) { warn(r.error); return; }
    ST = r.state; showResult(q, setId, text, seconds, r.result);
    render();
    $('ivResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  api.onVoice((v) => {
    if (!recording) return;
    if (v.error) { warn(`Speech-to-text: ${v.error}`); return; }
    if (v.text) $('ivLive').textContent = v.text;
  });

  function showResult(q, setId, said, seconds, r) {
    const [lo, hi] = target(q);
    const technical = q.type === 'technical';
    const timeNote = seconds < lo ? `a bit short (${fmt(seconds)}, aim for ${fmt(lo)} to ${fmt(hi)})` : seconds > hi ? `a bit long (${fmt(seconds)}, aim for ${fmt(lo)} to ${fmt(hi)})` : `a good length (${fmt(seconds)})`;
    const fillers = Object.entries(r.fillers || {}).map(([w, n]) => `${w} ${n}`).join(', ');
    const sample = q.answer?.full || q.draft?.full || '';
    const SC = { answered: 'Answered it', structure: 'Structure', specific: 'Specific', impact: 'Impact', delivery: 'Delivery' };
    const scores = r.scores && typeof r.scores === 'object' ? Object.entries(SC).filter(([k]) => r.scores[k]) : [];
    $('ivResult').innerHTML = `<div class="card">
      ${scores.length ? `<div class="scores">${scores.map(([k, n]) => { const v = Math.max(1, Math.min(5, Math.round(Number(r.scores[k]) || 0))); return `<div class="score s${v}"><b>${v}<i>/5</i></b><span>${n}</span></div>`; }).join('')}</div>` : ''}
      <div class="beats">${(r.beats || []).map((b) => `<span class="beat ${b.hit ? 'hit' : ''}">${b.hit ? '✓' : '○'} ${esc(b.name)}</span>`).join('')}</div>
      ${r.goodLine ? `<p class="muted small" style="margin:12px 0 4px">Your best line</p><div class="goodline">${esc(r.goodLine)}</div>` : ''}
      ${r.praise ? `<p>${esc(r.praise)}</p>` : ''}
      <p class="muted small" style="margin:12px 0 4px">One thing to fix</p><div class="fix">${esc(r.fix)}</div>
      <p class="muted small">Your answer was ${timeNote}.${fillers ? ` Filler words: ${esc(fillers)}.` : ''}</p>
      ${r.better ? `<details open><summary>${technical ? 'A model answer' : 'A stronger version, built from your own words'}</summary>
        <textarea id="ivBetter" rows="6">${esc(r.better)}</textarea>
        ${(r.changed || []).length ? `<p class="muted small">Changed or added: ${r.changed.map(esc).join(' / ')}</p>` : ''}
        <div class="row"><button id="ivKeepBetter" class="primary">Keep this version</button><span class="muted small">Edit it first if you like. You can stray from it when you say it.</span></div></details>` : ''}
      ${sample ? `<details><summary>The sample answer, to compare with what you said</summary><p>${esc(sample)}</p><p class="muted small">What you said: ${esc(said)}</p></details>` : `<details><summary>What you said</summary><p>${esc(said)}</p></details>`}
      ${(r.learnedNow || []).length ? `<div class="learnednote"><b>New about your style</b> · ${r.learnedNow.map(esc).join(' · ')} <a href="#" id="ivSeeLearned">See all</a></div>` : ''}
      <div class="row">
        <button id="ivRetry" class="primary">Try again without looking</button>
        ${r.followUp ? '<button id="ivFollow" class="ghost">Answer their follow-up</button>' : ''}
        <button id="ivNext2" class="ghost">Next question</button>
      </div>
      ${r.followUp ? `<p class="muted small">Follow-up: ${esc(r.followUp)}</p>` : ''}
      <p class="muted small">Coached by ${esc(r.model || 'AI')}.</p></div>`;
    $('ivRetry').addEventListener('click', () => { $('ivResult').innerHTML = ''; currentQ = q.id; showQuestion(); $('ivRec').click(); });
    $('ivNext2').addEventListener('click', () => $('ivNext').click());
    if ($('ivSeeLearned')) $('ivSeeLearned').addEventListener('click', (e) => { e.preventDefault(); go('learned'); });
    if (r.followUp) $('ivFollow').addEventListener('click', async () => {
      const f = await api.iv.followUp(setId, r.followUp);
      render(f.state);
      const asked = practiceSet()?.questions.find((x) => x.id === f.qId || x.text.toLowerCase() === r.followUp.toLowerCase());
      if (asked) currentQ = asked.id; render(); $('ivResult').innerHTML = '';
      if ($('ivAutoRead').checked) speak(r.followUp);
    });
    if (r.better) $('ivKeepBetter').addEventListener('click', async () => {
      const full = $('ivBetter').value.trim();
      const cues = q.answer?.cues?.length ? q.answer.cues : cueLines(full);
      render(await api.iv.keep(setId, q.id, { cues, number: q.answer?.number || '', storyId: q.answer?.storyId || '', full }));
      // This version is built from your own spoken words, so it also teaches the AI how you talk.
      if (!technical) {
        const S = window.RM.S; const samples = (S.voiceSamples || []).filter((x) => x.q !== q.text);
        await window.RM.save({ voiceSamples: [...samples, { q: q.text, a: full }].slice(-12) });
      }
      $('ivLive').textContent = 'Kept. Your cue card is updated, and the AI learned from how you said it.';
    });
  }
  // A quick cue card from a full answer: the first few words of each sentence.
  const cueLines = (full) => full.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 5).map((s) => s.split(/\s+/).slice(0, 6).join(' ').replace(/[,.;]$/, ''));

  // ---------- question lists (an interview, tech questions, resume roast) ----------
  function renderQuestions(set, box, setId) {
    box.innerHTML = set.questions.length ? set.questions.map((q) => {
      const a = q.answer?.approved ? q.answer : null; const d = !a && q.draft;
      const type = TYPE_NAMES[q.type] || q.type;
      const typeShown = type && !q.text.toLowerCase().includes(type.toLowerCase()) ? type : '';
      return `<div class="card"><div class="qrow"><div class="grow"><b>${esc(q.text)}</b>
        <div class="qsrc" style="margin-top:6px">${[typeShown, SRC[q.source] || q.source, q.topic && TOPIC[q.topic], a && '✓ Answer kept', d && 'Sample answer ready', q.attempts.length && plural(q.attempts.length, 'try').replace('trys', 'tries')].filter(Boolean).map(esc).join(' · ')}</div></div>
        <div class="row" style="margin:0"><button class="ghost" data-draft="${q.id}">${a || d ? 'Write a new sample' : 'Write a sample answer'}</button><button class="primary" data-prac="${q.id}">Practice</button><button class="ghost" data-del="${q.id}" title="Remove this question">Remove</button></div></div>
        ${loading[q.id] ? `<p class="muted">Writing a sample answer from your facts, stories and chats... ${window.RM?.S?.useCodex ? '(Codex can take up to a minute.)' : ''}</p>` : ''}
        ${a ? `<ul class="cues">${a.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>${a.number ? `<p class="small">Key number: <b>${esc(a.number)}</b></p>` : ''}${a.full ? `<details><summary>My answer</summary><p>${esc(a.full)}</p></details>` : ''}` : ''}
        ${d && !loading[q.id] ? draftHtml(q, d) : ''}</div>`;
    }).join('') : '';
    box.querySelectorAll('[data-draft]').forEach((b) => b.addEventListener('click', () => draft(setId, b.dataset.draft)));
    box.querySelectorAll('[data-prac]').forEach((b) => b.addEventListener('click', () => practice(setId, b.dataset.prac)));
    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => render(await api.iv.removeQuestion(setId, b.dataset.del))));
    box.querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.keep; const card = b.closest('.card'); const q = set.questions.find((x) => x.id === id);
      const cues = card.querySelector('.dcues').value.split('\n').map((s) => s.trim()).filter(Boolean);
      const answer = { cues, number: card.querySelector('.dnum').value.trim(), storyId: q?.draft?.storyId || '', full: card.querySelector('.dfull').value.trim() };
      render(await api.iv.keep(setId, id, answer));
    }));
  }
  function draftHtml(q, d) {
    return `<details style="margin-top:10px"><summary>Sample answer (read it, then say it your own way)</summary>
      <label>Cue card (what you glance at, one line each)<textarea class="dcues" rows="5">${esc((d.cues || []).join('\n'))}</textarea></label>
      <label>Key number<input class="dnum" value="${esc(d.number || '')}"></label>
      <label>Full answer<textarea class="dfull" rows="8">${esc(d.full || '')}</textarea></label>
      ${(d.unchecked || []).length ? `<p class="small" style="color:var(--warn)">Check these numbers, they're not in your notes: ${d.unchecked.map(esc).join(', ')}</p>` : ''}
      ${(d.sources || []).length ? `<details><summary>Where the facts came from</summary>${d.sources.map((s) => `<div class="src">${esc(s)}</div>`).join('')}</details>` : ''}
      <div class="row"><button class="primary" data-keep="${q.id}">Keep this version</button><span class="muted small">Written by ${esc(d.model || 'AI')}. Change anything that isn't right.</span></div></details>`;
  }
  async function draft(setId, qId) {
    loading[qId] = true; render();
    const r = await api.iv.draftAnswer(setId, qId);
    delete loading[qId];
    if (!r.ok) { render(); warn(r.error); return; }
    render(r.state);
  }
  $('ivGuess').addEventListener('click', async () => {
    const cur = iv(); if (!cur) return;
    $('ivGuess').disabled = true; $('ivGuessState').textContent = `Thinking of likely questions...${window.RM?.S?.useCodex ? ' Codex can take up to a minute.' : ''}`;
    const r = await api.iv.guess(cur.id);
    $('ivGuess').disabled = false;
    $('ivGuessState').textContent = r.ok ? `Added questions (by ${r.model}). Common questions, not leaked ones.` : '';
    if (!r.ok) { warn(r.error); return; } render(r.state);
  });
  // Sample answers for every question that doesn't have one yet. Saved, so they also show instantly in a live call.
  async function prepareAll(ivId, stateEl, btn) {
    btn.disabled = true; stateEl.textContent = 'Starting...';
    const r = await api.iv.prepare(ivId);
    btn.disabled = false;
    if (!r.ok) { warn(r.error); stateEl.textContent = ''; return; }
    stateEl.textContent = r.total ? `Done: ${r.done} of ${r.total} sample answers written${r.model ? ` by ${r.model}` : ''}. Read them in Questions and answers.` : 'Every question already has a sample answer.';
    render(r.state);
  }
  let prepEl = null;
  api.onPrep((p) => { if (!prepEl) return; if (p.error) warn(p.error); else if (!p.finished) prepEl.textContent = `Writing sample answer ${p.done + 1} of ${p.total}...`; });
  $('ivDraftAll').addEventListener('click', () => { const cur = iv(); if (cur) { prepEl = $('ivGuessState'); prepareAll(cur.id, prepEl, $('ivDraftAll')); } });
  $('livePrep').addEventListener('click', () => {
    const cur = iv(); if (!cur) { $('livePrepState').textContent = 'Add an interview in Questions and answers first.'; return; }
    prepEl = $('livePrepState'); prepareAll(cur.id, prepEl, $('livePrep'));
  });
  $('ivPracticeAll').addEventListener('click', () => { const cur = iv(); if (cur) practice(cur.id); });
  $('ivAddQs').addEventListener('click', async () => {
    const t = $('ivPaste').value.trim(); if (!t || !iv()) return;
    render(await api.iv.addQuestions(iv().id, t)); $('ivPaste').value = '';
  });

  // ---------- tech questions and resume roast ----------
  function renderDrill(kind) {
    const set = (ST.drills || {})[kind]; const box = $(`${kind}List`);
    if (!set || !set.questions.length) { box.innerHTML = `<div class="card muted">No questions yet. Click "${kind === 'tech' ? 'Get tech questions' : 'Roast my resume'}".</div>`; return; }
    renderQuestions(set, box, kind);
  }
  async function getDrill(kind) {
    const btn = $(`${kind}Get`); const state = $(`${kind}State`);
    if (kind === 'roast' && !(window.RM.S.resumeText || '').trim() && !(window.RM.S.factSheet || '').trim()) { warn('Paste your resume in the box first.'); return; }
    btn.disabled = true; state.textContent = `Writing questions...${window.RM?.S?.useCodex ? ' Codex can take up to a minute.' : ''}`;
    const r = await api.iv.drill(kind);
    btn.disabled = false; state.textContent = r.ok ? `Added by ${r.model}.` : '';
    if (!r.ok) { warn(r.error); return; }
    render(r.state);
  }
  $('techGet').addEventListener('click', () => getDrill('tech'));
  $('roastGet').addEventListener('click', async () => { await window.RM.save({ resumeText: $('resumeText').value }); getDrill('roast'); });
  $('techPractice').addEventListener('click', () => practice('tech'));
  $('roastPractice').addEventListener('click', () => practice('roast'));

  // ---------- my stories ----------
  function renderStories() {
    const list = ST.stories || [];
    $('ivStories').innerHTML = list.map((s) => `<div class="card story" data-st="${s.id}">
      <div class="qrow"><div class="grow"><h3>${esc(s.title)}</h3><div class="qsrc">${[...(s.tags || []), s.kept && '✓ Kept'].filter(Boolean).map(esc).join(' · ')}</div></div>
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

  // ---------- new interview ----------
  function clearForm() { ['ivCompany', 'ivRole', 'ivPosting', 'ivInterviewer'].forEach((k) => { $(k).value = ''; }); }
  function startNew() {
    editing = true; clearForm(); $('ivCreate').textContent = 'Start practicing';
    if (ST) render(); $('ivCompany').focus(); window.refreshAttach && window.refreshAttach('posting');
  }
  document.querySelectorAll('#ivSubnav button').forEach((b) => b.addEventListener('click', () => sub(b.dataset.sub)));
  $('ivCreate').addEventListener('click', async () => {
    const company = $('ivCompany').value.trim(); if (!company) { $('ivCompany').focus(); return; }
    const data = { company, stage: $('ivStage').value, role: $('ivRole').value.trim(), posting: $('ivPosting').value.trim(), interviewer: $('ivInterviewer').value.trim() };
    const isEdit = $('ivCreate').textContent === 'Save details' && iv();
    if (isEdit) data.id = iv().id;
    editing = false; $('ivCreate').textContent = 'Start practicing';
    const st = await api.iv.save(data); pset = st.activeInterview; psetChosen = false; render(st);
    window.refreshAttach && window.refreshAttach('posting');
    if (!isEdit) $('ivGuess').click(); // start with likely questions right away, so practice can begin
  });
  $('ivEdit').addEventListener('click', () => {
    const cur = iv(); editing = true;
    $('ivCompany').value = cur.company; $('ivStage').value = cur.stage; $('ivRole').value = cur.role || '';
    $('ivPosting').value = cur.posting || ''; $('ivInterviewer').value = cur.interviewer || '';
    $('ivCreate').textContent = 'Save details'; render(); window.refreshAttach && window.refreshAttach('posting');
  });

  // Used by the sidebar and the Home screen.
  window.IV = {
    sub,
    // Which interview the Relevant notes box belongs to: the one you're editing, or '' for a new one.
    postingId: () => ($('ivCreate').textContent === 'Save details' && iv() ? iv().id : ''),
    reload: async (ivId) => { const st = await api.iv.state(); if (ivId) { pset = ivId; psetChosen = false; } render(st); },
    startNew: () => { if (!ST) { api.iv.state().then((st) => { ST = st; startNew(); }); return; } startNew(); },
  };
  sub('practice');
  api.iv.state().then(render);
})();

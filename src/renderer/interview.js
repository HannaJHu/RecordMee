// Practice pages: Practice, Questions and answers, Tech questions, Resume roast, My stories.
// Practice out loud, get one fix, see a sample answer, keep your best version. The app learns your style as you go.
(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.rm;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TYPE_NAMES = { intro: 'Tell me about yourself', behavioral: 'Behavioral (STAR)', project: 'Project deep dive', technical: 'Technical', motivation: 'Why this company', logistics: 'Logistics', weakness: 'Weakness or failure', general: 'General' };
  const SRC = { guide: 'From your prep guide', mine: 'Added by you', ai: 'Suggested by AI', followup: 'Follow-up', heard: 'Asked in a real call', tech: 'Tech question', roast: 'Resume roast' };
  const TOPIC = { resume: 'My projects', ee: 'EE fundamentals', embedded: 'Embedded and firmware', job: 'For my interview' };
  const DRILL_NAMES = { tech: 'Tech questions', roast: 'Resume roast' };

  let ST = null; let editing = false; let currentQ = ''; let pset = ''; let psetChosen = false; let page = 'practice';
  const loading = {}; // questions with an AI draft on the way
  const editQ = {}; // kept answers you are editing
  const fresh = {}; // samples written just now (shown open)
  let techIv = ''; // the interview whose job description "Matched to this interview" uses
  let WR = { list: [], chosen: '' }; // the AIs you can pick to write sample answers
  async function loadWriters() { try { WR = await api.iv.writers(); } catch { /* keep the old list */ } render(); }
  const writerSelect = () => `<select class="writerpick" title="Which AI writes the sample answer"><option value="">Automatic (free AI first)</option>${WR.list.map((w) => `<option value="${esc(w.id)}" ${w.id === WR.chosen ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}${WR.chosen && !WR.list.some((w) => w.id === WR.chosen) ? `<option value="${esc(WR.chosen)}" selected>${esc(WR.chosen)} (no key yet)</option>` : ''}</select>`;

  const iv = () => ST && ST.interviews.find((x) => x.id === ST.activeInterview);
  // The interview of the call going on now ('' when none, or Just practice).
  const liveNow = () => (ST && ST.inCall && ST.callPick ? ST.callPick.ivId : '');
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
    // Back to My interviews, then your most recent open interviews to jump between.
    const open = ST.interviews.filter((x) => !['done', 'rejected', 'offer'].includes(x.status));
    const recent = [...open.filter((x) => x.id === ST.activeInterview), ...open.filter((x) => x.id !== ST.activeInterview)].slice(0, 4);
    $('ivList').innerHTML = ST.interviews.length ? `<button class="ghost small ivback" data-back="1">← My interviews</button>${recent.length ? '<span class="muted small ivrecent">Recent</span>' : ''}`
      + recent.map((x) => `<button class="ivchip ${x.id === ST.activeInterview && !editing ? 'on' : ''}" data-iv="${x.id}">${x.id === liveNow() ? '<i class="livedot"></i>' : ''}${esc(x.company)} · ${esc(ST.stages[x.stage] || x.stage)}</button>`).join('') : '';
    $('ivList').querySelector('[data-back]')?.addEventListener('click', () => { if (formOnList()) cancelNew(); window.RM.showTab('interviews'); });
    $('ivList').querySelectorAll('[data-iv]').forEach((b) => b.addEventListener('click', async () => {
      editing = false; $('ivCreate').textContent = 'Create interview';
      pset = b.dataset.iv; psetChosen = false; render(await api.iv.setActive(b.dataset.iv));
    }));
    const cur = iv();
    $('ivNew').hidden = Boolean(cur) && !editing;
    $('ivMain').hidden = !cur || editing;
    const qTools = document.querySelector('#sub-questions > .card'); if (qTools) qTools.hidden = !cur || editing; // no question tools until the interview is saved
    $('ivNotesCard').hidden = !cur || editing;
    $('ivQList').hidden = editing; // a new interview has no questions yet: don't show the old one's
    if (cur) {
      $('ivTitle').textContent = `${cur.company}${cur.role ? `, ${cur.role}` : ''}`;
      $('ivProgress').textContent = progressText(cur.stage, ST.progress[cur.id] || {});
      $('ivRoundType').value = cur.roundType || '';
      $('ivPdfTop').hidden = !cur.questions.length;
      const short = String(cur.company || '').split(/\s*\(/)[0].trim();
      $('ivPaste').placeholder = `${short ? `Why ${short}?` : 'Why this company?'}\nTell me about a time you failed.\nOr paste a whole prep guide (### Q: blocks) to bring in its answers too.`;
      renderQuestions(cur, $('ivQList'), cur.id);
      const live = liveNow() === cur.id;
      $('ivLiveNow').innerHTML = live ? '<i class="livedot"></i>Live now' : 'This call is happening now';
      $('ivLiveNow').title = live ? 'This call is for this interview' : ST.inCall ? 'Switch the call to this interview' : 'Start a call for this interview';
      $('ivLiveNow').classList.toggle('islive', live);
      $('ivPdfRow').hidden = !cur.questions.length || editing;
      renderRound(cur); renderAsk(cur);
      if (document.activeElement !== $('ivNotes') && $('ivNotes').dataset.iv !== cur.id) { $('ivNotes').value = cur.notes || ''; $('ivNotes').dataset.iv = cur.id; }
      if (document.activeElement !== $('ivRules') && $('ivRules').dataset.iv !== cur.id) { $('ivRules').value = cur.rules || ''; $('ivRules').dataset.iv = cur.id; }
    } else $('ivQList').innerHTML = '';
    renderDrill('tech'); renderDrill('roast');
    renderCards(); renderLivePick();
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
    if (['questions', 'tech', 'roast'].includes(name)) loadWriters(); // keys may have changed in Settings
  }

  // ---------- practice ----------
  function practiceSet() { return setObj(pset); }
  function question() { return practiceSet()?.questions.find((q) => q.id === currentQ); }

  function renderPractice() {
    const sets = [...ST.interviews.map((x) => [x.id, `${x.company} · ${ST.stages[x.stage] || x.stage}`]), ['tech', 'Tech questions'], ['roast', 'Resume roast']];
    const opt = ([id, name]) => `<option value="${id}">${esc(name)}${(setObj(id)?.questions.length || 0) ? '' : ' (no questions yet)'}</option>`;
    $('ivSet').innerHTML = `${ST.interviews.length ? `<optgroup label="My interviews">${sets.filter(([id]) => !DRILL_NAMES[id]).map(opt).join('')}</optgroup>` : ''}<optgroup label="Other practice">${sets.filter(([id]) => DRILL_NAMES[id]).map(opt).join('')}</optgroup>`;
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
    showQuestion(); renderNextList(qs);
  }
  // Practice these next: low scores or missed parts on the last try, and real-call questions with no kept answer.
  function renderNextList(qs) {
    const avg = (s) => { const v = Object.values(s || {}).map(Number).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
    const items = [];
    for (const q of qs) {
      const last = q.attempts[q.attempts.length - 1];
      if (last) {
        const a = avg(last.scores); const missed = (last.beats || []).filter((b) => !b.hit).length;
        if ((a && a < 3.5) || missed >= 2) items.push({ q, why: a && a < 3.5 ? `Last score ${a.toFixed(1)} of 5` : `Missed ${missed} parts last time`, rank: (a || 3) - missed * 0.3 });
      } else if ((q.heardIn || []).length && !q.answer?.approved) items.push({ q, why: `Asked in a real call, no answer kept`, rank: 1 });
    }
    items.sort((a, b) => a.rank - b.rank);
    $('ivNextCard').hidden = !items.length;
    $('ivNextList').innerHTML = items.slice(0, 5).map((x) => `<button class="nextq" data-nextq="${x.q.id}"><b>${esc(x.q.text)}</b><span class="muted small">${esc(x.why)}</span></button>`).join('');
    $('ivNextList').querySelectorAll('[data-nextq]').forEach((b) => b.addEventListener('click', () => {
      if (recording) return;
      currentQ = b.dataset.nextq; $('ivPick').value = currentQ; $('ivResult').innerHTML = ''; showQuestion();
      if ($('ivAutoRead').checked) speak(question().text); $('ivQ').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }
  function showQuestion() {
    const q = question();
    $('ivQ').textContent = q ? q.text : '';
    $('ivQMeta').textContent = q ? `${TYPE_NAMES[q.type] || q.type} · aim for ${fmt(target(q)[0])} to ${fmt(target(q)[1])}${q.answer?.approved ? ' · you kept an answer for this' : q.draft?.fromCall ? ' · has what you said in a call (not checked yet)' : q.draft ? ' · has a sample answer' : ''}` : '';
    $('ivRec').disabled = !q; $('ivPoints').disabled = !q;
    $('ivPointsBox').hidden = true; $('ivPointsBox').innerHTML = '';
    // Your own kept answer, so practice starts from what you wrote. Closed, so you can try without looking first.
    const a = q?.answer?.approved ? q.answer : null;
    $('ivMine').hidden = !a;
    $('ivMineBody').innerHTML = a ? `<ul class="cues">${a.cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>${a.number ? `<p class="small">Key number: <b>${esc(a.number)}</b></p>` : ''}${a.full ? `<p class="fullans">${esc(a.full)}</p>` : ''}<p class="muted small">Your coaching compares your try with this answer.</p>` : '';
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
  let recording = false; let starting = false; let started = 0; let tick = null; let recQ = null; let recSet = '';
  const meter = (speaker, level) => { if (speaker === 'me') $('ivMeter').style.setProperty('--lv', `${Math.round(level * 100)}%`); };
  $('ivRec').addEventListener('click', async () => {
    if (starting) return; // a second click while the mic is still starting
    if (!recording) {
      const q = question(); if (!q) return;
      speechSynthesis.cancel();
      starting = true; $('ivRec').textContent = 'Starting your mic...';
      try {
        // The speech service and the mic start together (see startMic in panel.js).
        if (!(await window.startMic(meter, 'practice'))) { $('ivRec').textContent = 'Start answering'; return; }
      } finally { starting = false; }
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

  const TIPS = { Situation: 'Where and when. One or two sentences of background.', Task: 'What your job was, or the goal.', Action: 'What YOU did, step by step. The biggest part.', Result: 'What changed, with a number if you have one.',
    Present: 'Who you are now.', Past: 'What you did before that led here.', Future: 'What you want next, and why this job.', Answer: 'The direct answer, said first.', Reasoning: 'Why it is true, step by step.',
    Assumptions: 'What you took for granted, said out loud.', Tradeoffs: 'What you gave up, and why it was worth it.', Check: 'How you would test that the answer is right.', Ownership: 'The part you personally did.', Proof: 'How you know the number is real.' };
  function showResult(q, setId, said, seconds, r) {
    const [lo, hi] = target(q);
    const technical = q.type === 'technical';
    const timeNote = seconds < lo ? `a bit short (${fmt(seconds)}, aim for ${fmt(lo)} to ${fmt(hi)})` : seconds > hi ? `a bit long (${fmt(seconds)}, aim for ${fmt(lo)} to ${fmt(hi)})` : `a good length (${fmt(seconds)})`;
    const fillers = Object.entries(r.fillers || {}).map(([w, n]) => `${w} ${n}`).join(', ');
    const sample = q.answer?.full || q.draft?.full || '';
    const SC = { answered: 'Answered it', structure: 'Structure', specific: 'Specific', impact: 'Impact', delivery: 'Delivery' };
    const scores = r.scores && typeof r.scores === 'object' ? Object.entries(SC).filter(([k]) => r.scores[k]) : [];
    $('ivResult').innerHTML = `<div class="card">
      ${(r.fixed || []).length ? `<div class="fixedpills"><span class="muted small">What you fixed</span>${r.fixed.map((f) => `<span class="fixedpill">✓ ${esc(f)}</span>`).join('')}</div>` : ''}
      ${scores.length ? `<div class="scores">${scores.map(([k, n]) => { const v = Math.max(1, Math.min(5, Math.round(Number(r.scores[k]) || 0))); return `<div class="score s${v}"><b>${v}<i>/5</i></b><span>${n}</span></div>`; }).join('')}</div>` : ''}
      <div class="beats">${(r.beats || []).map((b) => `<span class="beat ${b.hit ? 'hit' : ''}"${TIPS[b.name] ? ` data-tip="${esc(TIPS[b.name])}"` : ''}>${b.hit ? '✓' : '○'} ${esc(b.name)}</span>`).join('')}</div>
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
      $('ivLive').textContent = 'Keeping it and rewriting your key points...';
      const rc = await api.iv.cues(setId, q.id, full); // key points that match the new version
      const cues = rc.ok && rc.cues.length ? rc.cues : cueLines(full);
      // Kept answers also teach the AI how you talk (the app saves it as a voice sample).
      render(await api.iv.keep(setId, q.id, { cues, number: q.answer?.number || '', storyId: q.answer?.storyId || '', full, by: 'From practice' }));
      $('ivLive').textContent = 'Kept. Your cue card is updated, and the AI learned from how you said it.';
    });
  }
  // A quick cue card from a full answer: the first few words of each sentence.
  const cueLines = (full) => full.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 5).map((s) => s.split(/\s+/).slice(0, 6).join(' ').replace(/[,.;]$/, ''));

  // ---------- question lists (an interview, tech questions, resume roast) ----------
  // How likely a question is: it matches the job post, or they asked it in real calls.
  const STOP = new Set('about would could should their there which where what when your yours with from have this that tell describe time give example experience project work team'.split(' '));
  const keys = (t) => [...new Set(String(t).toLowerCase().match(/[a-z][a-z0-9+-]{4,}/g) || [])].filter((w) => !STOP.has(w));
  function oddsTags(q, set) {
    const out = []; const post = String(set.posting || '').toLowerCase();
    if (post) { const k = keys(q.text); const hit = k.filter((w) => post.includes(w)).length; if (hit >= 2 || (k.length === 1 && hit === 1)) out.push('In the job post'); }
    const n = (q.heardIn || []).length; if (n) out.push(n === 1 ? 'Asked in 1 call' : `Asked in ${n} calls`);
    return out;
  }
  let qFilter = 'all'; // All / Need an answer / Kept, above the question list
  function renderQuestions(set, box, setId) {
    const isKept = (q) => Boolean(q.answer?.approved);
    const shown = set.questions.filter((q) => qFilter === 'all' || (qFilter === 'kept' ? isKept(q) : !isKept(q)));
    box.innerHTML = shown.length ? shown.map((q) => {
      const a = q.answer?.approved ? q.answer : null; const d = q.draft || null;
      const type = TYPE_NAMES[q.type] || q.type;
      const typeShown = type && !q.text.toLowerCase().includes(type.toLowerCase()) ? type : '';
      const odds = oddsTags(q, set);
      return `<div class="card"><div class="qrow"><div class="grow"><b>${esc(q.text)}</b>${odds.map((t) => `<i class="oddstag">${esc(t)}</i>`).join('')}
        <div class="qsrc" style="margin-top:6px">${[typeShown, q.source === 'heard' && (q.heardIn || []).length ? '' : SRC[q.source] || q.source, q.topic && TOPIC[q.topic], a && '✓ Answer kept', d && (d.fromCall ? 'What you said in the call, not checked yet' : a ? 'New sample ready' : 'Sample answer ready'), q.attempts.length && plural(q.attempts.length, 'try').replace('trys', 'tries')].filter(Boolean).map(esc).join(' · ')}</div></div>
        <div class="row" style="margin:0">${a ? '' : `<button class="ghost" data-own="${q.id}">Write my own</button>`}<button class="ghost" data-draft="${q.id}" ${loading[q.id] ? 'disabled' : ''}>${a || d ? 'Write a new sample' : 'Write a sample answer'}</button><button class="ghost" data-prac="${q.id}">Practice</button><button class="linkbtn small qremove" data-del="${q.id}" title="Remove this question">Remove</button></div></div>
        ${loading[q.id] ? `<p class="muted">Writing a new sample answer from your facts, files and stories... ${(WR.chosen === 'codex' || (!WR.chosen && window.RM?.S?.useCodex)) ? '(Codex can take up to a minute.)' : ''}</p>` : ''}
        ${editQ[q.id] ? editorHtml(q, a || { cues: [], number: '', full: '' }, 'kept') : a ? keptHtml(q, a) : ''}
        ${(q.history || []).length ? historyHtml(q) : ''}
        ${d && !loading[q.id] ? editorHtml(q, d, 'draft') : ''}</div>`;
    }).join('') : set.questions.length ? `<p class="muted qnone">${qFilter === 'kept' ? 'No kept answers yet.' : 'Every question has an answer you kept.'}</p>` : '';
    if (set.questions.length) {
      const n = { all: set.questions.length, need: set.questions.filter((q) => !isKept(q)).length, kept: set.questions.filter(isKept).length };
      const seg = [['all', 'All'], ['need', 'Need an answer'], ['kept', 'Kept']].map(([k, t]) => `<button data-qf="${k}" class="${qFilter === k ? 'on' : ''}">${t} ${n[k]}</button>`).join('');
      box.insertAdjacentHTML('afterbegin', `<div class="card qtools"><div class="seg qfilter" role="group" aria-label="Show questions">${seg}</div><span class="grow"></span><div class="row writerrow"><span class="muted small">Sample answers written by</span>${writerSelect()}</div></div>`);
      box.querySelectorAll('[data-qf]').forEach((b) => b.addEventListener('click', () => { qFilter = b.dataset.qf; renderQuestions(set, box, setId); }));
    }
    box.querySelectorAll('select.writerpick').forEach((sel) => sel.addEventListener('change', () => {
      WR.chosen = sel.value; document.querySelectorAll('select.writerpick').forEach((x) => { x.value = sel.value; });
      window.RM.save({ sampleWriter: sel.value });
    }));
    box.querySelectorAll('[data-again]').forEach((b) => b.addEventListener('click', () => draft(setId, b.dataset.again)));
    box.querySelectorAll('[data-draft]').forEach((b) => b.addEventListener('click', () => draft(setId, b.dataset.draft)));
    box.querySelectorAll('[data-prac]').forEach((b) => b.addEventListener('click', () => practice(setId, b.dataset.prac)));
    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => render(await api.iv.removeQuestion(setId, b.dataset.del))));
    box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { editQ[b.dataset.edit] = true; render(); }));
    box.querySelectorAll('[data-own]').forEach((b) => b.addEventListener('click', () => { editQ[b.dataset.own] = true; render(); const t = document.querySelector(`.ed[data-q="${b.dataset.own}"][data-kind="kept"] .dfull`); if (t) t.focus(); }));
    // Go back to an earlier version. The current one moves into the history, so nothing is lost.
    box.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
      const [id, i] = b.dataset.restore.split('|'); const q = set.questions.find((x) => x.id === id); const h = q?.history?.[Number(i)]; if (!h) return;
      render(await api.iv.keep(setId, id, { ...h, by: h.by || '', keepDraft: true }));
    }));
    box.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => { delete editQ[b.dataset.cancel]; render(); }));
    box.querySelectorAll('[data-drop]').forEach((b) => b.addEventListener('click', async () => { delete fresh[b.dataset.drop]; render(await api.iv.dropDraft(setId, b.dataset.drop)); }));
    // Save what you typed in a sample answer right away, so nothing is lost if you leave before keeping it.
    box.querySelectorAll('.ed[data-kind="draft"]').forEach((ed) => ed.querySelectorAll('textarea, input').forEach((el) => el.addEventListener('change', async () => {
      const st = await api.iv.editDraft(setId, ed.dataset.q, edFields(ed)); if (st) ST = st;
    })));
    box.querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', async () => {
      const ed = b.closest('.ed'); const id = ed.dataset.q; const q = set.questions.find((x) => x.id === id);
      const f = edFields(ed); if (!f.full && !f.cues.length) { warn('Write your answer first.'); return; }
      const from = ed.dataset.kind === 'kept' ? q?.answer : q?.draft;
      if (!f.cues.length) f.cues = cueLines(f.full);
      delete editQ[id]; delete fresh[id];
      render(await api.iv.keep(setId, id, { ...f, storyId: from?.storyId || '', keepDraft: ed.dataset.kind === 'kept', by: ed.dataset.kind === 'kept' ? 'Me' : (q?.draft?.model || 'AI sample') }));
    }));
    // Rewrite key points: an AI sums up the full answer into short cue lines.
    box.querySelectorAll('[data-recue]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.recue; const ed = b.closest('.ed'); const q = set.questions.find((x) => x.id === id);
      const full = ed ? ed.querySelector('.dfull').value.trim() : q?.answer?.full || '';
      if (!full) { warn('Write the full answer first. The key points are made from it.'); return; }
      const label = b.textContent; b.disabled = true; b.textContent = 'Rewriting...';
      const r = await api.iv.cues(setId, id, full);
      b.disabled = false; b.textContent = label;
      if (!r.ok) { warn(r.error); return; }
      if (ed) {
        ed.querySelector('.dcues').value = r.cues.join('\n');
        if (r.number && !ed.querySelector('.dnum').value.trim()) ed.querySelector('.dnum').value = r.number;
        ed.querySelector('.dcues').dispatchEvent(new Event('change'));
        const note = ed.querySelector('.ednote'); if (note) note.textContent = 'Key points rewritten. Check them, then click Keep.';
      } else {
        const a = q.answer; render(await api.iv.keep(setId, id, { cues: r.cues, number: a.number || r.number || '', storyId: a.storyId || '', full: a.full, keepDraft: true }));
      }
    }));
  }
  // Earlier kept versions of an answer, newest first, with a button to bring one back.
  function historyHtml(q) {
    const when = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'earlier');
    return `<details class="history"><summary>Earlier versions (${q.history.length})</summary>${q.history.map((h, i) => `<div class="hist">
      <div class="muted small">${esc(when(h.keptAt))}${h.by ? ` · ${esc(h.by)}` : ''}</div>
      <p class="fullans">${esc(h.full || h.cues.join(' · '))}</p>
      <button class="ghost" data-restore="${q.id}|${i}">Use this version again</button></div>`).join('')}</details>`;
  }
  const edFields = (ed) => ({ cues: ed.querySelector('.dcues').value.split('\n').map((x) => x.trim()).filter(Boolean), number: ed.querySelector('.dnum').value.trim(), full: ed.querySelector('.dfull').value.trim() });
  // Your kept answer: key points on top, the full answer below, and buttons to change it.
  function keptHtml(q, a) {
    const cues = a.cues || [];
    return `<details class="kept keptfold"><summary><span class="keptline"><b>My answer</b> · ${esc(cues.join(' · ') || (a.full || '').slice(0, 140))}</span><span class="keptshow">Show my answer</span></summary>
      <p class="muted small" style="margin:12px 0 4px">Key points</p>
      <ul class="cues">${cues.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>${a.number ? `<p class="small">Key number <b>${esc(a.number)}</b></p>` : ''}
      ${a.full ? `<details><summary>Full answer</summary><p class="fullans">${esc(a.full)}</p></details>` : ''}
      <div class="row"><button class="ghost" data-edit="${q.id}">Edit this</button><button class="ghost" data-recue="${q.id}" ${a.full ? '' : 'disabled title="Add a full answer first"'}>Rewrite key points</button></div></details>`;
  }
  // An answer you can change: a new AI sample (kind "draft") or your kept answer (kind "kept").
  function editorHtml(q, d, kind) {
    const kept = kind === 'kept'; const hasKept = Boolean(q.answer?.approved);
    const title = kept ? 'Edit your answer' : d.fromCall ? 'What you said in the call, not checked yet (fix it and click Keep to use it in calls)' : hasKept ? 'New sample answer (compare it with yours, then keep the one you like)' : 'Sample answer (read it, then say it your own way)';
    const body = `<div class="ed" data-q="${q.id}" data-kind="${kind}">
      <label>Full answer${kept ? ' (write it the way you would say it)' : ''}<textarea class="dfull" rows="9">${esc(d.full || '')}</textarea></label>
      <label>Key points (what you glance at, one per line)<textarea class="dcues" rows="5">${esc((d.cues || []).join('\n'))}</textarea></label>
      <label>Key number<input class="dnum" value="${esc(d.number || '')}"></label>
      ${!kept && (d.unchecked || []).length ? `<p class="small" style="color:var(--warn)">Check these numbers, they're not in your notes: ${d.unchecked.map(esc).join(', ')}</p>` : ''}
      ${!kept && (d.sources || []).length ? `<details><summary>Where the facts came from</summary>${d.sources.map((x) => `<div class="src">${esc(x)}</div>`).join('')}</details>` : ''}
      <div class="row"><button class="primary" data-keep="${q.id}">${kept ? 'Save my answer' : hasKept ? 'Keep this one instead' : 'Keep this version'}</button>
        <button class="ghost" data-recue="${q.id}">Rewrite key points</button>
        ${kept ? `<button class="ghost" data-cancel="${q.id}">Cancel</button>` : `<button class="ghost" data-again="${q.id}" title="Don't like it? Write a different one. Pick the AI at the top of the list.">Write another one</button>${hasKept || d.fromCall ? `<button class="ghost" data-drop="${q.id}">Throw it away</button>` : ''}`}
        <span class="muted small ednote">${kept ? 'Changed the full answer? Click Rewrite key points to update the bullets.' : d.fromCall ? 'From the call transcript, so words and names may be wrong. Not used in live calls until you keep it.' : `Written by ${esc(d.model || 'AI')}. Your changes save as you type.`}</span></div></div>`;
    return kept ? `<div class="kept">${body}</div>` : `<details class="draftbox" ${fresh[q.id] || !hasKept ? 'open' : ''} style="margin-top:10px"><summary>${title}</summary>${body}</details>`;
  }
  async function draft(setId, qId) {
    loading[qId] = true; render();
    const r = await api.iv.draftAnswer(setId, qId, WR.chosen);
    delete loading[qId];
    if (!r.ok) { render(); warn(r.error); return; }
    fresh[qId] = true; render(r.state);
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
    stateEl.textContent = r.total ? `Done: ${r.done} of ${r.total} sample answers written${r.model ? ` by ${r.model}` : ''}. Read them in Interview questions.` : 'Every question already has a sample answer.';
    render(r.state);
  }
  let prepEl = null;
  api.onPrep((p) => { if (!prepEl) return; if (p.error) warn(p.error); else if (!p.finished) prepEl.textContent = `Writing sample answer ${p.done + 1} of ${p.total}...`; });
  // ---------- rounds: how did it go? ----------
  const STATUS = { next: 'moved on', rejected: "didn't get it", offer: 'got an offer' };
  function renderRound(cur) {
    const rounds = cur.rounds || [];
    const done = cur.status === 'rejected' || cur.status === 'offer';
    // Oldest first, like a path: Recruiter ✓ → Technical ✓ → Final (now)
    const name = (st) => esc(ST.stages[st] || st);
    const steps = rounds.map((r) => `<span class="rstep ${r.outcome}" title="${name(r.stage)} ${STATUS[r.outcome]}">${name(r.stage)} ${r.outcome === 'rejected' ? '✗' : '✓'}</span>`);
    if (!done) steps.push(`<span class="rstep now">${name(cur.stage)} (now)</span>`);
    if (cur.status === 'offer') steps.push('<span class="rstep offer">Offer 🎉</span>');
    $('ivRoundState').innerHTML = steps.join('<span class="rarrow" aria-hidden="true">→</span>');
    $('ivRound').querySelectorAll('[data-outcome]').forEach((b) => { b.hidden = done && b.dataset.outcome !== cur.status; b.classList.toggle('on', done ? b.dataset.outcome === cur.status : false); b.disabled = done; });
    $('ivUndo').hidden = !rounds.length;
    if (pickFor !== cur.id) $('ivNextPick').hidden = true; // the picker belongs to the interview you opened it on
  }
  let pickFor = '';
  $('ivUndo').addEventListener('click', async () => { const cur = iv(); if (cur) { $('ivNextPick').hidden = true; render(await api.iv.outcome(cur.id, 'undo')); } });
  $('ivRound').querySelectorAll('[data-outcome]').forEach((b) => b.addEventListener('click', async () => {
    const cur = iv(); if (!cur) return;
    if (b.dataset.outcome !== 'next') {
      render(await api.iv.outcome(cur.id, b.dataset.outcome));
      if (b.dataset.outcome === 'offer') window.celebrate && window.celebrate({ title: 'You got the job!', text: `Congratulations on ${cur.company}! You earned every bit of this.` });
      return;
    }
    const keys = Object.keys(ST.stages); const next = keys[Math.min(keys.indexOf(cur.stage) + 1, keys.length - 1)];
    $('ivNextStage').innerHTML = keys.map((k) => `<option value="${k}" ${k === next ? 'selected' : ''}>${esc(ST.stages[k])}</option>`).join('');
    $('ivNextPick').hidden = false; pickFor = cur.id;
  }));
  $('ivNextCancel').addEventListener('click', () => { $('ivNextPick').hidden = true; });
  // Next round: same interview, answers and notes carry over, then likely questions for the new round.
  $('ivNextGo').addEventListener('click', async () => {
    const cur = iv(); if (!cur) return; $('ivNextPick').hidden = true;
    const stage = $('ivNextStage').value;
    render(await api.iv.outcome(cur.id, 'next', stage)); go('questions');
    window.celebrate && window.celebrate({ title: 'Congratulations!', text: `You made it to the ${ST.stages[stage] || 'next round'} at ${cur.company}. All that prep paid off!` });
    $('ivGuess').click();
  });
  // ---------- questions I'll ask them ----------
  function renderAsk(cur) {
    const list = cur.askThem || [];
    $('ivAskList').innerHTML = list.length ? list.map((a) => `<div class="askrow"><span>${esc(a.text)}</span><button class="ghost small" data-askdel="${a.id}" title="Remove">×</button></div>`).join('') : '<p class="muted small">None yet. Add your own, or click Suggest questions.</p>';
    $('ivAskList').querySelectorAll('[data-askdel]').forEach((b) => b.addEventListener('click', async () => {
      const c = iv(); render(await api.iv.save({ id: c.id, askThem: (c.askThem || []).filter((x) => x.id !== b.dataset.askdel) }));
    }));
  }
  $('ivAskNew').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return; const t = $('ivAskNew').value.trim(); const c = iv(); if (!t || !c) return;
    $('ivAskNew').value = ''; render(await api.iv.save({ id: c.id, askThem: [...(c.askThem || []), { id: `a${Date.now().toString(36)}`, text: t }] }));
  });
  $('ivAskSuggest').addEventListener('click', async () => {
    const c = iv(); if (!c) return; $('ivAskSuggest').disabled = true; $('ivAskState').textContent = 'Thinking of good questions...';
    const r = await api.iv.askThem(c.id); $('ivAskSuggest').disabled = false;
    $('ivAskState').textContent = r.ok ? `Added by ${r.model}. Remove any you don't like.` : '';
    if (!r.ok) { warn(r.error); return; } render(r.state);
  });

  // "This call is happening now": the same as Join call. It picks this interview in the Start call question.
  $('ivLiveNow').addEventListener('click', () => { const cur = iv(); if (cur && liveNow() !== cur.id) joinCall(cur.id); });
  const makePdf = async (btn) => {
    const cur = iv(); if (!cur) return;
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Making the PDF...';
    const r = await api.iv.pdf(cur.id);
    btn.disabled = false; btn.textContent = label;
    if (!r.ok) warn(r.error);
  };
  // My notes for this interview: saved a moment after you stop typing.
  let notesTimer = null;
  $('ivNotes').addEventListener('input', () => {
    const id = $('ivNotes').dataset.iv; if (!id) return;
    $('ivNotesSaved').textContent = 'Saving...'; clearTimeout(notesTimer);
    notesTimer = setTimeout(async () => {
      const st = await api.iv.save({ id, notes: $('ivNotes').value }); if (st) { ST = st; const c = ST.interviews.find((x) => x.id === id); if (c) c.notes = $('ivNotes').value; }
      $('ivNotesSaved').textContent = 'Saved. Sample answers and coaching read these notes too.';
    }, 700);
  });
  let rulesTimer = null;
  $('ivRules').addEventListener('input', () => {
    const id = $('ivRules').dataset.iv; if (!id) return;
    $('ivRulesSaved').textContent = 'Saving...'; clearTimeout(rulesTimer);
    rulesTimer = setTimeout(async () => {
      const st = await api.iv.save({ id, rules: $('ivRules').value }); if (st) { ST = st; }
      $('ivRulesSaved').textContent = 'Saved. Sample answers, coaching and live answers in this call all follow these rules.';
    }, 700);
  });
  // Likely technical questions: open Tech questions matched to this interview, and write a set right away.
  $('ivTechJD').addEventListener('click', async () => {
    const cur = iv(); if (!cur) return;
    techIv = cur.id;
    const job = document.querySelector('#techTopics input[value="job"]');
    if (job && !job.checked) { job.checked = true; job.dispatchEvent(new Event('change')); }
    go('tech'); render(); getDrill('tech');
  });
  $('ivPdfTop').addEventListener('click', () => makePdf($('ivPdfTop')));
  $('ivPdfBottom').addEventListener('click', () => makePdf($('ivPdfBottom')));
  $('ivDraftAll').addEventListener('click', () => { const cur = iv(); if (cur) { prepEl = $('ivGuessState'); prepareAll(cur.id, prepEl, $('ivDraftAll')); } });
  $('livePrep').addEventListener('click', () => {
    const cur = (ST && ST.interviews.find((x) => x.id === currentPick().ivId)) || iv(); if (!cur) { $('livePrepState').textContent = 'Add an interview in My interviews first.'; return; }
    prepEl = $('livePrepState'); prepareAll(cur.id, prepEl, $('livePrep'));
  });
  $('ivPracticeAll').addEventListener('click', () => { const cur = iv(); if (cur) practice(cur.id); });
  $('ivAddQs').addEventListener('click', async () => {
    const t = $('ivPaste').value.trim(); if (!t || !iv()) return;
    const st = await api.iv.addQuestions(iv().id, t); render(st); $('ivPaste').value = '';
    if (st.imported) warn(`Brought in ${st.imported.questions} questions with sample answers and ${st.imported.ask} questions to ask them. Keep the answers you like.`);
  });

  // ---------- tech questions and resume roast ----------
  function renderDrill(kind) {
    const set = (ST.drills || {})[kind]; const box = $(`${kind}List`);
    $(`${kind}Practice`).disabled = !(set && set.questions.length);
    if (kind === 'tech') {
      if (!ST.interviews.some((x) => x.id === techIv)) techIv = [liveNow(), ST.activeInterview, ST.interviews[0]?.id].find((id) => ST.interviews.some((x) => x.id === id)) || '';
      $('techIv').innerHTML = ST.interviews.length ? ST.interviews.map((x) => `<option value="${x.id}" ${x.id === techIv ? 'selected' : ''}>${esc(x.company)} · ${esc(ST.stages[x.stage] || x.stage)}</option>`).join('') : '<option value="">No interviews yet</option>';
    }
    if (!set || !set.questions.length) { box.innerHTML = `<div class="card muted">No questions yet. Click "${kind === 'tech' ? 'Get tech questions' : 'Roast my resume'}".</div>`; return; }
    renderQuestions(set, box, kind);
  }
  async function getDrill(kind) {
    const btn = $(`${kind}Get`); const state = $(`${kind}State`);
    if (kind === 'roast' && !(window.RM.S.resumeText || '').trim() && !(window.RM.S.factSheet || '').trim()) { warn('Paste your resume in the box first.'); return; }
    btn.disabled = true; state.textContent = `Writing questions...${window.RM?.S?.useCodex ? ' Codex can take up to a minute.' : ''}`;
    const r = await api.iv.drill(kind, kind === 'tech' ? techIv : '');
    btn.disabled = false; state.textContent = r.ok ? `Added by ${r.model}.` : '';
    if (!r.ok) { warn(r.error); return; }
    render(r.state);
  }
  $('techGet').addEventListener('click', () => getDrill('tech'));
  $('techIv').addEventListener('change', () => { techIv = $('techIv').value; });
  $('roastGet').addEventListener('click', async () => { await window.RM.save({ resumeText: $('resumeText').value }); getDrill('roast'); });
  $('techPractice').addEventListener('click', () => practice('tech'));
  $('roastPractice').addEventListener('click', () => practice('roast'));

  // ---------- my stories ----------
  function renderStories() {
    const list = ST.stories || [];
    $('ivStories').innerHTML = list.map((s) => `<div class="card story" data-st="${s.id}">
      <div class="qrow"><div class="grow"><h3>${esc(s.title)}</h3><div class="qsrc">${[...(s.tags || []), s.kept && '✓ Kept'].filter(Boolean).map(esc).join(' · ')}</div></div>
      <div class="row" style="margin:0"><button class="${s.kept ? 'ghost' : 'primary'}" data-skeep="${s.id}">${s.kept ? 'Save changes' : 'Keep this story'}</button><button class="linkbtn small" data-sdel="${s.id}">Remove</button></div></div>
      ${['situation', 'task', 'action', 'result'].map((k) => `<label>${k[0].toUpperCase() + k.slice(1)}<textarea data-f="${k}" rows="2">${esc(s[k])}</textarea></label>`).join('')}
      <label>Key number<input data-f="number" value="${esc(s.number || '')}"></label>
      ${(s.sources || []).length ? `<details><summary>Where the facts came from</summary>${s.sources.map((x) => `<div class="src">${esc(x)}</div>`).join('')}</details>` : ''}</div>`).join('');
    // A kept story: "Save changes" turns into the main button once you change something.
    $('ivStories').querySelectorAll('.story').forEach((box) => box.addEventListener('input', () => {
      const b = box.querySelector('[data-skeep]'); if (b) { b.classList.remove('ghost'); b.classList.add('primary'); }
    }));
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

  // ---------- My interviews: every interview, searchable, with a date and calendar buttons ----------
  const whenText = (w) => (w ? new Date(w).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No date yet');
  function renderCards() {
    if (!ST) return;
    const term = $('ivSearch').value.trim().toLowerCase();
    const at = (x) => (x.when ? +new Date(x.when) : Infinity);
    const list = ST.interviews.filter((x) => !term || [x.company, x.role, ST.stages[x.stage], x.notes, x.interviewer].join(' ').toLowerCase().includes(term))
      .sort((a, b) => ((a.status === 'done' || a.status === 'rejected') - (b.status === 'done' || b.status === 'rejected')) || at(a) - at(b));
    $('ivCards').innerHTML = list.length ? list.map((x) => {
      const p = ST.progress[x.id] || {};
      const roundNo = (x.rounds || []).filter((r) => r.outcome === 'next').length + 1;
      const badge = x.status === 'offer' ? '<i class="ivbadge offer">Offer 🎉</i>' : x.status === 'rejected' ? '<i class="ivbadge closed">Didn\'t move on</i>' : x.status === 'done' ? '<i class="ivbadge closed">Done</i>' : `<i class="ivbadge">Round ${roundNo} · ${esc(ST.stages[x.stage] || x.stage)}</i>`;
      const ready = p.questions ? Math.round(100 * (p.kept || 0) / p.questions) : 0;
      const ring = `<div class="ringwrap" title="${ready}% of questions have an answer you kept"><div class="ring"><svg viewBox="0 0 36 36" width="46" height="46"><circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--line)" stroke-width="3.5"/><circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${(ready * 0.974).toFixed(1)} 100" transform="rotate(-90 18 18)" ${ready ? '' : 'hidden'}/></svg><b>${ready}%</b></div><span class="ringlbl">answers ready</span></div>`;
      return `<div class="ivcard ${x.status === 'done' || x.status === 'rejected' ? 'isdone' : ''}">${ring}<div class="grow">
          <div class="t">${x.id === liveNow() ? '<i class="livedot"></i>' : ''}<button class="ivlink" data-openq="${x.id}" title="Open this interview"><b>${esc(x.company)}</b>${x.role ? `, ${esc(x.role)}` : ''}<span class="arrow" aria-hidden="true">→</span></button> ${badge}</div>
          <div class="muted small">${esc(whenText(x.when))} · ${p.kept || 0} of ${p.questions || 0} answers ready</div>
          <div class="row ivcardtools"><label class="inline small">Date and time<input type="datetime-local" data-when="${x.id}" value="${esc(x.when || '')}"></label>
            <button class="ghost" data-gcal="${x.id}" ${x.when ? '' : 'disabled title="Set a date first"'}>Add to Google Calendar</button></div></div>
        <div class="ivcardbtns"><button class="primary" data-join="${x.id}" ${['done', 'rejected', 'offer'].includes(x.status) ? 'hidden' : ''}>Join call</button><button class="ghost" data-openp="${x.id}">Practice</button><button class="linkbtn small" data-pdf="${x.id}" ${x.questions.length ? '' : 'disabled title="Add questions first"'}>Save as PDF</button>${x.status === 'offer' || x.status === 'rejected' ? '' : `<button class="${x.status === 'done' ? 'ghost' : 'linkbtn small'} doneBtn ${x.status === 'done' ? 'isdone' : ''}" data-done="${x.id}" title="${x.status === 'done' ? 'Click to open it again' : 'Move it to the bottom as finished'}">${x.status === 'done' ? '✓ Done' : 'Mark as done'}</button>`}</div></div>`;
    }).join('') : `<p class="muted">${ST.interviews.length ? 'No interviews match that search.' : 'No interviews yet. Click "+ New interview" to start.'}</p>`;
    const open = async (id, page) => { pset = id; psetChosen = false; render(await api.iv.setActive(id)); go(page); };
    $('ivCards').querySelectorAll('[data-openq]').forEach((b) => b.addEventListener('click', () => open(b.dataset.openq, 'questions')));
    $('ivCards').querySelectorAll('[data-openp]').forEach((b) => b.addEventListener('click', () => open(b.dataset.openp, 'practice')));
    $('ivCards').querySelectorAll('[data-when]').forEach((el) => el.addEventListener('change', async () => {
      const st = await api.iv.save({ id: el.dataset.when, when: el.value }); render(st);
    }));
    const cal = (b, kind) => b.addEventListener('click', async () => { const r = await api.iv.calendar(b.dataset[kind === 'google' ? 'gcal' : 'cal'], kind); if (!r.ok) warn(r.error); });
    $('ivCards').querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', async () => {
      const x = ST.interviews.find((i) => i.id === b.dataset.done); if (!x) return;
      render(await api.iv.save({ id: x.id, status: x.status === 'done' ? 'active' : 'done' }));
    }));
    $('ivCards').querySelectorAll('[data-pdf]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; const t = b.textContent; b.textContent = 'Making it...';
      const r = await api.iv.pdf(b.dataset.pdf); b.disabled = false; b.textContent = t; if (!r.ok) warn(r.error);
    }));
    $('ivCards').querySelectorAll('[data-join]').forEach((b) => b.addEventListener('click', () => joinCall(b.dataset.join)));
    $('ivCards').querySelectorAll('[data-gcal]').forEach((b) => cal(b, 'google'));
  }
  $('ivSearch').addEventListener('input', renderCards);
  // Join call (and "This call is happening now"): the Start call question opens with this interview picked.
  // During a call it switches the call to this interview.
  async function joinCall(id) {
    go('live');
    if (ST && ST.inCall) {
      const x = ST.interviews.find((i) => i.id === id);
      render(await api.iv.setLive(id, 'real'));
      if (x) warn(`This call is now your ${x.company} interview.`);
      return;
    }
    preselect = id;
    if (!document.body.classList.contains('incall')) $('callBtn').click();
  }
  let preselect = ''; // set by Join call: picked first in the Start call question

  // ---------- which interview is this call ----------
  // One question at Start call. The answer decides the Q&A bank, whether the call is saved as a real interview,
  // the notes and rules on Live call, and where the call's questions are saved. It ends with the call.
  const SHORT_STAGE = { recruiter: 'Recruiter screen', behavioral: 'Behavioral', technical: 'Technical', final: 'Final round' };
  const savedCount = (x) => (x.questions || []).filter((q) => q.answer?.approved || (!q.draft?.fromCall && (q.draft?.full || q.draft?.cues?.length))).length;
  const isOpen = (x) => !['done', 'rejected', 'offer'].includes(x.status);
  const saved = (n) => `${n} saved answer${n === 1 ? '' : 's'}`;
  const stageOf = (x) => SHORT_STAGE[x.stage] || ST.stages[x.stage] || x.stage;
  const shortCo = (c) => String(c || '').split('(')[0].trim() || c;
  // The pick shown now: the call's (during a call), else the default for the next Start call.
  function currentPick() {
    const has = (id) => ST.interviews.some((x) => x.id === id);
    const p = ST.inCall ? ST.callPick : ST.lastCallPick;
    return p && p.ivId && has(p.ivId) ? { ivId: p.ivId, kind: p.kind === 'practice' ? 'practice' : 'real' } : { ivId: '', kind: 'practice' };
  }
  const pickName = (p) => { const x = ST.interviews.find((i) => i.id === p.ivId); return x ? `${shortCo(x.company)} · ${stageOf(x)} · ${p.kind === 'real' ? 'real interview' : 'practice'}` : 'Just practice, any bank'; };
  function pickHint(p) {
    const x = ST.interviews.find((i) => i.id === p.ivId);
    if (!x) return 'Answers can come from any bank. The call is saved as practice.';
    const co = shortCo(x.company); const n = savedCount(x);
    return `${p.kind === 'real' ? `Saved as a real ${co} interview.` : `Saved as ${co} practice.`} Questions about you and ${co} use only ${co} answers${n ? '' : ' (none saved yet)'}. Other questions can use any bank.`;
  }
  // The radio list for the Start call question (in the "Before you start" check, or on its own).
  function renderCallPick(box) {
    if (!ST) return;
    const want = preselect && ST.interviews.some((x) => x.id === preselect) ? { ivId: preselect, kind: 'real' } : currentPick();
    const list = ST.interviews.filter((x) => isOpen(x) || x.id === want.ivId);
    const name = `${box.id}-iv`;
    box.innerHTML = `<h3 class="pickq">Which interview is this?</h3>
      <div class="pickrows" role="radiogroup" aria-label="Which interview is this?">
      ${list.map((x) => `<label class="pickrow"><input type="radio" name="${name}" value="${esc(x.id)}" ${x.id === want.ivId ? 'checked' : ''}><span><b class="pickname" title="${esc(x.company)}">${esc(shortCo(x.company))}</b><small class="pickmeta">${esc(stageOf(x))} · ${esc(saved(savedCount(x)))}</small></span></label>`).join('')}
      <label class="pickrow"><input type="radio" name="${name}" value="" ${want.ivId ? '' : 'checked'}><span><b class="pickname">Just practice</b><small class="pickmeta">Any bank · saved as practice</small></span></label></div>
      <div class="seg pickkind" role="group" aria-label="Real interview or practice"><button type="button" data-kind="real">Real interview</button><button type="button" data-kind="practice">Practice</button></div>
      <p class="muted small pickhint"></p>`;
    box.dataset.kind = want.kind;
    const sync = () => {
      const ivId = box.querySelector('input:checked')?.value || '';
      box.querySelector('.pickkind').hidden = !ivId;
      box.querySelectorAll('.pickkind button').forEach((b) => b.classList.toggle('on', b.dataset.kind === box.dataset.kind));
      box.querySelector('.pickhint').textContent = pickHint(readPick(box));
    };
    box.querySelectorAll('input').forEach((r) => r.addEventListener('change', () => { if (r.value && !box.dataset.touched) box.dataset.kind = 'real'; sync(); }));
    box.querySelectorAll('.pickkind button').forEach((b) => b.addEventListener('click', () => { box.dataset.kind = b.dataset.kind; box.dataset.touched = '1'; sync(); }));
    delete box.dataset.touched;
    sync();
  }
  function readPick(box) { const ivId = box.querySelector('input:checked')?.value || ''; return { ivId, kind: ivId ? (box.dataset.kind === 'practice' ? 'practice' : 'real') : 'practice' }; }
  // Start call: save the answer to "Which interview is this?" (it holds for this call only).
  async function applyCallPick(box) { const p = readPick(box); preselect = ''; render(await api.iv.setLive(p.ivId, p.kind)); return p; }

  // Live call page: the same choice as a dropdown (#liveIv on the page, #liveIvTop in the call bar).
  // During a call it switches this call's interview. Before a call it changes what Start call suggests.
  function renderLivePick() {
    const p = currentPick();
    const opts = [...ST.interviews.filter((x) => isOpen(x) || x.id === p.ivId).flatMap((x) => ['real', 'practice'].map((k) => {
      const v = `${x.id}|${k}`; const label = `${shortCo(x.company)} · ${stageOf(x)} · ${k === 'real' ? 'real interview' : 'practice'}`;
      return `<option value="${esc(v)}" title="${esc(`${x.company} · ${ST.stages[x.stage] || x.stage} (${saved(savedCount(x))})`)}" ${p.ivId === x.id && p.kind === k ? 'selected' : ''}>${esc(label)}</option>`;
    })), `<option value="|practice" title="Any interview's saved answers" ${p.ivId ? '' : 'selected'}>Just practice, any bank</option>`].join('');
    for (const id of ['liveIv', 'liveIvTop']) { if (document.activeElement !== $(id)) $(id).innerHTML = opts; }
    for (const id of ['liveIv', 'liveIvTop']) { const o = $(id).selectedOptions[0]; $(id).title = o ? o.title : ''; }
    $('liveIvState').textContent = ST.inCall ? `This call is ${pickName(p)}. ${pickHint(p)}` : `Start call asks which interview it is. It will suggest this one. ${pickHint(p)}`;
    const cur = ST.interviews.find((x) => x.id === p.ivId);
    $('livePrepCard').hidden = !cur || !(cur.questions || []).some((q) => !q.answer?.approved && (!q.draft?.cues?.length || q.draft.fromCall));
    // Your notes, rules and questions to ask, right where you are during the call (only the interview picked for it).
    const L = cur;
    const parts = L ? [L.notes && `<h3>Notes</h3><p>${esc(L.notes).replace(/\n/g, '<br>')}</p>`, L.rules && `<h3>Rules for my answers</h3><p>${esc(L.rules).replace(/\n/g, '<br>')}</p>`,
      (L.askThem || []).length && `<h3>Questions to ask them</h3><ol>${L.askThem.map((a) => `<li>${esc(a.text)}</li>`).join('')}</ol>`].filter(Boolean) : [];
    $('liveNotesCard').hidden = !parts.length;
    $('liveNotes').innerHTML = parts.length ? `<p class="muted small">From ${esc(L.company)}</p>${parts.join('')}` : '';
  }
  for (const id of ['liveIv', 'liveIvTop']) $(id).addEventListener('change', async () => { const [ivId, kind] = $(id).value.split('|'); render(await api.iv.setLive(ivId, kind)); });
  $('ivNewFromList').addEventListener('click', () => window.IV.startNew());

  // ---------- new interview ----------
  function clearForm() { ['ivCompany', 'ivRole', 'ivPosting', 'ivInterviewer', 'ivWhen'].forEach((k) => { $(k).value = ''; }); }
  // The new-interview form opens on My interviews (or on this page when you have no interviews yet).
  const formOnList = () => $('ivNew').parentElement === $('ivNewSlot');
  function placeForm(onList) {
    const home = onList ? $('ivNewSlot') : $('ivSetup');
    if ($('ivNew').parentElement !== home) home.insertBefore($('ivNew'), home.firstChild);
    $('ivCancel').hidden = !onList && !($('ivCreate').textContent === 'Save details');
  }
  function startNew() {
    editing = true; clearForm(); $('ivCreate').textContent = 'Create interview';
    const onList = Boolean(ST && ST.interviews.length);
    placeForm(onList); $('ivNew').hidden = false;
    if (onList) window.RM.showTab('interviews'); else go('questions');
    if (ST) render(); $('ivCompany').focus(); window.refreshAttach && window.refreshAttach('posting');
  }
  function cancelNew() { editing = false; $('ivCreate').textContent = 'Create interview'; placeForm(false); render(); }
  $('ivCancel').addEventListener('click', cancelNew);
  document.querySelectorAll('#ivSubnav button').forEach((b) => b.addEventListener('click', () => sub(b.dataset.sub)));
  $('ivCreate').addEventListener('click', async () => {
    const company = $('ivCompany').value.trim(); if (!company) { $('ivCompany').focus(); return; }
    const data = { company, stage: $('ivStage').value, role: $('ivRole').value.trim(), posting: $('ivPosting').value.trim(), interviewer: $('ivInterviewer').value.trim(), when: $('ivWhen').value };
    const isEdit = $('ivCreate').textContent === 'Save details' && iv();
    if (isEdit) data.id = iv().id;
    editing = false; $('ivCreate').textContent = 'Create interview';
    const wasOnList = formOnList(); placeForm(false);
    const st = await api.iv.save(data); pset = st.activeInterview; psetChosen = false; render(st);
    if (wasOnList) go('questions'); // open the interview you just made
    window.refreshAttach && window.refreshAttach('posting');
    if (!isEdit) $('ivGuess').click(); // start with likely questions right away, so practice can begin
  });
  window.RM && window.rm.getSettings().then((s) => { $('ivPersona').value = s.practicePersona || ''; });
  $('ivPersona').addEventListener('change', () => window.rm.saveSettings({ practicePersona: $('ivPersona').value }));
  $('ivRoundType').addEventListener('change', async () => { const cur = iv(); if (cur) render(await api.iv.save({ id: cur.id, roundType: $('ivRoundType').value })); });
  $('ivEdit').addEventListener('click', () => {
    const cur = iv(); editing = true;
    $('ivCompany').value = cur.company; $('ivStage').value = cur.stage; $('ivRole').value = cur.role || '';
    $('ivPosting').value = cur.posting || ''; $('ivInterviewer').value = cur.interviewer || ''; $('ivWhen').value = cur.when || '';
    $('ivCreate').textContent = 'Save details'; placeForm(false); $('ivCancel').hidden = false; render(); window.refreshAttach && window.refreshAttach('posting');
  });

  // Used by the sidebar and the Home screen.
  window.IV = {
    sub,
    // Which interview the Relevant notes box belongs to: the one you're editing, or '' for a new one.
    postingId: () => ($('ivCreate').textContent === 'Save details' && iv() ? iv().id : ''),
    joinCall: (id) => joinCall(id),
    renderCallPick: (box) => renderCallPick(box),
    applyCallPick: (box) => applyCallPick(box),
    clearPreselect: () => { preselect = ''; },
    reload: async (ivId) => { const st = await api.iv.state(); if (ivId) { pset = ivId; psetChosen = false; } render(st); },
    // Leaving for another interview page cancels a half-made new interview, so pages never get stuck on the empty form.
    leaveNew: () => { if (editing && formOnList()) cancelNew(); else if (editing && $('ivCreate').textContent === 'Save details') cancelNew(); },
    startNew: () => { if (!ST) { api.iv.state().then((st) => { ST = st; startNew(); }); return; } startNew(); },
  };
  sub('practice');
  api.iv.state().then(render); loadWriters();
})();

// First-run setup guide. One small step at a time, in plain words.
// It opens by itself until you finish it, and again from "Setup guide" in the sidebar.
(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.rm;
  const dlg = $('guide'); const body = $('guideBody');
  let step = 0;

  const keyField = (id, label, placeholder) => `<label>${label}<input id="${id}" type="password" placeholder="${placeholder}"></label>`;
  // Returns true when saved, false when it could not be saved, and null when the box was empty.
  async function saveKey(name, inputId, msgId) {
    const v = $(inputId).value.trim(); if (!v) return null;
    const r = await api.setKey(name, v);
    $(msgId).textContent = r.ok ? 'Saved.' : (r.error || 'Could not save.');
    $(msgId).className = r.ok ? 'ok-msg' : 'muted';
    if (r.ok) $(inputId).value = ''; // a bad paste stays in the box with the reason next to it, so she can fix it
    await window.RM.refreshKeys();
    return r.ok;
  }

  const STEPS = [
    {
      title: 'Welcome to RecordMee',
      html: () => `<p class="lead">RecordMee listens to your calls and shows you what to say, in your own voice. Let's set it up together. It takes about 10 minutes.</p>
        <p class="muted small">You can open this guide again any time with the Setup guide button.</p>`,
      next: async () => true,
    },
    {
      title: 'Connect Claude',
      html: () => `<p class="lead">Claude writes your answers. It needs an API key, which is like a password for apps. Your Claude Pro plan doesn't include one.</p>
        <ol><li>Go to <b>console.anthropic.com</b> and sign in.</li><li>Open <b>Billing</b> and add $5. That lasts about 18 hours of practice.</li>
        <li>Open <b>API Keys</b>, click <b>Create Key</b>, and copy it.</li><li>Paste it here.</li></ol>
        ${keyField('gKeyA', 'Claude API key', 'sk-ant-...')}<span id="gMsgA" class="muted">${window.RM.KEYS.anthropic ? 'Already saved.' : ''}</span>`,
      next: async () => (await saveKey('anthropic', 'gKeyA', 'gMsgA')) !== false, // a bad key: stay here and say why
    },
    {
      title: 'Add more AIs (optional)',
      html: () => `<p class="lead">Add these to compare AIs (Compare AIs page), and to have a free backup if Claude runs out of credit.</p>
        <p><b>Gemini.</b> Your Google AI Pro plan gives you API credit in Google AI Studio. Go to <b>aistudio.google.com/apikey</b>, create a key, and paste it. Your Google Cloud express mode key also works.</p>
        ${keyField('gKeyG', 'Gemini key', 'Paste your Gemini key')}
        <label>This key is from<select id="gKind"><option value="studio">Google AI Studio</option><option value="vertex">Google Cloud express mode</option></select></label>
        <p><b>ChatGPT.</b> A ChatGPT plan is not an API key. To check if you have API credit, go to <b>platform.openai.com</b>, then Settings, then Billing. If you see a balance, create a key under <b>API keys</b>.</p>
        ${keyField('gKeyO', 'OpenAI API key', 'sk-...')}
        <p><b>Groq.</b> Free and very fast. Make a key at <b>console.groq.com/keys</b>.</p>
        ${keyField('gKeyQ', 'Groq key', 'gsk_...')}<span id="gMsgM" class="muted"></span>`,
      after: () => { $('gKind').value = window.RM.S?.geminiKind || 'studio'; },
      next: async () => {
        await window.RM.save({ geminiKind: $('gKind').value });
        let ok = true;
        for (const [n, id] of [['gemini', 'gKeyG'], ['openai', 'gKeyO'], ['groq', 'gKeyQ']]) if ((await saveKey(n, id, 'gMsgM')) === false) ok = false;
        return ok;
      },
    },
    {
      title: 'Let it hear the call',
      html: () => `<p class="lead">Speech-to-text turns voices into words. For interviews, use Deepgram. It hears technical words best, and new accounts get $200 of free credit.</p>
        <ol><li>Go to <b>console.deepgram.com</b> and sign up.</li><li>Click <b>API Keys</b>, create one, and copy it.</li><li>Paste it here.</li></ol>
        ${keyField('gKeyD', 'Deepgram key', 'Paste your Deepgram key')}<span id="gMsgD" class="muted">${window.RM.KEYS.deepgram ? 'Already saved.' : ''}</span>
        <p class="muted small">No Deepgram? You can use free speech-to-text on this laptop instead. Download it in Settings (310 MB, one time).</p>`,
      next: async () => { const r = await saveKey('deepgram', 'gKeyD', 'gMsgD'); if (r) await window.RM.save({ sttEngine: 'deepgram' }); return r !== false; },
    },
    {
      title: 'Bring in your Claude chats',
      html: () => `<p class="lead">This is how RecordMee learns about you, like your SpaceX prep and your projects.</p>
        <ol><li>On claude.ai in a web browser, open <b>Settings</b>, then <b>Privacy</b>, then <b>Export data</b>.</li>
        <li>You get an email with a download link. Download the .zip file. If there are several (000, 001 ...), download them all.</li>
        <li>Click the first button and pick the .zip file. If there are several, hold <b>Ctrl</b> and click each one.</li>
        <li>Already unzipped it? Click the second button and pick that folder instead.</li></ol>
        <div class="row"><button id="gImport" class="primary">Import .zip files</button><button id="gImportFolder" class="ghost">Import an unzipped folder</button></div>
        <p id="gMsgI" class="muted"></p>
        <p class="muted small">Email not here yet? Click "Skip for now". Home will remind you.</p>`,
      after: () => {
        const run = async (kind) => {
          $('gMsgI').textContent = 'Reading. Big exports can take a minute...'; $('gMsgI').className = 'muted';
          const r = await api.lib.importExport(kind);
          $('gMsgI').textContent = r.canceled ? '' : r.ok ? `Done. You now have ${r.chats} chats in your library.` : r.error;
          $('gMsgI').className = r.ok ? 'ok-msg' : 'muted';
        };
        $('gImport').addEventListener('click', () => run('files'));
        $('gImportFolder').addEventListener('click', () => run('folder'));
      },
      next: async () => true,
    },
    {
      title: 'Your fact sheet',
      html: () => `<p class="lead">This is the most important step. It holds your projects, exact numbers and products. The AI never guesses a number that isn't here.</p>
        <ol><li>Open <b>My facts</b>.</li><li>Click <b>Draft it from my files and chats</b>. It reads your chats and files (a few cents).</li>
        <li>Fix any wrong numbers, then click <b>Save fact sheet</b>.</li></ol>`,
      next: async () => true,
    },
    {
      title: 'Teach it your voice',
      html: () => `<p class="lead">So answers sound like you, not a robot.</p>
        <ol><li>Open <b>My voice</b>.</li><li>Pick a question and click <b>Start recording</b>.</li>
        <li>Answer out loud like in a real interview. Then save it. Do 3 of these.</li></ol>`,
      next: async () => true,
    },
    {
      title: "You're ready",
      html: () => `<p class="lead">Here's how to use it on a call.</p>
        <ol><li>Put on <b>headphones</b>.</li><li>Optional: on the Live call page, pick which interview this call is for. Then click <b>Start call</b>.</li>
        <li>When they ask something, tap <b>Right Ctrl</b> or click the round <b>AI</b> button. It makes no sound.</li>
        <li>A bold line shows first. Your full answer follows below it. Yellow wavy numbers mean "double check".</li>
        <li>Before a real call, share your screen in a test Zoom. Make sure the captions don't show. Share a <b>window</b>, not your whole screen.</li></ol>
        <p class="muted small">Home shows what's still left to set up.</p>`,
      next: async () => { await window.RM.save({ setupDone: true }); return true; },
    },
  ];

  function render() {
    const s = STEPS[step];
    body.innerHTML = `<h2>${s.title}</h2>${s.html()}`;
    s.after?.();
    $('gBack').hidden = !step; // no empty slot on step 1
    // Small dots for the steps. The words stay for screen readers.
    const last = step >= STEPS.length - 1;
    $('gStep').innerHTML = last ? '' : `<span class="gdots" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i === step ? 'on' : i < step ? 'done' : ''}"></i>`).join('')}</span><span class="sr">Step ${step + 1} of ${STEPS.length}</span>`;
    $('gNext').textContent = step === STEPS.length - 1 ? 'Finish' : step === 0 ? "Let's start" : 'Next';
    $('gSkip').style.display = step === 0 || step === STEPS.length - 1 ? 'none' : '';
  }
  async function go(delta, runNext) {
    if (runNext) {
      $('gNext').disabled = true; let ok = true;
      try { ok = (await STEPS[step].next()) !== false; } finally { $('gNext').disabled = false; }
      if (!ok) return; // e.g. a pasted key that could not be saved: the reason shows on this step
    }
    step += delta;
    if (step >= STEPS.length) { dlg.close(); window.RM.refreshHome(); return; }
    render();
  }
  $('gNext').addEventListener('click', () => go(1, true));
  $('gSkip').addEventListener('click', () => go(1, false));
  // The X: close the guide. It won't open by itself again; reopen it any time from "Setup guide" in the sidebar.
  $('gClose').addEventListener('click', () => { try { localStorage.setItem('rmGuideClosed', '1'); } catch { /* ignore */ } dlg.close(); });
  $('gBack').addEventListener('click', () => { if (step > 0) go(-1, false); });
  // Closing with Esc counts as "later": it opens again next time until finished.
  dlg.addEventListener('close', () => window.RM.refreshHome());

  window.Guide = { open(at = 0) { step = at; render(); if (!dlg.open) dlg.showModal(); $('gNext').focus(); } }; // focus the next step, not the ×

  // First launch: open by itself until the guide is finished. Waits until the main screen has loaded its settings.
  const autoOpen = async (tries = 0) => {
    const s = await api.getSettings();
    if (s.setupDone) return;
    try { if (localStorage.getItem('rmGuideClosed') === '1') return; } catch { /* ignore */ }
    if (!window.RM || !window.RM.S) { if (tries < 40) setTimeout(() => autoOpen(tries + 1), 250); return; }
    window.Guide.open(0);
  };
  autoOpen();
})();

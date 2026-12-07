// Teleprompter captions over the call.
// Scroll modes:
//   voice  = follows where you are in the answer as you say it
//   auto   = moves at a steady pace you set (words per minute)
//   manual = only moves when you scroll
// Scrolling with the mouse wheel always takes over. It goes back to following after a few seconds,
// or right away when you click "paused".
const $ = (id) => document.getElementById(id);
const box = $('prompter'); const view = $('view'); const track = $('track');
const stateEl = $('state'); const timing = $('timing'); const ask = $('ask'); const nudge = $('nudge');

let S = null; let o = {};
let answer = ''; let spans = []; let pos = 0;
let headText = ''; let bodyText = ''; let tag = ''; // headline (fast model), script (smart model), label like "offline"
const follower = new window.Follow.Follower('');
let heardFinal = ''; let heardInterim = '';
let paused = false; let pauseTimer = null; let manualOffset = 0;
let autoTimer = null; let autoAcc = 0; let clearTimer = null; let nudgeTimer = null; let done = false;

const lineHeight = () => o.fontSize * 1.35;
const mode = () => o.scrollMode || 'voice';

// ---------- look and position ----------
function apply(settings) {
  S = settings; o = settings.overlay;
  const r = document.documentElement.style;
  r.setProperty('--text', o.color); r.setProperty('--size', `${o.fontSize}px`); r.setProperty('--lines', o.lines);
  r.setProperty('--bg', `rgba(0,0,0,${o.opacity})`); r.setProperty('--btn', `${o.buttonSize}px`); r.setProperty('--fade', o.buttonFade);
  r.setProperty('--glide', `${o.glide}s`);
  box.classList.toggle('rules', o.showRules);
  const W = innerWidth; const H = innerHeight;
  box.style.width = `${o.width}px`;
  box.style.left = `${o.x ?? Math.round((W - o.width) / 2)}px`; box.style.top = `${o.y ?? Math.round(H * 0.62)}px`;
  ask.style.display = settings.showButton ? 'block' : 'none';
  ask.classList.toggle('pill', settings.buttonStyle !== 'round');
  if (!ask.classList.contains('busy')) setAskLabel();
  // Keep the button fully on screen, even after it grew from a round button to a wider "Get answer" one.
  const bw = ask.offsetWidth || o.buttonSize; const bh = ask.offsetHeight || o.buttonSize;
  ask.style.left = `${Math.max(8, Math.min(o.buttonX ?? W - bw - 24, W - bw - 8))}px`; ask.style.top = `${Math.max(8, Math.min(o.buttonY ?? 90, H - bh - 8))}px`;
  placeNudge(); showState(); layout(true);
}
// The on-screen button: "Get answer" (or a small round AI button). It says Thinking while the answer comes.
function setAskLabel(busy = false) {
  const words = !S || S.buttonStyle !== 'round';
  ask.querySelector('span').textContent = words ? (busy ? 'Thinking...' : 'Get answer') : 'AI';
}
function placeNudge() { nudge.style.left = box.style.left; nudge.style.top = `${parseInt(box.style.top, 10) - 46}px`; }

// ---------- words and scrolling ----------
// The headline stays fixed once shown. The script only ever adds words below it, so your eyes never lose their place.
function render(hint = '') {
  answer = `${headText} ${bodyText}`.trim();
  track.innerHTML = ''; spans = [];
  const block = (cls, text) => {
    const div = document.createElement('div'); div.className = cls;
    if (cls === 'head' && tag) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = tag; div.appendChild(t); }
    for (const w of text.split(/\s+/).filter(Boolean)) { const s = document.createElement('span'); s.textContent = w; div.append(s, ' '); spans.push(s); }
    track.appendChild(div);
  };
  if (headText) block('head', headText);
  if (bodyText) block('body', bodyText);
  if (hint) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = hint; track.appendChild(h); }
  follower.setScript(answer);
  box.classList.toggle('empty', !answer && !hint);
  highlight(); layout();
}
function setText(text, hint = '') { headText = text; bodyText = ''; tag = ''; render(hint); }

// Numbers that are not in your notes get a yellow wavy underline: double check before you say them.
function markUnchecked(list) {
  if (!list || !list.length) return;
  const want = list.map((n) => n.replace(/[^\d.]/g, ''));
  for (const s of spans) { const d = s.textContent.replace(/[^\d.]/g, '').replace(/\.$/, ''); if (d && want.includes(d)) s.classList.add('check'); }
}

function highlight() {
  spans.forEach((s, i) => { s.classList.toggle('read', i < pos); s.classList.toggle('now', i === pos); });
}

// Keep the word you are on near the top of the window (second line when 3+ lines show).
function layout(instant) {
  track.classList.toggle('instant', Boolean(instant));
  let y;
  if (paused) y = manualOffset;
  else {
    const cur = spans[Math.min(pos, spans.length - 1)];
    const row = o.lines >= 3 ? 1 : 0;
    y = cur ? Math.max(0, cur.offsetTop - 4 - row * lineHeight()) : 0;
    manualOffset = y;
  }
  track.style.transform = `translateY(${-y}px)`;
  if (instant) requestAnimationFrame(() => track.classList.remove('instant'));
}

function moveTo(next) {
  next = Math.max(0, Math.min(next, spans.length));
  if (next === pos) return;
  pos = next; highlight(); layout();
  if (done && pos >= spans.length) { clearTimeout(clearTimer); clearTimer = setTimeout(clear, 12000); }
}

function clear() { answer = ''; pos = 0; setText(''); $('heard').textContent = ''; timing.textContent = ''; stopAuto(); $('chips').hidden = true; }

function showState() {
  stateEl.classList.toggle('paused', paused);
  if (!answer) { stateEl.textContent = ''; return; }
  stateEl.textContent = paused ? 'Paused · click to follow' : { voice: 'Following your voice', auto: `Auto ${o.wpm} wpm`, manual: 'Scroll to move' }[mode()];
}

// ---------- auto pace ----------
function startAuto() {
  stopAuto();
  if (mode() !== 'auto') return;
  autoTimer = setInterval(() => {
    if (paused) return;
    autoAcc += o.wpm / 600; // ticks every 100 ms
    if (autoAcc >= 1) { const n = Math.floor(autoAcc); autoAcc -= n; moveTo(pos + n); }
  }, 100);
}
function stopAuto() { clearInterval(autoTimer); autoTimer = null; autoAcc = 0; }

// ---------- you take over with the scroll wheel ----------
box.addEventListener('wheel', (e) => {
  if (!spans.length) return;
  e.preventDefault();
  paused = true; showState();
  const max = Math.max(0, track.scrollHeight - view.clientHeight);
  manualOffset = Math.max(0, Math.min(max, manualOffset + e.deltaY * 0.6));
  layout(true);
  clearTimeout(pauseTimer);
  if (mode() !== 'manual' && o.resumeAfter > 0) pauseTimer = setTimeout(resume, o.resumeAfter * 1000);
}, { passive: false });

function resume() { if (mode() === 'manual') return; paused = false; showState(); layout(); }
stateEl.addEventListener('click', resume);

// ---------- click-through, drag and resize ----------
document.querySelectorAll('.hit').forEach((el) => {
  el.addEventListener('mouseenter', () => window.rm.overlayMouse(true));
  el.addEventListener('mouseleave', () => { if (!dragging) window.rm.overlayMouse(false); });
});

let dragging = null;
// Tell the app where the clickable parts are. The app watches the mouse itself and turns clicks on only over them.
// (Windows doesn't always send mouse-enter to a see-through window, which made the captions impossible to drag.)
function sendRects() {
  const rects = [...document.querySelectorAll('.hit')].filter((el) => (el.offsetParent !== null || el === box) && !(el.id === 'nudge' && !el.classList.contains('show')))
    .map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height)
    .map((r) => ({ x: r.left - 12, y: r.top - 12, w: r.width + 24, h: r.height + 24 })); // a little extra room to grab the edges
  window.rm.overlayRects?.({ rects, dragging: Boolean(dragging) });
}
setInterval(sendRects, 400); addEventListener('resize', sendRects);
function startDrag(e, kind, el) {
  e.preventDefault(); const r = el.getBoundingClientRect();
  dragging = { kind, el, sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, w: r.width, lines: o.lines, moved: false };
  box.classList.add('editing');
  sendRects();
}
$('grip').addEventListener('mousedown', (e) => startDrag(e, 'move', box));
view.addEventListener('mousedown', (e) => startDrag(e, 'move', box));
$('resize').addEventListener('mousedown', (e) => { e.stopPropagation(); startDrag(e, 'resize', box); });
ask.addEventListener('mousedown', (e) => startDrag(e, 'move', ask));
addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - dragging.sx; const dy = e.clientY - dragging.sy;
  if (Math.abs(dx) + Math.abs(dy) > 3) dragging.moved = true;
  if (!dragging.moved) return;
  if (dragging.kind === 'move') { dragging.el.style.left = `${dragging.x + dx}px`; dragging.el.style.top = `${dragging.y + dy}px`; }
  else {
    box.style.width = `${Math.max(220, dragging.w + dx)}px`;
    const lines = Math.max(1, Math.min(10, dragging.lines + Math.round(dy / lineHeight())));
    document.documentElement.style.setProperty('--lines', lines); o.lines = lines;
  }
});
addEventListener('mouseup', (e) => {
  if (!dragging) return;
  const d = dragging; dragging = null; box.classList.remove('editing'); sendRects();
  if (d.el === ask && !d.moved) { window.rm.trigger(); return; }
  if (d.el === ask) window.rm.saveOverlay({ buttonX: parseInt(ask.style.left, 10), buttonY: parseInt(ask.style.top, 10) });
  else if (d.moved) window.rm.saveOverlay({ x: parseInt(box.style.left, 10), y: parseInt(box.style.top, 10), width: parseInt(box.style.width, 10), lines: o.lines });
  placeNudge(); layout();
  if (!document.elementFromPoint(e.clientX, e.clientY)?.closest('.hit')) window.rm.overlayMouse(false);
});
view.addEventListener('dblclick', () => window.rm.dismiss());
// The X closes the captions until the next answer. Esc does the same when the captions have focus.
document.getElementById('closeX').addEventListener('click', (e) => { e.stopPropagation(); window.rm.hideOverlay(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.rm.hideOverlay(); });
// Click a word to jump the prompter there (only a click, not a drag).
track.addEventListener('click', (e) => {
  const i = spans.indexOf(e.target);
  if (i < 0) return;
  paused = false; showState(); moveTo(follower.jump(i));
});

// ---------- events from the app ----------
// Add-on chips: Recap and Shorter, small buttons under the answer.
$('chipRecap').addEventListener('click', () => window.rm.recap());
$('chipShorter').addEventListener('click', () => window.rm.shorter());
const showChips = () => { $('chips').hidden = !(S && S.addonChips) || !answer; };
window.rm.onAnswer((a) => {
  clearTimeout(clearTimer);
  if (a.state === 'start') {
    pos = 0; done = false; paused = false; heardFinal = ''; heardInterim = ''; follower.reset('');
    stopAuto(); ask.classList.add('busy'); setAskLabel(true); setText('', 'Thinking...'); $('chips').hidden = true; // a soft hint in the captions until the first words come
    $('heard').textContent = a.heard ? `Heard: ${a.heard}` : '';
    timing.textContent = a.source === 'auto' ? 'auto answer' : 'thinking...';
    box.classList.remove('empty');
  } else if (a.state === 'head') {
    // Headline hidden: a backup AI still writes its first line as a "headline", so show it as the start of the answer instead.
    if (S && S.hideHeadline) bodyText += a.text; else headText += a.text;
    render(); showState();
  } else if (a.state === 'body') { bodyText += a.text; render(); showState(); }
  else if (a.state === 'done') {
    done = true; ask.classList.remove('busy'); setAskLabel(); markUnchecked(a.unchecked);
    const warn = a.unchecked && a.unchecked.length ? ` · Double check ${a.unchecked.join(', ')}` : '';
    timing.textContent = a.partial === 'recap' ? '' : [a.partial, warn.replace(/^ · /, '')].filter(Boolean).join(' · ');
    showChips();
    showState(); if (mode() === 'auto') setTimeout(startAuto, 800);
  } else if (a.state === 'fallback') {
    done = true; ask.classList.remove('busy'); setAskLabel(); tag = 'from your notes';
    headText = a.text || ''; bodyText = ''; render(a.text ? '' : 'Nothing in your notes matches.');
    timing.textContent = a.reason || 'offline';
  } else if (a.state === 'error') { ask.classList.remove('busy'); setAskLabel(); answer = ''; setText('', a.text); timing.textContent = ''; clearTimer = setTimeout(clear, 6000); }
  else if (a.state === 'clear') clear();
});

// What you are saying, from your mic. Moves the prompter in voice mode.
window.rm.onHeard((h) => {
  if (!answer || mode() !== 'voice') return;
  if (h.final) { heardFinal = `${heardFinal} ${h.text}`.trim().split(/\s+/).slice(-40).join(' '); heardInterim = ''; }
  else heardInterim = h.text;
  moveTo(follower.update(`${heardFinal} ${heardInterim}`));
});

window.rm.onNudge((n) => {
  nudge.innerHTML = ''; nudge.append(n.nudge || 'Check your answer');
  if (n.line) { const s = document.createElement('small'); s.textContent = `Try: ${n.line}`; nudge.appendChild(s); }
  nudge.classList.add('show'); clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => nudge.classList.remove('show'), n.line ? 9000 : 5000);
});

window.rm.onSettings(apply);
window.rm.getSettings().then(apply);
addEventListener('resize', () => S && apply(S));

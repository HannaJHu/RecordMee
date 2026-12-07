// The "Get answer" button over the call (its own small window).
// Click: get an answer to the last question. Drag: move it (the app follows the mouse while it is down).
const ask = document.getElementById('ask');
let S = null; let busy = false;

function label() {
  const words = !S || S.buttonStyle !== 'round';
  ask.querySelector('span').textContent = words ? (busy ? 'Thinking...' : 'Get answer') : 'AI';
}
let guard = null;
function setBusy(on) { busy = on; ask.classList.toggle('busy', on); label(); clearTimeout(guard); }
// Clicked: "Thinking..." at once. If no answer starts (the app saw a drag), go back after a moment.
function clicked() { setBusy(true); guard = setTimeout(() => setBusy(false), 2500); }

function apply(settings) {
  S = settings; const o = settings.overlay || {};
  const r = document.documentElement.style;
  r.setProperty('--btn', `${o.buttonSize || 44}px`); r.setProperty('--fade', o.buttonFade ?? 0.3);
  ask.classList.toggle('pill', settings.buttonStyle !== 'round');
  label();
}

// The window fits the button.
let lastFit = '';
function fit() {
  const size = { width: Math.ceil(ask.offsetWidth), height: Math.ceil(ask.offsetHeight) };
  const key = `${size.width}x${size.height}`; if (key === lastFit || !size.width) return;
  lastFit = key; window.rm.overlayFit(size);
}
new ResizeObserver(fit).observe(ask);

let press = null;
ask.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  try { ask.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  press = { x: e.screenX, y: e.screenY, moved: false };
  window.rm.overlayDrag('start', 'move');
});
ask.addEventListener('pointermove', (e) => {
  if (press && !(e.buttons & 1)) { end(e); return; } // the mouse came up somewhere we didn't hear about
  if (press && !press.moved && Math.abs(e.screenX - press.x) + Math.abs(e.screenY - press.y) > 3) { press.moved = true; ask.classList.add('dragging'); }
});
function end(e) {
  if (!press) return;
  const p = press; press = null; ask.classList.remove('dragging');
  const moved = p.moved || (e && Math.abs(e.screenX - p.x) + Math.abs(e.screenY - p.y) > 3);
  if (!moved) clicked(); // show "Thinking..." right away; the app decides click or drag and asks for the answer
  window.rm.overlayDrag('end');
}
ask.addEventListener('pointerup', end);
ask.addEventListener('lostpointercapture', () => end());
// Keyboard: Enter or Space (when it has focus) also asks.
ask.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clicked(); window.rm.trigger(); } });

window.rm.onAnswer((a) => {
  if (a.state === 'start') setBusy(true);
  else if (['done', 'fallback', 'error', 'clear'].includes(a.state)) setBusy(false);
});
window.rm.onSettings(apply);
window.rm.getSettings().then(apply);

// The see-through caption box over the call. The window lets clicks pass through,
// except when the mouse is over the box, the AI button or a nudge.
const box = document.getElementById('box'); const textEl = document.getElementById('text');
const meta = document.getElementById('meta'); const ask = document.getElementById('ask'); const nudge = document.getElementById('nudge');
let o = {}; let answer = ''; let clearTimer = null; let nudgeTimer = null;

function hexToRgba(hex, a) { const n = parseInt(hex.replace('#', ''), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }

function apply(settings) {
  o = settings.overlay;
  const r = document.documentElement.style;
  r.setProperty('--text', o.color); r.setProperty('--size', `${o.fontSize}px`);
  r.setProperty('--bg', hexToRgba('#000000', o.opacity)); r.setProperty('--btn', `${o.buttonSize}px`); r.setProperty('--fade', o.buttonFade);
  const W = innerWidth; const H = innerHeight;
  box.style.width = `${o.width}px`; box.style.height = `${o.height}px`;
  box.style.left = `${o.x ?? Math.round((W - o.width) / 2)}px`; box.style.top = `${o.y ?? Math.round(H * 0.62)}px`;
  ask.style.left = `${o.buttonX ?? W - o.buttonSize - 24}px`; ask.style.top = `${o.buttonY ?? 90}px`;
  ask.style.display = settings.showButton ? 'block' : 'none';
  nudge.style.left = box.style.left; nudge.style.top = `${(o.y ?? Math.round(H * 0.62)) - 40}px`;
}

// Click-through except over interactive parts.
document.querySelectorAll('.hit').forEach((el) => {
  el.addEventListener('mouseenter', () => window.rm.overlayMouse(true));
  el.addEventListener('mouseleave', () => { if (!dragging) window.rm.overlayMouse(false); });
});

let dragging = null;
function startDrag(e, kind, el) {
  e.preventDefault(); const r = el.getBoundingClientRect();
  dragging = { kind, el, sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, w: r.width, h: r.height, moved: false };
  box.classList.add('editing');
}
document.getElementById('grip').addEventListener('mousedown', (e) => startDrag(e, 'move', box));
box.addEventListener('mousedown', (e) => { if (e.target === box || e.target === textEl) startDrag(e, 'move', box); });
document.getElementById('resize').addEventListener('mousedown', (e) => { e.stopPropagation(); startDrag(e, 'resize', box); });
ask.addEventListener('mousedown', (e) => startDrag(e, 'move', ask));
addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - dragging.sx; const dy = e.clientY - dragging.sy;
  if (Math.abs(dx) + Math.abs(dy) > 3) dragging.moved = true;
  if (dragging.kind === 'move') { dragging.el.style.left = `${dragging.x + dx}px`; dragging.el.style.top = `${dragging.y + dy}px`; }
  else { box.style.width = `${Math.max(200, dragging.w + dx)}px`; box.style.height = `${Math.max(60, dragging.h + dy)}px`; }
});
addEventListener('mouseup', (e) => {
  if (!dragging) return;
  const d = dragging; dragging = null; box.classList.remove('editing');
  if (d.el === ask && !d.moved) { window.rm.trigger(); return; } // a click, not a drag
  if (d.el === ask) window.rm.saveOverlay({ buttonX: parseInt(ask.style.left, 10), buttonY: parseInt(ask.style.top, 10) });
  else window.rm.saveOverlay({ x: parseInt(box.style.left, 10), y: parseInt(box.style.top, 10), width: parseInt(box.style.width, 10), height: parseInt(box.style.height, 10) });
  nudge.style.left = box.style.left;
  if (!document.elementFromPoint(e.clientX, e.clientY)?.closest('.hit')) window.rm.overlayMouse(false);
});
box.addEventListener('dblclick', () => window.rm.dismiss());

function render(extra = '') { textEl.innerHTML = ''; textEl.textContent = answer; if (extra) { const s = document.createElement('div'); s.className = 'hint'; s.textContent = extra; textEl.appendChild(s); } box.classList.toggle('empty', !answer && !extra); }

window.rm.onAnswer((a) => {
  clearTimeout(clearTimer);
  if (a.state === 'start') { answer = ''; ask.classList.add('busy'); meta.textContent = a.source === 'auto' ? 'auto answer' : 'thinking...'; render(); }
  else if (a.state === 'delta') { answer += a.text; render(); }
  else if (a.state === 'done') { ask.classList.remove('busy'); meta.textContent = `first word ${(a.firstMs / 1000).toFixed(1)}s · double-click to hide`; clearTimer = setTimeout(() => { answer = ''; meta.textContent = ''; render(); }, 45000); }
  else if (a.state === 'error') { ask.classList.remove('busy'); answer = ''; meta.textContent = ''; render(a.text); clearTimer = setTimeout(() => render(), 6000); }
  else if (a.state === 'clear') { answer = ''; meta.textContent = ''; render(); }
});

window.rm.onNudge((n) => {
  nudge.innerHTML = ''; nudge.append(n.nudge || 'Check your answer');
  if (n.line) { const s = document.createElement('small'); s.textContent = `Try: ${n.line}`; nudge.appendChild(s); }
  nudge.classList.add('show'); clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => nudge.classList.remove('show'), n.line ? 9000 : 5000);
});

window.rm.onSettings(apply);
window.rm.getSettings().then((s) => { apply(s); render(); });
addEventListener('resize', () => window.rm.getSettings().then(apply));

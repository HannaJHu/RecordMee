// Celebration: confetti blasts up from the bottom of the window, bursts across the screen, then falls out of view,
// and a congratulations banner bounces in. Drawn on a canvas at the screen's real pixel density, so it stays sharp.
// window.celebrate({ title, text }) starts it. Your own GIF or video (Settings, Page photos, Celebration) shows in the banner.
(function () {
  const COLORS = ['#7C5CFF', '#9B87F5', '#5BB8F0', '#8FD3FF', '#4FD1C5', '#FFB86B', '#FF8FB1', '#FFD166', '#FFFFFF'];
  let running = null;

  function confetti(duration = 2600) {
    const c = document.createElement('canvas'); c.className = 'confetti';
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    const fit = () => { const d = window.devicePixelRatio || 1; c.width = innerWidth * d; c.height = innerHeight * d; c.style.width = `${innerWidth}px`; c.style.height = `${innerHeight}px`; ctx.setTransform(d, 0, 0, d, 0, 0); };
    fit(); addEventListener('resize', fit);
    const W = () => innerWidth; const H = () => innerHeight;
    const parts = [];
    // A cannon at x shooting up at angle (degrees from straight up), spread, power.
    const blast = (x, angle, spread, n, power) => {
      for (let i = 0; i < n; i++) {
        const a = ((angle + (Math.random() - 0.5) * spread) * Math.PI) / 180;
        const v = power * (0.55 + Math.random() * 0.6);
        const shape = Math.random() < 0.55 ? 'rect' : Math.random() < 0.6 ? 'ribbon' : 'dot';
        parts.push({ x, y: H() + 10, vx: Math.sin(a) * v, vy: -Math.cos(a) * v, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3,
          flip: Math.random() * 6.28, vf: 0.08 + Math.random() * 0.12, size: 6 + Math.random() * 7, color: COLORS[(Math.random() * COLORS.length) | 0], shape,
          drag: 0.985 + Math.random() * 0.008, sway: Math.random() * 6.28 });
      }
    };
    const t0 = performance.now(); let shots = 0;
    const schedule = [[0, () => { blast(W() * 0.08, 25, 30, 90, 24); blast(W() * 0.92, -25, 30, 90, 24); }],
      [350, () => { blast(W() * 0.5, 0, 50, 110, 26); }],
      [800, () => { blast(W() * 0.22, 12, 34, 70, 23); blast(W() * 0.78, -12, 34, 70, 23); }],
      [1400, () => { blast(W() * 0.08, 30, 25, 60, 22); blast(W() * 0.92, -30, 25, 60, 22); }]];
    const frame = (now) => {
      const t = now - t0;
      while (shots < schedule.length && t >= schedule[shots][0] && t < duration) { schedule[shots][1](); shots++; }
      ctx.clearRect(0, 0, W(), H());
      for (const p of parts) {
        p.vx *= p.drag; p.vy = p.vy * p.drag + 0.32; // air and gravity: up fast, then a slow flutter down
        p.sway += 0.05; p.x += p.vx + Math.sin(p.sway) * 0.6; p.y += p.vy; p.rot += p.vr; p.flip += p.vf;
        const sc = Math.cos(p.flip); // tumbling, like real paper
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, sc); ctx.fillStyle = p.color;
        if (p.shape === 'rect') ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        else if (p.shape === 'ribbon') { ctx.fillRect(-p.size * 0.9, -1.6, p.size * 1.8, 3.2); }
        else { ctx.beginPath(); ctx.arc(0, 0, p.size * 0.38, 0, 6.283); ctx.fill(); }
        ctx.restore();
      }
      // Done when every piece has fallen out of the bottom of the window.
      const alive = parts.some((p) => p.y < H() + 40);
      if (t < duration + 400 || alive) running = requestAnimationFrame(frame);
      else { removeEventListener('resize', fit); c.remove(); running = null; }
    };
    running = requestAnimationFrame(frame);
  }

  async function banner({ title = 'Congratulations!', text = '' }) {
    document.querySelector('.celebrate')?.remove();
    const wrap = document.createElement('div'); wrap.className = 'celebrate'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', title);
    let media = '';
    try {
      const S = window.RM && window.RM.S;
      if (S && (S.photos || {}).celebrate && window.rm.photoGet) {
        const r = await window.rm.photoGet('celebrate');
        if (r) { const url = URL.createObjectURL(new Blob([r.bytes], { type: r.mime })); media = /^video\//.test(r.mime) ? `<video src="${url}" autoplay muted loop playsinline></video>` : `<img src="${url}" alt="">`; }
      }
    } catch { /* no custom celebration */ }
    const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    wrap.innerHTML = `<div class="celebrate-card">
        ${media ? `<div class="celebrate-media">${media}</div>` : '<div class="celebrate-badge"><svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9B87F5"/><stop offset="1" stop-color="#5BB8F0"/></linearGradient></defs><circle cx="32" cy="32" r="30" fill="url(#cg)"/><path d="M20 33l8 8 16-18" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>'}
        <h2><span class="ombre">${esc(title)}</span></h2>
        ${text ? `<p>${esc(text)}</p>` : ''}
        <button class="primary">Thank you!</button></div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.classList.add('out'); setTimeout(() => { wrap.querySelectorAll('img, video').forEach((m) => { if (m.src.startsWith('blob:')) URL.revokeObjectURL(m.src); }); wrap.remove(); }, 350); };
    wrap.querySelector('button').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    setTimeout(() => { if (wrap.isConnected) close(); }, 9000);
    wrap.querySelector('button').focus();
  }

  window.celebrate = (opts = {}) => {
    const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm && !running) confetti();
    setTimeout(() => banner(opts), calm ? 0 : 250);
    if (window.Squad && !opts.noSquad) setTimeout(() => window.Squad.play(), calm ? 0 : 500);
  };
})();

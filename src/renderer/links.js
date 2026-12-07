// Links in text boxes turn blue and underlined, like Google Docs.
// A text box can't color words, so the same text is drawn in a layer underneath with the links in blue,
// and the box's own text is made see-through (only while it has a link). Typing works exactly the same.
// Click a link to see a small "Open" bubble. Ctrl+click opens it right away.
(function () {
  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}]/gi;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COPY = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'tabSize',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderRadius'];
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  const open = (url) => window.rm.openLink(/^www\./i.test(url) ? `https://${url}` : url);

  function linksIn(text) { const out = []; URL_RE.lastIndex = 0; let m; while ((m = URL_RE.exec(text))) out.push({ s: m.index, e: m.index + m[0].length, url: m[0] }); return out; }

  function enhance(ta) {
    if (ta.dataset.links || ta.readOnly || ta.id === 'fillerWords') return;
    ta.dataset.links = '1';
    const wrap = document.createElement('div'); wrap.className = 'linkwrap';
    ta.parentNode.insertBefore(wrap, ta); wrap.appendChild(ta);
    const back = document.createElement('div'); back.className = 'linkback'; back.setAttribute('aria-hidden', 'true');
    wrap.insertBefore(back, ta);
    const tip = document.createElement('div'); tip.className = 'linktip'; tip.hidden = true; wrap.appendChild(tip);
    let links = [];

    // The box's top margin moves to the wrapper once (after that the box's own margin is 0, so don't copy it again).
    wrap.style.marginTop = getComputedStyle(ta).marginTop; ta.style.marginTop = '0';
    const style = () => { const cs = getComputedStyle(ta); for (const k of COPY) back.style[k] = cs[k]; };
    const draw = () => {
      const text = proto.get.call(ta); links = linksIn(text);
      const on = links.length > 0;
      ta.classList.toggle('haslinks', on); back.hidden = !on;
      if (!on) { tip.hidden = true; return; }
      style(); // the layer underneath must use the same font and padding as the box
      let html = ''; let i = 0;
      for (const l of links) { html += esc(text.slice(i, l.s)) + `<span class="lk">${esc(l.url)}</span>`; i = l.e; }
      back.innerHTML = `${html}${esc(text.slice(i))}\n `; // the extra line keeps the last empty line the same height
      back.scrollTop = ta.scrollTop;
    };
    // The app sometimes fills a box by code (ta.value = ...). Redraw then too.
    Object.defineProperty(ta, 'value', { configurable: true, get() { return proto.get.call(this); }, set(v) { proto.set.call(this, v); draw(); } });

    const linkAtCaret = () => { const p = ta.selectionStart; return ta.selectionStart === ta.selectionEnd ? links.find((l) => p >= l.s && p <= l.e) : null; };
    const showTip = () => {
      const l = linkAtCaret(); if (!l) { tip.hidden = true; return; }
      const span = back.querySelectorAll('.lk')[links.indexOf(l)]; if (!span) return;
      const r = span.getBoundingClientRect(); const w = wrap.getBoundingClientRect();
      tip.innerHTML = `<span class="lurl">${esc(l.url.replace(/^https?:\/\//, ''))}</span><button type="button">Open ↗</button>`;
      tip.querySelector('button').onclick = () => { open(l.url); tip.hidden = true; };
      tip.style.left = `${Math.max(0, Math.min(r.left - w.left, w.width - 260))}px`; tip.style.top = `${r.bottom - w.top + 4}px`;
      tip.hidden = false;
    };
    ta.addEventListener('input', draw);
    ta.addEventListener('scroll', () => { back.scrollTop = ta.scrollTop; tip.hidden = true; });
    ta.addEventListener('click', (e) => { const l = linkAtCaret(); if (l && (e.ctrlKey || e.metaKey)) { open(l.url); return; } showTip(); });
    ta.addEventListener('keyup', (e) => { if (/Arrow|Home|End/.test(e.key)) showTip(); else if (e.key !== 'Control') tip.hidden = true; });
    ta.addEventListener('blur', () => setTimeout(() => { if (!tip.matches(':hover')) tip.hidden = true; }, 150));
    tip.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the box
    new ResizeObserver(() => { if (back.hidden) return; style(); back.scrollTop = ta.scrollTop; }).observe(ta);
    style(); draw();
  }

  const scan = (root) => (root.querySelectorAll ? root.querySelectorAll('textarea') : []).forEach(enhance);
  scan(document);
  // Boxes the app adds later (answer editors, story cards) get links too.
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; if (n.tagName === 'TEXTAREA') enhance(n); else scan(n); } })
    .observe(document.body, { childList: true, subtree: true });
})();

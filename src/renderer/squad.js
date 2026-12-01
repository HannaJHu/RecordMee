// The cheer squad: 10 original cartoon characters that walk in from the sides when you celebrate,
// throw their arms up with "Whoop whoop!" bubbles, then walk back off the screen.
// All drawn as SVG (vector), so they stay sharp at any size. Pick yours in Settings, Advanced, Cheer squad.
// You can also add up to 3 of your own pictures or GIFs (they hop and cheer too).
(function () {
  const INK = '#2b2540';
  const eyes = (x1, x2, y, r = 4.2) => [x1, x2].map((x) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x + 1.4}" cy="${y - 1.5}" r="${r * 0.32}" fill="#fff"/>`).join('');
  const smile = (cx, y, w = 6) => `<path d="M${cx - w} ${y} q${w} ${w * 0.9} ${w * 2} 0" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`;
  const cheeks = (x1, x2, y) => [x1, x2].map((x) => `<ellipse cx="${x}" cy="${y}" rx="4.5" ry="2.8" fill="#FF8FB1" opacity=".55"/>`).join('');
  // A limb with an ink outline, so it looks hand-drawn. side -1 = left, 1 = right.
  const stroke2 = (d, color, w = 6.5) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 3}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
  const arm = (side, x, y, color) => `<g class="limb ${side < 0 ? 'al' : 'ar'}" data-o="${x}px ${y}px">${stroke2(`M${x} ${y} q${side * 8} 8 ${side * 12} 18`, color)}<circle cx="${x + side * 12}" cy="${y + 18}" r="5" fill="${color}" stroke="${INK}" stroke-width="1.8"/></g>`;
  const leg = (side, x, y, color, shoe) => {
    const len = Math.max(10, 128 - y);
    return `<g class="limb ${side < 0 ? 'll' : 'lr'}" data-o="${x}px ${y}px">${stroke2(`M${x} ${y} v${len}`, color, 6)}<ellipse cx="${x + side * 3}" cy="${y + len + 2}" rx="8.5" ry="4.6" fill="${shoe}" stroke="${INK}" stroke-width="2"/></g>`;
  };
  const S2 = `stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"`;

  // Each character: what it looks like, and where its arms and legs join the body.
  const CAST = [
    { id: 'volt', name: 'Volt', line: 'A tiny robot full of energy',
      arms: [25, 75, 80, '#7C5CFF'], legs: [40, 60, 110, '#6b6385', '#5BB8F0'],
      body: `<line x1="50" y1="40" x2="50" y2="27" stroke="${INK}" stroke-width="2.5"/><circle cx="50" cy="23" r="5" fill="#FFD166" ${S2}/>
        <rect x="24" y="40" width="52" height="72" rx="16" fill="#9B87F5" ${S2}/><rect x="31" y="49" width="38" height="27" rx="10" fill="#EDE8FF" stroke="${INK}" stroke-width="2"/>
        ${eyes(42, 58, 61)}${smile(50, 68, 5)}<path d="M53 82 l-8 11 h6 l-4 10 l12 -14 h-6 l4 -7z" fill="#FFD166" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` },
    { id: 'cap', name: 'Cap', line: 'A capacitor that stores up cheers',
      arms: [29, 71, 78, '#8FD3FF'], legs: [40, 60, 112, '#A7ADB4', '#7C5CFF'],
      body: `<rect x="28" y="28" width="44" height="84" rx="12" fill="#5BB8F0" ${S2}/><ellipse cx="50" cy="32" rx="20" ry="5" fill="#8FD3FF" stroke="${INK}" stroke-width="2"/>
        <rect x="58" y="40" width="9" height="66" rx="4" fill="#2E6FB0"/><path d="M60.5 52h4M60.5 68h4M60.5 84h4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        ${eyes(39, 52, 62)}${smile(45.5, 70, 5)}${cheeks(35, 56, 69)}` },
    { id: 'mochi', name: 'Mochi', line: 'A sleepy cat who wakes up for you',
      arms: [23, 77, 86, '#F6E7D3'], legs: [40, 60, 110, '#F6E7D3', '#FF8FB1'],
      body: `${stroke2('M76 102 q20 -4 12 -28', '#F6E7D3', 6)}
        <path d="M28 58 l3 -22 l15 12z" fill="#F6E7D3" ${S2}/><path d="M72 58 l-3 -22 l-15 12z" fill="#F6E7D3" ${S2}/>
        <path d="M32 50 l1 -8 l6 5z M68 50 l-1 -8 l-6 5z" fill="#FFB3C7"/>
        <ellipse cx="50" cy="80" rx="30" ry="33" fill="#F6E7D3" ${S2}/><ellipse cx="50" cy="94" rx="15" ry="13" fill="#FFF8EE"/>
        <path d="M37 72 q4 4 8 0 M55 72 q4 4 8 0" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M48 77 h4 l-2 2.6z" fill="#FF8FB1" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M46 82 q2 2.2 4 0 q2 2.2 4 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
        <path d="M30 78 h-9 M31 82 l-8 3 M70 78 h9 M69 82 l8 3" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>${cheeks(36, 64, 79)}` },
    { id: 'dot', name: 'Dot', line: 'A duckling in a hard hat',
      arms: [23, 77, 84, '#FFD15C'], legs: [40, 60, 110, '#FF8C42', '#FF8C42'],
      body: `<ellipse cx="50" cy="82" rx="28" ry="31" fill="#FFE08A" ${S2}/>
        <path d="M28 57 a22 20 0 0 1 44 0z" fill="#FF9F43" ${S2}/><rect x="21" y="54" width="58" height="7" rx="3.5" fill="#FF9F43" stroke="${INK}" stroke-width="2"/>
        <path d="M50 38 v15" stroke="${INK}" stroke-width="2"/>${eyes(41, 59, 70)}
        <ellipse cx="50" cy="80" rx="9" ry="4.6" fill="#FF8C42" stroke="${INK}" stroke-width="2"/>${cheeks(34, 66, 78)}` },
    { id: 'axel', name: 'Axel', line: 'A smiley axolotl',
      arms: [24, 76, 86, '#FFB3C7'], legs: [40, 60, 110, '#FFB3C7', '#E0559A'],
      body: `<path d="M27 58 q-12 -6 -14 -15 M25 67 q-14 0 -18 -7 M27 76 q-12 4 -16 11 M73 58 q12 -6 14 -15 M75 67 q14 0 18 -7 M73 76 q12 4 16 11" fill="none" stroke="#E0559A" stroke-width="5" stroke-linecap="round"/>
        <ellipse cx="50" cy="78" rx="28" ry="34" fill="#FFB3C7" ${S2}/><ellipse cx="50" cy="94" rx="16" ry="14" fill="#FFD6E2"/>
        ${eyes(39, 61, 68, 3.6)}<path d="M37 77 q13 10 26 0" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>${cheeks(33, 67, 76)}` },
    { id: 'pip', name: 'Pip', line: 'A penguin in a cozy scarf',
      arms: [24, 76, 86, '#34406B'], legs: [42, 58, 112, '#FFB86B', '#FFB86B'],
      body: `<ellipse cx="50" cy="78" rx="28" ry="36" fill="#34406B" ${S2}/><ellipse cx="50" cy="88" rx="18" ry="24" fill="#fff"/>
        <circle cx="42" cy="61" r="6" fill="#fff"/><circle cx="58" cy="61" r="6" fill="#fff"/>${eyes(42, 58, 61, 3.3)}
        <path d="M45 68 l5 6 l5 -6z" fill="#FFB86B" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M24 78 q26 11 52 0 v7 q-26 11 -52 0z" fill="#5BB8F0" stroke="${INK}" stroke-width="2"/><path d="M62 86 l5 17 l-9 -3z" fill="#5BB8F0" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>` },
    { id: 'ohm', name: 'Ohm', line: "A resistor who can't resist cheering",
      arms: [31, 69, 74, '#A7ADB4'], legs: [42, 58, 112, '#A7ADB4', '#6d55d9'],
      body: `<rect x="30" y="28" width="40" height="84" rx="14" fill="#EBD9B4" ${S2}/>
        <rect x="31.3" y="42" width="37.4" height="6" fill="#8B5A2B"/><rect x="31.3" y="51" width="37.4" height="6" fill="${INK}"/><rect x="31.3" y="88" width="37.4" height="6" fill="#E4573D"/><rect x="31.3" y="97" width="37.4" height="5" fill="#D4A24C"/>
        ${eyes(43, 57, 69, 3.6)}${smile(50, 76, 4.5)}${cheeks(37, 63, 75)}` },
    { id: 'sprout', name: 'Sprout', line: 'A little plant that grows with you',
      arms: [31, 69, 70, '#6BCB77'], legs: [40, 60, 108, '#6BCB77', '#E07A5F'],
      body: `<path d="M50 50 v-10" stroke="#3a9d52" stroke-width="3" stroke-linecap="round"/>
        <path d="M50 42 q-22 -4 -25 -24 q21 1 25 24z" fill="#6BCB77" ${S2}/><path d="M50 42 q20 -9 27 -27 q-23 1 -27 27z" fill="#4FD1C5" ${S2}/>
        <path d="M28 60 h44 l-6 50 h-32z" fill="#E07A5F" ${S2}/><rect x="24" y="48" width="52" height="13" rx="4" fill="#E98A6B" ${S2}/>
        ${eyes(42, 58, 77)}${smile(50, 85, 5)}${cheeks(36, 64, 84)}` },
    { id: 'nimbus', name: 'Nimbus', line: 'A soft little cloud',
      arms: [20, 80, 90, '#D7EEFF'], legs: [42, 58, 109, '#D7EEFF', '#5BB8F0'],
      body: `${[[36, 88, 18], [52, 71, 22], [68, 86, 18], [50, 94, 18]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${INK}" stroke-width="5"/>`).join('')}
        ${[[36, 88, 18], [52, 71, 22], [68, 86, 18], [50, 94, 18]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`).join('')}
        ${eyes(43, 59, 82)}${smile(51, 89, 5)}${cheeks(36, 66, 88)}` },
    { id: 'luma', name: 'Luma', line: 'An LED who lights up for you',
      arms: [29, 71, 78, '#A7ADB4'], legs: [42, 58, 102, '#A7ADB4', '#9B87F5'],
      body: `<circle cx="50" cy="62" r="36" fill="#FFD166" opacity=".28"/>
        <path d="M28 96 v-40 a22 22 0 0 1 44 0 v40z" fill="#FF7A90" ${S2}/><path d="M36 54 a14 14 0 0 1 10 -12" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".85"/>
        <rect x="24" y="94" width="52" height="8" rx="3" fill="#FF5C7A" stroke="${INK}" stroke-width="2"/>
        ${eyes(41, 59, 68)}${smile(50, 76, 5)}` },
  ];

  function svg(c) {
    const [axl, axr, ay, acol] = c.arms; const [lxl, lxr, ly, lcol, shoe] = c.legs;
    return `<svg viewBox="0 0 100 140" aria-hidden="true"><g class="fig">${leg(-1, lxl, ly, lcol, shoe)}${leg(1, lxr, ly, lcol, shoe)}${c.body}${arm(-1, axl, ay, acol)}${arm(1, axr, ay, acol)}</g></svg>`;
  }
  // Limbs turn around their joint (set here because the origin is in the drawing's own units).
  const joints = (root) => root.querySelectorAll('[data-o]').forEach((g) => { g.style.transformOrigin = g.dataset.o; });

  const CHEERS = ['Whoop whoop!', 'Whoop whoop!', 'Woo-hoo!', 'You did it!'];
  async function customUrl(slot) {
    try { const r = await window.rm.photoGet(slot); return r ? URL.createObjectURL(new Blob([r.bytes], { type: r.mime })) : ''; } catch { return ''; }
  }

  async function play() {
    const S = (window.RM && window.RM.S) || {};
    if (S.squadOn === false) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelector('.squad')?.remove();
    const custom = ['cheer1', 'cheer2', 'cheer3'].filter((k) => (S.photos || {})[k]);
    const all = [...CAST.map((c) => c.id), ...custom];
    let pool = (S.squadPicks || []).filter((id) => all.includes(id));
    if (!pool.length) pool = all; // none picked = surprise me
    const n = Math.max(1, Math.min(4, Number(S.squadCount) || 3, pool.length));
    const picks = [...pool].sort(() => Math.random() - 0.5).slice(0, n);

    const stage = document.createElement('div'); stage.className = 'squad'; document.body.appendChild(stage);
    const W = innerWidth; const size = Math.max(70, Math.min(104, W * 0.09));
    const walkers = [];
    for (let i = 0; i < picks.length; i++) {
      const id = picks[i]; const el = document.createElement('div'); el.className = 'walker';
      el.style.width = `${size}px`;
      const c = CAST.find((x) => x.id === id);
      if (c) el.innerHTML = svg(c);
      else { const url = await customUrl(id); if (!url) continue; el.innerHTML = `<img class="fig own" src="${url}" alt="">`; }
      el.insertAdjacentHTML('beforeend', `<div class="bubble${i % 2 ? ' high' : ''}">${CHEERS[i % CHEERS.length]}</div>`);
      joints(el);
      // Left half walks in from the left, right half from the right. They stop spread out along the bottom.
      const slot = picks.length === 1 ? 0.14 : 0.08 + (i / (picks.length - 1)) * 0.84;
      const fromLeft = slot < 0.5; // each one walks in from its own side
      const target = Math.round(W * slot - size / 2);
      const start = fromLeft ? -size - 20 : W + 20;
      el.style.left = `${start}px`; stage.appendChild(el);
      walkers.push({ el, start, target, delay: (fromLeft ? i : picks.length - 1 - i) * 300 });
    }
    const speed = 240; // pixels a second
    for (const w of walkers) {
      const t = Math.abs(w.target - w.start) / speed;
      w.walk = t;
      setTimeout(() => {
        w.el.style.transition = `left ${t}s linear`; w.el.classList.add('walking');
        requestAnimationFrame(() => { w.el.style.left = `${w.target}px`; });
        setTimeout(() => { w.el.classList.remove('walking'); w.el.classList.add('cheer'); }, t * 1000);
      }, w.delay);
    }
    // Everyone cheers together, then waves and walks back the way they came.
    const longest = Math.max(...walkers.map((w) => w.delay + w.walk * 1000), 0);
    const leaveAt = longest + 2800;
    walkers.forEach((w, i) => setTimeout(() => {
      w.el.classList.remove('cheer'); w.el.classList.add('walking');
      w.el.style.left = `${w.start}px`;
    }, leaveAt + i * 180));
    setTimeout(() => { stage.querySelectorAll('img.own').forEach((im) => URL.revokeObjectURL(im.src)); stage.remove(); },
      leaveAt + walkers.length * 180 + Math.max(...walkers.map((w) => w.walk), 0) * 1000 + 300);
  }

  window.Squad = { CAST, svg: (id) => { const c = CAST.find((x) => x.id === id); return c ? svg(c) : ''; }, joints, play };
})();

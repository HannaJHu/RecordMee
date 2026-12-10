// Helpers for matching a heard interview question to her saved questions (Q&A banks).
// - Company names as speech-to-text writes them ("a s p", "a.s.p.", "space x") become one company word ("asp", "spacex").
// - Misheard project words ("hall back", "hyper excite") are fixed using her own words (saved questions, fact sheet).
// - Same-meaning phrases ("took the lead", "pick up a new skill fast") become the words her saved questions use.
// - COMPANY QUESTIONS: questions about her or about this company. Their answers belong to one interview's bank.

// ---------- company questions (the one list) ----------
// Each kind is a question about HER or about THE COMPANY. A saved answer to one of these is only used for the
// interview it was saved in (or, with no interview picked, the company they named).
// "co" in a pattern stands for any company name she has an interview with.
const ROLEWORD = '(?:role|position|internship|intern|job|team|program|opportunity|opening)';
const COMPANY_QUESTIONS = {
  intro: [
    /\b(?:tell|telling) (?:me|us) (?:a (?:little )?(?:bit )?|more |a little )?about (?:yourself|you)\b(?! (?:did|do|were|are|had|have|worked|built|made|used|handled|learned|solved|led|faced))/,
    /\bintroduce yourself\b/, /\bwalk (?:me|us) through (?:your|ur) (?:resume|background|journey|story|experience so far)\b/,
    /\b(?:a (?:little )?bit|little|more) about (?:you|yourself)\b(?! (?:did|do|were|had|worked|built))/,
    /\b(?:tell|share|give|walk) (?:me|us)? ?(?:a (?:little |quick )?bit |a little |a quick |more |briefly )?(?:about |through )?your background\b(?! (?:in|with|on))/,
    /\b(?:quick |brief |short |little )?intro(?:duction)? (?:about|of|on) (?:yourself|you)\b/, /\b(?:overview|summary|rundown) of (?:your|ur) (?:background|resume|experience)\b(?! (?:in|with|on))/, /\byour (?:story|journey) so far\b/,
  ],
  whyCompany: [
    /\bwhy (?:do |would |did )?you (?:want|like|wanna|wish|hope|choose|chose|pick|apply|applied)(?: to)? (?:work|intern|join|be|apply|come)(?: (?:here|there)\b| (?:at|for|with|to|in) (?:co|us|this company|our company|our team|the team|the company)\b| (?:co|us|our team|the team)\b|\s*$)/,
    /\bwhy (?:co|us|here|this company|our company)\b/,
    /\bwhat (?:made|makes|drew|draws|brought|brings|attracted|attracts|led|got) you (?:to )?(?:apply|applying|want to work|want to join|want to apply|want to intern|interested)?(?: (?:to|at|for|in|with))? ?(?:co|us|here|this company|our company|working (?:here|at co|with us|for us))\b/,
    /\b(?:interested|interest) in (?:working (?:at|for|with) )?(?:co|us|our company|this company)\b/,
    /\bwhy (?:did|do) you (?:apply|want to apply)(?: (?:to|at|for|here))?(?: co| us| here)?\s*$/,
  ],
  whyRole: [
    new RegExp(`\\bwhy (?:are|were) you interested in (?:this|the|our) ${ROLEWORD}`),
    new RegExp(`\\bwhat (?:got|gets|made|makes|drew|draws) you (?:interested in|to apply (?:to|for)|apply (?:to|for)|want to apply (?:to|for)) (?:this|the|our) ${ROLEWORD}`),
    new RegExp(`\\bwhat interests you (?:about|in) (?:this|the|our) ${ROLEWORD}`),
    new RegExp(`\\bwhy (?:this|the|our) ${ROLEWORD}\\b`), new RegExp(`\\bwhy (?:do you want|did you apply for|did you apply to) (?:this|the|our) ${ROLEWORD}`),
    new RegExp(`\\b(?:interested|interest) in (?:this|the|our) ${ROLEWORD}`),
  ],
  fit: [
    /\bwhy should (?:we|i) hire you\b/,
    /\b(?:why|what makes you|what would make you|why would you be|why are you|how are you) (?:a |the )?(?:good|great|strong|right|best|perfect) (?:fit|candidate|match)\b/,
    /\bwhat makes you (?:a |the )?(?:good|great|strong|right|best|perfect|qualified)\b/, /\bwhy (?:would|are) you (?:be )?(?:a )?(?:good|great|strong) fit\b/,
    /\bwhat (?:makes|would make) you stand out\b/,
  ],
  knowUs: [
    /\bwhat do you know about (?:us|co|our company|the company|this company|what we do)\b/, /\bhow much do you know about (?:us|co|our company|what we do)\b/,
    /\bwhat do you know about (?:our|the) (?:company|mission)\b/,
  ],
  questionsForUs: [
    /\b(?:do|did) you have (?:any )?(?:questions|anything you(?:d| would)? (?:like|want) to ask)(?: for (?:me|us|the team)\b| (?:to ask|you want to ask)(?: (?:me|us))?\b|\s*$)/,
    /\bany questions for (?:me|us)\b/, /\bwhat questions do you have(?: for (?:me|us))?\s*$/, /\banything (?:you(?:d| would)? (?:like|want) to|else you want to) ask (?:me|us)\b/,
  ],
  fiveYears: [/\bwhere do you see yourself\b/, /\bwhere (?:do|would) you (?:want|like|hope|plan|expect) to be\b/, /\bwhat do you (?:want|hope|see yourself) to be doing\b/,
    /\byour (?:long term |longterm |future )?(?:career )?(?:goals?|plans?) (?:for the future|after (?:you )?graduat\w*|in (?:five|5|ten|10) years|long term)\b/,
    /\byour (?:long term|longterm|future) (?:career )?(?:goals?|plans?)\b/, /\byour career goals?\b/],
  strength: [/\bwhat (?:are|is|would you say (?:are|is)|do you think (?:are|is)) your (?:greatest |biggest |main |top |key |best )?strengths?\b/, /\byour (?:greatest|biggest|main|top|key|best) strengths?\b/],
  weakness: [
    /\byour (?:\w+ ){0,2}weakness(?:es)?\b(?! (?:of|in|with|for)\b)/, /\bweakness(?:es)? (?:that )?you (?:have|would|think|see|struggle|are)\b/,
    /\b(?:one|a|any|biggest|greatest|main) weakness (?:that )?you\b/, /\bwhats? (?:one|a) weakness\b(?! (?:of|in|with)\b)/,
    /\byour (?:\w+ )?weak (?:point|spot|area)s?\b(?! (?:of|in|with)\b)/, /\b(?:you(?:re| are)?|yourself) (?:\w+ ){0,2}(?:work|working|trying) (?:on improving|to improve)\b/,
    /\b(?:your|you(?:r)? (?:have|see|would)) (?:\w+ ){0,2}areas? (?:of|for) (?:improvement|growth)\b/, /\bareas? (?:of|for) (?:improvement|growth) (?:for you|you have|you see in yourself)\b/, /\b(?:an area|areas|a skill|skills|something) (?:you(?:d| would)? (?:like|want) to|you(?:re| are)? trying to) (?:improve|get better|grow)\b/, /\bwhat would you (?:improve|work on) about yourself\b/, /\bsomething you(?: are|re)? trying to get better at\b/,
  ],
};
// Close kinds: when the bank has no saved question of the exact kind, one of these is used instead.
const FAMILY = { whyCompany: ['whyRole', 'fit'], whyRole: ['whyCompany', 'fit'], fit: ['whyRole', 'whyCompany'] };

// ---------- small text tools ----------
function lev(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// A rough "sounds like" key: consonants only, same-sounding letters merged ("hallback" and "halbach" both give "hlbk").
function sound(w) {
  const s = String(w).toLowerCase();
  return s[0] + s.slice(1).replace(/ph/g, 'f').replace(/(ch|ck|c|q|g)/g, 'k').replace(/[zs]/g, 's').replace(/[aeiouyhw]/g, '')
    .replace(/(.)\1+/g, '$1');
}
const COMMON_FIRST = new Set(['general', 'united', 'american', 'national', 'advanced', 'applied', 'international', 'first', 'new', 'global', 'the', 'north', 'south', 'west', 'east', 'western', 'eastern', 'pacific', 'southern', 'northern', 'blue', 'red', 'green']);
const letters = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');

// The words a company can be called by. "ASP (Advanced Sterilization Products)" -> key "asp";
// names "asp", "advancedsterilizationproducts". "Lockheed Martin" -> "lockheedmartin", "lockheed", "lm".
function companyNames(company) {
  const raw = String(company || '').trim(); if (!raw) return null;
  const main = raw.split('(')[0].trim(); const inner = (raw.match(/\(([^)]*)\)/) || [])[1] || '';
  const names = new Set();
  const add = (part) => {
    const words = part.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const joined = words.join(''); if (joined.length >= 2) names.add(joined);
    if (words.length >= 2) {
      const acro = words.map((w) => w[0]).join(''); if (acro.length >= 3) names.add(acro);
      if (words[0].length >= 4 && !COMMON_FIRST.has(words[0])) names.add(words[0]);
    }
  };
  add(main); add(inner);
  const key = letters(main) || letters(inner);
  return key ? { key, names } : null;
}

// Proper names and project words from her own text (capitalized in the middle of a sentence, or mixed case),
// used to fix misheard words. Lowercase, 5+ letters.
// Common words (even when written with a capital, like "Altium Designer" or "Design Controls") are never used,
// so "designed" is never "fixed" to "designer". Nor is a word she also writes in lowercase somewhere.
const COMMON = new Set(('about above after again against around being below between both build built center class classes control controls '
  + 'design designs designer designed engineer engineers engineering electrical mechanical computer science student students school '
  + 'university college team teams lead leader leadership member members project projects product products system systems signal signals '
  + 'circuit circuits test tests testing tested quality medical device devices power energy data model models analysis research '
  + 'thermal testing validation verification management manager communication teamwork problem problems solving skills skill '
  + 'society women world earth middle summer winter spring fall housing applied innovation competition finalist winner startup startups '
  + 'founder founded favorite classes embedded hiking photography excel python matlab fusion arduino time times great general national '
  + 'american united first state states health science sciences technology technologies company companies group program programs '
  + 'during before while where which their there these those other under first second third north south west east').split(' '));
function vocabFrom(text) {
  const raw = String(text || '');
  const lower = new Set((raw.match(/\b[a-z][a-z0-9]*\b/g) || []));
  const out = new Set();
  for (const sentence of raw.split(/[.!?\n]+/)) {
    const words = sentence.split(/[^A-Za-z0-9]+/).filter(Boolean);
    words.forEach((w, i) => {
      const mixed = /[a-z][A-Z]/.test(w); // HyperXite, SolidWorks
      const lw = w.toLowerCase();
      if (w.length < 5 || !(mixed || (i > 0 && /^[A-Z]/.test(w)))) return;
      if (!mixed && (COMMON.has(lw) || lower.has(lw))) return;
      out.add(lw);
    });
  }
  return out;
}
// "designed" and "designer", "control" and "controls": the same word with another ending, never a mishearing.
function sameRoot(a, b) {
  let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n >= 4 && n >= Math.min(a.length, b.length) - 3;
}

// Same-meaning phrases, said many ways, written the way her saved questions say them.
const PHRASES = [
  [/\b(?:took|take|taken|taking|stepped up to take|step up and take) (?:the )?(?:lead|initiative|charge)\b/g, 'led'],
  [/\b(?:stepped|step) up\b/g, 'led'],
  [/\bcollaborat\w*\b/g, 'worked with team'],
  [/\bworked (?:with|alongside) (?:other people|others|people)\b/g, 'worked with team'],
  [/\bpick(?:ed|ing|s)? up (?:a |an |some )?(?:new )?(skill|skills|tool|language|technology|topic|something)\b/g, 'learn $1'],
  [/\b(?:get|got|getting) up to speed\b/g, 'learn quickly'],
  [/\b(?:fast|rapidly|quick)\b/g, 'quickly'],
  [/\bset ?backs?\b/g, 'failure'],
  [/\bfell short\b/g, 'failed'], [/\bdidn ?t (?:go|work out) (?:as planned|well)\b/g, 'failed'],
  [/\bbiggest\b/g, 'greatest'],
];

// Heard (or saved) text -> { text: normalized words, named: Set of company keys they said }.
// ctx: { companies: [{ key, names }], vocab: Set }
function normalize(text, ctx = {}) {
  let t = String(text || '').toLowerCase().replace(/[’`]/g, "'");
  t = t.replace(/\b([a-z])\.(?=\s*[a-z]\b\.?)/g, '$1 ').replace(/'s\b/g, '').replace(/'/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  let words = t ? t.split(' ') : [];
  const named = new Set(); const contrast = new Set();
  // Company names: 1 to 4 words joined ("space x" -> "spacex", "a s p" -> "asp"). Spelled letters and
  // multi-word names may be off by one letter ("space ex"); one whole word must be exact ("spaces" is not "spacex").
  const companies = ctx.companies || [];
  if (companies.length) {
    const out = [];
    for (let i = 0; i < words.length;) {
      let hit = null;
      for (let n = Math.min(4, words.length - i); n >= 1 && !hit; n--) {
        const span = words.slice(i, i + n); const joined = span.join('');
        if (n > 1 && !span.every((w) => w.length <= 2) && joined.length < 5) continue;
        for (const c of companies) {
          for (const name of c.names) {
            if (joined === name) { hit = { c, n }; break; }
            if (n > 1 && name.length >= 5 && joined.length >= 5 && lev(joined, name) <= 1) { hit = { c, n }; break; }
          }
          if (hit) break;
        }
      }
      if (hit) {
        // "instead of SpaceX", "rather than SpaceX", "over SpaceX": that company is the other choice, not the one asked about.
        const before = out.slice(-2).join(' ');
        if (/(?:^| )(?:instead of|rather than|than|over|versus|vs|and not|not|like|besides)$/.test(before)) contrast.add(hit.c.key); else named.add(hit.c.key);
        out.push(hit.c.key); i += hit.n;
      } else { out.push(words[i]); i++; }
    }
    words = out;
  }
  // Misheard project words: two words joined ("hall back" -> "halbach") or one long word off by one letter.
  const vocab = ctx.vocab;
  if (vocab && vocab.size) {
    const close = (w) => {
      if (vocab.has(w)) return w;
      for (const v of vocab) {
        if (Math.abs(v.length - w.length) > 3 || sameRoot(w, v)) continue;
        const d = lev(w, v);
        if (d <= Math.max(1, Math.floor(v.length * 0.25)) || (d <= 3 && sound(w) === sound(v) && sound(v).length >= 3)) return v;
      }
      return '';
    };
    const out = [];
    for (let i = 0; i < words.length; i++) {
      const a = words[i]; const b = words[i + 1];
      if (b && a.length >= 3 && b.length >= 2 && (a + b).length >= 6 && !vocab.has(a) && !vocab.has(b)) {
        const v = close(a + b); if (v) { out.push(v); i++; continue; }
      }
      if (a.length >= 7 && !vocab.has(a)) {
        const v = [...vocab].find((x) => x.length >= 7 && lev(a, x) <= 1 && !sameRoot(a, x)); if (v) { out.push(v); continue; }
      }
      out.push(a);
    }
    words = out;
  }
  t = words.join(' ');
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  for (const k of named) contrast.delete(k);
  return { text: t, named, contrast };
}

// Which company question this is ('' when it is not one). Company words in the text count as "co".
function questionKind(normText, companyKeys = []) {
  let t = ` ${normText} `;
  for (const k of companyKeys) t = t.split(` ${k} `).join(' co ');
  t = t.trim();
  for (const [kind, list] of Object.entries(COMPANY_QUESTIONS)) if (list.some((re) => re.test(t))) return kind;
  return '';
}

module.exports = { COMPANY_QUESTIONS, FAMILY, normalize, questionKind, companyNames, vocabFrom, lev, sound };

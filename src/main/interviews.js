// Interview prep data: your interviews, their questions, your stories, kept answers and practice tries.
// Saved as one file in %APPDATA%\RecordMee\interviews.json. Fields are only ever added, never removed.
const fs = require('fs');
const path = require('path');

const STAGES = {
  recruiter: 'Recruiter or HR screen',
  behavioral: 'Behavioral',
  technical: 'Technical',
  final: 'Hiring manager or final round',
};

// Target spoken length in seconds, by question type (from the interview skill).
const TARGET = {
  intro: [60, 90], behavioral: [90, 150], project: [60, 120], technical: [30, 120],
  motivation: [45, 60], logistics: [15, 30], weakness: [45, 90], general: [30, 90],
};

// Quick, free guess of a question's type from its words.
function questionType(text) {
  const t = String(text).toLowerCase();
  if (/tell me about yourself|walk me through your (resume|background)|introduce yourself/.test(t)) return 'intro';
  if (/tell me about a time|give (me )?an example|describe a (time|situation)|how do you handle|have you ever|a time when/.test(t)) return 'behavioral';
  if (/weakness|failure|failed|mistake|what would you (do|change) differently/.test(t)) return 'weakness';
  if (/^why\b|why (do you want|this|our|us|here)|what interests you|what do you know about (us|the company)/.test(t)) return 'motivation';
  if (/salary|start date|when can you start|relocat|visa|sponsor|availability|hours/.test(t)) return 'logistics';
  if (/walk me through|your project|what did you (build|design|work on)|which part did you/.test(t)) return 'project';
  if (/how (does|do|would)|what is|explain|calculate|estimate|design a|derive|what happens if|why does/.test(t)) return 'technical';
  return 'general';
}

// Practice sets that don't belong to one interview: technical drills and resume roast.
const DRILLS = {
  tech: { company: 'Technical practice', stage: 'technical' },
  roast: { company: 'Resume roast', stage: 'final' },
};

const id = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

// The words that tell questions apart. Little words ("tell me about a time") and endings ("projects", "designed") are ignored,
// so "Walk me through a project you designed" matches "Tell me about a project you design".
const STOP = new Set(('the and for are was were you your yours can could would will about tell that this with have has had did does our any some '
  + 'time there they them its from into like just also been being more most give describe walk through talk share what how why when where which who '
  + 'whom whose please really kind sort maybe okay yeah great thanks thank sure well one get got us we me my ever let lets youve youre im '
  + 'say wanna gonna something thing things example bit little lot start whats thats theres show showed shown demonstrate demonstrated').split(' '));
// Word endings: "projects", "designed", "challenges", "studies" all come down to one root.
// The final "e" goes too, so "challenge" and "challenges" (or "issue" and "issues") are the same word.
const stem = (w) => {
  if (/ss$/.test(w)) return w; // "class", "process", "weakness": not a plural
  let r = w.replace(/sses$/, 'ss').replace(/(ies|ied)$/, (m) => (w.length - m.length >= 3 ? 'y' : m));
  if (r === w) r = w.replace(/(ings?|edly|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m));
  return r.length > 4 ? r.replace(/e$/, '') : r;
};
// Words that mean the same thing in an interview question, so a speech-to-text paraphrase still matches.
const SAME = {
  teammate: 'team', teammates: 'team', coworker: 'team', coworkers: 'team', colleague: 'team', colleagues: 'team', group: 'team', groups: 'team',
  disagreement: 'conflict', disagreements: 'conflict', disagree: 'conflict', disagreed: 'conflict', argument: 'conflict', conflicts: 'conflict',
  failure: 'fail', failures: 'fail', failed: 'fail', mistake: 'fail', mistakes: 'fail',
  difficult: 'challeng', hard: 'challeng', obstacle: 'challeng', obstacles: 'challeng', tough: 'challeng', challenging: 'challeng',
  led: 'lead', leader: 'lead', leadership: 'lead', leading: 'lead',
  proudest: 'proud', greatest: 'biggest', main: 'biggest', favourite: 'favorite', weak: 'weakness', weaknesses: 'weakness', strong: 'strength', strengths: 'strength',
  job: 'role', position: 'role', internship: 'role', company: 'here', organization: 'here',
};
const SOFT = new Set(['biggest', 'best', 'worst', 'top', 'favorite']); // words that only rank the main word
const root = (w) => SAME[w] || stem(w);
function keyWords(text) {
  return new Set((String(text).toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP.has(w)).map(root));
}
// How much of the saved question's key words were heard. Needs at least 2 shared key words. A question with only one key word
// ("Why ASP?") must also match most of its plain words ("why", "asp"), or be the only key word they said,
// so "what does an intern at ASP do" doesn't count.
const plainWords = (t) => new Set((String(t).toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]{3,}/g) || []).map(root));
function matchScore(question, heard, h = keyWords(heard)) {
  const w = keyWords(question); let both = 0; for (const x of w) if (h.has(x)) both++;
  if (w.size >= 2) {
    if (both >= 2) return both / w.size;
    // A short saved question whose second key word only says "biggest" or "best", and a heard question that is
    // just the main word: "What are your weaknesses?" for "What is your greatest weakness?".
    // ("Which team are you on?" still doesn't match "a time you worked with a team": "worked" is not a soft word.)
    if (w.size === 2 && both === 1 && h.size === 1) { const [x] = h; return [...w].some((k) => k !== x && SOFT.has(k)) ? 0.6 : 0; }
    return 0;
  }
  if (!both) return 0;
  // One shared key word: it still needs most of the plain words too, so short follow-ups ("Why did it fail?") don't match a story.
  const pw = plainWords(question); const ph = plainWords(heard); let p = 0; for (const x of pw) if (ph.has(x)) p++;
  return pw.size && p / pw.size >= (h.size === 1 ? 0.5 : 0.75) ? 1 : 0;
}
const LIVE_MATCH = 0.45; const OTHER_MATCH = 0.6;
// A "draft" saved from a call transcript: what she said, as speech-to-text heard it (short, unchecked, names misspelled).
// Kept on the Interview page so she can keep, edit or drop it, but NEVER shown live as a prepared answer.
const FROM_CALL = 'What you said in the call';
const fromCall = (d) => Boolean(d && (d.fromCall || d.model === FROM_CALL));

class Interviews {
  constructor(dir) { this.file = path.join(dir, 'interviews.json'); this.data = this.load(); }

  load() {
    const empty = { interviews: [], stories: [], activeInterview: '', drills: {} };
    if (!fs.existsSync(this.file)) return empty;
    try {
      const data = { ...empty, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
      // Drafts saved from a call by 0.8.5 and before had only the label: mark them (a field added, nothing removed).
      for (const iv of data.interviews || []) for (const q of iv.questions || []) if (q.draft && q.draft.model === FROM_CALL) q.draft.fromCall = true;
      return data;
    } catch {
      try { fs.copyFileSync(this.file, `${this.file}.damaged-${Date.now()}`); } catch { /* ignore */ }
      return empty;
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 1));
    fs.renameSync(`${this.file}.tmp`, this.file);
    return this.data;
  }

  get(ivId) {
    if (DRILLS[ivId]) { // made the first time it's used
      this.data.drills = this.data.drills || {};
      if (!this.data.drills[ivId]) this.data.drills[ivId] = { id: ivId, ...DRILLS[ivId], questions: [] };
      return this.data.drills[ivId];
    }
    return this.data.interviews.find((x) => x.id === ivId);
  }
  question(ivId, qId) { return this.get(ivId)?.questions.find((q) => q.id === qId); }

  upsertInterview(iv) {
    const old = iv.id && this.get(iv.id);
    // Small changes (status, date, round type) don't switch which interview you are working on.
    const small = old && Object.keys(iv).every((k) => ['id', 'status', 'when', 'roundType', 'notes', 'rules', 'askThem'].includes(k));
    const prevActive = this.data.activeInterview;
    if (old) Object.assign(old, iv, { questions: old.questions });
    else this.data.interviews.unshift({ id: id('iv'), questions: [], createdAt: new Date().toISOString(), ...iv, questions: [] });
    const saved = old || this.data.interviews[0];
    this.data.activeInterview = small ? prevActive : saved.id;
    this.save();
    return saved;
  }
  deleteInterview(ivId) {
    this.data.interviews = this.data.interviews.filter((x) => x.id !== ivId);
    if (this.data.activeInterview === ivId) this.data.activeInterview = '';
    return this.save();
  }
  setActive(ivId) { this.data.activeInterview = ivId; return this.save(); }

  // Adds questions, skipping ones already there. source: 'mine' | 'ai' | 'followup' | 'heard'
  // How a round went. 'next' moves the interview to the next stage (answers and notes carry over);
  // 'rejected' and 'offer' close it out. Every round is kept in iv.rounds.
  // Undo the last round: back to the stage it was, open again.
  undoOutcome(ivId) {
    const iv = this.get(ivId); if (!iv || !(iv.rounds || []).length) return null;
    const last = iv.rounds.pop(); iv.stage = last.stage; iv.status = 'active';
    this.save(); return iv;
  }
  setOutcome(ivId, outcome, nextStage) {
    const iv = this.get(ivId); if (!iv || !['next', 'rejected', 'offer'].includes(outcome)) return null;
    if (outcome !== 'next' && iv.status === outcome) return iv; // already saved: don't add the same round twice
    iv.rounds = [...(iv.rounds || []), { stage: iv.stage, outcome, at: new Date().toISOString() }];
    if (outcome === 'next' && STAGES[nextStage]) { iv.stage = nextStage; iv.status = 'active'; iv.when = ''; }
    else iv.status = outcome;
    this.save(); return iv;
  }

  // A prep guide pasted in (### Q: ... Points: a | b ... A: ...). Questions get the guide's answer as a sample to review;
  // "### Ask:" lines become questions to ask them. Returns how many were added.
  importGuide(ivId, text) {
    const iv = this.get(ivId); if (!iv) return { questions: 0, ask: 0 };
    const blocks = String(text).split(/\n(?=###\s)/);
    let nq = 0; let na = 0;
    for (const b of blocks) {
      const ask = b.match(/^###\s*Ask:\s*(.+)/m);
      if (ask) { const t = ask[1].trim(); const list = iv.askThem || (iv.askThem = []); if (!list.some((x) => x.text.toLowerCase() === t.toLowerCase())) { list.push({ id: id('a'), text: t }); na++; } continue; }
      const q = b.match(/^###\s*Q:\s*(.+)/m); if (!q) continue;
      const type = (b.match(/^Type:\s*(\w+)/m) || [])[1];
      const [added] = this.addQuestions(ivId, [{ text: q[1].trim(), type: TARGET[type] ? type : undefined }], 'guide');
      const target = added || iv.questions.find((x) => x.text.toLowerCase() === q[1].trim().toLowerCase());
      const full = (b.match(/^A:\s*([\s\S]+?)\s*$/m) || [])[1] || '';
      const cues = ((b.match(/^Points:\s*(.+)$/m) || [])[1] || '').split('|').map((x) => x.trim()).filter(Boolean);
      if (target && (full || cues.length) && !target.answer?.approved) { target.draft = { cues, number: '', storyId: '', full: full.trim(), sources: [], unchecked: [], model: 'Prep guide', at: new Date().toISOString() }; }
      if (added) nq++;
    }
    this.save(); return { questions: nq, ask: na };
  }

  addQuestions(ivId, list, source) {
    const iv = this.get(ivId); if (!iv) return [];
    const have = new Set(iv.questions.map((q) => q.text.toLowerCase().trim()));
    const added = [];
    for (const item of list) {
      const text = String(item.text || item).trim().replace(/^\d+[.)]\s*|^[-*•]\s*/, '');
      if (text.length < 6 || have.has(text.toLowerCase())) continue;
      const q = { id: id('q'), text, type: item.type || questionType(text), source, answer: null, attempts: [] };
      iv.questions.push(q); have.add(text.toLowerCase()); added.push(q);
    }
    this.save();
    return added;
  }
  removeQuestion(ivId, qId) { const iv = this.get(ivId); if (iv) iv.questions = iv.questions.filter((q) => q.id !== qId); return this.save(); }

  // A sample answer the AI wrote, saved so it isn't lost and can show instantly in a live call.
  saveDraft(ivId, qId, draft) {
    const q = this.question(ivId, qId); if (!q) return null;
    const call = fromCall(draft);
    if (!call && fromCall(q.draft)) q.callAnswer = { full: q.draft.full, cues: q.draft.cues, at: q.draft.at }; // her words from the call are kept, not lost
    q.draft = { cues: draft.cues || [], number: draft.number || '', storyId: draft.storyId || '', full: draft.full || '', sources: draft.sources || [], unchecked: draft.unchecked || [], model: draft.model || '', at: new Date().toISOString(), ...(call ? { fromCall: true } : {}) };
    this.save();
    return q;
  }

  // Your approved answer: a cue card (always) and an optional full version.
  // You typed in the sample answer: keep your changes even before you click Keep.
  editDraft(ivId, qId, fields) {
    const q = this.question(ivId, qId); if (!q || !q.draft) return null;
    for (const k of ['cues', 'number', 'full']) if (fields[k] !== undefined) q.draft[k] = k === 'cues' ? [].concat(fields.cues).map(String).filter(Boolean) : String(fields[k]);
    this.save(); return q;
  }
  dropDraft(ivId, qId) { const q = this.question(ivId, qId); if (q && q.draft) { delete q.draft; this.save(); } return q; }

  keepAnswer(ivId, qId, answer) {
    const q = this.question(ivId, qId); if (!q) return null;
    // Every answer you replace is saved in its history (newest first, up to 20), so you can go back to it.
    const old = q.answer?.approved ? q.answer : null;
    const next = { cues: answer.cues || [], number: answer.number || '', storyId: answer.storyId || '', full: answer.full || '', by: answer.by || '', approved: true, keptAt: new Date().toISOString() };
    if (old && (old.full !== next.full || old.cues.join('|') !== next.cues.join('|') || old.number !== next.number)) {
      q.history = [{ cues: old.cues, number: old.number, storyId: old.storyId || '', full: old.full, by: old.by || '', keptAt: old.keptAt || '' }, ...(q.history || [])].slice(0, 20);
    }
    if (q.history) q.history = q.history.filter((h) => h.full !== next.full || h.cues.join('|') !== next.cues.join('|')); // brought back: not listed twice
    q.answer = next;
    if (!answer.keepDraft) delete q.draft; // editing your own answer leaves a new AI sample alone
    this.save();
    return q;
  }
  addAttempt(ivId, qId, attempt) {
    const q = this.question(ivId, qId); if (!q) return null;
    q.attempts.push({ at: new Date().toISOString(), ...attempt });
    this.save();
    return q;
  }

  saveStories(stories) {
    for (const s of stories) {
      const old = s.id && this.data.stories.find((x) => x.id === s.id);
      if (old) Object.assign(old, s); else this.data.stories.push({ id: id('st'), kept: false, ...s });
    }
    return this.save();
  }
  deleteStory(stId) { this.data.stories = this.data.stories.filter((s) => s.id !== stId); return this.save(); }

  // For the live call: the kept answer whose question best matches what they just asked.
  // The interview you marked "This call is happening now" (or, if none, the one you have open).
  // 'none' means you picked "No interview": no interview's answers come first (all kept answers still count).
  // The Q&A bank for exact answers (Live call page). Separate from "This call is happening now",
  // which also marks the call as a real interview.
  liveId() {
    const b = this.data.bankInterview;
    if (b === 'none') return '';
    if (b && this.get(b)) return b;
    if (this.data.liveInterview === 'none') return '';
    return (this.data.liveInterview && this.get(this.data.liveInterview)) ? this.data.liveInterview : this.data.activeInterview;
  }
  // The bank picked for exact answers in a call: the one picked on the Live call page (or by Join call / This call is
  // happening now). '' means "All my banks". Unlike liveId(), this never falls back to the interview you last practiced,
  // so a draft from that interview can't quietly win over your kept answer in another bank.
  bankId() {
    const b = this.data.bankInterview;
    if (b === 'none') return '';
    if (b && this.get(b)) return b;
    const l = this.data.liveInterview;
    return l && l !== 'none' && this.get(l) ? l : '';
  }
  setLive(ivId) { const ok = ivId && this.get(ivId); this.data.liveInterview = ok ? ivId : 'none'; this.data.bankInterview = ok ? ivId : 'none'; if (ok) this.data.activeInterview = ivId; return this.save(); }
  setBank(ivId) { this.data.bankInterview = ivId && this.get(ivId) ? ivId : 'none'; return this.save(); }

  // How well a heard question matches each saved question with an answer. The picked bank first, then the others.
  scored(heard) {
    const h = keyWords(heard); const live = this.bankId(); const out = [];
    for (const iv of this.data.interviews) {
      for (const q of iv.questions) {
        const kept = Boolean(q.answer?.approved);
        if (!kept && !q.draft?.cues?.length && !q.draft?.full) continue; // a kept answer, or one prepared before the call
        if (!kept && fromCall(q.draft)) continue; // what she said in an earlier call (a transcript): never a live answer
        const w = keyWords(q.text); let both = 0; for (const x of w) if (h.has(x)) both++;
        out.push({ question: q, ivId: iv.id, live: iv.id === live, kept, score: matchScore(q.text, heard, h) + (kept ? 0.01 : 0),
          loose: both / Math.max(2, Math.min(w.size, h.size)) }); // loose: only for hints to the AI, never shown as is
      }
    }
    return out.sort((a, b) => (b.live - a.live) || (b.score - a.score));
  }

  // A saved answer close enough to show word for word: 45% of the key words in the picked bank, 60% in any other bank.
  // Answers prepared before the call (AI drafts) count too, but her KEPT answers always come first, from any bank:
  // - A bank is picked: that bank's kept answer, then a kept answer from another bank (marked otherBank so the
  //   screen can say so), then that bank's draft, then another bank's draft.
  // - All my banks: a kept answer from any bank, then a draft from any bank.
  // What she said in an earlier call (fromCall drafts) is never used live (see scored()).
  // Ties (the same question in two banks): the better score, then the company they named, then an open interview.
  matchAnswer(heard) {
    if (!heard) return null;
    const all = this.scored(heard);
    const said = String(heard).toLowerCase();
    const named = (x) => { const c = String(this.get(x.ivId)?.company || '').toLowerCase().split(/[\s(]/)[0]; return c.length >= 2 && said.includes(c) ? 1 : 0; };
    const open = (x) => (['done', 'rejected', 'offer'].includes(this.get(x.ivId)?.status) ? 0 : 1);
    const pick = (list) => list.sort((a, b) => (b.score - a.score) || (named(b) - named(a)) || (open(b) - open(a)))[0];
    const picked = this.bankId();
    const mine = all.filter((x) => x.live && x.score >= LIVE_MATCH);
    const others = all.filter((x) => !x.live && x.score >= OTHER_MATCH);
    const best = pick(mine.filter((x) => x.kept)) || pick(others.filter((x) => x.kept))
      || pick(mine.filter((x) => !x.kept)) || pick(others.filter((x) => !x.kept));
    if (!best) return null;
    const q = best.question; const iv = this.get(best.ivId);
    return { question: q, ivId: best.ivId, company: iv?.company || '', score: best.score, answer: best.kept ? q.answer : q.draft,
      prepared: !best.kept, kind: best.kept ? 'kept' : 'draft', otherBank: Boolean(picked) && best.ivId !== picked };
  }

  // The saved question that came closest, even when it was not close enough, so the Live call page can say why
  // ("No saved answer matched. Closest: ... (38%)"). Uses the same score as matchAnswer.
  closest(heard) {
    if (!heard) return null;
    const raw = (x) => Math.max(0, x.score - (x.kept ? 0.01 : 0)); // without the small tie-break bonus for kept answers
    const close = (x) => Math.min(1, Math.max(raw(x), x.loose * 0.99));
    const best = this.scored(heard).sort((a, b) => (close(b) - close(a)) || (b.live - a.live))[0];
    if (!best) return null;
    return { question: best.question.text, ivId: best.ivId, pct: Math.round(close(best) * 100) };
  }

  // Your kept answers that are somewhat like the question, for the AI to reuse word for word where they fit.
  closeAnswers(heard, n = 2) {
    if (!heard) return [];
    return this.scored(heard).filter((x) => x.kept && x.question.answer.full && x.loose >= 0.3)
      .sort((a, b) => (b.live - a.live) || (b.score - a.score)).slice(0, n)
      .map((x) => ({ title: `ME'S PREPARED ANSWER to "${x.question.text}"`, text: x.question.answer.full }));
  }

  // Progress for one interview: questions with a kept answer and practice tries.
  progress(ivId) {
    const iv = this.get(ivId); if (!iv) return null;
    const qs = iv.questions;
    return { questions: qs.length, kept: qs.filter((q) => q.answer?.approved).length, practiced: qs.filter((q) => q.attempts.length).length, tries: qs.reduce((n, q) => n + q.attempts.length, 0) };
  }
}

// Adds up to 3 new style notes learned from a practice try. Skips repeats; keeps the newest 30.
function mergeStyleNotes(have = [], list, from = '') {
  const seen = new Set(have.map((n) => String(n.text).toLowerCase().trim()));
  const fresh = (Array.isArray(list) ? list : []).map((t) => String(t || '').trim())
    .filter((t) => t.length > 8 && t.length < 200 && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, 3).map((text) => ({ id: id('sn'), text, from: String(from).slice(0, 120), at: new Date().toISOString() }));
  return { all: [...have, ...fresh].slice(-30), fresh };
}

// Your best sentence from a practice try goes into a bank every AI copies. No repeats; newest 20 kept.
function addBestLine(have = [], line, q = '') {
  const t = String(line || '').trim();
  if (t.split(/\s+/).length < 5 || t.length > 300 || have.some((b) => b.line.toLowerCase() === t.toLowerCase())) return null;
  return [...have, { q: String(q).slice(0, 160), line: t, at: new Date().toISOString() }].slice(-20);
}

module.exports = { FROM_CALL, fromCall, matchScore, keyWords, addBestLine, mergeStyleNotes, DRILLS, Interviews, STAGES, TARGET, questionType };

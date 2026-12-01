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
  + 'whom whose please really kind sort maybe okay yeah great thanks thank sure well one get got us we me my ever let lets youve youre im').split(' '));
const stem = (w) => w.replace(/(ings?|edly|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m));
function keyWords(text) {
  return new Set((String(text).toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP.has(w)).map(stem));
}
const LIVE_MATCH = 0.45; const OTHER_MATCH = 0.6;

class Interviews {
  constructor(dir) { this.file = path.join(dir, 'interviews.json'); this.data = this.load(); }

  load() {
    const empty = { interviews: [], stories: [], activeInterview: '', drills: {} };
    if (!fs.existsSync(this.file)) return empty;
    try { return { ...empty, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch {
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
    if (old) Object.assign(old, iv, { questions: old.questions });
    else this.data.interviews.unshift({ id: id('iv'), questions: [], createdAt: new Date().toISOString(), ...iv, questions: [] });
    const saved = old || this.data.interviews[0];
    this.data.activeInterview = saved.id;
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
    q.draft = { cues: draft.cues || [], number: draft.number || '', storyId: draft.storyId || '', full: draft.full || '', sources: draft.sources || [], unchecked: draft.unchecked || [], model: draft.model || '', at: new Date().toISOString() };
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
  liveId() { return (this.data.liveInterview && this.get(this.data.liveInterview)) ? this.data.liveInterview : this.data.activeInterview; }
  setLive(ivId) { this.data.liveInterview = ivId && this.get(ivId) ? ivId : ''; if (ivId) this.data.activeInterview = ivId; return this.save(); }

  // How well a heard question matches each saved question with an answer. Live interview first, then the others.
  scored(heard) {
    const h = keyWords(heard); const live = this.liveId(); const out = [];
    for (const iv of this.data.interviews) {
      for (const q of iv.questions) {
        const kept = Boolean(q.answer?.approved);
        if (!kept && !q.draft?.cues?.length) continue; // a kept answer, or one prepared before the call
        const w = keyWords(q.text); let both = 0; for (const x of w) if (h.has(x)) both++;
        out.push({ question: q, ivId: iv.id, live: iv.id === live, kept, score: both / Math.max(2, Math.min(w.size, h.size)) + (kept ? 0.01 : 0) });
      }
    }
    return out.sort((a, b) => (b.live - a.live) || (b.score - a.score));
  }

  // A saved answer close enough to show word for word: 45% of the key words in the live interview, 60% (kept only) elsewhere.
  matchAnswer(heard) {
    if (!heard) return null;
    const all = this.scored(heard);
    const best = all.filter((x) => x.live && x.score >= LIVE_MATCH).sort((a, b) => b.score - a.score)[0]
      || all.filter((x) => !x.live && x.kept && x.score >= OTHER_MATCH).sort((a, b) => b.score - a.score)[0];
    if (!best) return null;
    const q = best.question;
    return { question: q, score: best.score, answer: best.kept ? q.answer : q.draft, prepared: !best.kept };
  }

  // Your kept answers that are somewhat like the question, for the AI to reuse word for word where they fit.
  closeAnswers(heard, n = 2) {
    if (!heard) return [];
    return this.scored(heard).filter((x) => x.kept && x.question.answer.full && x.score >= 0.3)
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

module.exports = { keyWords, addBestLine, mergeStyleNotes, DRILLS, Interviews, STAGES, TARGET, questionType };

// Question model: validation, and compiling questions into an exam paper (no answers)
// and an answer key. Pure functions with no Firebase imports, so they are unit-tested.
//
// Stored question (questions/{id}):
//   type: mcq | true_false | multi_response | fill_blank | matching | short_answer | theory
//   stem, mediaId (image-based = any type with an image), marks, status, …
//   mcq / true_false: options [{id, text}], correct: optionId
//   multi_response:   options [{id, text}], correct: [optionId, …], partialCredit
//   fill_blank:       stem contains one or more "___"; correct: [{accepted: [string]}] per blank;
//                     acceptedAnswers = accepted answers of blank 1 (single-blank form); caseSensitive
//   matching:         pairs [{leftId, left, rightId, right}]; correct: {leftId: rightId}
//   short_answer:     acceptedAnswers [string] (suggested matches; the teacher confirms), caseSensitive
//   theory:           markingGuide (manual marking)

export const QUESTION_TYPES = {
  mcq: 'Multiple choice',
  true_false: 'True or false',
  multi_response: 'Multiple response',
  fill_blank: 'Fill in the blank',
  matching: 'Matching',
  short_answer: 'Short answer',
  theory: 'Theory (written answer)',
};
export const DIFFICULTY = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const QUESTION_STATUS = { draft: 'Draft', ready: 'Ready', archived: 'Archived' };

export const BLANK = '___';
const BLANK_RE = /_{3,}/g;

/** Number of blanks ("___") in a fill-in-the-blank stem. */
export function countBlanks(stem) {
  return (String(stem ?? '').match(BLANK_RE) ?? []).length;
}

const trimmed = (s) => String(s ?? '').trim();
const uniq = (xs) => [...new Set(xs)];

/**
 * Check a question as the editor would save it. Returns the first problem in plain words, or null.
 * Mirrors the Security Rules limits and adds the per-type rules the server cannot check.
 */
export function validateQuestion(q) {
  if (!QUESTION_TYPES[q.type]) return 'Choose a question type.';
  if (!trimmed(q.stem)) return 'Write the question.';
  if (q.stem.length > 2000) return 'The question must be 2,000 characters or fewer.';
  if (!Number.isFinite(q.marks) || q.marks < 0.5 || q.marks > 100) return 'Marks must be between 0.5 and 100.';
  if (Math.round(q.marks * 2) !== q.marks * 2) return 'Marks must be whole or half marks.';
  if (!Number.isInteger(q.level) || q.level < 1 || q.level > 9) return 'Choose a level.';
  if (!trimmed(q.subjectId)) return 'Choose a subject.';

  switch (q.type) {
    case 'mcq':
    case 'multi_response': {
      const opts = q.options ?? [];
      if (opts.length < 2) return 'Add at least two options.';
      if (opts.length > 10) return 'Use at most 10 options.';
      if (opts.some((o) => !trimmed(o.text))) return 'Every option needs text.';
      if (uniq(opts.map((o) => trimmed(o.text).toLowerCase())).length !== opts.length) return 'Two options have the same text.';
      const ids = new Set(opts.map((o) => o.id));
      if (q.type === 'mcq') {
        if (!ids.has(q.correct)) return 'Mark the correct option.';
      } else {
        if (!Array.isArray(q.correct) || q.correct.length === 0) return 'Mark at least one correct option.';
        if (q.correct.some((c) => !ids.has(c))) return 'Mark the correct options again.';
        if (q.correct.length === opts.length) return 'At least one option must be wrong.';
      }
      return null;
    }
    case 'true_false':
      return ['true', 'false'].includes(q.correct) ? null : 'Choose whether the statement is true or false.';
    case 'fill_blank': {
      const n = countBlanks(q.stem);
      if (n === 0) return `Put ${BLANK} (three underscores) where the pupil writes the answer.`;
      if (n > 10) return 'Use at most 10 blanks.';
      if (!Array.isArray(q.correct) || q.correct.length !== n) return `Give accepted answers for each of the ${n} blanks.`;
      for (const [i, b] of q.correct.entries()) {
        const acc = (b?.accepted ?? []).map(trimmed).filter(Boolean);
        if (!acc.length) return `Give at least one accepted answer for blank ${i + 1}.`;
        if (acc.length > 20) return `Use at most 20 accepted answers for blank ${i + 1}.`;
      }
      return null;
    }
    case 'matching': {
      const pairs = q.pairs ?? [];
      if (pairs.length < 2) return 'Add at least two pairs.';
      if (pairs.length > 10) return 'Use at most 10 pairs.';
      if (pairs.some((p) => !trimmed(p.left) || !trimmed(p.right))) return 'Every pair needs both sides.';
      if (uniq(pairs.map((p) => trimmed(p.left).toLowerCase())).length !== pairs.length) return 'Two items on the left are the same.';
      if (uniq(pairs.map((p) => trimmed(p.right).toLowerCase())).length !== pairs.length) return 'Two answers on the right are the same.';
      return null;
    }
    case 'short_answer': {
      const acc = (q.acceptedAnswers ?? []).map(trimmed).filter(Boolean);
      if (!acc.length) return 'Give at least one expected answer (the teacher confirms every suggested match).';
      if (acc.length > 20) return 'Use at most 20 expected answers.';
      return null;
    }
    case 'theory':
      return trimmed(q.markingGuide) ? null : 'Write a marking guide for the teacher who marks this question.';
    default:
      return null;
  }
}

/** Option and pair ids: short, stable, safe in Firestore map keys. */
export function makeIds(n, prefix) {
  return Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
}

/**
 * Normalise editor values into the stored question fields (type-specific fields set,
 * the others emptied) so stale answers from another type never linger in the document.
 */
export function normaliseQuestion(q) {
  const base = {
    subjectId: q.subjectId, level: q.level, topic: trimmed(q.topic) || null, difficulty: q.difficulty ?? 'medium',
    type: q.type, stem: String(q.stem ?? '').trim(), mediaId: q.mediaId ?? null, marks: q.marks,
    status: q.status ?? 'draft', options: [], pairs: [], correct: null, acceptedAnswers: [], caseSensitive: false,
    markingGuide: trimmed(q.markingGuide) || null, partialCredit: false,
  };
  switch (q.type) {
    case 'mcq':
      return { ...base, options: q.options.map((o) => ({ id: o.id, text: trimmed(o.text) })), correct: q.correct };
    case 'multi_response':
      return { ...base, options: q.options.map((o) => ({ id: o.id, text: trimmed(o.text) })), correct: [...q.correct], partialCredit: Boolean(q.partialCredit) };
    case 'true_false':
      return { ...base, options: [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }], correct: q.correct };
    case 'fill_blank': {
      const correct = q.correct.map((b) => ({ accepted: uniq((b.accepted ?? []).map(trimmed).filter(Boolean)) }));
      return { ...base, correct, acceptedAnswers: correct[0]?.accepted ?? [], caseSensitive: Boolean(q.caseSensitive) };
    }
    case 'matching': {
      const pairs = q.pairs.map((p, i) => ({ leftId: p.leftId ?? `l${i + 1}`, left: trimmed(p.left), rightId: p.rightId ?? `r${i + 1}`, right: trimmed(p.right) }));
      return { ...base, pairs, correct: Object.fromEntries(pairs.map((p) => [p.leftId, p.rightId])) };
    }
    case 'short_answer':
      return { ...base, acceptedAnswers: uniq(q.acceptedAnswers.map(trimmed).filter(Boolean)), caseSensitive: Boolean(q.caseSensitive) };
    case 'theory':
    default:
      return base;
  }
}

/** Deterministic shuffle (so a draft preview does not jump around between renders). */
export function seededShuffle(items, seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The pupil's view of one question: NO answers, accepted answers, pairings or marking guides. */
export function paperQuestion(qid, q) {
  const out = { qid, type: q.type, stem: q.stem, mediaId: q.mediaId ?? null, marks: q.marks };
  if (['mcq', 'true_false', 'multi_response'].includes(q.type)) out.options = q.options.map((o) => ({ id: o.id, text: o.text }));
  if (q.type === 'fill_blank') out.blanks = countBlanks(q.stem);
  if (q.type === 'matching') {
    out.left = q.pairs.map((p) => ({ id: p.leftId, text: p.left }));
    // The right-hand list is shuffled so its order does not reveal the pairing.
    out.right = seededShuffle(q.pairs.map((p) => ({ id: p.rightId, text: p.right })), qid);
    if (out.right.length > 1 && out.right.every((r, i) => r.id === q.pairs[i].rightId)) out.right.push(out.right.shift());
  }
  return out;
}

/** The marking key of one question. */
export function keyFor(q) {
  return {
    correct: q.correct ?? null,
    acceptedAnswers: q.acceptedAnswers ?? [],
    caseSensitive: Boolean(q.caseSensitive),
    partialCredit: Boolean(q.partialCredit),
    markingGuide: q.markingGuide ?? null,
  };
}

/**
 * Compile an exam from bank questions [{ id, ...question }] in the chosen order.
 * Returns { paper: { questions, mediaIds }, key: { qid: key }, totalMarks, questionCount }.
 */
export function compileExam(questions) {
  const ids = questions.map((q) => q.id);
  if (new Set(ids).size !== ids.length) throw new Error('A question appears twice in the examination.');
  const paperQs = questions.map((q) => paperQuestion(q.id, q));
  const mediaIds = uniq(questions.map((q) => q.mediaId).filter(Boolean));
  const key = Object.fromEntries(questions.map((q) => [q.id, keyFor(q)]));
  const totalMarks = Math.round(questions.reduce((n, q) => n + q.marks, 0) * 2) / 2;
  return { paper: { questions: paperQs, mediaIds }, key, totalMarks, questionCount: questions.length };
}

/** Fields that must never appear in a paper question (used by tests and as a final guard). */
export const SECRET_FIELDS = ['correct', 'acceptedAnswers', 'markingGuide', 'pairs', 'caseSensitive', 'partialCredit'];

export function paperLeaks(paper) {
  return paper.questions.flatMap((q) => SECRET_FIELDS.filter((f) => f in q).map((f) => `${q.qid}.${f}`));
}

// Marking engine (PROJECT_PLAN §7.3). Pure functions, unit-tested.
// Runs ONLY in the teacher's or administrator's browser, which may read answer keys. Pupils never
// load this module with a key, and nothing a pupil's browser computes is stored as a mark.
// The Security Rules check every stored result: owner, marking open, each total within the exam's marks.
import { rescore } from './grading.js';

/** Round down to 2 decimal places, so per-question awards never add up to more than the marks. */
export const floor2 = (n) => Math.floor(Math.round(n * 1000) / 10) / 100;
/** Round to 2 decimal places (for sums of already-rounded awards). */
export const round2 = (n) => Math.round(n * 100) / 100;

/** Trim, collapse spaces, unify Unicode forms and (unless case-sensitive) ignore case. */
export function normaliseText(value, caseSensitive = false) {
  const s = String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  return caseSensitive ? s : s.toLocaleLowerCase('en');
}

const matches = (answer, accepted, caseSensitive) => {
  const a = normaliseText(answer, caseSensitive);
  return a !== '' && (accepted ?? []).some((x) => normaliseText(x, caseSensitive) === a);
};

const isBlank = (answer) => answer == null || answer === ''
  || (Array.isArray(answer) && answer.every((x) => String(x ?? '').trim() === ''))
  || (typeof answer === 'object' && !Array.isArray(answer) && Object.keys(answer).length === 0);

/**
 * Mark one question.
 * @param {{ qid: string, type: string, marks: number, blanks?: number, left?: object[] }} q paper question
 * @param {object} key from answerKeys/{examId}.keys[qid]
 * @param {*} answer the pupil's answer (attempt.answers[qid]), or undefined
 * @returns {{ awarded: number, max: number, auto: boolean, marked: boolean, suggested?: boolean, note?: string }}
 *   auto: marked by this engine (objective). marked: false while a teacher still has to confirm or award it.
 */
export function markQuestion(q, key, answer) {
  const max = Number(q.marks) || 0;
  const k = key ?? {};
  if (isBlank(answer)) {
    // No answer: 0 marks, nothing for the teacher to confirm (they can still change it).
    return { awarded: 0, max, auto: !['short_answer', 'theory'].includes(q.type), marked: true, note: 'No answer' };
  }
  switch (q.type) {
    case 'mcq':
    case 'true_false':
      return { awarded: String(answer) === String(k.correct) ? max : 0, max, auto: true, marked: true };
    case 'multi_response': {
      const correct = new Set(k.correct ?? []);
      const chosen = new Set(Array.isArray(answer) ? answer : []);
      const right = [...chosen].filter((x) => correct.has(x)).length;
      const wrong = chosen.size - right;
      if (!k.partialCredit) {
        const exact = right === correct.size && wrong === 0;
        return { awarded: exact ? max : 0, max, auto: true, marked: true };
      }
      // Partial credit: (correct chosen − incorrect chosen) / number correct, never below 0.
      const share = correct.size ? Math.max(0, right - wrong) / correct.size : 0;
      return { awarded: floor2(max * share), max, auto: true, marked: true };
    }
    case 'matching': {
      const pairs = Object.entries(k.correct ?? {});
      const given = answer && typeof answer === 'object' ? answer : {};
      const right = pairs.filter(([l, r]) => given[l] === r).length;
      return { awarded: pairs.length ? floor2((max * right) / pairs.length) : 0, max, auto: true, marked: true };
    }
    case 'fill_blank': {
      const blanks = Array.isArray(k.correct) && k.correct.length ? k.correct : [{ accepted: k.acceptedAnswers ?? [] }];
      const given = Array.isArray(answer) ? answer : [answer];
      const right = blanks.filter((b, i) => matches(given[i], b.accepted, k.caseSensitive)).length;
      return { awarded: floor2((max * right) / blanks.length), max, auto: true, marked: true };
    }
    case 'short_answer': {
      // Only a suggestion: the teacher confirms every short answer.
      const hit = matches(answer, k.acceptedAnswers, k.caseSensitive);
      return { awarded: hit ? max : 0, max, auto: false, marked: false, suggested: true, note: hit ? 'Matches an accepted answer' : 'No accepted answer matched' };
    }
    case 'theory':
    default:
      return { awarded: 0, max, auto: false, marked: false };
  }
}

/**
 * Totals and status of a result from its per-question marks.
 * autoScore = objective marks, manualScore = teacher marks (short answer, theory, overrides).
 * status 'final' once nothing is waiting for the teacher.
 */
export function totals(perQuestion, maxScore, scheme) {
  const entries = Object.values(perQuestion);
  const autoScore = round2(entries.filter((e) => e.auto).reduce((s, e) => s + e.awarded, 0));
  const manualScore = round2(entries.filter((e) => !e.auto).reduce((s, e) => s + e.awarded, 0));
  const pending = entries.filter((e) => !e.marked).length;
  return { autoScore, manualScore, ...rescore({ autoScore, manualScore, maxScore }, scheme), status: pending ? 'draft' : 'final', pending };
}

/**
 * Build (or re-build) the result of one pupil.
 * Teacher decisions in `previous` are kept: confirmed short/theory marks, overrides and comments.
 * A pupil with no handed-in attempt is recorded as absent with 0 (only call this after the window ends).
 * @returns {object} the result's mark fields (perQuestion, autoScore, manualScore, totalScore, percentage, grade, remark, absent, status)
 */
export function buildResult({ paper, keys, attempt, previous = null, maxScore, scheme }) {
  if (!attempt || !['submitted', 'timed_out'].includes(attempt.status)) {
    const t = totals({}, maxScore, scheme);
    return { perQuestion: {}, autoScore: 0, manualScore: 0, totalScore: 0, percentage: 0, grade: t.grade, remark: t.remark, absent: true, status: 'final' };
  }
  const before = previous?.absent ? {} : previous?.perQuestion ?? {};
  const perQuestion = {};
  for (const q of paper.questions) {
    const fresh = markQuestion(q, keys?.[q.qid], attempt.answers?.[q.qid]);
    const old = before[q.qid];
    const keep = old && (old.override || (!fresh.auto && old.marked));
    perQuestion[q.qid] = keep
      ? { ...old, max: fresh.max, awarded: Math.min(old.awarded, fresh.max) }
      : { ...fresh, comment: old?.comment ?? '' };
  }
  const { pending, ...t } = totals(perQuestion, maxScore, scheme);
  return { perQuestion, ...t, absent: false };
}

/**
 * A teacher's mark for one question (confirming a suggestion, awarding theory, or overriding an automatic mark).
 * @returns {object} the updated mark fields
 */
export function applyMark(result, qid, { awarded, comment = '' }, maxScore, scheme) {
  const entry = result.perQuestion?.[qid];
  if (!entry) throw new Error('Unknown question.');
  const value = Number(awarded);
  if (!Number.isFinite(value) || value < 0 || value > entry.max) throw new Error(`Enter a mark from 0 to ${entry.max}.`);
  const rounded = floor2(value);
  const changedAuto = entry.auto && rounded !== entry.awarded;
  const next = {
    ...entry,
    awarded: rounded,
    marked: true,
    comment: String(comment ?? '').trim().slice(0, 500),
    ...(changedAuto ? { auto: false, override: true } : {}),
  };
  delete next.suggested;
  const perQuestion = { ...result.perQuestion, [qid]: next };
  const { pending, ...t } = totals(perQuestion, maxScore, scheme);
  return { perQuestion, ...t };
}

/** Questions still waiting for the teacher in one result. */
export const pendingOf = (result) => Object.values(result?.perQuestion ?? {}).filter((e) => !e.marked).length;

/** Has the examination finished? Its window has passed, or the administrator closed (or archived) it early. */
export const windowEnded = (exam, now = Date.now()) => ['closed', 'archived'].includes(exam.status) || Boolean(exam.endsAt && now >= exam.endsAt.toMillis());

/**
 * Is an examination's marking ready to submit for approval?
 * @returns {string[]} reasons it is not ready (empty when ready)
 */
export function submitBlockers({ exam, roll, attempts, results, now = Date.now() }) {
  const out = [];
  if (!['marking', 'returned'].includes(exam.resultStatus)) out.push('Marking has not been started.');
  if (!windowEnded(exam, now)) out.push('The examination window has not ended yet.');
  const writing = attempts.filter((a) => a.status === 'in_progress').length;
  if (writing) out.push(`${writing === 1 ? '1 pupil is' : `${writing} pupils are`} still writing (close their attempts in live monitoring).`);
  const have = new Set(results.map((r) => r.studentId));
  const missing = roll.filter((s) => !have.has(s.id)).length;
  if (missing) out.push(`${missing === 1 ? '1 pupil has' : `${missing} pupils have`} no result yet (run automatic marking).`);
  const drafts = results.filter((r) => r.status !== 'final').length;
  if (drafts) out.push(`${drafts === 1 ? '1 result needs' : `${drafts} results need`} manual marking.`);
  return out;
}

/**
 * Per-question statistics for performance analysis: average mark, facility (average as % of marks)
 * and how many pupils got full / some / no marks. Absent pupils are left out.
 */
export function questionStats(paper, results) {
  const sat = results.filter((r) => !r.absent);
  return paper.questions.map((q, i) => {
    const marks = sat.map((r) => r.perQuestion?.[q.qid]).filter(Boolean);
    const total = marks.reduce((s, e) => s + e.awarded, 0);
    const mean = marks.length ? round2(total / marks.length) : null;
    return {
      qid: q.qid, number: i + 1, type: q.type, max: q.marks, count: marks.length, mean,
      facility: marks.length && q.marks ? Math.round((total / (marks.length * q.marks)) * 1000) / 10 : null,
      full: marks.filter((e) => e.awarded >= e.max).length,
      some: marks.filter((e) => e.awarded > 0 && e.awarded < e.max).length,
      none: marks.filter((e) => e.awarded === 0).length,
    };
  });
}

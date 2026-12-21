// Pure logic of the exam room (Phase 9). No Firebase, no DOM: unit-tested in Node.
// The Security Rules are the authority on time: they compare every save with request.time.
// This module only keeps the pupil's screen honest (timer, order, progress, recovery).
import { seededShuffle } from './questions.js';

export const GRACE_MS = 60_000; // the rules accept saves up to 60 s after the deadline

const ms = (t) => (t?.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : typeof t === 'number' ? t : null);

/** Trusted deadline: the earlier of start + duration and the window's close (server times). */
export function deadlineOf(attempt, exam) {
  const started = ms(attempt?.startedAt);
  const end = ms(exam?.endsAt);
  if (started == null || end == null) return null;
  return Math.min(started + exam.durationMinutes * 60_000, end);
}

/**
 * Server-clock offset from one round trip: the server stamped `serverMs` somewhere between
 * `sentAt` and `receivedAt` (device clock), so assume the middle. serverNow = Date.now() + offset.
 */
export function clockOffset(serverMs, sentAt, receivedAt) {
  return serverMs - (sentAt + receivedAt) / 2;
}

/** Time left in ms (never negative) given the device clock and the measured offset. */
export function timeLeft(deadline, deviceNow, offset = 0) {
  return Math.max(0, deadline - (deviceNow + offset));
}

/** The pupil's question order and option order: fixed per pupil, so a reload shows the same paper. */
export function arrangePaper(paper, exam, studentId) {
  let questions = [...(paper?.questions ?? [])];
  if (exam.shuffleQuestions) questions = seededShuffle(questions, `${exam.id}|${studentId}`);
  if (exam.shuffleOptions) {
    questions = questions.map((q) => (q.type === 'mcq' || q.type === 'multi_response'
      ? { ...q, options: seededShuffle(q.options, `${exam.id}|${studentId}|${q.qid}`) }
      : q));
  }
  return questions;
}

/** Has the pupil given an answer? Partly answered blanks/matching count as answered. */
export function isAnswered(q, answer) {
  if (answer == null) return false;
  switch (q.type) {
    case 'mcq': case 'true_false': return typeof answer === 'string' && answer !== '';
    case 'multi_response': return Array.isArray(answer) && answer.length > 0;
    case 'fill_blank': return Array.isArray(answer) && answer.some((a) => String(a ?? '').trim() !== '');
    case 'matching': return typeof answer === 'object' && Object.values(answer).some((v) => v);
    default: return String(answer).trim() !== '';
  }
}

/** Keep only answers that belong on this paper, in the shapes the renderer produces. */
export function cleanAnswers(questions, answers) {
  const out = {};
  for (const q of questions) {
    const a = answers?.[q.qid];
    if (!isAnswered(q, a)) continue;
    if (q.type === 'short_answer') out[q.qid] = String(a).slice(0, 200);
    else if (q.type === 'theory') out[q.qid] = String(a).slice(0, 5000);
    else if (q.type === 'fill_blank') out[q.qid] = a.slice(0, q.blanks ?? a.length).map((x) => String(x ?? '').slice(0, 200));
    // Firestore refuses undefined values: drop cleared matching choices.
    else if (q.type === 'matching') out[q.qid] = Object.fromEntries(Object.entries(a).filter(([, v]) => typeof v === 'string' && v));
    else out[q.qid] = a;
  }
  return out;
}

/** Counts for the palette, the review screen and the hand-in confirmation. */
export function progress(questions, answers, flagged = []) {
  const flags = new Set(flagged);
  const answered = questions.filter((q) => isAnswered(q, answers?.[q.qid])).length;
  return {
    total: questions.length,
    answered,
    unanswered: questions.length - answered,
    flagged: questions.filter((q) => flags.has(q.qid)).length,
  };
}

/**
 * Recovery after a reload or a lost connection.
 * server: the attempt as stored ({answers, flagged, saveCount}).
 * journal: this device's copy ({answers, flagged, baseSaveCount, dirty, current}) or null.
 * The device copy wins only when it holds changes made on top of the latest server save;
 * if the server has a newer save (e.g. from another device), the server wins.
 */
export function recover(server, journal) {
  const base = { answers: server.answers ?? {}, flagged: server.flagged ?? [], current: journal?.current ?? 0, dirty: false, source: 'server' };
  if (!journal) return base;
  if (journal.dirty && (journal.baseSaveCount ?? -1) >= (server.saveCount ?? 0)) {
    return { answers: journal.answers ?? {}, flagged: journal.flagged ?? [], current: journal.current ?? 0, dirty: true, source: 'device' };
  }
  return base;
}

/** Short reference shown after hand-in (and to the teacher), derived from the attempt id. */
export function referenceCode(attemptId) {
  let h = 2166136261;
  for (const c of String(attemptId)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36).toUpperCase().padStart(7, '0').slice(-7);
}

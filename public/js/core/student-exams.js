// Pure helpers for the student portal: which examinations are available now, coming up or past,
// and summaries of published results. The device clock is used for display only; the Security
// Rules check the real time when an attempt is started or saved (Phase 9).

const ms = (t) => (t?.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : typeof t === 'number' ? t : null);

export const ATTEMPT_LABEL = {
  not_started: 'Not started', in_progress: 'Started', submitted: 'Submitted', timed_out: 'Time ran out', missed: 'Missed',
};

/** Is this exam for this pupil (whole class, or a chosen group that includes them)? */
export function isAssigned(exam, studentId) {
  return exam.studentIds == null || (Array.isArray(exam.studentIds) && exam.studentIds.includes(studentId));
}

/**
 * Sorts a pupil's examinations into the three student lists.
 * @param {object[]} exams     exam metadata the pupil may read (scheduled, closed or archived)
 * @param {object[]} attempts  the pupil's attempts ({examId, status, ...})
 * @param {object[]} results   the pupil's published results ({examId, ...})
 * @returns {{ available: object[], upcoming: object[], history: object[] }}
 *   Each item is the exam plus { attempt, result, state } where state is a key of ATTEMPT_LABEL.
 */
export function classifyExams(exams, attempts = [], results = [], now = Date.now()) {
  const attemptOf = new Map(attempts.map((a) => [a.examId, a]));
  const resultOf = new Map(results.map((r) => [r.examId, r]));
  const out = { available: [], upcoming: [], history: [] };
  for (const exam of exams) {
    const attempt = attemptOf.get(exam.id) ?? null;
    const result = resultOf.get(exam.id) ?? null;
    const start = ms(exam.startsAt);
    const end = ms(exam.endsAt);
    const finished = attempt && ['submitted', 'timed_out'].includes(attempt.status);
    const item = { ...exam, attempt, result, state: attempt ? attempt.status : 'not_started' };
    if (exam.status === 'scheduled' && start != null && now < start) {
      out.upcoming.push(item);
    } else if (exam.status === 'scheduled' && start != null && now < end && !finished) {
      out.available.push(item);
    } else {
      // Past: the window has ended, the exam is closed or archived, or the pupil has finished it.
      if (!attempt) item.state = 'missed';
      else if (attempt.status === 'in_progress') item.state = 'timed_out';
      out.history.push(item);
    }
  }
  out.available.sort((a, b) => ms(a.endsAt) - ms(b.endsAt));
  out.upcoming.sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  out.history.sort((a, b) => (ms(b.startsAt) ?? 0) - (ms(a.startsAt) ?? 0));
  return out;
}

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Per-subject performance from published results.
 * @returns {{ subjectId, count, average, best, lowest, latest }[]} sorted by subjectId order of first appearance.
 *   Absent results count as 0 % (as on a school report) but are reported separately in `absent`.
 */
export function subjectPerformance(results) {
  const by = new Map();
  for (const r of results) {
    if (!by.has(r.subjectId)) by.set(r.subjectId, []);
    by.get(r.subjectId).push(r);
  }
  return [...by.entries()].map(([subjectId, rs]) => {
    const pcts = rs.map((r) => (r.absent ? 0 : Number(r.percentage) || 0));
    const latest = [...rs].sort((a, b) => (ms(b.markedAt) ?? 0) - (ms(a.markedAt) ?? 0))[0];
    return {
      subjectId,
      count: rs.length,
      absent: rs.filter((r) => r.absent).length,
      average: round1(pcts.reduce((s, p) => s + p, 0) / pcts.length),
      best: Math.max(...pcts),
      lowest: Math.min(...pcts),
      latest,
    };
  });
}

/** Overall figures for one set of published results (e.g. one term). */
export function overallSummary(results) {
  if (!results.length) return { count: 0, average: null, best: null, weakest: null, subjects: [] };
  const subjects = subjectPerformance(results).sort((a, b) => b.average - a.average);
  const pcts = results.map((r) => (r.absent ? 0 : Number(r.percentage) || 0));
  return {
    count: results.length,
    average: round1(pcts.reduce((s, p) => s + p, 0) / pcts.length),
    best: subjects[0],
    weakest: subjects.length > 1 ? subjects[subjects.length - 1] : null,
    subjects,
  };
}

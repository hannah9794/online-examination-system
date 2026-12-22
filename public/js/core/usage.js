// Free-tier usage guidance (PROJECT_PLAN §8). Pure functions, unit-tested.
// Google does not let a web page read the project's live usage counters, so the admin panel shows
// the published Spark allowances, document counts, and an estimate for planning an examination.

/** Firestore allowances on the free Spark plan (per day unless stated), as published by Google. */
export const SPARK_LIMITS = Object.freeze({ reads: 50_000, writes: 20_000, deletes: 20_000, storedGiB: 1 });

/**
 * A cautious (upper) estimate of the Firestore operations one examination uses.
 * Writes per pupil: start (1) + one save per autosave interval of the whole duration (only while answers
 * change, so usually fewer) + one per question change (at most one per question) + hand-in (1) + result (1).
 * Reads per pupil: about 12 page and rule reads while taking the exam, plus about 10 later to see the result.
 * Monitoring: each open monitoring page reads one document per saved change.
 * Marking: the teacher reads every attempt and result once per page visit (about 4 visits).
 * @returns {{ writes: number, reads: number, writesShare: number, readsShare: number, fits: boolean }}
 */
export function estimateExamUsage({ pupils, minutes, questions, autosaveSeconds = 15, monitors = 1 }) {
  const n = Math.max(0, Math.floor(pupils));
  const saves = Math.ceil((Math.max(1, minutes) * 60) / Math.max(5, autosaveSeconds));
  const perPupilWrites = 1 + saves + Math.max(0, questions) + 1 + 1;
  const writes = n * perPupilWrites + 10;
  const reads = n * (12 + 10) + Math.max(0, monitors) * n * (saves + 2) + 4 * 2 * n + 20;
  const share = (x, of) => Math.round((x / of) * 1000) / 10;
  return { writes, reads, writesShare: share(writes, SPARK_LIMITS.writes), readsShare: share(reads, SPARK_LIMITS.reads), fits: writes <= SPARK_LIMITS.writes && reads <= SPARK_LIMITS.reads };
}

/** Firebase console page with the project's real Firestore usage (null in the emulator). */
export function consoleUsageUrl(projectId) {
  if (!projectId || projectId.startsWith('demo-') || projectId === 'REPLACE_ME') return null;
  return `https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/usage`;
}

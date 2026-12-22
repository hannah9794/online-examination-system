// Grading: percentages, grade bands and summary statistics. Pure functions (unit-tested).

/** Percentage rounded to 1 decimal place; 0 when maxScore is 0. */
export function percentage(score, maxScore) {
  if (!maxScore) return 0;
  return Math.round((score / maxScore) * 1000) / 10;
}

/** The band containing `pct` (bands use inclusive min/max, e.g. 70–79.99). */
export function gradeFor(pct, scheme) {
  const band = (scheme?.bands ?? []).find((b) => pct >= b.min && pct <= b.max);
  return band ? { grade: band.grade, remark: band.remark ?? null } : { grade: null, remark: null };
}

/**
 * Check a scheme's bands: each 0–100 with min ≤ max, no overlaps, and together covering 0–100
 * (gaps of at most 0.01 between bands are allowed, e.g. 69.99 → 70).
 * @returns {string|null} an error message or null
 */
export function validateBands(bands) {
  if (!Array.isArray(bands) || bands.length === 0) return 'Add at least one grade band.';
  if (bands.length > 12) return 'Use at most 12 grade bands.';
  for (const b of bands) {
    if (!String(b.grade ?? '').trim()) return 'Every band needs a grade.';
    if (![b.min, b.max].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)) return `Band ${b.grade}: marks must be between 0 and 100.`;
    if (b.min > b.max) return `Band ${b.grade}: the lowest mark is above the highest.`;
  }
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  if (sorted[0].min !== 0) return 'The lowest band must start at 0.';
  if (sorted.at(-1).max !== 100) return 'The highest band must end at 100.';
  for (let i = 1; i < sorted.length; i++) {
    const gap = Math.round((sorted[i].min - sorted[i - 1].max) * 100) / 100;
    if (gap <= 0) return `Bands ${sorted[i - 1].grade} and ${sorted[i].grade} overlap.`;
    if (gap > 0.01) return `There is a gap between ${sorted[i - 1].grade} (up to ${sorted[i - 1].max}) and ${sorted[i].grade} (from ${sorted[i].min}).`;
  }
  return null;
}

/** Count, mean, median, highest, lowest and pass count (≥ passMark %) of percentages. */
export function summarise(percentages, passMark = 50) {
  const xs = percentages.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!xs.length) return { count: 0, mean: null, median: null, highest: null, lowest: null, passed: 0, passRate: null };
  const mean = Math.round((xs.reduce((s, n) => s + n, 0) / xs.length) * 10) / 10;
  const mid = Math.floor(xs.length / 2);
  const median = xs.length % 2 ? xs[mid] : Math.round(((xs[mid - 1] + xs[mid]) / 2) * 10) / 10;
  const passed = xs.filter((n) => n >= passMark).length;
  return { count: xs.length, mean, median, highest: xs.at(-1), lowest: xs[0], passed, passRate: Math.round((passed / xs.length) * 1000) / 10 };
}

/** Counts per 10-point bucket (0–9, 10–19 … 90–100), for distribution charts. */
export function distribution(percentages) {
  const buckets = Array.from({ length: 10 }, (_, i) => ({ label: i === 9 ? '90–100' : `${i * 10}–${i * 10 + 9}`, count: 0 }));
  for (const p of percentages) if (Number.isFinite(p)) buckets[Math.min(9, Math.floor(p / 10))].count++;
  return buckets;
}

/**
 * Recompute the derived fields of a result after a mark change.
 * totalScore is exactly autoScore + manualScore (the Security Rules check that equality).
 */
export function rescore({ autoScore, manualScore, maxScore }, scheme) {
  const totalScore = autoScore + manualScore;
  const pct = percentage(totalScore, maxScore);
  return { totalScore, percentage: pct, ...gradeFor(pct, scheme) };
}

// Pure display formatting (en-GH locale, Africa/Accra time zone = GMT, no DST).
const LOCALE = 'en-GB';
const TZ = 'Africa/Accra';

const toDate = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v;
  if (typeof v?.toDate === 'function') return v.toDate(); // Firestore Timestamp
  if (typeof v === 'number' || typeof v === 'string') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};

export function formatDate(v) {
  const d = toDate(v);
  return d ? d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '—';
}

export function formatDateTime(v) {
  const d = toDate(v);
  return d ? d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }) : '—';
}

export function formatTime(v) {
  const d = toDate(v);
  return d ? d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }) : '—';
}

export function formatNumber(n, digits = 0) {
  return Number.isFinite(n) ? n.toLocaleString(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
}

/** A mark: up to 2 decimals, without trailing zeros ("9", "9.5", "9.75"). */
export function formatMark(n) {
  return Number.isFinite(n) ? n.toLocaleString(LOCALE, { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : '—';
}

export function formatPercent(n, digits = 0) {
  return Number.isFinite(n) ? `${formatNumber(n, digits)}%` : '—';
}

/** "1 student", "3 students". */
export function plural(n, one, many = `${one}s`) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** Remaining time as "1:05:09" or "4:09" (countdowns). Negative → "0:00". */
export function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hrs ? String(mins).padStart(2, '0') : String(mins);
  return `${hrs ? `${hrs}:` : ''}${mm}:${String(secs).padStart(2, '0')}`;
}

/** Two-letter initials for avatars. */
export function initials(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export const ROLE_LABELS = { admin: 'Administrator', teacher: 'Teacher', student: 'Student' };

/**
 * Ghana uses GMT all year (UTC+0, no daylight saving), so a <input type="datetime-local"> value
 * is read and written as UTC. These keep the conversion explicit whatever the device's zone.
 */
export function toAccraInput(v) {
  const d = toDate(v);
  return d ? d.toISOString().slice(0, 16) : '';
}

export function fromAccraInput(s) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s ?? '')) return null;
  const d = new Date(`${s}:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

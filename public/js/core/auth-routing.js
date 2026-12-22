// Pure sign-in routing rules (no Firebase imports, so they are unit-tested in Node).

/** Internal mail domain for username logins (reserved TLD: never receives mail). */
export const STUDENT_EMAIL_DOMAIN = 'students.bsems.invalid';

export const PORTAL_PATHS = { admin: '/admin/', teacher: '/teacher/', student: '/student/' };
/** "BS-2026-0001" → "bs-2026-0001@students.bsems.invalid"; emails pass through (trimmed, lower-case). */
export function usernameToEmail(identifier) {
  const v = String(identifier ?? '').trim().toLowerCase();
  return v.includes('@') ? v : `${v}@${STUDENT_EMAIL_DOMAIN}`;
}

/** True for logins that have no real mailbox (school-issued usernames). */
export function isUsernameAccount(email) {
  return String(email ?? '').toLowerCase().endsWith(`@${STUDENT_EMAIL_DOMAIN}`);
}

/** The page a signed-in user belongs on, given their users/{uid} profile (or null). */
export function routeFor(profile) {
  if (!profile || profile.status !== 'active' || !PORTAL_PATHS[profile.role]) return '/pending.html';
  if (profile.mustChangePassword === true) return '/change-password.html';
  return PORTAL_PATHS[profile.role];
}

/**
 * Accept only same-origin absolute paths ("/teacher/#/exams"), never "//host", "\\host",
 * "javascript:" or full URLs — prevents open redirects through ?next=.
 */
export function sanitiseNext(raw, origin = globalThis.location?.origin) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/** Where to go after sign-in: ?next= only if it is inside the user's own portal. */
export function destinationAfterLogin(profile, rawNext, origin = globalThis.location?.origin) {
  const home = routeFor(profile);
  const next = sanitiseNext(rawNext, origin);
  if (next && home === PORTAL_PATHS[profile?.role] && next.startsWith(home)) return next;
  return home;
}

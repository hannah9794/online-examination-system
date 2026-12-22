// Pure validation helpers shared by every form. Each returns an error message or null.
// They improve the user experience only: Firestore Security Rules enforce the real limits.

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const required = (label = 'This field') => (v) =>
  (v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0))
    ? `${label} is required.` : null;

export const email = () => (v) => (!v || EMAIL_RE.test(String(v).trim()) ? null : 'Enter a valid email address, like name@example.com.');

export const minLength = (n, label = 'This field') => (v) => (!v || String(v).trim().length >= n ? null : `${label} must be at least ${n} characters.`);

export const maxLength = (n, label = 'This field') => (v) => (!v || String(v).length <= n ? null : `${label} must be ${n} characters or fewer.`);

/** At least 8 characters, with at least one letter and one number. */
export const password = () => (v) => {
  if (!v) return null;
  if (v.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return 'Password must include at least one letter and one number.';
  return null;
};

export const matches = (getOther, message = 'The values do not match.') => (v) => (v === getOther() ? null : message);

export const pattern = (re, message) => (v) => (!v || re.test(String(v)) ? null : message);

export const numberRange = (min, max, label = 'Value') => (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return `${label} must be a number.`;
  if (n < min || n > max) return `${label} must be between ${min} and ${max}.`;
  return null;
};

export const phone = () => pattern(/^\+?[0-9 ]{9,15}$/, 'Enter a valid phone number, for example 024 000 0000.');

/** Run validators in order; first error wins. */
export function check(value, validators = []) {
  for (const v of validators) {
    const err = v(value);
    if (err) return err;
  }
  return null;
}

/** Validate an object of values against { field: [validators] }. Returns { field: message }. */
export function validateAll(values, schema) {
  const errors = {};
  for (const [field, validators] of Object.entries(schema)) {
    const err = check(values[field], validators);
    if (err) errors[field] = err;
  }
  return errors;
}

/** Trim and collapse whitespace; used before saving names and free text. */
export const normaliseText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

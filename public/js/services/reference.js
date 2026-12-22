// Small reference collections (classes, subjects, years, terms, grading schemes, settings),
// loaded once per page and cached. Call invalidate() after changing one.
import { db } from '../core/firebase.js';
import { collection, getDocs, doc, getDoc } from '../core/sdk/firestore.js';

const cache = new Map();

/** All documents of a collection as [{ id, ...data }], cached. */
export function getAll(name, { fresh = false } = {}) {
  if (fresh || !cache.has(name)) {
    const p = getDocs(collection(db, name)).then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() })));
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return cache.get(name);
}

export function invalidate(...names) {
  if (!names.length) cache.clear();
  names.forEach((n) => cache.delete(n));
}

/** Map id → document. */
export async function byId(name) {
  return new Map((await getAll(name)).map((d) => [d.id, d]));
}

/** settings/system (cached like the collections). */
export function getSystem({ fresh = false } = {}) {
  const key = 'settings/system';
  if (fresh || !cache.has(key)) {
    const p = getDoc(doc(db, 'settings', 'system')).then((s) => (s.exists() ? s.data() : null));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key);
}

export const sortByName = (a, b) => String(a.name ?? a.label ?? '').localeCompare(String(b.name ?? b.label ?? ''), 'en', { numeric: true });
export const sortClasses = (a, b) => (a.level - b.level) || a.name.localeCompare(b.name, 'en', { numeric: true });

/** Options for <select> fields. */
export async function classOptions({ activeOnly = true } = {}) {
  return (await getAll('classes')).filter((c) => !activeOnly || c.active).sort(sortClasses).map((c) => ({ value: c.id, label: c.name }));
}
export async function subjectOptions({ activeOnly = true } = {}) {
  return (await getAll('subjects')).filter((s) => !activeOnly || s.active).sort(sortByName).map((s) => ({ value: s.id, label: s.name }));
}
export async function yearOptions() {
  return (await getAll('academicYears')).sort((a, b) => b.label.localeCompare(a.label)).map((y) => ({ value: y.id, label: y.label }));
}

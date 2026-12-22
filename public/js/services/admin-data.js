// Administrator data services: dashboard counts, audit log paging, school settings,
// announcements, and the manual JSON export / validated import (decision D8).
import { db } from '../core/firebase.js';
import {
  collection, doc, getDocs, getDoc, query, where, orderBy, limit, startAfter, getCountFromServer, getAggregateFromServer, sum,
  writeBatch, serverTimestamp, addDoc, deleteDoc, Timestamp,
} from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';
import { validateBands } from '../core/grading.js';
import { userError } from '../components/form-dialog.js';
import { invalidate } from './reference.js';

const clean = (v) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  return s === '' ? null : s;
};

// ------------------------------------------------------------------ dashboard

/** Server-side counts (one cheap aggregation read each). */
export async function dashboardCounts() {
  const count = async (q) => (await getCountFromServer(q)).data().count;
  const users = collection(db, 'users');
  const [students, teachers, pending] = await Promise.all([
    count(query(collection(db, 'students'), where('status', '==', 'active'))),
    count(query(users, where('role', '==', 'teacher'), where('status', '==', 'active'))),
    count(query(users, where('status', '==', 'pending'))),
  ]);
  return { students, teachers, pending };
}

/** Collections shown on the free-tier usage page. */
export const USAGE_COLLECTIONS = [
  ['users', 'Accounts'], ['students', 'Pupil records'], ['questions', 'Bank questions'], ['media', 'Pictures'], ['exams', 'Examinations'],
  ['attempts', 'Attempts'], ['results', 'Results'], ['auditLogs', 'Audit log entries'], ['notifications', 'Announcements'],
];

/**
 * Document counts (one aggregation read per 1,000 documents each) and the total size of stored pictures.
 * @returns {{ counts: Record<string, number>, pictureBytes: number }}
 */
export async function usageFigures() {
  const entries = await Promise.all(USAGE_COLLECTIONS.map(async ([name]) => [name, (await getCountFromServer(collection(db, name))).data().count]));
  const pics = await getAggregateFromServer(collection(db, 'media'), { bytes: sum('bytes') });
  return { counts: Object.fromEntries(entries), pictureBytes: pics.data().bytes ?? 0 };
}

/** Results of one term (administrators may read all results). */
export async function listTermResults(termId) {
  if (!termId) return [];
  const snap = await getDocs(query(collection(db, 'results'), where('termId', '==', termId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** All results of one pupil. */
export async function listStudentResults(studentId) {
  const snap = await getDocs(query(collection(db, 'results'), where('studentId', '==', studentId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** All results of one class. */
export async function listClassResults(classId) {
  const snap = await getDocs(query(collection(db, 'results'), where('classId', '==', classId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function listAllResults() {
  const snap = await getDocs(collection(db, 'results'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ------------------------------------------------------------------ audit logs

export async function recentAudit(n = 8) {
  const snap = await getDocs(query(collection(db, 'auditLogs'), orderBy('at', 'desc'), limit(n)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * One page of the audit log, newest first. `after` is the last document snapshot of the
 * previous page. Returns { rows, last, hasMore }.
 */
export async function auditPage({ size = 20, after = null, targetType = '', actorUid = '' } = {}) {
  const parts = [collection(db, 'auditLogs')];
  if (targetType) parts.push(where('targetType', '==', targetType));
  if (actorUid) parts.push(where('actorUid', '==', actorUid));
  parts.push(orderBy('at', 'desc'));
  if (after) parts.push(startAfter(after));
  parts.push(limit(size + 1));
  const snap = await getDocs(query(...parts));
  const docs = snap.docs.slice(0, size);
  return { rows: docs.map((d) => ({ id: d.id, ...d.data() })), last: docs.at(-1) ?? null, hasMore: snap.docs.length > size };
}

// ------------------------------------------------------------------ school settings

export async function getSchool() {
  const snap = await getDoc(doc(db, 'settings', 'school'));
  return snap.exists() ? snap.data() : null;
}

export async function updateSchool(actor, values, current) {
  const data = {
    name: clean(values.name), motto: clean(values.motto), address: clean(values.address),
    district: clean(values.district), region: clean(values.region), phone: clean(values.phone), email: clean(values.email),
    logoMediaId: current?.logoMediaId ?? null,
  };
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor, action: 'settings.update', targetType: 'settings', targetId: 'school', summary: 'School information updated' });
  batch.set(doc(db, 'settings', 'school'), { ...data, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await batch.commit();
}

// ------------------------------------------------------------------ announcements

export async function listAnnouncements() {
  const snap = await getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(200)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** audienceType: all | role | class; audienceValue: role name or class id. */
export async function postAnnouncement(actor, { title, body, audienceType, audienceValue, expiresOn }) {
  const expires = expiresOn ? new Date(`${expiresOn}T23:59:59Z`) : null;
  if (expires && expires.getTime() < Date.now()) throw userError('The end date is in the past.');
  await addDoc(collection(db, 'notifications'), {
    title: clean(title), body: String(body ?? '').trim(), audienceType,
    audienceValue: audienceType === 'all' ? null : audienceValue, kind: 'announcement',
    createdBy: actor.id, createdAt: serverTimestamp(), expiresAt: expires ? Timestamp.fromDate(expires) : null,
  });
}

export function deleteAnnouncement(id) {
  return deleteDoc(doc(db, 'notifications', id));
}

// ------------------------------------------------------------------ export

export const EXPORT_COLLECTIONS = ['settings', 'users', 'students', 'classes', 'subjects', 'academicYears', 'terms', 'enrolments',
  'teachingAssignments', 'gradingSchemes', 'questions', 'media', 'exams', 'examPapers', 'answerKeys', 'attempts', 'results',
  'notifications', 'auditLogs'];

/** Firestore values → JSON (timestamps become { "$timestamp": ISO string }). */
function toJson(v) {
  if (v instanceof Timestamp) return { $timestamp: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(toJson);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJson(x)]));
  return v;
}

/** Every collection the administrator can read, as one JSON object. Recorded in the audit log. */
export async function exportAll(actor, onProgress) {
  const out = { format: 'bsems-export', version: 1, exportedAt: new Date().toISOString(), collections: {} };
  for (const [i, name] of EXPORT_COLLECTIONS.entries()) {
    onProgress?.(name, i, EXPORT_COLLECTIONS.length);
    const snap = await getDocs(collection(db, name));
    out.collections[name] = snap.docs.map((d) => ({ id: d.id, ...toJson(d.data()) }));
  }
  const total = Object.values(out.collections).reduce((n, c) => n + c.length, 0);
  const batch = writeBatch(db);
  addAudit(batch, { actor, action: 'data.export', targetType: 'system', targetId: 'export', summary: `Full export: ${total} records` });
  await batch.commit();
  return out;
}

// ------------------------------------------------------------------ validated import (non-exam data only)

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isStr = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max;
const optStr = (v, max) => v === null || v === undefined || isStr(v, 0, max);
const isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const isLevels = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 9 && v.every((l) => isInt(l, 1, 9));
const isDate = (v) => typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v));
const optId = (v) => v === null || v === undefined || (typeof v === 'string' && ID_RE.test(v));

/** What may be restored, and how each record is checked (mirrors the Security Rules). */
const IMPORTABLE = {
  classes: {
    fields: ['name', 'level', 'stage', 'classTeacherUid', 'yearId', 'active'],
    check: (d) => isStr(d.name, 1, 40) && isInt(d.level, 1, 9) && ['lower_primary', 'upper_primary', 'jhs'].includes(d.stage)
      && optId(d.classTeacherUid) && isStr(d.yearId, 1, 128) && typeof d.active === 'boolean',
  },
  subjects: {
    fields: ['name', 'code', 'levels', 'active'],
    check: (d) => isStr(d.name, 1, 60) && isStr(d.code, 1, 12) && isLevels(d.levels) && typeof d.active === 'boolean',
  },
  academicYears: {
    fields: ['label', 'startDate', 'endDate', 'status'],
    check: (d) => typeof d.label === 'string' && /^\d{4}\/\d{4}$/.test(d.label) && isDate(d.startDate) && isDate(d.endDate)
      && d.endDate > d.startDate && ['upcoming', 'current', 'closed'].includes(d.status),
  },
  terms: {
    fields: ['yearId', 'name', 'startDate', 'endDate', 'status'],
    check: (d) => isStr(d.yearId, 1, 128) && isStr(d.name, 1, 40) && isDate(d.startDate) && isDate(d.endDate)
      && d.endDate > d.startDate && ['upcoming', 'current', 'closed'].includes(d.status),
  },
  gradingSchemes: {
    fields: ['name', 'levels', 'bands', 'isDefault'],
    check: (d) => isStr(d.name, 1, 80) && isLevels(d.levels) && typeof d.isDefault === 'boolean'
      && Array.isArray(d.bands) && d.bands.every((b) => b && typeof b === 'object') && validateBands(d.bands) === null,
  },
  questions: {
    fields: ['ownerUid', 'subjectId', 'level', 'topic', 'difficulty', 'type', 'stem', 'mediaId', 'options', 'pairs', 'correct',
      'acceptedAnswers', 'caseSensitive', 'marks', 'markingGuide', 'partialCredit', 'status'],
    check: (d) => isStr(d.subjectId, 1, 128) && isInt(d.level, 1, 9) && optStr(d.topic, 100)
      && ['easy', 'medium', 'hard'].includes(d.difficulty ?? 'medium')
      && ['mcq', 'true_false', 'multi_response', 'fill_blank', 'matching', 'short_answer', 'theory'].includes(d.type)
      && isStr(d.stem, 1, 2000) && optId(d.mediaId)
      && (d.options ?? []).length <= 10 && (d.pairs ?? []).length <= 10 && (d.acceptedAnswers ?? []).length <= 20
      && Number.isFinite(d.marks) && d.marks >= 0.5 && d.marks <= 100
      && optStr(d.markingGuide, 2000) && ['draft', 'ready', 'archived'].includes(d.status),
  },
};
export const IMPORT_COLLECTIONS = Object.keys(IMPORTABLE);

/** Records whose content would never pass the rules are reported, not written. */
function cleanRecord(name, rec) {
  const spec = IMPORTABLE[name];
  if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || !ID_RE.test(rec.id)) return null;
  const data = Object.fromEntries(spec.fields.filter((f) => rec[f] !== undefined).map((f) => [f, rec[f]]));
  return spec.check(data) ? data : null;
}

/**
 * Check an export file. Returns a plan: per collection the records to add, to update and
 * the ids that were rejected. Nothing is written.
 */
export async function planImport(json, { collections = IMPORT_COLLECTIONS } = {}) {
  if (!json || json.format !== 'bsems-export' || json.version !== 1 || typeof json.collections !== 'object') {
    throw userError('This is not a BSEMS export file.');
  }
  const plan = [];
  for (const name of collections) {
    const records = Array.isArray(json.collections[name]) ? json.collections[name] : [];
    const existing = new Map((await getDocs(collection(db, name))).docs.map((d) => [d.id, d.data()]));
    const add = []; const update = []; const rejected = [];
    for (const rec of records) {
      const data = cleanRecord(name, rec);
      if (!data) { rejected.push(String(rec?.id ?? '(no id)')); continue; }
      (existing.has(rec.id) ? update : add).push({ id: rec.id, data, existing: existing.get(rec.id) });
    }
    plan.push({ name, add, update, rejected });
  }
  return plan;
}

/** Write a checked plan in batches; one audit entry records what was restored. */
export async function applyImport(actor, plan) {
  const writes = [];
  for (const p of plan) {
    for (const r of p.add) {
      const data = p.name === 'questions' ? { ...r.data, ownerUid: actor.id } : r.data;
      writes.push([doc(db, p.name, r.id), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }]);
    }
    for (const r of p.update) {
      const data = p.name === 'questions' ? { ...r.data, ownerUid: r.existing.ownerUid } : r.data;
      writes.push([doc(db, p.name, r.id), { ...data, createdAt: r.existing.createdAt, updatedAt: serverTimestamp() }]);
    }
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    writes.slice(i, i + 400).forEach(([ref, data]) => batch.set(ref, data));
    await batch.commit();
  }
  const summary = plan.map((p) => `${p.name}: +${p.add.length} ~${p.update.length}`).join('; ');
  const batch = writeBatch(db);
  addAudit(batch, { actor, action: 'data.import', targetType: 'system', targetId: 'import', summary: `Restore: ${summary}` });
  await batch.commit();
  invalidate();
  return writes.length;
}

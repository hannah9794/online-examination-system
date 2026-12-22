// Announcements a signed-in user may read, and teacher posting (decision D12).
// Queries mirror the Security Rules' audience check so each one is allowed as a whole.
import { db } from '../core/firebase.js';
import { collection, getDocs, query, where, addDoc, deleteDoc, doc, serverTimestamp, Timestamp } from '../core/sdk/firestore.js';
import { userError } from '../components/form-dialog.js';

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

/**
 * Current announcements for this user, newest first.
 * classIds: a teacher's assigned classes, or a pupil's own class.
 */
export async function announcementsFor(profile, classIds = []) {
  const col = collection(db, 'notifications');
  const queries = [
    query(col, where('audienceType', '==', 'all')),
    query(col, where('audienceType', '==', 'role'), where('audienceValue', '==', profile.role)),
    query(col, where('audienceType', '==', 'user'), where('audienceValue', '==', profile.id)),
    query(col, where('createdBy', '==', profile.id)),
    ...[...new Set(classIds)].map((c) => query(col, where('audienceType', '==', 'class'), where('audienceValue', '==', c))),
  ];
  const all = new Map();
  for (const snap of await Promise.all(queries.map((q) => getDocs(q)))) for (const n of rows(snap)) all.set(n.id, n);
  const now = Date.now();
  return [...all.values()]
    .filter((n) => n.kind === 'announcement' && (!n.expiresAt || n.expiresAt.toMillis() > now))
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
}

/** A teacher posts to one of their own classes. */
export async function postClassAnnouncement(profile, { classId, title, body, expiresOn }) {
  if (!(profile.assignedClassIds ?? []).includes(classId)) throw userError('You can post only to classes you teach.');
  const expires = expiresOn ? new Date(`${expiresOn}T23:59:59Z`) : null;
  if (expires && expires.getTime() < Date.now()) throw userError('The end date is in the past.');
  await addDoc(collection(db, 'notifications'), {
    title: String(title).trim(), body: String(body).trim(), audienceType: 'class', audienceValue: classId, kind: 'announcement',
    createdBy: profile.id, createdAt: serverTimestamp(), expiresAt: expires ? Timestamp.fromDate(expires) : null,
  });
}

export function deleteOwnAnnouncement(id) {
  return deleteDoc(doc(db, 'notifications', id));
}

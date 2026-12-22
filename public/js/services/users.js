// Account requests, approval and status changes.
// Rules enforce: self-registration may only create a pending, role-less profile; only an active
// admin may change another user's role/status, never their own, and always with an audit entry.
import { auth, db } from '../core/firebase.js';
import {
  createUserWithEmailAndPassword, updateProfile, sendEmailVerification, deleteUser,
  setPersistence, browserSessionPersistence,
} from '../core/sdk/auth.js';
import {
  collection, doc, getDocs, query, where, limit, setDoc, writeBatch, serverTimestamp,
} from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';

const clean = (v) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  return s === '' ? null : s;
};

/**
 * Self-service account request. Creates the Auth account, then users/{uid} as
 * { role: null, status: 'pending' }. If the profile is refused (requests closed),
 * the new Auth account is deleted again so nothing is left half-created.
 * @returns {{ user, verificationSent: boolean }}
 */
export async function registerAccount({ displayName, email, password, requestedRole, phone }) {
  await setPersistence(auth, browserSessionPersistence);
  const cred = await createUserWithEmailAndPassword(auth, String(email).trim(), password);
  const user = cred.user;
  const name = clean(displayName);
  try {
    const profile = {
      displayName: name,
      searchName: name.toLowerCase(),
      email: user.email,
      requestedRole,
      role: null,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (clean(phone)) profile.phone = clean(phone);
    await setDoc(doc(db, 'users', user.uid), profile);
  } catch (err) {
    await deleteUser(user).catch(() => {});
    if (err?.code === 'permission-denied') {
      const closed = new Error('Registration closed');
      closed.code = 'bsems/registration-closed';
      throw closed;
    }
    throw err;
  }
  await updateProfile(user, { displayName: name }).catch(() => {});
  let verificationSent = true;
  try { await sendEmailVerification(user); } catch { verificationSent = false; }
  return { user, verificationSent };
}

/** Pending account requests, oldest first. */
export async function listPendingUsers() {
  const snap = await getDocs(query(collection(db, 'users'), where('status', '==', 'pending'), limit(200)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
}

/** Student records that do not have a login yet (candidates to link on approval). */
export async function listUnlinkedStudents() {
  const snap = await getDocs(query(collection(db, 'students'), where('authUid', '==', null), limit(500)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((s) => s.status === 'active')
    .sort((a, b) => a.searchName.localeCompare(b.searchName));
}

/**
 * Approve a pending request.
 * @param {{id: string, role: string}} actor  the signed-in admin's profile
 * @param {{id: string, displayName: string}} target  the pending user's profile
 * @param {{ role: 'admin'|'teacher'|'student', student?: object }} opts
 *   student — required for role 'student': the students/{id} record to link (its authUid is set).
 */
export async function approveUser(actor, target, { role, student = null }) {
  if (!['admin', 'teacher', 'student'].includes(role)) throw new Error('Choose a role.');
  if (role === 'student' && !student) throw new Error('Choose the student record to link.');
  const batch = writeBatch(db);
  const auditId = addAudit(batch, {
    actor, action: 'user.approve', targetType: 'users', targetId: target.id,
    summary: `Approved ${target.displayName} as ${role}${student ? ` (student ${student.id})` : ''}`,
  });
  const update = {
    role, status: 'active', approvedBy: actor.id, approvedAt: serverTimestamp(), statusReason: null,
    lastAuditId: auditId, updatedAt: serverTimestamp(),
  };
  if (role === 'student') {
    update.studentId = student.id;
    update.classId = student.currentClassId;
    batch.update(doc(db, 'students', student.id), { authUid: target.id, updatedAt: serverTimestamp() });
  }
  batch.update(doc(db, 'users', target.id), update);
  await batch.commit();
}

/** Decline a pending request (the person sees the reason on their status page). */
export async function rejectUser(actor, target, reason = null) {
  return setUserStatus(actor, target, 'rejected', reason, 'user.reject');
}

/**
 * Change another user's status: 'active' | 'suspended' | 'rejected' | 'disabled'.
 * Suspension takes effect immediately: the rules deny every read and write for non-active users.
 */
export async function setUserStatus(actor, target, status, reason = null, action = null) {
  if (target.id === actor.id) throw new Error('You cannot change your own account status.');
  const batch = writeBatch(db);
  const verb = action ?? { active: 'user.reactivate', suspended: 'user.suspend', rejected: 'user.reject', disabled: 'user.disable' }[status];
  const auditId = addAudit(batch, {
    actor, action: verb, targetType: 'users', targetId: target.id,
    summary: `${target.displayName}: ${status}${reason ? ` — ${reason}` : ''}`,
  });
  batch.update(doc(db, 'users', target.id), {
    status, statusReason: clean(reason), lastAuditId: auditId, updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

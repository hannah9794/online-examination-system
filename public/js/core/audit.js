// Audit trail helper.
// Sensitive admin changes must be written in the SAME batch as an auditLogs entry, and the
// changed document must carry lastAuditId = that entry's id. The Security Rules verify the
// pairing (auditedNow), so a change without its audit entry is rejected by the server.
import { db } from './firebase.js';
import { collection, doc, serverTimestamp } from './sdk/firestore.js';

/**
 * Add an audit entry to `batch` and return its id (to store as lastAuditId).
 * @param {import('./sdk/firestore.js').WriteBatch} batch
 * @param {{ actor: {id: string, role: string}, action: string, targetType: string, targetId: string, summary?: string }} entry
 *   action: dotted lower-case verb, e.g. "user.approve", "settings.bootstrap".
 */
export function addAudit(batch, { actor, action, targetType, targetId, summary = null }) {
  const ref = doc(collection(db, 'auditLogs'));
  batch.set(ref, {
    actorUid: actor.id,
    actorRole: actor.role,
    action,
    targetType,
    targetId,
    summary: summary ? String(summary).slice(0, 300) : null,
    at: serverTimestamp(),
  });
  return ref.id;
}

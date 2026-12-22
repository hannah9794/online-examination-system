// School and system settings, including the first-run setup ("bootstrap") used by the
// first administrator. The administrator account itself is promoted in the Firebase
// console by the project owner — there is no "first user becomes admin" path.
import { db } from '../core/firebase.js';
import { doc, getDoc, writeBatch, serverTimestamp } from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';
import { DEFAULT_GRADING_SCHEMES } from '../config/grading-defaults.js';

const clean = (v) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  return s === '' ? null : s;
};

/** Public school details for the sign-in page (readable without signing in). */
export async function getSchoolPublic() {
  try {
    const snap = await getDoc(doc(db, 'settings', 'school'));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

/** System settings (active users only). Null before first-run setup. */
export async function getSystemSettings() {
  const snap = await getDoc(doc(db, 'settings', 'system'));
  return snap.exists() ? snap.data() : null;
}

/**
 * First-run setup: school details, system defaults (bootstrapLocked) and the example
 * grading schemes, in one audited batch.
 */
export async function bootstrapSystem(actor, { school, allowSelfRegistration = true, autosaveSeconds = 15 }) {
  const batch = writeBatch(db);
  const schoolAudit = addAudit(batch, { actor, action: 'settings.bootstrap', targetType: 'settings', targetId: 'school', summary: 'First-run setup: school information' });
  batch.set(doc(db, 'settings', 'school'), {
    name: clean(school.name),
    motto: clean(school.motto),
    address: clean(school.address),
    district: clean(school.district),
    region: clean(school.region),
    phone: clean(school.phone),
    email: clean(school.email),
    logoMediaId: null,
    lastAuditId: schoolAudit,
    updatedAt: serverTimestamp(),
  });
  const systemAudit = addAudit(batch, { actor, action: 'settings.bootstrap', targetType: 'settings', targetId: 'system', summary: 'First-run setup: system configuration' });
  batch.set(doc(db, 'settings', 'system'), {
    currentYearId: null,
    currentTermId: null,
    allowSelfRegistration: Boolean(allowSelfRegistration),
    autosaveSeconds: Number(autosaveSeconds),
    maintenanceMode: false,
    bootstrapLocked: true,
    lastAuditId: systemAudit,
    updatedAt: serverTimestamp(),
  });
  for (const g of DEFAULT_GRADING_SCHEMES) {
    const ref = doc(db, 'gradingSchemes', g.id);
    if ((await getDoc(ref)).exists()) continue; // never overwrite a school's edited scheme
    batch.set(ref, { name: g.name, levels: g.levels, bands: g.bands, isDefault: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  await batch.commit();
}

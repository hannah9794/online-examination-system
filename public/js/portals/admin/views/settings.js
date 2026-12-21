// Settings › School information, System configuration, Data export and recovery, Profile.
import { h, render } from '../../../core/dom.js';
import { required, maxLength, minLength, email, phone, numberRange } from '../../../core/validate.js';
import { formatDateTime, plural } from '../../../core/format.js';
import { download, fileName } from '../../../core/csv.js';
import { field, createForm } from '../../../components/form.js';
import { alertBox, loadingState } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { friendlyError } from '../../../components/form-dialog.js';
import { getSystem, invalidate } from '../../../services/reference.js';
import { updateSystem } from '../../../services/academics.js';
import { updateOwnProfile } from '../../../services/people.js';
import { getSchool, updateSchool, exportAll, planImport, applyImport, EXPORT_COLLECTIONS, IMPORT_COLLECTIONS } from '../../../services/admin-data.js';
import { pageHeader } from '../../portal.js';
import { confirmThen } from '../lib.js';

const panel = (title, ...body) => h('section', { class: 'panel panel--narrow mb-4' },
  title && h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, title)), h('div', { class: 'panel__body' }, body));

/** Wrap a save so errors appear as a toast in plain language. */
async function saving(run, ok) {
  try { await run(); toast.success(ok); return true; } catch (err) { if (!err?.userMessage) console.error(err); toast.error(friendlyError(err)); return false; }
}

// ------------------------------------------------------------------ school

export function schoolRoute(ctx) {
  return {
    title: 'School information',
    view: async (main) => {
      main.append(loadingState());
      const school = await getSchool();
      const f = {
        name: field({ name: 'name', label: 'School name', value: school?.name, required: true, validators: [required('School name'), minLength(2, 'School name'), maxLength(120, 'School name')] }),
        motto: field({ name: 'motto', label: 'Motto', value: school?.motto, optionalText: true, validators: [maxLength(200, 'Motto')] }),
        address: field({ name: 'address', label: 'Address', type: 'textarea', rows: 2, value: school?.address, optionalText: true, validators: [maxLength(300, 'Address')] }),
        district: field({ name: 'district', label: 'District', value: school?.district, optionalText: true, validators: [maxLength(80, 'District')] }),
        region: field({ name: 'region', label: 'Region', value: school?.region, optionalText: true, validators: [maxLength(80, 'Region')] }),
        phone: field({ name: 'phone', label: 'Phone', type: 'tel', value: school?.phone, optionalText: true, validators: [phone()] }),
        email: field({ name: 'email', label: 'Email', type: 'email', value: school?.email, optionalText: true, validators: [email()] }),
      };
      const form = createForm({
        fields: Object.values(f), submitLabel: 'Save school information',
        layout: () => [f.name.el, f.motto.el, f.address.el, h('div', { class: 'form__row' }, f.district.el, f.region.el), h('div', { class: 'form__row' }, f.phone.el, f.email.el)],
        onSubmit: (v) => saving(() => updateSchool(ctx.profile, v, school), 'School information saved.'),
      });
      render(main, pageHeader('School information', 'Shown on the sign-in page, printed reports and result slips. The school name is visible without signing in.'),
        panel(null, form.form));
    },
  };
}

// ------------------------------------------------------------------ system

export function systemRoute(ctx) {
  return {
    title: 'System configuration',
    view: async (main) => {
      main.append(loadingState());
      const system = await getSystem({ fresh: true });
      const f = {
        allowSelfRegistration: field({ name: 'allowSelfRegistration', label: 'Allow people to request accounts on the registration page', type: 'checkbox', value: system?.allowSelfRegistration,
          hint: 'When off, the server refuses new requests; administrators create every account.' }),
        autosaveSeconds: field({ name: 'autosaveSeconds', label: 'Save pupils’ answers every (seconds)', type: 'number', value: system?.autosaveSeconds ?? 15, required: true,
          attrs: { min: 5, max: 60, step: 1 }, hint: 'Between 5 and 60. Used by the examination page (built in Phase 9).', validators: [required('Autosave interval'), numberRange(5, 60, 'Autosave interval')] }),
        maintenanceMode: field({ name: 'maintenanceMode', label: 'Maintenance mode', type: 'checkbox', value: system?.maintenanceMode,
          hint: 'Shows a maintenance notice to teachers and pupils on every page. Administrators are not affected.' }),
      };
      const form = createForm({
        fields: Object.values(f), submitLabel: 'Save configuration',
        onSubmit: async (v) => {
          const changes = { allowSelfRegistration: v.allowSelfRegistration, autosaveSeconds: Math.round(Number(v.autosaveSeconds)), maintenanceMode: v.maintenanceMode };
          const diff = Object.entries(changes).filter(([k, x]) => system?.[k] !== x).map(([k, x]) => `${k} = ${x}`);
          if (!diff.length) { toast.info('Nothing changed.'); return; }
          if (await saving(() => updateSystem(ctx.profile, changes, `System configuration: ${diff.join(', ')}`), 'Configuration saved.')) Object.assign(system, changes);
        },
      });
      render(main, pageHeader('System configuration', 'Settings that apply to the whole system. Every change is recorded in the audit log.'),
        panel(null, h('dl', { class: 'details-list details-list--columns mb-4' },
          h('div', {}, h('dt', {}, 'Current academic year'), h('dd', {}, system?.currentYearId ?? 'Not set')),
          h('div', {}, h('dt', {}, 'Current term'), h('dd', {}, system?.currentTermId ?? 'Not set'))),
        h('p', { class: 'text-sm mb-4' }, 'Change the current year and term under ', h('a', { href: '#/academics/years' }, 'Academic years'), ' and ', h('a', { href: '#/academics/terms' }, 'Terms'), '.'),
        form.form));
    },
  };
}

// ------------------------------------------------------------------ data export and recovery

export function dataRoute(ctx) {
  return {
    title: 'Data export and recovery',
    view: (main) => {
      const progress = h('p', { class: 'text-sm', role: 'status', 'aria-live': 'polite' });
      const exportBtn = h('button', { type: 'button', class: 'btn btn--primary', onclick: doExport }, 'Download full export (JSON)');
      async function doExport() {
        exportBtn.disabled = true;
        try {
          const data = await exportAll(ctx.profile, (name, i, n) => { progress.textContent = `Reading ${name} (${i + 1} of ${n})…`; });
          const total = Object.values(data.collections).reduce((n, c) => n + c.length, 0);
          download(fileName('bsems-export', 'json'), JSON.stringify(data, null, 1), 'application/json');
          progress.textContent = `Export complete: ${plural(total, 'record')}.`;
        } catch (err) {
          console.error(err);
          progress.textContent = '';
          toast.error(friendlyError(err));
        } finally { exportBtn.disabled = false; }
      }

      const fileInput = h('input', { type: 'file', id: 'restore-file', accept: 'application/json,.json', class: 'input' });
      const restoreBtn = h('button', { type: 'button', class: 'btn', onclick: doRestore }, 'Check file');
      const report = h('div');
      async function doRestore() {
        const file = fileInput.files?.[0];
        if (!file) { toast.warning('Choose an export file first.'); return; }
        if (file.size > 20 * 1024 * 1024) { toast.error('The file is too large (over 20 MB).'); return; }
        let plan;
        try {
          const json = JSON.parse(await file.text());
          plan = await planImport(json);
        } catch (err) {
          toast.error(err instanceof SyntaxError ? 'The file is not valid JSON.' : friendlyError(err));
          return;
        }
        const total = plan.reduce((n, p) => n + p.add.length + p.update.length, 0);
        const rejected = plan.reduce((n, p) => n + p.rejected.length, 0);
        render(report, h('div', { class: 'table-wrap mt-4' }, h('table', { class: 'table table--compact' },
          h('caption', {}, 'What the file would restore'),
          h('thead', {}, h('tr', {}, ['Collection', 'New', 'Replaced', 'Rejected'].map((t, i) => h('th', { scope: 'col', class: i ? 'num' : null }, t)))),
          h('tbody', {}, plan.map((p) => h('tr', {}, h('th', { scope: 'row' }, p.name), h('td', { class: 'num' }, String(p.add.length)),
            h('td', { class: 'num' }, String(p.update.length)), h('td', { class: 'num' }, p.rejected.length ? `${p.rejected.length} (${p.rejected.slice(0, 3).join(', ')}${p.rejected.length > 3 ? '…' : ''})` : '0')))))));
        if (!total) { toast.info(rejected ? 'Nothing in the file passed the checks.' : 'The file has no records that can be restored.'); return; }
        await confirmThen({
          title: `Restore ${plural(total, 'record')}?`, danger: true, confirmLabel: 'Restore',
          message: `Records with the same ID are replaced by the copy in the file. ${rejected ? `${plural(rejected, 'record')} failed the checks and will be skipped. ` : ''}This cannot be undone.`,
          run: () => applyImport(ctx.profile, plan), success: 'Data restored.',
        });
        invalidate();
      }

      render(main, pageHeader('Data export and recovery', 'The free Firebase plan has no automatic backups. Download an export regularly and keep it safe.'),
        panel('Export',
          alertBox({ type: 'warning', title: 'The export contains personal data and answer keys', message: 'Store it only on a school device or drive that is protected by a password. Do not email or share it.' }),
          h('p', { class: 'text-sm' }, `Includes: ${EXPORT_COLLECTIONS.join(', ')}. Sign-in passwords are not included (they are held by Firebase Authentication).`),
          h('div', { class: 'cluster' }, exportBtn), progress),
        panel('Restore from an export',
          h('p', { class: 'text-sm' }, `Only these collections are restored: ${IMPORT_COLLECTIONS.join(', ')}. Pupils, accounts, examinations, attempts and results are never overwritten. Every record is checked before anything is written. Restored questions that no longer exist are added to your own question bank.`),
          h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'restore-file' }, 'Export file (.json)'), fileInput),
          h('div', { class: 'cluster' }, restoreBtn), report));
    },
  };
}

// ------------------------------------------------------------------ profile

export function profileRoute(ctx) {
  return {
    title: 'Profile',
    view: (main) => {
      const p = ctx.profile;
      const f = {
        displayName: field({ name: 'displayName', label: 'Full name', value: p.displayName, required: true, autocomplete: 'name', validators: [required('Full name'), minLength(2, 'Full name'), maxLength(80, 'Full name')] }),
        phone: field({ name: 'phone', label: 'Phone', type: 'tel', value: p.phone, optionalText: true, autocomplete: 'tel', validators: [phone()] }),
      };
      const form = createForm({
        fields: Object.values(f), submitLabel: 'Save profile',
        onSubmit: (v) => saving(() => updateOwnProfile(p, v), 'Profile saved.'),
      });
      render(main, pageHeader('Profile', 'Your name as shown to other staff and in the audit log.'),
        panel(null, h('dl', { class: 'details-list details-list--columns mb-4' },
          h('div', {}, h('dt', {}, 'Email (sign-in)'), h('dd', {}, p.email)),
          h('div', {}, h('dt', {}, 'Role'), h('dd', {}, 'Administrator')),
          h('div', {}, h('dt', {}, 'Account created'), h('dd', {}, formatDateTime(p.createdAt)))),
        form.form, h('p', { class: 'text-sm mt-4' }, 'To change your password, use ', h('a', { href: '#/settings/password' }, 'Password'), '.')));
    },
  };
}


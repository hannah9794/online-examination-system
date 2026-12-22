// Settings › School information, System configuration, Data export and recovery, Profile.
import { h, render } from '../../../core/dom.js';
import { required, maxLength, minLength, email, phone, numberRange } from '../../../core/validate.js';
import { plural, formatNumber, formatPercent } from '../../../core/format.js';
import { SPARK_LIMITS, estimateExamUsage, consoleUsageUrl } from '../../../core/usage.js';
import { app } from '../../../core/firebase.js';
import { download, fileName } from '../../../core/csv.js';
import { field, createForm } from '../../../components/form.js';
import { alertBox, loadingState } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { friendlyError } from '../../../components/form-dialog.js';
import { getSystem, invalidate } from '../../../services/reference.js';
import { updateSystem } from '../../../services/academics.js';
import { getSchool, updateSchool, exportAll, planImport, applyImport, EXPORT_COLLECTIONS, IMPORT_COLLECTIONS, USAGE_COLLECTIONS, usageFigures } from '../../../services/admin-data.js';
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
          attrs: { min: 5, max: 60, step: 1 }, hint: 'Between 5 and 60. A longer interval uses fewer free-plan writes; answers are always kept on the pupil’s device in between.', validators: [required('Autosave interval'), numberRange(5, 60, 'Autosave interval')] }),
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

// ------------------------------------------------------------------ free-tier usage

export function usageRoute() {
  return {
    title: 'Free-tier usage',
    view: async (main) => {
      main.append(loadingState());
      const system = await getSystem();
      const autosave = system?.autosaveSeconds ?? 15;
      const consoleUrl = consoleUsageUrl(app?.options?.projectId);

      const countsBox = h('div', { 'aria-live': 'polite' }, h('p', { class: 'text-sm text-muted' }, 'Counting uses about one read per 1,000 documents.'));
      const countBtn = h('button', { type: 'button', class: 'btn', onclick: count }, 'Count documents');
      async function count() {
        countBtn.disabled = true;
        render(countsBox, loadingState('Counting…'));
        try {
          const { counts, pictureBytes } = await usageFigures();
          const mib = pictureBytes / (1024 * 1024);
          render(countsBox, h('div', { class: 'table-wrap', role: 'region', 'aria-label': 'Stored documents', tabindex: '0' }, h('table', { class: 'table table--compact' },
            h('caption', { class: 'visually-hidden' }, 'Stored documents'),
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Collection'), h('th', { scope: 'col', class: 'num' }, 'Documents'))),
            h('tbody', {}, USAGE_COLLECTIONS.map(([name, label]) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { class: 'num' }, formatNumber(counts[name])))),
              h('tr', {}, h('th', { scope: 'row' }, 'Pictures (stored size)'), h('td', { class: 'num' }, `${formatNumber(mib, 1)} MiB of ${SPARK_LIMITS.storedGiB * 1024} MiB`))))));
        } catch (err) {
          console.error(err);
          render(countsBox, alertBox({ type: 'error', message: friendlyError(err) }));
        } finally { countBtn.disabled = false; }
      }

      const f = {
        pupils: field({ name: 'pupils', label: 'Pupils sitting', type: 'number', value: 40, attrs: { min: 1, max: 1000, step: 1 } }),
        minutes: field({ name: 'minutes', label: 'Length (minutes)', type: 'number', value: 30, attrs: { min: 5, max: 300, step: 5 } }),
        questions: field({ name: 'questions', label: 'Questions', type: 'number', value: 30, attrs: { min: 1, max: 200, step: 1 } }),
        monitors: field({ name: 'monitors', label: 'Live monitoring pages open', type: 'number', value: 1, attrs: { min: 0, max: 10, step: 1 } }),
      };
      const out = h('div', { 'aria-live': 'polite' });
      const estimate = () => {
        const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, Number(x.input.value) || 0]));
        const e = estimateExamUsage({ ...v, autosaveSeconds: autosave });
        render(out,
          h('dl', { class: 'details-list details-list--columns' },
            h('div', {}, h('dt', {}, 'Writes (about)'), h('dd', {}, `${formatNumber(e.writes)} — ${formatPercent(e.writesShare, 1)} of the daily ${formatNumber(SPARK_LIMITS.writes)}`)),
            h('div', {}, h('dt', {}, 'Reads (about)'), h('dd', {}, `${formatNumber(e.reads)} — ${formatPercent(e.readsShare, 1)} of the daily ${formatNumber(SPARK_LIMITS.reads)}`))),
          e.fits ? alertBox({ type: 'success', message: 'This fits comfortably in one day’s free allowance.' })
            : alertBox({ type: 'warning', message: 'This could use up the day’s free allowance. Split the sitting over two days, use a longer autosave interval, or close monitoring pages you do not need.' }));
      };
      Object.values(f).forEach((x) => x.input.addEventListener('input', estimate));

      render(main,
        pageHeader('Free-tier usage', 'BSEMS runs on Firebase’s free Spark plan. There is no billing account, so nothing can be charged. If a daily allowance runs out, the database refuses requests until it resets at midnight Pacific time (08:00 in Ghana).'),
        panel('Daily allowances (Cloud Firestore, Spark plan)',
          h('ul', { class: 'plain-list' },
            h('li', {}, `${formatNumber(SPARK_LIMITS.reads)} document reads per day`),
            h('li', {}, `${formatNumber(SPARK_LIMITS.writes)} document writes per day`),
            h('li', {}, `${formatNumber(SPARK_LIMITS.deletes)} document deletes per day`),
            h('li', {}, `${SPARK_LIMITS.storedGiB} GiB of stored data in total`)),
          h('p', { class: 'text-sm mt-2' }, consoleUrl
            ? ['The real figures for today are in the Firebase console: ', h('a', { href: consoleUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Firestore usage (opens in a new tab)'), '. A web page cannot read them directly.']
            : 'The real figures appear in the Firebase console once the system is connected to a Firebase project. (This copy is running on the local emulator.)')),
        panel('Plan an examination',
          h('p', { class: 'text-sm' }, `A cautious estimate for one sitting, with answers saved every ${autosave} seconds (set under System configuration).`),
          h('div', { class: 'form__row mb-4' }, Object.values(f).map((x) => x.el)), out),
        panel('What is stored', countsBox, h('div', { class: 'mt-2' }, countBtn)),
        panel('Keeping usage low',
          h('ul', { class: 'text-sm mt-0' },
            h('li', {}, 'Pause live monitoring when you are not watching it.'),
            h('li', {}, 'Lists show 20 rows a page; search instead of paging through everything.'),
            h('li', {}, 'Keep pictures small. They are shrunk automatically when uploaded.'),
            h('li', {}, 'Export a backup under Data export and recovery before deleting old records.'))));
      estimate();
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

// Profile: shared with the other portals.
export { profileRoute } from '../../profile.js';

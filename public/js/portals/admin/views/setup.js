// First-run setup wizard, shown to the first administrator while settings/system does not exist.
// Creates the school details, system defaults (bootstrapLocked) and example grading schemes in one
// audited batch. Only an active admin can reach it — and only the project owner can create the
// first admin (in the Firebase console).
import { h } from '../../../core/dom.js';
import { required, minLength, maxLength, email, phone } from '../../../core/validate.js';
import { field, createForm } from '../../../components/form.js';
import { alertBox } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { getSystemSettings, bootstrapSystem } from '../../../services/settings.js';
import { pageHeader } from '../../portal.js';

const REGIONS = ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra', 'North East', 'Northern',
  'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North'];

/** Resolves once the system is set up (immediately if it already is). */
export async function runSetupIfNeeded(ctx) {
  if (await getSystemSettings()) return;
  ctx.shell.setTitle('First-run setup');
  document.title = 'First-run setup — Administrator — BSEMS';

  await new Promise((resolve) => {
    const message = h('div');
    const f = {
      name: field({ name: 'name', label: 'School name', required: true, validators: [required('School name'), minLength(2, 'School name'), maxLength(120, 'School name')] }),
      motto: field({ name: 'motto', label: 'Motto', optionalText: true, validators: [maxLength(200, 'Motto')] }),
      district: field({ name: 'district', label: 'District', optionalText: true, validators: [maxLength(80, 'District')] }),
      region: field({ name: 'region', label: 'Region', type: 'select', placeholder: 'Select a region', options: REGIONS.map((r) => ({ value: r, label: r })) }),
      address: field({ name: 'address', label: 'Address', type: 'textarea', rows: 2, optionalText: true, validators: [maxLength(300, 'Address')] }),
      phone: field({ name: 'phone', label: 'Phone', type: 'tel', optionalText: true, validators: [phone()] }),
      email: field({ name: 'email', label: 'School email', type: 'email', optionalText: true, validators: [email()] }),
      allowSelfRegistration: field({ name: 'allowSelfRegistration', label: 'Allow teachers and older pupils to request accounts', type: 'checkbox', value: true,
        hint: 'Requests always need your approval. You can change this later in Settings.' }),
    };
    const { form } = createForm({
      fields: Object.values(f),
      submitLabel: 'Finish setup',
      layout: (fields) => [
        fields[0].el, fields[1].el,
        h('div', { class: 'form__row' }, f.district.el, f.region.el),
        f.address.el,
        h('div', { class: 'form__row' }, f.phone.el, f.email.el),
        f.allowSelfRegistration.el,
      ],
      onSubmit: async (v) => {
        message.replaceChildren();
        try {
          await bootstrapSystem(ctx.profile, {
            school: { name: v.name, motto: v.motto, district: v.district, region: v.region, address: v.address, phone: v.phone, email: v.email },
            allowSelfRegistration: v.allowSelfRegistration,
          });
          toast.success('Setup complete. Welcome to BSEMS.');
          resolve();
        } catch {
          message.replaceChildren(alertBox({ type: 'error', message: 'The settings could not be saved. Check your connection and try again.' }));
        }
      },
    });

    ctx.shell.main.replaceChildren(
      pageHeader('First-run setup', 'Enter your school’s details to finish setting up BSEMS. You can change them later.'),
      h('section', { class: 'panel panel--narrow' }, h('div', { class: 'panel__body stack' },
        alertBox({ type: 'info', message: 'Example grading schemes (fictional) are added too. Replace them with your school’s official scheme under Results › Grading schemes.' }),
        message, form)),
    );
    ctx.shell.main.querySelector('h1').setAttribute('tabindex', '-1');
    ctx.shell.main.querySelector('h1').focus();
  });
}

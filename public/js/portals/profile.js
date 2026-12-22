// Settings › Profile, shared by the portals: a user may change their own name and phone.
import { h, render } from '../core/dom.js';
import { required, maxLength, minLength, phone } from '../core/validate.js';
import { formatDateTime, ROLE_LABELS } from '../core/format.js';
import { field, createForm } from '../components/form.js';
import { toast } from '../components/toast.js';
import { friendlyError } from '../components/form-dialog.js';
import { updateOwnProfile } from '../services/people.js';
import { pageHeader } from './portal.js';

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
        onSubmit: async (v) => {
          try { await updateOwnProfile(p, v); toast.success('Profile saved.'); } catch (err) { if (!err?.userMessage) console.error(err); toast.error(friendlyError(err)); }
        },
      });
      render(main, pageHeader('Profile', 'Your name as other staff see it and as it appears in records.'),
        h('section', { class: 'panel panel--narrow mb-4' }, h('div', { class: 'panel__body' },
          h('dl', { class: 'details-list details-list--columns mb-4' },
            h('div', {}, h('dt', {}, 'Email (sign-in)'), h('dd', {}, p.email)),
            h('div', {}, h('dt', {}, 'Role'), h('dd', {}, ROLE_LABELS[p.role] ?? p.role)),
            h('div', {}, h('dt', {}, 'Account created'), h('dd', {}, formatDateTime(p.createdAt)))),
          form.form, h('p', { class: 'text-sm mt-4' }, 'To change your password, use ', h('a', { href: '#/settings/password' }, 'Password'), '.'))));
    },
  };
}

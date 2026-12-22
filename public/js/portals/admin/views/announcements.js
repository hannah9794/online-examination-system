// Announcements: school-wide, to one role, or to one class (decision D12).
import { h } from '../../../core/dom.js';
import { required, maxLength } from '../../../core/validate.js';
import { formatDateTime, formatDate } from '../../../core/format.js';
import { field } from '../../../components/form.js';
import { formDialog } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { badge } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { classOptions, getAll } from '../../../services/reference.js';
import { listStaff } from '../../../services/people.js';
import { listAnnouncements, postAnnouncement, deleteAnnouncement } from '../../../services/admin-data.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, headerButton, confirmThen } from '../lib.js';

const ROLE_LABEL = { teacher: 'All teachers', student: 'All pupils', admin: 'Administrators' };

export function announcementsRoute(ctx) {
  return {
    title: 'Announcements',
    view: (main) => {
      let classes = new Map();
      let staff = new Map();
      const audience = (n) => (n.audienceType === 'all' ? 'Everyone'
        : n.audienceType === 'role' ? ROLE_LABEL[n.audienceValue] ?? n.audienceValue
          : n.audienceType === 'class' ? classes.get(n.audienceValue)?.name ?? n.audienceValue : 'One person');
      const expired = (n) => n.expiresAt && n.expiresAt.toMillis() < Date.now();

      const list = createListView({
        caption: 'Announcements',
        load: async () => {
          const [items, cls, st] = await Promise.all([listAnnouncements(), getAll('classes'), listStaff()]);
          classes = new Map(cls.map((c) => [c.id, c]));
          staff = new Map(st.map((s) => [s.id, s]));
          return items.filter((n) => n.kind === 'announcement');
        },
        searchText: (n) => `${n.title} ${n.body}`,
        filters: [
          { name: 'audience', label: 'Audience', options: [{ value: 'all', label: 'Everyone' }, { value: 'role', label: 'A role' }, { value: 'class', label: 'A class' }], test: (n, v) => n.audienceType === v },
          { name: 'state', label: 'Showing', options: [{ value: 'current', label: 'Current' }, { value: 'expired', label: 'Ended' }], test: (n, v) => (v === 'expired' ? expired(n) : !expired(n)) },
        ],
        columns: [
          { key: 'title', label: 'Announcement', render: (n) => [h('span', {}, n.title), h('span', { class: 'table__secondary' }, n.body.length > 90 ? `${n.body.slice(0, 90)}…` : n.body)] },
          { key: 'audience', label: 'For', render: audience },
          { key: 'by', label: 'Posted', render: (n) => [h('span', {}, formatDateTime(n.createdAt)), h('span', { class: 'table__secondary' }, staff.get(n.createdBy)?.displayName ?? '')] },
          { key: 'expires', label: 'Ends', render: (n) => (expired(n) ? badge('Ended') : n.expiresAt ? formatDate(n.expiresAt) : 'No end date') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (n) => rowActions(rowButton('Delete', n.title, () => remove(n), { iconName: 'trash' })) },
        ],
        actions: [headerButton('New announcement', 'plus', create)],
        empty: { iconName: 'bell', title: 'No announcements', text: 'Announcements appear on teachers’ and pupils’ dashboards.' },
      });

      async function create() {
        const f = {
          title: field({ name: 'title', label: 'Title', required: true, validators: [required('Title'), maxLength(120, 'Title')] }),
          body: field({ name: 'body', label: 'Message', type: 'textarea', rows: 5, required: true, validators: [required('Message'), maxLength(2000, 'Message')] }),
          audienceType: field({ name: 'audienceType', label: 'Send to', type: 'select', value: 'all', required: true,
            options: [{ value: 'all', label: 'Everyone' }, { value: 'role', label: 'All teachers or all pupils' }, { value: 'class', label: 'One class' }] }),
          role: field({ name: 'role', label: 'Role', type: 'select', value: 'student', options: [{ value: 'student', label: 'All pupils' }, { value: 'teacher', label: 'All teachers' }] }),
          classId: field({ name: 'classId', label: 'Class', type: 'select', placeholder: 'Choose a class', options: await classOptions() }),
          expiresOn: field({ name: 'expiresOn', label: 'Show until', type: 'date', optionalText: true, hint: 'Leave empty to keep showing it until deleted.' }),
        };
        const sync = () => {
          f.role.el.hidden = f.audienceType.value !== 'role';
          f.classId.el.hidden = f.audienceType.value !== 'class';
        };
        f.audienceType.input.addEventListener('change', sync);
        sync();
        f.classId.validate = () => { const m = f.audienceType.value === 'class' && !f.classId.value ? 'Choose a class.' : null; f.classId.setError(m); return m; };
        const ok = await formDialog({
          title: 'New announcement', fields: Object.values(f), submitLabel: 'Post announcement',
          onSubmit: async (v) => {
            const value = v.audienceType === 'role' ? v.role : v.audienceType === 'class' ? v.classId : null;
            await postAnnouncement(ctx.profile, { title: v.title, body: v.body, audienceType: v.audienceType, audienceValue: value, expiresOn: v.expiresOn });
            return true;
          },
        });
        if (ok) { toast.success('Announcement posted.'); list.reload(); }
      }

      async function remove(n) {
        if (await confirmThen({ title: `Delete “${n.title}”?`, message: 'It disappears from everyone’s dashboard.', confirmLabel: 'Delete announcement', danger: true,
          run: () => deleteAnnouncement(n.id), success: 'Announcement deleted.' })) list.reload();
      }

      main.append(pageHeader('Announcements', 'Messages shown on teachers’ and pupils’ dashboards (pupils’ and teachers’ dashboards are built in Phases 7 and 8).'), list.el);
      list.reload();
    },
  };
}

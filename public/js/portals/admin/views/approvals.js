// Users › Account approvals: review pending account requests, approve (choosing the role and,
// for pupils, the student record to link) or decline. Every decision is written with an audit entry.
import { h, icon } from '../../../core/dom.js';
import { formatDateTime, ROLE_LABELS } from '../../../core/format.js';
import { createDataTable } from '../../../components/data-table.js';
import { openDialog } from '../../../components/dialog.js';
import { field } from '../../../components/form.js';
import { alertBox, badge } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { listPendingUsers, listUnlinkedStudents, approveUser, rejectUser } from '../../../services/users.js';
import { pageHeader } from '../../portal.js';

export function approvalsRoute(ctx) {
  return {
    title: 'Account approvals',
    view: (main) => {
      const table = createDataTable({
        caption: 'Pending account requests',
        rowKey: (r) => r.id,
        empty: { iconName: 'user-check', title: 'No pending requests', text: 'New account requests will appear here.' },
        columns: [
          { key: 'displayName', label: 'Name', sortable: true, render: (r) => [h('span', {}, r.displayName), h('span', { class: 'table__secondary' }, r.email)] },
          { key: 'requestedRole', label: 'Requested access', sortable: true, render: (r) => badge(ROLE_LABELS[r.requestedRole] ?? r.requestedRole) },
          { key: 'createdAt', label: 'Requested', sortable: true, sortValue: (r) => r.createdAt?.toMillis?.() ?? 0, render: (r) => formatDateTime(r.createdAt) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (r) => h('div', { class: 'cluster' },
            h('button', { type: 'button', class: 'btn btn--sm btn--primary', 'aria-label': `Approve ${r.displayName}`, onclick: () => approve(r) }, icon('check', { size: 'sm' }), 'Approve'),
            h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': `Decline ${r.displayName}`, onclick: () => decline(r) }, 'Decline')) },
        ],
      });

      async function load() {
        table.setLoading();
        try { table.setRows(await listPendingUsers()); } catch { table.setError(load); }
      }

      async function approve(target) {
        let students = [];
        const role = field({ name: 'role', label: 'Role', type: 'select', value: target.requestedRole,
          options: [{ value: 'teacher', label: 'Teacher' }, { value: 'student', label: 'Student' }, { value: 'admin', label: 'Administrator' }] });
        const student = field({ name: 'studentId', label: 'Student record', type: 'select', placeholder: 'Loading student records…',
          hint: 'Pupils must be linked to their student record (admission number and class).' });
        const studentWrap = h('div', {}, student.el);
        const adminWarn = alertBox({ type: 'warning', message: 'Administrators can change every setting, user and result. Only approve trusted staff as administrators.' });
        const sync = () => { studentWrap.hidden = role.value !== 'student'; adminWarn.hidden = role.value !== 'admin'; };
        role.input.addEventListener('change', sync);
        sync();
        listUnlinkedStudents().then((list) => {
          students = list;
          student.input.replaceChildren(
            h('option', { value: '' }, list.length ? 'Select a student…' : 'No student records without a login'),
            ...list.map((s) => h('option', { value: s.id }, `${s.lastName}, ${s.firstName} — ${s.id} (${s.currentClassId})`)));
        }).catch(() => student.input.replaceChildren(h('option', { value: '' }, 'Student records could not be loaded')));

        await openDialog({
          title: `Approve ${target.displayName}`,
          content: [h('p', {}, `${target.email} requested ${ROLE_LABELS[target.requestedRole] ?? target.requestedRole} access.`), role.el, studentWrap, adminWarn],
          actions: [{ label: 'Cancel', value: null }, { label: 'Approve', value: 'ok', variant: 'primary' }],
          onAction: async (value) => {
            if (value !== 'ok') return true;
            const chosen = role.value === 'student' ? students.find((s) => s.id === student.value) : null;
            if (role.value === 'student' && !chosen) { student.setError('Choose the student record to link.'); student.input.focus(); return false; }
            try {
              await approveUser(ctx.profile, target, { role: role.value, student: chosen });
              toast.success(`${target.displayName} can now sign in as ${ROLE_LABELS[role.value]}.`, 'Account approved');
              load();
              return true;
            } catch {
              toast.error('The account could not be approved. It may have changed — refresh and try again.');
              return false;
            }
          },
        });
      }

      async function decline(target) {
        const reason = field({ name: 'reason', label: 'Reason (shown to the person)', type: 'textarea', rows: 3, optionalText: true });
        await openDialog({
          title: `Decline ${target.displayName}?`,
          variant: 'danger', iconName: 'alert',
          content: [h('p', {}, 'They will not be able to use BSEMS with this account.'), reason.el],
          actions: [{ label: 'Cancel', value: null, autofocus: true }, { label: 'Decline request', value: 'ok', variant: 'danger' }],
          onAction: async (value) => {
            if (value !== 'ok') return true;
            if (reason.value.length > 300) { reason.setError('Keep the reason under 300 characters.'); return false; }
            try {
              await rejectUser(ctx.profile, target, reason.value);
              toast.info(`The request from ${target.displayName} was declined.`);
              load();
              return true;
            } catch {
              toast.error('The request could not be declined. Refresh and try again.');
              return false;
            }
          },
        });
      }

      main.append(
        pageHeader('Account approvals', 'People who requested an account. Approving gives them access with the role you choose.',
          h('button', { type: 'button', class: 'btn', onclick: load }, icon('refresh', { size: 'sm' }), 'Refresh')),
        h('section', { class: 'panel' }, table.el));
      load();
    },
  };
}

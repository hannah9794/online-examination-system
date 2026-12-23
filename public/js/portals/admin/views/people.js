// Users › Students and Users › Teachers.
import { h } from '../../../core/dom.js';
import { db, auth } from '../../../core/firebase.js';
import { sendPasswordResetEmail } from '../../../core/sdk/auth.js';
import { collection, getDocs, query, where } from '../../../core/sdk/firestore.js';
import { required, maxLength, email, phone, pattern } from '../../../core/validate.js';
import { formatDateTime, ROLE_LABELS } from '../../../core/format.js';
import { toCsv, download, fileName } from '../../../core/csv.js';
import { field } from '../../../components/form.js';
import { formDialog } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { badge, statusBadge } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { getAll, getSystem, classOptions } from '../../../services/reference.js';
import {
  listStudents, createStudent, updateStudent, setStudentStatus, provisionStudentLogin, reprovisionStudentLogin,
  listStaff, provisionStaffLogin, updateStaff, fullName,
} from '../../../services/people.js';
import { setUserStatus } from '../../../services/users.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, headerButton, confirmThen, showCredentials } from '../lib.js';

const STUDENT_STATUS = [
  { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' },
  { value: 'graduated', label: 'Graduated' }, { value: 'transferred', label: 'Transferred' },
];
const GENDERS = [{ value: 'F', label: 'Female' }, { value: 'M', label: 'Male' }];

function loginBadge(user) {
  if (!user) return badge('No login');
  if (user.status !== 'active') return statusBadge(user.status);
  if (user.mustChangePassword) return badge('Not yet used', 'warning');
  return statusBadge('active');
}

// ------------------------------------------------------------------ students
export function studentsRoute(ctx) {
  return {
    title: 'Students',
    view: async (main) => {
      let classes = new Map();
      let logins = new Map();
      const classFilterOptions = await classOptions({ activeOnly: false });

      const list = createListView({
        caption: 'Students',
        load: async () => {
          const [students, cls, users] = await Promise.all([
            listStudents(), getAll('classes', { fresh: true }),
            getDocs(query(collection(db, 'users'), where('role', '==', 'student'))),
          ]);
          classes = new Map(cls.map((c) => [c.id, c]));
          logins = new Map(users.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
          return students.sort((a, b) => a.searchName.localeCompare(b.searchName));
        },
        searchText: (s) => `${fullName(s)} ${s.id} ${s.guardianName ?? ''}`,
        searchLabel: 'Search by name or admission number',
        filters: [
          { name: 'classId', label: 'Class', options: classFilterOptions, test: (s, v) => s.currentClassId === v },
          { name: 'status', label: 'Status', options: STUDENT_STATUS, test: (s, v) => s.status === v },
          { name: 'login', label: 'Login', options: [{ value: 'yes', label: 'Has a login' }, { value: 'no', label: 'No login' }], test: (s, v) => Boolean(s.authUid) === (v === 'yes') },
        ],
        columns: [
          { key: 'name', label: 'Pupil', sortable: true, sortValue: (s) => s.searchName, render: (s) => [h('span', {}, fullName(s)), h('span', { class: 'table__secondary' }, s.id)] },
          { key: 'class', label: 'Class', sortable: true, sortValue: (s) => classes.get(s.currentClassId)?.level, render: (s) => classes.get(s.currentClassId)?.name ?? s.currentClassId },
          { key: 'gender', label: 'Gender', render: (s) => (s.gender === 'F' ? 'Female' : 'Male') },
          { key: 'status', label: 'Status', render: (s) => statusBadge(s.status === 'active' ? 'active' : 'closed', STUDENT_STATUS.find((x) => x.value === s.status)?.label) },
          { key: 'login', label: 'Login', render: (s) => loginBadge(s.authUid ? logins.get(s.authUid) : null) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (s) => rowActions(
            rowButton('Edit', fullName(s), () => edit(s), { iconName: 'edit' }),
            s.status === 'active' && rowButton(s.authUid ? 'Replace login' : 'Create login', fullName(s), () => login(s), { iconName: 'key' }),
            rowButton('Status', fullName(s), () => changeStatus(s))) },
        ],
        actions: [headerButton('Export CSV', 'download', () => exportCsv(), ''), headerButton('Add pupil', 'user-plus', () => add())],
        empty: { iconName: 'users', title: 'No pupils found', text: 'Add pupils, or change the search and filters.' },
      });

      const personFields = (s) => ({
        firstName: field({ name: 'firstName', label: 'First name', value: s?.firstName, required: true, autocomplete: 'off', validators: [required('First name'), maxLength(50, 'First name')] }),
        otherNames: field({ name: 'otherNames', label: 'Other names', value: s?.otherNames, optionalText: true, autocomplete: 'off', validators: [maxLength(80, 'Other names')] }),
        lastName: field({ name: 'lastName', label: 'Surname', value: s?.lastName, required: true, autocomplete: 'off', validators: [required('Surname'), maxLength(50, 'Surname')] }),
        gender: field({ name: 'gender', label: 'Gender', type: 'select', value: s?.gender ?? '', placeholder: 'Select…', options: GENDERS, validators: [required('Gender')] }),
        dateOfBirth: field({ name: 'dateOfBirth', label: 'Date of birth', type: 'date', value: s?.dateOfBirth ?? '', optionalText: true }),
        guardianName: field({ name: 'guardianName', label: 'Parent or guardian', value: s?.guardianName, optionalText: true, autocomplete: 'off', validators: [maxLength(100, 'Parent or guardian')] }),
        guardianPhone: field({ name: 'guardianPhone', label: 'Guardian phone', type: 'tel', value: s?.guardianPhone, optionalText: true, autocomplete: 'off', validators: [phone()] }),
      });
      const personLayout = (f, extra = []) => [
        ...extra,
        h('div', { class: 'form__row' }, f.firstName.el, f.otherNames.el), f.lastName.el,
        h('div', { class: 'form__row' }, f.gender.el, f.dateOfBirth.el),
        h('div', { class: 'form__row' }, f.guardianName.el, f.guardianPhone.el),
      ];
      const privacyNote = h('p', { class: 'text-sm text-muted' }, 'Record only what the school needs (Data Protection Act, 2012). Use fictional details when testing.');

      async function add() {
        const system = await getSystem({ fresh: true });
        const f = {
          admissionNo: field({ name: 'admissionNo', label: 'Admission number', required: true, hint: 'Also the pupil’s username, e.g. BS-2026-0019. It cannot be changed later.', attrs: { autocapitalize: 'characters' },
            validators: [required('Admission number'), pattern(/^[A-Za-z0-9][A-Za-z0-9/-]{1,39}$/, 'Use letters, digits, "/" or "-" (2–40 characters).')] }),
          classId: field({ name: 'classId', label: 'Class', type: 'select', placeholder: 'Select…', options: await classOptions(), validators: [required('Class')] }),
          ...personFields(null),
        };
        const id = await formDialog({
          title: 'Add pupil', size: 'wide', fields: Object.values(f), submitLabel: 'Add pupil',
          intro: system?.currentYearId ? privacyNote : null,
          layout: () => personLayout(f, [h('div', { class: 'form__row' }, f.admissionNo.el, f.classId.el)]),
          onSubmit: (v) => createStudent(v),
        });
        if (id) { toast.success(`Pupil ${id} added.`); list.reload(); }
      }

      async function edit(s) {
        const f = personFields(s);
        const ok = await formDialog({
          title: `Edit ${fullName(s)}`, size: 'wide', fields: Object.values(f), intro: h('p', { class: 'text-sm text-muted' }, `Admission number ${s.id}. To change the class, use Academics › Enrolments.`),
          layout: () => personLayout(f),
          onSubmit: async (v) => { await updateStudent(ctx.profile, s, v); return true; },
        });
        if (ok) { toast.success('Pupil updated.'); list.reload(); }
      }

      async function login(s) {
        const replacing = Boolean(s.authUid);
        const ok = await confirmThen({
          title: replacing ? `Replace ${fullName(s)}’s login?` : `Create a login for ${fullName(s)}?`,
          message: replacing
            ? 'Use this when the pupil has forgotten their password. A new username and temporary password are created and the old login stops working. Results are kept.'
            : `The pupil will sign in with the username ${s.id} and a temporary password, which they must change at first sign-in.`,
          confirmLabel: replacing ? 'Replace login' : 'Create login',
          run: async () => {
            const creds = replacing ? await reprovisionStudentLogin(ctx.profile, s) : await provisionStudentLogin(ctx.profile, s);
            await showCredentials({ name: fullName(s), ...creds });
          },
        });
        if (ok) list.reload();
      }

      async function changeStatus(s) {
        const status = field({ name: 'status', label: 'Status', type: 'select', value: s.status, options: STUDENT_STATUS });
        const ok = await formDialog({
          title: `Status of ${fullName(s)}`, fields: [status],
          intro: h('p', { class: 'text-sm' }, 'Pupils who are not active cannot sign in: their login is suspended, and restored if they become active again.'),
          onSubmit: async (v) => { if (v.status !== s.status) await setStudentStatus(ctx.profile, s, v.status); return true; },
        });
        if (ok) { toast.success('Status saved.'); list.reload(); }
      }

      function exportCsv() {
        const rows = list.rows;
        download(fileName('students', 'csv'), toCsv(rows, [
          { label: 'Admission number', value: (s) => s.id },
          { label: 'Surname', value: (s) => s.lastName },
          { label: 'First name', value: (s) => s.firstName },
          { label: 'Other names', value: (s) => s.otherNames },
          { label: 'Gender', value: (s) => s.gender },
          { label: 'Date of birth', value: (s) => s.dateOfBirth },
          { label: 'Class', value: (s) => classes.get(s.currentClassId)?.name ?? s.currentClassId },
          { label: 'Status', value: (s) => s.status },
          { label: 'Has login', value: (s) => (s.authUid ? 'yes' : 'no') },
          { label: 'Guardian', value: (s) => s.guardianName },
          { label: 'Guardian phone', value: (s) => s.guardianPhone },
        ]));
      }

      main.append(pageHeader('Students', 'Pupil records, logins and status. Pupils sign in with their admission number.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ teachers (and administrators)
export function teachersRoute(ctx) {
  return {
    title: 'Teachers',
    view: (main) => {
      const list = createListView({
        caption: 'Teachers and administrators',
        load: async () => (await listStaff()).sort((a, b) => a.displayName.localeCompare(b.displayName)),
        searchText: (u) => `${u.displayName} ${u.email} ${u.staffNo ?? ''}`,
        filters: [
          { name: 'role', label: 'Role', options: [{ value: 'teacher', label: 'Teacher' }, { value: 'admin', label: 'Administrator' }], test: (u, v) => u.role === v },
          { name: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }], test: (u, v) => u.status === v },
        ],
        columns: [
          { key: 'displayName', label: 'Name', sortable: true, render: (u) => [h('span', {}, u.displayName, u.id === ctx.profile.id ? ' (you)' : ''), h('span', { class: 'table__secondary' }, u.email)] },
          { key: 'role', label: 'Role', sortable: true, render: (u) => ROLE_LABELS[u.role] ?? u.role },
          { key: 'classes', label: 'Classes', render: (u) => (u.role === 'teacher' ? String(u.assignedClassIds?.length ?? 0) : '—') },
          { key: 'status', label: 'Status', render: (u) => (u.mustChangePassword && u.status === 'active' ? badge('Not yet used', 'warning') : statusBadge(u.status)) },
          { key: 'lastLoginAt', label: 'Last sign-in', sortable: true, sortValue: (u) => u.lastLoginAt?.toMillis?.() ?? 0, render: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (u) => (u.id === ctx.profile.id ? h('span', { class: 'text-sm text-muted' }, 'Use Settings › Profile') : rowActions(
            rowButton('Edit', u.displayName, () => edit(u), { iconName: 'edit' }),
            u.status === 'active' && rowButton('Reset password', u.displayName, () => resetPassword(u), { iconName: 'key' }),
            u.status === 'active' && rowButton('Suspend', u.displayName, () => suspend(u)),
            u.status === 'suspended' && rowButton('Reactivate', u.displayName, () => reactivate(u)))) },
        ],
        actions: [headerButton('Add teacher', 'user-plus', () => add())],
        empty: { iconName: 'users', title: 'No staff found' },
      });

      const staffFields = (u) => ({
        displayName: field({ name: 'displayName', label: 'Full name', value: u?.displayName, required: true, validators: [required('Full name'), maxLength(80, 'Full name')] }),
        staffNo: field({ name: 'staffNo', label: 'Staff number', value: u?.staffNo, optionalText: true, validators: [maxLength(30, 'Staff number')] }),
        phone: field({ name: 'phone', label: 'Phone', type: 'tel', value: u?.phone, optionalText: true, validators: [phone()] }),
      });

      async function add() {
        const f = { ...staffFields(null), email: field({ name: 'email', label: 'Email address', type: 'email', required: true, hint: 'The teacher signs in with this address and can reset their own password.', validators: [required('Email address'), email()] }) };
        const creds = await formDialog({
          title: 'Add teacher', fields: Object.values(f), submitLabel: 'Create login',
          layout: () => [f.displayName.el, f.email.el, h('div', { class: 'form__row' }, f.staffNo.el, f.phone.el)],
          errorMessage: (err) => (err?.code === 'auth/email-already-in-use' ? 'An account with this email already exists. Ask the teacher to request an account instead, then approve it.' : undefined),
          onSubmit: (v) => provisionStaffLogin(ctx.profile, v).then((c) => ({ ...c, name: v.displayName })),
        });
        if (creds) {
          await showCredentials(creds);
          toast.info('Next, assign classes and subjects in Academics › Teacher assignments.');
          list.reload();
        }
      }

      async function edit(u) {
        const f = staffFields(u);
        const ok = await formDialog({
          title: `Edit ${u.displayName}`, fields: Object.values(f),
          onSubmit: async (v) => { await updateStaff(ctx.profile, u, v); return true; },
        });
        if (ok) { toast.success('Profile updated.'); list.reload(); }
      }

      // Free-plan way to help staff who lost or never received their password: Firebase emails them
      // a link to choose a new one. (Setting someone else's password needs a paid server feature.)
      async function resetPassword(u) {
        await confirmThen({
          title: `Send ${u.displayName} a password reset link?`,
          message: `BSEMS emails a link to ${u.email}. They open it and choose a new password. This only helps if that address is a real mailbox they can read.`,
          confirmLabel: 'Send link',
          run: () => sendPasswordResetEmail(auth, u.email),
          success: `Reset link sent to ${u.email}.`,
        });
      }

      async function suspend(u) {
        const reason = field({ name: 'reason', label: 'Reason (shown to them)', type: 'textarea', rows: 3, optionalText: true, validators: [maxLength(300, 'Reason')] });
        const ok = await formDialog({
          title: `Suspend ${u.displayName}?`, fields: [reason], submitLabel: 'Suspend',
          intro: h('p', {}, 'They are signed out of BSEMS data immediately and cannot use the system until reactivated.'),
          onSubmit: async (v) => { await setUserStatus(ctx.profile, u, 'suspended', v.reason); return true; },
        });
        if (ok) { toast.success(`${u.displayName} is suspended.`); list.reload(); }
      }

      async function reactivate(u) {
        if (await confirmThen({ title: `Reactivate ${u.displayName}?`, message: 'They can sign in and use BSEMS again.', confirmLabel: 'Reactivate', run: () => setUserStatus(ctx.profile, u, 'active'), success: `${u.displayName} is active again.` })) list.reload();
      }

      main.append(pageHeader('Teachers', 'Teaching staff and administrators. New requests are handled in Account approvals.'), list.el);
      list.reload();
    },
  };
}

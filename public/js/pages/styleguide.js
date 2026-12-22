// Hidden style guide (/styleguide.html): every shared component with FICTIONAL sample data.
// Used for design review and automated layout/accessibility tests. It performs no database operations.
import { h, icon, render } from '../core/dom.js';
import { required, minLength, email, password } from '../core/validate.js';
import { formatDateTime } from '../core/format.js';
import { mountAppShell } from '../components/app-shell.js';
import { toast } from '../components/toast.js';
import { openDialog, confirmDialog } from '../components/dialog.js';
import { loadingState, emptyState, errorState, alertBox, badge, statusBadge } from '../components/states.js';
import { field, createForm } from '../components/form.js';
import { createDataTable } from '../components/data-table.js';
import { createPagination } from '../components/pagination.js';
import { createToolbar } from '../components/toolbar.js';
import { statCard } from '../components/stat-card.js';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '#/dashboard' },
  { id: 'users', label: 'Users', icon: 'users', children: [
    { label: 'Students', href: '#/users/students' }, { label: 'Teachers', href: '#/users/teachers' },
    { label: 'Account approvals', href: '#/users/approvals', badge: 3 }] },
  { id: 'academics', label: 'Academics', icon: 'academics', children: [
    { label: 'Classes', href: '#/academics/classes' }, { label: 'Subjects', href: '#/academics/subjects' },
    { label: 'Academic years', href: '#/academics/years' }, { label: 'Terms', href: '#/academics/terms' },
    { label: 'Enrolments', href: '#/academics/enrolments' }, { label: 'Teacher assignments', href: '#/academics/assignments' }] },
  { id: 'exams', label: 'Examinations', icon: 'exam', children: [
    { label: 'Manage', href: '#/exams/manage' }, { label: 'Approvals', href: '#/exams/approvals' },
    { label: 'Schedule', href: '#/exams/schedule' }, { label: 'Live monitoring', href: '#/exams/live' }, { label: 'History', href: '#/exams/history' }] },
  { id: 'results', label: 'Results', icon: 'results', children: [
    { label: 'Approvals', href: '#/results/approvals' }, { label: 'Grading schemes', href: '#/results/grading' }, { label: 'Publication', href: '#/results/publication' }] },
  { id: 'reports', label: 'Reports', icon: 'reports', children: [
    { label: 'Student performance', href: '#/reports/students' }, { label: 'Class performance', href: '#/reports/classes' },
    { label: 'Examination reports', href: '#/reports/exams' }, { label: 'Audit logs', href: '#/reports/audit' }] },
  { id: 'settings', label: 'Settings', icon: 'settings', children: [
    { label: 'School information', href: '#/settings/school' }, { label: 'System configuration', href: '#/settings/system' },
    { label: 'Data export and recovery', href: '#/settings/data' }, { label: 'Profile', href: '#/settings/profile' }, { label: 'Password', href: '#/settings/password' }] },
];

const shell = mountAppShell({
  portal: 'admin', portalLabel: 'Administrator', nav: NAV, homeHref: '#/dashboard',
  user: { displayName: 'Adwoa Demo-Admin', role: 'admin' },
  userMenu: [{ label: 'Profile', href: '#/settings/profile', icon: 'user' }, { label: 'Change password', href: '#/settings/password', icon: 'key' }],
  onSignOut: () => toast.info('Sign-out is disabled in the style guide.'),
});
shell.setTitle('Design system');
const syncActive = () => shell.setActive(location.hash || '#/dashboard');
window.addEventListener('hashchange', syncActive);
syncActive();

// ------------------------------------------------------------------ fictional data
const FIRST = ['Ama', 'Kofi', 'Esi', 'Kwame', 'Akua', 'Yaw', 'Efua', 'Kwabena', 'Adjoa', 'Kwaku', 'Afua', 'Kojo', 'Abena', 'Kwesi', 'Yaa'];
const LAST = ['Boateng', 'Agyeman', 'Darko', 'Ofori', 'Appiah', 'Asante', 'Owusu', 'Mensah', 'Addo', 'Quaye', 'Tetteh', 'Ansah'];
const CLASSES = ['Basic 4 A', 'Basic 6 A', 'Basic 9 A'];
const STATUSES = ['active', 'active', 'active', 'pending', 'suspended'];
const STUDENTS = Array.from({ length: 47 }, (_, i) => ({
  id: `BS-2026-${String(i + 1).padStart(4, '0')}`,
  name: `${FIRST[(i * 7) % FIRST.length]} ${LAST[(i * 5) % LAST.length]}`,
  className: CLASSES[i % 3],
  status: STATUSES[i % 5],
  score: 35 + ((i * 37) % 64),
  updated: new Date(Date.UTC(2026, 10, 1 + (i % 28), 8 + (i % 9), (i * 13) % 60)),
}));

// ------------------------------------------------------------------ sections
const section = (id, title, ...content) => h('section', { class: 'section', 'aria-labelledby': `sg-${id}` },
  h('h2', { class: 'section__title', id: `sg-${id}` }, title), ...content);
const panel = (title, ...content) => h('div', { class: 'panel' },
  title && h('div', { class: 'panel__header' }, h('h3', { class: 'panel__title' }, title)), h('div', { class: 'panel__body' }, ...content));

function header() {
  const portalToggle = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: (e) => {
    const student = document.documentElement.dataset.portal !== 'student';
    document.documentElement.dataset.portal = student ? 'student' : 'admin';
    e.currentTarget.setAttribute('aria-pressed', String(student));
    toast.info(student ? 'Showing the student portal sizing (larger text and touch targets).' : 'Showing the staff portal sizing.');
  } }, icon('user'), 'Student sizing');
  return h('div', { class: 'page-header' },
    h('div', { class: 'page-header__text' },
      h('ol', { class: 'breadcrumb', 'aria-label': 'Breadcrumb' }, h('li', {}, h('a', { href: '#/dashboard' }, 'Home')), h('li', { 'aria-current': 'page' }, 'Design system')),
      h('h1', {}, 'Design system'),
      h('p', { class: 'page-header__desc' }, 'Shared components for the administrator, teacher and student portals. All data on this page is fictional.')),
    h('div', { class: 'page-header__actions' }, portalToggle,
      h('button', { type: 'button', class: 'btn btn--primary', onclick: () => toast.success('Primary action triggered.') }, icon('plus'), 'New examination')));
}

function stats() {
  return section('stats', 'Statistics',
    h('div', { class: 'grid grid--stats' },
      statCard({ label: 'Students', value: 412, iconName: 'users', meta: 'Across 9 classes' }),
      statCard({ label: 'Teachers', value: 18, iconName: 'user', meta: '2 awaiting approval' }),
      statCard({ label: 'Active examinations', value: 3, iconName: 'exam', meta: 'Live now' }),
      statCard({ label: 'Pending approvals', value: 5, iconName: 'user-check', meta: 'Accounts and results', href: '#/users/approvals' })));
}

function colours() {
  const swatches = [
    ['Primary', '--c-primary', '#013328'], ['On primary', '--c-on-primary', '#FFFFFF'], ['Primary subtle', '--c-primary-subtle', '#E7F0ED'],
    ['Text', '--c-text', '#15201C'], ['Muted text', '--c-text-muted', '#4B5955'], ['Border', '--c-border', '#D5DCD9'],
    ['Success', '--c-success', '#17653A'], ['Warning', '--c-warning', '#7C5200'], ['Error', '--c-error', '#B0241D'], ['Info', '--c-info', '#1D5487'],
  ];
  return section('colours', 'Colour',
    h('ul', { class: 'grid', style: { listStyle: 'none', padding: '0', margin: '0' } }, swatches.map(([name, token, hex]) =>
      h('li', { class: 'panel', style: { display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem' } },
        h('span', { 'aria-hidden': 'true', style: { width: '2.5rem', height: '2.5rem', borderRadius: '4px', border: '1px solid var(--c-border)', background: `var(${token})`, flex: 'none' } }),
        h('span', {}, h('strong', { style: { display: 'block' } }, name), h('code', { class: 'text-sm text-muted' }, `${hex} · ${token}`))))));
}

function typography() {
  return section('type', 'Typography',
    panel(null,
      h('div', { class: 'stack' },
        h('p', { class: 'text-muted text-sm' }, 'Inter, with Arial as the fallback. Ghanaian-language letters are supported: Ɛ ɛ Ɔ ɔ Ŋ ŋ.'),
        h('h1', {}, 'Heading 1 — Basic 6 Mathematics'), h('h2', {}, 'Heading 2 — Term 1 results'), h('h3', {}, 'Heading 3 — Question 4 of 20'),
        h('p', {}, 'Body text: answers are saved automatically while you work. If your connection drops, keep going — your work is kept on this device and sent when you are back online.'),
        h('p', { class: 'text-muted text-sm' }, 'Small muted text for hints and metadata. Keyboard shortcut: ', h('kbd', {}, 'Esc'), ' closes dialogs.'))));
}

function buttons() {
  const busy = h('button', { type: 'button', class: 'btn btn--primary', onclick: (e) => {
    const b = e.currentTarget; b.setAttribute('aria-busy', 'true'); b.disabled = true;
    setTimeout(() => { b.removeAttribute('aria-busy'); b.disabled = false; toast.success('Saved.'); }, 1200);
  } }, 'Save (shows busy)');
  return section('buttons', 'Buttons and badges',
    panel(null, h('div', { class: 'stack' },
      h('div', { class: 'cluster' },
        h('button', { type: 'button', class: 'btn btn--primary' }, icon('check'), 'Primary'),
        h('button', { type: 'button', class: 'btn' }, 'Secondary'),
        h('button', { type: 'button', class: 'btn btn--ghost' }, 'Ghost'),
        h('button', { type: 'button', class: 'btn btn--danger' }, icon('trash'), 'Delete'),
        h('button', { type: 'button', class: 'btn', disabled: true }, 'Disabled'),
        busy),
      h('div', { class: 'cluster' },
        h('button', { type: 'button', class: 'btn btn--sm' }, 'Small'),
        h('button', { type: 'button', class: 'btn btn--lg btn--primary' }, 'Large'),
        h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Edit' }, icon('edit')),
        h('button', { type: 'button', class: 'btn btn--icon btn--ghost', 'aria-label': 'More actions' }, icon('more'))),
      h('div', { class: 'cluster' }, ['active', 'pending', 'scheduled', 'in_progress', 'submitted', 'published', 'draft', 'suspended', 'timed_out'].map((s) => statusBadge(s)), badge('Basic 6 A', 'primary')))));
}

function alerts() {
  return section('alerts', 'Messages',
    h('div', { class: 'stack' },
      alertBox({ type: 'info', title: 'Exam window', message: 'Basic 6 Mathematics opens at 09:00 and closes at 11:00.' }),
      alertBox({ type: 'success', title: 'Submitted', message: 'Your answers were received at 10:42.' }),
      alertBox({ type: 'warning', title: 'Connection lost', message: 'Your answers are kept on this device and will be sent when you are back online.' }),
      alertBox({ type: 'error', title: 'Could not save', message: 'The exam deadline has passed. Your last saved answers will be marked.' })));
}

function formSection() {
  const name = field({ name: 'name', label: 'Class name', required: true, hint: 'For example, Basic 6 A.', validators: [required('Class name'), minLength(3, 'Class name')] });
  const level = field({ name: 'level', label: 'Level', type: 'select', required: true, placeholder: 'Select a level', options: Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: `Basic ${i + 1}` })), validators: [required('Level')] });
  const mail = field({ name: 'email', label: 'Class teacher email', type: 'email', autocomplete: 'off', optionalText: true, validators: [email()] });
  const pass = field({ name: 'password', label: 'Temporary password', type: 'password', autocomplete: 'new-password', hint: 'At least 8 characters with a letter and a number.', validators: [password()] });
  const notes = field({ name: 'notes', label: 'Notes', type: 'textarea', rows: 3, optionalText: true });
  const active = field({ name: 'active', label: 'Class is active this year', type: 'checkbox', value: true });
  const { form } = createForm({
    fields: [name, level, mail, pass, notes, active],
    submitLabel: 'Save class',
    cancel: h('button', { type: 'reset', class: 'btn' }, 'Reset'),
    layout: (f) => [h('div', { class: 'form__row' }, f[0].el, f[1].el), h('div', { class: 'form__row' }, f[2].el, f[3].el), f[4].el, f[5].el],
    onSubmit: async (values) => {
      await new Promise((r) => setTimeout(r, 600));
      toast.success(`“${values.name}” would be saved (style guide only).`, 'Class saved');
    },
  });
  return section('forms', 'Forms and validation', panel('Create class', form));
}

function tableSection() {
  let view = STUDENTS;
  let page = 0;
  let size = 10;
  const table = createDataTable({
    caption: 'Students (fictional)',
    rowKey: (r) => r.id,
    empty: { iconName: 'search', title: 'No students match your search', text: 'Try a different name, or clear the filters.' },
    columns: [
      { key: 'name', label: 'Student', sortable: true, render: (r) => [h('span', {}, r.name), h('span', { class: 'table__secondary' }, r.id)] },
      { key: 'className', label: 'Class', sortable: true },
      { key: 'status', label: 'Status', sortable: true, render: (r) => statusBadge(r.status) },
      { key: 'score', label: 'Average', sortable: true, align: 'num', render: (r) => `${r.score}%` },
      { key: 'updated', label: 'Last activity', sortable: true, sortValue: (r) => r.updated.getTime(), render: (r) => formatDateTime(r.updated) },
      { key: 'actions', label: 'Actions', align: 'actions', render: (r) => h('div', { class: 'cluster', style: { justifyContent: 'flex-end', flexWrap: 'nowrap' } },
        h('button', { type: 'button', class: 'btn btn--sm btn--ghost btn--icon', 'aria-label': `View ${r.name}`, onclick: () => viewStudent(r) }, icon('eye')),
        h('button', { type: 'button', class: 'btn btn--sm btn--ghost btn--icon', 'aria-label': `Suspend ${r.name}`, onclick: () => suspendStudent(r) }, icon('lock'))) },
    ],
  });
  const pager = createPagination({
    pageSize: size,
    onPrev: () => { page -= 1; show(); },
    onNext: () => { page += 1; show(); },
    onPageSize: (n) => { size = n; page = 0; show(); },
  });
  function show() {
    const from = page * size;
    const slice = view.slice(from, from + size);
    table.setRows(slice);
    pager.update({ from: slice.length ? from + 1 : 0, to: from + slice.length, total: view.length, hasPrev: page > 0, hasNext: from + size < view.length });
  }
  const toolbar = createToolbar({
    searchLabel: 'Search students', searchPlaceholder: 'Name or admission number',
    filters: [
      { name: 'className', label: 'Class', options: CLASSES.map((c) => ({ value: c, label: c })) },
      { name: 'status', label: 'Status', options: ['active', 'pending', 'suspended'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })) },
    ],
    actions: [h('button', { type: 'button', class: 'btn btn--primary', onclick: () => toast.info('Add student opens a form in the admin portal.') }, icon('plus'), 'Add student')],
    onChange: (s) => {
      const q = s.search.toLowerCase();
      view = STUDENTS.filter((r) => (!q || r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q))
        && (!s.className || r.className === s.className) && (!s.status || r.status === s.status));
      page = 0;
      show();
    },
  });
  const demo = h('div', { class: 'cluster mt-2' },
    h('button', { type: 'button', class: 'btn btn--sm', onclick: () => { table.setLoading(); setTimeout(show, 1200); } }, 'Show loading'),
    h('button', { type: 'button', class: 'btn btn--sm', onclick: () => table.setError(() => show()) }, 'Show error'));
  show();
  return section('table', 'Tables, search, filters and pagination',
    h('div', { class: 'panel' }, h('div', { class: 'panel__header' }, h('h3', { class: 'panel__title' }, 'Students'), statusBadge('active', `${STUDENTS.length} records`)),
      toolbar.el, table.el, pager.el), demo);
}

function viewStudent(r) {
  openDialog({
    title: r.name,
    content: h('dl', { class: 'details' },
      h('dt', {}, 'Admission number'), h('dd', {}, r.id), h('dt', {}, 'Class'), h('dd', {}, r.className),
      h('dt', {}, 'Status'), h('dd', {}, statusBadge(r.status)), h('dt', {}, 'Average score'), h('dd', {}, `${r.score}%`)),
    actions: [{ label: 'Close', value: null, autofocus: true }],
  });
}

async function suspendStudent(r) {
  const ok = await confirmDialog({
    title: 'Suspend this account?', danger: true, confirmLabel: 'Suspend account',
    message: `${r.name} will not be able to sign in or take examinations until the account is reactivated.`,
  });
  if (ok) toast.success(`${r.name}’s account would be suspended (style guide only).`);
  else toast.info('No changes were made.');
}

function statesSection() {
  return section('states', 'Loading, empty and error states',
    h('div', { class: 'grid grid--2' },
      h('div', { class: 'panel' }, loadingState('Loading examinations…')),
      h('div', { class: 'panel' }, emptyState({ iconName: 'exam', title: 'No examinations yet', text: 'Examinations you create will appear here.', action: h('button', { type: 'button', class: 'btn btn--primary' }, icon('plus'), 'Create examination') })),
      h('div', { class: 'panel' }, errorState({ onRetry: () => toast.info('Retrying…') }))));
}

function overlaysSection() {
  const wideDialog = () => openDialog({
    title: 'Examination instructions', size: 'wide',
    content: h('div', { class: 'stack' }, h('p', {}, 'Read each question carefully. You may move between questions and flag any you want to review before submitting.'),
      alertBox({ type: 'info', message: 'Time allowed: 30 minutes. The timer keeps running if you close this page.' })),
    actions: [{ label: 'Back', value: false }, { label: 'Start examination', value: true, variant: 'primary', autofocus: true }],
  }).then((v) => v && toast.success('The examination would start now.'));
  return section('overlays', 'Dialogs and notifications',
    panel(null, h('div', { class: 'stack' },
      h('div', { class: 'cluster' },
        h('button', { type: 'button', class: 'btn', onclick: wideDialog }, 'Open dialog'),
        h('button', { type: 'button', class: 'btn btn--danger', onclick: () => suspendStudent(STUDENTS[0]) }, 'Confirm a destructive action')),
      h('div', { class: 'cluster' },
        h('button', { type: 'button', class: 'btn', onclick: () => toast.success('Results published for Basic 6 A.', 'Published') }, 'Success toast'),
        h('button', { type: 'button', class: 'btn', onclick: () => toast.info('Autosave is on.') }, 'Info toast'),
        h('button', { type: 'button', class: 'btn', onclick: () => toast.warning('You are offline. Answers are kept on this device.', 'Offline') }, 'Warning toast'),
        h('button', { type: 'button', class: 'btn', onclick: () => toast.error('The account could not be approved. Try again.', 'Not saved') }, 'Error toast')))));
}

async function iconsSection() {
  const grid = h('ul', { class: 'grid', style: { listStyle: 'none', padding: '0', margin: '0', gridTemplateColumns: 'repeat(auto-fill, minmax(8rem, 1fr))' } });
  const el = section('icons', 'Icons', panel(null, grid));
  try {
    const text = await (await fetch('/assets/icons/sprite.svg')).text();
    const names = [...text.matchAll(/<symbol id="([a-z-]+)"/g)].map((m) => m[1]);
    render(grid, names.map((n) => h('li', { class: 'cluster text-sm' }, icon(n, { size: 'lg' }), h('code', {}, n))));
  } catch {
    render(grid, errorState({ text: 'The icon set could not be loaded.' }));
  }
  return el;
}

render(shell.main, header(), stats(), colours(), typography(), buttons(), alerts(), formSection(), tableSection(), statesSection(), overlaysSection(), await iconsSection());

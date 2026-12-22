// Teacher dashboard (with class announcements) and Academics › My classes, My subjects, Students.
import { h, render, icon } from '../../../core/dom.js';
import { required, maxLength } from '../../../core/validate.js';
import { formatDateTime, formatDate, plural } from '../../../core/format.js';
import { toCsv, download, fileName } from '../../../core/csv.js';
import { field } from '../../../components/form.js';
import { formDialog } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { createDataTable } from '../../../components/data-table.js';
import { emptyState, errorState, loadingState, badge } from '../../../components/states.js';
import { statCard } from '../../../components/stat-card.js';
import { toast } from '../../../components/toast.js';
import { fullName, sortName } from '../../../services/people.js';
import { windowState } from '../../../services/exams.js';
import { listMyExams, listPupils, listQuestions } from '../../../services/teacher.js';
import { announcementsFor, postClassAnnouncement, deleteOwnAnnouncement } from '../../../services/announcements.js';
import { pageHeader } from '../../portal.js';
import { confirmThen } from '../../admin/lib.js';
import { teacherScope } from '../scope.js';
import { examBadge } from './exams.js';

const panel = (title, body, action = null) => h('section', { class: 'panel' },
  h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, title), action), h('div', { class: 'panel__body' }, body));

// ------------------------------------------------------------------ dashboard

export function teacherDashboardRoute(ctx) {
  return {
    title: 'Dashboard',
    view: async (main) => {
      main.append(pageHeader('Dashboard', `Welcome, ${ctx.profile.displayName}.`), loadingState());
      let S, exams, pupils, questions, notes;
      try {
        S = await teacherScope(ctx);
        const classIds = S.myClasses.map((c) => c.id);
        [exams, pupils, questions, notes] = await Promise.all([
          listMyExams(ctx.profile.id), classIds.length ? listPupils(classIds) : [], listQuestions(ctx.profile), announcementsFor(ctx.profile, ctx.profile.assignedClassIds ?? []),
        ]);
      } catch (err) {
        console.error(err);
        render(main, pageHeader('Dashboard'), errorState({ onRetry: () => { render(main); teacherDashboardRoute(ctx).view(main); } }));
        return;
      }
      const activePupils = pupils.filter((p) => p.status === 'active');
      const upcoming = exams.filter((e) => ['open', 'upcoming'].includes(windowState(e))).sort((a, b) => a.startsAt.toMillis() - b.startsAt.toMillis());
      const attention = exams.filter((e) => e.status === 'rejected' || e.status === 'draft' || windowState(e) === 'ended' || e.resultStatus === 'returned');
      const waiting = exams.filter((e) => e.status === 'submitted' || e.status === 'approved');
      const reason = (e) => (e.status === 'rejected' ? 'Returned: revise and resubmit' : e.status === 'draft' ? 'Draft: not yet submitted'
        : e.resultStatus === 'returned' ? 'Results returned by the administrator' : 'Ended: waiting to be closed');
      const notesBox = h('div');

      function drawNotes() {
        render(notesBox, notes.length
          ? h('ul', { class: 'feed' }, notes.slice(0, 8).map((n) => h('li', {},
            h('strong', {}, n.title), h('span', { class: 'pre-line' }, n.body),
            h('span', { class: 'feed__meta' }, `${n.audienceType === 'class' ? `To ${S.className(n.audienceValue)}` : n.audienceType === 'all' ? 'To everyone' : 'To all teachers'} · ${formatDateTime(n.createdAt)}`,
              n.createdBy === ctx.profile.id ? h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Delete announcement ${n.title}`, onclick: () => remove(n) }, 'Delete') : null))))
          : emptyState({ iconName: 'bell', title: 'No announcements', text: 'Messages from the school and your own class announcements appear here.' }));
      }
      async function post() {
        const f = {
          classId: field({ name: 'classId', label: 'Class', type: 'select', required: true, value: S.myClasses[0]?.id, options: S.myClasses.map((c) => ({ value: c.id, label: c.name })) }),
          title: field({ name: 'title', label: 'Title', required: true, validators: [required('Title'), maxLength(120, 'Title')] }),
          body: field({ name: 'body', label: 'Message', type: 'textarea', rows: 4, required: true, validators: [required('Message'), maxLength(2000, 'Message')] }),
          expiresOn: field({ name: 'expiresOn', label: 'Show until', type: 'date', optionalText: true }),
        };
        const ok = await formDialog({ title: 'Announcement to my class', fields: Object.values(f), submitLabel: 'Post announcement',
          onSubmit: async (v) => { await postClassAnnouncement(ctx.profile, v); return true; } });
        if (ok) { toast.success('Announcement posted.'); notes = await announcementsFor(ctx.profile, ctx.profile.assignedClassIds ?? []); drawNotes(); }
      }
      async function remove(n) {
        if (await confirmThen({ title: `Delete “${n.title}”?`, message: 'Pupils will no longer see it.', confirmLabel: 'Delete announcement', danger: true,
          run: () => deleteOwnAnnouncement(n.id), success: 'Announcement deleted.' })) { notes = notes.filter((x) => x.id !== n.id); drawNotes(); }
      }
      drawNotes();

      render(main,
        pageHeader('Dashboard', `Welcome, ${ctx.profile.displayName}.${S.term ? ` ${S.term.name}, ${S.yearLabel(S.system.currentYearId)}.` : ''}`,
          [h('a', { class: 'btn btn--primary', href: '#/exams/new' }, icon('plus', { size: 'sm' }), 'Create examination')]),
        h('div', { class: 'grid grid--stats mb-4' },
          statCard({ label: 'My classes', value: S.myClasses.length, iconName: 'class', href: '#/academics/classes' }),
          statCard({ label: 'Pupils', value: activePupils.length, iconName: 'users', href: '#/academics/students' }),
          statCard({ label: 'Ready questions', value: questions.filter((q) => q.status === 'ready').length, iconName: 'question', href: '#/exams/questions' }),
          statCard({ label: 'Awaiting approval', value: waiting.length, iconName: 'clock', href: '#/exams/requests' })),
        !S.assignments.length ? h('div', { class: 'mb-4' }, emptyState({ iconName: 'class', title: 'No classes assigned yet', text: 'An administrator assigns your classes and subjects for the current year.' })) : null,
        h('div', { class: 'grid grid--2 mb-4' },
          panel('Coming up', upcoming.length
            ? h('ul', { class: 'todo-list' }, upcoming.map((e) => h('li', {},
              h('span', {}, `${e.title} · ${S.className(e.classId)}`, h('span', { class: 'feed__meta' }, ` ${windowState(e) === 'open' ? `open now, closes ${formatDateTime(e.endsAt)}` : formatDateTime(e.startsAt)}`)),
              windowState(e) === 'open'
                ? h('a', { href: `#/exams/monitor/${encodeURIComponent(e.id)}`, 'aria-label': `Monitor ${e.title}` }, 'Monitor')
                : h('a', { href: `#/exams/preview/${encodeURIComponent(e.id)}`, 'aria-label': `Preview ${e.title}` }, 'Preview'))))
            : emptyState({ iconName: 'calendar', title: 'Nothing scheduled', text: 'Approved and scheduled examinations appear here.' })),
          panel('Needs your attention', attention.length
            ? h('ul', { class: 'todo-list' }, attention.map((e) => h('li', {},
              h('span', {}, e.title, h('span', { class: 'feed__meta' }, ` ${reason(e)}`)),
              ['draft', 'rejected'].includes(e.status) ? h('a', { href: `#/exams/edit/${encodeURIComponent(e.id)}`, 'aria-label': `Open ${e.title}` }, 'Open') : examBadge(e))))
            : emptyState({ iconName: 'check-circle', title: 'All up to date' }))),
        panel('Announcements', notesBox, S.myClasses.length ? h('button', { type: 'button', class: 'btn btn--sm', onclick: post }, icon('plus', { size: 'sm' }), 'Post to my class') : null));
    },
  };
}

// ------------------------------------------------------------------ academics

export function myClassesRoute(ctx) {
  return {
    title: 'My classes',
    view: async (main) => {
      main.append(loadingState());
      const S = await teacherScope(ctx);
      const pupils = S.myClasses.length ? await listPupils(S.myClasses.map((c) => c.id)) : [];
      const table = createDataTable({
        caption: 'My classes', rowKey: (c) => c.id,
        columns: [
          { key: 'name', label: 'Class', render: (c) => [h('span', {}, c.name), c.classTeacherUid === ctx.profile.id ? h('span', { class: 'table__secondary' }, 'You are the class teacher') : null] },
          { key: 'subjects', label: 'You teach', render: (c) => S.assignments.filter((a) => a.classId === c.id).map((a) => S.subjectName(a.subjectId)).join(', ') },
          { key: 'pupils', label: 'Pupils', align: 'num', render: (c) => String(pupils.filter((p) => p.currentClassId === c.id && p.status === 'active').length) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (c) => h('a', { class: 'btn btn--sm', href: `#/academics/students/${encodeURIComponent(c.id)}`, 'aria-label': `Pupils of ${c.name}` }, 'Pupils') },
        ],
        empty: { iconName: 'class', title: 'No classes assigned', text: 'An administrator assigns your classes for the current year.' },
      });
      table.setRows(S.myClasses);
      render(main, pageHeader('My classes', `Classes you teach in ${S.yearLabel(S.system?.currentYearId) ?? 'the current year'}.`), h('section', { class: 'panel' }, table.el));
    },
  };
}

export function mySubjectsRoute(ctx) {
  return {
    title: 'My subjects',
    view: async (main) => {
      main.append(loadingState());
      const [S, questions] = await Promise.all([teacherScope(ctx), listQuestions(ctx.profile)]);
      const table = createDataTable({
        caption: 'My subjects', rowKey: (s) => s.id,
        columns: [
          { key: 'name', label: 'Subject', render: (s) => [h('span', {}, s.name), h('span', { class: 'table__secondary' }, s.code)] },
          { key: 'classes', label: 'Classes', render: (s) => S.assignments.filter((a) => a.subjectId === s.id).map((a) => S.className(a.classId)).join(', ') },
          { key: 'mine', label: 'My questions', align: 'num', render: (s) => String(questions.filter((q) => q.subjectId === s.id && q.ownerUid === ctx.profile.id).length) },
          { key: 'shared', label: 'Shared questions', align: 'num', render: (s) => String(questions.filter((q) => q.subjectId === s.id && q.ownerUid !== ctx.profile.id).length) },
        ],
        empty: { iconName: 'book', title: 'No subjects assigned' },
      });
      table.setRows(S.mySubjects);
      render(main, pageHeader('My subjects', 'Subjects you teach this year and the questions available for them.'), h('section', { class: 'panel' }, table.el));
    },
  };
}

export function studentsRoute(ctx) {
  return {
    title: 'Students',
    nav: '#/academics/students',
    view: async (main, params = {}) => {
      const S = await teacherScope(ctx);
      const list = createListView({
        caption: 'Pupils in my classes',
        load: async () => (S.myClasses.length ? listPupils(S.myClasses.map((c) => c.id)) : []).then((xs) => xs.sort((a, b) => sortName(a).localeCompare(sortName(b)))),
        searchText: (p) => `${fullName(p)} ${p.id}`,
        searchLabel: 'Search by name or admission number',
        filters: [
          { name: 'classId', label: 'Class', options: S.myClasses.map((c) => ({ value: c.id, label: c.name })), test: (p, v) => p.currentClassId === v },
          { name: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'transferred', label: 'Transferred' }, { value: 'graduated', label: 'Graduated' }], test: (p, v) => p.status === v },
        ],
        columns: [
          { key: 'name', label: 'Pupil', render: (p) => [h('span', {}, fullName(p)), h('span', { class: 'table__secondary' }, p.id)] },
          { key: 'class', label: 'Class', render: (p) => S.className(p.currentClassId) },
          { key: 'gender', label: 'Gender', render: (p) => ({ M: 'Male', F: 'Female' }[p.gender] ?? '—') },
          { key: 'dob', label: 'Date of birth', render: (p) => (p.dateOfBirth ? formatDate(`${p.dateOfBirth}T12:00:00Z`) : '—') },
          { key: 'guardian', label: 'Guardian', render: (p) => (p.guardianName ? [h('span', {}, p.guardianName), h('span', { class: 'table__secondary' }, p.guardianPhone ?? '')] : '—') },
          { key: 'status', label: 'Status', render: (p) => (p.status === 'active' ? badge('Active', 'success') : badge(p.status)) },
        ],
        actions: [h('button', { type: 'button', class: 'btn', onclick: () => download(fileName('my pupils', 'csv'), toCsv(list.rows, [
          { label: 'Admission number', value: (p) => p.id }, { label: 'Pupil', value: fullName }, { label: 'Class', value: (p) => S.className(p.currentClassId) },
          { label: 'Gender', value: (p) => p.gender }, { label: 'Status', value: (p) => p.status }])) }, 'Download class list (CSV)')],
        empty: { iconName: 'users', title: 'No pupils', text: 'Pupils of the classes you teach appear here.' },
      });
      main.append(pageHeader('Students', `Records of pupils in ${plural(S.myClasses.length, 'class', 'classes')} you teach. Only an administrator can change them.`), list.el);
      await list.reload();
      if (params.classId) {
        const sel = list.el.querySelector('.toolbar select');
        if (sel) { sel.value = params.classId; sel.dispatchEvent(new Event('change')); }
      }
    },
  };
}

// Examinations › Manage, Approvals, Schedule, Live monitoring, History, and the exam detail page.
import { h, render } from '../../../core/dom.js';
import { required, maxLength } from '../../../core/validate.js';
import { formatDateTime, formatDuration, toAccraInput, fromAccraInput, plural } from '../../../core/format.js';
import { field } from '../../../components/form.js';
import { formDialog } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { createDataTable } from '../../../components/data-table.js';
import { badge, statusBadge, loadingState, errorState, emptyState, alertBox } from '../../../components/states.js';
import { statCard } from '../../../components/stat-card.js';
import { toast } from '../../../components/toast.js';
import { getAll } from '../../../services/reference.js';
import { listStaff, listStudents, fullName } from '../../../services/people.js';
import {
  EXAM_STATUS, RESULT_STATUS, EXAM_TYPES, windowState, listExams, getExam, getPaperAndKey, getMedia,
  approveExam, scheduleExam, unscheduleExam, rejectExam, closeExam, archiveExam, deleteExam,
  watchAttempts, timeOutAttempt, attemptDeadline,
} from '../../../services/exams.js';
import { pageHeader } from '../../portal.js';
import { rowActions, headerButton, confirmThen } from '../lib.js';

const GRACE_MS = 60_000;

/** Classes, subjects, terms and staff by id (for labels). */
export async function lookups() {
  const [classes, subjects, terms, staff, years] = await Promise.all([getAll('classes'), getAll('subjects'), getAll('terms'), listStaff(), getAll('academicYears')]);
  const m = (xs) => new Map(xs.map((x) => [x.id, x]));
  const yearLabels = new Map(years.map((y) => [y.id, y.label]));
  return { classes: m(classes), subjects: m(subjects), terms: m(terms), staff: m(staff), termLabel: (t) => `${t.name} (${yearLabels.get(t.yearId) ?? t.yearId})` };
}

const STATUS_TONE = { submitted: 'pending', approved: 'approved', scheduled: 'scheduled', rejected: 'returned', closed: 'closed', archived: 'archived', draft: 'draft' };

export function examStatusBadge(exam) {
  const state = windowState(exam);
  if (state === 'open') return badge('Open now', 'primary');
  if (state === 'ended') return badge('Ended — not closed', 'warning');
  return statusBadge(STATUS_TONE[exam.status] ?? exam.status, EXAM_STATUS[exam.status]);
}

export const resultBadge = (exam) => statusBadge({ none: 'draft', marking: 'marking', submitted: 'pending', returned: 'returned', approved: 'approved', published: 'published' }[exam.resultStatus], RESULT_STATUS[exam.resultStatus]);

const windowText = (e) => (e.startsAt ? `${formatDateTime(e.startsAt)} – ${formatDateTime(e.endsAt)}` : '—');
const openLink = (e) => h('a', { class: 'btn btn--sm', href: `#/exams/view/${encodeURIComponent(e.id)}`, 'aria-label': `Open ${e.title}` }, 'Open');

/** Shared list page for exams filtered by `pick`. */
function examList({ caption, pick, sort, empty, extraColumns = [], L }) {
  const statusOptions = Object.entries(EXAM_STATUS).map(([value, label]) => ({ value, label }));
  return createListView({
    caption,
    load: async () => {
      Object.assign(L, await lookups());
      return (await listExams()).filter(pick).sort(sort);
    },
    searchText: (e) => `${e.title} ${L.staff.get(e.ownerUid)?.displayName ?? ''} ${L.classes.get(e.classId)?.name ?? ''} ${L.subjects.get(e.subjectId)?.name ?? ''}`,
    filters: [
      { name: 'status', label: 'Status', options: statusOptions, test: (e, v) => e.status === v },
      { name: 'type', label: 'Type', options: Object.entries(EXAM_TYPES).map(([value, label]) => ({ value, label })), test: (e, v) => e.type === v },
    ],
    columns: [
      { key: 'title', label: 'Examination', sortable: true, render: (e) => [h('span', {}, e.title), h('span', { class: 'table__secondary' }, `${L.staff.get(e.ownerUid)?.displayName ?? 'Unknown teacher'} · ${EXAM_TYPES[e.type] ?? e.type}`)] },
      { key: 'class', label: 'Class and subject', render: (e) => `${L.classes.get(e.classId)?.name ?? e.classId} · ${L.subjects.get(e.subjectId)?.name ?? e.subjectId}` },
      { key: 'status', label: 'Status', render: examStatusBadge },
      { key: 'startsAt', label: 'Window', sortable: true, sortValue: (e) => e.startsAt?.toMillis?.() ?? 0, render: windowText },
      ...extraColumns,
      { key: 'actions', label: 'Actions', align: 'actions', render: (e) => rowActions(openLink(e)) },
    ],
    empty,
  });
}

const byStart = (a, b) => (a.startsAt?.toMillis?.() ?? Infinity) - (b.startsAt?.toMillis?.() ?? Infinity);
const byUpdated = (a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0);

export function manageRoute() {
  return {
    title: 'Manage examinations',
    view: (main) => {
      const L = {};
      const list = examList({ caption: 'All examinations', pick: () => true, sort: byUpdated, L,
        extraColumns: [{ key: 'resultStatus', label: 'Results', render: resultBadge }],
        empty: { iconName: 'exam', title: 'No examinations yet', text: 'Teachers create examinations in their portal and submit them for approval.' } });
      main.append(pageHeader('Manage examinations', 'Every examination in the school, whatever its stage.'), list.el);
      list.reload();
    },
  };
}

export function approvalsRoute() {
  return {
    title: 'Examination approvals',
    view: (main) => {
      const L = {};
      const list = examList({ caption: 'Examinations awaiting approval', pick: (e) => e.status === 'submitted', sort: byUpdated, L,
        extraColumns: [{ key: 'proposed', label: 'Proposed time', render: (e) => (e.proposedStartsAt ? formatDateTime(e.proposedStartsAt) : 'Not given') }],
        empty: { iconName: 'check-circle', title: 'Nothing to approve', text: 'Examinations submitted by teachers appear here.' } });
      main.append(pageHeader('Examination approvals', 'Check each paper before it is scheduled. Return it to the teacher with a note if it needs changes.'), list.el);
      list.reload();
    },
  };
}

export function scheduleRoute() {
  return {
    title: 'Examination schedule',
    view: (main) => {
      const L = {};
      const list = examList({ caption: 'Approved and scheduled examinations', pick: (e) => e.status === 'approved' || (e.status === 'scheduled' && windowState(e) !== 'ended'), sort: byStart, L,
        empty: { iconName: 'calendar', title: 'Nothing scheduled', text: 'Approved examinations appear here until they have taken place.' } });
      main.append(pageHeader('Examination schedule', 'Upcoming examinations in time order. All times are Ghana time (GMT).'), list.el);
      list.reload();
    },
  };
}

export function historyRoute() {
  return {
    title: 'Examination history',
    view: (main) => {
      const L = {};
      const list = examList({ caption: 'Closed and archived examinations', pick: (e) => ['closed', 'archived'].includes(e.status), sort: (a, b) => byStart(b, a), L,
        extraColumns: [{ key: 'resultStatus', label: 'Results', render: resultBadge }],
        empty: { iconName: 'clock', title: 'No past examinations yet' } });
      main.append(pageHeader('Examination history', 'Examinations that have taken place.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ detail page

function defaultWindow(exam) {
  if (exam.startsAt) return [exam.startsAt.toDate(), exam.endsAt.toDate()];
  if (exam.proposedStartsAt && exam.proposedStartsAt.toMillis() > Date.now()) {
    const s = exam.proposedStartsAt.toDate();
    const e = exam.proposedEndsAt?.toDate() ?? new Date(s.getTime() + (exam.durationMinutes + 30) * 60_000);
    return [s, e];
  }
  const s = new Date(); s.setUTCDate(s.getUTCDate() + 1); s.setUTCHours(8, 0, 0, 0);
  return [s, new Date(s.getTime() + (exam.durationMinutes + 30) * 60_000)];
}

async function scheduleDialog(ctx, exam) {
  const [s, e] = defaultWindow(exam);
  const f = {
    startsAt: field({ name: 'startsAt', label: 'Opens', type: 'datetime-local', value: toAccraInput(s), required: true, hint: 'Ghana time (GMT)', validators: [required('Opening time')] }),
    endsAt: field({ name: 'endsAt', label: 'Closes', type: 'datetime-local', value: toAccraInput(e), required: true, hint: `Pupils must start before this. Allow at least ${exam.durationMinutes} minutes.`, validators: [required('Closing time')] }),
  };
  return formDialog({
    title: `${exam.status === 'scheduled' ? 'Reschedule' : 'Schedule'} ${exam.title}`, fields: Object.values(f), submitLabel: exam.status === 'scheduled' ? 'Save new time' : 'Schedule',
    intro: h('p', { class: 'text-sm' }, `Duration: ${exam.durationMinutes} minutes. Each pupil’s time starts when they begin, and ends early if the window closes first.`),
    layout: () => [h('div', { class: 'form__row' }, f.startsAt.el, f.endsAt.el)],
    onSubmit: async (v) => { await scheduleExam(ctx.profile, exam, fromAccraInput(v.startsAt), fromAccraInput(v.endsAt)); return true; },
  });
}

async function noteDialog(title, label, submitLabel, run) {
  const note = field({ name: 'note', label, type: 'textarea', rows: 4, required: true, validators: [required(label), maxLength(1000, label)] });
  return formDialog({ title, fields: [note], submitLabel, onSubmit: async (v) => { await run(v.note); return true; } });
}

function questionView(q, i, key, media) {
  const k = key[q.qid] ?? {};
  const correct = k.correct;
  const isCorrect = (id) => (Array.isArray(correct) ? correct.includes(id) : correct === id);
  return h('li', { class: 'question-preview' },
    h('div', { class: 'question-preview__head' }, h('strong', {}, `Question ${i + 1}`), badge(q.type.replace(/_/g, ' ')), h('span', { class: 'text-sm text-muted' }, plural(q.marks, 'mark'))),
    h('p', { class: 'question-preview__stem' }, q.stem),
    q.mediaId && media.get(q.mediaId) && h('img', { class: 'question-preview__img', src: media.get(q.mediaId).dataUrl, alt: media.get(q.mediaId).alt }),
    q.options?.length ? h('ul', { class: 'question-preview__options' }, q.options.map((o) => h('li', { class: isCorrect(o.id) ? 'is-correct' : null },
      isCorrect(o.id) ? h('span', { class: 'visually-hidden' }, 'Correct answer: ') : null, o.text))) : null,
    q.pairs?.length ? h('ul', { class: 'question-preview__options' }, q.pairs.map((p) => h('li', {}, `${p.left ?? p.prompt ?? ''} → ${p.right ?? p.match ?? ''}`))) : null,
    k.acceptedAnswers?.length ? h('p', { class: 'text-sm' }, h('strong', {}, 'Accepted answers: '), k.acceptedAnswers.join('; ')) : null,
    k.markingGuide ? h('p', { class: 'text-sm' }, h('strong', {}, 'Marking guide: '), k.markingGuide) : null);
}

export function examDetailRoute(ctx) {
  return {
    title: 'Examination',
    nav: '#/exams/manage',
    view: async (main, { id }) => {
      main.append(loadingState('Loading examination…'));
      let exam, L, pk;
      try {
        [exam, L, pk] = await Promise.all([getExam(id), lookups(), getPaperAndKey(id)]);
      } catch {
        render(main, errorState({ onRetry: () => location.reload() }));
        return;
      }
      if (!exam) { render(main, pageHeader('Examination not found'), h('p', {}, h('a', { href: '#/exams/manage' }, 'Back to all examinations'))); return; }
      const mediaIds = [...new Set(pk.paper.questions.map((q) => q.mediaId).filter(Boolean))];
      const media = new Map(await Promise.all(mediaIds.map(async (m) => [m, await getMedia(m).catch(() => null)])));
      const reload = () => { render(main); examDetailRoute(ctx).view(main, { id }); };
      const act = (label, fn, variant = '') => h('button', { type: 'button', class: ['btn', variant && `btn--${variant}`], onclick: fn }, label);
      const state = windowState(exam);
      const P = ctx.profile;

      const actions = [];
      if (exam.status === 'submitted') {
        actions.push(act('Approve', async () => { if (await confirmThen({ title: 'Approve this examination?', message: 'You can schedule it now or later.', confirmLabel: 'Approve', run: () => approveExam(P, exam), success: 'Examination approved.' })) reload(); }, 'primary'));
      }
      if (['submitted', 'approved'].includes(exam.status)) {
        actions.push(act(exam.status === 'submitted' ? 'Approve and schedule' : 'Schedule', async () => { if (await scheduleDialog(ctx, exam)) { toast.success('Examination scheduled.'); reload(); } }, exam.status === 'approved' ? 'primary' : ''));
        actions.push(act('Return to teacher', async () => { if (await noteDialog(`Return ${exam.title}`, 'What should the teacher change?', 'Return to teacher', (n) => rejectExam(P, exam, n))) { toast.info('Returned to the teacher.'); reload(); } }));
      }
      if (state === 'upcoming') {
        actions.push(act('Reschedule', async () => { if (await scheduleDialog(ctx, exam)) { toast.success('New time saved.'); reload(); } }));
        actions.push(act('Unschedule', async () => { if (await confirmThen({ title: 'Unschedule this examination?', message: 'It goes back to "Approved" and pupils will no longer see it.', confirmLabel: 'Unschedule', run: () => unscheduleExam(P, exam), success: 'Examination unscheduled.' })) reload(); }));
      }
      if (state === 'open') {
        actions.push(h('a', { class: 'btn btn--primary', href: `#/exams/live/${encodeURIComponent(exam.id)}` }, 'Monitor live'));
        actions.push(act('Close early', async () => { if (await confirmThen({ title: 'Close this examination now?', message: 'Pupils who have not started can no longer start. Pupils already writing can still save until their own time runs out.', confirmLabel: 'Close examination', danger: true, run: () => closeExam(P, exam), success: 'Examination closed.' })) reload(); }));
      }
      if (state === 'ended') {
        actions.push(act('Close examination', async () => { if (await confirmThen({ title: 'Close this examination?', message: 'The teacher can then mark it.', confirmLabel: 'Close', run: () => closeExam(P, exam), success: 'Examination closed.' })) reload(); }, 'primary'));
        actions.push(h('a', { class: 'btn', href: `#/exams/live/${encodeURIComponent(exam.id)}` }, 'View attempts'));
      }
      if (exam.status === 'closed') {
        actions.push(act('Archive', async () => { if (await confirmThen({ title: 'Archive this examination?', message: 'It stays in the history and reports.', confirmLabel: 'Archive', run: () => archiveExam(P, exam), success: 'Examination archived.' })) reload(); }));
      }
      if (exam.resultStatus !== 'none') actions.push(h('a', { class: 'btn', href: `#/results/exam/${encodeURIComponent(exam.id)}` }, 'Results'));
      if (['draft', 'rejected'].includes(exam.status)) {
        actions.push(act('Delete', async () => { if (await confirmThen({ title: `Delete ${exam.title}?`, message: 'The examination, its paper and answer key are deleted permanently.', confirmLabel: 'Delete examination', danger: true, run: () => deleteExam(P, exam), success: 'Examination deleted.' })) location.hash = '#/exams/manage'; }, 'danger'));
      }

      const dl = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value ?? '—'));
      const t = L.terms.get(exam.termId);
      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/manage' }, 'Examinations')), h('li', { 'aria-current': 'page' }, exam.title))),
        pageHeader(exam.title, `${L.classes.get(exam.classId)?.name ?? exam.classId} · ${L.subjects.get(exam.subjectId)?.name ?? exam.subjectId} · ${EXAM_TYPES[exam.type] ?? exam.type}`, actions),
        exam.reviewNote && alertBox({ type: 'warning', title: 'Review note', message: exam.reviewNote }),
        h('div', { class: 'grid grid--2 mb-4' },
          h('section', { class: 'panel' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Details')),
            h('div', { class: 'panel__body' }, h('dl', { class: 'details-list details-list--columns' },
              dl('Status', examStatusBadge(exam)), dl('Results', resultBadge(exam)),
              dl('Teacher', L.staff.get(exam.ownerUid)?.displayName), dl('Term', t ? L.termLabel(t) : exam.termId),
              dl('Duration', `${exam.durationMinutes} minutes`), dl('Questions', `${exam.questionCount} (${plural(exam.totalMarks, 'mark')})`),
              dl('Window', windowText(exam)), dl('Proposed by teacher', exam.proposedStartsAt ? formatDateTime(exam.proposedStartsAt) : null),
              dl('Pupils', exam.studentIds ? `${exam.studentIds.length} selected pupils` : 'Whole class'),
              dl('Order', `${exam.shuffleQuestions ? 'Shuffled' : 'Fixed'} questions, ${exam.shuffleOptions ? 'shuffled' : 'fixed'} options`)))),
          h('section', { class: 'panel' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Instructions')),
            h('div', { class: 'panel__body' }, h('p', { class: 'pre-line' }, exam.instructions || 'No instructions.')))),
        h('section', { class: 'panel' },
          h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Question paper and answers'), badge('Visible to staff only', 'warning')),
          h('div', { class: 'panel__body' }, pk.paper.questions.length
            ? h('ol', { class: 'question-list' }, pk.paper.questions.map((q, i) => questionView(q, i, pk.key, media)))
            : emptyState({ iconName: 'question', title: 'No questions yet' }))),
      );
    },
  };
}

// ------------------------------------------------------------------ live monitoring

export function liveRoute() {
  return {
    title: 'Live monitoring',
    view: (main) => {
      const L = {};
      const list = examList({ caption: 'Examinations open now or awaiting closure', pick: (e) => ['open', 'ended'].includes(windowState(e)), sort: byStart, L,
        extraColumns: [{ key: 'monitor', label: 'Monitor', render: (e) => h('a', { class: 'btn btn--sm btn--primary', href: `#/exams/live/${encodeURIComponent(e.id)}`, 'aria-label': `Monitor ${e.title}` }, 'Monitor') }],
        empty: { iconName: 'activity', title: 'No examination is open right now', text: 'Scheduled examinations appear here when their window opens.' } });
      main.append(pageHeader('Live monitoring', 'Follow pupils’ progress while an examination is open.'), list.el);
      list.reload();
    },
  };
}

export function monitorRoute(ctx) {
  return {
    title: 'Live monitoring',
    nav: '#/exams/live',
    view: async (main, { id }) => {
      main.append(loadingState('Loading…'));
      const [exam, L, students] = await Promise.all([getExam(id), lookups(), listStudents()]);
      if (!exam) { render(main, pageHeader('Examination not found')); return; }
      const roll = students.filter((s) => s.status === 'active' && s.currentClassId === exam.classId && (!exam.studentIds || exam.studentIds.includes(s.id)));
      const byId = new Map(students.map((s) => [s.id, s]));
      let attempts = [];

      const stats = h('div', { class: 'grid grid--stats mb-4', 'aria-live': 'polite' });
      const table = createDataTable({
        caption: 'Pupils and their attempts',
        rowKey: (r) => r.studentId,
        columns: [
          { key: 'name', label: 'Pupil', sortable: true, render: (r) => [h('span', {}, r.student ? fullName(r.student) : r.studentId), h('span', { class: 'table__secondary' }, r.studentId)] },
          { key: 'status', label: 'Status', sortable: true, render: (r) => (r.attempt ? statusBadge(r.attempt.status) : badge('Not started')) },
          { key: 'progress', label: 'Answered', render: (r) => (r.attempt ? `${Object.keys(r.attempt.answers ?? {}).length} of ${exam.questionCount}` : '—') },
          { key: 'saved', label: 'Last saved', render: (r) => {
            if (!r.attempt) return '—';
            const stale = r.attempt.status === 'in_progress' && Date.now() - (r.attempt.lastSavedAt?.toMillis?.() ?? 0) > 120_000;
            return [h('span', {}, formatDateTime(r.attempt.lastSavedAt)), stale ? h('span', { class: 'table__secondary' }, 'No save for over 2 minutes') : null];
          } },
          { key: 'time', label: 'Time left', render: (r) => {
            if (r.attempt?.status !== 'in_progress') return '—';
            const left = attemptDeadline(r.attempt, exam) - Date.now();
            return left > 0 ? formatDuration(left) : 'Time up';
          } },
          { key: 'focus', label: 'Left the page', sortable: true, sortValue: (r) => r.attempt?.focusLossCount ?? 0, render: (r) => (r.attempt ? String(r.attempt.focusLossCount ?? 0) : '—') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (r) => {
            const expired = r.attempt?.status === 'in_progress' && Date.now() > attemptDeadline(r.attempt, exam) + GRACE_MS;
            return expired ? h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': `Close attempt of ${r.student ? fullName(r.student) : r.studentId}`, onclick: () => timeout(r) }, 'Close attempt') : null;
          } },
        ],
        empty: { iconName: 'users', title: 'No pupils in this class' },
      });

      async function timeout(r) {
        if (await confirmThen({ title: 'Close this attempt?', message: 'Time is up and the pupil did not submit. The answers saved so far are kept for marking.', confirmLabel: 'Close attempt', run: () => timeOutAttempt(ctx.profile, r.attempt), success: 'Attempt closed.' })) draw();
      }

      function draw() {
        const map = new Map(attempts.map((a) => [a.studentId, a]));
        const ids = new Set([...roll.map((s) => s.id), ...attempts.map((a) => a.studentId)]);
        const rows = [...ids].map((sid) => ({ studentId: sid, student: byId.get(sid), attempt: map.get(sid) }))
          .sort((a, b) => (a.student?.searchName ?? a.studentId).localeCompare(b.student?.searchName ?? b.studentId));
        const count = (st) => attempts.filter((a) => a.status === st).length;
        render(stats,
          statCard({ label: 'Pupils', value: String(rows.length), iconName: 'users' }),
          statCard({ label: 'Writing now', value: String(count('in_progress')), iconName: 'activity' }),
          statCard({ label: 'Submitted', value: String(count('submitted')), iconName: 'check-circle' }),
          statCard({ label: 'Not started', value: String(rows.length - attempts.length), iconName: 'clock' }));
        table.setRows(rows);
      }

      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/live' }, 'Live monitoring')), h('li', { 'aria-current': 'page' }, exam.title))),
        pageHeader(exam.title, `${L.classes.get(exam.classId)?.name ?? exam.classId} · ${windowText(exam)} · updates automatically`, [examStatusBadge(exam), h('a', { class: 'btn', href: `#/exams/view/${encodeURIComponent(exam.id)}` }, 'Examination details')]),
        h('p', { class: 'text-sm text-muted mb-4' }, 'Times left are estimates from this device’s clock; the server enforces the real deadline.'),
        stats, h('section', { class: 'panel' }, table.el));
      table.setLoading();
      const stop = watchAttempts(exam.id, (rows) => { attempts = rows; draw(); }, () => table.setError(() => location.reload()));
      const tick = setInterval(draw, 15_000);
      return () => { stop(); clearInterval(tick); };
    },
  };
}

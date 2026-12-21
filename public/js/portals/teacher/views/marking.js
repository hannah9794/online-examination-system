// Marking and results for the teacher who owns an examination (Phase 10, PROJECT_PLAN §7.3):
// Submissions (per-exam hub with automatic marking), Manual marking, Class results,
// Performance analysis and Submit for approval.
// Marks are computed in this browser by core/marking.js; the Security Rules decide what may be stored.
import { h, render, icon } from '../../../core/dom.js';
import { formatDateTime, formatNumber, formatMark, plural } from '../../../core/format.js';
import { summarise, distribution } from '../../../core/grading.js';
import { pendingOf, submitBlockers, questionStats } from '../../../core/marking.js';
import { toCsv, fileName, download } from '../../../core/csv.js';
import { createDataTable } from '../../../components/data-table.js';
import { badge, statusBadge, alertBox, loadingState, emptyState } from '../../../components/states.js';
import { statCard } from '../../../components/stat-card.js';
import { barChart } from '../../../components/bar-chart.js';
import { toast } from '../../../components/toast.js';
import { friendlyError } from '../../../components/form-dialog.js';
import { renderQuestion, typeLabel } from '../../../components/question-view.js';
import { RESULT_STATUS } from '../../../services/exams.js';
import { getMyExam, listMyExams, getImage } from '../../../services/teacher.js';
import {
  loadMarking, startMarking, autoMark, saveMarks, submitForApproval, listMyResults, resultIdOf,
} from '../../../services/marking.js';
import { pageHeader } from '../../portal.js';
import { confirmThen } from '../../admin/lib.js';
import { teacherScope } from '../scope.js';
import { examList, examBadge, windowOf } from './exams.js';

const RAN = ['scheduled', 'closed', 'archived'];
const OPEN_FOR_MARKS = ['marking', 'returned'];
const ATTEMPT_LABEL = { in_progress: 'Writing', submitted: 'Handed in', timed_out: 'Time ran out' };
const resultBadge = (exam) => statusBadge(exam.resultStatus === 'none' ? 'draft' : exam.resultStatus, `Results: ${RESULT_STATUS[exam.resultStatus]}`);
const crumbs = (...items) => h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' },
  items.map(([label, href], i) => h('li', i === items.length - 1 ? { 'aria-current': 'page' } : {}, href ? h('a', { href }, label) : label))));
const enc = encodeURIComponent;
const score = (r, exam) => (r.absent ? 'Absent' : `${formatMark(r.totalScore)} / ${exam.totalMarks} (${formatNumber(r.percentage, 1)}%)`);

/** Load an exam the teacher owns that has been held (or show "not found"). */
async function ownExam(ctx, main, id) {
  const exam = await getMyExam(id).catch(() => null);
  if (!exam || exam.ownerUid !== ctx.profile.id || !RAN.includes(exam.status)) {
    render(main, pageHeader('Examination not found'), h('p', {}, 'Only your own examinations that have been held can be marked. ', h('a', { href: '#/exams/submissions' }, 'Back to submissions'), '.'));
    return null;
  }
  return exam;
}

// ------------------------------------------------------------------ Submissions (list and hub)

export function submissionsRoute(ctx) {
  return {
    title: 'Submissions',
    view: (main) => {
      const list = examList(ctx, {
        caption: 'Examinations that have been held',
        pick: (e) => RAN.includes(e.status) && e.startsAt && e.startsAt.toMillis() <= Date.now(),
        empty: { iconName: 'exam', title: 'No examinations held yet', text: 'Pupils’ answers appear here once a scheduled examination has opened.' },
        columns: () => [
          { key: 'window', label: 'Window', render: (e) => windowOf(e.startsAt, e.endsAt) },
          { key: 'results', label: 'Results', render: (e) => resultBadge(e) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (e) => h('a', { class: 'btn btn--sm', href: `#/exams/submissions/${enc(e.id)}`, 'aria-label': `Open submissions of ${e.title}` }, 'Open') },
        ],
      });
      main.append(pageHeader('Submissions', 'Pupils’ answers to your examinations. Mark them automatically, then mark what needs a teacher.'), list.el);
      list.reload();
    },
  };
}

export function examSubmissionsRoute(ctx) {
  return {
    title: 'Submissions',
    nav: '#/exams/submissions',
    view: async (main, { id }) => {
      main.append(loadingState());
      let exam = await ownExam(ctx, main, id);
      if (!exam) return;
      const S = await teacherScope(ctx);
      let data = await loadMarking(ctx.profile.id, exam);

      const draw = () => {
        const attempts = new Map(data.attempts.map((a) => [a.studentId, a]));
        const results = new Map(data.results.map((r) => [r.studentId, r]));
        const ended = exam.endsAt && Date.now() >= exam.endsAt.toMillis();
        const open = OPEN_FOR_MARKS.includes(exam.resultStatus);
        const handedIn = data.attempts.filter((a) => a.status !== 'in_progress').length;
        const toMark = data.results.filter((r) => pendingOf(r) > 0);
        const blockers = submitBlockers({ exam, roll: data.roll, attempts: data.attempts, results: data.results });
        const firstToMark = toMark.map((r) => r.studentId).sort()[0];

        const table = createDataTable({
          caption: 'Pupils and their answers',
          rowKey: (s) => s.id,
          columns: [
            { key: 'name', label: 'Pupil', render: (s) => [h('span', {}, `${s.firstName} ${s.lastName}`), h('span', { class: 'table__secondary' }, s.id)] },
            { key: 'attempt', label: 'Answers', render: (s) => {
              const a = attempts.get(s.id);
              if (!a) return badge(ended ? 'Did not sit' : 'Not started');
              return [statusBadge(a.status, ATTEMPT_LABEL[a.status]), a.submittedAt ? h('span', { class: 'table__secondary' }, formatDateTime(a.submittedAt)) : null];
            } },
            { key: 'result', label: 'Result', render: (s) => {
              const r = results.get(s.id);
              if (!r) return '—';
              const pending = pendingOf(r);
              return [h('span', {}, score(r, exam)), h('span', { class: 'table__secondary' }, r.absent ? 'Recorded as absent' : pending ? `${plural(pending, 'question')} to mark` : `Grade ${r.grade ?? '—'} · fully marked`)];
            } },
            { key: 'actions', label: 'Actions', align: 'actions', render: (s) => {
              const r = results.get(s.id);
              if (!r || r.absent) return null;
              const label = open && pendingOf(r) ? 'Mark' : open ? 'Review marks' : 'View marks';
              return h('a', { class: ['btn', 'btn--sm', open && pendingOf(r) && 'btn--primary'], href: `#/exams/marking/${enc(exam.id)}/${enc(s.id)}`, 'aria-label': `${label} for ${s.firstName} ${s.lastName}` }, label);
            } },
          ],
          empty: { iconName: 'users', title: 'No pupils in this class' },
        });
        table.setRows(data.roll);

        const steps = h('ol', { class: 'steps' },
          step(1, 'Start marking', exam.resultStatus !== 'none',
            exam.resultStatus === 'none' ? h('button', { type: 'button', class: 'btn btn--primary', onclick: begin }, 'Start marking') : h('span', { class: 'text-sm text-muted' }, 'Marking has started.')),
          step(2, 'Mark objective questions automatically', data.results.length > 0,
            open ? [h('p', { class: 'text-sm text-muted' }, ended
              ? 'Marks every handed-in paper. Pupils who did not sit are recorded as absent. Your own marks and comments are kept if you run it again.'
              : 'Marks the papers handed in so far. Pupils who have not handed in are left until the window closes.'),
            h('button', { type: 'button', class: 'btn btn--primary', onclick: runAuto }, icon('check-circle', { size: 'sm' }), data.results.length ? 'Run automatic marking again' : 'Run automatic marking')] : null),
          step(3, 'Mark short answers and theory', data.results.length > 0 && !toMark.length,
            toMark.length ? [h('p', { class: 'text-sm' }, `${plural(toMark.length, 'pupil')} with questions to mark.`),
              open ? h('a', { class: 'btn btn--primary', href: `#/exams/marking/${enc(exam.id)}/${enc(firstToMark)}` }, 'Start manual marking') : null]
              : h('span', { class: 'text-sm text-muted' }, data.results.length ? 'Nothing left to mark.' : 'After automatic marking.')),
          step(4, 'Submit for approval', !open && exam.resultStatus !== 'none',
            open ? [blockers.length ? h('ul', { class: 'text-sm blockers' }, blockers.map((b) => h('li', {}, b))) : h('p', { class: 'text-sm' }, 'Ready. The administrator checks and publishes the results.'),
              h('button', { type: 'button', class: 'btn btn--primary', disabled: blockers.length > 0, onclick: submit }, 'Submit for approval')]
              : h('span', { class: 'text-sm text-muted' }, exam.resultStatus === 'none' ? 'After marking.' : `Results are ${RESULT_STATUS[exam.resultStatus].toLowerCase()}.`)));

        render(main,
          crumbs(['Submissions', '#/exams/submissions'], [exam.title]),
          pageHeader(exam.title, `${S.className(exam.classId)} · ${S.subjectName(exam.subjectId)} · ${windowOf(exam.startsAt, exam.endsAt)}`, [examBadge(exam), resultBadge(exam)]),
          exam.resultStatus === 'returned' && exam.reviewNote ? alertBox({ type: 'warning', title: 'Returned by the administrator', message: exam.reviewNote }) : null,
          ['submitted', 'approved', 'published'].includes(exam.resultStatus)
            ? alertBox({ type: 'info', message: 'These results have been submitted, so the marks are locked. The administrator can return them to you if something needs changing.' }) : null,
          h('div', { class: 'grid grid--stats mb-4' },
            statCard({ label: 'Pupils', value: String(data.roll.length), iconName: 'users' }),
            statCard({ label: 'Handed in', value: String(handedIn), iconName: 'check-circle' }),
            statCard({ label: 'Results recorded', value: String(data.results.length), iconName: 'results' }),
            statCard({ label: 'Pupils to mark', value: String(toMark.length), iconName: 'edit' })),
          h('section', { class: 'panel mb-4', 'aria-labelledby': 'steps-title' }, h('div', { class: 'panel__body' }, h('h2', { class: 'panel__title', id: 'steps-title' }, 'Steps'), steps)),
          h('section', { class: 'panel' }, table.el));
      };

      const reload = async () => { exam = await getMyExam(id); data = await loadMarking(ctx.profile.id, exam); draw(); };
      async function begin() {
        if (await confirmThen({ title: 'Start marking?', message: 'You can then mark the pupils’ answers. Pupils see nothing until the administrator publishes the results.', confirmLabel: 'Start marking', run: () => startMarking(exam), success: 'Marking started.' })) await reload();
      }
      async function runAuto() {
        try {
          const r = await autoMark(ctx.profile, exam, data);
          toast.success(`${plural(r.marked, 'paper')} marked${r.absent ? `, ${r.absent} absent` : ''}.${r.waiting ? ` ${plural(r.waiting, 'pupil')} with questions for you to mark.` : ''}`);
          await reload();
        } catch (err) { console.error(err); toast.error(friendlyError(err)); }
      }
      async function submit() {
        if (await confirmThen({ title: 'Submit results for approval?', message: 'Your marks will be locked. The administrator approves or returns them, then publishes them to pupils.', confirmLabel: 'Submit for approval', run: () => submitForApproval(ctx.profile, exam), success: 'Results submitted for approval.' })) await reload();
      }
      draw();
    },
  };
}

function step(n, title, done, body) {
  return h('li', { class: ['steps__item', done && 'is-done'] },
    h('span', { class: 'steps__num', 'aria-hidden': 'true' }, done ? icon('check', { size: 'sm' }) : String(n)),
    h('div', { class: 'steps__body' }, h('h3', { class: 'steps__title' }, title, done ? h('span', { class: 'visually-hidden' }, ' (done)') : null), body));
}

// ------------------------------------------------------------------ Manual marking

export function markingListRoute(ctx) {
  return {
    title: 'Manual marking',
    view: async (main) => {
      let pending = new Map();
      const list = examList(ctx, {
        caption: 'Examinations being marked',
        pick: (e) => OPEN_FOR_MARKS.includes(e.resultStatus),
        empty: { iconName: 'edit', title: 'Nothing to mark', text: 'Start marking from Submissions once an examination has been held.' },
        columns: () => [
          { key: 'results', label: 'Results', render: (e) => resultBadge(e) },
          { key: 'pending', label: 'Pupils to mark', align: 'num', render: (e) => String(pending.get(e.id)?.length ?? 0) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (e) => {
            const first = pending.get(e.id)?.sort()[0];
            return first
              ? h('a', { class: 'btn btn--sm btn--primary', href: `#/exams/marking/${enc(e.id)}/${enc(first)}`, 'aria-label': `Continue marking ${e.title}` }, 'Continue marking')
              : h('a', { class: 'btn btn--sm', href: `#/exams/submissions/${enc(e.id)}`, 'aria-label': `Open submissions of ${e.title}` }, 'Open');
          } },
        ],
      });
      main.append(pageHeader('Manual marking', 'Short answers and theory questions waiting for your marks.'), list.el);
      const results = await listMyResults(ctx.profile.id).catch(() => []);
      pending = new Map();
      for (const r of results.filter((x) => pendingOf(x) > 0)) pending.set(r.examId, [...(pending.get(r.examId) ?? []), r.studentId]);
      list.reload();
    },
  };
}

export function markPupilRoute(ctx) {
  return {
    title: 'Manual marking',
    nav: '#/exams/marking',
    view: async (main, { id, studentId }) => {
      main.append(loadingState());
      const exam = await ownExam(ctx, main, id);
      if (!exam) return;
      const data = await loadMarking(ctx.profile.id, exam);
      const results = new Map(data.results.map((r) => [r.studentId, r]));
      const result = results.get(studentId);
      const pupils = data.roll.filter((s) => results.has(s.id) && !results.get(s.id).absent);
      const index = pupils.findIndex((s) => s.id === studentId);
      const pupil = pupils[index];
      if (!result || !pupil) {
        render(main, crumbs(['Submissions', '#/exams/submissions'], [exam.title, `#/exams/submissions/${enc(exam.id)}`], ['Marking']),
          pageHeader('No answers to mark'), h('p', {}, 'Run automatic marking first, or choose another pupil. ', h('a', { href: `#/exams/submissions/${enc(exam.id)}` }, 'Back to the examination'), '.'));
        return;
      }
      const attempt = data.attempts.find((a) => a.studentId === studentId);
      const open = OPEN_FOR_MARKS.includes(exam.resultStatus);
      const media = new Map();
      await Promise.all([...new Set(data.paper.questions.map((q) => q.mediaId).filter(Boolean))].map(async (m) => media.set(m, await getImage(m).catch(() => null))));
      const name = `${pupil.firstName} ${pupil.lastName}`;
      const next = pupils[index + 1];
      const nextToMark = pupils.slice(index + 1).concat(pupils.slice(0, index)).find((s) => pendingOf(results.get(s.id)) > 0);
      const href = (s) => `#/exams/marking/${enc(exam.id)}/${enc(s.id)}`;
      const toMarkCount = data.results.filter((r) => pendingOf(r) > 0).length;

      const inputs = new Map();
      const cards = data.paper.questions.map((q, i) => {
        const e = result.perQuestion?.[q.qid] ?? { awarded: 0, max: q.marks, auto: true, marked: true };
        const awaiting = !e.marked;
        const markId = `mark-${q.qid}`;
        const commentId = `comment-${q.qid}`;
        const markInput = h('input', {
          class: 'input input--mark', id: markId, type: 'number', inputmode: 'decimal', min: 0, max: e.max, step: 0.25, disabled: !open,
          value: awaiting && !e.suggested ? '' : String(e.awarded), 'aria-describedby': `${markId}-hint`,
        });
        const commentInput = h('input', { class: 'input', id: commentId, type: 'text', maxlength: 500, disabled: !open, value: e.comment ?? '', autocomplete: 'off' });
        inputs.set(q.qid, { e, markInput, commentInput });
        const state = awaiting
          ? (e.suggested ? badge(`Suggested mark: ${formatMark(e.awarded)}`, 'warning') : badge('Needs your mark', 'warning'))
          : e.override ? badge('Changed by you', 'info') : e.auto ? badge('Marked automatically', 'success') : badge('Marked by you', 'success');
        return h('section', { class: ['mark-card', awaiting && 'is-awaiting'], 'aria-labelledby': `${markId}-q` },
          h('div', { class: 'mark-card__question', id: `${markId}-q` },
            renderQuestion(q, { number: i + 1, media: q.mediaId ? media.get(q.mediaId) : null, answer: attempt?.answers?.[q.qid] ?? null, readOnly: true, key: data.keys[q.qid] })),
          h('div', { class: 'mark-card__marks' },
            h('div', { class: 'cluster' }, state, h('span', { class: 'text-sm text-muted' }, typeLabel(q.type))),
            e.suggested && awaiting ? h('p', { class: 'text-sm mb-0' }, `${e.note}. Check it, then save to confirm.`) : null,
            h('div', { class: 'mark-card__fields' },
              h('div', { class: 'field' }, h('label', { class: 'field__label', for: markId }, `Marks for question ${i + 1}`), markInput,
                h('p', { class: 'field__hint', id: `${markId}-hint` }, `0 to ${e.max}${awaiting && !e.suggested ? '. Leave empty to mark later.' : ''}`)),
              h('div', { class: 'field mark-card__comment' }, h('label', { class: 'field__label', for: commentId }, `Comment for the pupil (optional)`), commentInput))));
      });

      const error = h('div', { 'aria-live': 'polite' });
      const saveBtn = h('button', { type: 'submit', class: 'btn btn--primary', name: 'next' }, nextToMark || next ? 'Save and next pupil' : 'Save marks');
      const form = h('form', { class: 'stack', novalidate: true, onsubmit: save }, ...cards, error,
        open ? h('div', { class: 'form__actions' }, saveBtn,
          h('button', { type: 'button', class: 'btn', onclick: () => save(null, { stay: true }) }, 'Save and stay')) : null);

      async function save(ev, { stay = false } = {}) {
        ev?.preventDefault();
        const marks = {};
        for (const [qid, { e, markInput, commentInput }] of inputs) {
          const raw = markInput.value.trim();
          const comment = commentInput.value.trim();
          if (raw === '') {
            if (comment !== (e.comment ?? '') && e.marked) marks[qid] = { awarded: e.awarded, comment };
            continue; // left for later
          }
          const value = Number(raw);
          if (!e.marked || value !== e.awarded || comment !== (e.comment ?? '')) marks[qid] = { awarded: value, comment };
        }
        if (!Object.keys(marks).length) { if (!stay) go(); return; }
        saveBtn.disabled = true;
        try {
          const saved = await saveMarks(ctx.profile, exam, { ...result, id: resultIdOf(exam.id, studentId) }, marks, data.scheme);
          toast.success(`Marks saved for ${name}: ${formatMark(saved.totalScore)} / ${exam.totalMarks}.`);
          if (stay) location.reload(); else go();
        } catch (err) {
          saveBtn.disabled = false;
          render(error, alertBox({ type: 'error', message: friendlyError(err) }));
          error.querySelector('.alert')?.focus?.();
        }
      }
      function go() {
        const target = nextToMark ?? next;
        location.hash = target ? href(target) : `#/exams/submissions/${enc(exam.id)}`;
      }

      const picker = h('select', { class: 'select', id: 'pupil-pick', onchange: (e) => { location.hash = href({ id: e.target.value }); } },
        pupils.map((s) => h('option', { value: s.id, selected: s.id === studentId }, `${s.firstName} ${s.lastName}${pendingOf(results.get(s.id)) ? ' — to mark' : ''}`)));

      render(main,
        crumbs(['Submissions', '#/exams/submissions'], [exam.title, `#/exams/submissions/${enc(exam.id)}`], [name]),
        pageHeader(`Marking: ${name}`, `${exam.title} · ${pupil.id} · ${attempt ? `${ATTEMPT_LABEL[attempt.status]} ${formatDateTime(attempt.submittedAt ?? attempt.closedAt)}` : ''}`, [resultBadge(exam)]),
        !open ? alertBox({ type: 'info', message: 'These results have been submitted, so the marks are locked.' }) : null,
        h('div', { class: 'mark-toolbar mb-4' },
          h('p', { class: 'mark-toolbar__progress', role: 'status' }, `Pupil ${index + 1} of ${pupils.length} · ${score(result, exam)} · ${toMarkCount ? `${plural(toMarkCount, 'pupil')} still to mark` : 'every pupil is fully marked'}`),
          h('div', { class: 'cluster' },
            h('label', { class: 'visually-hidden', for: 'pupil-pick' }, 'Go to pupil'), picker,
            index > 0 ? h('a', { class: 'btn', href: href(pupils[index - 1]) }, icon('arrow-left', { size: 'sm' }), 'Previous pupil') : null,
            next ? h('a', { class: 'btn', href: href(next) }, 'Next pupil', icon('arrow-right', { size: 'sm' })) : null)),
        form);
    },
  };
}

// ------------------------------------------------------------------ Class results

export function classResultsRoute(ctx) {
  return {
    title: 'Class results',
    view: async (main) => {
      let results = [];
      const list = examList(ctx, {
        caption: 'Examination results',
        pick: (e) => e.resultStatus !== 'none',
        empty: { iconName: 'results', title: 'No results yet', text: 'Results appear here once you start marking an examination.' },
        columns: () => [
          { key: 'results', label: 'Results', render: (e) => resultBadge(e) },
          { key: 'avg', label: 'Class average', align: 'num', render: (e) => {
            const s = summarise(results.filter((r) => r.examId === e.id && !r.absent).map((r) => r.percentage));
            return s.count ? `${formatNumber(s.mean, 1)}%` : '—';
          } },
          { key: 'actions', label: 'Actions', align: 'actions', render: (e) => h('div', { class: 'cluster' },
            h('a', { class: 'btn btn--sm', href: `#/results/exam/${enc(e.id)}`, 'aria-label': `View results of ${e.title}` }, 'View results'),
            h('a', { class: 'btn btn--sm', href: `#/results/analysis/${enc(e.id)}`, 'aria-label': `Analyse ${e.title}` }, 'Analysis')) },
        ],
      });
      main.append(pageHeader('Class results', 'Results of your examinations, by class. Pupils see a result only after the administrator publishes it.'), list.el);
      results = await listMyResults(ctx.profile.id).catch(() => []);
      list.reload();
    },
  };
}

export function examResultsRoute(ctx) {
  return {
    title: 'Class results',
    nav: '#/results/classes',
    view: async (main, { id }) => {
      main.append(loadingState());
      const exam = await ownExam(ctx, main, id);
      if (!exam) return;
      const [S, data] = await Promise.all([teacherScope(ctx), loadMarking(ctx.profile.id, exam)]);
      const results = new Map(data.results.map((r) => [r.studentId, r]));
      const rowsOf = data.roll.map((s) => ({ s, r: results.get(s.id) }));
      const stats = summarise(data.results.filter((r) => !r.absent).map((r) => r.percentage), 50);
      const table = createDataTable({
        caption: `Results of ${exam.title}`,
        rowKey: (x) => x.s.id,
        columns: [
          { key: 'name', label: 'Pupil', sortable: true, sortValue: (x) => x.s.searchName ?? x.s.id, render: (x) => [h('span', {}, `${x.s.firstName} ${x.s.lastName}`), h('span', { class: 'table__secondary' }, x.s.id)] },
          { key: 'score', label: 'Score', align: 'num', sortable: true, sortValue: (x) => x.r?.totalScore ?? -1, render: (x) => (x.r ? (x.r.absent ? 'Absent' : `${formatMark(x.r.totalScore)} / ${exam.totalMarks}`) : '—') },
          { key: 'pct', label: '%', align: 'num', sortable: true, sortValue: (x) => (x.r && !x.r.absent ? x.r.percentage : -1), render: (x) => (x.r && !x.r.absent ? formatNumber(x.r.percentage, 1) : '—') },
          { key: 'grade', label: 'Grade', render: (x) => (x.r ? [h('span', {}, x.r.grade ?? '—'), x.r.remark ? h('span', { class: 'table__secondary' }, x.r.remark) : null] : '—') },
          { key: 'status', label: 'Marking', render: (x) => (!x.r ? badge('No result') : pendingOf(x.r) ? badge('To mark', 'warning') : badge('Marked', 'success')) },
        ],
        empty: { iconName: 'users', title: 'No pupils' },
      });
      table.setRows(rowsOf);
      const exportCsv = () => download(fileName(`${exam.title} results`, 'csv'), toCsv(rowsOf, [
        { label: 'Admission number', value: (x) => x.s.id },
        { label: 'Name', value: (x) => `${x.s.firstName} ${x.s.lastName}` },
        { label: 'Score', value: (x) => (x.r && !x.r.absent ? x.r.totalScore : '') },
        { label: 'Out of', value: () => exam.totalMarks },
        { label: 'Percentage', value: (x) => (x.r && !x.r.absent ? x.r.percentage : '') },
        { label: 'Grade', value: (x) => x.r?.grade ?? '' },
        { label: 'Remark', value: (x) => x.r?.remark ?? '' },
        { label: 'Absent', value: (x) => (x.r?.absent ? 'Yes' : 'No') },
      ]));
      render(main,
        crumbs(['Class results', '#/results/classes'], [exam.title]),
        pageHeader(exam.title, `${S.className(exam.classId)} · ${S.subjectName(exam.subjectId)} · out of ${exam.totalMarks}`, [resultBadge(exam),
          h('a', { class: 'btn', href: `#/results/analysis/${enc(exam.id)}` }, 'Analysis'),
          h('button', { type: 'button', class: 'btn', onclick: exportCsv }, icon('download', { size: 'sm' }), 'Export CSV')]),
        h('div', { class: 'grid grid--stats mb-4' },
          statCard({ label: 'Sat the examination', value: `${stats.count} of ${data.roll.length}`, iconName: 'users' }),
          statCard({ label: 'Class average', value: stats.count ? `${formatNumber(stats.mean, 1)}%` : '—', iconName: 'results' }),
          statCard({ label: 'Highest / lowest', value: stats.count ? `${formatNumber(stats.highest, 1)}% / ${formatNumber(stats.lowest, 1)}%` : '—', iconName: 'activity' }),
          statCard({ label: 'Pass rate (50%+)', value: stats.count ? `${formatNumber(stats.passRate, 1)}%` : '—', iconName: 'check-circle' })),
        h('section', { class: 'panel' }, table.el));
    },
  };
}

// ------------------------------------------------------------------ Performance analysis

export function analysisRoute(ctx) {
  return {
    title: 'Performance analysis',
    nav: '#/results/analysis',
    view: async (main, params = {}) => {
      main.append(loadingState());
      const [S, exams] = await Promise.all([teacherScope(ctx), listMyExams(ctx.profile.id)]);
      const options = exams.filter((e) => e.resultStatus !== 'none').sort((a, b) => (b.startsAt?.toMillis?.() ?? 0) - (a.startsAt?.toMillis?.() ?? 0));
      const pick = h('select', { class: 'select', id: 'analysis-exam', onchange: (e) => { location.hash = `#/results/analysis/${enc(e.target.value)}`; } },
        h('option', { value: '' }, 'Choose an examination…'),
        options.map((e) => h('option', { value: e.id, selected: e.id === params.id }, `${e.title} (${S.className(e.classId)})`)));
      const body = h('div', { class: 'stack' });
      render(main,
        pageHeader('Performance analysis', 'How the class did overall and on each question, to plan revision.'),
        h('div', { class: 'field field--inline mb-4' }, h('label', { class: 'field__label', for: 'analysis-exam' }, 'Examination'), pick),
        body);
      if (!options.length) { render(body, emptyState({ iconName: 'results', title: 'No results to analyse yet', text: 'Analysis is available once you have marked an examination.' })); return; }
      const exam = options.find((e) => e.id === params.id);
      if (!exam) { render(body, h('p', { class: 'text-muted' }, 'Choose an examination to see its analysis.')); return; }
      render(body, loadingState());
      const data = await loadMarking(ctx.profile.id, exam);
      const sat = data.results.filter((r) => !r.absent);
      if (!sat.length) { render(body, emptyState({ iconName: 'results', title: 'No marked papers yet', text: 'Run automatic marking first.' })); return; }
      const s = summarise(sat.map((r) => r.percentage), 50);
      const qs = questionStats(data.paper, data.results);
      const grades = new Map();
      for (const r of sat) grades.set(r.grade ?? '—', (grades.get(r.grade ?? '—') ?? 0) + 1);
      const order = (data.scheme?.bands ?? []).slice().sort((a, b) => b.min - a.min).map((b) => b.grade);
      const gradeRows = [...grades.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
      const hardest = qs.filter((q) => q.facility != null).sort((a, b) => a.facility - b.facility).slice(0, 3);
      const pendingNote = data.results.some((r) => pendingOf(r) > 0) ? alertBox({ type: 'warning', message: 'Some answers are not marked yet, so these figures may change.' }) : null;

      render(body,
        pendingNote,
        h('div', { class: 'grid grid--stats' },
          statCard({ label: 'Pupils marked', value: `${s.count} of ${data.roll.length}`, iconName: 'users' }),
          statCard({ label: 'Average / median', value: `${formatNumber(s.mean, 1)}% / ${formatNumber(s.median, 1)}%`, iconName: 'results' }),
          statCard({ label: 'Highest / lowest', value: `${formatNumber(s.highest, 1)}% / ${formatNumber(s.lowest, 1)}%`, iconName: 'activity' }),
          statCard({ label: 'Pass rate (50%+)', value: `${formatNumber(s.passRate, 1)}% (${s.passed})`, iconName: 'check-circle' })),
        h('section', { class: 'panel' }, h('div', { class: 'panel__body stack' },
          h('h2', { class: 'panel__title' }, 'Average mark per question'),
          h('p', { class: 'text-sm text-muted' }, `Average as a share of each question’s marks. Questions most pupils found hard: ${hardest.map((q) => `question ${q.number} (${formatNumber(q.facility, 1)}%)`).join(', ')}.`),
          barChart({
            caption: 'Average mark per question, as a percentage of the marks available',
            rows: qs.map((q) => ({ label: `Q${q.number} ${typeLabel(q.type)}`, value: q.facility ?? 0,
              details: [`Average ${formatMark(q.mean ?? 0)} of ${q.max}`, `Full marks: ${q.full}`, `Some marks: ${q.some}`, `No marks: ${q.none}`] })),
            reference: { value: 50, label: 'Half marks' }, valueLabel: 'Average %',
          }))),
        h('section', { class: 'panel' }, h('div', { class: 'panel__body stack' },
          h('h2', { class: 'panel__title' }, 'Spread of scores'),
          barChart({
            caption: 'Share of pupils in each 10-point score band',
            rows: distribution(sat.map((r) => r.percentage)).filter((b, i, all) => b.count || all.slice(0, i).some((x) => x.count) && all.slice(i).some((x) => x.count))
              .map((b) => ({ label: `${b.label}%`, value: (b.count / sat.length) * 100, details: [plural(b.count, 'pupil')] })),
            valueLabel: '% of pupils',
          }))),
        h('section', { class: 'panel' }, h('div', { class: 'panel__body stack' },
          h('h2', { class: 'panel__title' }, 'Grades'),
          h('div', { class: 'table-wrap', role: 'region', 'aria-label': 'Grades', tabindex: '0' }, h('table', { class: 'table table--compact' },
            h('caption', { class: 'visually-hidden' }, 'Number of pupils per grade'),
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Grade'), h('th', { scope: 'col', class: 'num' }, 'Pupils'))),
            h('tbody', {}, gradeRows.map(([g, n]) => h('tr', {}, h('th', { scope: 'row' }, g), h('td', { class: 'num' }, String(n))))))))));
    },
  };
}

// ------------------------------------------------------------------ Submit for approval

export function submitRoute(ctx) {
  return {
    title: 'Submit results for approval',
    view: async (main) => {
      main.append(loadingState());
      const [S, exams] = await Promise.all([teacherScope(ctx), listMyExams(ctx.profile.id)]);
      const marking = exams.filter((e) => OPEN_FOR_MARKS.includes(e.resultStatus));
      const waiting = exams.filter((e) => ['submitted', 'approved'].includes(e.resultStatus));
      const checks = await Promise.all(marking.map(async (e) => {
        const data = await loadMarking(ctx.profile.id, e);
        return { e, blockers: submitBlockers({ exam: e, roll: data.roll, attempts: data.attempts, results: data.results }) };
      }));
      const submit = async (e) => {
        if (await confirmThen({ title: `Submit ${e.title}?`, message: 'Your marks will be locked. The administrator approves or returns them, then publishes them to pupils.', confirmLabel: 'Submit for approval', run: () => submitForApproval(ctx.profile, e), success: 'Results submitted for approval.' })) location.reload();
      };
      render(main,
        pageHeader('Submit results for approval', 'When every pupil is marked, send the results to the administrator. Your marks are then locked.'),
        checks.length ? h('div', { class: 'stack mb-5' }, checks.map(({ e, blockers }) => h('section', { class: 'panel', 'aria-label': e.title }, h('div', { class: 'panel__body stack' },
          h('div', { class: 'cluster cluster--between' }, h('h2', { class: 'panel__title' }, e.title), resultBadge(e)),
          h('p', { class: 'text-sm text-muted' }, `${S.className(e.classId)} · ${S.subjectName(e.subjectId)}`),
          e.resultStatus === 'returned' && e.reviewNote ? alertBox({ type: 'warning', title: 'Returned by the administrator', message: e.reviewNote }) : null,
          blockers.length ? [h('p', { class: 'text-sm' }, 'Not ready yet:'), h('ul', { class: 'text-sm blockers' }, blockers.map((b) => h('li', {}, b)))]
            : h('p', { class: 'text-sm' }, 'Every pupil is marked. Ready to submit.'),
          h('div', { class: 'cluster' },
            h('button', { type: 'button', class: 'btn btn--primary', disabled: blockers.length > 0, onclick: () => submit(e), 'aria-label': `Submit ${e.title} for approval` }, 'Submit for approval'),
            h('a', { class: 'btn', href: `#/exams/submissions/${enc(e.id)}` }, 'Open submissions'))))))
          : emptyState({ iconName: 'results', title: 'Nothing to submit', text: 'Examinations you are marking appear here.' }),
        waiting.length ? h('section', { class: 'panel' }, h('div', { class: 'panel__body stack' },
          h('h2', { class: 'panel__title' }, 'Waiting for the administrator'),
          h('ul', { class: 'plain-list' }, waiting.map((e) => h('li', { class: 'cluster cluster--between' }, h('span', {}, e.title), resultBadge(e)))))) : null);
    },
  };
}

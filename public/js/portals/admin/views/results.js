// Results › Approvals, Grading schemes, Publication, and the per-examination results page.
import { h, render, uid } from '../../../core/dom.js';
import { required, maxLength } from '../../../core/validate.js';
import { formatNumber, formatPercent } from '../../../core/format.js';
import { summarise, validateBands } from '../../../core/grading.js';
import { toCsv, download, fileName } from '../../../core/csv.js';
import { field } from '../../../components/form.js';
import { formDialog } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { createDataTable } from '../../../components/data-table.js';
import { badge, loadingState, alertBox } from '../../../components/states.js';
import { statCard } from '../../../components/stat-card.js';
import { toast } from '../../../components/toast.js';
import { getAll } from '../../../services/reference.js';
import { createWithId, updateFields, removeDoc, isReferenced, validId } from '../../../services/academics.js';
import { listStudents, fullName } from '../../../services/people.js';
import {
  RESULT_STATUS, listExams, getExam, listResults, approveResults, returnResults, publishResults, unpublishResults,
  setAnswersReleased, correctResult,
} from '../../../services/exams.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, headerButton, confirmThen } from '../lib.js';
import { lookups, resultBadge } from './exams.js';
import { levelsField } from './academics.js';

function resultsList({ caption, pick, empty, L }) {
  return createListView({
    caption,
    load: async () => {
      Object.assign(L, await lookups());
      return (await listExams()).filter(pick).sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
    },
    searchText: (e) => `${e.title} ${L.classes.get(e.classId)?.name ?? ''} ${L.subjects.get(e.subjectId)?.name ?? ''}`,
    filters: [{ name: 'resultStatus', label: 'Results', options: Object.entries(RESULT_STATUS).map(([value, label]) => ({ value, label })), test: (e, v) => e.resultStatus === v }],
    columns: [
      { key: 'title', label: 'Examination', sortable: true, render: (e) => [h('span', {}, e.title), h('span', { class: 'table__secondary' }, L.staff.get(e.ownerUid)?.displayName ?? '')] },
      { key: 'class', label: 'Class and subject', render: (e) => `${L.classes.get(e.classId)?.name ?? e.classId} · ${L.subjects.get(e.subjectId)?.name ?? e.subjectId}` },
      { key: 'resultStatus', label: 'Results', render: resultBadge },
      { key: 'answers', label: 'Answers released', render: (e) => (e.answersReleased ? 'Yes' : 'No') },
      { key: 'actions', label: 'Actions', align: 'actions', render: (e) => h('a', { class: 'btn btn--sm', href: `#/results/exam/${encodeURIComponent(e.id)}`, 'aria-label': `Open results of ${e.title}` }, 'Open') },
    ],
    empty,
  });
}

export function resultApprovalsRoute() {
  return {
    title: 'Result approvals',
    view: (main) => {
      const L = {};
      const list = resultsList({ caption: 'Results awaiting approval', pick: (e) => e.resultStatus === 'submitted', L,
        empty: { iconName: 'check-circle', title: 'No results to approve', text: 'Results that teachers submit appear here.' } });
      main.append(pageHeader('Result approvals', 'Check marks before they are published to pupils.'), list.el);
      list.reload();
    },
  };
}

export function publicationRoute() {
  return {
    title: 'Result publication',
    view: (main) => {
      const L = {};
      const list = resultsList({ caption: 'Approved and published results', pick: (e) => ['approved', 'published'].includes(e.resultStatus), L,
        empty: { iconName: 'results', title: 'No approved results yet' } });
      main.append(pageHeader('Result publication', 'Pupils see results only after you publish them. Answers can be released separately.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ one examination's results

export function examResultsRoute(ctx) {
  return {
    title: 'Examination results',
    nav: '#/results/approvals',
    view: async (main, { id }) => {
      main.append(loadingState('Loading results…'));
      const [exam, L, results, students, schemes] = await Promise.all([getExam(id), lookups(), listResults(id), listStudents(), getAll('gradingSchemes')]);
      if (!exam) { render(main, pageHeader('Examination not found')); return; }
      const scheme = schemes.find((s) => s.id === exam.gradingSchemeId);
      const byId = new Map(students.map((s) => [s.id, s]));
      const name = (r) => (byId.get(r.studentId) ? fullName(byId.get(r.studentId)) : r.studentId);
      const reload = () => { render(main); examResultsRoute(ctx).view(main, { id }); };
      const P = ctx.profile;
      const btn = (label, fn, variant = '') => h('button', { type: 'button', class: ['btn', variant && `btn--${variant}`], onclick: fn }, label);
      const note = (title, label, submit, run) => formDialog({ title, submitLabel: submit,
        fields: [field({ name: 'note', label, type: 'textarea', rows: 4, required: true, validators: [required(label), maxLength(1000, label)] })],
        onSubmit: async (v) => { await run(v.note); return true; } });

      const actions = [];
      if (exam.resultStatus === 'submitted') {
        actions.push(btn('Approve results', async () => { if (await confirmThen({ title: 'Approve these results?', message: 'They can then be published to pupils.', confirmLabel: 'Approve', run: () => approveResults(P, exam), success: 'Results approved.' })) reload(); }, 'primary'));
      }
      if (['submitted', 'approved'].includes(exam.resultStatus)) {
        actions.push(btn('Return to teacher', async () => { if (await note(`Return results of ${exam.title}`, 'What should the teacher check?', 'Return results', (n) => returnResults(P, exam, n))) { toast.info('Results returned to the teacher.'); reload(); } }));
      }
      if (exam.resultStatus === 'approved') {
        actions.push(btn('Publish', async () => {
          const release = field({ name: 'release', label: 'Also release the correct answers to pupils who sat the examination', type: 'checkbox', value: false,
            hint: 'Leave this unticked if the same questions will be used again.' });
          const ok = await formDialog({ title: `Publish results of ${exam.title}?`, fields: [release], submitLabel: 'Publish results',
            intro: h('p', {}, `${results.length} pupils will see their marks and grades.`),
            onSubmit: async (v) => { await publishResults(P, exam, { releaseAnswers: v.release }); return true; } });
          if (ok) { toast.success('Results published.'); reload(); }
        }, 'primary'));
      }
      if (exam.resultStatus === 'published') {
        actions.push(btn(exam.answersReleased ? 'Hide answers' : 'Release answers', async () => {
          if (await confirmThen({ title: exam.answersReleased ? 'Hide the answers again?' : 'Release the correct answers?', message: exam.answersReleased ? 'Pupils will no longer see the answer key.' : 'Pupils who sat the examination will see the correct answers.', confirmLabel: exam.answersReleased ? 'Hide answers' : 'Release answers',
            run: () => setAnswersReleased(P, exam, !exam.answersReleased), success: 'Saved.' })) reload();
        }));
        actions.push(btn('Unpublish', async () => { if (await confirmThen({ title: 'Withdraw these results?', message: 'Pupils will no longer see them until you publish again.', confirmLabel: 'Unpublish', danger: true, run: () => unpublishResults(P, exam), success: 'Results withdrawn.' })) reload(); }));
      }
      actions.push(btn('Export CSV', () => download(fileName(`${exam.title} results`, 'csv'), toCsv(rows, [
        { label: 'Admission number', value: (r) => r.studentId }, { label: 'Pupil', value: name },
        { label: 'Objective marks', value: (r) => r.autoScore }, { label: 'Teacher marks', value: (r) => r.manualScore },
        { label: 'Total', value: (r) => r.totalScore }, { label: 'Out of', value: (r) => r.maxScore },
        { label: 'Percentage', value: (r) => r.percentage }, { label: 'Grade', value: (r) => r.grade }, { label: 'Remark', value: (r) => r.remark },
        { label: 'Absent', value: (r) => (r.absent ? 'yes' : 'no') }]))));

      const rows = results.sort((a, b) => b.percentage - a.percentage);
      const sum = summarise(rows.filter((r) => !r.absent).map((r) => r.percentage));
      const table = createDataTable({
        caption: `Results of ${exam.title}`, rowKey: (r) => r.id,
        columns: [
          { key: 'name', label: 'Pupil', sortable: true, sortValue: name, render: (r) => [h('span', {}, name(r)), h('span', { class: 'table__secondary' }, r.studentId)] },
          { key: 'autoScore', label: 'Objective', align: 'num', sortable: true },
          { key: 'manualScore', label: 'Teacher-marked', align: 'num', sortable: true },
          { key: 'totalScore', label: `Total /${exam.totalMarks}`, align: 'num', sortable: true },
          { key: 'percentage', label: '%', align: 'num', sortable: true, render: (r) => formatNumber(r.percentage, 1) },
          { key: 'grade', label: 'Grade', sortable: true, render: (r) => (r.absent ? badge('Absent', 'warning') : (r.grade ?? '—')) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (r) => rowActions(rowButton('Correct', name(r), () => correct(r))) },
        ],
        empty: { iconName: 'results', title: 'No results recorded' },
      });
      table.setRows(rows);

      async function correct(r) {
        const f = {
          manualScore: field({ name: 'manualScore', label: 'Teacher-marked score', type: 'number', value: r.manualScore, required: true, attrs: { min: 0, step: '0.5' } }),
          absent: field({ name: 'absent', label: 'Absent (score 0)', type: 'checkbox', value: r.absent }),
          reason: field({ name: 'reason', label: 'Reason for the correction', required: true, validators: [required('Reason'), maxLength(150, 'Reason')] }),
        };
        const ok = await formDialog({
          title: `Correct the mark of ${name(r)}`, fields: Object.values(f), submitLabel: 'Save correction',
          intro: h('p', { class: 'text-sm' }, `Objective (automatically marked) score: ${r.autoScore}. Maximum: ${r.maxScore}. Corrections are recorded in the audit log.`),
          onSubmit: async (v) => { await correctResult(P, r, { manualScore: v.manualScore, absent: v.absent, remarkNote: v.reason }, scheme); return true; },
        });
        if (ok) { toast.success('Mark corrected.'); reload(); }
      }

      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/results/approvals' }, 'Results')), h('li', { 'aria-current': 'page' }, exam.title))),
        pageHeader(`Results: ${exam.title}`, `${L.classes.get(exam.classId)?.name ?? exam.classId} · ${L.subjects.get(exam.subjectId)?.name ?? exam.subjectId} · grading: ${scheme?.name ?? exam.gradingSchemeId}`, actions),
        h('div', { class: 'cluster mb-4' }, resultBadge(exam), exam.answersReleased ? badge('Answers released', 'info') : null),
        exam.reviewNote && alertBox({ type: 'warning', title: 'Note to the teacher', message: exam.reviewNote }),
        h('div', { class: 'grid grid--stats mb-4' },
          statCard({ label: 'Pupils marked', value: String(rows.length), iconName: 'users' }),
          statCard({ label: 'Average', value: sum.mean === null ? '—' : formatPercent(sum.mean, 1), iconName: 'chart' }),
          statCard({ label: 'Highest / lowest', value: sum.count ? `${formatNumber(sum.highest, 1)} / ${formatNumber(sum.lowest, 1)}` : '—', iconName: 'results' }),
          statCard({ label: 'Pass rate (50%+)', value: sum.passRate === null ? '—' : formatPercent(sum.passRate, 0), iconName: 'check-circle' })),
        h('section', { class: 'panel' }, table.el));
    },
  };
}

// ------------------------------------------------------------------ grading schemes

/** Editable table of grade bands (grade, from, to, remark). */
function bandsField(initial) {
  const id = uid('bands');
  const body = h('tbody');
  const error = h('p', { class: 'field__error', id: `${id}-error`, role: 'alert', hidden: true });
  const addRow = (b = { grade: '', min: '', max: '', remark: '' }) => {
    const n = body.children.length + 1;
    const cell = (name, value, attrs) => h('td', {}, h('input', { class: 'input input--sm', name, value: value ?? '', 'aria-label': `${attrs.label} (band ${n})`, ...attrs.input }));
    const tr = h('tr', {},
      cell('grade', b.grade, { label: 'Grade', input: { maxlength: 10 } }),
      cell('min', b.min, { label: 'From %', input: { type: 'number', min: 0, max: 100, step: '0.01' } }),
      cell('max', b.max, { label: 'To %', input: { type: 'number', min: 0, max: 100, step: '0.01' } }),
      cell('remark', b.remark, { label: 'Remark', input: { maxlength: 60 } }),
      h('td', { class: 'actions' }, h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Remove band ${n}`, onclick: () => tr.remove() }, 'Remove')));
    body.append(tr);
  };
  (initial?.length ? initial : [{ grade: '', min: 0, max: 100, remark: '' }]).forEach(addRow);
  const el = h('fieldset', { class: 'field', 'aria-describedby': `${id}-error` },
    h('legend', { class: 'field__label' }, 'Grade bands'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table--compact' },
      h('thead', {}, h('tr', {}, ['Grade', 'From %', 'To %', 'Remark', ''].map((t) => h('th', { scope: 'col' }, t)))), body)),
    h('div', {}, h('button', { type: 'button', class: 'btn btn--sm', onclick: () => addRow() }, 'Add band')), error);
  const api = {
    el, input: el, name: 'bands', label: 'Grade bands',
    get value() {
      return [...body.children].map((tr) => {
        const v = (n) => tr.querySelector(`[name="${n}"]`).value.trim();
        return { grade: v('grade'), min: v('min') === '' ? NaN : Number(v('min')), max: v('max') === '' ? NaN : Number(v('max')), remark: v('remark') || null };
      }).sort((a, b) => b.min - a.min);
    },
    setError(m) { error.textContent = m ?? ''; error.hidden = !m; },
    validate() { const m = validateBands(api.value); api.setError(m); return m; },
  };
  api.input = { focus: () => body.querySelector('input')?.focus() };
  return api;
}

export function gradingRoute() {
  return {
    title: 'Grading schemes',
    view: (main) => {
      const list = createListView({
        caption: 'Grading schemes',
        load: async () => (await getAll('gradingSchemes', { fresh: true })).sort((a, b) => a.name.localeCompare(b.name)),
        searchText: (g) => g.name,
        columns: [
          { key: 'name', label: 'Scheme', sortable: true, render: (g) => [h('span', {}, g.name), g.isDefault ? badge('Default', 'primary') : null] },
          { key: 'levels', label: 'Levels', render: (g) => g.levels.map((l) => `B${l}`).join(', ') },
          { key: 'bands', label: 'Grades', render: (g) => [...g.bands].sort((a, b) => b.min - a.min).map((b) => `${b.grade} (${b.min}–${b.max})`).join(', ') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (g) => rowActions(
            rowButton('Edit', g.name, () => edit(g), { iconName: 'edit' }),
            rowButton('Delete', g.name, () => remove(g), { iconName: 'trash' })) },
        ],
        actions: [headerButton('Add grading scheme', 'plus', () => edit(null))],
        empty: { iconName: 'results', title: 'No grading schemes' },
      });

      async function edit(g) {
        const f = {
          id: field({ name: 'id', label: 'Scheme ID', value: g?.id ?? '', required: true, attrs: { readonly: g ? true : null }, validators: [required('Scheme ID'), (v) => validId(v)] }),
          name: field({ name: 'name', label: 'Name', value: g?.name, required: true, validators: [required('Name'), maxLength(80, 'Name')] }),
          levels: levelsField(g?.levels ?? []),
          isDefault: field({ name: 'isDefault', label: 'Default for these levels', type: 'checkbox', value: g ? g.isDefault : false }),
          bands: bandsField(g?.bands ? [...g.bands].sort((a, b) => b.min - a.min) : null),
        };
        const ok = await formDialog({
          title: g ? `Edit ${g.name}` : 'Add grading scheme', size: 'wide', fields: Object.values(f),
          intro: alertBox({ type: 'info', message: 'Use your school’s or the Ghana Education Service’s official bands. Changes apply to results marked after saving; results already recorded keep their grade.' }),
          onSubmit: async (v) => {
            const data = { name: v.name.trim(), levels: v.levels, isDefault: v.isDefault, bands: v.bands.map((b) => ({ min: b.min, max: b.max, grade: b.grade, remark: b.remark })) };
            if (g) await updateFields('gradingSchemes', g.id, data); else await createWithId('gradingSchemes', v.id, data);
            return true;
          },
        });
        if (ok) { toast.success('Grading scheme saved.'); list.reload(); }
      }

      async function remove(g) {
        if (await isReferenced('exams', 'gradingSchemeId', g.id)) { toast.warning(`${g.name} is used by examinations and cannot be deleted.`); return; }
        if (await confirmThen({ title: `Delete ${g.name}?`, message: 'The grading scheme will be removed.', confirmLabel: 'Delete scheme', danger: true, run: () => removeDoc('gradingSchemes', g.id), success: 'Grading scheme deleted.' })) list.reload();
      }

      main.append(pageHeader('Grading schemes', 'Grade bands used to turn percentages into grades and remarks.'), list.el);
      list.reload();
    },
  };
}

// Reports › Student performance, Class performance, Examination reports, Audit logs.
// Every report can be downloaded as CSV or printed ("Save as PDF" in the browser) — decision D7.
import { h, render, uid } from '../../../core/dom.js';
import { formatDateTime, formatDate, formatNumber } from '../../../core/format.js';
import { summarise } from '../../../core/grading.js';
import { toCsv, download, fileName } from '../../../core/csv.js';
import { createDataTable } from '../../../components/data-table.js';
import { createPagination } from '../../../components/pagination.js';
import { badge, loadingState } from '../../../components/states.js';
import { statCard } from '../../../components/stat-card.js';
import { getAll, getSystem, sortClasses } from '../../../services/reference.js';
import { listExams, RESULT_STATUS } from '../../../services/exams.js';
import { listStudents, fullName, sortName } from '../../../services/people.js';
import { listStudentResults, listClassResults, listAllResults, auditPage, getSchool } from '../../../services/admin-data.js';
import { pageHeader } from '../../portal.js';
import { lookups } from './exams.js';
import { describeAction } from './dashboard.js';

const pct = (n) => (Number.isFinite(n) ? formatNumber(n, 1) : '—');

/** Labelled <select> used in report pickers. */
function picker(label, options, value, onChange, { all = null } = {}) {
  const id = uid('pick');
  const sel = h('select', { class: 'select', id, onchange: (e) => onChange(e.target.value) },
    all !== null ? h('option', { value: '' }, all) : null,
    options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  return { el: h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), sel), sel };
}

/** Header printed above a report (hidden on screen). */
async function printHeading(title, subtitle) {
  const school = await getSchool().catch(() => null);
  return h('div', { class: 'print-only mb-4' },
    h('p', {}, h('strong', {}, school?.name ?? 'School')), h('p', {}, `${title}${subtitle ? ` — ${subtitle}` : ''}`),
    h('p', { class: 'text-sm' }, `Printed ${formatDateTime(new Date())}`));
}

const reportActions = (csv) => [
  h('button', { type: 'button', class: 'btn', onclick: csv }, 'Download CSV'),
  h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Print'),
];

const statusOf = (exam) => (exam ? RESULT_STATUS[exam.resultStatus] ?? exam.resultStatus : '—');

// ------------------------------------------------------------------ student report

export function studentReportRoute() {
  return {
    title: 'Student performance',
    view: async (main) => {
      main.append(loadingState());
      const [students, L, exams, system] = await Promise.all([listStudents(), lookups(), listExams(), getSystem()]);
      const examMap = new Map(exams.map((e) => [e.id, e]));
      const classes = [...L.classes.values()].sort(sortClasses);
      let classId = classes.find((c) => students.some((s) => s.currentClassId === c.id))?.id ?? '';
      let studentId = '';
      const out = h('div');
      const studentBox = h('div');

      const classPick = picker('Class', classes.map((c) => ({ value: c.id, label: c.name })), classId, (v) => { classId = v; studentId = ''; drawStudents(); render(out); });
      function drawStudents() {
        const list = students.filter((s) => s.currentClassId === classId).sort((a, b) => sortName(a).localeCompare(sortName(b)));
        render(studentBox, picker('Pupil', list.map((s) => ({ value: s.id, label: `${fullName(s)} (${s.id})` })), studentId, (v) => { studentId = v; draw(); }, { all: 'Choose a pupil' }).el);
      }

      let drawSeq = 0; // only the latest choice is drawn, even if an older load finishes later
      async function draw() {
        const seq = ++drawSeq;
        if (!studentId) { render(out); return; }
        render(out, loadingState());
        const student = students.find((s) => s.id === studentId);
        const loaded = await listStudentResults(studentId);
        if (seq !== drawSeq) return;
        const rows = loaded
          .map((r) => ({ ...r, exam: examMap.get(r.examId) }))
          .sort((a, b) => (b.exam?.startsAt?.toMillis?.() ?? 0) - (a.exam?.startsAt?.toMillis?.() ?? 0));
        const s = summarise(rows.filter((r) => !r.absent).map((r) => r.percentage));
        const term = (r) => L.terms.get(r.termId)?.name ?? r.termId;
        const table = createDataTable({
          caption: `Results of ${fullName(student)}`, rowKey: (r) => r.id,
          columns: [
            { key: 'exam', label: 'Examination', render: (r) => [h('span', {}, r.exam?.title ?? r.examId), h('span', { class: 'table__secondary' }, formatDate(r.exam?.startsAt))] },
            { key: 'subject', label: 'Subject', render: (r) => L.subjects.get(r.subjectId)?.name ?? r.subjectId },
            { key: 'term', label: 'Term', render: term },
            { key: 'score', label: 'Score', align: 'num', render: (r) => (r.absent ? 'Absent' : `${r.totalScore} / ${r.maxScore}`) },
            { key: 'percentage', label: '%', align: 'num', render: (r) => (r.absent ? '—' : pct(r.percentage)) },
            { key: 'grade', label: 'Grade', render: (r) => r.grade ?? '—' },
            { key: 'status', label: 'Results', render: (r) => (r.published ? badge('Published', 'success') : badge(statusOf(r.exam))) },
          ],
          empty: { iconName: 'results', title: 'No results recorded for this pupil' },
        });
        table.setRows(rows);
        const csv = () => download(fileName(`${student.id} results`, 'csv'), toCsv(rows, [
          { label: 'Admission number', value: () => student.id }, { label: 'Pupil', value: () => fullName(student) },
          { label: 'Examination', value: (r) => r.exam?.title ?? r.examId }, { label: 'Subject', value: (r) => L.subjects.get(r.subjectId)?.name ?? r.subjectId },
          { label: 'Term', value: term }, { label: 'Score', value: (r) => r.totalScore }, { label: 'Out of', value: (r) => r.maxScore },
          { label: 'Percentage', value: (r) => r.percentage }, { label: 'Grade', value: (r) => r.grade }, { label: 'Absent', value: (r) => (r.absent ? 'yes' : 'no') },
          { label: 'Published', value: (r) => (r.published ? 'yes' : 'no') }]));
        const headingS = await printHeading('Student performance', `${fullName(student)} (${student.id}), ${L.classes.get(student.currentClassId)?.name ?? ''}`);
        if (seq !== drawSeq) return;
        render(out,
          headingS,
          h('div', { class: 'cluster mb-4 no-print' }, reportActions(csv)),
          h('div', { class: 'grid grid--stats mb-4' },
            statCard({ label: 'Examinations', value: String(rows.length), iconName: 'exam' }),
            statCard({ label: 'Average', value: s.mean === null ? '—' : `${pct(s.mean)}%`, iconName: 'chart' }),
            statCard({ label: 'Best', value: s.count ? `${pct(s.highest)}%` : '—', iconName: 'results' })),
          h('section', { class: 'panel' }, table.el));
      }

      drawStudents();
      render(main, pageHeader('Student performance', `All recorded results of one pupil, including results not yet published. Current year: ${system?.currentYearId ?? '—'}.`),
        h('div', { class: 'picker-bar mb-4 no-print' }, classPick.el, studentBox), out);
    },
  };
}

// ------------------------------------------------------------------ class report

export function classReportRoute() {
  return {
    title: 'Class performance',
    view: async (main) => {
      main.append(loadingState());
      const [students, L, exams, system] = await Promise.all([listStudents(), lookups(), listExams(), getSystem()]);
      const classes = [...L.classes.values()].sort(sortClasses);
      let classId = classes.find((c) => students.some((s) => s.currentClassId === c.id))?.id ?? classes[0]?.id ?? '';
      let termId = system?.currentTermId ?? '';
      const out = h('div');
      const terms = [...L.terms.values()].sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));

      let drawSeq = 0; // only the latest choice is drawn, even if an older load finishes later
      async function draw() {
        const seq = ++drawSeq;
        render(out, loadingState());
        const cls = L.classes.get(classId);
        const loaded = await listClassResults(classId);
        if (seq !== drawSeq) return;
        const all = loaded.filter((r) => !termId || r.termId === termId);
        const classExams = exams.filter((e) => all.some((r) => r.examId === e.id)).sort((a, b) => (a.startsAt?.toMillis?.() ?? 0) - (b.startsAt?.toMillis?.() ?? 0));
        const pupilIds = new Set([...students.filter((s) => s.currentClassId === classId && s.status === 'active').map((s) => s.id), ...all.map((r) => r.studentId)]);
        const byStudent = new Map(students.map((s) => [s.id, s]));
        const cell = new Map(all.map((r) => [`${r.studentId}|${r.examId}`, r]));
        const rows = [...pupilIds].map((sid) => {
          const mine = all.filter((r) => r.studentId === sid && !r.absent);
          return { id: sid, student: byStudent.get(sid), average: summarise(mine.map((r) => r.percentage)).mean };
        }).sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
        rows.forEach((r, i) => { r.position = r.average === null ? null : i + 1; });
        const examAvg = (e) => summarise(all.filter((r) => r.examId === e.id && !r.absent).map((r) => r.percentage));
        const nameOf = (r) => (r.student ? fullName(r.student) : r.id);
        const short = (e) => `${L.subjects.get(e.subjectId)?.name ?? e.subjectId}: ${e.title}`;

        const table = createDataTable({
          caption: `Results of ${cls?.name ?? classId}`, rowKey: (r) => r.id,
          columns: [
            { key: 'name', label: 'Pupil', sortable: true, sortValue: nameOf, render: (r) => [h('span', {}, nameOf(r)), h('span', { class: 'table__secondary' }, r.id)] },
            ...classExams.map((e) => ({ key: e.id, label: short(e), align: 'num', render: (r) => {
              const x = cell.get(`${r.id}|${e.id}`);
              return !x ? '—' : x.absent ? 'Abs' : pct(x.percentage);
            } })),
            { key: 'average', label: 'Average %', align: 'num', sortable: true, render: (r) => pct(r.average) },
            { key: 'position', label: 'Position', align: 'num', sortable: true, render: (r) => r.position ?? '—' },
          ],
          empty: { iconName: 'users', title: 'No pupils or results for this class' },
        });
        table.setRows(rows);
        const overall = summarise(rows.filter((r) => r.average !== null).map((r) => r.average));
        const csv = () => download(fileName(`${cls?.name ?? classId} class report`, 'csv'), toCsv(rows, [
          { label: 'Admission number', value: (r) => r.id }, { label: 'Pupil', value: nameOf },
          ...classExams.map((e) => ({ label: short(e), value: (r) => { const x = cell.get(`${r.id}|${e.id}`); return !x ? '' : x.absent ? 'absent' : x.percentage; } })),
          { label: 'Average %', value: (r) => (r.average === null ? '' : Math.round(r.average * 10) / 10) }, { label: 'Position', value: (r) => r.position ?? '' }]));
        const headingC = await printHeading('Class performance', `${cls?.name ?? classId}${termId ? `, ${L.terms.get(termId)?.name ?? termId}` : ''}`);
        if (seq !== drawSeq) return;
        render(out,
          headingC,
          h('div', { class: 'cluster mb-4 no-print' }, reportActions(csv)),
          h('div', { class: 'grid grid--stats mb-4' },
            statCard({ label: 'Pupils', value: String(rows.length), iconName: 'users' }),
            statCard({ label: 'Examinations', value: String(classExams.length), iconName: 'exam' }),
            statCard({ label: 'Class average', value: overall.mean === null ? '—' : `${pct(overall.mean)}%`, iconName: 'chart' }),
            statCard({ label: 'Pupils averaging 50%+', value: overall.passRate === null ? '—' : `${overall.passRate}%`, iconName: 'check-circle' })),
          h('section', { class: 'panel mb-4' }, table.el),
          classExams.length ? h('section', { class: 'panel' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Examination averages')),
            h('div', { class: 'panel__body' }, h('ul', { class: 'todo-list' }, classExams.map((e) => {
              const s = examAvg(e);
              return h('li', {}, h('span', {}, short(e)), h('span', {}, `${pct(s.mean)}% average · ${s.count} sat · ${statusOf(e)}`));
            })))) : null);
      }

      render(main, pageHeader('Class performance', 'Each pupil’s percentage per examination, average and position. Includes results not yet published.'),
        h('div', { class: 'picker-bar mb-4 no-print' },
          picker('Class', classes.map((c) => ({ value: c.id, label: c.name })), classId, (v) => { classId = v; draw(); }).el,
          picker('Term', terms.map((t) => ({ value: t.id, label: L.termLabel(t) })), termId, (v) => { termId = v; draw(); }, { all: 'All terms' }).el),
        out);
      draw();
    },
  };
}

// ------------------------------------------------------------------ examination reports

export function examReportRoute() {
  return {
    title: 'Examination reports',
    view: async (main) => {
      main.append(loadingState());
      const [L, exams, results] = await Promise.all([lookups(), listExams(), listAllResults()]);
      const rows = exams.filter((e) => e.resultStatus !== 'none').map((e) => {
        const mine = results.filter((r) => r.examId === e.id);
        return { ...e, s: summarise(mine.filter((r) => !r.absent).map((r) => r.percentage)), absent: mine.filter((r) => r.absent).length };
      }).sort((a, b) => (b.startsAt?.toMillis?.() ?? 0) - (a.startsAt?.toMillis?.() ?? 0));
      const cls = (e) => L.classes.get(e.classId)?.name ?? e.classId;
      const sub = (e) => L.subjects.get(e.subjectId)?.name ?? e.subjectId;
      const table = createDataTable({
        caption: 'Examination statistics', rowKey: (r) => r.id,
        columns: [
          { key: 'title', label: 'Examination', sortable: true, render: (e) => [h('a', { href: `#/results/exam/${encodeURIComponent(e.id)}` }, e.title), h('span', { class: 'table__secondary' }, `${cls(e)} · ${sub(e)} · ${formatDate(e.startsAt)}`)] },
          { key: 'sat', label: 'Sat', align: 'num', sortable: true, sortValue: (e) => e.s.count, render: (e) => String(e.s.count) },
          { key: 'absent', label: 'Absent', align: 'num', render: (e) => String(e.absent) },
          { key: 'mean', label: 'Average %', align: 'num', sortable: true, sortValue: (e) => e.s.mean, render: (e) => pct(e.s.mean) },
          { key: 'median', label: 'Median %', align: 'num', render: (e) => pct(e.s.median) },
          { key: 'range', label: 'High / low', align: 'num', render: (e) => (e.s.count ? `${pct(e.s.highest)} / ${pct(e.s.lowest)}` : '—') },
          { key: 'pass', label: 'Pass rate', align: 'num', sortable: true, sortValue: (e) => e.s.passRate, render: (e) => (e.s.passRate === null ? '—' : `${e.s.passRate}%`) },
          { key: 'status', label: 'Results', render: (e) => statusOf(e) },
        ],
        empty: { iconName: 'results', title: 'No examination has results yet' },
      });
      table.setRows(rows);
      const csv = () => download(fileName('examination report', 'csv'), toCsv(rows, [
        { label: 'Examination', value: (e) => e.title }, { label: 'Class', value: cls }, { label: 'Subject', value: sub },
        { label: 'Date', value: (e) => formatDate(e.startsAt) }, { label: 'Sat', value: (e) => e.s.count }, { label: 'Absent', value: (e) => e.absent },
        { label: 'Average %', value: (e) => (e.s.mean === null ? '' : Math.round(e.s.mean * 10) / 10) }, { label: 'Median %', value: (e) => e.s.median ?? '' },
        { label: 'Highest %', value: (e) => e.s.highest ?? '' }, { label: 'Lowest %', value: (e) => e.s.lowest ?? '' },
        { label: 'Pass rate %', value: (e) => e.s.passRate ?? '' }, { label: 'Results status', value: statusOf }]));
      render(main, pageHeader('Examination reports', 'Statistics for every examination with recorded results (pass mark 50%).', reportActions(csv)),
        await printHeading('Examination reports'), h('section', { class: 'panel' }, table.el));
    },
  };
}

// ------------------------------------------------------------------ audit logs

const TARGET_TYPES = ['users', 'students', 'exams', 'results', 'settings', 'teachingAssignments', 'enrolments', 'system', 'attempts'];

export function auditRoute() {
  return {
    title: 'Audit logs',
    view: async (main) => {
      main.append(loadingState());
      const L = await lookups();
      const staff = [...L.staff.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
      let size = 20;
      let filter = { targetType: '', actorUid: '' };
      let cursors = [null]; // cursor before each page
      let pageIndex = 0;
      let current = { rows: [], last: null, hasMore: false };

      const table = createDataTable({
        caption: 'Audit log entries', rowKey: (r) => r.id,
        columns: [
          { key: 'at', label: 'When', render: (r) => formatDateTime(r.at) },
          { key: 'actor', label: 'By', render: (r) => [h('span', {}, L.staff.get(r.actorUid)?.displayName ?? r.actorUid), h('span', { class: 'table__secondary' }, r.actorRole)] },
          { key: 'action', label: 'Action', render: (r) => h('code', {}, r.action) },
          { key: 'summary', label: 'Details', render: (r) => [h('span', {}, describeAction(r)), h('span', { class: 'table__secondary' }, `${r.targetType} / ${r.targetId}`)] },
        ],
        empty: { iconName: 'activity', title: 'No audit entries match' },
      });
      const pagination = createPagination({
        pageSize: size,
        onPrev: () => { if (pageIndex > 0) { pageIndex -= 1; load(); } },
        onNext: () => { if (current.hasMore) { cursors[pageIndex + 1] = current.last; pageIndex += 1; load(); } },
        onPageSize: (n) => { size = n; reset(); },
      });

      let loadSeq = 0; // ignore a page that arrives after a newer request
      async function load() {
        const seq = ++loadSeq;
        table.setLoading();
        try {
          const page = await auditPage({ size, after: cursors[pageIndex], ...filter });
          if (seq !== loadSeq) return;
          current = page;
          table.setRows(current.rows);
          const from = pageIndex * size;
          pagination.update({ from: current.rows.length ? from + 1 : 0, to: from + current.rows.length, hasPrev: pageIndex > 0, hasNext: current.hasMore });
        } catch (err) {
          console.error(err);
          table.setError(load);
        }
      }
      function reset() { cursors = [null]; pageIndex = 0; load(); }

      const csv = () => download(fileName('audit log page', 'csv'), toCsv(current.rows, [
        { label: 'When (GMT)', value: (r) => r.at?.toDate?.().toISOString() ?? '' }, { label: 'Actor', value: (r) => L.staff.get(r.actorUid)?.displayName ?? r.actorUid },
        { label: 'Role', value: (r) => r.actorRole }, { label: 'Action', value: (r) => r.action }, { label: 'Target type', value: (r) => r.targetType },
        { label: 'Target', value: (r) => r.targetId }, { label: 'Summary', value: (r) => r.summary ?? '' }]));

      const typePick = picker('Record type', TARGET_TYPES.map((t) => ({ value: t, label: t })), '', (v) => { filter = { targetType: v, actorUid: '' }; actorPick.sel.value = ''; reset(); }, { all: 'All' });
      const actorPick = picker('Done by', staff.map((s) => ({ value: s.id, label: s.displayName })), '', (v) => { filter = { targetType: '', actorUid: v }; typePick.sel.value = ''; reset(); }, { all: 'Anyone' });
      render(main,
        pageHeader('Audit logs', 'Append-only record of sensitive changes. Entries cannot be edited or deleted.', [h('button', { type: 'button', class: 'btn', onclick: csv }, 'Download this page (CSV)')]),
        h('section', { class: 'panel' },
          h('div', { class: 'toolbar' }, typePick.el, actorPick.el,
            h('p', { class: 'text-sm text-muted' }, 'Filter by record type or by person (one at a time).')),
          table.el, pagination.el));
      load();
    },
  };
}

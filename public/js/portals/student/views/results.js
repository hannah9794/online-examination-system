// Student Results › My results (and one result), Subject performance, Summary; Settings › Profile.
// Only published results are readable (Security Rules). Correct answers appear only when the
// school has released them; no marks are worked out in the pupil's browser.
import { h, render, icon } from '../../../core/dom.js';
import { formatDate, formatDateTime, formatPercent, formatNumber, plural } from '../../../core/format.js';
import { subjectPerformance, overallSummary } from '../../../core/student-exams.js';
import { emptyState, errorState, loadingState, badge, alertBox } from '../../../components/states.js';
import { createDataTable } from '../../../components/data-table.js';
import { barChart } from '../../../components/bar-chart.js';
import { renderQuestion, typeLabel } from '../../../components/question-view.js';
import { getSchoolPublic } from '../../../services/settings.js';
import { EXAM_TYPES } from '../../../services/exams.js';
import {
  studentScope, listMyExams, listMyResults, getMyResult, getMyExam, getMyAttempt, getReleasedReview, getMedia,
} from '../../../services/student.js';
import { pageHeader } from '../../portal.js';

const ALL = '';
/** A table (first child: its caption) that scrolls sideways inside its panel on small screens. */
const tableIn = (...kids) => h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': kids[0]?.textContent ?? 'Table' },
  h('table', { class: 'table' }, ...kids));
const scoreText = (r) => (r.absent ? 'Absent' : `${formatNumber(r.totalScore, Number.isInteger(r.totalScore) ? 0 : 1)} / ${r.maxScore}`);

/** Published results with exam titles (exam metadata the pupil may read). */
async function loadResults(ctx) {
  const [S, results, exams] = await Promise.all([studentScope(ctx), listMyResults(ctx.profile), listMyExams(ctx.profile)]);
  const examOf = new Map(exams.map((e) => [e.id, e]));
  const rows = results.map((r) => ({ ...r, exam: examOf.get(r.examId) ?? null }))
    .sort((a, b) => (b.exam?.startsAt?.toMillis?.() ?? 0) - (a.exam?.startsAt?.toMillis?.() ?? 0));
  return { S, rows };
}

/** Term picker (terms that have results, plus "All terms"); calls onChange(termId). */
function termPicker(S, rows, value, onChange) {
  const termIds = [...new Set(rows.map((r) => r.termId))];
  const ordered = S.terms.filter((t) => termIds.includes(t.id));
  const select = h('select', { class: 'select', id: 'term', onchange: (e) => onChange(e.target.value) },
    h('option', { value: ALL, selected: value === ALL }, 'All terms'),
    ordered.map((t) => h('option', { value: t.id, selected: t.id === value }, S.termLabel(t.id))));
  return h('div', { class: 'field field--inline no-print' }, h('label', { class: 'field__label', for: 'term' }, 'Term'), select);
}
const defaultTerm = (S, rows) => (rows.some((r) => r.termId === S.term?.id) ? S.term.id : ALL);

function failed(main, title, retry) {
  render(main, pageHeader(title), errorState({ onRetry: () => { render(main); retry(); } }));
}

const NO_RESULTS = { iconName: 'results', title: 'No results yet', text: 'Your results appear here after your teacher marks them and the school publishes them.' };

// ------------------------------------------------------------------ my results

export function myResultsRoute(ctx) {
  const route = {
    title: 'My results',
    view: async (main) => {
      main.append(pageHeader('My results'), loadingState());
      let S, rows;
      try { ({ S, rows } = await loadResults(ctx)); } catch (err) { console.error(err); failed(main, 'My results', () => route.view(main)); return; }
      let term = defaultTerm(S, rows);
      const table = createDataTable({
        caption: 'My published results',
        columns: [
          { key: 'exam', label: 'Examination', render: (r) => [h('a', { href: `#/results/view/${encodeURIComponent(r.examId)}` }, r.exam?.title ?? `${S.subjectName(r.subjectId)} examination`), h('span', { class: 'table__secondary' }, `${S.subjectName(r.subjectId)} · ${r.exam ? formatDate(r.exam.startsAt) : S.termLabel(r.termId)}`)] },
          { key: 'result', label: 'Result', render: (r) => [
            h('span', { class: 'nowrap' }, r.absent ? 'Absent' : `${scoreText(r)} · ${formatPercent(r.percentage)}`),
            h('span', { class: 'table__secondary' }, [r.grade ? `Grade ${r.grade}` : null, r.remark].filter(Boolean).join(' · ') || '—')] },
        ],
        rowKey: (r) => r.id,
        empty: NO_RESULTS,
      });
      const draw = () => table.setRows(rows.filter((r) => term === ALL || r.termId === term));
      render(main, pageHeader('My results', 'Your marks for each examination, once the school has published them.'),
        rows.length ? h('div', { class: 'stack' }, termPicker(S, rows, term, (v) => { term = v; draw(); }), h('section', { class: 'panel' }, table.el)) : emptyState(NO_RESULTS));
      draw();
    },
  };
  return route;
}

// ------------------------------------------------------------------ one result

export function resultDetailRoute(ctx) {
  return {
    title: 'Result',
    nav: '#/results',
    view: async (main, { id }) => {
      main.append(loadingState());
      let S, result, exam, attempt;
      try {
        [S, result, exam, attempt] = await Promise.all([
          studentScope(ctx), getMyResult(ctx.profile, id).catch(() => null), getMyExam(id).catch(() => null), getMyAttempt(ctx.profile, id).catch(() => null),
        ]);
      } catch (err) { console.error(err); failed(main, 'Result', () => resultDetailRoute(ctx).view(main, { id })); return; }
      if (!result) {
        render(main, pageHeader('Result not available'), h('p', {}, 'This result has not been published yet. ', h('a', { href: '#/results' }, 'Back to my results'), '.'));
        return;
      }
      const title = exam?.title ?? `${S.subjectName(result.subjectId)} examination`;
      const released = Boolean(exam?.answersReleased && exam?.resultStatus === 'published');
      let review = null;
      if (released && attempt) {
        try { review = await getReleasedReview(id); } catch { review = null; }
      }

      const per = result.perQuestion ?? {};
      const questions = review?.paper?.questions ?? [];
      const order = questions.length ? questions.map((q) => q.qid) : Object.keys(per);
      const media = new Map();
      for (const mid of [...new Set(questions.map((q) => q.mediaId).filter(Boolean))]) media.set(mid, await getMedia(mid).catch(() => null));

      const marksOf = (qid) => {
        const p = per[qid];
        return p ? `${formatNumber(p.awarded, Number.isInteger(p.awarded) ? 0 : 1)} / ${p.max}` : '—';
      };
      const big = (label, value) => h('div', { class: 'result-figure' }, h('span', { class: 'result-figure__label' }, label), h('span', { class: 'result-figure__value' }, value));

      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/results' }, 'My results')), h('li', { 'aria-current': 'page' }, title))),
        pageHeader(title, `${S.subjectName(result.subjectId)} · ${exam ? `${EXAM_TYPES[exam.type] ?? 'Examination'} · ${formatDate(exam.startsAt)}` : S.termLabel(result.termId)}`),
        h('section', { class: 'panel' }, h('div', { class: 'panel__body result-figures' },
          big('Score', scoreText(result)),
          big('Percent', result.absent ? '—' : formatPercent(result.percentage)),
          big('Grade', result.grade ?? '—'),
          result.remark ? big('Remark', result.remark) : null)),
        result.absent ? h('div', { class: 'mt-4' }, alertBox({ type: 'warning', message: 'You were marked absent for this examination. Talk to your class teacher if this is wrong.' })) : null,
        order.length && !result.absent ? h('section', { class: 'panel mt-4' },
          h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Marks for each question')),
          released && review?.paper
            ? h('div', { class: 'panel__body stack' },
              h('p', { class: 'text-sm text-muted' }, 'The school has released the correct answers. Your answer is filled in; the correct answer is marked.'),
              h('ol', { class: 'review-list' }, questions.map((q, i) => h('li', { class: 'review-item' },
                h('div', { class: 'review-item__head' }, h('span', {}, typeLabel(q.type)), h('strong', {}, `Marks: ${marksOf(q.qid)}`)),
                renderQuestion(q, { number: i + 1, media: q.mediaId ? media.get(q.mediaId) : null, answer: attempt?.answers?.[q.qid] ?? null, readOnly: true, key: review.key?.[q.qid] ?? null }),
                per[q.qid]?.comment ? h('p', { class: 'review-item__comment' }, h('strong', {}, 'Teacher’s comment: '), per[q.qid].comment) : null))))
            : h('div', { class: 'panel__body stack' },
              h('p', { class: 'text-sm text-muted' }, 'The questions and correct answers are shown here only if the school releases them.'),
              tableIn( h('caption', { class: 'visually-hidden' }, 'Marks for each question'),
                h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Question'), h('th', { scope: 'col', class: 'num' }, 'Marks'), h('th', { scope: 'col' }, 'Teacher’s comment'))),
                h('tbody', {}, order.map((qid, i) => h('tr', {}, h('th', { scope: 'row' }, `Question ${i + 1}`), h('td', { class: 'num' }, marksOf(qid)), h('td', {}, per[qid]?.comment || '—'))))))) : null);
    },
  };
}

// ------------------------------------------------------------------ subject performance

export function subjectPerformanceRoute(ctx) {
  const route = {
    title: 'Subject performance',
    view: async (main) => {
      main.append(pageHeader('Subject performance'), loadingState());
      let S, rows;
      try { ({ S, rows } = await loadResults(ctx)); } catch (err) { console.error(err); failed(main, 'Subject performance', () => route.view(main)); return; }
      if (!rows.length) { render(main, pageHeader('Subject performance'), emptyState(NO_RESULTS)); return; }
      let term = defaultTerm(S, rows);
      const body = h('div', { class: 'stack' });
      const draw = () => {
        const perf = subjectPerformance(rows.filter((r) => term === ALL || r.termId === term))
          .sort((a, b) => S.subjectName(a.subjectId).localeCompare(S.subjectName(b.subjectId)));
        render(body, perf.length ? [
          h('section', { class: 'panel' }, h('div', { class: 'panel__body' }, barChart({
            caption: `My average in each subject (${term === ALL ? 'all terms' : S.termLabel(term)})`,
            rows: perf.map((p) => ({ label: S.subjectName(p.subjectId), value: p.average, details: [plural(p.count, 'examination'), `Best ${formatPercent(p.best)}`] })),
            reference: { value: 50, label: 'Pass mark' },
            valueLabel: 'My average %',
          }))),
          h('section', { class: 'panel' }, tableIn(
            h('caption', { class: 'visually-hidden' }, 'Subject performance'),
            h('thead', {}, h('tr', {}, ['Subject', 'Examinations', 'Average', 'Best', 'Lowest', 'Latest grade'].map((t, i) => h('th', { scope: 'col', class: i && i < 5 ? 'num' : null }, t)))),
            h('tbody', {}, perf.map((p) => h('tr', {},
              h('th', { scope: 'row' }, S.subjectName(p.subjectId)),
              h('td', { class: 'num' }, `${p.count}${p.absent ? ` (${p.absent} absent)` : ''}`),
              h('td', { class: 'num' }, formatPercent(p.average, 1)),
              h('td', { class: 'num' }, formatPercent(p.best)),
              h('td', { class: 'num' }, formatPercent(p.lowest)),
              h('td', {}, p.latest.grade ?? '—')))))),
        ] : emptyState({ ...NO_RESULTS, title: 'No results in this term' }));
      };
      render(main, pageHeader('Subject performance', 'How you are doing in each subject, from your published results.'),
        h('div', { class: 'stack' }, termPicker(S, rows, term, (v) => { term = v; draw(); }), body));
      draw();
    },
  };
  return route;
}

// ------------------------------------------------------------------ summary

export function resultsSummaryRoute(ctx) {
  const route = {
    title: 'Results summary',
    view: async (main) => {
      main.append(pageHeader('Results summary'), loadingState());
      let S, rows, school;
      try {
        [{ S, rows }, school] = await Promise.all([loadResults(ctx), getSchoolPublic()]);
      } catch (err) { console.error(err); failed(main, 'Results summary', () => route.view(main)); return; }
      if (!rows.length) { render(main, pageHeader('Results summary'), emptyState(NO_RESULTS)); return; }
      let term = defaultTerm(S, rows);
      const body = h('div', { class: 'stack' });
      const draw = () => {
        const set = rows.filter((r) => term === ALL || r.termId === term);
        const sum = overallSummary(set);
        const fig = (label, value, meta = null) => h('div', { class: 'stat' }, h('span', { class: 'stat__label' }, label), h('span', { class: 'stat__value' }, value), meta && h('span', { class: 'stat__meta' }, meta));
        render(body,
          h('div', { class: 'print-only' }, h('p', {}, h('strong', {}, school?.name ?? 'School'), ' — Results summary'),
            h('p', {}, `${ctx.profile.displayName} (${ctx.profile.studentId}) · ${S.myClass?.name ?? ''} · ${term === ALL ? 'All terms' : S.termLabel(term)}`)),
          h('div', { class: 'grid grid--stats' },
            fig('Examinations', String(sum.count)),
            fig('Overall average', formatPercent(sum.average, 1)),
            fig('Best subject', sum.best ? S.subjectName(sum.best.subjectId) : '—', sum.best ? formatPercent(sum.best.average, 1) : null),
            fig('Needs most practice', sum.weakest ? S.subjectName(sum.weakest.subjectId) : '—', sum.weakest ? formatPercent(sum.weakest.average, 1) : null)),
          h('section', { class: 'panel' }, tableIn(
            h('caption', { class: 'visually-hidden' }, 'Results by subject'),
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Subject'), h('th', { scope: 'col', class: 'num' }, 'Examinations'), h('th', { scope: 'col', class: 'num' }, 'Average'), h('th', { scope: 'col' }, 'Latest grade'))),
            h('tbody', {}, sum.subjects.map((p) => h('tr', {}, h('th', { scope: 'row' }, S.subjectName(p.subjectId)), h('td', { class: 'num' }, String(p.count)),
              h('td', { class: 'num' }, formatPercent(p.average, 1)), h('td', {}, p.latest.grade ?? '—')))))),
          h('p', { class: 'text-sm text-muted' }, `Absent examinations count as 0%. Printed ${formatDateTime(new Date())}.`));
      };
      render(main, pageHeader('Results summary', 'Your overall results. You can print this page.',
        [h('button', { type: 'button', class: 'btn no-print', onclick: () => window.print() }, icon('file', { size: 'sm' }), 'Print')]),
        h('div', { class: 'stack' }, termPicker(S, rows, term, (v) => { term = v; draw(); }), body));
      draw();
    },
  };
  return route;
}

// ------------------------------------------------------------------ profile

export function studentProfileRoute(ctx) {
  return {
    title: 'Profile',
    view: async (main) => {
      main.append(pageHeader('Profile'), loadingState());
      let S;
      try { S = await studentScope(ctx); } catch (err) { console.error(err); failed(main, 'Profile', () => studentProfileRoute(ctx).view(main)); return; }
      const r = S.record;
      const p = ctx.profile;
      const login = String(p.email ?? '').endsWith('@students.bsems.invalid') ? p.email.split('@')[0] : p.email;
      const row = (label, value) => (value ? [h('dt', {}, label), h('dd', {}, value)] : null);
      render(main,
        pageHeader('Profile', 'Your details at school.'),
        h('section', { class: 'panel panel--narrow' }, h('div', { class: 'panel__body stack' },
          h('dl', { class: 'details' },
            row('Name', r ? [r.firstName, r.otherNames, r.lastName].filter(Boolean).join(' ') : p.displayName),
            row('Admission number', p.studentId),
            row('Class', S.myClass?.name ?? '—'),
            row('Sign-in name', login),
            row('Guardian', r?.guardianName),
            row('Guardian’s phone', r?.guardianPhone),
            row('Role', badge('Student', 'primary'))),
          alertBox({ type: 'info', message: 'If any of these details are wrong, tell your class teacher or the school office. They will correct them.' }),
          h('div', {}, h('a', { class: 'btn', href: '#/settings/password' }, icon('key', { size: 'sm' }), 'Change my password')))));
    },
  };
}

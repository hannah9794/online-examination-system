// Student dashboard and Examinations › Available now, Upcoming, History, plus one exam's details.
// Large text and simple cards for younger pupils (D14). Start/Continue opens the exam room (exam.html).
import { h, render, icon } from '../../../core/dom.js';
import { formatDateTime, formatPercent, plural } from '../../../core/format.js';
import { classifyExams, isAssigned, ATTEMPT_LABEL } from '../../../core/student-exams.js';
import { emptyState, errorState, loadingState, badge, alertBox } from '../../../components/states.js';
import { EXAM_TYPES } from '../../../services/exams.js';
import { announcementsFor } from '../../../services/announcements.js';
import { studentScope, listMyExams, listMyAttempts, listMyResults, getMyExam, getMyAttempt, getMyResult } from '../../../services/student.js';
import { pageHeader } from '../../portal.js';

const STATE_TONE = { not_started: 'neutral', in_progress: 'primary', submitted: 'success', timed_out: 'warning', missed: 'error' };
const firstName = (profile) => String(profile.displayName ?? '').trim().split(/\s+/)[0] || 'there';

const panel = (title, body, action = null) => h('section', { class: 'panel' },
  h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, title), action), h('div', { class: 'panel__body' }, body));

/** Everything the exam pages need, in one go. */
async function loadExams(ctx) {
  const [S, exams, attempts, results] = await Promise.all([
    studentScope(ctx), listMyExams(ctx.profile), listMyAttempts(ctx.profile), listMyResults(ctx.profile),
  ]);
  return { S, results, ...classifyExams(exams.filter((e) => isAssigned(e, ctx.profile.studentId)), attempts, results) };
}

function resultText(r) {
  if (!r) return null;
  if (r.absent) return 'Absent';
  return `${r.totalScore} / ${r.maxScore} · ${formatPercent(r.percentage)}${r.grade ? ` · Grade ${r.grade}` : ''}`;
}

/** One exam as a card: subject, title, when, how long, status. */
function examCard(e, S, kind) {
  const when = kind === 'upcoming' ? `Opens ${formatDateTime(e.startsAt)}`
    : kind === 'available' ? `Open until ${formatDateTime(e.endsAt)}`
      : e.attempt?.submittedAt ? `Handed in ${formatDateTime(e.attempt.submittedAt)}` : `Was open ${formatDateTime(e.startsAt)}`;
  return h('li', { class: 'exam-card' },
    h('div', { class: 'exam-card__head' },
      h('span', { class: 'exam-card__subject' }, S.subjectName(e.subjectId)),
      kind === 'upcoming' ? badge('Coming up', 'info') : badge(kind === 'available' && e.state === 'not_started' ? 'Open now' : ATTEMPT_LABEL[e.state], kind === 'available' && e.state === 'not_started' ? 'primary' : STATE_TONE[e.state])),
    h('h3', { class: 'exam-card__title' }, e.title),
    h('p', { class: 'exam-card__meta' }, icon('clock', { size: 'sm' }), h('span', {}, when)),
    h('p', { class: 'exam-card__meta' }, h('span', {}, `${e.durationMinutes} minutes · ${plural(e.questionCount, 'question')} · ${plural(e.totalMarks, 'mark')}`)),
    e.result ? h('p', { class: 'exam-card__result' }, h('strong', {}, 'Result: '), resultText(e.result)) : null,
    h('div', { class: 'exam-card__actions' },
      kind === 'available' ? enterLink(e, e.state) : null,
      h('a', { class: 'btn', href: `#/exams/view/${encodeURIComponent(e.id)}`, 'aria-label': `See details of ${e.title}` }, 'See details'),
      e.result ? h('a', { class: 'btn', href: `#/results/view/${encodeURIComponent(e.id)}`, 'aria-label': `See result of ${e.title}` }, 'See result') : null));
}

/** Start or continue in the exam room (a focused page without the portal menu). */
const enterLink = (e, state) => h('a', { class: 'btn btn--primary', href: `/student/exam.html?id=${encodeURIComponent(e.id)}`,
  'aria-label': `${state === 'in_progress' ? 'Continue' : 'Start'} ${e.title}` }, icon('play', { size: 'sm' }), state === 'in_progress' ? 'Continue' : 'Start');

const cardList = (items, S, kind, empty) => (items.length
  ? h('ul', { class: 'exam-cards' }, items.map((e) => examCard(e, S, kind)))
  : emptyState(empty));

const EMPTY = {
  available: { iconName: 'exam', title: 'No examination is open now', text: 'When your teacher’s examination opens, it appears here.' },
  upcoming: { iconName: 'calendar', title: 'Nothing coming up', text: 'Examinations that have been planned for your class appear here.' },
  history: { iconName: 'clock', title: 'No past examinations yet', text: 'Examinations you have taken, or that have ended, appear here.' },
};

// ------------------------------------------------------------------ dashboard

export function studentDashboardRoute(ctx) {
  return {
    title: 'Dashboard',
    view: async (main) => {
      main.append(pageHeader(`Hello, ${firstName(ctx.profile)}!`), loadingState());
      let data, notes;
      try {
        [data, notes] = await Promise.all([loadExams(ctx), announcementsFor(ctx.profile, ctx.profile.classId ? [ctx.profile.classId] : [])]);
      } catch (err) {
        console.error(err);
        render(main, pageHeader('Dashboard'), errorState({ onRetry: () => { render(main); studentDashboardRoute(ctx).view(main); } }));
        return;
      }
      const { S, available, upcoming, results } = data;
      const recent = [...results].sort((a, b) => (b.markedAt?.toMillis?.() ?? 0) - (a.markedAt?.toMillis?.() ?? 0)).slice(0, 3);
      const titleOf = new Map([...data.available, ...data.upcoming, ...data.history].map((e) => [e.id, e.title]));
      const sub = [S.myClass?.name, S.term ? S.termLabel(S.term.id) : null].filter(Boolean).join(' · ');

      render(main,
        pageHeader(`Hello, ${firstName(ctx.profile)}!`, sub),
        h('div', { class: 'stack' },
          panel('Open now', cardList(available, S, 'available', EMPTY.available),
            available.length ? badge(plural(available.length, 'examination'), 'primary') : null),
          h('div', { class: 'grid grid--2' },
            panel('Coming up', upcoming.length
              ? h('ul', { class: 'todo-list' }, upcoming.slice(0, 5).map((e) => h('li', {},
                h('span', { class: 'todo-list__main' }, h('strong', {}, e.title), h('span', { class: 'feed__meta' }, `${S.subjectName(e.subjectId)} · ${formatDateTime(e.startsAt)}`)),
                h('a', { href: `#/exams/view/${encodeURIComponent(e.id)}`, 'aria-label': `Details of ${e.title}` }, 'Details'))))
              : emptyState(EMPTY.upcoming), h('a', { href: '#/exams/upcoming' }, 'See all')),
            panel('My latest results', recent.length
              ? h('ul', { class: 'todo-list' }, recent.map((r) => h('li', {},
                h('span', { class: 'todo-list__main' }, h('strong', {}, titleOf.get(r.examId) ?? `${S.subjectName(r.subjectId)} examination`), h('span', { class: 'feed__meta' }, `${S.subjectName(r.subjectId)} · ${resultText(r)}`)),
                h('a', { href: `#/results/view/${encodeURIComponent(r.examId)}`, 'aria-label': `View result of ${titleOf.get(r.examId) ?? S.subjectName(r.subjectId)}` }, 'View'))))
              : emptyState({ iconName: 'results', title: 'No results yet', text: 'Your results appear here after the school publishes them.' }),
              h('a', { href: '#/results' }, 'All results'))),
          panel('Announcements', notes.length
            ? h('ul', { class: 'feed' }, notes.slice(0, 6).map((n) => h('li', {},
              h('strong', {}, n.title), h('span', { class: 'pre-line' }, n.body),
              h('span', { class: 'feed__meta' }, `${n.audienceType === 'class' ? `For ${S.className(n.audienceValue)}` : 'For everyone'} · ${formatDateTime(n.createdAt)}`))))
            : emptyState({ iconName: 'bell', title: 'No announcements', text: 'Messages from your school and teachers appear here.' }))));
    },
  };
}

// ------------------------------------------------------------------ lists

function listRoute(ctx, kind, title, description) {
  const route = {
    title,
    view: async (main) => {
      main.append(pageHeader(title, description), loadingState());
      let data;
      try { data = await loadExams(ctx); } catch (err) {
        console.error(err);
        render(main, pageHeader(title), errorState({ onRetry: () => { render(main); route.view(main); } }));
        return;
      }
      render(main, pageHeader(title, description), cardList(data[kind], data.S, kind, EMPTY[kind]));
    },
  };
  return route;
}

export const availableRoute = (ctx) => listRoute(ctx, 'available', 'Available now', 'Examinations you can take now. Read the instructions before you begin.');
export const upcomingRoute = (ctx) => listRoute(ctx, 'upcoming', 'Upcoming', 'Examinations planned for you, with the time they open.');
export const historyRoute = (ctx) => listRoute(ctx, 'history', 'History', 'Examinations you have taken or that have ended.');

// ------------------------------------------------------------------ one exam

export function examDetailRoute(ctx) {
  return {
    title: 'Examination details',
    nav: '#/exams/available',
    view: async (main, { id }) => {
      main.append(loadingState());
      let S, exam, attempt, result;
      try {
        [S, exam, attempt, result] = await Promise.all([
          studentScope(ctx), getMyExam(id).catch(() => null), getMyAttempt(ctx.profile, id).catch(() => null), getMyResult(ctx.profile, id).catch(() => null),
        ]);
      } catch (err) {
        console.error(err);
        render(main, errorState({ onRetry: () => { render(main); examDetailRoute(ctx).view(main, { id }); } }));
        return;
      }
      if (!exam || !isAssigned(exam, ctx.profile.studentId)) {
        render(main, pageHeader('Examination not found'), h('p', {}, 'This examination is not for you, or it is no longer available. ',
          h('a', { href: '#/exams/available' }, 'Back to my examinations'), '.'));
        return;
      }
      const sorted = classifyExams([exam], attempt ? [attempt] : [], result ? [result] : []);
      const kind = sorted.available.length ? 'available' : sorted.upcoming.length ? 'upcoming' : 'history';
      const item = sorted[kind][0];
      const row = (label, value) => [h('dt', {}, label), h('dd', {}, value)];
      const next = kind === 'available'
        ? h('div', { class: 'stack' },
          alertBox({ type: 'info', title: item.state === 'in_progress' ? 'You have started this examination' : 'This examination is open',
            message: item.state === 'in_progress' ? 'Your time is running. Continue where you stopped.' : 'Read the instructions, then press Start when you are ready.' }),
          h('div', {}, enterLink(exam, item.state)))
        : kind === 'upcoming'
          ? alertBox({ type: 'info', title: 'Not open yet', message: `It opens on ${formatDateTime(exam.startsAt)}. Come back then.` })
          : alertBox({ type: item.state === 'submitted' ? 'success' : 'warning', title: ATTEMPT_LABEL[item.state],
            message: result ? 'Your result has been published.' : item.state === 'missed' ? 'You did not take this examination. Talk to your teacher.' : 'Your result appears when the school publishes it.' });

      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/available' }, 'Examinations')), h('li', { 'aria-current': 'page' }, exam.title))),
        pageHeader(exam.title, `${S.subjectName(exam.subjectId)} · ${EXAM_TYPES[exam.type] ?? 'Examination'}`),
        h('div', { class: 'grid grid--2' },
          h('section', { class: 'panel' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'About this examination')),
            h('div', { class: 'panel__body' }, h('dl', { class: 'details' },
              row('Subject', S.subjectName(exam.subjectId)),
              row('Opens', formatDateTime(exam.startsAt)),
              row('Closes', formatDateTime(exam.endsAt)),
              row('Time allowed', `${exam.durationMinutes} minutes`),
              row('Questions', `${exam.questionCount} (${plural(exam.totalMarks, 'mark')})`),
              row('Status', badge(kind === 'upcoming' ? 'Coming up' : kind === 'available' && item.state === 'not_started' ? 'Open now' : ATTEMPT_LABEL[item.state],
                kind === 'upcoming' ? 'info' : STATE_TONE[item.state])),
              result ? row('Result', resultText(result)) : null))),
          h('section', { class: 'panel' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Instructions')),
            h('div', { class: 'panel__body stack' },
              h('p', { class: 'pre-line' }, exam.instructions || 'Answer all the questions.'),
              h('ul', { class: 'tips' },
                h('li', {}, `You have ${exam.durationMinutes} minutes from when you start, but you cannot start after the examination closes.`),
                h('li', {}, 'Your answers are saved as you go. If the internet stops, keep the page open.'),
                h('li', {}, 'Press “Hand in” when you finish. You cannot change your answers after that.'))))),
        h('div', { class: 'mt-4' }, next),
        result ? h('div', { class: 'mt-4' }, h('a', { class: 'btn btn--primary', href: `#/results/view/${encodeURIComponent(exam.id)}` }, 'See my result')) : null);
    },
  };
}

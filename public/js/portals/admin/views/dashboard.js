// Administrator dashboard: totals, active examinations, pending work, class performance, recent activity.
import { h, render } from '../../../core/dom.js';
import { formatDateTime, plural } from '../../../core/format.js';
import { summarise } from '../../../core/grading.js';
import { statCard } from '../../../components/stat-card.js';
import { barChart } from '../../../components/bar-chart.js';
import { emptyState, errorState, loadingState } from '../../../components/states.js';
import { getAll, getSystem, sortClasses } from '../../../services/reference.js';
import { listExams, windowState } from '../../../services/exams.js';
import { dashboardCounts, listTermResults, recentAudit } from '../../../services/admin-data.js';
import { listStaff } from '../../../services/people.js';
import { pageHeader } from '../../portal.js';

const panel = (title, body, action = null) => h('section', { class: 'panel' },
  h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, title), action),
  h('div', { class: 'panel__body' }, body));

/** Plain-language line for an audit entry. */
export function describeAction(a) {
  const verb = a.action.replace(/^[a-z]+\./, '').replace(/_/g, ' ');
  return a.summary || `${a.targetType} ${a.targetId}: ${verb}`;
}

export function dashboardRoute(ctx) {
  return {
    title: 'Dashboard',
    view: async (main) => {
      main.append(pageHeader('Dashboard', `Welcome, ${ctx.profile.displayName}.`), loadingState('Loading the dashboard…'));
      let data;
      try {
        const system = await getSystem({ fresh: true });
        const [counts, exams, classes, terms, results, audit, staff, years] = await Promise.all([
          dashboardCounts(), listExams(), getAll('classes'), getAll('terms'), listTermResults(system?.currentTermId), recentAudit(8), listStaff(), getAll('academicYears'),
        ]);
        data = { system, counts, exams, classes, terms, results, audit, staff, years };
      } catch (err) {
        console.error(err);
        render(main, pageHeader('Dashboard'), errorState({ onRetry: () => { render(main); dashboardRoute(ctx).view(main); } }));
        return;
      }
      const { system, counts, exams, classes, terms, results, audit, staff, years } = data;
      const yearLabel = years.find((y) => y.id === system?.currentYearId)?.label ?? system?.currentYearId;
      const term = terms.find((t) => t.id === system?.currentTermId);
      const open = exams.filter((e) => windowState(e) === 'open');
      const examsToApprove = exams.filter((e) => e.status === 'submitted');
      const ended = exams.filter((e) => windowState(e) === 'ended');
      const resultsToApprove = exams.filter((e) => e.resultStatus === 'submitted');
      const pendingTotal = counts.pending + examsToApprove.length + resultsToApprove.length;

      // Class averages from approved or published results of the current term (absent pupils excluded).
      const approvedExamIds = new Set(exams.filter((e) => ['approved', 'published'].includes(e.resultStatus)).map((e) => e.id));
      const byClass = new Map();
      for (const r of results) {
        if (r.absent || !approvedExamIds.has(r.examId)) continue;
        if (!byClass.has(r.classId)) byClass.set(r.classId, []);
        byClass.get(r.classId).push(r.percentage);
      }
      const classMap = new Map(classes.map((c) => [c.id, c]));
      const chartRows = [...byClass.entries()]
        .map(([id, pcts]) => {
          const s = summarise(pcts);
          return { label: classMap.get(id)?.name ?? id, value: s.mean, details: [plural(s.count, 'result'), `Pass rate ${s.passRate}%`], cls: classMap.get(id) };
        })
        .sort((a, b) => b.value - a.value);

      const staffMap = new Map(staff.map((s) => [s.id, s]));
      const todo = [
        [counts.pending, 'account request', '#/users/approvals'],
        [examsToApprove.length, 'examination to approve', '#/exams/approvals'],
        [ended.length, 'ended examination to close', '#/exams/live'],
        [resultsToApprove.length, 'result set to approve', '#/results/approvals'],
      ].filter(([n]) => n > 0);

      render(main,
        pageHeader('Dashboard', `Welcome, ${ctx.profile.displayName}. ${term ? `Current term: ${term.name}, ${yearLabel}.` : 'No current term is set.'}`),
        h('div', { class: 'grid grid--stats mb-4' },
          statCard({ label: 'Active pupils', value: counts.students, iconName: 'users', href: '#/users/students' }),
          statCard({ label: 'Active teachers', value: counts.teachers, iconName: 'user', href: '#/users/teachers' }),
          statCard({ label: 'Examinations open now', value: open.length, iconName: 'exam', href: '#/exams/live' }),
          statCard({ label: 'Waiting for you', value: pendingTotal, iconName: 'bell', meta: pendingTotal ? 'See the list below' : 'Nothing pending' })),
        h('div', { class: 'grid grid--2 mb-4' },
          panel('Waiting for your decision', todo.length
            ? h('ul', { class: 'todo-list' }, todo.map(([n, what, href]) => h('li', {}, h('span', {}, plural(n, what)), h('a', { href }, 'Review'))))
            : emptyState({ iconName: 'check-circle', title: 'Nothing waiting', text: 'New requests and submissions appear here.' })),
          panel('Open now', open.length
            ? h('ul', { class: 'todo-list' }, open.map((e) => h('li', {},
              h('span', {}, `${e.title} · ${classMap.get(e.classId)?.name ?? e.classId}`, h('span', { class: 'feed__meta' }, ` closes ${formatDateTime(e.endsAt)}`)),
              h('a', { href: `#/exams/live/${encodeURIComponent(e.id)}`, 'aria-label': `Monitor ${e.title}` }, 'Monitor'))))
            : emptyState({ iconName: 'clock', title: 'No examination is open', text: 'Scheduled examinations appear here while their window is open.' }))),
        h('div', { class: 'grid grid--2' },
          panel(`Performance overview${term ? ` — ${term.name}` : ''}`, chartRows.length
            ? [h('p', { class: 'text-sm text-muted mb-2' }, 'Average score by class, from approved and published results.'),
              barChart({ caption: 'Average score by class', rows: chartRows.sort((a, b) => b.value - a.value || sortClasses(a.cls ?? {}, b.cls ?? {})), reference: { value: 50, label: 'Pass mark' } })]
            : emptyState({ iconName: 'chart', title: 'No approved results this term', text: 'Class averages appear when results are approved.' }),
          h('a', { href: '#/reports/classes', class: 'text-sm' }, 'Class reports')),
          panel('Recent activity', audit.length
            ? h('ul', { class: 'feed' }, audit.map((a) => h('li', {}, h('span', {}, describeAction(a)),
              h('span', { class: 'feed__meta' }, `${staffMap.get(a.actorUid)?.displayName ?? a.actorRole ?? 'Unknown'} · ${formatDateTime(a.at)}`))))
            : emptyState({ iconName: 'activity', title: 'No activity yet' }),
          h('a', { href: '#/reports/audit', class: 'text-sm' }, 'Audit log'))));
    },
  };
}

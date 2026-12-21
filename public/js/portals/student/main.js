// Student portal entry point.
import { startPortal, passwordRoute } from '../portal.js';
import { getAll } from '../../services/reference.js';
import { studentDashboardRoute, availableRoute, upcomingRoute, historyRoute, examDetailRoute } from './views/exams.js';
import { myResultsRoute, resultDetailRoute, subjectPerformanceRoute, resultsSummaryRoute, studentProfileRoute } from './views/results.js';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '#/dashboard' },
  { id: 'exams', label: 'Examinations', icon: 'exam', children: [
    { label: 'Available now', href: '#/exams/available' }, { label: 'Upcoming', href: '#/exams/upcoming' },
    { label: 'History', href: '#/exams/history' }] },
  { id: 'results', label: 'Results', icon: 'results', children: [
    { label: 'My results', href: '#/results' }, { label: 'Subject performance', href: '#/results/subjects' },
    { label: 'Summary', href: '#/results/summary' }] },
  { id: 'settings', label: 'Settings', icon: 'settings', children: [
    { label: 'Profile', href: '#/settings/profile' }, { label: 'Password', href: '#/settings/password' }] },
];

startPortal({
  role: 'student',
  portalLabel: 'Student',
  nav: NAV,
  defaultPath: '/dashboard',
  // Younger pupils (Basic 1–6) get larger text and touch targets (plan D14).
  beforeStart: async (ctx) => {
    const cls = (await getAll('classes').catch(() => [])).find((c) => c.id === ctx.profile.classId);
    document.documentElement.dataset.young = String(Boolean(cls && cls.level <= 6));
  },
  routes: (ctx) => ({
    '/dashboard': studentDashboardRoute(ctx),
    '/exams/available': availableRoute(ctx),
    '/exams/upcoming': upcomingRoute(ctx),
    '/exams/history': historyRoute(ctx),
    '/exams/view/:id': examDetailRoute(ctx),
    '/results': myResultsRoute(ctx),
    '/results/view/:id': resultDetailRoute(ctx),
    '/results/subjects': subjectPerformanceRoute(ctx),
    '/results/summary': resultsSummaryRoute(ctx),
    '/settings/profile': studentProfileRoute(ctx),
    '/settings/password': passwordRoute(ctx),
  }),
});

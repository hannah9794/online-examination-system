// Student portal entry point.
import { startPortal, placeholder, passwordRoute } from '../portal.js';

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

const P = (title, phase, desc) => placeholder(title, phase, desc);

startPortal({
  role: 'student',
  portalLabel: 'Student',
  nav: NAV,
  defaultPath: '/dashboard',
  routes: (ctx) => ({
    '/dashboard': P('Dashboard', 8, 'Your examinations, recent results and announcements.'),
    '/exams/available': P('Available examinations', 8),
    '/exams/upcoming': P('Upcoming examinations', 8),
    '/exams/history': P('Examination history', 8),
    '/results': P('My results', 8),
    '/results/subjects': P('Subject performance', 8),
    '/results/summary': P('Results summary', 8),
    '/settings/profile': P('Profile', 8),
    '/settings/password': passwordRoute(ctx),
  }),
});

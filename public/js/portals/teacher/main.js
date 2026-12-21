// Teacher portal entry point.
import { startPortal, placeholder, passwordRoute } from '../portal.js';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '#/dashboard' },
  { id: 'academics', label: 'Academics', icon: 'academics', children: [
    { label: 'My classes', href: '#/academics/classes' }, { label: 'My subjects', href: '#/academics/subjects' },
    { label: 'Students', href: '#/academics/students' }] },
  { id: 'exams', label: 'Examinations', icon: 'exam', children: [
    { label: 'Question bank', href: '#/exams/questions' }, { label: 'Create question', href: '#/exams/questions/new' },
    { label: 'Create examination', href: '#/exams/new' }, { label: 'Manage examinations', href: '#/exams/manage' },
    { label: 'Scheduling requests', href: '#/exams/requests' }, { label: 'Submissions', href: '#/exams/submissions' },
    { label: 'Manual marking', href: '#/exams/marking' }] },
  { id: 'results', label: 'Results', icon: 'results', children: [
    { label: 'Class results', href: '#/results/classes' }, { label: 'Performance analysis', href: '#/results/analysis' },
    { label: 'Submit for approval', href: '#/results/submit' }] },
  { id: 'settings', label: 'Settings', icon: 'settings', children: [
    { label: 'Profile', href: '#/settings/profile' }, { label: 'Password', href: '#/settings/password' }] },
];

const P = (title, phase, desc) => placeholder(title, phase, desc);

startPortal({
  role: 'teacher',
  portalLabel: 'Teacher',
  nav: NAV,
  defaultPath: '/dashboard',
  routes: (ctx) => ({
    '/dashboard': P('Dashboard', 7, 'Your classes, examinations, submissions to mark and recent results.'),
    '/academics/classes': P('My classes', 7),
    '/academics/subjects': P('My subjects', 7),
    '/academics/students': P('Students', 7),
    '/exams/questions': P('Question bank', 7),
    '/exams/questions/new': P('Create question', 7),
    '/exams/new': P('Create examination', 7),
    '/exams/manage': P('Manage examinations', 7),
    '/exams/requests': P('Scheduling requests', 7),
    '/exams/submissions': P('Submissions', 10),
    '/exams/marking': P('Manual marking', 10),
    '/results/classes': P('Class results', 10),
    '/results/analysis': P('Performance analysis', 10),
    '/results/submit': P('Submit results for approval', 10),
    '/settings/profile': P('Profile', 7),
    '/settings/password': passwordRoute(ctx),
  }),
});

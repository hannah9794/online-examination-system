// Teacher portal entry point.
import { startPortal, placeholder, passwordRoute } from '../portal.js';
import { questionBankRoute, questionEditorRoute } from './views/questions.js';
import { teacherDashboardRoute, myClassesRoute, mySubjectsRoute, studentsRoute } from './views/home.js';
import { profileRoute } from '../profile.js';
import { manageExamsRoute, schedulingRequestsRoute, examBuilderRoute, examPreviewRoute, teacherMonitorRoute } from './views/exams.js';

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
    '/dashboard': teacherDashboardRoute(ctx),
    '/academics/classes': myClassesRoute(ctx),
    '/academics/subjects': mySubjectsRoute(ctx),
    '/academics/students': studentsRoute(ctx),
    '/academics/students/:classId': studentsRoute(ctx),
    '/exams/questions': questionBankRoute(ctx),
    '/exams/questions/new': questionEditorRoute(ctx),
    '/exams/questions/edit/:id': questionEditorRoute(ctx),
    '/exams/new': examBuilderRoute(ctx),
    '/exams/edit/:id': { ...examBuilderRoute(ctx), title: 'Edit examination', nav: '#/exams/manage' },
    '/exams/preview/:id': examPreviewRoute(ctx),
    '/exams/monitor/:id': teacherMonitorRoute(ctx),
    '/exams/manage': manageExamsRoute(ctx),
    '/exams/requests': schedulingRequestsRoute(ctx),
    '/exams/submissions': P('Submissions', 10),
    '/exams/marking': P('Manual marking', 10),
    '/results/classes': P('Class results', 10),
    '/results/analysis': P('Performance analysis', 10),
    '/results/submit': P('Submit results for approval', 10),
    '/settings/profile': profileRoute(ctx),
    '/settings/password': passwordRoute(ctx),
  }),
});

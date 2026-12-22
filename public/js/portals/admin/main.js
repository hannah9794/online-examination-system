// Administrator portal entry point.
import { startPortal, passwordRoute } from '../portal.js';
import { runSetupIfNeeded } from './views/setup.js';
import { approvalsRoute } from './views/approvals.js';
import { classesRoute, subjectsRoute, yearsRoute, termsRoute } from './views/academics.js';
import { enrolmentsRoute, assignmentsRoute } from './views/placement.js';
import { studentsRoute, teachersRoute } from './views/people.js';
import { manageRoute, approvalsRoute as examApprovalsRoute, scheduleRoute, liveRoute, historyRoute, examDetailRoute, monitorRoute } from './views/exams.js';
import { dashboardRoute } from './views/dashboard.js';
import { studentReportRoute, classReportRoute, examReportRoute, auditRoute } from './views/reports.js';
import { schoolRoute, systemRoute, dataRoute, usageRoute, profileRoute } from './views/settings.js';
import { announcementsRoute } from './views/announcements.js';
import { resultApprovalsRoute, examResultsRoute, gradingRoute, publicationRoute } from './views/results.js';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '#/dashboard' },
  { id: 'users', label: 'Users', icon: 'users', children: [
    { label: 'Students', href: '#/users/students' }, { label: 'Teachers', href: '#/users/teachers' },
    { label: 'Account approvals', href: '#/users/approvals' }] },
  { id: 'academics', label: 'Academics', icon: 'academics', children: [
    { label: 'Classes', href: '#/academics/classes' }, { label: 'Subjects', href: '#/academics/subjects' },
    { label: 'Academic years', href: '#/academics/years' }, { label: 'Terms', href: '#/academics/terms' },
    { label: 'Enrolments', href: '#/academics/enrolments' }, { label: 'Teacher assignments', href: '#/academics/assignments' }] },
  { id: 'exams', label: 'Examinations', icon: 'exam', children: [
    { label: 'Manage', href: '#/exams/manage' }, { label: 'Approvals', href: '#/exams/approvals' },
    { label: 'Schedule', href: '#/exams/schedule' }, { label: 'Live monitoring', href: '#/exams/live' }, { label: 'History', href: '#/exams/history' }] },
  { id: 'results', label: 'Results', icon: 'results', children: [
    { label: 'Approvals', href: '#/results/approvals' }, { label: 'Grading schemes', href: '#/results/grading' }, { label: 'Publication', href: '#/results/publication' }] },
  { id: 'reports', label: 'Reports', icon: 'reports', children: [
    { label: 'Student performance', href: '#/reports/students' }, { label: 'Class performance', href: '#/reports/classes' },
    { label: 'Examination reports', href: '#/reports/exams' }, { label: 'Audit logs', href: '#/reports/audit' }] },
  { id: 'announcements', label: 'Announcements', icon: 'bell', href: '#/announcements' },
  { id: 'settings', label: 'Settings', icon: 'settings', children: [
    { label: 'School information', href: '#/settings/school' }, { label: 'System configuration', href: '#/settings/system' },
    { label: 'Data export and recovery', href: '#/settings/data' }, { label: 'Free-tier usage', href: '#/settings/usage' }, { label: 'Profile', href: '#/settings/profile' }, { label: 'Password', href: '#/settings/password' }] },
];

startPortal({
  role: 'admin',
  portalLabel: 'Administrator',
  nav: NAV,
  defaultPath: '/dashboard',
  beforeStart: runSetupIfNeeded,
  routes: (ctx) => ({
    '/dashboard': dashboardRoute(ctx),
    '/users/students': studentsRoute(ctx),
    '/users/teachers': teachersRoute(ctx),
    '/users/approvals': approvalsRoute(ctx),
    '/academics/classes': classesRoute(ctx),
    '/academics/subjects': subjectsRoute(ctx),
    '/academics/years': yearsRoute(ctx),
    '/academics/terms': termsRoute(ctx),
    '/academics/enrolments': enrolmentsRoute(ctx),
    '/academics/assignments': assignmentsRoute(ctx),
    '/exams/manage': manageRoute(ctx),
    '/exams/approvals': examApprovalsRoute(ctx),
    '/exams/schedule': scheduleRoute(ctx),
    '/exams/live': liveRoute(ctx),
    '/exams/live/:id': monitorRoute(ctx),
    '/exams/history': historyRoute(ctx),
    '/exams/view/:id': examDetailRoute(ctx),
    '/results/approvals': resultApprovalsRoute(ctx),
    '/results/exam/:id': examResultsRoute(ctx),
    '/results/grading': gradingRoute(ctx),
    '/results/publication': publicationRoute(ctx),
    '/reports/students': studentReportRoute(ctx),
    '/reports/classes': classReportRoute(ctx),
    '/reports/exams': examReportRoute(ctx),
    '/reports/audit': auditRoute(ctx),
    '/announcements': announcementsRoute(ctx),
    '/settings/school': schoolRoute(ctx),
    '/settings/system': systemRoute(ctx),
    '/settings/data': dataRoute(ctx),
    '/settings/usage': usageRoute(ctx),
    '/settings/profile': profileRoute(ctx),
    '/settings/password': passwordRoute(ctx),
  }),
});

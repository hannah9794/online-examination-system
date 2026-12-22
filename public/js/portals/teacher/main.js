// Teacher portal entry point.
import { startPortal, passwordRoute } from '../portal.js';
import { questionBankRoute, questionEditorRoute } from './views/questions.js';
import { teacherDashboardRoute, myClassesRoute, mySubjectsRoute, studentsRoute } from './views/home.js';
import { profileRoute } from '../profile.js';
import {
  submissionsRoute, examSubmissionsRoute, markingListRoute, markPupilRoute, classResultsRoute, examResultsRoute, analysisRoute, submitRoute,
} from './views/marking.js';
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
    '/exams/submissions': submissionsRoute(ctx),
    '/exams/submissions/:id': examSubmissionsRoute(ctx),
    '/exams/marking': markingListRoute(ctx),
    '/exams/marking/:id/:studentId': markPupilRoute(ctx),
    '/results/classes': classResultsRoute(ctx),
    '/results/exam/:id': examResultsRoute(ctx),
    '/results/analysis': analysisRoute(ctx),
    '/results/analysis/:id': analysisRoute(ctx),
    '/results/submit': submitRoute(ctx),
    '/settings/profile': profileRoute(ctx),
    '/settings/password': passwordRoute(ctx),
  }),
});

// Live monitoring of one examination, shared by the administrator and the teacher who owns it.
// A Firestore listener runs only while this page is open, and can be paused to save reads.
// Times left are device-clock estimates; the Security Rules enforce the real deadline.
import { h, render, icon } from '../core/dom.js';
import { formatDateTime, formatDuration } from '../core/format.js';
import { GRACE_MS, deadlineOf } from '../core/exam-session.js';
import { createDataTable } from '../components/data-table.js';
import { badge, statusBadge, loadingState } from '../components/states.js';
import { statCard } from '../components/stat-card.js';
import { fullName } from '../services/people.js';
import { watchAttempts, timeOutAttempt } from '../services/exams.js';
import { pageHeader } from './portal.js';
import { confirmThen } from './admin/lib.js';

const STATUS_LABEL = { in_progress: 'Writing', submitted: 'Handed in', timed_out: 'Time ran out' };

/**
 * @param {object} ctx portal context (ctx.profile is the viewer)
 * @param {HTMLElement} main
 * @param {{ exam: object, students: object[], className: string, crumbs: Node, subtitle: string,
 *           actions?: Node[], teacherUid?: string|null }} cfg
 * @returns {() => void} cleanup (stops the listener and the clock)
 */
export function mountMonitor(ctx, main, { exam, students, className, crumbs, subtitle, actions = [], teacherUid = null }) {
  const roll = students.filter((s) => s.status === 'active' && s.currentClassId === exam.classId && (!exam.studentIds || exam.studentIds.includes(s.id)));
  const byId = new Map(students.map((s) => [s.id, s]));
  let attempts = [];
  let stop = null;

  const stats = h('div', { class: 'grid grid--stats mb-4', 'aria-live': 'polite' });
  const liveNote = h('span', { class: 'text-sm text-muted', role: 'status' });
  const pauseBtn = h('button', { type: 'button', class: 'btn btn--sm', 'aria-pressed': 'false', onclick: togglePause }, icon('pause', { size: 'sm' }), 'Pause live updates');
  const nameOf = (r) => (r.student ? fullName(r.student) : r.studentId);
  const table = createDataTable({
    caption: 'Pupils and their attempts',
    rowKey: (r) => r.studentId,
    columns: [
      { key: 'name', label: 'Pupil', sortable: true, render: (r) => [h('span', {}, nameOf(r)), h('span', { class: 'table__secondary' }, r.studentId)] },
      { key: 'status', label: 'Status', sortable: true, render: (r) => (r.attempt ? statusBadge(r.attempt.status, STATUS_LABEL[r.attempt.status]) : badge('Not started')) },
      { key: 'progress', label: 'Answered', render: (r) => (r.attempt ? `${Object.keys(r.attempt.answers ?? {}).length} of ${exam.questionCount}` : '—') },
      { key: 'saved', label: 'Last saved', render: (r) => {
        if (!r.attempt) return '—';
        const stale = r.attempt.status === 'in_progress' && Date.now() - (r.attempt.lastSavedAt?.toMillis?.() ?? 0) > 120_000;
        return [h('span', {}, formatDateTime(r.attempt.lastSavedAt)), stale ? h('span', { class: 'table__secondary' }, 'No save for over 2 minutes') : null];
      } },
      { key: 'time', label: 'Time left', render: (r) => {
        if (r.attempt?.status !== 'in_progress') return '—';
        const left = deadlineOf(r.attempt, exam) - Date.now();
        return left > 0 ? formatDuration(left) : 'Time up';
      } },
      { key: 'focus', label: 'Left the page', sortable: true, sortValue: (r) => r.attempt?.focusLossCount ?? 0, render: (r) => (r.attempt ? String(r.attempt.focusLossCount ?? 0) : '—') },
      { key: 'actions', label: 'Actions', align: 'actions', render: (r) => {
        const expired = r.attempt?.status === 'in_progress' && Date.now() > deadlineOf(r.attempt, exam) + GRACE_MS;
        return expired ? h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': `Close attempt of ${nameOf(r)}`, onclick: () => timeout(r) }, 'Close attempt') : null;
      } },
    ],
    empty: { iconName: 'users', title: 'No pupils in this class' },
  });

  async function timeout(r) {
    if (await confirmThen({ title: 'Close this attempt?', message: 'Time is up and the pupil did not hand in. The answers saved so far are kept for marking.', confirmLabel: 'Close attempt', run: () => timeOutAttempt(ctx.profile, r.attempt), success: 'Attempt closed.' })) draw();
  }

  function draw() {
    const map = new Map(attempts.map((a) => [a.studentId, a]));
    const ids = new Set([...roll.map((s) => s.id), ...attempts.map((a) => a.studentId)]);
    const rows = [...ids].map((sid) => ({ studentId: sid, student: byId.get(sid), attempt: map.get(sid) }))
      .sort((a, b) => (a.student?.searchName ?? a.studentId).localeCompare(b.student?.searchName ?? b.studentId));
    const count = (st) => attempts.filter((a) => a.status === st).length;
    render(stats,
      statCard({ label: 'Pupils', value: String(rows.length), iconName: 'users' }),
      statCard({ label: 'Writing now', value: String(count('in_progress')), iconName: 'activity' }),
      statCard({ label: 'Handed in', value: String(count('submitted') + count('timed_out')), iconName: 'check-circle' }),
      statCard({ label: 'Not started', value: String(rows.length - attempts.length), iconName: 'clock' }));
    table.setRows(rows);
  }

  function listen() {
    liveNote.textContent = 'Updating automatically.';
    stop = watchAttempts(exam.id, (rows) => { attempts = rows; draw(); }, (err) => {
      console.error(err);
      table.setError(() => { stop?.(); listen(); });
    }, { teacherUid });
  }
  function togglePause() {
    if (stop) {
      stop(); stop = null;
      liveNote.textContent = 'Live updates paused.';
      pauseBtn.setAttribute('aria-pressed', 'true');
      render(pauseBtn, icon('play', { size: 'sm' }), 'Resume live updates');
    } else {
      listen();
      pauseBtn.setAttribute('aria-pressed', 'false');
      render(pauseBtn, icon('pause', { size: 'sm' }), 'Pause live updates');
    }
  }

  render(main,
    crumbs,
    pageHeader(exam.title, `${className} · ${subtitle}`, actions),
    h('div', { class: 'cluster mb-4' }, pauseBtn, liveNote,
      h('span', { class: 'text-sm text-muted' }, 'Times left are estimates from this device’s clock; the server enforces the real deadline.')),
    stats, h('section', { class: 'panel' }, table.el));
  table.setLoading();
  listen();
  const tick = setInterval(draw, 15_000);
  return () => { stop?.(); clearInterval(tick); };
}

export const monitorLoading = () => loadingState('Loading…');

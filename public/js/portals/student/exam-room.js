// The exam room (Phase 9): /student/exam.html?id={examId}
// Start → answer (palette, flags, review) → hand in, with autosave, a device journal for
// recovery and a timer on server time. The Security Rules enforce the window, the deadline,
// one attempt per pupil and the lock after hand-in; nothing here is trusted for time or marks.
import { h, render, icon } from '../../core/dom.js';
import { requireUser, markActivity } from '../../core/session.js';
import { formatDateTime, formatTime, formatDuration, plural } from '../../core/format.js';
import {
  deadlineOf, timeLeft, arrangePaper, isAnswered, cleanAnswers, progress, recover, referenceCode,
} from '../../core/exam-session.js';
import { renderQuestion } from '../../components/question-view.js';
import { confirmDialog } from '../../components/dialog.js';
import { alertBox, errorState } from '../../components/states.js';
import { getSystem, getAll } from '../../services/reference.js';
import { getMedia } from '../../services/student.js';
import {
  attemptIdOf, readAttempt, readPaper, startAttempt, saveAttempt, syncClock, getExamForPupil,
} from '../../services/attempts.js';

const PORTAL = '/student/#/exams/available';
const main = document.getElementById('main');
const nameEl = document.getElementById('exam-name');
const statusEl = document.getElementById('save-status');
const timerEl = document.getElementById('exam-timer');
const alertEl = document.getElementById('timer-alert');

const examId = new URLSearchParams(location.search).get('id') ?? '';

function screen(...children) {
  render(main, h('div', { class: 'exam-screen' }, ...children));
  main.focus();
}
const backLink = (label = 'Back to my examinations') => h('a', { class: 'btn', href: PORTAL }, icon('arrow-left', { size: 'sm' }), label);

function notAvailable(title, message) {
  timerEl.hidden = true;
  screen(h('h1', {}, title), h('p', {}, message), backLink());
}

// ------------------------------------------------------------------ start-up

async function boot() {
  const { profile } = await requireUser({ role: 'student' });
  document.getElementById('boot')?.remove();
  const classes = await getAll('classes').catch(() => []);
  document.documentElement.dataset.young = String(Boolean(classes.find((c) => c.id === profile.classId)?.level <= 6));

  const exam = examId ? await getExamForPupil(examId).catch(() => null) : null;
  if (!exam || exam.classId !== profile.classId || (exam.studentIds && !exam.studentIds.includes(profile.studentId))) {
    notAvailable('Examination not found', 'This examination is not for you, or it is no longer available.');
    return;
  }
  nameEl.textContent = exam.title;
  document.title = `${exam.title} — BSEMS`;
  const id = attemptIdOf(exam.id, profile.studentId);
  const { attempt } = await readAttempt(id);

  if (attempt && attempt.status !== 'in_progress') { finished(exam, attempt, profile); return; }
  if (attempt) { await resume(exam, attempt, profile); return; }

  const now = Date.now();
  if (exam.status !== 'scheduled' || now >= exam.endsAt.toMillis()) {
    notAvailable('This examination has closed', 'You can no longer start it. Talk to your teacher if you think this is wrong.');
    return;
  }
  ready(exam, profile);
}

/** Before starting: details and one clear Start button (the clock starts on the server). */
function ready(exam, profile) {
  const startBtn = h('button', { type: 'button', class: 'btn btn--primary btn--lg', onclick: start }, icon('play', { size: 'sm' }), 'Start the examination');
  const errorBox = h('div');
  screen(
    h('h1', {}, exam.title),
    h('dl', { class: 'details' },
      h('dt', {}, 'Time allowed'), h('dd', {}, `${exam.durationMinutes} minutes`),
      h('dt', {}, 'Questions'), h('dd', {}, `${exam.questionCount} (${plural(exam.totalMarks, 'mark')})`),
      h('dt', {}, 'Closes'), h('dd', {}, formatDateTime(exam.endsAt))),
    h('section', { class: 'panel' }, h('div', { class: 'panel__body stack' },
      h('h2', { class: 'panel__title' }, 'Instructions'),
      h('p', { class: 'pre-line' }, exam.instructions || 'Answer all the questions.'),
      h('ul', { class: 'tips' },
        h('li', {}, 'Your time starts when you press Start. The timer keeps going even if you close the page.'),
        h('li', {}, 'Your answers are saved as you go. If the internet stops, keep this page open: they are kept on this device and sent when it comes back.'),
        h('li', {}, 'Use Flag to mark a question you want to check again.'),
        h('li', {}, 'Press “Hand in” when you finish. You cannot change your answers after that.')))),
    errorBox,
    h('div', { class: 'cluster' }, backLink('Not now'), startBtn));

  async function start() {
    if (!(await confirmDialog({ title: 'Start now?', message: `You will have ${exam.durationMinutes} minutes. The timer cannot be paused.`, confirmLabel: 'Start' }))) return;
    startBtn.disabled = true;
    try {
      const { attempt, offset } = await startAttempt(profile, exam);
      await run(exam, attempt, profile, { offset, recovered: { answers: {}, flagged: [], current: 0, dirty: false } });
    } catch (err) {
      startBtn.disabled = false;
      const code = err?.code;
      // The rules decide on server time; the device clock is only used to word the message.
      render(errorBox, alertBox({ type: 'error', message: code === 'permission-denied'
        ? `The examination could not be started. It opens at ${formatDateTime(exam.startsAt)} and closes at ${formatDateTime(exam.endsAt)}, or you may have started it already. Reload the page to check.`
        : 'The examination could not be started. Check your internet connection and try again.' }));
      if (code !== 'permission-denied') console.error(err);
    }
  }
}

/** Coming back to an attempt in progress (reload, another device, after a lost connection). */
async function resume(exam, attempt, profile) {
  const journal = readJournal(attempt.id);
  const recovered = recover(attempt, journal);
  const deadline = deadlineOf(attempt, exam);
  try {
    // One save + one read measures the server clock (and stores any unsaved answers from this device).
    const { attempt: fresh, offset } = await syncClock(attempt.id, {
      answers: recovered.answers, flagged: recovered.flagged, saveCount: (attempt.saveCount ?? 0) + 1, focusLossCount: attempt.focusLossCount ?? 0,
    });
    await run(exam, fresh, profile, { offset, recovered: { ...recovered, dirty: false } });
  } catch (err) {
    if (err?.code === 'permission-denied') {
      clearJournal(attempt.id);
      timeUp(exam, attempt, 'Time is up for this examination. The answers saved before the deadline are the ones your teacher will mark.');
    } else {
      console.error(err);
      render(main, errorState({ title: 'The examination could not be opened', text: `Check your internet connection and try again.${deadline ? ` Your time ends at ${formatTime(deadline)}.` : ''}`, onRetry: () => location.reload() }));
    }
  }
}

// ------------------------------------------------------------------ device journal (recovery)

const journalKey = (id) => `bsems.exam.${id}`;
function readJournal(id) {
  try { return JSON.parse(localStorage.getItem(journalKey(id)) ?? 'null'); } catch { return null; }
}
function writeJournal(id, data) {
  try { localStorage.setItem(journalKey(id), JSON.stringify({ ...data, at: Date.now() })); } catch { /* storage full or blocked */ }
}
function clearJournal(id) {
  try { localStorage.removeItem(journalKey(id)); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ the running examination

async function run(exam, attempt, profile, { offset, recovered }) {
  const paper = await readPaper(exam.id);
  if (!paper?.questions?.length) { notAvailable('The question paper is not available', 'Please tell your teacher.'); return; }
  const questions = arrangePaper(paper, exam, profile.studentId);
  const media = new Map();
  await Promise.all([...new Set(questions.map((q) => q.mediaId).filter(Boolean))].map(async (mid) => media.set(mid, await getMedia(mid).catch(() => null))));
  const system = await getSystem().catch(() => null);
  const autosaveMs = Math.min(60, Math.max(5, Number(system?.autosaveSeconds) || 15)) * 1000;

  const deadline = deadlineOf(attempt, exam);
  const state = {
    answers: { ...recovered.answers },
    flagged: [...recovered.flagged],
    current: Math.min(Math.max(0, recovered.current ?? 0), questions.length - 1),
    confirmedCount: attempt.saveCount ?? 0,   // last saveCount the server accepted
    sentCount: attempt.saveCount ?? 0,        // last saveCount sent
    focusLossCount: attempt.focusLossCount ?? 0,
    version: 0, savedVersion: 0,              // local changes vs. what the server has
    saving: false, finished: false, lastSavedAt: attempt.lastSavedAt?.toMillis?.() ?? null,
    view: 'question',
  };
  const dirty = () => state.version !== state.savedVersion;

  // ---- saving
  let timer = null;
  function journal() {
    writeJournal(attempt.id, { answers: state.answers, flagged: state.flagged, current: state.current, baseSaveCount: state.confirmedCount, dirty: dirty() });
  }
  function changed({ soon = false } = {}) {
    state.version += 1;
    journal();
    showStatus();
    clearTimeout(timer);
    timer = setTimeout(save, soon ? 800 : autosaveMs);
  }
  async function save({ submit = false } = {}) {
    clearTimeout(timer);
    if (state.finished) return true;
    if (state.saving) { if (!submit) { timer = setTimeout(save, 1000); return false; } await waitFor(() => !state.saving); }
    if (!dirty() && !submit) return true;
    state.saving = true;
    showStatus();
    const version = state.version;
    state.sentCount += 1;
    const count = state.sentCount;
    try {
      await saveAttempt(attempt.id, { answers: cleanAnswers(questions, state.answers), flagged: state.flagged, saveCount: count, focusLossCount: state.focusLossCount, submit });
      state.confirmedCount = count;
      state.savedVersion = version;
      state.lastSavedAt = Date.now() + offset;
      journal();
      return true;
    } catch (err) {
      if (err?.code === 'permission-denied') { lateRefusal(); return false; }
      console.error(err);
      timer = setTimeout(save, 5_000);
      return false;
    } finally {
      state.saving = false;
      showStatus();
    }
  }
  function showStatus() {
    if (state.finished) { statusEl.textContent = ''; return; }
    let text;
    if (!navigator.onLine) text = 'Offline — your answers are kept on this device';
    else if (state.saving) text = 'Saving…';
    else if (dirty()) text = 'Not saved yet';
    else text = state.lastSavedAt ? `Saved ${formatTime(state.lastSavedAt)}` : 'Saved';
    statusEl.textContent = text;
    statusEl.dataset.state = !navigator.onLine ? 'offline' : state.saving || dirty() ? 'pending' : 'saved';
  }
  addEventListener('online', () => { showStatus(); if (dirty()) save(); });
  addEventListener('offline', showStatus);
  addEventListener('beforeunload', (e) => { if (!state.finished && (dirty() || state.saving)) { journal(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => {
    if (state.finished) return;
    if (document.visibilityState === 'hidden') { state.focusLossCount += 1; changed({ soon: true }); }
  });

  // ---- time
  // While writing, count as active: another open BSEMS tab must not sign the pupil out for inactivity.
  document.documentElement.dataset.examActive = 'true';
  markActivity();
  timerEl.hidden = false;
  const announced = new Set();
  const tick = setInterval(() => {
    if (state.finished) { clearInterval(tick); return; }
    if (Date.now() % 30_000 < 1000) markActivity();
    const left = timeLeft(deadline, Date.now(), offset);
    timerEl.textContent = formatDuration(left);
    timerEl.dataset.warn = left <= 5 * 60_000 ? 'true' : 'false';
    for (const m of [10, 5, 1]) {
      if (left <= m * 60_000 && left > (m - 1) * 60_000 && !announced.has(m)) {
        announced.add(m);
        alertEl.textContent = `${plural(m, 'minute')} left.`;
      }
    }
    if (left <= 0) { clearInterval(tick); autoHandIn(); }
  }, 1000);
  timerEl.textContent = formatDuration(timeLeft(deadline, Date.now(), offset));

  async function autoHandIn() {
    if (state.finished) return;
    const ok = await save({ submit: true });
    if (ok) done(true);
  }
  function lateRefusal() {
    if (state.finished) return;
    state.finished = true;
    document.documentElement.dataset.examActive = 'false';
    clearJournal(attempt.id);
    timeUp(exam, attempt, 'Time is up. Some answers reached the school after the deadline and could not be accepted. The answers saved before the deadline are the ones your teacher will mark.');
  }
  async function done(auto = false) {
    state.finished = true;
    document.documentElement.dataset.examActive = 'false';
    clearInterval(tick);
    clearJournal(attempt.id);
    timerEl.hidden = true;
    showStatus();
    const { attempt: saved } = await readAttempt(attempt.id).catch(() => ({ attempt: null }));
    finished(exam, saved ?? { ...attempt, status: 'submitted', submittedAt: null }, profile, auto);
  }

  // ---- layout
  const palette = h('nav', { class: 'exam-palette', 'aria-label': 'Questions' });
  const questionBox = h('div', { class: 'exam-question' });
  const key = (cls, text) => h('span', { class: 'legend-item' }, h('span', { class: `swatch ${cls}` }), text);
  const legend = h('p', { class: 'exam-palette__legend text-sm text-muted' },
    key('swatch--answered', 'Answered'), key('swatch--flagged', 'Flagged'), key('', 'Not answered'));
  const summary = h('p', { class: 'text-sm', 'aria-live': 'polite' });
  const reviewBtn = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => show('review') }, 'Review and hand in');
  const leaveBtn = h('button', { type: 'button', class: 'btn btn--ghost', onclick: leave }, 'Save and leave');

  function drawPalette() {
    const flags = new Set(state.flagged);
    render(palette, h('ol', { class: 'exam-palette__list' }, questions.map((q, i) => {
      const answered = isAnswered(q, state.answers[q.qid]);
      const flagged = flags.has(q.qid);
      const label = `Question ${i + 1}, ${answered ? 'answered' : 'not answered'}${flagged ? ', flagged' : ''}`;
      return h('li', {}, h('button', {
        type: 'button', class: ['exam-palette__btn', answered && 'is-answered', flagged && 'is-flagged'],
        'aria-label': label, 'aria-current': state.view === 'question' && i === state.current ? 'step' : null,
        onclick: () => go(i),
      }, String(i + 1), flagged ? icon('flag', { size: 'sm' }) : null));
    })));
    const p = progress(questions, state.answers, state.flagged);
    summary.textContent = `${p.answered} of ${p.total} answered${p.flagged ? ` · ${p.flagged} flagged` : ''}`;
  }

  function drawQuestion() {
    const q = questions[state.current];
    const flagged = state.flagged.includes(q.qid);
    const flagBtn = h('button', { type: 'button', class: ['btn', flagged && 'btn--flagged'], 'aria-pressed': String(flagged), onclick: toggleFlag },
      icon('flag', { size: 'sm' }), flagged ? 'Flagged' : 'Flag for review');
    render(questionBox,
      renderQuestion(q, {
        number: state.current + 1,
        media: q.mediaId ? media.get(q.mediaId) : null,
        answer: state.answers[q.qid] ?? null,
        onChange: (value) => { state.answers[q.qid] = value; drawPalette(); changed(); },
      }),
      h('div', { class: 'exam-nav' },
        h('button', { type: 'button', class: 'btn', disabled: state.current === 0, onclick: () => go(state.current - 1) }, icon('arrow-left', { size: 'sm' }), 'Previous'),
        flagBtn,
        state.current < questions.length - 1
          ? h('button', { type: 'button', class: 'btn btn--primary', onclick: () => go(state.current + 1) }, 'Next', icon('arrow-right', { size: 'sm' }))
          : h('button', { type: 'button', class: 'btn btn--primary', onclick: () => show('review') }, 'Review and hand in')),
      h('p', { class: 'exam-keys text-sm text-muted' }, 'Keyboard: Alt + N next, Alt + P previous, Alt + F flag.'));
  }

  function drawReview() {
    const p = progress(questions, state.answers, state.flagged);
    const flags = new Set(state.flagged);
    render(questionBox,
      h('h2', {}, 'Review your answers'),
      p.unanswered || p.flagged
        ? alertBox({ type: 'warning', message: `${plural(p.unanswered, 'question')} not answered${p.flagged ? `, ${p.flagged} flagged` : ''}. You can still go back.` })
        : alertBox({ type: 'success', message: 'You have answered every question.' }),
      h('ol', { class: 'review-checklist' }, questions.map((q, i) => {
        const answered = isAnswered(q, state.answers[q.qid]);
        return h('li', {},
          h('span', {}, `Question ${i + 1}`),
          h('span', { class: 'cluster' }, answered ? h('span', { class: 'badge badge--success' }, 'Answered') : h('span', { class: 'badge badge--warning' }, 'Not answered'),
            flags.has(q.qid) ? h('span', { class: 'badge badge--info' }, 'Flagged') : null),
          h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': `Go to question ${i + 1}`, onclick: () => go(i) }, 'Go to'));
      })),
      h('div', { class: 'exam-nav' },
        h('button', { type: 'button', class: 'btn', onclick: () => go(state.current) }, icon('arrow-left', { size: 'sm' }), 'Back to the questions'),
        h('button', { type: 'button', class: 'btn btn--primary btn--lg', onclick: handIn }, icon('send', { size: 'sm' }), 'Hand in')));
  }

  function show(view) {
    state.view = view;
    if (view === 'review') drawReview(); else drawQuestion();
    drawPalette();
    questionBox.querySelector('h2, h3')?.setAttribute('tabindex', '-1');
    questionBox.querySelector('h2, h3')?.focus();
  }
  function go(i) {
    state.current = Math.min(Math.max(0, i), questions.length - 1);
    journal();
    if (dirty()) save();
    show('question');
  }
  function toggleFlag() {
    const q = questions[state.current];
    state.flagged = state.flagged.includes(q.qid) ? state.flagged.filter((x) => x !== q.qid) : [...state.flagged, q.qid];
    changed();
    show('question');
  }
  async function handIn() {
    if (!navigator.onLine) {
      render(questionBox, alertBox({ type: 'warning', title: 'You are offline', message: 'Your answers are kept on this device. Hand in when the internet comes back. If time runs out first, they are handed in automatically when the connection returns (if it returns within a minute).' }),
        h('div', { class: 'exam-nav' }, h('button', { type: 'button', class: 'btn', onclick: () => show('review') }, 'Back to the review')));
      return;
    }
    const p = progress(questions, state.answers, state.flagged);
    const ok = await confirmDialog({
      title: 'Hand in now?',
      message: p.unanswered || p.flagged
        ? `${plural(p.unanswered, 'question')} not answered and ${p.flagged} flagged. You cannot change your answers after handing in.`
        : 'You cannot change your answers after handing in.',
      confirmLabel: 'Hand in',
    });
    if (!ok) return;
    statusEl.textContent = 'Handing in…';
    if (await save({ submit: true })) done(false);
    else if (!state.finished) render(questionBox, alertBox({ type: 'error', message: 'Your answers could not be handed in yet. Check your internet connection; your answers are kept on this device. Then press Hand in again.' }), h('div', { class: 'exam-nav' }, h('button', { type: 'button', class: 'btn btn--primary', onclick: handIn }, 'Hand in')));
  }
  async function leave() {
    if (dirty()) await save();
    location.href = PORTAL;
  }
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || state.finished) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); go(state.current + 1); }
    else if (k === 'p') { e.preventDefault(); go(state.current - 1); }
    else if (k === 'f' && state.view === 'question') { e.preventDefault(); toggleFlag(); }
  });

  render(main, h('div', { class: 'exam-layout' },
    h('div', { class: 'exam-layout__main' }, recovered.source === 'device'
      ? alertBox({ type: 'info', message: 'Welcome back. Your answers from this device were restored.' }) : null, questionBox),
    h('aside', { class: 'exam-layout__side' }, h('h2', { class: 'exam-side__title' }, 'Questions'), summary, palette, legend, reviewBtn, leaveBtn)));
  showStatus();
  show('question');
}

const waitFor = (cond) => new Promise((resolve) => { const t = setInterval(() => { if (cond()) { clearInterval(t); resolve(); } }, 100); });

// ------------------------------------------------------------------ end states

function finished(exam, attempt, profile, auto = false) {
  timerEl.hidden = true;
  statusEl.textContent = '';
  const timedOut = attempt.status === 'timed_out';
  screen(
    h('div', { class: 'exam-done' }, icon(timedOut ? 'clock' : 'check-circle', { size: 'lg' }),
      h('h1', {}, timedOut ? 'Time ran out' : 'Handed in'),
      h('p', {}, timedOut ? 'This examination was closed when time ran out. The answers saved before then will be marked.'
        : auto ? 'Time is up, so your answers were handed in for you. Well done!' : 'Your answers have been handed in. Well done!')),
    h('dl', { class: 'details' },
      h('dt', {}, 'Examination'), h('dd', {}, exam.title),
      attempt.submittedAt ? [h('dt', {}, 'Handed in at'), h('dd', {}, formatDateTime(attempt.submittedAt))] : null,
      h('dt', {}, 'Reference'), h('dd', {}, h('strong', { class: 'exam-ref' }, referenceCode(attemptIdOf(exam.id, profile.studentId))))),
    h('p', { class: 'text-sm text-muted' }, 'Your teacher marks the examination. You will see your result after the school publishes it.'),
    backLink());
}

function timeUp(exam, attempt, message) {
  timerEl.hidden = true;
  statusEl.textContent = '';
  screen(h('div', { class: 'exam-done' }, icon('clock', { size: 'lg' }), h('h1', {}, 'Time is up'), h('p', {}, message)), backLink());
}

boot().catch((err) => {
  console.error(err);
  render(main, errorState({ title: 'The examination could not be opened', onRetry: () => location.reload() }));
});


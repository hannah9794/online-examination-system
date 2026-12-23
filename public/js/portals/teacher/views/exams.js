// Examinations › Create examination (builder), Manage examinations, Scheduling requests, Preview.
import { h, render, icon } from '../../../core/dom.js';
import { formatDateTime, toAccraInput, fromAccraInput, plural } from '../../../core/format.js';
import { QUESTION_TYPES } from '../../../core/questions.js';
import { createListView } from '../../../components/list-view.js';
import { statusBadge, alertBox, loadingState, emptyState } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { confirmDialog } from '../../../components/dialog.js';
import { friendlyError } from '../../../components/form-dialog.js';
import { renderQuestion } from '../../../components/question-view.js';
import { getAll } from '../../../services/reference.js';
import { fullName, sortName } from '../../../services/people.js';
import { EXAM_STATUS, EXAM_TYPES, RESULT_STATUS } from '../../../services/exams.js';
import {
  listQuestions, listMyExams, getMyExam, getPaperAndKey, saveExam, deleteDraft, questionsOf, listPupils, getImage,
} from '../../../services/teacher.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, confirmThen } from '../../admin/lib.js';
import { teacherScope } from '../scope.js';
import { mountMonitor } from '../../monitor.js';

const STATUS_TONE = { draft: 'draft', submitted: 'pending', approved: 'approved', scheduled: 'scheduled', rejected: 'returned', closed: 'closed', archived: 'archived' };
export const examBadge = (e) => statusBadge(STATUS_TONE[e.status] ?? e.status, EXAM_STATUS[e.status]);
export const windowOf = (s, e) => (s ? `${formatDateTime(s)} – ${formatDateTime(e)}` : '—');
const editable = (e) => ['draft', 'rejected'].includes(e.status);
const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));

function control(label, input, { id, hint = null, required = false } = {}) {
  input.id = id;
  return h('div', { class: 'field' },
    h('label', { class: 'field__label', for: id }, label, required ? h('span', { class: 'field__required', 'aria-hidden': 'true' }, '*') : null),
    input, hint && h('p', { class: 'field__hint' }, hint));
}
const select = (options, value, extra = {}) => h('select', { class: 'select', ...extra }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label)));

// ------------------------------------------------------------------ manage

export function examList(ctx, { caption, pick, empty, columns }) {
  let S;
  const list = createListView({
    caption,
    load: async () => {
      S = await teacherScope(ctx);
      return (await listMyExams(ctx.profile.id)).filter(pick).sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
    },
    searchText: (e) => `${e.title} ${S?.className(e.classId)} ${S?.subjectName(e.subjectId)}`,
    filters: [
      { name: 'status', label: 'Status', options: opts(EXAM_STATUS), test: (e, v) => e.status === v },
      { name: 'type', label: 'Type', options: opts(EXAM_TYPES), test: (e, v) => e.type === v },
    ],
    columns: [
      { key: 'title', label: 'Examination', sortable: true, render: (e) => [h('span', {}, e.title), h('span', { class: 'table__secondary' }, `${S.className(e.classId)} · ${S.subjectName(e.subjectId)} · ${EXAM_TYPES[e.type]}`)] },
      ...columns(() => S),
    ],
    empty,
  });
  return list;
}

export function manageExamsRoute(ctx) {
  return {
    title: 'Manage examinations',
    view: (main) => {
      const list = examList(ctx, {
        caption: 'My examinations', pick: () => true,
        empty: { iconName: 'exam', title: 'No examinations yet', text: 'Create an examination from questions in your bank.' },
        columns: () => [
          { key: 'status', label: 'Status', render: (e) => [examBadge(e), e.resultStatus !== 'none' ? h('span', { class: 'table__secondary' }, `Results: ${RESULT_STATUS[e.resultStatus]}`) : null] },
          { key: 'questions', label: 'Questions', align: 'num', render: (e) => `${e.questionCount} (${plural(e.totalMarks, 'mark')})` },
          { key: 'window', label: 'Window', render: (e) => (e.startsAt ? windowOf(e.startsAt, e.endsAt) : e.proposedStartsAt ? [h('span', {}, windowOf(e.proposedStartsAt, e.proposedEndsAt)), h('span', { class: 'table__secondary' }, 'Requested')] : '—') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (e) => rowActions(
            editable(e) ? h('a', { class: 'btn btn--sm', href: `#/exams/edit/${encodeURIComponent(e.id)}`, 'aria-label': `Edit ${e.title}` }, icon('edit', { size: 'sm' }), 'Edit') : null,
            ['scheduled', 'closed'].includes(e.status) ? h('a', { class: 'btn btn--sm', href: `#/exams/monitor/${encodeURIComponent(e.id)}`, 'aria-label': `Monitor ${e.title}` }, icon('activity', { size: 'sm' }), 'Monitor') : null,
            h('a', { class: 'btn btn--sm', href: `#/exams/preview/${encodeURIComponent(e.id)}`, 'aria-label': `Preview ${e.title}` }, icon('eye', { size: 'sm' }), 'Preview'),
            rowButton('Copy', e.title, () => duplicate(e), { iconName: 'plus' }),
            e.status === 'draft' ? rowButton('Delete', e.title, () => remove(e), { iconName: 'trash' }) : null) },
        ],
      });

      async function duplicate(e) {
        try {
          const { paper } = await getPaperAndKey(e.id);
          const { questions, missing } = await questionsOf(paper);
          const S = await teacherScope(ctx);
          if (!S.teaches(e.classId, e.subjectId)) { toast.warning('You no longer teach this class and subject, so it cannot be copied.'); return; }
          const id = await saveExam(ctx.profile, null, {
            ...e, title: `${e.title} (copy)`.slice(0, 120), yearId: S.system.currentYearId, termId: S.system.currentTermId,
            proposedStartsAt: null, proposedEndsAt: null,
          }, questions);
          toast.success(missing.length ? `Copied as a draft. ${plural(missing.length, 'question')} no longer in the bank ${missing.length === 1 ? 'was' : 'were'} left out.` : 'Copied as a new draft.');
          location.hash = `#/exams/edit/${encodeURIComponent(id)}`;
        } catch (err) {
          if (!err?.userMessage) console.error(err);
          toast.error(friendlyError(err));
        }
      }
      async function remove(e) {
        if (await confirmThen({ title: `Delete ${e.title}?`, message: 'The draft, its question paper and answer key are deleted. Your bank questions are not affected.', confirmLabel: 'Delete draft', danger: true,
          run: () => deleteDraft(e), success: 'Draft deleted.' })) list.reload();
      }

      main.append(pageHeader('Manage examinations', 'Your examinations. Drafts and returned examinations can be edited; an administrator approves and schedules them.',
        [h('a', { class: 'btn btn--primary', href: '#/exams/new' }, icon('plus', { size: 'sm' }), 'Create examination')]), list.el);
      list.reload();
    },
  };
}

export function schedulingRequestsRoute(ctx) {
  return {
    title: 'Scheduling requests',
    view: (main) => {
      const list = examList(ctx, {
        caption: 'Scheduling requests', pick: (e) => ['submitted', 'approved', 'scheduled', 'rejected'].includes(e.status),
        empty: { iconName: 'calendar', title: 'No requests', text: 'Submit an examination for approval with a proposed time; its progress appears here.' },
        columns: () => [
          { key: 'requested', label: 'You asked for', render: (e) => windowOf(e.proposedStartsAt, e.proposedEndsAt) },
          { key: 'decided', label: 'Scheduled for', render: (e) => windowOf(e.startsAt, e.endsAt) },
          { key: 'status', label: 'Status', render: (e) => [examBadge(e), e.status === 'rejected' && e.reviewNote ? h('span', { class: 'table__secondary' }, `Note: ${e.reviewNote}`) : null] },
          { key: 'actions', label: 'Actions', align: 'actions', render: (e) => rowActions(
            e.status === 'rejected' ? h('a', { class: 'btn btn--sm btn--primary', href: `#/exams/edit/${encodeURIComponent(e.id)}`, 'aria-label': `Revise ${e.title}` }, 'Revise') : null,
            h('a', { class: 'btn btn--sm', href: `#/exams/preview/${encodeURIComponent(e.id)}`, 'aria-label': `Preview ${e.title}` }, 'Preview')) },
        ],
      });
      main.append(pageHeader('Scheduling requests', 'The times you proposed and what the administrator decided. Returned examinations show the reason.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ builder

export function examBuilderRoute(ctx) {
  return {
    title: 'Create examination',
    nav: '#/exams/new',
    view: async (main, params = {}) => {
      main.append(loadingState('Loading your classes and questions…'));
      const S = await teacherScope(ctx);
      const [bank, schemes] = await Promise.all([listQuestions(ctx.profile), getAll('gradingSchemes')]);
      let exam = null;
      let picked = [];
      let missing = [];
      if (params.id) {
        exam = await getMyExam(params.id).catch(() => null);
        if (!exam || exam.ownerUid !== ctx.profile.id) { render(main, pageHeader('Examination not found'), h('p', {}, h('a', { href: '#/exams/manage' }, 'Back to my examinations'))); return; }
        if (!editable(exam)) { location.hash = `#/exams/preview/${encodeURIComponent(exam.id)}`; return; }
        const { paper } = await getPaperAndKey(exam.id);
        ({ questions: picked, missing } = await questionsOf(paper));
      }
      if (!S.assignments.length || !S.system?.currentTermId) {
        render(main, pageHeader('Create examination'), emptyState({ iconName: 'class', title: 'You cannot create an examination yet',
          text: !S.assignments.length ? 'An administrator must first assign you a class and subject for the current year.' : 'An administrator must set the current term first.' }));
        return;
      }

      // ---- details
      const pairs = S.assignments.map((a) => ({ value: `${a.classId}|${a.subjectId}`, label: `${S.className(a.classId)} — ${S.subjectName(a.subjectId)}`, a }))
        .sort((x, y) => x.label.localeCompare(y.label, 'en', { numeric: true }));
      const startPair = exam ? `${exam.classId}|${exam.subjectId}` : pairs[0].value;
      const classSubject = select(pairs, startPair, { name: 'classSubject' });
      if (exam && !pairs.some((p) => p.value === startPair)) classSubject.prepend(h('option', { value: startPair, selected: true }, `${S.className(exam.classId)} — ${S.subjectName(exam.subjectId)} (no longer assigned)`));
      const title = h('input', { class: 'input', name: 'title', maxlength: 120, value: exam?.title ?? '' });
      const type = select(opts(EXAM_TYPES), exam?.type ?? 'class_test', { name: 'type' });
      const duration = h('input', { class: 'input', type: 'number', name: 'durationMinutes', min: 5, max: 240, step: 1, value: exam?.durationMinutes ?? 30 });
      const instructions = h('textarea', { class: 'textarea', name: 'instructions', rows: 3, maxlength: 3000 }, exam?.instructions ?? 'Answer all questions. Your answers are saved automatically.');
      const scheme = h('select', { class: 'select', name: 'gradingSchemeId' });
      const shuffleQ = h('input', { type: 'checkbox', name: 'shuffleQuestions', checked: exam ? exam.shuffleQuestions : false });
      const shuffleO = h('input', { type: 'checkbox', name: 'shuffleOptions', checked: exam ? exam.shuffleOptions : true });
      const startAt = h('input', { class: 'input', type: 'datetime-local', name: 'proposedStartsAt', value: toAccraInput(exam?.proposedStartsAt) });
      const endAt = h('input', { class: 'input', type: 'datetime-local', name: 'proposedEndsAt', value: toAccraInput(exam?.proposedEndsAt) });
      const whole = h('input', { type: 'radio', name: 'audience', value: 'class', checked: !exam?.studentIds });
      const some = h('input', { type: 'radio', name: 'audience', value: 'some', checked: Boolean(exam?.studentIds) });
      const pupilBox = h('div', { class: 'checklist__items' });
      let pupils = [];
      const chosenPupils = new Set(exam?.studentIds ?? []);

      const current = () => { const [classId, subjectId] = classSubject.value.split('|'); return { classId, subjectId, level: S.classMap.get(classId)?.level }; };

      function drawSchemes() {
        const { level } = current();
        const fit = schemes.filter((g) => g.levels.includes(level)).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
        const list = fit.length ? fit : schemes;
        const keep = exam?.gradingSchemeId && list.some((g) => g.id === exam.gradingSchemeId) ? exam.gradingSchemeId : list[0]?.id;
        render(scheme, list.map((g) => h('option', { value: g.id, selected: g.id === keep }, g.name)));
      }
      async function drawPupils() {
        const { classId } = current();
        pupils = (await listPupils([classId]).catch(() => [])).filter((p) => p.status === 'active').sort((a, b) => sortName(a).localeCompare(sortName(b)));
        render(pupilBox, pupils.map((p) => h('label', { class: 'choice' },
          h('input', { type: 'checkbox', value: p.id, checked: chosenPupils.has(p.id), onchange: (e) => { e.target.checked ? chosenPupils.add(p.id) : chosenPupils.delete(p.id); } }),
          h('span', {}, `${fullName(p)} (${p.id})`))));
        pupilBox.hidden = !some.checked;
      }
      for (const r of [whole, some]) r.addEventListener('change', () => { pupilBox.hidden = !some.checked; });

      // ---- questions
      const search = h('input', { class: 'input', type: 'search', placeholder: 'Search questions…' });
      const typeFilter = select([{ value: '', label: 'All types' }, ...opts(QUESTION_TYPES)], '');
      const available = h('ul', { class: 'picked-list picked-list--plain', 'aria-label': 'Questions you can add' });
      const pickedList = h('ol', { class: 'picked-list', 'aria-label': 'Questions in this examination' });
      const summary = h('div', { class: 'summary-bar', role: 'status', 'aria-live': 'polite' });
      const stemOf = (q) => (q.stem.length > 110 ? `${q.stem.slice(0, 110)}…` : q.stem);

      // One sentence (in one cell of the list row), and honest when every ready question is already added.
      function emptyPoolText(subjectId, level, filtered, ids) {
        const where = `${S.subjectName(subjectId)}, Basic ${level}`;
        if (filtered) return `No ready questions for ${where} match this search.`;
        const ready = bank.filter((q) => q.subjectId === subjectId && q.level === level && q.status === 'ready');
        return ready.length && ready.every((q) => ids.has(q.id))
          ? `Every ready question for ${where} is already in this examination.`
          : `No ready questions for ${where}.`;
      }

      function drawQuestions() {
        const { subjectId, level } = current();
        const term = search.value.trim().toLowerCase();
        const ids = new Set(picked.map((q) => q.id));
        const pool = bank.filter((q) => q.subjectId === subjectId && q.level === level && q.status === 'ready' && !ids.has(q.id)
          && (!typeFilter.value || q.type === typeFilter.value) && (!term || `${q.stem} ${q.topic ?? ''}`.toLowerCase().includes(term)));
        render(available, pool.length ? pool.slice(0, 100).map((q) => h('li', {},
          h('span', { class: 'text-muted' }, plural(q.marks, 'mark')),
          h('span', {}, stemOf(q), h('span', { class: 'table__secondary' }, [QUESTION_TYPES[q.type], q.topic, q.mediaId ? 'picture' : null].filter(Boolean).join(' · '))),
          h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': `Add: ${stemOf(q)}`, onclick: () => { picked.push(q); drawQuestions(); } }, 'Add')))
          : h('li', { class: 'text-muted' }, h('span', {}, emptyPoolText(subjectId, level, Boolean(term || typeFilter.value), ids), ' ',
            h('a', { href: '#/exams/questions/new' }, 'Write a question'), '.')));
        render(pickedList, picked.map((q, i) => h('li', {},
          h('span', {}, stemOf(q), h('span', { class: 'table__secondary' }, `${QUESTION_TYPES[q.type]} · ${plural(q.marks, 'mark')}${q.status !== 'ready' ? ' · not ready' : ''}`)),
          h('span', { class: 'cluster' },
            h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Move question ${i + 1} up`, disabled: i === 0, onclick: () => { [picked[i - 1], picked[i]] = [picked[i], picked[i - 1]]; drawQuestions(); pickedList.querySelectorAll('li')[i - 1]?.querySelector('button')?.focus(); } }, icon('chevron-up', { size: 'sm' })),
            h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Move question ${i + 1} down`, disabled: i === picked.length - 1, onclick: () => { [picked[i + 1], picked[i]] = [picked[i], picked[i + 1]]; drawQuestions(); } }, icon('chevron-down', { size: 'sm' })),
            h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Remove question ${i + 1}`, onclick: () => { picked.splice(i, 1); drawQuestions(); } }, icon('close', { size: 'sm' }))))));
        if (!picked.length) pickedList.append(h('li', { class: 'text-muted' }, 'No questions yet. Add them from the list.'));
        const total = picked.reduce((n, q) => n + q.marks, 0);
        render(summary, h('strong', {}, plural(picked.length, 'question')), h('span', {}, `${plural(total, 'mark')} in total`), h('span', {}, `${duration.value || '?'} minutes`));
      }
      search.addEventListener('input', drawQuestions);
      typeFilter.addEventListener('change', drawQuestions);
      duration.addEventListener('input', drawQuestions);
      classSubject.addEventListener('change', () => {
        if (picked.length) toast.info('Questions from another subject or level were removed.');
        const { subjectId, level } = current();
        picked = picked.filter((q) => q.subjectId === subjectId && q.level === level);
        chosenPupils.clear();
        drawSchemes(); drawPupils(); drawQuestions();
      });

      // ---- save
      const errorBox = h('div', { tabindex: '-1' });
      function collect() {
        const { classId, subjectId } = current();
        const v = {
          classId, subjectId, title: title.value, type: type.value, durationMinutes: Number(duration.value), instructions: instructions.value,
          gradingSchemeId: scheme.value, shuffleQuestions: shuffleQ.checked, shuffleOptions: shuffleO.checked,
          yearId: exam?.yearId ?? S.system.currentYearId, termId: exam?.termId ?? S.system.currentTermId,
          studentIds: some.checked ? [...chosenPupils].filter((id) => pupils.some((p) => p.id === id)) : null,
          proposedStartsAt: fromAccraInput(startAt.value), proposedEndsAt: fromAccraInput(endAt.value),
        };
        const errs = [];
        if (v.title.trim().length < 3) errs.push(['Title', title, 'Give the examination a title (at least 3 characters).']);
        if (!Number.isInteger(v.durationMinutes) || v.durationMinutes < 5 || v.durationMinutes > 240) errs.push(['Duration', duration, 'The duration must be a whole number of minutes from 5 to 240.']);
        if (!v.gradingSchemeId) errs.push(['Grading scheme', scheme, 'Choose a grading scheme.']);
        if (some.checked && !v.studentIds.length) errs.push(['Pupils', some, 'Choose at least one pupil, or the whole class.']);
        if (Boolean(v.proposedStartsAt) !== Boolean(v.proposedEndsAt)) errs.push(['Proposed time', startAt, 'Give both the proposed opening and closing time, or neither.']);
        else if (v.proposedStartsAt) {
          if (v.proposedStartsAt.getTime() < Date.now()) errs.push(['Proposed time', startAt, 'The proposed opening time is in the past.']);
          else if (v.proposedEndsAt.getTime() < v.proposedStartsAt.getTime() + v.durationMinutes * 60_000) errs.push(['Proposed time', endAt, `The proposed window must be at least ${v.durationMinutes} minutes long.`]);
        }
        return { v, errs };
      }

      async function save(submit) {
        const { v, errs } = collect();
        if (submit && !v.proposedStartsAt) errs.push(['Proposed time', startAt, 'Propose when the examination should take place. The administrator decides the final time.']);
        if (submit && !picked.length) errs.push(['Questions', search, 'Add at least one question.']);
        if (errs.length) {
          render(errorBox, h('div', { class: 'alert alert--error', role: 'alert' }, icon('error'), h('div', { class: 'alert__body' },
            h('strong', { class: 'alert__title' }, 'Please fix the following:'),
            h('ul', {}, errs.map(([label, el, msg]) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); el.focus(); } }, `${label}: `), msg))))));
          errorBox.focus();
          return;
        }
        if (submit && !(await confirmDialog({ title: 'Submit for approval?', confirmLabel: 'Submit',
          message: `${plural(picked.length, 'question')}, ${plural(picked.reduce((n, q) => n + q.marks, 0), 'mark')}. After submitting you cannot change the examination unless the administrator returns it.` }))) return;
        render(errorBox);
        for (const b of [draftBtn, submitBtn]) b.disabled = true;
        try {
          const id = await saveExam(ctx.profile, exam?.id ?? null, v, picked, { submit });
          toast.success(submit ? 'Submitted for approval.' : 'Draft saved.');
          if (submit) location.hash = '#/exams/requests';
          else if (!exam) location.hash = `#/exams/edit/${encodeURIComponent(id)}`;
          else { exam = await getMyExam(id); }
        } catch (err) {
          if (!err?.userMessage) console.error(err);
          render(errorBox, alertBox({ type: 'error', message: friendlyError(err) }));
          errorBox.focus();
        } finally { for (const b of [draftBtn, submitBtn]) b.disabled = false; }
      }
      const draftBtn = h('button', { type: 'button', class: 'btn', onclick: () => save(false) }, 'Save draft');
      const submitBtn = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => save(true) }, 'Submit for approval');
      const previewLink = exam ? h('a', { class: 'btn', href: `#/exams/preview/${encodeURIComponent(exam.id)}` }, icon('eye', { size: 'sm' }), 'Preview saved version') : null;

      const section = (heading, ...body) => h('section', { class: 'panel mb-4' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, heading)), h('div', { class: 'panel__body stack' }, body));
      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/manage' }, 'Examinations')), h('li', { 'aria-current': 'page' }, exam ? exam.title : 'New examination'))),
        pageHeader(exam ? `Edit: ${exam.title}` : 'Create examination', `${S.term ? `${S.term.name}, ${S.yearLabel(S.system.currentYearId)}. ` : ''}Pupils never receive the answers: they are stored separately and used only for marking.`),
        exam?.status === 'rejected' && exam.reviewNote ? alertBox({ type: 'warning', title: 'Returned by the administrator', message: exam.reviewNote }) : null,
        missing.length ? alertBox({ type: 'warning', message: `${plural(missing.length, 'question')} in this examination ${missing.length === 1 ? 'was' : 'were'} deleted from the bank and will be removed when you save.` }) : null,
        errorBox,
        section('1. Details',
          h('div', { class: 'form__row' }, control('Class and subject', classSubject, { id: 'x-cs', required: true }), control('Type', type, { id: 'x-type' })),
          control('Title', title, { id: 'x-title', required: true, hint: 'For example “Basic 6 Mathematics — Class Test 3”.' }),
          h('div', { class: 'form__row' }, control('Duration (minutes)', duration, { id: 'x-duration', required: true }), control('Grading scheme', scheme, { id: 'x-scheme', required: true })),
          control('Instructions for pupils', instructions, { id: 'x-instructions' }),
          h('fieldset', { class: 'field' }, h('legend', { class: 'field__label' }, 'Who sits it'),
            h('div', { class: 'cluster' }, h('label', { class: 'choice' }, whole, h('span', {}, 'The whole class')), h('label', { class: 'choice' }, some, h('span', {}, 'Selected pupils only'))),
            pupilBox),
          h('div', { class: 'cluster' }, h('label', { class: 'choice' }, shuffleQ, h('span', {}, 'Mix up the order of questions for each pupil')),
            h('label', { class: 'choice' }, shuffleO, h('span', {}, 'Mix up the order of answer options')))),
        section('2. Scheduling request',
          h('p', { class: 'text-sm' }, 'Propose a window in Ghana time (GMT). Each pupil gets the full duration from when they start, but cannot start after the window closes. The administrator confirms or changes the time.'),
          h('div', { class: 'form__row' }, control('Opens', startAt, { id: 'x-start' }), control('Closes', endAt, { id: 'x-end' }))),
        section('3. Questions',
          h('div', { class: 'grid grid--2' },
            h('div', { class: 'stack stack--sm' }, h('h3', { class: 'text-sm' }, 'Ready questions for this class and subject'),
              h('div', { class: 'cluster' }, control('Search questions', search, { id: 'x-search' }), control('Type', typeFilter, { id: 'x-qtype' })), available),
            h('div', { class: 'stack stack--sm' }, h('h3', { class: 'text-sm' }, 'In this examination'), pickedList))),
        summary,
        h('div', { class: 'form__actions mt-4' }, h('a', { class: 'btn', href: '#/exams/manage' }, 'Cancel'), previewLink, draftBtn, submitBtn));
      drawSchemes(); drawQuestions(); await drawPupils();
    },
  };
}

// ------------------------------------------------------------------ preview

export function examPreviewRoute(ctx) {
  return {
    title: 'Preview examination',
    nav: '#/exams/manage',
    view: async (main, { id }) => {
      main.append(loadingState());
      const [S, exam] = await Promise.all([teacherScope(ctx), getMyExam(id).catch(() => null)]);
      if (!exam) { render(main, pageHeader('Examination not found'), h('p', {}, h('a', { href: '#/exams/manage' }, 'Back to my examinations'))); return; }
      const { paper, key } = await getPaperAndKey(id);
      const media = new Map(await Promise.all(paper.mediaIds.map(async (m) => [m, await getImage(m).catch(() => null)])));
      const paperBox = h('div', { class: 'paper-preview' });
      const toggle = h('input', { type: 'checkbox', id: 'show-answers', onchange: draw });
      function draw() {
        render(paperBox, paper.questions.length
          ? paper.questions.map((q, i) => renderQuestion(q, { number: i + 1, media: q.mediaId ? media.get(q.mediaId) : null, key: toggle.checked ? key[q.qid] : null }))
          : emptyState({ iconName: 'question', title: 'No questions in this examination yet' }));
      }
      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/manage' }, 'Examinations')), h('li', { 'aria-current': 'page' }, `Preview: ${exam.title}`))),
        pageHeader(exam.title, `${S.className(exam.classId)} · ${S.subjectName(exam.subjectId)} · ${exam.durationMinutes} minutes · ${plural(exam.totalMarks, 'mark')}`,
          [examBadge(exam), editable(exam) ? h('a', { class: 'btn', href: `#/exams/edit/${encodeURIComponent(exam.id)}` }, 'Edit') : null, h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Print')]),
        alertBox({ type: 'info', message: `This is how pupils see the questions${exam.shuffleQuestions || exam.shuffleOptions ? ' (each pupil gets them in a mixed-up order)' : ''}. Answers you try here are not saved.` }),
        h('div', { class: 'cluster mb-4 mt-4 no-print' }, h('label', { class: 'choice', for: 'show-answers' }, toggle, h('span', {}, 'Show the correct answers'))),
        h('section', { class: 'panel' }, h('div', { class: 'panel__body' },
          h('div', { class: 'mb-4' }, h('h2', { class: 'panel__title' }, 'Instructions'), h('p', { class: 'pre-line' }, exam.instructions || 'No instructions.'),
            h('p', { class: 'text-sm text-muted' }, exam.startsAt ? `Scheduled: ${windowOf(exam.startsAt, exam.endsAt)}` : exam.proposedStartsAt ? `Requested: ${windowOf(exam.proposedStartsAt, exam.proposedEndsAt)}` : 'Not scheduled yet.')),
          paperBox)));
      draw();
    },
  };
}

// ------------------------------------------------------------------ live monitoring

export function teacherMonitorRoute(ctx) {
  return {
    title: 'Live monitoring',
    nav: '#/exams/manage',
    view: async (main, { id }) => {
      main.append(loadingState());
      const [S, exam] = await Promise.all([teacherScope(ctx), getMyExam(id).catch(() => null)]);
      if (!exam || exam.ownerUid !== ctx.profile.id || !['scheduled', 'closed', 'archived'].includes(exam.status)) {
        render(main, pageHeader('Examination not found'), h('p', {}, 'You can monitor only your own scheduled examinations. ', h('a', { href: '#/exams/manage' }, 'Back to my examinations'), '.'));
        return;
      }
      const students = await listPupils([exam.classId]).catch(() => []);
      return mountMonitor(ctx, main, {
        exam, students, teacherUid: ctx.profile.id, className: S.className(exam.classId), subtitle: windowOf(exam.startsAt, exam.endsAt),
        crumbs: h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/manage' }, 'Examinations')), h('li', { 'aria-current': 'page' }, `Monitor: ${exam.title}`))),
        actions: [examBadge(exam), h('a', { class: 'btn', href: `#/exams/preview/${encodeURIComponent(exam.id)}` }, 'Preview paper')],
      });
    },
  };
}

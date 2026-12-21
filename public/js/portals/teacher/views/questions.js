// Examinations › Question bank and the question editor (all question types, optional picture).
import { h, render, icon } from '../../../core/dom.js';
import { formatDate } from '../../../core/format.js';
import {
  QUESTION_TYPES, DIFFICULTY, QUESTION_STATUS, BLANK, countBlanks, makeIds, validateQuestion, normaliseQuestion, paperQuestion, keyFor,
} from '../../../core/questions.js';
import { prepareImage } from '../../../core/image.js';
import { createListView } from '../../../components/list-view.js';
import { badge, alertBox, loadingState, emptyState } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { friendlyError } from '../../../components/form-dialog.js';
import { renderQuestion, answerSummary } from '../../../components/question-view.js';
import { listQuestions, getQuestion, saveQuestion, setQuestionStatus, deleteQuestion, saveImage, getImage } from '../../../services/teacher.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, headerButton, confirmThen, attempt } from '../../admin/lib.js';
import { teacherScope } from '../scope.js';

const STATUS_TONE = { draft: 'draft', ready: 'success', archived: 'neutral' };
const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));

// ------------------------------------------------------------------ bank

export function questionBankRoute(ctx) {
  return {
    title: 'Question bank',
    view: async (main) => {
      const S = await teacherScope(ctx);
      const uid = ctx.profile.id;
      const list = createListView({
        caption: 'Questions',
        load: () => listQuestions(ctx.profile).then((qs) => qs.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0))),
        searchText: (q) => `${q.stem} ${q.topic ?? ''}`,
        searchLabel: 'Search questions',
        filters: [
          { name: 'subjectId', label: 'Subject', options: S.mySubjects.map((s) => ({ value: s.id, label: s.name })), test: (q, v) => q.subjectId === v },
          { name: 'level', label: 'Level', options: Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: `Basic ${i + 1}` })), test: (q, v) => String(q.level) === v },
          { name: 'type', label: 'Type', options: opts(QUESTION_TYPES), test: (q, v) => q.type === v },
          { name: 'status', label: 'Status', options: opts(QUESTION_STATUS), test: (q, v) => q.status === v },
          { name: 'owner', label: 'Written by', options: [{ value: 'mine', label: 'Me' }, { value: 'others', label: 'Other teachers' }], test: (q, v) => (v === 'mine') === (q.ownerUid === uid) },
        ],
        columns: [
          { key: 'stem', label: 'Question', render: (q) => [h('span', { class: 'clamp-2' }, q.stem), h('span', { class: 'table__secondary' },
            [QUESTION_TYPES[q.type], q.topic, q.mediaId ? 'with picture' : null].filter(Boolean).join(' · '))] },
          { key: 'subject', label: 'Subject and level', render: (q) => `${S.subjectName(q.subjectId)} · Basic ${q.level}` },
          { key: 'marks', label: 'Marks', align: 'num', sortable: true },
          { key: 'status', label: 'Status', render: (q) => [badge(QUESTION_STATUS[q.status], STATUS_TONE[q.status]), q.ownerUid !== uid ? h('span', { class: 'table__secondary' }, 'Shared') : null] },
          { key: 'updated', label: 'Updated', render: (q) => formatDate(q.updatedAt) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (q) => {
            const short = q.stem.length > 40 ? `${q.stem.slice(0, 40)}…` : q.stem;
            if (q.ownerUid !== uid) return rowActions(rowButton('Copy', short, () => copy(q), { iconName: 'plus' }));
            return rowActions(
              h('a', { class: 'btn btn--sm', href: `#/exams/questions/edit/${encodeURIComponent(q.id)}`, 'aria-label': `Edit ${short}` }, icon('edit', { size: 'sm' }), 'Edit'),
              q.status === 'archived'
                ? rowButton('Restore', short, () => status(q, 'draft'))
                : rowButton('Archive', short, () => status(q, 'archived')),
              rowButton('Delete', short, () => remove(q, short), { iconName: 'trash' }));
          } },
        ],
        actions: [h('a', { class: 'btn btn--primary', href: '#/exams/questions/new' }, icon('plus', { size: 'sm' }), 'New question')],
        empty: { iconName: 'question', title: 'No questions yet', text: 'Questions you write, and questions other teachers write for your subjects, appear here.' },
      });

      async function status(q, s) {
        if (await attempt(() => setQuestionStatus(q.id, s), s === 'archived' ? 'Question archived. It is hidden from the exam builder.' : 'Question restored as a draft.')) list.reload();
      }
      async function copy(q) {
        const { id, ownerUid, createdAt, updatedAt, ...data } = q;
        void id; void ownerUid; void createdAt; void updatedAt;
        const newId = await attempt(() => saveQuestion(ctx.profile, null, { ...data, status: 'draft' }), 'Copied into your questions as a draft.');
        if (newId) location.hash = `#/exams/questions/edit/${encodeURIComponent(newId)}`;
      }
      async function remove(q, short) {
        if (await confirmThen({ title: 'Delete this question?', message: `“${short}” is removed from the bank. Examinations that already use it keep their own copy.`,
          confirmLabel: 'Delete question', danger: true, run: () => deleteQuestion(q.id), success: 'Question deleted.' })) list.reload();
      }

      main.append(pageHeader('Question bank', `Your questions and shared questions for ${S.mySubjects.map((s) => s.name).join(', ') || 'your subjects'}. Only “Ready” questions can be used in an examination.`), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ editor

/** A labelled control (the editor builds its own fields because they change with the type). */
function control(label, input, { hint = null, id } = {}) {
  input.id = id;
  return h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input, hint && h('p', { class: 'field__hint' }, hint));
}
const select = (name, options, value) => h('select', { class: 'select', name }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label)));

export function questionEditorRoute(ctx) {
  return {
    title: 'Question',
    nav: '#/exams/questions',
    view: async (main, params = {}) => {
      main.append(loadingState());
      const S = await teacherScope(ctx);
      const existing = params.id ? await getQuestion(params.id) : null;
      if (params.id && (!existing || existing.ownerUid !== ctx.profile.id)) {
        render(main, pageHeader('Question not found'), h('p', {}, 'You can edit only your own questions. ', h('a', { href: '#/exams/questions' }, 'Back to the question bank'), '.'));
        return;
      }
      if (!S.mySubjects.length) {
        render(main, pageHeader('New question'), emptyState({ iconName: 'book', title: 'You have no subjects yet', text: 'An administrator assigns your classes and subjects. Then you can write questions.' }));
        return;
      }
      const q = existing ?? { type: 'mcq', subjectId: S.mySubjects[0].id, level: S.levelsFor(S.mySubjects[0].id)[0] ?? 1, marks: 1, difficulty: 'medium', status: 'ready', options: [], pairs: [], correct: null };
      const state = {
        options: q.options?.length ? q.options.map((o) => ({ ...o })) : makeIds(4, 'o').map((id) => ({ id, text: '' })),
        correctOne: ['mcq'].includes(q.type) ? q.correct : null,
        correctMany: q.type === 'multi_response' ? [...(q.correct ?? [])] : [],
        tf: q.type === 'true_false' ? q.correct : null,
        blanks: q.type === 'fill_blank' ? (Array.isArray(q.correct) ? q.correct.map((b) => b.accepted.join('\n')) : [(q.acceptedAnswers ?? []).join('\n')]) : [],
        pairs: q.pairs?.length ? q.pairs.map((p) => ({ ...p })) : [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }],
        mediaId: q.mediaId ?? null,
        media: q.mediaId ? await getImage(q.mediaId) : null,
        pendingImage: null,
      };

      // --- basic fields
      const subject = select('subjectId', S.mySubjects.map((s) => ({ value: s.id, label: s.name })), q.subjectId);
      const level = select('level', Array.from({ length: 9 }, (_, i) => ({ value: i + 1, label: `Basic ${i + 1}` })), q.level);
      const type = select('type', opts(QUESTION_TYPES), q.type);
      const marks = h('input', { class: 'input', type: 'number', name: 'marks', min: 0.5, max: 100, step: 0.5, value: q.marks });
      const difficulty = select('difficulty', opts(DIFFICULTY), q.difficulty);
      const topic = h('input', { class: 'input', name: 'topic', maxlength: 100, value: q.topic ?? '' });
      const statusSel = select('status', [{ value: 'ready', label: 'Ready to use in examinations' }, { value: 'draft', label: 'Draft (not usable yet)' }], q.status === 'archived' ? 'draft' : q.status);
      const stem = h('textarea', { class: 'textarea', name: 'stem', rows: 4, maxlength: 2000 }, q.stem ?? '');
      const caseSensitive = h('input', { type: 'checkbox', name: 'caseSensitive', checked: Boolean(q.caseSensitive) });
      const partialCredit = h('input', { type: 'checkbox', name: 'partialCredit', checked: Boolean(q.partialCredit) });
      const guide = h('textarea', { class: 'textarea', name: 'markingGuide', rows: 3, maxlength: 2000 }, q.markingGuide ?? '');
      const accepted = h('textarea', { class: 'textarea', name: 'acceptedAnswers', rows: 4 }, (q.type === 'short_answer' ? q.acceptedAnswers ?? [] : []).join('\n'));

      const errorBox = h('div', { tabindex: '-1' });
      const typeArea = h('div', { class: 'stack' });
      const preview = h('div', { class: 'editor-preview', 'aria-live': 'off' });
      const blankBtn = h('button', { type: 'button', class: 'btn btn--sm', onclick: () => {
        const at = stem.selectionStart ?? stem.value.length;
        stem.value = `${stem.value.slice(0, at)}${BLANK}${stem.value.slice(stem.selectionEnd ?? at)}`;
        stem.focus(); stem.selectionStart = stem.selectionEnd = at + BLANK.length;
        drawType(); drawPreview();
      } }, 'Insert blank');
      const blankRow = h('div', { class: 'cluster' }, blankBtn, h('span', { class: 'text-sm text-muted' }, `Each ${BLANK} becomes an answer box for the pupil.`));

      // --- picture
      const fileInput = h('input', { type: 'file', class: 'input', accept: 'image/png,image/jpeg,image/webp', name: 'image' });
      const alt = h('input', { class: 'input', name: 'alt', maxlength: 250, value: state.media?.alt ?? '' });
      const imageInfo = h('div', { class: 'text-sm' });
      const removeImage = h('button', { type: 'button', class: 'btn btn--sm', onclick: () => {
        state.mediaId = null; state.media = null; state.pendingImage = null; fileInput.value = ''; alt.value = ''; drawImage(); drawPreview();
      } }, 'Remove picture');
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        imageInfo.textContent = 'Preparing the picture…';
        try {
          state.pendingImage = await prepareImage(file);
          state.media = { ...state.pendingImage, alt: alt.value || 'Picture for the question' };
          state.mediaId = null;
        } catch (err) {
          fileInput.value = '';
          toast.error(err.userMessage ?? 'This picture could not be used.');
        }
        drawImage(); drawPreview();
      });
      alt.addEventListener('input', () => { if (state.media) state.media.alt = alt.value; drawPreview(); });
      function drawImage() {
        render(imageInfo, state.media
          ? h('div', { class: 'cluster' }, h('img', { class: 'editor-thumb', src: state.media.dataUrl, alt: '' }),
            h('span', {}, `${state.media.width} × ${state.media.height} px, ${Math.round(state.media.bytes / 1024)} KB${state.pendingImage ? ' (saved with the question)' : ''}`), removeImage)
          : h('span', { class: 'text-muted' }, 'No picture. Pictures are re-drawn in the browser, which removes hidden data, and shrunk to fit the free plan.'));
      }

      // --- type-specific answer area
      function optionRows(multi) {
        const name = 'correct-option';
        return h('fieldset', { class: 'field' },
          h('legend', { class: 'field__label' }, multi ? 'Options (tick every correct one)' : 'Options (choose the correct one)'),
          h('div', { class: 'option-rows' }, state.options.map((o, i) => {
            const mark = h('input', { type: multi ? 'checkbox' : 'radio', name, 'aria-label': `Option ${i + 1} is correct`,
              checked: multi ? state.correctMany.includes(o.id) : state.correctOne === o.id,
              onchange: (e) => {
                if (multi) state.correctMany = e.target.checked ? [...state.correctMany, o.id] : state.correctMany.filter((x) => x !== o.id);
                else state.correctOne = o.id;
                drawPreview();
              } });
            const text = h('input', { class: 'input', value: o.text, maxlength: 300, 'aria-label': `Option ${i + 1}`, oninput: (e) => { o.text = e.target.value; drawPreview(); } });
            const del = h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Remove option ${i + 1}`, disabled: state.options.length <= 2,
              onclick: () => { state.options.splice(i, 1); state.correctMany = state.correctMany.filter((x) => x !== o.id); if (state.correctOne === o.id) state.correctOne = null; drawType(); drawPreview(); } }, icon('trash', { size: 'sm' }));
            return h('div', { class: 'option-row' }, mark, text, del);
          })),
          h('div', {}, h('button', { type: 'button', class: 'btn btn--sm', disabled: state.options.length >= 10, onclick: () => {
            const used = new Set(state.options.map((o) => o.id));
            let n = state.options.length + 1;
            while (used.has(`o${n}`)) n += 1;
            state.options.push({ id: `o${n}`, text: '' }); drawType(); typeArea.querySelectorAll('.option-row input.input').item(state.options.length - 1)?.focus();
          } }, 'Add option')));
      }

      function drawType() {
        const t = type.value;
        blankRow.hidden = t !== 'fill_blank';
        const parts = [];
        if (t === 'mcq') parts.push(optionRows(false));
        if (t === 'multi_response') {
          parts.push(optionRows(true), h('label', { class: 'choice' }, partialCredit, h('span', {}, 'Give part marks (correct ticks minus wrong ticks)')));
        }
        if (t === 'true_false') {
          parts.push(h('fieldset', { class: 'field' }, h('legend', { class: 'field__label' }, 'The statement is'),
            h('div', { class: 'cluster' }, ['true', 'false'].map((v) => h('label', { class: 'choice' },
              h('input', { type: 'radio', name: 'tf', value: v, checked: state.tf === v, onchange: () => { state.tf = v; drawPreview(); } }),
              h('span', {}, v === 'true' ? 'True' : 'False'))))));
        }
        if (t === 'fill_blank') {
          const n = countBlanks(stem.value);
          while (state.blanks.length < n) state.blanks.push('');
          parts.push(n === 0
            ? alertBox({ type: 'info', message: `Write the sentence and press “Insert blank” (or type ${BLANK}) where the answer goes.` })
            : h('div', { class: 'stack' }, Array.from({ length: n }, (_, i) => {
              const ta = h('textarea', { class: 'textarea', rows: 2, oninput: (e) => { state.blanks[i] = e.target.value; drawPreview(); } }, state.blanks[i] ?? '');
              return control(`Accepted answers for blank ${i + 1}`, ta, { id: `blank-${i + 1}`, hint: 'One answer per line. Spaces at the ends are ignored.' });
            })),
          h('label', { class: 'choice' }, caseSensitive, h('span', {}, 'Capital letters must match')));
        }
        if (t === 'matching') {
          parts.push(h('fieldset', { class: 'field' }, h('legend', { class: 'field__label' }, 'Pairs (pupils see the right-hand column mixed up)'),
            h('div', { class: 'option-rows' }, state.pairs.map((p, i) => h('div', { class: 'option-row option-row--pair' },
              h('input', { class: 'input', value: p.left, maxlength: 200, 'aria-label': `Item ${i + 1}`, oninput: (e) => { p.left = e.target.value; drawPreview(); } }),
              h('span', { 'aria-hidden': 'true' }, '→'),
              h('input', { class: 'input', value: p.right, maxlength: 200, 'aria-label': `Match for item ${i + 1}`, oninput: (e) => { p.right = e.target.value; drawPreview(); } }),
              h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'aria-label': `Remove pair ${i + 1}`, disabled: state.pairs.length <= 2,
                onclick: () => { state.pairs.splice(i, 1); drawType(); drawPreview(); } }, icon('trash', { size: 'sm' }))))),
            h('div', {}, h('button', { type: 'button', class: 'btn btn--sm', disabled: state.pairs.length >= 10, onclick: () => { state.pairs.push({ left: '', right: '' }); drawType(); } }, 'Add pair'))));
        }
        if (t === 'short_answer') {
          parts.push(control('Expected answers', accepted, { id: 'accepted', hint: 'One per line. When marking, matching answers are suggested and you confirm each one.' }),
            h('label', { class: 'choice' }, caseSensitive, h('span', {}, 'Capital letters must match')));
        }
        parts.push(control(t === 'theory' ? 'Marking guide (required)' : 'Notes for the marker (optional)', guide, { id: 'guide', hint: t === 'theory' ? 'What earns each mark. Pupils never see this before results are released.' : null }));
        render(typeArea, parts);
      }

      // --- build the question from the form
      function values() {
        const t = type.value;
        return {
          type: t, subjectId: subject.value, level: Number(level.value), marks: Number(marks.value), difficulty: difficulty.value, topic: topic.value,
          status: statusSel.value, stem: stem.value, mediaId: state.mediaId, markingGuide: guide.value,
          options: state.options, correct: t === 'mcq' ? state.correctOne : t === 'multi_response' ? state.correctMany : t === 'true_false' ? state.tf
            : t === 'fill_blank' ? state.blanks.slice(0, countBlanks(stem.value)).map((b) => ({ accepted: b.split('\n') })) : null,
          pairs: state.pairs, acceptedAnswers: accepted.value.split('\n'), caseSensitive: caseSensitive.checked, partialCredit: partialCredit.checked,
        };
      }

      function drawPreview() {
        const v = values();
        if (!v.stem.trim()) { render(preview, h('p', { class: 'text-muted text-sm' }, 'The preview appears as you write the question.')); return; }
        let pq;
        let key = null;
        try {
          const n = normaliseQuestion({ ...v, correct: v.type === 'fill_blank' ? v.correct : v.correct, options: v.options.filter((o) => o.text.trim()), pairs: v.pairs.filter((p) => p.left.trim() || p.right.trim()) });
          pq = paperQuestion('preview', n);
          key = keyFor(n);
        } catch { return; }
        render(preview, h('p', { class: 'text-sm text-muted' }, 'What the pupil sees:'),
          renderQuestion(pq, { number: 1, media: state.media ? { ...state.media, alt: alt.value || 'Picture' } : null }),
          validateQuestion(v) ? null : h('p', { class: 'question-preview__answer' }, h('strong', {}, 'Answer: '), answerSummary(pq, key)));
      }

      async function save(again) {
        const v = values();
        const problem = validateQuestion(v) ?? (state.pendingImage && !alt.value.trim() ? 'Describe the picture (alternative text) for pupils who cannot see it.' : null);
        if (problem) {
          render(errorBox, alertBox({ type: 'error', title: 'Please fix this before saving', message: problem }));
          errorBox.focus();
          return;
        }
        render(errorBox);
        saveBtn.disabled = true; againBtn.disabled = true;
        try {
          if (state.pendingImage) {
            state.mediaId = await saveImage(ctx.profile, state.pendingImage, alt.value);
            state.pendingImage = null;
          }
          const data = normaliseQuestion({ ...v, mediaId: state.mediaId });
          await saveQuestion(ctx.profile, existing?.id ?? null, data);
          toast.success(existing ? 'Question saved.' : 'Question added to the bank.');
          if (again) { render(main); questionEditorRoute(ctx).view(main, {}); } else location.hash = '#/exams/questions';
        } catch (err) {
          if (!err?.userMessage) console.error(err);
          render(errorBox, alertBox({ type: 'error', message: friendlyError(err) }));
          errorBox.focus();
        } finally { saveBtn.disabled = false; againBtn.disabled = false; }
      }

      const saveBtn = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => save(false) }, 'Save question');
      const againBtn = h('button', { type: 'button', class: 'btn', onclick: () => save(true) }, 'Save and write another');
      for (const el of [type, stem]) el.addEventListener('input', () => { drawType(); drawPreview(); });
      for (const el of [marks, subject, accepted, guide, caseSensitive]) el.addEventListener('input', drawPreview);
      subject.addEventListener('change', () => { const lv = S.levelsFor(subject.value); if (lv.length && !lv.includes(Number(level.value))) level.value = String(lv[0]); });

      render(main,
        h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumb' }, h('li', {}, h('a', { href: '#/exams/questions' }, 'Question bank')), h('li', { 'aria-current': 'page' }, existing ? 'Edit question' : 'New question'))),
        pageHeader(existing ? 'Edit question' : 'New question', 'Every question type can have a picture. Answers are kept separately and never sent to pupils before results are released.'),
        errorBox,
        h('div', { class: 'editor-layout' },
          h('form', { class: 'panel', novalidate: true, onsubmit: (e) => { e.preventDefault(); save(false); } }, h('div', { class: 'panel__body stack' },
            h('div', { class: 'form__row' }, control('Question type', type, { id: 'q-type' }), control('Marks', marks, { id: 'q-marks', hint: 'Whole or half marks.' })),
            h('div', { class: 'form__row' }, control('Subject', subject, { id: 'q-subject' }), control('Level', level, { id: 'q-level' })),
            h('div', { class: 'form__row' }, control('Topic (optional)', topic, { id: 'q-topic' }), control('Difficulty', difficulty, { id: 'q-difficulty' })),
            control('Question', stem, { id: 'q-stem' }), blankRow,
            h('fieldset', { class: 'field' }, h('legend', { class: 'field__label' }, 'Picture (optional)'),
              control('Choose a PNG, JPEG or WebP picture', fileInput, { id: 'q-image', hint: 'The picture must not show the answer.' }),
              control('Describe the picture (alternative text)', alt, { id: 'q-alt', hint: 'Read aloud by screen readers. Required with a picture.' }), imageInfo),
            typeArea,
            control('Status', statusSel, { id: 'q-status' }),
            h('div', { class: 'form__actions' }, h('a', { class: 'btn', href: '#/exams/questions' }, 'Cancel'), againBtn, saveBtn))),
          h('aside', { class: 'panel editor-aside', 'aria-label': 'Preview' }, h('div', { class: 'panel__header' }, h('h2', { class: 'panel__title' }, 'Preview')), h('div', { class: 'panel__body' }, preview))));
      drawType(); drawImage(); drawPreview();
    },
  };
}

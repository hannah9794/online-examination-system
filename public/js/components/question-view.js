// Renders one paper question the way a pupil sees it, with accessible native controls.
// Used by the teacher preview now and by the examination page in Phase 9.
// The paper never contains answers; staff can pass the answer key to show them.
import { openDialog } from './dialog.js';
import { h, uid } from '../core/dom.js';
import { plural } from '../core/format.js';
import { QUESTION_TYPES } from '../core/questions.js';

/**
 * @param {object} q paper question { qid, type, stem, mediaId, marks, options?, blanks?, left?, right? }
 * @param {{ number: number, media?: {dataUrl, alt}|null, answer?: any, onChange?: (value) => void,
 *           readOnly?: boolean, key?: object|null }} opts
 *   answer shapes: mcq/true_false: id; multi_response: [ids]; fill_blank: [strings];
 *   matching: {leftId: rightId}; short_answer/theory: string.
 */
export function renderQuestion(q, { number, media = null, answer = null, onChange = () => {}, readOnly = false, key = null } = {}) {
  const id = uid(`q-${q.qid}`);
  const stemId = `${id}-stem`;
  const head = h('div', { class: 'qv__head' },
    h('h3', { class: 'qv__number', id: `${id}-n` }, `Question ${number}`),
    h('span', { class: 'qv__marks' }, plural(q.marks, 'mark')));
  // Tap to enlarge inside the page (browsers block opening data: pictures in a new tab).
  const img = media ? h('figure', { class: 'qv__figure' },
    h('button', { type: 'button', class: 'qv__zoom', 'aria-label': `Show the picture larger: ${media.alt}`,
      onclick: () => openDialog({ title: 'Picture', size: 'wide', content: h('img', { class: 'qv__img-large', src: media.dataUrl, alt: media.alt, width: media.width, height: media.height }) }) },
      h('img', { class: 'qv__img', src: media.dataUrl, alt: media.alt, width: media.width, height: media.height })),
    h('figcaption', { class: 'text-sm text-muted' }, 'Tap the picture to see it larger.')) : null;

  let stem;
  let body = null;
  const dis = readOnly ? { disabled: true } : {};
  const correctOf = key?.correct;

  switch (q.type) {
    case 'mcq':
    case 'true_false':
    case 'multi_response': {
      const multi = q.type === 'multi_response';
      stem = h('p', { class: 'qv__stem', id: stemId }, q.stem);
      const chosen = new Set(multi ? answer ?? [] : answer ? [answer] : []);
      body = h('fieldset', { class: 'qv__choices', 'aria-labelledby': stemId },
        h('legend', { class: 'visually-hidden' }, multi ? 'Choose all that apply' : 'Choose one answer'),
        multi ? h('p', { class: 'text-sm text-muted' }, 'Choose all the answers that are correct.') : null,
        q.options.map((o) => {
          const isKey = key && (multi ? (correctOf ?? []).includes(o.id) : correctOf === o.id);
          const input = h('input', { type: multi ? 'checkbox' : 'radio', name: id, value: o.id, checked: chosen.has(o.id), ...dis,
            onchange: (e) => {
              if (multi) { e.target.checked ? chosen.add(o.id) : chosen.delete(o.id); onChange([...chosen]); } else onChange(o.id);
            } });
          return h('label', { class: ['qv__choice', isKey && 'is-correct'] }, input, h('span', {}, o.text),
            isKey ? h('span', { class: 'qv__key' }, ' — correct answer') : null);
        }));
      break;
    }
    case 'fill_blank': {
      const parts = q.stem.split(/_{3,}/);
      const values = Array.isArray(answer) ? [...answer] : [];
      const accepted = Array.isArray(correctOf) ? correctOf.map((b) => b.accepted) : [key?.acceptedAnswers ?? []];
      stem = h('p', { class: 'qv__stem qv__stem--blanks', id: stemId }, parts.flatMap((text, i) => (i < parts.length - 1 ? [text,
        h('input', { class: 'input qv__blank', type: 'text', autocomplete: 'off', spellcheck: 'false', value: values[i] ?? '', ...dis,
          'aria-label': `Blank ${i + 1} of ${parts.length - 1}`,
          oninput: (e) => { values[i] = e.target.value; onChange([...values]); } }),
        key ? h('span', { class: 'qv__key' }, ` [${(accepted[i] ?? []).join(' / ')}] `) : null] : [text])));
      break;
    }
    case 'matching': {
      stem = h('p', { class: 'qv__stem', id: stemId }, q.stem);
      const values = { ...(answer ?? {}) };
      body = h('div', { class: 'qv__matching', role: 'group', 'aria-labelledby': stemId },
        q.left.map((l) => {
          const sid = uid('match');
          const right = q.right.find((r) => r.id === correctOf?.[l.id]);
          return h('div', { class: 'qv__pair' },
            h('label', { for: sid, class: 'qv__left' }, l.text),
            h('select', { class: 'select', id: sid, ...dis, onchange: (e) => { values[l.id] = e.target.value || undefined; onChange({ ...values }); } },
              h('option', { value: '' }, 'Choose…'),
              q.right.map((r) => h('option', { value: r.id, selected: values[l.id] === r.id }, r.text))),
            key ? h('span', { class: 'qv__key' }, `Correct: ${right?.text ?? '—'}`) : null);
        }));
      break;
    }
    case 'short_answer':
      stem = h('p', { class: 'qv__stem', id: stemId }, h('label', { for: `${id}-a` }, q.stem));
      body = [h('input', { class: 'input qv__short', id: `${id}-a`, type: 'text', autocomplete: 'off', maxlength: 200, value: answer ?? '', ...dis,
        oninput: (e) => onChange(e.target.value) }),
      key ? h('p', { class: 'qv__key' }, `Expected: ${(key.acceptedAnswers ?? []).join(' / ')} (the teacher confirms)`) : null];
      break;
    case 'theory':
    default: {
      stem = h('p', { class: 'qv__stem', id: stemId }, h('label', { for: `${id}-a` }, q.stem));
      const count = h('p', { class: 'text-sm text-muted', 'aria-live': 'polite' }, `${String(answer ?? '').length} / 5000 characters`);
      body = [h('textarea', { class: 'textarea qv__theory', id: `${id}-a`, rows: 6, maxlength: 5000, ...dis,
        oninput: (e) => { count.textContent = `${e.target.value.length} / 5000 characters`; onChange(e.target.value); } }, answer ?? ''), count,
      key?.markingGuide ? h('p', { class: 'qv__key' }, `Marking guide: ${key.markingGuide}`) : null];
    }
  }
  return h('article', { class: 'qv', 'aria-labelledby': `${id}-n`, dataset: { qid: q.qid, type: q.type } },
    head, img, stem, body);
}

/** Short staff summary of the correct answer(s) of a paper question with its key. */
export function answerSummary(q, key) {
  const k = key ?? {};
  switch (q.type) {
    case 'mcq':
    case 'true_false':
      return q.options?.find((o) => o.id === k.correct)?.text ?? '—';
    case 'multi_response':
      return (q.options ?? []).filter((o) => (k.correct ?? []).includes(o.id)).map((o) => o.text).join('; ') || '—';
    case 'fill_blank':
      return Array.isArray(k.correct) ? k.correct.map((b, i) => `Blank ${i + 1}: ${b.accepted.join(' / ')}`).join(' · ') : (k.acceptedAnswers ?? []).join(' / ');
    case 'matching':
      return (q.left ?? []).map((l) => `${l.text} → ${(q.right ?? []).find((r) => r.id === k.correct?.[l.id])?.text ?? '?'}`).join(' · ');
    case 'short_answer':
      return `${(k.acceptedAnswers ?? []).join(' / ')} (suggested; confirmed by the teacher)`;
    case 'theory':
      return 'Marked by the teacher';
    default:
      return '—';
  }
}

export const typeLabel = (t) => QUESTION_TYPES[t] ?? t;

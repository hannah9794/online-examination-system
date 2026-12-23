// Academics › Classes, Subjects, Academic years, Terms.
import { h, uid } from '../../../core/dom.js';
import { required, maxLength, pattern } from '../../../core/validate.js';
import { formatDate } from '../../../core/format.js';
import { field } from '../../../components/form.js';
import { formDialog, userError } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { badge, statusBadge } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import {
  getAll, getSystem, invalidate, sortClasses, sortByName, yearOptions,
} from '../../../services/reference.js';
import {
  validId, createWithId, updateFields, removeDoc, isReferenced, setCurrentYear, setCurrentTerm,
} from '../../../services/academics.js';
import { listStaff } from '../../../services/people.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, headerButton, confirmThen } from '../lib.js';

const STAGES = { lower_primary: 'Lower primary (B1–B3)', upper_primary: 'Upper primary (B4–B6)', jhs: 'Junior High (B7–B9)' };
const stageFor = (level) => (level <= 3 ? 'lower_primary' : level <= 6 ? 'upper_primary' : 'jhs');
const LEVELS = Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: `Basic ${i + 1}` }));
const STATUS_OPTIONS = [{ value: 'upcoming', label: 'Upcoming' }, { value: 'current', label: 'Current' }, { value: 'closed', label: 'Closed' }];

const idField = (label, value, hint) => field({
  name: 'id', label, value: value ?? '', required: true, hint, attrs: { readonly: value ? true : null, autocapitalize: 'none' },
  validators: [required(label), (v) => validId(v)],
});

/** A group of checkboxes behaving like a form field (value = array of numbers). */
export function levelsField(selected = []) {
  const id = uid('levels');
  const boxes = LEVELS.map((l) => h('input', { type: 'checkbox', value: l.value, checked: selected.includes(Number(l.value)) }));
  const error = h('p', { class: 'field__error', id: `${id}-error`, hidden: true });
  const el = h('fieldset', { class: 'field choice-group', 'aria-describedby': `${id}-error` },
    h('legend', { class: 'field__label' }, 'Levels taught'),
    h('div', { class: 'cluster' }, boxes.map((b, i) => h('label', { class: 'choice' }, b, h('span', {}, LEVELS[i].label)))), error);
  const api = {
    el, input: boxes[0], name: 'levels', label: 'Levels taught',
    get value() { return boxes.filter((b) => b.checked).map((b) => Number(b.value)); },
    setError(m) { error.textContent = m ?? ''; error.hidden = !m; },
    validate() { const m = api.value.length ? null : 'Choose at least one level.'; api.setError(m); return m; },
  };
  return api;
}

// ------------------------------------------------------------------ classes
export function classesRoute(ctx) {
  return {
    title: 'Classes',
    view: async (main) => {
      let staff = [];
      const list = createListView({
        caption: 'Classes',
        load: async () => {
          staff = await listStaff();
          return (await getAll('classes', { fresh: true })).sort(sortClasses);
        },
        searchText: (c) => `${c.name} ${c.id}`,
        filters: [
          { name: 'stage', label: 'Stage', options: Object.entries(STAGES).map(([value, label]) => ({ value, label })), test: (c, v) => c.stage === v },
          { name: 'active', label: 'Status', options: [{ value: 'yes', label: 'Active' }, { value: 'no', label: 'Inactive' }], test: (c, v) => c.active === (v === 'yes') },
        ],
        columns: [
          { key: 'name', label: 'Class', sortable: true, render: (c) => [h('span', {}, c.name), h('span', { class: 'table__secondary' }, c.id)] },
          { key: 'level', label: 'Level', sortable: true, render: (c) => `Basic ${c.level}` },
          { key: 'stage', label: 'Stage', render: (c) => STAGES[c.stage] },
          { key: 'teacher', label: 'Class teacher', render: (c) => staff.find((s) => s.id === c.classTeacherUid)?.displayName ?? '—' },
          { key: 'active', label: 'Status', render: (c) => statusBadge(c.active ? 'active' : 'closed', c.active ? 'Active' : 'Inactive') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (c) => rowActions(
            rowButton('Edit', c.name, () => edit(c), { iconName: 'edit' }),
            rowButton('Delete', c.name, () => remove(c), { iconName: 'trash' })) },
        ],
        actions: [headerButton('Add class', 'plus', () => edit(null))],
        empty: { iconName: 'class', title: 'No classes yet', text: 'Add the classes (streams) your school runs.' },
      });

      async function edit(c) {
        const system = await getSystem();
        if (!staff.length) staff = await listStaff(); // the list may still be loading
        const teachers = staff.filter((s) => s.role === 'teacher' && s.status === 'active').sort((a, b) => a.displayName.localeCompare(b.displayName));
        const f = {
          id: idField('Class ID', c?.id, 'Short and permanent, e.g. b6a. It cannot be changed later.'),
          name: field({ name: 'name', label: 'Class name', value: c?.name, required: true, validators: [required('Class name'), maxLength(40, 'Class name')] }),
          level: field({ name: 'level', label: 'Level', type: 'select', value: c ? String(c.level) : '', placeholder: 'Select…', options: LEVELS, validators: [required('Level')] }),
          classTeacherUid: field({ name: 'classTeacherUid', label: 'Class teacher', type: 'select', value: c?.classTeacherUid ?? '', placeholder: 'None', optionalText: true, options: teachers.map((t) => ({ value: t.id, label: t.displayName })) }),
          yearId: field({ name: 'yearId', label: 'Academic year', type: 'select', value: c?.yearId ?? system?.currentYearId ?? '', placeholder: 'Select…', options: await yearOptions(), validators: [required('Academic year')] }),
          active: field({ name: 'active', label: 'Active (pupils can be placed in this class)', type: 'checkbox', value: c ? c.active : true }),
        };
        const saved = await formDialog({
          title: c ? `Edit ${c.name}` : 'Add class',
          fields: Object.values(f),
          layout: () => [f.id.el, f.name.el, h('div', { class: 'form__row' }, f.level.el, f.yearId.el), f.classTeacherUid.el, f.active.el],
          onSubmit: async (v) => {
            const data = { name: v.name.trim(), level: Number(v.level), stage: stageFor(Number(v.level)), classTeacherUid: v.classTeacherUid || null, yearId: v.yearId, active: v.active };
            if (c) await updateFields('classes', c.id, data); else await createWithId('classes', v.id, data);
            return true;
          },
        });
        if (saved) { toast.success(c ? 'Class updated.' : 'Class added.'); list.reload(); }
      }

      async function remove(c) {
        if (await isReferenced('students', 'currentClassId', c.id)) {
          toast.warning(`${c.name} still has pupils. Move them first, or mark the class inactive instead.`);
          return;
        }
        if (await confirmThen({ title: `Delete ${c.name}?`, message: 'The class will be removed. Past examinations and results keep their class ID.', confirmLabel: 'Delete class', danger: true, run: () => removeDoc('classes', c.id), success: 'Class deleted.' })) list.reload();
      }

      main.append(pageHeader('Classes', 'Classes and streams from Basic 1 to Basic 9, with their class teachers.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ subjects
export function subjectsRoute() {
  return {
    title: 'Subjects',
    view: (main) => {
      const list = createListView({
        caption: 'Subjects',
        load: async () => (await getAll('subjects', { fresh: true })).sort(sortByName),
        searchText: (s) => `${s.name} ${s.code} ${s.id}`,
        filters: [{ name: 'active', label: 'Status', options: [{ value: 'yes', label: 'Active' }, { value: 'no', label: 'Inactive' }], test: (s, v) => s.active === (v === 'yes') }],
        columns: [
          { key: 'name', label: 'Subject', sortable: true, render: (s) => [h('span', {}, s.name), h('span', { class: 'table__secondary' }, s.id)] },
          { key: 'code', label: 'Code', sortable: true },
          { key: 'levels', label: 'Levels', render: (s) => s.levels.length === 9 ? 'Basic 1–9' : s.levels.map((l) => `B${l}`).join(', ') },
          { key: 'active', label: 'Status', render: (s) => statusBadge(s.active ? 'active' : 'closed', s.active ? 'Active' : 'Inactive') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (s) => rowActions(
            rowButton('Edit', s.name, () => edit(s), { iconName: 'edit' }),
            rowButton('Delete', s.name, () => remove(s), { iconName: 'trash' })) },
        ],
        actions: [headerButton('Add subject', 'plus', () => edit(null))],
        empty: { iconName: 'book', title: 'No subjects yet' },
      });

      async function edit(s) {
        const f = {
          id: idField('Subject ID', s?.id, 'Short and permanent, e.g. math.'),
          name: field({ name: 'name', label: 'Subject name', value: s?.name, required: true, validators: [required('Subject name'), maxLength(60, 'Subject name')] }),
          code: field({ name: 'code', label: 'Code', value: s?.code, required: true, validators: [required('Code'), maxLength(12, 'Code')] }),
          levels: levelsField(s?.levels ?? []),
          active: field({ name: 'active', label: 'Active', type: 'checkbox', value: s ? s.active : true }),
        };
        const saved = await formDialog({
          title: s ? `Edit ${s.name}` : 'Add subject', fields: Object.values(f),
          onSubmit: async (v) => {
            const data = { name: v.name.trim(), code: v.code.trim().toUpperCase(), levels: v.levels, active: v.active };
            if (s) await updateFields('subjects', s.id, data); else await createWithId('subjects', v.id, data);
            return true;
          },
        });
        if (saved) { toast.success(s ? 'Subject updated.' : 'Subject added.'); list.reload(); }
      }

      async function remove(s) {
        if (await isReferenced('teachingAssignments', 'subjectId', s.id) || await isReferenced('exams', 'subjectId', s.id)) {
          toast.warning(`${s.name} is used by teacher assignments or examinations. Mark it inactive instead.`);
          return;
        }
        if (await confirmThen({ title: `Delete ${s.name}?`, message: 'The subject will be removed.', confirmLabel: 'Delete subject', danger: true, run: () => removeDoc('subjects', s.id), success: 'Subject deleted.' })) list.reload();
      }

      main.append(pageHeader('Subjects', 'Subjects taught, and the levels they are taught at.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ academic years
const dateField = (name, label, value) => field({ name, label, type: 'date', value: value ?? '', required: true, validators: [required(label)] });

export function yearsRoute(ctx) {
  return {
    title: 'Academic years',
    view: (main) => {
      let system = null;
      const list = createListView({
        caption: 'Academic years',
        load: async () => {
          system = await getSystem({ fresh: true });
          return (await getAll('academicYears', { fresh: true })).sort((a, b) => b.label.localeCompare(a.label));
        },
        searchText: (y) => y.label,
        columns: [
          { key: 'label', label: 'Year', sortable: true, render: (y) => [h('span', {}, y.label), system?.currentYearId === y.id ? badge('Current year', 'primary') : null] },
          { key: 'startDate', label: 'Starts', sortable: true, render: (y) => formatDate(y.startDate) },
          { key: 'endDate', label: 'Ends', sortable: true, render: (y) => formatDate(y.endDate) },
          { key: 'status', label: 'Status', render: (y) => statusBadge(y.status) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (y) => rowActions(
            system?.currentYearId !== y.id && rowButton('Make current', y.label, () => makeCurrent(y)),
            rowButton('Edit', y.label, () => edit(y), { iconName: 'edit' }),
            system?.currentYearId !== y.id && rowButton('Delete', y.label, () => remove(y), { iconName: 'trash' })) },
        ],
        actions: [headerButton('Add academic year', 'plus', () => edit(null))],
        empty: { iconName: 'calendar', title: 'No academic years yet', text: 'Add the current academic year, then make it current.' },
      });

      async function edit(y) {
        const f = {
          id: idField('Year ID', y?.id, 'e.g. y2027'),
          label: field({ name: 'label', label: 'Label', value: y?.label, required: true, hint: 'Format: 2026/2027', validators: [required('Label'), pattern(/^\d{4}\/\d{4}$/, 'Use the format 2026/2027.')] }),
          startDate: dateField('startDate', 'Start date', y?.startDate),
          endDate: dateField('endDate', 'End date', y?.endDate),
          status: field({ name: 'status', label: 'Status', type: 'select', value: y?.status ?? 'upcoming', options: STATUS_OPTIONS }),
        };
        const saved = await formDialog({
          title: y ? `Edit ${y.label}` : 'Add academic year', fields: Object.values(f),
          layout: () => [f.id.el, f.label.el, h('div', { class: 'form__row' }, f.startDate.el, f.endDate.el), f.status.el],
          onSubmit: async (v) => {
            if (v.endDate <= v.startDate) throw userError('The end date must be after the start date.');
            const data = { label: v.label.trim(), startDate: v.startDate, endDate: v.endDate, status: v.status };
            if (y) await updateFields('academicYears', y.id, data); else await createWithId('academicYears', v.id, data);
            return true;
          },
        });
        if (saved) { toast.success('Academic year saved.'); list.reload(); }
      }

      async function makeCurrent(y) {
        if (await confirmThen({
          title: `Make ${y.label} the current year?`,
          message: 'New pupils, examinations and reports will use this year. Choose the current term afterwards (Academics › Terms).',
          confirmLabel: 'Make current',
          run: () => setCurrentYear(ctx.profile, y, list.rows), success: `${y.label} is now the current year.`,
        })) list.reload();
      }

      async function remove(y) {
        if (await isReferenced('terms', 'yearId', y.id) || await isReferenced('enrolments', 'yearId', y.id)) {
          toast.warning(`${y.label} has terms or enrolments and cannot be deleted. Mark it closed instead.`);
          return;
        }
        if (await confirmThen({ title: `Delete ${y.label}?`, message: 'The academic year will be removed.', confirmLabel: 'Delete year', danger: true, run: () => removeDoc('academicYears', y.id), success: 'Academic year deleted.' })) list.reload();
      }

      main.append(pageHeader('Academic years', 'The current year decides where new pupils are enrolled and which examinations are listed.'), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ terms
export function termsRoute(ctx) {
  return {
    title: 'Terms',
    view: (main) => {
      let system = null;
      let years = new Map();
      const list = createListView({
        caption: 'Terms',
        load: async () => {
          system = await getSystem({ fresh: true });
          years = new Map((await getAll('academicYears', { fresh: true })).map((y) => [y.id, y]));
          return (await getAll('terms', { fresh: true })).sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
        },
        searchText: (t) => `${t.name} ${years.get(t.yearId)?.label ?? ''}`,
        filters: [{ name: 'yearId', label: 'Academic year', options: [], test: (t, v) => t.yearId === v }],
        columns: [
          { key: 'name', label: 'Term', sortable: true, render: (t) => [h('span', {}, t.name), system?.currentTermId === t.id ? badge('Current term', 'primary') : null] },
          { key: 'yearId', label: 'Academic year', sortable: true, render: (t) => years.get(t.yearId)?.label ?? t.yearId },
          { key: 'startDate', label: 'Starts', sortable: true, render: (t) => formatDate(t.startDate) },
          { key: 'endDate', label: 'Ends', sortable: true, render: (t) => formatDate(t.endDate) },
          { key: 'status', label: 'Status', render: (t) => statusBadge(t.status) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (t) => rowActions(
            system?.currentTermId !== t.id && rowButton('Make current', t.name, () => makeCurrent(t)),
            rowButton('Edit', t.name, () => edit(t), { iconName: 'edit' }),
            system?.currentTermId !== t.id && rowButton('Delete', t.name, () => remove(t), { iconName: 'trash' })) },
        ],
        actions: [headerButton('Add term', 'plus', () => edit(null))],
        empty: { iconName: 'calendar', title: 'No terms yet' },
      });

      async function edit(t) {
        system ??= await getSystem(); // the list may still be loading: still default to the current year
        const f = {
          id: idField('Term ID', t?.id, 'e.g. t2027-1'),
          yearId: field({ name: 'yearId', label: 'Academic year', type: 'select', value: t?.yearId ?? system?.currentYearId ?? '', placeholder: 'Select…', options: await yearOptions(), validators: [required('Academic year')] }),
          name: field({ name: 'name', label: 'Name', value: t?.name, required: true, hint: 'e.g. Term 1', validators: [required('Name'), maxLength(40, 'Name')] }),
          startDate: dateField('startDate', 'Start date', t?.startDate),
          endDate: dateField('endDate', 'End date', t?.endDate),
          status: field({ name: 'status', label: 'Status', type: 'select', value: t?.status ?? 'upcoming', options: STATUS_OPTIONS }),
        };
        const saved = await formDialog({
          title: t ? `Edit ${t.name}` : 'Add term', fields: Object.values(f),
          layout: () => [f.id.el, h('div', { class: 'form__row' }, f.yearId.el, f.name.el), h('div', { class: 'form__row' }, f.startDate.el, f.endDate.el), f.status.el],
          onSubmit: async (v) => {
            if (v.endDate <= v.startDate) throw userError('The end date must be after the start date.');
            const data = { yearId: v.yearId, name: v.name.trim(), startDate: v.startDate, endDate: v.endDate, status: v.status };
            if (t) await updateFields('terms', t.id, data); else await createWithId('terms', v.id, data);
            return true;
          },
        });
        if (saved) { toast.success('Term saved.'); list.reload(); }
      }

      async function makeCurrent(t) {
        if (await confirmThen({
          title: `Make ${t.name} (${years.get(t.yearId)?.label ?? t.yearId}) the current term?`,
          message: 'New examinations and reports will use this term. Its academic year also becomes current.',
          confirmLabel: 'Make current',
          run: () => setCurrentTerm(ctx.profile, t, list.rows), success: `${t.name} is now the current term.`,
        })) { invalidate('academicYears'); list.reload(); }
      }

      async function remove(t) {
        if (await isReferenced('exams', 'termId', t.id)) { toast.warning(`${t.name} has examinations and cannot be deleted.`); return; }
        if (await confirmThen({ title: `Delete ${t.name}?`, message: 'The term will be removed.', confirmLabel: 'Delete term', danger: true, run: () => removeDoc('terms', t.id), success: 'Term deleted.' })) list.reload();
      }

      main.append(pageHeader('Terms', 'Terms within each academic year.'), list.el);
      list.reload().then(async () => {
        // Fill the year filter now that years are loaded.
        const select = list.el.querySelector('.toolbar__filter select');
        (await yearOptions()).forEach((o) => select?.append(h('option', { value: o.value }, o.label)));
      });
    },
  };
}

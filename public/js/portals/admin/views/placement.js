// Academics › Enrolments (which class each pupil is in, per year) and Teacher assignments.
import { h, uid } from '../../../core/dom.js';
import { required } from '../../../core/validate.js';
import { field } from '../../../components/form.js';
import { formDialog, userError } from '../../../components/form-dialog.js';
import { createListView } from '../../../components/list-view.js';
import { statusBadge, emptyState } from '../../../components/states.js';
import { toast } from '../../../components/toast.js';
import { getAll, getSystem, sortClasses, classOptions, subjectOptions, yearOptions } from '../../../services/reference.js';
import {
  listEnrolments, enrolStudents, setEnrolmentStatus, listAssignments, changeAssignment,
} from '../../../services/academics.js';
import { listStudents, listStaff, fullName } from '../../../services/people.js';
import { pageHeader } from '../../portal.js';
import { rowButton, rowActions, headerButton, confirmThen, attempt } from '../lib.js';

/** Inline selects above a list (year, class…). Calls onChange with { name: value }. */
function pickerBar(pickers, onChange) {
  const values = {};
  const els = pickers.map((p) => {
    const id = uid(`pick-${p.name}`);
    values[p.name] = p.value ?? '';
    const select = h('select', { class: 'select', id, onchange: (e) => { values[p.name] = e.target.value; onChange({ ...values }); } },
      p.placeholder !== undefined && h('option', { value: '' }, p.placeholder),
      p.options.map((o) => h('option', { value: o.value, selected: o.value === values[p.name] }, o.label)));
    return h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, p.label), select);
  });
  return { el: h('div', { class: 'form__row picker-bar' }, els), values };
}

// ------------------------------------------------------------------ enrolments
export function enrolmentsRoute(ctx) {
  return {
    title: 'Enrolments',
    view: async (main) => {
      const system = await getSystem({ fresh: true });
      const classes = (await getAll('classes', { fresh: true })).sort(sortClasses);
      const years = await yearOptions();
      let students = new Map();
      const picker = pickerBar([
        { name: 'yearId', label: 'Academic year', options: years, value: system?.currentYearId ?? years[0]?.value ?? '' },
        { name: 'classId', label: 'Class', options: classes.map((c) => ({ value: c.id, label: c.name })), value: classes[0]?.id ?? '' },
      ], () => list.reload());

      const list = createListView({
        caption: 'Pupils enrolled in the selected class',
        load: async () => {
          const [all, enrolments] = await Promise.all([listStudents(), listEnrolments(picker.values.yearId, picker.values.classId)]);
          students = new Map(all.map((s) => [s.id, s]));
          return enrolments.map((e) => ({ ...e, student: students.get(e.studentId) }))
            .sort((a, b) => (a.student?.searchName ?? a.studentId).localeCompare(b.student?.searchName ?? b.studentId));
        },
        searchText: (e) => `${e.studentId} ${e.student ? fullName(e.student) : ''}`,
        filters: [{ name: 'status', label: 'Status', options: [{ value: 'active', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'withdrawn', label: 'Withdrawn' }], test: (e, v) => e.status === v }],
        columns: [
          { key: 'name', label: 'Pupil', sortable: true, sortValue: (e) => e.student?.searchName, render: (e) => [h('span', {}, e.student ? fullName(e.student) : 'Unknown record'), h('span', { class: 'table__secondary' }, e.studentId)] },
          { key: 'status', label: 'Enrolment', render: (e) => statusBadge(e.status === 'withdrawn' ? 'suspended' : e.status === 'completed' ? 'closed' : 'active', e.status[0].toUpperCase() + e.status.slice(1)) },
          { key: 'actions', label: 'Actions', align: 'actions', render: (e) => rowActions(
            e.status === 'active' && e.student && rowButton('Move', fullName(e.student), () => move(e)),
            e.status === 'active' && rowButton('Withdraw', e.student ? fullName(e.student) : e.studentId, () => withdraw(e)),
            e.status === 'withdrawn' && rowButton('Re-enrol', e.student ? fullName(e.student) : e.studentId, () => reenrol(e))) },
        ],
        actions: [headerButton('Enrol pupils', 'user-plus', () => enrol()), headerButton('Promote class', 'arrow-right', () => promote(), '')],
        empty: { iconName: 'users', title: 'No pupils enrolled', text: 'Use "Enrol pupils" to place pupils in this class for the selected year.' },
      });

      const className = (id) => classes.find((c) => c.id === id)?.name ?? id;

      async function enrol() {
        const { yearId, classId } = picker.values;
        const enrolled = new Set((await listEnrolments(yearId)).filter((e) => e.status === 'active').map((e) => e.studentId));
        const candidates = [...students.values()].filter((s) => s.status === 'active' && !enrolled.has(s.id)).sort((a, b) => a.searchName.localeCompare(b.searchName));
        if (!candidates.length) { toast.info('Every active pupil already has a class for this year.'); return; }
        const boxes = candidates.map((s) => h('input', { type: 'checkbox', value: s.id }));
        const picked = {
          el: h('fieldset', { class: 'field checklist' }, h('legend', { class: 'field__label' }, `Pupils without a class in this year (${candidates.length})`),
            h('div', { class: 'checklist__items' }, candidates.map((s, i) => h('label', { class: 'choice' }, boxes[i], h('span', {}, `${fullName(s)} — ${s.id} (now ${className(s.currentClassId)})`))))),
          input: boxes[0], name: 'ids', label: 'Pupils',
          get value() { return boxes.filter((b) => b.checked).map((b) => b.value); },
          setError() {}, validate: () => null,
        };
        const n = await formDialog({
          title: `Enrol pupils in ${className(classId)}`, size: 'wide', fields: [picked], submitLabel: 'Enrol selected',
          onSubmit: async (v) => {
            if (!v.ids.length) throw userError('Select at least one pupil.');
            await enrolStudents(ctx.profile, v.ids.map((id) => students.get(id)), { yearId, classId });
            return v.ids.length;
          },
        });
        if (n) { toast.success(`${n} ${n === 1 ? 'pupil' : 'pupils'} enrolled.`); list.reload(); }
      }

      async function move(e) {
        const target = field({ name: 'classId', label: 'New class', type: 'select', placeholder: 'Select…', options: classes.filter((c) => c.active && c.id !== e.classId).map((c) => ({ value: c.id, label: c.name })), validators: [required('New class')] });
        const ok = await formDialog({
          title: `Move ${fullName(e.student)}`, fields: [target], submitLabel: 'Move pupil',
          onSubmit: async (v) => { await enrolStudents(ctx.profile, [e.student], { yearId: e.yearId, classId: v.classId }); return true; },
        });
        if (ok) { toast.success('Pupil moved.'); list.reload(); }
      }

      async function withdraw(e) {
        if (await confirmThen({ title: 'Withdraw this enrolment?', message: 'The pupil stays on the school roll; mark the student record "transferred" if they have left the school.', confirmLabel: 'Withdraw', run: () => setEnrolmentStatus(e, 'withdrawn'), success: 'Enrolment withdrawn.' })) list.reload();
      }

      async function reenrol(e) {
        if (await attempt(() => enrolStudents(ctx.profile, [e.student], { yearId: e.yearId, classId: e.classId }), 'Pupil re-enrolled.')) list.reload();
      }

      async function promote() {
        const { yearId, classId } = picker.values;
        const active = list.rows.filter((e) => e.status === 'active' && e.student?.status === 'active');
        if (!active.length) { toast.info('There are no active pupils in this class to promote.'); return; }
        const from = classes.find((c) => c.id === classId);
        const next = classes.find((c) => c.active && c.level === (from?.level ?? 0) + 1);
        const f = {
          yearId: field({ name: 'yearId', label: 'Into academic year', type: 'select', value: years.find((y) => y.value !== yearId)?.value ?? '', placeholder: 'Select…', options: years.filter((y) => y.value !== yearId), validators: [required('Academic year')] }),
          classId: field({ name: 'classId', label: 'Into class', type: 'select', value: next?.id ?? '', placeholder: 'Select…', options: classes.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name })), validators: [required('Class')] }),
        };
        const n = await formDialog({
          title: `Promote ${from?.name ?? classId}`, fields: Object.values(f), submitLabel: `Promote ${active.length} pupils`,
          intro: h('p', {}, `All ${active.length} active pupils move to the chosen class for the new year. Their enrolment for this year is marked completed. Add the new academic year first if it is not listed.`),
          onSubmit: async (v) => {
            await enrolStudents(ctx.profile, active.map((e) => e.student), { yearId: v.yearId, classId: v.classId, completeFromYearId: yearId });
            return active.length;
          },
        });
        if (n) { toast.success(`${n} pupils promoted.`); list.reload(); }
      }

      main.append(pageHeader('Enrolments', 'Which class each pupil is in for each academic year. Changes to the current year also update pupils’ records and logins.'));
      if (!years.length || !classes.length) {
        main.append(h('section', { class: 'panel' }, emptyState({ iconName: 'class', title: 'Add academic years and classes first' })));
        return;
      }
      main.append(h('section', { class: 'panel mb-4' }, h('div', { class: 'panel__body' }, picker.el)), list.el);
      list.reload();
    },
  };
}

// ------------------------------------------------------------------ teacher assignments
export function assignmentsRoute(ctx) {
  return {
    title: 'Teacher assignments',
    view: async (main) => {
      const system = await getSystem({ fresh: true });
      const years = await yearOptions();
      let staff = new Map();
      let classes = new Map();
      let subjects = new Map();
      const picker = pickerBar([{ name: 'yearId', label: 'Academic year', options: years, value: system?.currentYearId ?? years[0]?.value ?? '' }], () => list.reload());

      const list = createListView({
        caption: 'Teacher assignments',
        load: async () => {
          const [s, c, sub, rows] = await Promise.all([listStaff(), getAll('classes'), getAll('subjects'), listAssignments(picker.values.yearId)]);
          staff = new Map(s.map((x) => [x.id, x]));
          classes = new Map(c.map((x) => [x.id, x]));
          subjects = new Map(sub.map((x) => [x.id, x]));
          return rows.sort((a, b) => (staff.get(a.teacherUid)?.displayName ?? '').localeCompare(staff.get(b.teacherUid)?.displayName ?? '')
            || (classes.get(a.classId)?.level ?? 0) - (classes.get(b.classId)?.level ?? 0));
        },
        searchText: (a) => `${staff.get(a.teacherUid)?.displayName ?? ''} ${classes.get(a.classId)?.name ?? ''} ${subjects.get(a.subjectId)?.name ?? ''}`,
        filters: [{ name: 'active', label: 'Status', options: [{ value: 'yes', label: 'Active' }, { value: 'no', label: 'Inactive' }], test: (a, v) => a.active === (v === 'yes') }],
        columns: [
          { key: 'teacher', label: 'Teacher', sortable: true, sortValue: (a) => staff.get(a.teacherUid)?.displayName, render: (a) => staff.get(a.teacherUid)?.displayName ?? a.teacherUid },
          { key: 'class', label: 'Class', sortable: true, sortValue: (a) => classes.get(a.classId)?.level, render: (a) => classes.get(a.classId)?.name ?? a.classId },
          { key: 'subject', label: 'Subject', sortable: true, sortValue: (a) => subjects.get(a.subjectId)?.name, render: (a) => subjects.get(a.subjectId)?.name ?? a.subjectId },
          { key: 'active', label: 'Status', render: (a) => statusBadge(a.active ? 'active' : 'closed', a.active ? 'Active' : 'Inactive') },
          { key: 'actions', label: 'Actions', align: 'actions', render: (a) => {
            const label = `${staff.get(a.teacherUid)?.displayName ?? ''}, ${subjects.get(a.subjectId)?.name ?? ''} ${classes.get(a.classId)?.name ?? ''}`;
            return rowActions(
              rowButton(a.active ? 'Deactivate' : 'Activate', label, () => toggle(a)),
              rowButton('Remove', label, () => remove(a), { iconName: 'trash' }));
          } },
        ],
        actions: [headerButton('Assign teacher', 'plus', () => add())],
        empty: { iconName: 'users', title: 'No assignments for this year', text: 'Assign teachers to the classes and subjects they teach. Teachers only see these classes.' },
      });

      const teacherOf = (a) => staff.get(a.teacherUid) ?? { id: a.teacherUid, displayName: a.teacherUid };

      async function add() {
        if (!staff.size) { // the list may still be loading
          const [st, c, sub] = await Promise.all([listStaff(), getAll('classes'), getAll('subjects')]);
          staff = new Map(st.map((x) => [x.id, x]));
          classes = new Map(c.map((x) => [x.id, x]));
          subjects = new Map(sub.map((x) => [x.id, x]));
        }
        const teachers = [...staff.values()].filter((t) => t.role === 'teacher' && t.status === 'active').sort((a, b) => a.displayName.localeCompare(b.displayName));
        const f = {
          teacher: field({ name: 'teacher', label: 'Teacher', type: 'select', placeholder: 'Select…', options: teachers.map((t) => ({ value: t.id, label: t.displayName })), validators: [required('Teacher')] }),
          classId: field({ name: 'classId', label: 'Class', type: 'select', placeholder: 'Select…', options: await classOptions(), validators: [required('Class')] }),
          subjectId: field({ name: 'subjectId', label: 'Subject', type: 'select', placeholder: 'Select…', options: await subjectOptions(), validators: [required('Subject')] }),
        };
        const ok = await formDialog({
          title: 'Assign teacher', fields: Object.values(f), submitLabel: 'Assign',
          onSubmit: async (v) => {
            const level = classes.get(v.classId)?.level;
            const subject = subjects.get(v.subjectId);
            if (subject && level && !subject.levels.includes(level)) throw userError(`${subject.name} is not taught at Basic ${level}. Edit the subject's levels first.`);
            await changeAssignment(ctx.profile, staff.get(v.teacher), { yearId: picker.values.yearId, teacherUid: v.teacher, classId: v.classId, subjectId: v.subjectId }, 'add');
            return true;
          },
        });
        if (ok) { toast.success('Teacher assigned.'); list.reload(); }
      }

      async function toggle(a) {
        if (await attempt(() => changeAssignment(ctx.profile, teacherOf(a), a, a.active ? 'deactivate' : 'activate'), a.active ? 'Assignment deactivated.' : 'Assignment activated.')) list.reload();
      }

      async function remove(a) {
        if (await confirmThen({ title: 'Remove this assignment?', message: 'The teacher will no longer see this class and subject. Their existing examinations are kept.', confirmLabel: 'Remove', danger: true, run: () => changeAssignment(ctx.profile, teacherOf(a), a, 'remove'), success: 'Assignment removed.' })) list.reload();
      }

      main.append(pageHeader('Teacher assignments', 'Which teacher teaches which subject in which class. Teachers can only see and examine their assigned classes.'),
        h('section', { class: 'panel mb-4' }, h('div', { class: 'panel__body' }, picker.el)), list.el);
      list.reload();
    },
  };
}

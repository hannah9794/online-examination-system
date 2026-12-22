// What the signed-in teacher may work with: active assignments of the current year,
// with class and subject names. Loaded once per view.
import { getAll, getSystem, sortClasses, sortByName } from '../../services/reference.js';
import { listMyAssignments } from '../../services/teacher.js';

export async function teacherScope(ctx) {
  const [system, classes, subjects, terms, years, assignments] = await Promise.all([
    getSystem(), getAll('classes'), getAll('subjects'), getAll('terms'), getAll('academicYears'), listMyAssignments(ctx.profile.id),
  ]);
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const current = assignments.filter((a) => a.active && a.yearId === system?.currentYearId);
  const myClasses = [...new Set(current.map((a) => a.classId))].map((id) => classMap.get(id)).filter(Boolean).sort(sortClasses);
  const mySubjects = [...new Set(current.map((a) => a.subjectId))].map((id) => subjectMap.get(id)).filter(Boolean).sort(sortByName);
  const yearLabel = (id) => years.find((y) => y.id === id)?.label ?? id;
  return {
    system, classMap, subjectMap, assignments: current, myClasses, mySubjects,
    term: terms.find((t) => t.id === system?.currentTermId) ?? null,
    terms: new Map(terms.map((t) => [t.id, t])),
    yearLabel,
    className: (id) => classMap.get(id)?.name ?? id,
    subjectName: (id) => subjectMap.get(id)?.name ?? id,
    /** Levels the teacher teaches for a subject (from their classes). */
    levelsFor: (subjectId) => [...new Set(current.filter((a) => a.subjectId === subjectId).map((a) => classMap.get(a.classId)?.level).filter(Boolean))].sort((a, b) => a - b),
    teaches: (classId, subjectId) => current.some((a) => a.classId === classId && a.subjectId === subjectId),
  };
}

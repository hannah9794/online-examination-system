// Example grading bands for demonstration only (fictional, decision D6).
// The school replaces them with its official scheme in Results › Grading schemes.
// Used by the first-run setup wizard and by the emulator seed script.
export const DEFAULT_GRADING_SCHEMES = [
  { id: 'primary-example', name: 'Primary example (fictional)', levels: [1, 2, 3, 4, 5, 6], bands: [
    { min: 80, max: 100, grade: 'A', remark: 'Advanced' }, { min: 70, max: 79.99, grade: 'P', remark: 'Proficient' },
    { min: 60, max: 69.99, grade: 'AP', remark: 'Approaching proficiency' }, { min: 50, max: 59.99, grade: 'D', remark: 'Developing' },
    { min: 0, max: 49.99, grade: 'B', remark: 'Beginning' }] },
  { id: 'jhs-example', name: 'JHS example (fictional)', levels: [7, 8, 9], bands: [
    { min: 80, max: 100, grade: '1', remark: 'Highest' }, { min: 70, max: 79.99, grade: '2', remark: 'Higher' },
    { min: 60, max: 69.99, grade: '3', remark: 'High' }, { min: 55, max: 59.99, grade: '4', remark: 'High average' },
    { min: 50, max: 54.99, grade: '5', remark: 'Average' }, { min: 45, max: 49.99, grade: '6', remark: 'Low average' },
    { min: 40, max: 44.99, grade: '7', remark: 'Low' }, { min: 35, max: 39.99, grade: '8', remark: 'Lower' },
    { min: 0, max: 34.99, grade: '9', remark: 'Lowest' }] },
];

export const SCHOOL_CLASS_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export const SCHOOL_CLASSES = [
  { level: 1, name: '1st', label: 'Class 1st' },
  { level: 2, name: '2nd', label: 'Class 2nd' },
  { level: 3, name: '3rd', label: 'Class 3rd' },
  { level: 4, name: '4th', label: 'Class 4th' },
  { level: 5, name: '5th', label: 'Class 5th' },
  { level: 6, name: '6th', label: 'Class 6th' },
  { level: 7, name: '7th', label: 'Class 7th' },
  { level: 8, name: '8th', label: 'Class 8th' },
  { level: 9, name: '9th', label: 'Class 9th' },
  { level: 10, name: '10th', label: 'Class 10th' },
];

export const SCHOOL_CLASS_NAMES = SCHOOL_CLASSES.map((c) => c.name);
export const SCHOOL_SECTIONS = ['A', 'B'];
export const SCHOOL_EXAM_TERMS = ['Term 1', 'Half Yearly', 'Term 2', 'Annual Exam'];
export const DEFAULT_ACADEMIC_YEAR = '2026-2027';

export const formatSchoolClassLabel = (student) => {
  if (!student) return '—';
  const cls = student.className || student.course || '';
  const sec = student.section ? `-${student.section}` : '';
  if (!cls) return '—';
  return /^(10|[1-9])(st|nd|rd|th)$/i.test(cls) ? `Class ${cls}${sec}` : `${cls}${sec}`;
};

export const getSubjectsForClassName = (classNameOrLevel) => {
  const match = String(classNameOrLevel || '').match(/(10|[1-9])/);
  const lvl = match ? parseInt(match[1], 10) : 1;
  if (lvl <= 2) return ['English', 'Hindi', 'Mathematics', 'Environmental Studies', 'Art & Craft'];
  if (lvl <= 5) return ['English', 'Hindi', 'Mathematics', 'Environmental Studies', 'Computer Basics'];
  if (lvl <= 8) return ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Computer Science'];
  return ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Information Technology'];
};

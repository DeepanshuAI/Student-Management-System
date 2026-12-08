import { useState, useEffect } from 'react';
import { studentApi, gradesApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import {
  SCHOOL_CLASSES,
  SCHOOL_SECTIONS,
  SCHOOL_EXAM_TERMS,
  getSubjectsForClassName,
} from '../utils/schoolClasses';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Award, Loader2, Save } from 'lucide-react';

const ResultsManagement = ({ mode = 'results', addToast }) => {
  const { user } = useAuth();
  const isTeacher = user?.role === 'teacher';
  const availableClasses = isTeacher && user?.assignedClasses?.length
    ? SCHOOL_CLASSES.filter((c) => user.assignedClasses.includes(c.name))
    : SCHOOL_CLASSES;

  const [className, setClassName] = useState(availableClasses[0]?.name || '1st');
  const [section, setSection] = useState('all');
  const [examTerm, setExamTerm] = useState(SCHOOL_EXAM_TERMS[0]);
  const [subject, setSubject] = useState(getSubjectsForClassName(availableClasses[0]?.name || '1st')[0]);

  const [students, setStudents] = useState([]);
  const [marks, setMarks] = useState({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const classSubjects = getSubjectsForClassName(className);

  useEffect(() => {
    if (!classSubjects.includes(subject)) {
      setSubject(classSubjects[0]);
    }
  }, [className]);

  useEffect(() => {
    if (subject.trim() === '') return;
    fetchData();
  }, [className, section, examTerm, subject]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [resStudents, resGrades] = await Promise.all([
        studentApi.getAll({
          className,
          ...(section !== 'all' ? { section } : {}),
          limit: 100,
          sortBy: 'rollNumber',
          sortOrder: 'asc',
        }),
        gradesApi.getBatch(examTerm, subject, {
          course: className,
          ...(section !== 'all' ? { section } : {}),
        }),
      ]);
      const currentStudents = resStudents.data.students || [];
      const existingGrades = resGrades.data || [];

      const marksMap = {};
      currentStudents.forEach((s) => {
        const found = existingGrades.find((g) => g.studentId === s.studentId);
        marksMap[s.studentId] = found ? found.grade : '';
      });

      setStudents(currentStudents);
      setMarks(marksMap);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load examination marks', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleMarkChange = (studentId, val) => {
    setMarks((prev) => ({ ...prev, [studentId]: val }));
  };

  const handleSave = async () => {
    if (!subject || !examTerm) return addToast('Please choose examination term and subject', 'error');
    setSaving(true);
    try {
      const records = students
        .filter((s) => marks[s.studentId] !== undefined && String(marks[s.studentId]).trim() !== '')
        .map((s) => ({
          studentId: s.studentId,
          grade: String(marks[s.studentId]).trim(),
        }));

      await gradesApi.saveBatch({
        semester: examTerm,
        examTerm,
        subject,
        className,
        course: className,
        section: section === 'all' ? '' : section,
        records,
      });
      addToast(`Saved ${subject} marks for Class ${className} (${examTerm})`, 'success');
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to save marks', 'error');
    } finally {
      setSaving(false);
    }
  };

  const determineStatusBadge = (mark) => {
    if (!mark) return null;
    const numeric = parseFloat(mark);
    if (!Number.isNaN(numeric)) {
      return numeric >= 35 ? (
        <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded text-xs font-bold">PASS</span>
      ) : (
        <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded text-xs font-bold">FAIL</span>
      );
    }
    const upper = String(mark).toUpperCase();
    return ['A', 'A+', 'B', 'B+', 'C', 'C+'].includes(upper) ? (
      <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded text-xs font-bold">PASS</span>
    ) : (
      <span className="bg-amber-100 text-amber-700 px-2 py-0.5 rounded text-xs font-bold">GRADED</span>
    );
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-display font-bold tracking-tight">
            {mode === 'examinations' ? 'Examinations & Marks Entry' : 'Academic Results & Marks'}
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage term assessments and subject marks across Classes 1st–10th
          </p>
        </div>
        <Button onClick={handleSave} disabled={saving || loading || students.length === 0 || !subject.trim()}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Save &amp; Publish Marks
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-4 border-b bg-muted/10 space-y-3">
          <div className="flex flex-col xl:flex-row gap-3 justify-between">
            <div>
              <CardTitle className="flex items-center text-base gap-2">
                <Award className="h-5 w-5 text-emerald-500" /> Examination &amp; Subject Filter
              </CardTitle>
              <CardDescription>Select Class, Section, Exam Term, and Subject</CardDescription>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <select
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
              >
                {availableClasses.map((c) => <option key={c.name} value={c.name}>{c.label}</option>)}
              </select>
              <select
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
                value={section}
                onChange={(e) => setSection(e.target.value)}
              >
                <option value="all">All Sections</option>
                {SCHOOL_SECTIONS.map((s) => <option key={s} value={s}>Sec {s}</option>)}
              </select>
              <select
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
                value={examTerm}
                onChange={(e) => setExamTerm(e.target.value)}
              >
                {SCHOOL_EXAM_TERMS.map((term) => <option key={term} value={term}>{term}</option>)}
              </select>
              <select
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              >
                {classSubjects.map((sub) => <option key={sub} value={sub}>{sub}</option>)}
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="flex flex-col items-center justify-center p-12 text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin text-primary mb-3" />
              <p className="text-sm">Fetching examination roster...</p>
            </div>
          ) : students.length === 0 ? (
            <div className="p-12 text-center text-sm text-muted-foreground">
              No students enrolled for Class {className}{section !== 'all' ? ` Section ${section}` : ''}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/40 border-b">
                  <tr>
                    <th className="px-5 py-3.5 font-medium">Roll #</th>
                    <th className="px-5 py-3.5 font-medium">Admission #</th>
                    <th className="px-5 py-3.5 font-medium">Student Name</th>
                    <th className="px-5 py-3.5 font-medium">Marks (Out of 100)</th>
                    <th className="px-5 py-3.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {students.map((student) => (
                    <tr key={student._id} className="hover:bg-muted/20">
                      <td className="px-5 py-3 font-mono text-xs font-semibold">{student.rollNumber || '—'}</td>
                      <td className="px-5 py-3 font-mono text-xs">{student.admissionNumber || student.studentId}</td>
                      <td className="px-5 py-3 font-medium">
                        {student.fullName}
                        <span className="ml-2 text-xs text-muted-foreground">Sec {student.section}</span>
                      </td>
                      <td className="px-5 py-3">
                        <Input
                          className="w-28 h-9 text-sm font-mono"
                          placeholder="0 - 100"
                          value={marks[student.studentId] ?? ''}
                          onChange={(e) => handleMarkChange(student.studentId, e.target.value)}
                        />
                      </td>
                      <td className="px-5 py-3 text-right">
                        {determineStatusBadge(marks[student.studentId])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default ResultsManagement;

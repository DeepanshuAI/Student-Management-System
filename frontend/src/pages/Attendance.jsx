import { useState, useEffect } from 'react';
import { studentApi, attendanceApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import { SCHOOL_CLASSES, SCHOOL_SECTIONS } from '../utils/schoolClasses';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { CalendarCheck, Search, Loader2, Save } from 'lucide-react';

const Attendance = ({ addToast }) => {
  const { user } = useAuth();
  const isTeacher = user?.role === 'teacher';
  const availableClasses = isTeacher && user?.assignedClasses?.length
    ? SCHOOL_CLASSES.filter((c) => user.assignedClasses.includes(c.name))
    : SCHOOL_CLASSES;

  const [className, setClassName] = useState(availableClasses[0]?.name || '1st');
  const [section, setSection] = useState('A');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [students, setStudents] = useState([]);
  const [attendance, setAttendance] = useState({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (availableClasses.length > 0 && !availableClasses.some((c) => c.name === className)) {
      setClassName(availableClasses[0].name);
    }
  }, [user?._id]);

  useEffect(() => {
    if (className) fetchData();
  }, [className, section, date]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [resStudents, resAttendance] = await Promise.all([
        studentApi.getAll({ className, ...(section !== 'all' ? { section } : {}), limit: 100, sortBy: 'rollNumber', sortOrder: 'asc' }),
        attendanceApi.get(className, date, section === 'all' ? '' : section),
      ]);
      const currentStudents = resStudents.data.students || [];
      const records = resAttendance.data?.records || [];

      const attendanceMap = {};
      currentStudents.forEach((s) => {
        const existing = records.find((r) => r.studentId === s.studentId);
        attendanceMap[s.studentId] = existing ? existing.status : 'Present';
      });

      setStudents(currentStudents);
      setAttendance(attendanceMap);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load attendance roster', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = (studentId, status) => {
    setAttendance((prev) => ({ ...prev, [studentId]: status }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const records = students.map((s) => ({
        studentId: s.studentId,
        rollNumber: s.rollNumber,
        status: attendance[s.studentId] || 'Present',
      }));

      await attendanceApi.save({
        className,
        course: className,
        section: section === 'all' ? '' : section,
        date,
        records,
      });
      addToast(`Attendance saved for Class ${className}${section !== 'all' ? `-${section}` : ''}`, 'success');
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to save attendance', 'error');
    } finally {
      setSaving(false);
    }
  };

  const getStatusColor = (status) => {
    if (status === 'Present') return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800';
    if (status === 'Absent') return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800';
    if (status === 'Late') return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200 dark:border-amber-800';
    return '';
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-display font-bold tracking-tight">Class Attendance</h2>
          <p className="text-sm text-muted-foreground">Daily roll-call register for Classes 1st–10th</p>
        </div>
        <Button onClick={handleSave} disabled={saving || loading || students.length === 0}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Save Attendance
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-4 border-b bg-muted/10 flex flex-col lg:flex-row gap-4 justify-between">
          <div>
            <CardTitle className="flex items-center text-base gap-2">
              <CalendarCheck className="h-5 w-5 text-primary" /> Class &amp; Section Filter
            </CardTitle>
            <CardDescription>Select a class, section, and date</CardDescription>
          </div>

          <div className="flex flex-wrap gap-3">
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
              {SCHOOL_SECTIONS.map((sec) => <option key={sec} value={sec}>Section {sec}</option>)}
            </select>
            <input
              type="date"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="flex flex-col items-center justify-center p-12 text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin text-primary mb-3" />
              <p className="text-sm">Loading class register...</p>
            </div>
          ) : students.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
              <Search className="h-8 w-8 mb-3 opacity-60" />
              <p>No students enrolled in Class {className}{section !== 'all' ? ` Section ${section}` : ''}.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/40 border-b">
                  <tr>
                    <th className="px-5 py-3.5 font-medium">Roll #</th>
                    <th className="px-5 py-3.5 font-medium">Admission #</th>
                    <th className="px-5 py-3.5 font-medium">Student Name</th>
                    <th className="px-5 py-3.5 font-medium">Quick Mark</th>
                    <th className="px-5 py-3.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {students.map((student) => {
                    const status = attendance[student.studentId];
                    return (
                      <tr key={student._id} className="hover:bg-muted/20">
                        <td className="px-5 py-3 font-mono text-xs font-semibold">{student.rollNumber || '—'}</td>
                        <td className="px-5 py-3 font-mono text-xs">{student.admissionNumber || student.studentId}</td>
                        <td className="px-5 py-3 font-medium">
                          {student.fullName}
                          <span className="ml-2 text-xs text-muted-foreground">Sec {student.section}</span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex gap-1.5">
                            {['Present', 'Absent', 'Late'].map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => handleStatusChange(student.studentId, st)}
                                className={`px-3 py-1 rounded-md text-xs font-medium border transition-colors ${
                                  status === st
                                    ? st === 'Present'
                                      ? 'bg-emerald-500 text-white border-emerald-600'
                                      : st === 'Absent'
                                        ? 'bg-red-500 text-white border-red-600'
                                        : 'bg-amber-500 text-white border-amber-600'
                                    : 'bg-background hover:bg-muted'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getStatusColor(status)}`}>
                            {status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default Attendance;

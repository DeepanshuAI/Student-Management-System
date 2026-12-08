import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { feesApi, studentApi, attendanceApi, gradesApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import { formatSchoolClassLabel } from '../utils/schoolClasses';
import { formatCurrency, formatDate } from '../components/fees/FeeShared';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import {
  Users,
  User,
  CalendarCheck,
  Award,
  IndianRupee,
  Loader2,
  ArrowRight,
  Printer,
  BookOpen,
} from 'lucide-react';

const STORAGE_CHILD_KEY = 'stuman_selected_child_id';

const ParentStudentPortal = ({ section = 'overview', addToast }) => {
  const { user } = useAuth();
  const isParent = user?.role === 'parent';

  const [students, setStudents] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(true);

  const [profile, setProfile] = useState(null);
  const [attendanceData, setAttendanceData] = useState(null);
  const [grades, setGrades] = useState([]);
  const [feeSummary, setFeeSummary] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    const loadChildren = async () => {
      setLoadingStudents(true);
      try {
        const res = await feesApi.getMyStudents();
        const list = res.data.students || [];
        setStudents(list);
        if (list.length > 0) {
          const saved = localStorage.getItem(STORAGE_CHILD_KEY);
          const match = list.find((s) => String(s._id) === String(saved));
          setSelectedStudentId((match || list[0])._id);
        }
      } catch {
        addToast('Failed to load linked student information', 'error');
      } finally {
        setLoadingStudents(false);
      }
    };
    loadChildren();
  }, []);

  useEffect(() => {
    if (!selectedStudentId) return;
    localStorage.setItem(STORAGE_CHILD_KEY, selectedStudentId);
    loadStudentPortalData(selectedStudentId);
  }, [selectedStudentId]);

  const loadStudentPortalData = async (studentId) => {
    setLoadingDetail(true);
    try {
      const [stuRes, attRes, grRes, feeRes] = await Promise.all([
        studentApi.getById(studentId),
        attendanceApi.getForStudent(studentId).catch(() => ({ data: null })),
        gradesApi.getForStudent(studentId).catch(() => ({ data: [] })),
        feesApi.getStudentInvoices(studentId).catch(() => ({ data: null })),
      ]);
      setProfile(stuRes.data);
      setAttendanceData(attRes.data);
      setGrades(grRes.data || []);
      setFeeSummary(feeRes.data?.summary || null);
    } catch (err) {
      addToast(err.response?.data?.message || 'Unable to load student portal data', 'error');
    } finally {
      setLoadingDetail(false);
    }
  };

  if (loadingStudents) {
    return (
      <div className="flex items-center justify-center min-h-[55vh] gap-2 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-500" /> Loading your portal...
      </div>
    );
  }

  if (students.length === 0) {
    return (
      <Card className="glass-card border-border/60 max-w-xl mx-auto mt-10">
        <CardContent className="p-8 text-center space-y-2">
          <Users className="h-10 w-10 text-muted-foreground mx-auto" />
          <h3 className="text-lg font-display font-bold">No Student Record Linked</h3>
          <p className="text-sm text-muted-foreground">Contact the school administration office to link your child account.</p>
        </CardContent>
      </Card>
    );
  }

  const activeStudent = profile || students.find((s) => s._id === selectedStudentId) || students[0];

  const numericMarks = grades.map((g) => Number(g.marks ?? g.grade)).filter((n) => !Number.isNaN(n));
  const avgMarks = numericMarks.length > 0 ? Math.round(numericMarks.reduce((a, b) => a + b, 0) / numericMarks.length) : null;

  return (
    <div className="space-y-6 pb-10">
      {/* Header + Family Child Switcher */}
      <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-500/10 via-card to-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <Badge className="bg-emerald-600 text-white text-[10px]">
            {isParent ? 'Parent Portal' : 'Student Portal'}
          </Badge>
          <h2 className="text-2xl sm:text-3xl font-display font-bold">
            {activeStudent.fullName}
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Admission #: <span className="font-mono font-semibold text-foreground">{activeStudent.admissionNumber || activeStudent.studentId}</span>
            {' · '}
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">{formatSchoolClassLabel(activeStudent)}</span>
            {' · '}Roll #{activeStudent.rollNumber || '—'}
          </p>
        </div>

        {isParent && students.length > 1 && (
          <div className="flex flex-col sm:items-end gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Switch Child ({students.length} Linked)
            </span>
            <div className="flex flex-wrap gap-2">
              {students.map((st) => (
                <button
                  key={st._id}
                  type="button"
                  onClick={() => setSelectedStudentId(st._id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    st._id === selectedStudentId
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-card hover:bg-muted'
                  }`}
                >
                  {st.fullName} (Class {st.className || st.course})
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {loadingDetail ? (
        <div className="flex items-center justify-center h-48 gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-500" /> Refreshing student records...
        </div>
      ) : (
        <>
          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="kpi-card p-5">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs font-semibold uppercase text-muted-foreground">Class</span>
                    <BookOpen className="h-4 w-4 text-primary" />
                  </div>
                  <div className="text-2xl font-display font-bold">{formatSchoolClassLabel(activeStudent)}</div>
                  <p className="text-xs text-muted-foreground mt-1">{activeStudent.academicYear || '2026-2027'}</p>
                </div>

                <div className="kpi-card p-5">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs font-semibold uppercase text-muted-foreground">Attendance</span>
                    <CalendarCheck className="h-4 w-4 text-emerald-500" />
                  </div>
                  <div className="text-2xl font-display font-bold text-emerald-600">
                    {attendanceData?.summary?.attendancePercentage ?? 0}%
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {attendanceData?.summary?.present ?? 0}/{attendanceData?.summary?.totalDays ?? 0} days present
                  </p>
                </div>

                <div className="kpi-card p-5">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs font-semibold uppercase text-muted-foreground">Exam Average</span>
                    <Award className="h-4 w-4 text-amber-500" />
                  </div>
                  <div className="text-2xl font-display font-bold">{avgMarks !== null ? `${avgMarks}%` : '—'}</div>
                  <p className="text-xs text-muted-foreground mt-1">{grades.length} subject record(s)</p>
                </div>

                <div className="kpi-card p-5">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs font-semibold uppercase text-muted-foreground">Fee Due</span>
                    <IndianRupee className="h-4 w-4 text-rose-500" />
                  </div>
                  <div className="text-2xl font-display font-bold text-rose-600">
                    {formatCurrency(feeSummary?.outstandingBalance ?? 0)}
                  </div>
                  <Link to="/fees" className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 mt-1">
                    Pay / View Invoices <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <Card className="glass-card border-border/60">
                  <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
                    <CardTitle className="text-base">Recent Examination Scores</CardTitle>
                    <Link to="/portal/results" className="text-xs text-primary hover:underline">Full Report Card</Link>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2 text-sm">
                    {grades.slice(0, 4).map((g) => (
                      <div key={g._id} className="flex justify-between py-1.5 border-b last:border-0">
                        <span>{g.subject} <span className="text-xs text-muted-foreground">({g.examTerm || g.semester})</span></span>
                        <span className="font-mono font-bold text-emerald-600">{g.grade}</span>
                      </div>
                    ))}
                    {grades.length === 0 && <p className="text-xs text-muted-foreground">No exam marks available yet.</p>}
                  </CardContent>
                </Card>

                <Card className="glass-card border-border/60">
                  <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
                    <CardTitle className="text-base">Recent Attendance</CardTitle>
                    <Link to="/portal/attendance" className="text-xs text-primary hover:underline">All Dates</Link>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2 text-sm">
                    {(attendanceData?.history || []).slice(0, 5).map((h, i) => (
                      <div key={i} className="flex justify-between py-1.5 border-b last:border-0">
                        <span>{formatDate(h.date)}</span>
                        <Badge variant="outline">{h.status}</Badge>
                      </div>
                    ))}
                    {!(attendanceData?.history || []).length && (
                      <p className="text-xs text-muted-foreground">No daily attendance recorded yet.</p>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {/* PROFILE / MY CHILDREN */}
          {section === 'profile' && (
            <div className="space-y-5">
              {isParent && students.length > 1 && (
                <div className="grid sm:grid-cols-2 gap-4">
                  {students.map((st) => (
                    <Card
                      key={st._id}
                      onClick={() => setSelectedStudentId(st._id)}
                      className={`cursor-pointer transition-all ${
                        st._id === selectedStudentId ? 'border-emerald-500 ring-1 ring-emerald-500' : 'hover:border-primary/40'
                      }`}
                    >
                      <CardContent className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold">{st.fullName}</div>
                          <div className="text-xs text-muted-foreground">
                            {formatSchoolClassLabel(st)} · Roll #{st.rollNumber || '—'} · {st.admissionNumber || st.studentId}
                          </div>
                        </div>
                        <Badge variant={st._id === selectedStudentId ? 'default' : 'outline'}>
                          {st._id === selectedStudentId ? 'Viewing' : 'Select'}
                        </Badge>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}

              <Card className="glass-card border-border/60">
                <CardHeader className="border-b">
                  <CardTitle className="text-base flex items-center gap-2">
                    <User className="h-4 w-4 text-primary" /> Student Academic &amp; Personal Profile
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                  <div><span className="text-xs text-muted-foreground block">Full Name</span><span className="font-semibold">{activeStudent.fullName}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Admission Number</span><span className="font-mono font-semibold">{activeStudent.admissionNumber || activeStudent.studentId}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Class &amp; Section</span><span className="font-semibold">{formatSchoolClassLabel(activeStudent)}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Roll Number</span><span className="font-mono font-semibold">{activeStudent.rollNumber || '—'}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Date of Birth</span><span className="font-semibold">{activeStudent.dateOfBirth ? formatDate(activeStudent.dateOfBirth) : `${activeStudent.age} yrs`}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Academic Year</span><span className="font-semibold">{activeStudent.academicYear || '2026-2027'}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Guardian</span><span className="font-semibold">{activeStudent.guardianName || '—'} ({activeStudent.guardianRelationship || 'Parent'})</span></div>
                  <div><span className="text-xs text-muted-foreground block">Guardian Phone</span><span className="font-semibold">{activeStudent.guardianPhone || activeStudent.phone}</span></div>
                  <div><span className="text-xs text-muted-foreground block">Residential Address</span><span className="font-semibold">{activeStudent.address}</span></div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* ATTENDANCE */}
          {section === 'attendance' && (
            <Card className="glass-card border-border/60">
              <CardHeader className="border-b">
                <CardTitle className="text-base">Attendance History — {activeStudent.fullName}</CardTitle>
                <CardDescription>Class {activeStudent.className || activeStudent.course} · Section {activeStudent.section}</CardDescription>
              </CardHeader>
              <CardContent className="p-6 space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="rounded-xl border p-3"><div className="text-xl font-bold">{attendanceData?.summary?.totalDays ?? 0}</div><div className="text-xs text-muted-foreground">Recorded Days</div></div>
                  <div className="rounded-xl border p-3"><div className="text-xl font-bold text-emerald-600">{attendanceData?.summary?.present ?? 0}</div><div className="text-xs text-muted-foreground">Present</div></div>
                  <div className="rounded-xl border p-3"><div className="text-xl font-bold text-rose-600">{attendanceData?.summary?.absent ?? 0}</div><div className="text-xs text-muted-foreground">Absent</div></div>
                  <div className="rounded-xl border p-3"><div className="text-xl font-bold text-primary">{attendanceData?.summary?.attendancePercentage ?? 0}%</div><div className="text-xs text-muted-foreground">Attendance Rate</div></div>
                </div>
                <div className="divide-y border rounded-xl text-sm">
                  {(attendanceData?.history || []).length === 0 ? (
                    <div className="p-6 text-center text-muted-foreground">No attendance records logged yet.</div>
                  ) : (
                    attendanceData.history.map((h, idx) => (
                      <div key={idx} className="flex items-center justify-between px-4 py-3">
                        <span>{formatDate(h.date)}</span>
                        <Badge variant="outline">{h.status}</Badge>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* RESULTS & REPORT CARD */}
          {section === 'results' && (
            <Card className="glass-card border-border/60">
              <CardHeader className="border-b flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Academic Results &amp; Report Card</CardTitle>
                  <CardDescription>
                    {activeStudent.fullName} · {formatSchoolClassLabel(activeStudent)} · Adm #: {activeStudent.admissionNumber || activeStudent.studentId}
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Report Card
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                {grades.length === 0 ? (
                  <div className="p-8 text-center text-sm text-muted-foreground">No examination results published yet.</div>
                ) : (
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Examination Term</th>
                        <th className="px-5 py-3 font-semibold">Subject</th>
                        <th className="px-5 py-3 font-semibold">Marks / Score</th>
                        <th className="px-5 py-3 font-semibold">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {grades.map((g) => (
                        <tr key={g._id}>
                          <td className="px-5 py-3">{g.examTerm || g.semester}</td>
                          <td className="px-5 py-3 font-medium">{g.subject}</td>
                          <td className="px-5 py-3 font-mono font-bold text-emerald-600">{g.grade}</td>
                          <td className="px-5 py-3 text-xs text-muted-foreground">{g.comments || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
};

export default ParentStudentPortal;

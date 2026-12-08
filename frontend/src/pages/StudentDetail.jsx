import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { studentApi, gradesApi, attendanceApi, feesApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import { formatSchoolClassLabel, SCHOOL_EXAM_TERMS } from '../utils/schoolClasses';
import { formatCurrency, formatDate, FeeStatusBadge } from '../components/fees/FeeShared';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import {
  ArrowLeft,
  Edit,
  User,
  Users,
  BookOpen,
  CalendarCheck,
  Award,
  IndianRupee,
  FileText,
  Upload,
  PlusCircle,
  Trash2,
  Loader2,
  Printer,
  LayoutGrid,
} from 'lucide-react';

const DETAIL_TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'personal', label: 'Personal Info', icon: User },
  { id: 'guardian', label: 'Parent / Guardian', icon: Users },
  { id: 'academic', label: 'Academic Info', icon: BookOpen },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { id: 'results', label: 'Exams & Results', icon: Award },
  { id: 'fees', label: 'Fee Info', icon: IndianRupee, adminOnlyFinance: true },
  { id: 'documents', label: 'Documents', icon: FileText },
];

const StudentDetail = ({ addToast }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canSeeFinance = isAdmin || ['parent', 'student'].includes(user?.role);

  const [activeTab, setActiveTab] = useState('overview');
  const [student, setStudent] = useState(null);
  const [grades, setGrades] = useState([]);
  const [attendanceData, setAttendanceData] = useState(null);
  const [feeInvoices, setFeeInvoices] = useState([]);
  const [loading, setLoading] = useState(true);

  const [newGrade, setNewGrade] = useState({ subject: '', grade: '', semester: SCHOOL_EXAM_TERMS[0] });
  const [addingGrade, setAddingGrade] = useState(false);

  const [docFile, setDocFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    fetchData();
  }, [id]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const requests = [
        studentApi.getById(id),
        gradesApi.getForStudent(id),
        attendanceApi.getForStudent(id).catch(() => ({ data: null })),
      ];
      if (canSeeFinance) {
        requests.push(feesApi.getStudentInvoices(id).catch(() => ({ data: { invoices: [] } })));
      }
      const [studentRes, gradesRes, attRes, feeRes] = await Promise.all(requests);
      setStudent(studentRes.data);
      setGrades((gradesRes.data || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      setAttendanceData(attRes.data);
      if (feeRes?.data?.invoices) setFeeInvoices(feeRes.data.invoices);
    } catch (err) {
      addToast(err.response?.data?.message || 'Student not found or access denied', 'error');
      navigate(['parent', 'student'].includes(user?.role) ? '/portal' : '/students');
    } finally {
      setLoading(false);
    }
  };

  const handleGradeSubmit = async (e) => {
    e.preventDefault();
    if (!newGrade.subject || !newGrade.grade || !newGrade.semester) {
      return addToast('Term, subject, and marks/grade are required', 'error');
    }
    setAddingGrade(true);
    try {
      const res = await gradesApi.addGrade(id, { ...newGrade, examTerm: newGrade.semester });
      setGrades([res.data, ...grades]);
      setNewGrade({ subject: '', grade: '', semester: SCHOOL_EXAM_TERMS[0] });
      addToast('Marks recorded successfully', 'success');
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to record marks', 'error');
    } finally {
      setAddingGrade(false);
    }
  };

  const handleDeleteGrade = async (gradeId) => {
    try {
      await gradesApi.deleteGrade(gradeId);
      setGrades(grades.filter((g) => g._id !== gradeId));
      addToast('Mark entry removed', 'success');
    } catch {
      addToast('Failed to remove mark entry. Only admins can delete grades.', 'error');
    }
  };

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!docFile) return addToast('Please choose a file first', 'error');
    setUploading(true);
    const formData = new FormData();
    formData.append('document', docFile);
    try {
      await studentApi.uploadDocument(id, formData);
      const updatedProfile = await studentApi.getById(id);
      setStudent(updatedProfile.data);
      setDocFile(null);
      const inputEl = document.getElementById('file-upload-input');
      if (inputEl) inputEl.value = '';
      addToast('Document uploaded successfully', 'success');
    } catch {
      addToast('Failed to upload document', 'error');
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-muted-foreground font-medium">Loading student profile...</p>
      </div>
    );
  }

  if (!student) return null;

  const visibleTabs = DETAIL_TABS.filter((t) => !t.adminOnlyFinance || canSeeFinance);

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <Button variant="ghost" onClick={() => navigate('/students')} className="-ml-3 text-muted-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Students
        </Button>
        {isAdmin && (
          <Link to={`/students/${id}/edit`}>
            <Button variant="outline"><Edit className="mr-2 h-4 w-4" /> Edit Student</Button>
          </Link>
        )}
      </div>

      {/* Hero Banner */}
      <Card className="glass-card border-border/60 overflow-hidden">
        <CardContent className="p-6 flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
          {student.photoUrl ? (
            <img src={student.photoUrl} alt={student.fullName} className="h-24 w-24 rounded-2xl object-cover border shadow" />
          ) : (
            <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl bg-gradient-violet text-white shadow-lg">
              <span className="text-3xl font-bold">{student.fullName?.[0]?.toUpperCase()}</span>
            </div>
          )}
          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap justify-center sm:justify-start items-center gap-2">
              <h2 className="text-2xl sm:text-3xl font-display font-bold">{student.fullName}</h2>
              <Badge variant="outline">{student.status || 'Active'}</Badge>
            </div>
            <div className="flex flex-wrap justify-center sm:justify-start items-center gap-2.5 text-xs text-muted-foreground">
              <span className="font-mono px-2 py-0.5 rounded bg-secondary text-secondary-foreground font-semibold">
                Adm #: {student.admissionNumber || student.studentId}
              </span>
              <span className="px-2.5 py-0.5 rounded bg-primary/10 text-primary font-semibold">
                {formatSchoolClassLabel(student)}
              </span>
              <span>Roll #{student.rollNumber || '—'}</span>
              <span>Session {student.academicYear || '2026-2027'}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 8-Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-border/60">
        {visibleTabs.map(({ id: tabId, label, icon: Icon }) => (
          <button
            key={tabId}
            onClick={() => setActiveTab(tabId)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors ${
              activeTab === tabId
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 1. Overview */}
      {activeTab === 'overview' && (
        <div className="grid md:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Academic Class</CardTitle></CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatSchoolClassLabel(student)}</div>
              <p className="text-xs text-muted-foreground mt-1">
                Roll #{student.rollNumber || '—'} · {student.academicYear || '2026-2027'}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Attendance Summary</CardTitle></CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-emerald-600">{attendanceData?.summary?.attendancePercentage ?? 0}%</div>
              <p className="text-xs text-muted-foreground mt-1">
                Present {attendanceData?.summary?.present ?? 0} of {attendanceData?.summary?.totalDays ?? 0} day(s)
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Guardian Contact</CardTitle></CardHeader>
            <CardContent>
              <div className="text-base font-bold">{student.guardianName || 'Not Recorded'}</div>
              <p className="text-xs text-muted-foreground mt-1">
                {student.guardianRelationship || 'Parent'} · {student.guardianPhone || student.phone}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 2. Personal Information */}
      {activeTab === 'personal' && (
        <Card>
          <CardHeader className="border-b"><CardTitle className="text-base">Personal Information</CardTitle></CardHeader>
          <CardContent className="p-6 grid sm:grid-cols-2 gap-4 text-sm">
            <div><span className="text-xs text-muted-foreground block">Student Full Name</span><span className="font-semibold">{student.fullName}</span></div>
            <div><span className="text-xs text-muted-foreground block">Date of Birth / Age</span><span className="font-semibold">{student.dateOfBirth ? formatDate(student.dateOfBirth) : '—'} ({student.age} yrs)</span></div>
            <div><span className="text-xs text-muted-foreground block">Gender</span><span className="font-semibold">{student.gender}</span></div>
            <div><span className="text-xs text-muted-foreground block">Student Email</span><span className="font-semibold">{student.email}</span></div>
            <div><span className="text-xs text-muted-foreground block">Primary Phone</span><span className="font-semibold">{student.phone}</span></div>
            <div><span className="text-xs text-muted-foreground block">Residential Address</span><span className="font-semibold">{student.address}</span></div>
          </CardContent>
        </Card>
      )}

      {/* 3. Parent/Guardian Information */}
      {activeTab === 'guardian' && (
        <Card>
          <CardHeader className="border-b"><CardTitle className="text-base">Parent / Guardian Information</CardTitle></CardHeader>
          <CardContent className="p-6 grid sm:grid-cols-2 gap-4 text-sm">
            <div><span className="text-xs text-muted-foreground block">Parent / Guardian Name</span><span className="font-semibold">{student.guardianName || '—'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Relationship</span><span className="font-semibold">{student.guardianRelationship || 'Parent'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Phone Number</span><span className="font-semibold">{student.guardianPhone || '—'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Email Address</span><span className="font-semibold">{student.guardianEmail || '—'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Emergency Contact</span><span className="font-semibold">{student.emergencyContact || student.guardianPhone || '—'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Guardian Address</span><span className="font-semibold">{student.guardianAddress || student.address}</span></div>
          </CardContent>
        </Card>
      )}

      {/* 4. Academic Information */}
      {activeTab === 'academic' && (
        <Card>
          <CardHeader className="border-b"><CardTitle className="text-base">Academic Information</CardTitle></CardHeader>
          <CardContent className="p-6 grid sm:grid-cols-2 gap-4 text-sm">
            <div><span className="text-xs text-muted-foreground block">Admission Number</span><span className="font-mono font-semibold">{student.admissionNumber || student.studentId}</span></div>
            <div><span className="text-xs text-muted-foreground block">Class &amp; Section</span><span className="font-semibold">{formatSchoolClassLabel(student)}</span></div>
            <div><span className="text-xs text-muted-foreground block">Roll Number</span><span className="font-mono font-semibold">{student.rollNumber || '—'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Academic Year</span><span className="font-semibold">{student.academicYear || '2026-2027'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Admission Date</span><span className="font-semibold">{formatDate(student.admissionDate || student.enrollmentDate)}</span></div>
            <div><span className="text-xs text-muted-foreground block">Class Teacher</span><span className="font-semibold">{student.classTeacherId?.name || 'Assigned per Class Settings'}</span></div>
            <div><span className="text-xs text-muted-foreground block">Enrollment Status</span><Badge variant="outline">{student.status || 'Active'}</Badge></div>
          </CardContent>
        </Card>
      )}

      {/* 5. Attendance */}
      {activeTab === 'attendance' && (
        <Card>
          <CardHeader className="border-b"><CardTitle className="text-base">Attendance Record</CardTitle></CardHeader>
          <CardContent className="p-6 space-y-4">
            <div className="grid grid-cols-4 gap-3 text-center text-xs">
              <div className="rounded-xl border p-3"><div className="text-xl font-bold">{attendanceData?.summary?.totalDays ?? 0}</div><div className="text-muted-foreground">Days</div></div>
              <div className="rounded-xl border p-3"><div className="text-xl font-bold text-emerald-600">{attendanceData?.summary?.present ?? 0}</div><div className="text-muted-foreground">Present</div></div>
              <div className="rounded-xl border p-3"><div className="text-xl font-bold text-rose-600">{attendanceData?.summary?.absent ?? 0}</div><div className="text-muted-foreground">Absent</div></div>
              <div className="rounded-xl border p-3"><div className="text-xl font-bold text-primary">{attendanceData?.summary?.attendancePercentage ?? 0}%</div><div className="text-muted-foreground">Rate</div></div>
            </div>
            {(attendanceData?.history || []).length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No attendance entries logged yet.</p>
            ) : (
              <div className="divide-y border rounded-xl text-sm">
                {attendanceData.history.map((h, idx) => (
                  <div key={idx} className="flex items-center justify-between px-4 py-2.5">
                    <span>{formatDate(h.date)} · Class {h.className}{h.section ? `-${h.section}` : ''}</span>
                    <Badge variant="outline">{h.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 6. Examinations & Report Card */}
      {activeTab === 'results' && (
        <Card>
          <CardHeader className="border-b flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2"><Award className="h-4 w-4 text-emerald-500" /> Examinations &amp; Report Card</CardTitle>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Report Card
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {['admin', 'teacher'].includes(user?.role) && (
              <div className="p-4 bg-muted/20 border-b">
                <form onSubmit={handleGradeSubmit} className="flex flex-col sm:flex-row gap-2">
                  <select className="h-9 rounded-md border border-input bg-card px-2.5 text-xs" value={newGrade.semester} onChange={(e) => setNewGrade({ ...newGrade, semester: e.target.value })}>
                    {SCHOOL_EXAM_TERMS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <Input placeholder="Subject" className="h-9 text-xs" value={newGrade.subject} onChange={(e) => setNewGrade({ ...newGrade, subject: e.target.value })} />
                  <Input placeholder="Marks / Grade (e.g. 88 or A)" className="h-9 text-xs" value={newGrade.grade} onChange={(e) => setNewGrade({ ...newGrade, grade: e.target.value })} />
                  <Button type="submit" size="sm" disabled={addingGrade}>
                    {addingGrade ? <Loader2 className="h-4 w-4 animate-spin" /> : <><PlusCircle className="h-3.5 w-3.5 mr-1" /> Add</>}
                  </Button>
                </form>
              </div>
            )}
            {grades.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">No examination marks published yet.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/30">
                  <tr>
                    <th className="px-4 py-3 font-medium">Exam Term</th>
                    <th className="px-4 py-3 font-medium">Subject</th>
                    <th className="px-4 py-3 font-medium">Marks / Grade</th>
                    <th className="px-4 py-3 font-medium">Remarks</th>
                    {isAdmin && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {grades.map((g) => (
                    <tr key={g._id}>
                      <td className="px-4 py-3">{g.examTerm || g.semester}</td>
                      <td className="px-4 py-3 font-medium">{g.subject}</td>
                      <td className="px-4 py-3 font-bold text-emerald-600">{g.grade}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{g.comments || '—'}</td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          <Button variant="ghost" size="icon" onClick={() => handleDeleteGrade(g._id)} className="h-7 w-7 text-destructive">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* 7. Fee Information */}
      {activeTab === 'fees' && canSeeFinance && (
        <Card>
          <CardHeader className="border-b"><CardTitle className="text-base">Fee Invoices &amp; Balances</CardTitle></CardHeader>
          <CardContent className="p-5 space-y-3">
            {feeInvoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No fee invoices found for this student.</p>
            ) : (
              feeInvoices.map((inv) => (
                <div key={inv._id} className="rounded-xl border p-4 flex flex-col sm:flex-row justify-between gap-2 text-sm">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold">{inv.invoiceNumber}</span>
                      <FeeStatusBadge status={inv.status} />
                    </div>
                    <p className="font-medium mt-1">{inv.title}</p>
                  </div>
                  <div className="sm:text-right font-mono text-xs space-y-0.5">
                    <div>Total: {formatCurrency(inv.totalAmount)}</div>
                    <div className="text-emerald-600">Paid: {formatCurrency(inv.paidAmount)}</div>
                    <div className="font-bold text-primary">Balance: {formatCurrency(inv.balanceAmount)}</div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* 8. Documents */}
      {activeTab === 'documents' && (
        <Card>
          <CardHeader className="border-b"><CardTitle className="text-base">Documents</CardTitle></CardHeader>
          <CardContent className="p-0">
            {isAdmin && (
              <div className="p-4 bg-muted/20 border-b">
                <form onSubmit={handleFileUpload} className="flex gap-2 items-center">
                  <Input id="file-upload-input" type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="text-xs h-9" />
                  <Button type="submit" size="sm" disabled={uploading}>
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Upload className="h-3.5 w-3.5 mr-1" /> Upload</>}
                  </Button>
                </form>
              </div>
            )}
            {!student.documents?.length ? (
              <div className="p-8 text-center text-sm text-muted-foreground">No documents attached yet.</div>
            ) : (
              <ul className="divide-y px-4 py-2">
                {student.documents.map((doc) => (
                  <li key={doc._id} className="flex items-center justify-between py-3 text-sm">
                    <div>
                      <div className="font-medium">{doc.name}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(doc.uploadedAt)}</div>
                    </div>
                    <Badge variant="outline">Stored</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default StudentDetail;

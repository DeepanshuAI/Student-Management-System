import { useState, useEffect } from 'react';
import { schoolApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import { SCHOOL_CLASSES } from '../utils/schoolClasses';
import { SettingsAndPortalView } from '../components/fees/ReportsAndSettingsTab';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { BookOpen, UserCheck, Settings, Loader2, Save, X } from 'lucide-react';

const TeachersAndClasses = ({ section = 'classes', addToast }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [classes, setClasses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingTeacher, setEditingTeacher] = useState(null);
  const [selectedTeacherClasses, setSelectedTeacherClasses] = useState([]);
  const [selectedTeacherSubjects, setSelectedTeacherSubjects] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [clsRes, tchRes] = await Promise.all([
        schoolApi.getClasses(),
        schoolApi.getTeachers().catch(() => ({ data: { teachers: [] } })),
      ]);
      setClasses(clsRes.data.classes || []);
      setTeachers(tchRes.data.teachers || []);
    } catch {
      addToast('Failed to load school classes and teacher records', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openEditTeacher = (t) => {
    setEditingTeacher(t);
    setSelectedTeacherClasses(t.assignedClasses || []);
    setSelectedTeacherSubjects((t.assignedSubjects || []).join(', '));
  };

  const toggleClassForTeacher = (clsName) => {
    setSelectedTeacherClasses((prev) =>
      prev.includes(clsName) ? prev.filter((c) => c !== clsName) : [...prev, clsName]
    );
  };

  const handleSaveTeacherAssignments = async (e) => {
    e.preventDefault();
    if (!editingTeacher) return;
    setSaving(true);
    try {
      await schoolApi.updateTeacherAssignments(editingTeacher._id, {
        assignedClasses: selectedTeacherClasses,
        assignedSubjects: selectedTeacherSubjects
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      addToast(`Updated assignments for ${editingTeacher.name}`, 'success');
      setEditingTeacher(null);
      loadData();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to update teacher assignments', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (section === 'settings') {
    return (
      <div className="space-y-6 pb-10">
        <div>
          <h2 className="text-3xl font-display font-bold flex items-center gap-2.5">
            <Settings className="h-7 w-7 text-primary" /> Institution, UPI &amp; Portal Settings
          </h2>
          <p className="text-sm text-muted-foreground">
            Configure school details, UPI verification QR details, and Parent/Student portal links.
          </p>
        </div>
        <SettingsAndPortalView addToast={addToast} />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h2 className="text-3xl font-display font-bold tracking-tight flex items-center gap-2.5">
          {section === 'teachers' ? <UserCheck className="h-7 w-7 text-primary" /> : <BookOpen className="h-7 w-7 text-primary" />}
          {section === 'teachers'
            ? 'Teachers & Subject Assignments'
            : isAdmin
              ? 'Classes & Sections (1st–10th)'
              : 'My Assigned Classes'}
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          {section === 'teachers'
            ? 'Manage faculty members and assign Classes 1st–10th.'
            : 'Overview of Classes 1st–10th, active sections, enrolled strength, and subjects.'}
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" /> Loading...
        </div>
      ) : section === 'teachers' ? (
        <div className="grid md:grid-cols-2 gap-4">
          {teachers.map((t) => (
            <Card key={t._id} className="glass-card border-border/60">
              <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{t.name}</CardTitle>
                  <CardDescription className="text-xs">{t.email} · {t.phone || '—'}</CardDescription>
                </div>
                {isAdmin && (
                  <Button variant="outline" size="sm" onClick={() => openEditTeacher(t)}>
                    Assign Classes
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span className="font-semibold text-muted-foreground mr-1">Assigned Classes:</span>
                  {(t.assignedClasses || []).length === 0 ? (
                    <span>None</span>
                  ) : (
                    t.assignedClasses.map((c) => <Badge key={c} variant="secondary">Class {c}</Badge>)
                  )}
                </div>
                <div className="text-muted-foreground">
                  <strong>Subjects:</strong> {(t.assignedSubjects || []).join(', ') || 'General'}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {classes.map((cls) => (
            <Card key={cls._id || cls.classLevel} className="glass-card border-border/60">
              <CardHeader className="pb-3 border-b bg-muted/15 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-display">Class {cls.className}</CardTitle>
                  <CardDescription className="text-xs">
                    Academic Year {cls.academicYear} · Sections: {(cls.sections || []).join(', ')}
                  </CardDescription>
                </div>
                <Badge className="font-mono">{cls.studentCount ?? 0} Students</Badge>
              </CardHeader>
              <CardContent className="p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap gap-2">
                  {(cls.sections || []).map((sec) => (
                    <span key={sec} className="rounded-lg border bg-background px-2.5 py-1 font-medium">
                      Sec {sec}: {cls.sectionCounts?.[sec] ?? 0} students
                    </span>
                  ))}
                </div>
                <div className="text-muted-foreground">
                  <strong>Subjects:</strong> {(cls.subjects || []).join(', ')}
                </div>
                {(cls.classTeacherAssignments || []).length > 0 && (
                  <div className="text-muted-foreground">
                    <strong>Class Teachers:</strong>{' '}
                    {cls.classTeacherAssignments
                      .map((a) => `Sec ${a.section}: ${a.teacherId?.name || 'Unassigned'}`)
                      .join(' · ')}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Teacher Assignment Modal */}
      {editingTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <h3 className="font-display font-bold text-base">Assign Classes — {editingTeacher.name}</h3>
              <Button variant="ghost" size="icon" onClick={() => setEditingTeacher(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <form onSubmit={handleSaveTeacherAssignments} className="p-6 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Classes Assigned (1st–10th)
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {SCHOOL_CLASSES.map((c) => {
                    const active = selectedTeacherClasses.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => toggleClassForTeacher(c.name)}
                        className={`rounded-lg border py-2 text-xs font-semibold transition-colors ${
                          active ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Subjects (comma-separated)</label>
                <Input
                  value={selectedTeacherSubjects}
                  onChange={(e) => setSelectedTeacherSubjects(e.target.value)}
                  placeholder="Mathematics, Science, English"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditingTeacher(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
                  Save Assignments
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeachersAndClasses;

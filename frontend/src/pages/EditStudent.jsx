import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { studentApi } from '../api/studentApi';
import { SCHOOL_CLASSES, SCHOOL_SECTIONS, DEFAULT_ACADEMIC_YEAR } from '../utils/schoolClasses';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ArrowLeft, User, BookOpen, Users, Loader2, Save } from 'lucide-react';

const GENDERS = ['Male', 'Female', 'Other'];
const STATUSES = ['Active', 'Inactive', 'Transferred', 'Graduated', 'Suspended'];
const RELATIONSHIPS = ['Father', 'Mother', 'Guardian'];

const EditStudent = ({ addToast }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStudent = async () => {
      try {
        const res = await studentApi.getById(id);
        const s = res.data;
        setForm({
          fullName: s.fullName || '',
          rollNumber: String(s.rollNumber || 1),
          dateOfBirth: s.dateOfBirth ? s.dateOfBirth.split('T')[0] : '',
          age: String(s.age || ''),
          gender: s.gender || 'Male',
          photoUrl: s.photoUrl || '',
          email: s.email || '',
          phone: s.phone || '',
          address: s.address || '',
          classLevel: String(s.classLevel || 1),
          section: s.section || 'A',
          academicYear: s.academicYear || DEFAULT_ACADEMIC_YEAR,
          admissionDate: (s.admissionDate || s.enrollmentDate || '').split('T')[0],
          status: s.status || 'Active',
          guardianName: s.guardianName || '',
          guardianRelationship: s.guardianRelationship || 'Father',
          guardianPhone: s.guardianPhone || '',
          guardianEmail: s.guardianEmail || '',
          emergencyContact: s.emergencyContact || '',
        });
      } catch {
        addToast('Student not found', 'error');
        navigate('/students');
      } finally {
        setLoading(false);
      }
    };
    fetchStudent();
  }, [id, navigate, addToast]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const selectedClass = SCHOOL_CLASSES.find((c) => String(c.level) === String(form.classLevel));
    setSubmitting(true);
    try {
      await studentApi.update(id, {
        ...form,
        classLevel: Number(form.classLevel),
        className: selectedClass?.name || '1st',
        course: selectedClass?.name || '1st',
        rollNumber: Number(form.rollNumber) || 1,
        age: Number(form.age) || 10,
        enrollmentDate: form.admissionDate,
      });
      addToast('Student profile updated', 'success');
      navigate(`/students/${id}`);
    } catch (err) {
      const data = err.response?.data;
      addToast(data?.errors?.join(', ') || data?.message || 'Failed to update student', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !form) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-muted-foreground font-medium">Loading profile data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-display font-bold tracking-tight">Edit Student Record</h2>
          <p className="text-sm text-muted-foreground">Update personal, class, or guardian details</p>
        </div>
        <Button variant="outline" onClick={() => navigate(-1)}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Cancel
        </Button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader className="pb-4 border-b bg-muted/10">
            <CardTitle className="flex items-center text-base gap-2">
              <User className="h-4 w-4 text-primary" /> Personal Details
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Full Name *</label>
              <Input name="fullName" value={form.fullName} onChange={handleChange} required />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Date of Birth</label>
              <Input type="date" name="dateOfBirth" value={form.dateOfBirth} onChange={handleChange} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Age *</label>
              <Input type="number" name="age" value={form.age} onChange={handleChange} required />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Gender *</label>
              <select name="gender" value={form.gender} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4 border-b bg-muted/10">
            <CardTitle className="flex items-center text-base gap-2">
              <BookOpen className="h-4 w-4 text-emerald-500" /> Class &amp; Academic Details
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Class / Grade *</label>
              <select name="classLevel" value={form.classLevel} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {SCHOOL_CLASSES.map((c) => <option key={c.level} value={c.level}>{c.label}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Section</label>
              <select name="section" value={form.section} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {SCHOOL_SECTIONS.map((s) => <option key={s} value={s}>Section {s}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Roll Number</label>
              <Input type="number" min="1" name="rollNumber" value={form.rollNumber} onChange={handleChange} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Academic Year</label>
              <Input name="academicYear" value={form.academicYear} onChange={handleChange} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Admission Date *</label>
              <Input type="date" name="admissionDate" value={form.admissionDate} onChange={handleChange} required />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Enrollment Status</label>
              <select name="status" value={form.status} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4 border-b bg-muted/10">
            <CardTitle className="flex items-center text-base gap-2">
              <Users className="h-4 w-4 text-blue-500" /> Guardian &amp; Contact Information
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Email *</label>
              <Input type="email" name="email" value={form.email} onChange={handleChange} required />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Phone *</label>
              <Input name="phone" value={form.phone} onChange={handleChange} required />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Guardian Name</label>
              <Input name="guardianName" value={form.guardianName} onChange={handleChange} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Relationship</label>
              <select name="guardianRelationship" value={form.guardianRelationship} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Guardian Phone</label>
              <Input name="guardianPhone" value={form.guardianPhone} onChange={handleChange} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Emergency Contact</label>
              <Input name="emergencyContact" value={form.emergencyContact} onChange={handleChange} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium">Address *</label>
              <textarea name="address" value={form.address} onChange={handleChange} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" required />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>
            Discard
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save Profile Updates
          </Button>
        </div>
      </form>
    </div>
  );
};

export default EditStudent;

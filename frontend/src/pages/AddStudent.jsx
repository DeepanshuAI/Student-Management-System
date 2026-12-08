import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { studentApi } from '../api/studentApi';
import { SCHOOL_CLASSES, SCHOOL_SECTIONS, DEFAULT_ACADEMIC_YEAR } from '../utils/schoolClasses';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ArrowLeft, User, Mail, BookOpen, Users, Loader2 } from 'lucide-react';

const GENDERS = ['Male', 'Female', 'Other'];
const RELATIONSHIPS = ['Father', 'Mother', 'Guardian'];

const initialForm = {
  fullName: '',
  rollNumber: '1',
  dateOfBirth: '',
  age: '',
  gender: 'Male',
  photoUrl: '',
  email: '',
  phone: '',
  address: '',
  classLevel: '1',
  section: 'A',
  academicYear: DEFAULT_ACADEMIC_YEAR,
  admissionDate: new Date().toISOString().split('T')[0],
  guardianName: '',
  guardianRelationship: 'Father',
  guardianPhone: '',
  guardianEmail: '',
  emergencyContact: '',
};

const AddStudent = ({ addToast }) => {
  const navigate = useNavigate();
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const validate = () => {
    const e = {};
    if (!form.fullName.trim()) e.fullName = 'Student name is required';
    if (!form.dateOfBirth && !form.age) e.age = 'Age or date of birth is required';
    if (!form.gender) e.gender = 'Gender is required';
    if (!form.email.trim()) e.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'Invalid email format';
    if (!form.phone.trim()) e.phone = 'Phone is required';
    else if (!/^\+91[-\s]?\d{10}$/.test(form.phone)) e.phone = 'Phone must start with +91 followed by 10 digits';
    if (!form.address.trim()) e.address = 'Address is required';
    if (!form.classLevel) e.classLevel = 'Class (1st–10th) is required';
    if (!form.admissionDate) e.admissionDate = 'Admission date is required';
    return e;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const selectedClass = SCHOOL_CLASSES.find((c) => String(c.level) === String(form.classLevel));
    setSubmitting(true);
    try {
      await studentApi.create({
        ...form,
        classLevel: Number(form.classLevel),
        className: selectedClass?.name || '1st',
        course: selectedClass?.name || '1st',
        rollNumber: Number(form.rollNumber) || 1,
        enrollmentDate: form.admissionDate,
      });
      addToast('Student admitted successfully', 'success');
      navigate('/students');
    } catch (err) {
      const data = err.response?.data;
      addToast(data?.errors?.join(', ') || data?.message || 'Failed to admit student', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const ErrorMsg = ({ msg }) => (msg ? <p className="text-xs font-medium text-destructive mt-1">{msg}</p> : null);

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-display font-bold tracking-tight">Admit New Student</h2>
          <p className="text-sm text-muted-foreground">Enroll a student into Classes 1st–10th</p>
        </div>
        <Button variant="outline" onClick={() => navigate(-1)}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Cancel
        </Button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        <Card>
          <CardHeader className="pb-4 border-b bg-muted/10">
            <CardTitle className="flex items-center text-base gap-2">
              <User className="h-4 w-4 text-primary" /> Personal Information
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Student Full Name *</label>
              <Input name="fullName" value={form.fullName} onChange={handleChange} placeholder="e.g. Aarav Sharma" />
              <ErrorMsg msg={errors.fullName} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Date of Birth</label>
              <Input type="date" name="dateOfBirth" value={form.dateOfBirth} onChange={handleChange} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Age *</label>
              <Input type="number" name="age" value={form.age} onChange={handleChange} placeholder="Auto-calculated if DOB entered" />
              <ErrorMsg msg={errors.age} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Gender *</label>
              <select name="gender" value={form.gender} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium">Photo URL (Optional)</label>
              <Input name="photoUrl" value={form.photoUrl} onChange={handleChange} placeholder="https://... or leave blank for initials badge" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4 border-b bg-muted/10">
            <CardTitle className="flex items-center text-base gap-2">
              <BookOpen className="h-4 w-4 text-emerald-500" /> Academic Enrollment (Classes 1st–10th)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Class / Grade *</label>
              <select name="classLevel" value={form.classLevel} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {SCHOOL_CLASSES.map((c) => <option key={c.level} value={c.level}>{c.label}</option>)}
              </select>
              <ErrorMsg msg={errors.classLevel} />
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
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium">Admission Date *</label>
              <Input type="date" name="admissionDate" value={form.admissionDate} onChange={handleChange} />
              <ErrorMsg msg={errors.admissionDate} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4 border-b bg-muted/10">
            <CardTitle className="flex items-center text-base gap-2">
              <Users className="h-4 w-4 text-blue-500" /> Contact &amp; Parent / Guardian Details
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Student Email *</label>
              <Input type="email" name="email" value={form.email} onChange={handleChange} placeholder="student@example.test" />
              <ErrorMsg msg={errors.email} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Primary Phone *</label>
              <Input type="tel" name="phone" value={form.phone} onChange={handleChange} placeholder="+91 9000010000" />
              <ErrorMsg msg={errors.phone} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Parent / Guardian Name</label>
              <Input name="guardianName" value={form.guardianName} onChange={handleChange} placeholder="e.g. Rajesh Sharma" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Relationship</label>
              <select name="guardianRelationship" value={form.guardianRelationship} onChange={handleChange} className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm">
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Guardian Phone</label>
              <Input name="guardianPhone" value={form.guardianPhone} onChange={handleChange} placeholder="+91 9000090000" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Guardian Email</label>
              <Input type="email" name="guardianEmail" value={form.guardianEmail} onChange={handleChange} placeholder="parent@example.test" />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-sm font-medium">Residential Address *</label>
              <textarea
                name="address"
                value={form.address}
                onChange={handleChange}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="House no, Street, Locality, City"
              />
              <ErrorMsg msg={errors.address} />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => setForm(initialForm)}>
            Reset
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Complete Admission
          </Button>
        </div>
      </form>
    </div>
  );
};

export default AddStudent;

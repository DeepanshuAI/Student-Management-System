import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { studentApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { SCHOOL_CLASSES, SCHOOL_SECTIONS, formatSchoolClassLabel, DEFAULT_ACADEMIC_YEAR } from '../utils/schoolClasses';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import {
  Search,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  Eye,
  Edit,
  Trash2,
  UserPlus,
  Filter,
  X,
  Upload,
  Loader2,
} from 'lucide-react';

const Students = ({ addToast }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const isTeacher = user?.role === 'teacher';

  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [className, setClassName] = useState('all');
  const [section, setSection] = useState('all');
  const [academicYear, setAcademicYear] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('classLevel');
  const [sortOrder, setSortOrder] = useState('asc');
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Bulk import modal state (Admin only)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCsvText, setBulkCsvText] = useState('');
  const [bulkImporting, setBulkImporting] = useState(false);

  const selectableClasses = isTeacher && user?.assignedClasses?.length
    ? SCHOOL_CLASSES.filter((c) => user.assignedClasses.includes(c.name))
    : SCHOOL_CLASSES;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    fetchStudents();
  }, [debouncedSearch, className, section, academicYear, statusFilter, sortBy, sortOrder, currentPage]);

  const fetchStudents = async () => {
    setLoading(true);
    try {
      const params = { page: currentPage, limit: 15, sortBy, sortOrder };
      if (debouncedSearch) params.search = debouncedSearch;
      if (className !== 'all') params.className = className;
      if (section !== 'all') params.section = section;
      if (academicYear !== 'all') params.academicYear = academicYear;
      if (statusFilter !== 'all') params.status = statusFilter;

      const res = await studentApi.getAll(params);
      setStudents(res.data.students || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load students', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
    setCurrentPage(1);
  };

  const handleDelete = async () => {
    try {
      const res = await studentApi.delete(deleteTarget);
      addToast(res.data?.message || 'Student record updated', 'success');
      setDeleteTarget(null);
      fetchStudents();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to delete student', 'error');
      setDeleteTarget(null);
    }
  };

  const handleBulkImport = async (e) => {
    e.preventDefault();
    const lines = bulkCsvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      return addToast('Enter at least one student CSV line', 'error');
    }

    // Format: fullName,email,phone,className,section,rollNumber,gender,guardianName,guardianPhone
    const parsedRows = lines
      .filter((l) => !l.toLowerCase().startsWith('fullname,'))
      .map((line) => {
        const [fullName, email, phone, cls, sec = 'A', roll = '1', gender = 'Male', guardianName = '', guardianPhone = ''] = line
          .split(',')
          .map((c) => c.trim());
        return {
          fullName,
          email,
          phone,
          className: cls,
          section: sec,
          rollNumber: Number(roll) || 1,
          gender,
          age: 10,
          address: 'School Campus',
          academicYear: DEFAULT_ACADEMIC_YEAR,
          admissionDate: new Date().toISOString().split('T')[0],
          guardianName,
          guardianPhone,
        };
      });

    setBulkImporting(true);
    try {
      const res = await studentApi.bulkImport(parsedRows);
      addToast(res.data?.message || 'Bulk import complete', 'success');
      setBulkOpen(false);
      setBulkCsvText('');
      fetchStudents();
    } catch (err) {
      addToast(err.response?.data?.message || 'Bulk import failed', 'error');
    } finally {
      setBulkImporting(false);
    }
  };

  const SortIcon = ({ field }) => {
    if (sortBy !== field) return <ArrowUpDown size={13} className="ml-1 text-muted-foreground/50" />;
    return sortOrder === 'asc'
      ? <ChevronUp size={13} className="ml-1 text-primary" />
      : <ChevronDown size={13} className="ml-1 text-primary" />;
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pt-2">
        <div className="space-y-1">
          <h2 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-foreground">
            Students Directory
          </h2>
          <p className="text-sm text-muted-foreground">
            {total} student{total === 1 ? '' : 's'} matching current filters {isTeacher ? '(scoped to your assigned classes)' : ''}.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setBulkOpen(true)}>
              <Upload className="mr-2 h-4 w-4" /> Bulk Import
            </Button>
            <Link to="/students/add">
              <Button>
                <UserPlus className="mr-2 h-4 w-4" /> Admit Student
              </Button>
            </Link>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3 p-4 glass-card rounded-2xl shadow-soft">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search name, admission #, or guardian..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            className="pl-9 pr-8"
          />
          {search && (
            <button
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setSearch('');
                setCurrentPage(1);
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-primary pointer-events-none" />
          <select
            className="h-10 w-full rounded-md border border-input bg-card pl-8 pr-3 text-sm"
            value={className}
            onChange={(e) => {
              setClassName(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="all">{isTeacher ? 'All Assigned Classes' : 'All Classes (1st–10th)'}</option>
            {selectableClasses.map((c) => (
              <option key={c.name} value={c.name}>{c.label}</option>
            ))}
          </select>
        </div>

        <select
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          value={section}
          onChange={(e) => {
            setSection(e.target.value);
            setCurrentPage(1);
          }}
        >
          <option value="all">All Sections</option>
          {SCHOOL_SECTIONS.map((sec) => (
            <option key={sec} value={sec}>Section {sec}</option>
          ))}
        </select>

        <select
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          value={academicYear}
          onChange={(e) => {
            setAcademicYear(e.target.value);
            setCurrentPage(1);
          }}
        >
          <option value="all">All Academic Years</option>
          <option value="2026-2027">2026-2027</option>
          <option value="2025-2026">2025-2026</option>
        </select>

        <select
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setCurrentPage(1);
          }}
        >
          <option value="all">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Transferred">Transferred</option>
        </select>
      </div>

      {/* Students Table */}
      <div className="glass-card rounded-2xl shadow-soft overflow-hidden border-border/50">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-primary" /> Loading student directory...
          </div>
        ) : students.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-14 text-center space-y-3">
            <Search className="h-9 w-9 text-muted-foreground/60" />
            <h3 className="text-lg font-display font-bold">No students found</h3>
            <p className="text-sm text-muted-foreground">Adjust search or class/section filters.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearch('');
                setClassName('all');
                setSection('all');
                setAcademicYear('all');
                setStatusFilter('all');
              }}
            >
              Reset Filters
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="text-xs text-muted-foreground uppercase bg-muted/30 border-b">
                <tr>
                  <th className="px-4 py-3.5 font-semibold cursor-pointer" onClick={() => handleSort('admissionNumber')}>
                    <div className="flex items-center">Admission # <SortIcon field="admissionNumber" /></div>
                  </th>
                  <th className="px-4 py-3.5 font-semibold cursor-pointer" onClick={() => handleSort('fullName')}>
                    <div className="flex items-center">Student Name <SortIcon field="fullName" /></div>
                  </th>
                  <th className="px-4 py-3.5 font-semibold cursor-pointer" onClick={() => handleSort('classLevel')}>
                    <div className="flex items-center">Class &amp; Sec <SortIcon field="classLevel" /></div>
                  </th>
                  <th className="px-4 py-3.5 font-semibold cursor-pointer" onClick={() => handleSort('rollNumber')}>
                    <div className="flex items-center">Roll # <SortIcon field="rollNumber" /></div>
                  </th>
                  <th className="px-4 py-3.5 font-semibold">Guardian Contact</th>
                  <th className="px-4 py-3.5 font-semibold">Status</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {students.map((student) => (
                  <tr key={student._id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-xs font-semibold">
                      {student.admissionNumber || student.studentId}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-violet text-white font-bold text-xs">
                          {student.fullName?.[0]?.toUpperCase()}
                        </div>
                        <div>
                          <div className="font-medium text-foreground">{student.fullName}</div>
                          <div className="text-[11px] text-muted-foreground">{student.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge variant="outline" className="font-medium">
                        {formatSchoolClassLabel(student)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{student.rollNumber || '—'}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium">{student.guardianName || '—'}</div>
                      <div className="text-muted-foreground">{student.guardianPhone || student.phone}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant="outline"
                        className={
                          student.status === 'Active'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                            : 'bg-muted text-muted-foreground'
                        }
                      >
                        {student.status || 'Active'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => navigate(`/students/${student._id}`)}
                          title="View Profile"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        {isAdmin && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => navigate(`/students/${student._id}/edit`)}
                              title="Edit Student"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => setDeleteTarget(student._id)}
                              title="Deactivate / Delete Student"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && totalPages > 1 && (
          <div className="flex items-center justify-between px-6 py-3 border-t bg-muted/20">
            <p className="text-xs text-muted-foreground">
              Page {currentPage} of {totalPages}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setCurrentPage((p) => p - 1)}>
                Prev
              </Button>
              <Button variant="outline" size="sm" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Remove / Deactivate Student"
        message="Students with existing fee invoices are safely deactivated (status: Inactive) to preserve audit records; otherwise the record is removed."
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h3 className="text-lg font-display font-bold">Bulk Student Import</h3>
                <p className="text-xs text-muted-foreground">
                  Paste CSV rows: fullName,email,phone,className(1st-10th),section,rollNumber,gender,guardianName,guardianPhone
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setBulkOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <form onSubmit={handleBulkImport} className="p-6 space-y-4">
              <textarea
                rows={7}
                value={bulkCsvText}
                onChange={(e) => setBulkCsvText(e.target.value)}
                placeholder={'fullName,email,phone,className,section,rollNumber,gender,guardianName,guardianPhone\nRiya Sharma,riya.new@example.test,+91 9000012345,4th,A,11,Female,Rajesh Sharma,+91 9000099999'}
                className="w-full rounded-xl border bg-background p-3 font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setBulkOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={bulkImporting}>
                  {bulkImporting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Import Students
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Students;

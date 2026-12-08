import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import { SCHOOL_CLASSES } from '../utils/schoolClasses';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import {
  GraduationCap,
  ShieldCheck,
  Users,
  UserCheck,
  ArrowLeft,
  ArrowRight,
  Loader2,
  BookOpen,
  Search,
  AlertCircle,
} from 'lucide-react';

const Login = ({ addToast }) => {
  const { demoLogin } = useAuth();
  const navigate = useNavigate();

  const [portalStep, setPortalStep] = useState(null); // null | 'admin' | 'student'
  const [studentTab, setStudentTab] = useState('parent'); // 'parent' | 'student'
  const [demoStatus, setDemoStatus] = useState({ checked: false, enabled: true, blockReasons: [] });
  const [demoOptions, setDemoOptions] = useState({ admins: [], teachers: [], parents: [], students: [] });
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [loggingInId, setLoggingInId] = useState(null);

  const [classFilter, setClassFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    let active = true;
    const loadDemoPortal = async () => {
      try {
        const statusRes = await authApi.getDemoStatus();
        if (!active) return;
        const enabled = Boolean(statusRes.data?.demoModeEnabled);
        setDemoStatus({
          checked: true,
          enabled,
          blockReasons: statusRes.data?.blockReasons || [],
        });

        if (enabled) {
          setLoadingOptions(true);
          const optRes = await authApi.getDemoOptions();
          if (!active) return;
          setDemoOptions({
            admins: optRes.data?.admins || [],
            teachers: optRes.data?.teachers || [],
            parents: optRes.data?.parents || [],
            students: optRes.data?.students || [],
          });
        }
      } catch (err) {
        if (!active) return;
        setDemoStatus({
          checked: true,
          enabled: false,
          blockReasons: [err.response?.data?.message || 'Unable to connect to authentication server.'],
        });
      } finally {
        if (active) setLoadingOptions(false);
      }
    };
    loadDemoPortal();
    return () => {
      active = false;
    };
  }, []);

  const filteredParents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return demoOptions.parents;
    return demoOptions.parents.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.linkedStudents || []).some(
          (c) => c.fullName.toLowerCase().includes(q) || String(c.className).toLowerCase().includes(q)
        )
    );
  }, [demoOptions.parents, searchTerm]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return demoOptions.students.filter((s) => {
      if (classFilter !== 'all' && String(s.className) !== classFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        String(s.admissionNumber || '').toLowerCase().includes(q) ||
        String(s.className || '').toLowerCase().includes(q)
      );
    });
  }, [demoOptions.students, classFilter, searchTerm]);

  const handleEnterDemo = async ({ portal, personaType, userId, targetPath }) => {
    setLoggingInId(userId || personaType);
    try {
      await demoLogin({ portal, personaType, userId });
      addToast(`Signed in to ${personaType} portal`, 'success');
      navigate(targetPath || (portal === 'admin' ? '/' : '/portal'), { replace: true });
    } catch (err) {
      addToast(err.response?.data?.message || 'Unable to open demo portal', 'error');
    } finally {
      setLoggingInId(null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl rounded-2xl border border-border/60 shadow-2xl glass-card overflow-hidden">
        {/* Preserved Application Identity Header */}
        <div className="px-6 py-8 sm:px-10 border-b border-border/50 text-center bg-muted/20">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-violet text-white shadow-lg">
            <GraduationCap size={28} />
          </div>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary mb-1">StuManSys</p>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-foreground">
            Welcome to StuManSys
          </h1>
          <p className="text-sm text-muted-foreground mt-1.5">
            Choose your portal to continue.
          </p>
        </div>

        <div className="p-6 sm:p-8">
          {!demoStatus.checked || loadingOptions ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
              <span className="text-sm">Preparing portal directory...</span>
            </div>
          ) : !demoStatus.enabled ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-6 text-center space-y-2">
              <AlertCircle className="h-8 w-8 text-destructive mx-auto" />
              <h2 className="font-semibold text-base">Demo Portal Access Unavailable</h2>
              <p className="text-xs text-muted-foreground">
                {demoStatus.blockReasons.join(' ') || 'Credential-free demo access is disabled in this environment.'}
              </p>
            </div>
          ) : portalStep === null ? (
            /* Exact Two Primary Portal Buttons: Admin & Student */
            <div className="grid md:grid-cols-2 gap-5 py-2">
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setPortalStep('admin');
                }}
                className="group text-left rounded-2xl border border-border/70 bg-card/80 hover:border-primary hover:bg-primary/5 p-6 sm:p-7 transition-all shadow-sm hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="h-12 w-12 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-primary group-hover:translate-x-1 transition-all" />
                </div>
                <h2 className="text-2xl font-display font-bold text-foreground">Admin</h2>
                <p className="text-xs font-semibold uppercase tracking-wide text-primary mt-1">
                  Administration &amp; Teacher Portal.
                </p>
                <p className="text-sm text-muted-foreground mt-3 leading-relaxed">
                  Manage students, academics, attendance, fees and administration.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setClassFilter('all');
                  setPortalStep('student');
                }}
                className="group text-left rounded-2xl border border-border/70 bg-card/80 hover:border-emerald-500 hover:bg-emerald-500/5 p-6 sm:p-7 transition-all shadow-sm hover:shadow-md focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="h-12 w-12 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Users className="h-6 w-6" />
                  </div>
                  <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-emerald-600 group-hover:translate-x-1 transition-all" />
                </div>
                <h2 className="text-2xl font-display font-bold text-foreground">Student</h2>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400 mt-1">
                  Parent &amp; Student Portal.
                </p>
                <p className="text-sm text-muted-foreground mt-3 leading-relaxed">
                  View student information, attendance, academic progress and fee details.
                </p>
              </button>
            </div>
          ) : portalStep === 'admin' ? (
            /* Admin / Teacher Demo Selection */
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <Button variant="ghost" size="sm" onClick={() => setPortalStep(null)}>
                  <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to Portals
                </Button>
                <Badge variant="outline">Administration &amp; Teacher Demo Access</Badge>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl border bg-muted/20 p-5 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    <div>
                      <h3 className="font-semibold text-base">Demo Administrator</h3>
                      <p className="text-xs text-muted-foreground">Full access to 100 students, classes, fees &amp; Razorpay setup</p>
                    </div>
                  </div>
                  {(demoOptions.admins.length > 0 ? demoOptions.admins : [{ _id: null, name: 'Demo Administrator' }]).map((adm) => (
                    <Button
                      key={adm._id || 'default-admin'}
                      className="w-full"
                      disabled={loggingInId !== null}
                      onClick={() =>
                        handleEnterDemo({
                          portal: 'admin',
                          personaType: 'admin',
                          userId: adm._id,
                          targetPath: '/',
                        })
                      }
                    >
                      {loggingInId === (adm._id || 'admin') ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 mr-2" />
                      )}
                      Enter as {adm.name}
                    </Button>
                  ))}
                </div>

                <div className="rounded-xl border bg-muted/20 p-5 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <BookOpen className="h-5 w-5 text-amber-500" />
                    <div>
                      <h3 className="font-semibold text-base">Demo Teacher</h3>
                      <p className="text-xs text-muted-foreground">Restricted to assigned classes (attendance &amp; marks only)</p>
                    </div>
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {demoOptions.teachers.map((t) => (
                      <button
                        key={t._id}
                        type="button"
                        disabled={loggingInId !== null}
                        onClick={() =>
                          handleEnterDemo({
                            portal: 'admin',
                            personaType: 'teacher',
                            userId: t._id,
                            targetPath: '/',
                          })
                        }
                        className="w-full text-left rounded-lg border bg-card hover:border-primary p-3 transition-colors flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-semibold text-sm">{t.name}</div>
                          <div className="text-xs text-muted-foreground">
                            Classes: {(t.assignedClasses || []).join(', ') || 'Unassigned'}
                          </div>
                        </div>
                        {loggingInId === t._id ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                        ) : (
                          <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Parent / Student Demo Selection */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" size="sm" onClick={() => setPortalStep(null)}>
                  <ArrowLeft className="h-4 w-4 mr-1.5" /> Back to Portals
                </Button>
                <div className="inline-flex rounded-xl border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStudentTab('parent');
                      setSearchTerm('');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      studentTab === 'parent' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    Demo Parent ({demoOptions.parents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudentTab('student');
                      setSearchTerm('');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      studentTab === 'student' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    Demo Student ({demoOptions.students.length})
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={
                      studentTab === 'parent'
                        ? 'Search parent name or linked child...'
                        : 'Search student name or admission #...'
                    }
                    className="pl-9"
                  />
                </div>
                {studentTab === 'student' && (
                  <select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="h-10 rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="all">All Classes (1st–10th)</option>
                    {SCHOOL_CLASSES.map((c) => (
                      <option key={c.name} value={c.name}>{c.label}</option>
                    ))}
                  </select>
                )}
              </div>

              {studentTab === 'parent' ? (
                <div className="grid sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                  {filteredParents.slice(0, 40).map((p) => (
                    <button
                      key={p._id}
                      type="button"
                      disabled={loggingInId !== null}
                      onClick={() =>
                        handleEnterDemo({
                          portal: 'student',
                          personaType: 'parent',
                          userId: p._id,
                          targetPath: '/portal',
                        })
                      }
                      className="text-left rounded-xl border bg-card hover:border-emerald-500 p-3 transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                          {p.name}
                        </span>
                        {(p.linkedStudents || []).length > 1 && (
                          <Badge variant="secondary" className="text-[10px]">
                            {p.linkedStudents.length} Children
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground space-y-0.5">
                        {(p.linkedStudents || []).map((c) => (
                          <div key={c._id}>
                            {c.fullName} · Class {c.className}-{c.section} ({c.admissionNumber})
                          </div>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                  {filteredStudents.slice(0, 50).map((s) => (
                    <button
                      key={s._id}
                      type="button"
                      disabled={loggingInId !== null}
                      onClick={() =>
                        handleEnterDemo({
                          portal: 'student',
                          personaType: 'student',
                          userId: s._id,
                          targetPath: '/portal',
                        })
                      }
                      className="text-left rounded-xl border bg-card hover:border-emerald-500 p-3 transition-colors flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-sm">{s.name}</div>
                        <div className="text-xs text-muted-foreground">
                          Class {s.className}-{s.section} · Roll #{s.rollNumber} · {s.admissionNumber}
                        </div>
                      </div>
                      {loggingInId === s._id ? (
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-600 shrink-0" />
                      ) : (
                        <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Login;

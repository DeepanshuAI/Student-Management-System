import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { studentApi } from '../api/studentApi';
import { useAuth } from '../context/AuthContext';
import { formatSchoolClassLabel } from '../utils/schoolClasses';
import { formatCurrency } from '../components/fees/FeeShared';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import {
  Users,
  BookOpen,
  UserPlus,
  Activity,
  AlertCircle,
  Loader2,
  ArrowRight,
  IndianRupee,
  Clock,
  CheckCircle2,
  UserCheck,
} from 'lucide-react';

const Dashboard = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchStats = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await studentApi.getStats();
      setStats(res.data);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to load dashboard analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
        <p className="text-muted-foreground font-medium">Loading academic &amp; operational metrics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center gap-4">
        <div className="rounded-2xl bg-destructive/10 p-5">
          <AlertCircle className="h-10 w-10 text-destructive" />
        </div>
        <h3 className="text-2xl font-display font-bold">Connection Error</h3>
        <p className="text-muted-foreground max-w-sm">{error}</p>
        <Button onClick={fetchStats} variant="outline">
          Retry Connection
        </Button>
      </div>
    );
  }

  const classDistribution = stats.classDistribution || [];
  const feeSummary = stats.feeSummary;

  return (
    <div className="space-y-7 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pt-2">
        <div className="space-y-1">
          <h2 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-foreground">
            {isAdmin ? 'Administration Dashboard' : 'Teacher Dashboard'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? 'Live overview across Classes 1st–10th, attendance, staff, and student fees.'
              : `Assigned classes: ${(user?.assignedClasses || []).join(', ') || 'None assigned yet'}`}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link to="/students">
            <Button variant="outline">Student Directory</Button>
          </Link>
          {isAdmin && (
            <Link to="/students/add">
              <Button>
                <UserPlus className="h-4 w-4 mr-2" /> Admit Student
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Primary School KPIs */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isAdmin ? 'Total Students' : 'Assigned Students'}
            </p>
            <div className="p-2 bg-violet-500/10 rounded-xl">
              <Users className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            </div>
          </div>
          <h3 className="text-3xl font-display font-bold">{stats.total || 0}</h3>
          <p className="text-xs text-muted-foreground mt-1">Active academic roster</p>
        </div>

        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isAdmin ? 'Teachers' : 'Assigned Classes'}
            </p>
            <div className="p-2 bg-blue-500/10 rounded-xl">
              <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <h3 className="text-3xl font-display font-bold">
            {isAdmin ? stats.totalTeachers || 0 : (user?.assignedClasses || []).length}
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            {isAdmin ? 'Active faculty members' : (user?.assignedClasses || []).join(', ') || '—'}
          </p>
        </div>

        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Classes Active</p>
            <div className="p-2 bg-cyan-500/10 rounded-xl">
              <BookOpen className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            </div>
          </div>
          <h3 className="text-3xl font-display font-bold">
            {classDistribution.filter((c) => c.count > 0).length}
          </h3>
          <p className="text-xs text-muted-foreground mt-1">Classes 1st through 10th</p>
        </div>

        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Present Today</p>
            <div className="p-2 bg-emerald-500/10 rounded-xl">
              <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            </div>
          </div>
          <h3 className="text-3xl font-display font-bold">{stats.presentToday || 0}</h3>
          <p className="text-xs text-muted-foreground mt-1">
            Out of {stats.markedToday || 0} attendance entries today
          </p>
        </div>
      </div>

      {/* Admin-Only Live Financial KPIs (Never exposed to Teacher role) */}
      {isAdmin && feeSummary && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="kpi-card p-5 border-emerald-500/20">
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Fee Collected</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(feeSummary.totalCollected)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {feeSummary.paidInvoices} paid invoice(s)
            </p>
          </div>

          <div className="kpi-card p-5 border-rose-500/20">
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Outstanding Fees</span>
              <IndianRupee className="h-4 w-4 text-rose-500" />
            </div>
            <div className="text-2xl font-display font-bold text-rose-600 dark:text-rose-400">
              {formatCurrency(feeSummary.totalOutstanding)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {feeSummary.unpaidInvoices} unpaid · {feeSummary.partialInvoices} partial
            </p>
          </div>

          <div className="kpi-card p-5">
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pending Verification</span>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="text-2xl font-display font-bold text-amber-600 dark:text-amber-400">
              {feeSummary.pendingVerificationCount || 0}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Manual UPI submissions in queue</p>
          </div>

          <div className="kpi-card p-5 flex flex-col justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Fee Portal</span>
              <div className="text-sm font-medium mt-1">Invoices, Razorpay Test Mode &amp; UPI Verification</div>
            </div>
            <Link to="/admin/fees" className="mt-3">
              <Button size="sm" variant="outline" className="w-full">
                Open Fee Management <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Main Grid: Class Breakdown (1st–10th) + Recent Admissions */}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="glass-card border-border/60 lg:col-span-2">
          <CardHeader className="pb-3 border-b bg-muted/20 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="font-display text-lg">Recent Admissions</CardTitle>
              <CardDescription>Latest students in the school roster</CardDescription>
            </div>
            <Link to="/students">
              <Button variant="ghost" size="sm">
                View All <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {(stats.recent || []).length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">No students available.</div>
            ) : (
              <div className="divide-y divide-border/50">
                {stats.recent.map((s) => (
                  <div key={s._id} className="flex items-center justify-between p-4 hover:bg-muted/20 transition-colors">
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-violet text-white font-bold text-sm">
                        {s.fullName?.charAt(0)?.toUpperCase() || 'S'}
                      </div>
                      <div>
                        <p className="text-sm font-semibold">{s.fullName}</p>
                        <p className="text-xs text-muted-foreground">
                          <span className="font-mono">{s.admissionNumber || s.studentId}</span> · {formatSchoolClassLabel(s)} · Roll #{s.rollNumber || '—'}
                        </p>
                      </div>
                    </div>
                    <Link to={`/students/${s._id}`}>
                      <Button variant="ghost" size="sm">Profile</Button>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="glass-card border-border/60">
          <CardHeader className="pb-3 border-b bg-muted/20">
            <CardTitle className="font-display text-lg">Students by Class (1st–10th)</CardTitle>
            <CardDescription>Live headcount derived from MongoDB</CardDescription>
          </CardHeader>
          <CardContent className="p-5 space-y-3">
            {classDistribution.map(({ className, count }) => {
              const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
              return (
                <div key={className} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Class {className}</span>
                    <span className="font-mono text-muted-foreground">{count} student{count === 1 ? '' : 's'}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                    <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, pct * 2)}%` }} />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;

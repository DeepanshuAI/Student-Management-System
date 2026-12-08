import { useState, useEffect } from 'react';
import { feesApi, studentApi } from '../../api/studentApi';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { formatCurrency, formatDate, formatDateTime, FeeStatusBadge, downloadBlobFile, DEFAULT_COURSES, ProtectedEvidenceImage } from './FeeShared';
import {
  BarChart3,
  Building2,
  QrCode,
  Upload,
  Save,
  UserPlus,
  Users,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Download,
} from 'lucide-react';

export const FinancialReportsView = ({
  report,
  loading,
  filters,
  onFiltersChange,
  structures,
  courses,
  addToast,
}) => {
  const [subTab, setSubTab] = useState('overview'); // overview | daily | ledger | overdue | audit
  const [auditLogs, setAuditLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const academicYears = Array.from(new Set((structures || []).map((s) => s.academicYear))).sort().reverse();
  const availableCourses = Array.from(new Set([...DEFAULT_COURSES, ...(courses || [])])).filter(Boolean);

  useEffect(() => {
    if (subTab === 'audit' && auditLogs.length === 0) {
      setLoadingLogs(true);
      feesApi
        .getAuditLogs({ limit: 80 })
        .then((res) => setAuditLogs(res.data.logs || []))
        .catch(() => addToast?.('Failed to load audit logs', 'error'))
        .finally(() => setLoadingLogs(false));
    }
  }, [subTab]);

  const handleExport = async (type) => {
    try {
      const res = await feesApi.exportReportCsv({ type });
      downloadBlobFile(res.data, `fee-${type}-${new Date().toISOString().split('T')[0]}.csv`);
      addToast?.(`Exported ${type} report CSV`, 'success');
    } catch {
      addToast?.('Failed to export report', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" /> Calculating live financial analytics...
      </div>
    );
  }

  if (!report) return null;

  const {
    summary = {},
    classWiseCollection = [],
    academicYearCollection = [],
    monthlyCollection = [],
    dailyCollection = [],
    studentWiseLedger = [],
    overdueReport = [],
    refundReport = [],
    reconciliationSummary = {},
    invoiceStatusDistribution = {},
    paymentStatusDistribution = {},
    paymentSourceDistribution = {},
  } = report;
  const maxMonthly = Math.max(...monthlyCollection.map((m) => m.collected), 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
        <div>
          <h3 className="text-xl font-display font-bold">Financial Analytics &amp; Reports</h3>
          <p className="text-sm text-muted-foreground">
            Separates invoiced totals, submitted vs approved payments, completed refunds, net collections, and outstanding balances.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => handleExport('ledger')}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Student Ledger CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('overdue')}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Overdue CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('refunds')}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Refunds CSV
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 p-3.5 glass-card rounded-2xl text-xs">
        <select
          value={filters?.academicYear || 'all'}
          onChange={(e) => onFiltersChange({ ...filters, academicYear: e.target.value })}
          className="h-9 rounded-lg border border-input bg-card px-2.5"
        >
          <option value="all">All Academic Years</option>
          {academicYears.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select
          value={filters?.course || 'all'}
          onChange={(e) => onFiltersChange({ ...filters, course: e.target.value })}
          className="h-9 rounded-lg border border-input bg-card px-2.5"
        >
          <option value="all">All Classes</option>
          {availableCourses.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select
          value={filters?.invoiceStatus || 'all'}
          onChange={(e) => onFiltersChange({ ...filters, invoiceStatus: e.target.value })}
          className="h-9 rounded-lg border border-input bg-card px-2.5"
        >
          {['all', 'Unpaid', 'Partially Paid', 'Paid', 'Overdue'].map((s) => (
            <option key={s} value={s}>{s === 'all' ? 'All Invoice Statuses' : s}</option>
          ))}
        </select>
        <select
          value={filters?.paymentStatus || 'all'}
          onChange={(e) => onFiltersChange({ ...filters, paymentStatus: e.target.value })}
          className="h-9 rounded-lg border border-input bg-card px-2.5"
        >
          {['all', 'Approved', 'Pending Verification', 'Needs Clarification', 'Rejected'].map((s) => (
            <option key={s} value={s}>{s === 'all' ? 'All Payment Statuses' : s}</option>
          ))}
        </select>
        <Input
          type="date"
          value={filters?.startDate || ''}
          onChange={(e) => onFiltersChange({ ...filters, startDate: e.target.value })}
          className="h-9 text-xs"
          title="From Date"
        />
        <Input
          type="date"
          value={filters?.endDate || ''}
          onChange={(e) => onFiltersChange({ ...filters, endDate: e.target.value })}
          className="h-9 text-xs"
          title="To Date"
        />
      </div>

      {/* Sub-report Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b pb-2">
        {[
          { id: 'overview', label: 'Class, Monthly & Yearly' },
          { id: 'daily', label: 'Daily Collections' },
          { id: 'ledger', label: `Student Fee Ledger (${studentWiseLedger.length})` },
          { id: 'overdue', label: `Overdue & Refunds (${overdueReport.length} / ${refundReport.length})` },
          { id: 'audit', label: 'Immutable Audit Trail' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
              subTab === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-3 gap-4">
            <Card className="glass-card border-border/60">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground font-medium">Payment Status &amp; Channel Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {['Approved', 'Pending Verification', 'Needs Clarification', 'Rejected', 'Failed', 'Gateway Created', 'Gateway Authorized'].map((st) => {
                  const item = paymentStatusDistribution[st] || { count: 0, amount: 0 };
                  if (item.count === 0 && !['Approved', 'Pending Verification', 'Rejected'].includes(st)) return null;
                  return (
                    <div key={st} className="flex items-center justify-between">
                      <span className="font-medium">{st} ({item.count})</span>
                      <span className="font-mono font-semibold">{formatCurrency(item.amount)}</span>
                    </div>
                  );
                })}
                <div className="border-t pt-2 mt-2 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-indigo-600 dark:text-indigo-300 font-medium">Razorpay Captured ({paymentSourceDistribution?.razorpay?.approvedCount || 0})</span>
                    <span className="font-mono font-semibold">{formatCurrency(paymentSourceDistribution?.razorpay?.approvedAmount || 0)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Captured Pending Bank Settlement</span>
                    <span className="font-mono">{formatCurrency(paymentSourceDistribution?.razorpay?.capturedPendingSettlementAmount || 0)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Settled to Bank Deposits</span>
                    <span className="font-mono">{formatCurrency(paymentSourceDistribution?.razorpay?.settledToBankAmount || 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-medium">Manual School UPI ({paymentSourceDistribution?.manual_upi?.approvedCount || 0})</span>
                    <span className="font-mono font-semibold">{formatCurrency(paymentSourceDistribution?.manual_upi?.approvedAmount || 0)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="glass-card border-border/60">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground font-medium">Invoice &amp; Bank Reconciliation</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {Object.entries(invoiceStatusDistribution).map(([status, info]) => (
                  <div key={status} className="flex items-center justify-between">
                    <span>{status} ({info.count})</span>
                    <span className="font-mono text-muted-foreground">Bal: {formatCurrency(info.balance)}</span>
                  </div>
                ))}
                {Object.keys(reconciliationSummary).length > 0 && (
                  <div className="border-t pt-2 mt-2 space-y-1">
                    {Object.entries(reconciliationSummary).map(([k, v]) => (
                      <div key={k} className="flex justify-between">
                        <span className="text-muted-foreground">Bank {k} ({v.count})</span>
                        <span className="font-mono">{formatCurrency(v.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="glass-card border-border/60">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground font-medium">Net Retained Collection Rate</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <div className="text-3xl font-display font-bold text-primary">{summary.collectionPercentage || 0}%</div>
                <div className="h-2.5 w-full rounded-full bg-secondary overflow-hidden">
                  <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, summary.collectionPercentage || 0)}%` }} />
                </div>
                <div className="text-xs text-muted-foreground space-y-0.5">
                  <div>Approved: {formatCurrency(summary.totalApprovedCollections)}</div>
                  <div>Completed Refunds: - {formatCurrency(summary.totalRefunds)}</div>
                  <div className="font-semibold text-foreground">
                    Net Retained: {formatCurrency(summary.netCollectionsAfterRefunds)} / {formatCurrency(summary.totalInvoicedAmount)}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card className="glass-card border-border/60">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-primary" /> Class-Wise Collection
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                {classWiseCollection.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">No class invoice data available.</p>
                ) : (
                  classWiseCollection.map((row) => {
                    const pct = row.expected > 0 ? Math.round((row.collected / row.expected) * 100) : 0;
                    return (
                      <div key={row.course} className="space-y-1.5">
                        <div className="flex justify-between text-sm gap-2">
                          <span className="font-medium truncate">{row.course}</span>
                          <span className="font-mono text-xs shrink-0">
                            {formatCurrency(row.collected)} / {formatCurrency(row.expected)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                          <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, pct)}%` }} />
                        </div>
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>{row.invoiceCount} invoice(s) · Refunds: {formatCurrency(row.refunded)}</span>
                          <span>Outstanding: {formatCurrency(row.outstanding)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card className="glass-card border-border/60">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-emerald-500" /> Monthly &amp; Academic-Year Collections
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                {monthlyCollection.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">No approved payments recorded yet.</p>
                ) : (
                  monthlyCollection.map((m) => {
                    const pct = Math.round((m.collected / maxMonthly) * 100);
                    return (
                      <div key={m.period} className="flex items-center gap-3 text-sm">
                        <span className="w-20 font-medium text-xs shrink-0">{m.period}</span>
                        <div className="flex-1 h-2.5 rounded-full bg-secondary overflow-hidden">
                          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-28 text-right font-mono text-xs font-semibold shrink-0">
                          {formatCurrency(m.collected)}
                        </span>
                      </div>
                    );
                  })
                )}

                {academicYearCollection.length > 0 && (
                  <div className="border-t pt-3 space-y-2">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">By Academic Year</p>
                    {academicYearCollection.map((y) => (
                      <div key={y.academicYear} className="flex justify-between text-xs">
                        <span className="font-medium">{y.academicYear} ({y.invoiceCount} inv)</span>
                        <span className="font-mono">
                          Net: {formatCurrency(y.collected)} · Due: {formatCurrency(y.outstanding)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {subTab === 'daily' && (
        <Card className="glass-card border-border/60 overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
              <tr>
                <th className="px-4 py-3">Payment Date</th>
                <th className="px-4 py-3 text-right">Approved Payments</th>
                <th className="px-4 py-3 text-right">Collected Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {dailyCollection.length === 0 ? (
                <tr><td colSpan={3} className="p-8 text-center text-muted-foreground">No daily collections in range.</td></tr>
              ) : (
                dailyCollection.map((d) => (
                  <tr key={d.date}>
                    <td className="px-4 py-3 font-medium">{formatDate(d.date)}</td>
                    <td className="px-4 py-3 text-right">{d.count}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-600">{formatCurrency(d.collected)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </Card>
      )}

      {subTab === 'ledger' && (
        <Card className="glass-card border-border/60 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
              <tr>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3 text-right">Invoiced</th>
                <th className="px-4 py-3 text-right">Net Paid</th>
                <th className="px-4 py-3 text-right">Refunded</th>
                <th className="px-4 py-3 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {studentWiseLedger.map((l) => (
                <tr key={l.studentId}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{l.fullName}</div>
                    <div className="text-xs font-mono text-muted-foreground">{l.studentId}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">{l.course} {l.section ? `· Sec ${l.section}` : ''}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatCurrency(l.invoiced)}</td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-600">{formatCurrency(l.paid)}</td>
                  <td className="px-4 py-3 text-right font-mono text-rose-600">{formatCurrency(l.refunded)}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">{formatCurrency(l.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {subTab === 'overdue' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="glass-card border-border/60 overflow-hidden">
            <CardHeader className="border-b pb-3"><CardTitle className="text-base">Overdue Invoices ({overdueReport.length})</CardTitle></CardHeader>
            <div className="divide-y divide-border/50 max-h-80 overflow-y-auto text-xs">
              {overdueReport.length === 0 ? (
                <p className="p-6 text-center text-muted-foreground">No overdue invoices.</p>
              ) : (
                overdueReport.map((o) => (
                  <div key={o.invoiceNumber} className="p-3.5 flex justify-between items-center">
                    <div>
                      <span className="font-semibold">{o.studentName}</span> · <span className="font-mono">{o.invoiceNumber}</span>
                      <div className="text-muted-foreground">Due {formatDate(o.dueDate)} · Late Fee: {formatCurrency(o.lateFeeAmount)}</div>
                    </div>
                    <span className="font-mono font-bold text-destructive">{formatCurrency(o.balanceAmount)}</span>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="glass-card border-border/60 overflow-hidden">
            <CardHeader className="border-b pb-3"><CardTitle className="text-base">Refund Report ({refundReport.length})</CardTitle></CardHeader>
            <div className="divide-y divide-border/50 max-h-80 overflow-y-auto text-xs">
              {refundReport.length === 0 ? (
                <p className="p-6 text-center text-muted-foreground">No refunds recorded.</p>
              ) : (
                refundReport.map((r) => (
                  <div key={r._id} className="p-3.5 flex justify-between items-center gap-2">
                    <div>
                      <span className="font-mono font-semibold">{r.refundReference}</span> · {r.studentId?.fullName}
                      <div className="text-muted-foreground">{r.reason}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold">{formatCurrency(r.refundAmount)}</span>
                      <FeeStatusBadge status={r.status} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {subTab === 'audit' && (
        <Card className="glass-card border-border/60 overflow-hidden">
          {loadingLogs ? (
            <div className="p-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
          ) : (
            <div className="divide-y divide-border/50 max-h-96 overflow-y-auto text-xs">
              {auditLogs.map((log) => (
                <div key={log._id} className="p-3.5 flex items-start justify-between gap-3">
                  <div>
                    <Badge variant="outline" className="text-[10px] mr-2">{log.action}</Badge>
                    <span className="font-medium">{log.actorEmail} ({log.actorRole})</span>
                    <div className="text-muted-foreground font-mono mt-1 break-all">
                      {JSON.stringify(log.details)}
                    </div>
                  </div>
                  <span className="text-muted-foreground shrink-0">{formatDateTime(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
};

export const SettingsAndPortalView = ({ addToast }) => {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [qrFile, setQrFile] = useState(null);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [qrRefreshKey, setQrRefreshKey] = useState(0);

  // Portal users management
  const [portalUsers, setPortalUsers] = useState([]);
  const [allStudents, setAllStudents] = useState([]);
  const [portalForm, setPortalForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'parent',
    phone: '',
    linkedStudentIds: [],
  });
  const [creatingUser, setCreatingUser] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [setRes, usersRes, studRes] = await Promise.all([
        feesApi.getSettings(),
        feesApi.getPortalUsers(),
        studentApi.getAll({ limit: 1000, sortBy: 'fullName', sortOrder: 'asc' }),
      ]);
      setSettings(setRes.data.settings);
      setPortalUsers(usersRes.data.users || []);
      setAllStudents(studRes.data.students || []);
    } catch {
      addToast('Failed to load school payment settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await feesApi.updateSettings(settings);
      setSettings(res.data.settings);
      addToast('School UPI payment settings saved', 'success');
    } catch (err) {
      addToast(err.response?.data?.message || err.response?.data?.errors?.[0] || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadQr = async (e) => {
    e.preventDefault();
    if (!qrFile) return addToast('Select a QR code image first', 'error');
    setUploadingQr(true);
    try {
      const fd = new FormData();
      fd.append('qrImage', qrFile);
      fd.append('setAsActive', 'true');
      const res = await feesApi.uploadSchoolQrImage(fd);
      setSettings(res.data.settings);
      setQrFile(null);
      setQrRefreshKey((k) => k + 1);
      addToast('Permanent school QR uploaded and set as active', 'success');
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to upload QR image', 'error');
    } finally {
      setUploadingQr(false);
    }
  };

  const togglePortalStudent = (studentId) => {
    setPortalForm((prev) => {
      if (prev.role === 'student') {
        return { ...prev, linkedStudentIds: [studentId] };
      }
      const exists = prev.linkedStudentIds.includes(studentId);
      return {
        ...prev,
        linkedStudentIds: exists
          ? prev.linkedStudentIds.filter((id) => id !== studentId)
          : [...prev.linkedStudentIds, studentId],
      };
    });
  };

  const handleCreatePortalUser = async (e) => {
    e.preventDefault();
    if (portalForm.linkedStudentIds.length === 0) {
      return addToast('Link at least one student to this portal account', 'error');
    }
    setCreatingUser(true);
    try {
      await feesApi.createPortalUser(portalForm);
      addToast(`${portalForm.role} portal account created and linked`, 'success');
      setPortalForm({ name: '', email: '', password: '', role: 'parent', phone: '', linkedStudentIds: [] });
      const usersRes = await feesApi.getPortalUsers();
      setPortalUsers(usersRes.data.users || []);
    } catch (err) {
      addToast(err.response?.data?.message || err.response?.data?.errors?.[0] || 'Failed to create portal user', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading settings...
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* School & UPI Configuration */}
      <form onSubmit={handleSaveSettings} className="grid lg:grid-cols-3 gap-6">
        <Card className="glass-card border-border/60 lg:col-span-2">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5 text-primary" /> School &amp; UPI Payment Configuration
            </CardTitle>
            <CardDescription>
              Configure official UPI details shown to parents/students during manual UPI fee payment.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">School / Institution Name *</label>
                <Input
                  value={settings.schoolName || ''}
                  onChange={(e) => setSettings({ ...settings, schoolName: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Accounts Contact Email</label>
                <Input
                  type="email"
                  value={settings.schoolEmail || ''}
                  onChange={(e) => setSettings({ ...settings, schoolEmail: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Contact Phone</label>
                <Input
                  value={settings.schoolPhone || ''}
                  onChange={(e) => setSettings({ ...settings, schoolPhone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">School Address</label>
                <Input
                  value={settings.schoolAddress || ''}
                  onChange={(e) => setSettings({ ...settings, schoolAddress: e.target.value })}
                />
              </div>
            </div>

            <div className="border-t pt-4 grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">School UPI ID (VPA)</label>
                <Input
                  value={settings.upiId || ''}
                  onChange={(e) => setSettings({ ...settings, upiId: e.target.value })}
                  placeholder="e.g. schoolfees@sbi"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Payee Display Name</label>
                <Input
                  value={settings.payeeName || ''}
                  onChange={(e) => setSettings({ ...settings, payeeName: e.target.value })}
                  placeholder="e.g. TGCE Port Blair Fee Account"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 border-t pt-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Bank Name (Optional, Admin-Only)</label>
                <Input
                  value={settings.bankName || ''}
                  onChange={(e) => setSettings({ ...settings, bankName: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Account No. (Optional, Hidden from Parents)</label>
                <Input
                  value={settings.accountNumber || ''}
                  onChange={(e) => setSettings({ ...settings, accountNumber: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">IFSC Code (Optional, Admin-Only)</label>
                <Input
                  value={settings.ifscCode || ''}
                  onChange={(e) => setSettings({ ...settings, ifscCode: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">QR Code Mode</label>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${settings.qrMode === 'dynamic' ? 'border-primary bg-primary/10' : 'border-border/60'}`}>
                  <input
                    type="radio"
                    name="qrMode"
                    checked={settings.qrMode === 'dynamic'}
                    onChange={() => setSettings({ ...settings, qrMode: 'dynamic' })}
                    className="mt-1"
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-sm">Dynamic Invoice UPI QR</p>
                    <p className="text-muted-foreground mt-0.5">Generates QR per invoice with exact amount &amp; invoice number prefilled.</p>
                  </div>
                </label>
                <label className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${settings.qrMode === 'uploaded' ? 'border-primary bg-primary/10' : 'border-border/60'}`}>
                  <input
                    type="radio"
                    name="qrMode"
                    checked={settings.qrMode === 'uploaded'}
                    onChange={() => setSettings({ ...settings, qrMode: 'uploaded' })}
                    className="mt-1"
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-sm">Uploaded Permanent School QR</p>
                    <p className="text-muted-foreground mt-0.5">Displays your official uploaded QR image without altering it.</p>
                  </div>
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">Parent Payment Instructions</label>
              <textarea
                rows={4}
                value={settings.paymentInstructions || ''}
                onChange={(e) => setSettings({ ...settings, paymentInstructions: e.target.value })}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                Save Payment Settings
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Permanent QR Upload Card */}
        <Card className="glass-card border-border/60 h-fit">
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2 text-base">
              <QrCode className="h-4 w-4 text-primary" /> Permanent School QR
            </CardTitle>
            <CardDescription>
              Upload your bank-issued static QR image (optional). Never overwritten automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            {settings.hasUploadedQr ? (
              <div className="rounded-xl border bg-white p-3 flex justify-center">
                <ProtectedEvidenceImage
                  key={qrRefreshKey}
                  type="school_qr"
                  alt="School Permanent UPI QR"
                  className="max-h-52 object-contain"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                No permanent QR uploaded yet. Dynamic UPI QR will be generated from your UPI ID &amp; Payee Name.
              </div>
            )}

            <div className="space-y-2">
              <Input
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={(e) => setQrFile(e.target.files?.[0] || null)}
                className="text-xs"
              />
              <Button type="button" variant="outline" className="w-full" onClick={handleUploadQr} disabled={uploadingQr || !qrFile}>
                {uploadingQr ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                Upload &amp; Activate QR Image
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>

      {/* Parent & Student Portal Account Linking */}
      <Card className="glass-card border-border/60">
        <CardHeader className="border-b">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="h-5 w-5 text-emerald-500" /> Parent &amp; Student Portal Access
          </CardTitle>
          <CardDescription>
            Create parent or student logins linked explicitly to authorized student records. Parents can view and pay for multiple linked children.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 grid lg:grid-cols-2 gap-6">
          <form onSubmit={handleCreatePortalUser} className="space-y-4">
            <h4 className="font-semibold text-sm flex items-center gap-1.5">
              <UserPlus className="h-4 w-4 text-primary" /> Create Linked Portal Account
            </h4>
            <div className="grid sm:grid-cols-2 gap-3">
              <Input
                placeholder="Full Name"
                value={portalForm.name}
                onChange={(e) => setPortalForm({ ...portalForm, name: e.target.value })}
                required
              />
              <select
                value={portalForm.role}
                onChange={(e) => setPortalForm({ ...portalForm, role: e.target.value, linkedStudentIds: [] })}
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="parent">Parent Account (1+ children)</option>
                <option value="student">Student Account (1 student)</option>
              </select>
              <Input
                type="email"
                placeholder="Email address"
                value={portalForm.email}
                onChange={(e) => setPortalForm({ ...portalForm, email: e.target.value })}
                required
              />
              <Input
                type="password"
                placeholder="Initial Password (min 6 chars)"
                value={portalForm.password}
                onChange={(e) => setPortalForm({ ...portalForm, password: e.target.value })}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Select Linked Student(s) ({portalForm.linkedStudentIds.length} selected)
              </label>
              <div className="max-h-44 overflow-y-auto rounded-xl border p-2 space-y-1 bg-muted/10">
                {allStudents.map((s) => {
                  const selected = portalForm.linkedStudentIds.includes(s._id);
                  return (
                    <label
                      key={s._id}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs cursor-pointer ${
                        selected ? 'bg-primary/15 text-primary font-medium' : 'hover:bg-muted/40'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type={portalForm.role === 'student' ? 'radio' : 'checkbox'}
                          checked={selected}
                          onChange={() => togglePortalStudent(s._id)}
                        />
                        <span>{s.fullName}</span>
                      </span>
                      <span className="font-mono text-[11px] opacity-75">{s.studentId}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <Button type="submit" disabled={creatingUser}>
              {creatingUser ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <UserPlus className="h-4 w-4 mr-2" />}
              Create &amp; Link Account
            </Button>
          </form>

          <div className="space-y-3">
            <h4 className="font-semibold text-sm flex items-center gap-1.5">
              <Users className="h-4 w-4 text-primary" /> Existing Parent &amp; Student Logins ({portalUsers.length})
            </h4>
            {portalUsers.length === 0 ? (
              <p className="text-sm text-muted-foreground border rounded-xl p-6 text-center">
                No parent or student accounts created yet.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {portalUsers.map((u) => (
                  <div key={u._id} className="rounded-xl border p-3 text-sm space-y-1.5 bg-muted/10">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">{u.name}</span>
                        <span className="text-xs text-muted-foreground ml-2">{u.email}</span>
                      </div>
                      <Badge variant="outline" className="capitalize">{u.role}</Badge>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(u.linkedStudentIds || []).map((st) => (
                        <Badge key={st._id} variant="secondary" className="text-xs font-normal">
                          <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-500" />
                          {st.fullName} ({st.studentId})
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

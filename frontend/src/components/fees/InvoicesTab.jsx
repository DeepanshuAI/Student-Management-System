import { useState, useEffect } from 'react';
import { feesApi, studentApi } from '../../api/studentApi';
import ConfirmDialog from '../ConfirmDialog';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  FeeStatusBadge,
  downloadBlobFile,
  DEFAULT_COURSES,
} from './FeeShared';
import {
  Plus,
  Users,
  Search,
  Download,
  Eye,
  XCircle,
  X,
  Loader2,
  Receipt,
  FileText,
  Link2,
  Copy,
  Check,
  Trash2,
} from 'lucide-react';

const INVOICE_STATUSES = ['all', 'Unpaid', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled'];

const InvoicesTab = ({ structures, courses, onRefreshSummary, addToast }) => {
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Modals
  const [singleModalOpen, setSingleModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);

  // Shareable Payment Link Modal state
  const [linkModalInvoice, setLinkModalInvoice] = useState(null);
  const [invoiceLinks, setInvoiceLinks] = useState([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [createdShareUrl, setCreatedShareUrl] = useState('');
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);
  const [linkForm, setLinkForm] = useState({
    payerLabel: 'Parent / Guardian / Sponsor',
    allowPartial: true,
    expiresInHours: '168',
  });

  const [studentsList, setStudentsList] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const [singleForm, setSingleForm] = useState({
    studentId: '',
    feeStructureId: '',
    academicYear: '',
    billingPeriod: 'Annual',
    dueDate: '',
    discountAmount: '0',
    notes: '',
  });

  const [bulkForm, setBulkForm] = useState({
    feeStructureId: '',
    course: 'all',
    year: 'all',
    section: 'all',
    academicYear: '',
    billingPeriod: 'Annual',
    dueDate: '',
    discountAmount: '0',
    notes: '',
  });

  const availableCourses = Array.from(new Set([...DEFAULT_COURSES, ...(courses || [])])).filter(Boolean);
  const activeStructures = structures.filter((s) => s.isActive);
  const academicYears = Array.from(new Set(structures.map((s) => s.academicYear))).sort().reverse();

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    fetchInvoices();
  }, [debouncedSearch, courseFilter, sectionFilter, yearFilter, statusFilter, page]);

  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const params = { page, limit: 15 };
      if (debouncedSearch) params.search = debouncedSearch;
      if (courseFilter !== 'all') params.course = courseFilter;
      if (sectionFilter !== 'all') params.section = sectionFilter;
      if (yearFilter !== 'all') params.academicYear = yearFilter;
      if (statusFilter !== 'all') params.status = statusFilter;
      const res = await feesApi.getInvoices(params);
      setInvoices(res.data.invoices || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } catch {
      addToast('Failed to load invoices', 'error');
    } finally {
      setLoading(false);
    }
  };

  const ensureStudentsLoaded = async () => {
    if (studentsList.length > 0) return;
    try {
      const res = await studentApi.getAll({ limit: 1000, sortBy: 'fullName', sortOrder: 'asc' });
      setStudentsList(res.data.students || []);
    } catch {
      addToast('Failed to fetch student directory', 'error');
    }
  };

  const openSingleModal = async () => {
    await ensureStudentsLoaded();
    const firstActive = activeStructures[0];
    setSingleForm({
      studentId: '',
      feeStructureId: firstActive?._id || '',
      academicYear: firstActive?.academicYear || '',
      billingPeriod: firstActive?.paymentSchedule || 'Annual',
      dueDate: firstActive?.dueDate ? new Date(firstActive.dueDate).toISOString().split('T')[0] : '',
      discountAmount: '0',
      notes: '',
    });
    setSingleModalOpen(true);
  };

  const openBulkModal = () => {
    const firstActive = activeStructures[0];
    setBulkForm({
      feeStructureId: firstActive?._id || '',
      course: firstActive?.applicableClasses?.[0] || 'all',
      year: 'all',
      section: 'all',
      academicYear: firstActive?.academicYear || '',
      billingPeriod: firstActive?.paymentSchedule || 'Annual',
      dueDate: firstActive?.dueDate ? new Date(firstActive.dueDate).toISOString().split('T')[0] : '',
      discountAmount: '0',
      notes: '',
    });
    setBulkModalOpen(true);
  };

  const handleStructureSelect = (structureId, setter) => {
    const st = activeStructures.find((s) => s._id === structureId);
    setter((prev) => ({
      ...prev,
      feeStructureId: structureId,
      academicYear: st?.academicYear || prev.academicYear,
      billingPeriod: st?.paymentSchedule || prev.billingPeriod,
      dueDate: st?.dueDate ? new Date(st.dueDate).toISOString().split('T')[0] : prev.dueDate,
    }));
  };

  const handleCreateSingle = async (e) => {
    e.preventDefault();
    if (!singleForm.studentId || !singleForm.feeStructureId) {
      return addToast('Select both student and fee structure', 'error');
    }
    setSubmitting(true);
    try {
      const res = await feesApi.createInvoice({
        ...singleForm,
        discountAmount: Number(singleForm.discountAmount || 0),
        dueDate: singleForm.dueDate || undefined,
      });
      addToast(res.data?.message || 'Invoice created', 'success');
      setSingleModalOpen(false);
      fetchInvoices();
      onRefreshSummary();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to generate invoice', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateBulk = async (e) => {
    e.preventDefault();
    if (!bulkForm.feeStructureId) {
      return addToast('Select a fee structure', 'error');
    }
    setSubmitting(true);
    try {
      const res = await feesApi.createBulkInvoices({
        ...bulkForm,
        discountAmount: Number(bulkForm.discountAmount || 0),
        dueDate: bulkForm.dueDate || undefined,
      });
      addToast(res.data?.message || 'Bulk invoices generated', 'success');
      setBulkModalOpen(false);
      fetchInvoices();
      onRefreshSummary();
    } catch (err) {
      addToast(err.response?.data?.message || 'Bulk generation failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openInvoiceDetail = async (id) => {
    setDetailLoading(true);
    setDetailData({ loading: true });
    try {
      const res = await feesApi.getInvoiceById(id);
      setDetailData(res.data);
    } catch {
      addToast('Failed to load invoice details', 'error');
      setDetailData(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCancelInvoice = async () => {
    if (!cancelTarget) return;
    try {
      await feesApi.cancelInvoice(cancelTarget._id, { reason: 'Cancelled by administrator' });
      addToast(`Invoice ${cancelTarget.invoiceNumber} cancelled`, 'success');
      setCancelTarget(null);
      if (detailData?.invoice?._id === cancelTarget._id) setDetailData(null);
      fetchInvoices();
      onRefreshSummary();
    } catch (err) {
      addToast(err.response?.data?.message || 'Cannot cancel invoice', 'error');
      setCancelTarget(null);
    }
  };

  const handleDownloadInvoicePdf = async (inv) => {
    try {
      const res = await feesApi.downloadInvoicePdf(inv._id);
      downloadBlobFile(res.data, `${inv.invoiceNumber}.pdf`);
    } catch {
      addToast('Failed to download invoice PDF', 'error');
    }
  };

  const openPaymentLinkModal = async (inv) => {
    setLinkModalInvoice(inv);
    setCreatedShareUrl('');
    setCopiedShareUrl(false);
    setLoadingLinks(true);
    try {
      const res = await feesApi.getInvoicePaymentLinks(inv._id);
      setInvoiceLinks(res.data.paymentLinks || []);
    } catch {
      setInvoiceLinks([]);
    } finally {
      setLoadingLinks(false);
    }
  };

  const handleGeneratePaymentLink = async (e) => {
    e.preventDefault();
    if (!linkModalInvoice) return;
    setSubmitting(true);
    try {
      const res = await feesApi.createPaymentLink(linkModalInvoice._id, {
        payerLabel: linkForm.payerLabel.trim() || 'Parent / Guardian / Sponsor',
        allowPartial: Boolean(linkForm.allowPartial),
        expiresInHours: Number(linkForm.expiresInHours || 168),
      });
      const fullUrl = `${window.location.origin}${res.data.paymentLink.sharePath}`;
      setCreatedShareUrl(fullUrl);
      addToast('Shareable payment link generated', 'success');
      const listRes = await feesApi.getInvoicePaymentLinks(linkModalInvoice._id);
      setInvoiceLinks(listRes.data.paymentLinks || []);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to create payment link', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokePaymentLink = async (linkId) => {
    try {
      await feesApi.revokePaymentLink(linkId);
      addToast('Payment link revoked', 'success');
      if (linkModalInvoice) {
        const listRes = await feesApi.getInvoicePaymentLinks(linkModalInvoice._id);
        setInvoiceLinks(listRes.data.paymentLinks || []);
      }
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to revoke link', 'error');
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await feesApi.exportInvoicesCsv({
        academicYear: yearFilter,
        status: statusFilter,
        course: courseFilter,
      });
      downloadBlobFile(res.data, `fee-invoices-${new Date().toISOString().split('T')[0]}.csv`);
      addToast('Invoices exported to CSV', 'success');
    } catch {
      addToast('Failed to export invoices', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h3 className="text-xl font-display font-bold">Student Invoices</h3>
          <p className="text-sm text-muted-foreground">
            Issue individual or bulk class invoices ({total} matching record{total === 1 ? '' : 's'}).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={handleExportCsv}>
            <Download className="h-4 w-4 mr-2" /> Export CSV
          </Button>
          <Button variant="outline" onClick={openBulkModal} disabled={activeStructures.length === 0}>
            <Users className="h-4 w-4 mr-2" /> Bulk Generate Class
          </Button>
          <Button onClick={openSingleModal} disabled={activeStructures.length === 0}>
            <Plus className="h-4 w-4 mr-2" /> Issue Invoice
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 p-4 glass-card rounded-2xl">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search invoice #, student name, or ID..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-9"
          />
        </div>
        <select
          value={courseFilter}
          onChange={(e) => { setCourseFilter(e.target.value); setPage(1); }}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          <option value="all">All Classes</option>
          {availableCourses.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select
          value={yearFilter}
          onChange={(e) => { setYearFilter(e.target.value); setPage(1); }}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          <option value="all">All Academic Years</option>
          {academicYears.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          {INVOICE_STATUSES.map((s) => (
            <option key={s} value={s}>{s === 'all' ? 'All Statuses' : s}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <Card className="glass-card border-border/60 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading invoices...
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-14 text-center space-y-2">
            <FileText className="h-9 w-9 mx-auto text-muted-foreground/60" />
            <p className="font-semibold">No invoices found</p>
            <p className="text-sm text-muted-foreground">Adjust filters or generate new invoices using a fee structure.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                <tr>
                  <th className="px-4 py-3 font-semibold">Invoice #</th>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Fee / Year</th>
                  <th className="px-4 py-3 font-semibold text-right">Net Total</th>
                  <th className="px-4 py-3 font-semibold text-right">Paid</th>
                  <th className="px-4 py-3 font-semibold text-right">Balance</th>
                  <th className="px-4 py-3 font-semibold">Due Date</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {invoices.map((inv) => {
                  const netTotal = Math.max(0, (inv.totalAmount || 0) - (inv.discountAmount || 0));
                  return (
                    <tr key={inv._id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs font-semibold">{inv.invoiceNumber}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{inv.studentId?.fullName || 'Unknown'}</div>
                        <div className="text-xs text-muted-foreground">
                          {inv.studentId?.studentId} · {inv.studentId?.course}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{inv.title}</div>
                        <div className="text-xs text-muted-foreground">{inv.academicYear} · {inv.billingPeriod}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{formatCurrency(netTotal)}</td>
                      <td className="px-4 py-3 text-right font-mono text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(inv.paidAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatCurrency(inv.balanceAmount)}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs">{formatDate(inv.dueDate)}</td>
                      <td className="px-4 py-3"><FeeStatusBadge status={inv.status} /></td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openInvoiceDetail(inv._id)} title="View Details">
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleDownloadInvoicePdf(inv)} title="Download Invoice PDF">
                            <Download className="h-4 w-4" />
                          </Button>
                          {inv.status !== 'Cancelled' && inv.status !== 'Paid' && inv.balanceAmount > 0 && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-primary"
                              onClick={() => openPaymentLinkModal(inv)}
                              title="Share Third-Party Payment Link"
                            >
                              <Link2 className="h-4 w-4" />
                            </Button>
                          )}
                          {inv.status !== 'Cancelled' && inv.paidAmount === 0 && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => setCancelTarget(inv)}
                              title="Cancel Invoice"
                            >
                              <XCircle className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t bg-muted/20">
            <span className="text-xs text-muted-foreground">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>

      {/* Single Invoice Modal */}
      {singleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <h3 className="text-lg font-display font-bold">Issue Individual Invoice</h3>
              <Button variant="ghost" size="icon" onClick={() => setSingleModalOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <form onSubmit={handleCreateSingle} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Student *</label>
                <select
                  value={singleForm.studentId}
                  onChange={(e) => setSingleForm({ ...singleForm, studentId: e.target.value })}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                >
                  <option value="">Select student...</option>
                  {studentsList.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.fullName} ({s.studentId}) — {s.course}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Fee Structure *</label>
                <select
                  value={singleForm.feeStructureId}
                  onChange={(e) => handleStructureSelect(e.target.value, setSingleForm)}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                >
                  {activeStructures.map((st) => (
                    <option key={st._id} value={st._id}>
                      {st.name} ({st.academicYear}) — {formatCurrency(st.totalAmount)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Academic Year</label>
                  <Input value={singleForm.academicYear} onChange={(e) => setSingleForm({ ...singleForm, academicYear: e.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Billing Period</label>
                  <Input value={singleForm.billingPeriod} onChange={(e) => setSingleForm({ ...singleForm, billingPeriod: e.target.value })} placeholder="e.g. Annual / Sem-1" required />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Due Date *</label>
                  <Input type="date" value={singleForm.dueDate} onChange={(e) => setSingleForm({ ...singleForm, dueDate: e.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Discount (₹)</label>
                  <Input type="number" min="0" step="0.01" value={singleForm.discountAmount} onChange={(e) => setSingleForm({ ...singleForm, discountAmount: e.target.value })} />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Notes</label>
                <Input value={singleForm.notes} onChange={(e) => setSingleForm({ ...singleForm, notes: e.target.value })} placeholder="Optional invoice note" />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setSingleModalOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Generate Invoice
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Class Modal */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h3 className="text-lg font-display font-bold">Bulk Generate Class Invoices</h3>
                <p className="text-xs text-muted-foreground">Automatically skips students who already have an active invoice for this period.</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setBulkModalOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <form onSubmit={handleCreateBulk} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Fee Structure *</label>
                <select
                  value={bulkForm.feeStructureId}
                  onChange={(e) => handleStructureSelect(e.target.value, setBulkForm)}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                >
                  {activeStructures.map((st) => (
                    <option key={st._id} value={st._id}>
                      {st.name} ({st.academicYear}) — {formatCurrency(st.totalAmount)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Target Class / Course</label>
                  <select
                    value={bulkForm.course}
                    onChange={(e) => setBulkForm({ ...bulkForm, course: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="all">All Applicable Classes in Structure</option>
                    {availableCourses.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Year / Batch (Optional)</label>
                  <select
                    value={bulkForm.year}
                    onChange={(e) => setBulkForm({ ...bulkForm, year: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="all">All Years</option>
                    <option value="1">Year 1</option>
                    <option value="2">Year 2</option>
                    <option value="3">Year 3</option>
                    <option value="4">Year 4</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Academic Year</label>
                  <Input value={bulkForm.academicYear} onChange={(e) => setBulkForm({ ...bulkForm, academicYear: e.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Billing Period</label>
                  <Input value={bulkForm.billingPeriod} onChange={(e) => setBulkForm({ ...bulkForm, billingPeriod: e.target.value })} required />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Due Date *</label>
                  <Input type="date" value={bulkForm.dueDate} onChange={(e) => setBulkForm({ ...bulkForm, dueDate: e.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Default Discount (₹)</label>
                  <Input type="number" min="0" step="0.01" value={bulkForm.discountAmount} onChange={(e) => setBulkForm({ ...bulkForm, discountAmount: e.target.value })} />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setBulkModalOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Generate Bulk Invoices
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Detail Drawer / Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border bg-card shadow-2xl my-8 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-display font-bold">
                  {detailLoading ? 'Loading Invoice...' : `Invoice ${detailData.invoice?.invoiceNumber}`}
                </h3>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setDetailData(null)}><X className="h-4 w-4" /></Button>
            </div>

            {detailLoading ? (
              <div className="p-12 flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
            ) : (
              <div className="overflow-y-auto p-6 space-y-5">
                <div className="grid sm:grid-cols-2 gap-4 rounded-xl border bg-muted/20 p-4 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Student</p>
                    <p className="font-semibold">{detailData.invoice.studentId?.fullName}</p>
                    <p className="text-xs text-muted-foreground">
                      {detailData.invoice.studentId?.studentId} · {detailData.invoice.studentId?.course}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs text-muted-foreground">Status & Due Date</p>
                    <div className="mt-1 flex sm:justify-end items-center gap-2">
                      <FeeStatusBadge status={detailData.invoice.status} />
                      <span className="text-xs">Due {formatDate(detailData.invoice.dueDate)}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold mb-2">Fee Component Snapshot</h4>
                  <div className="rounded-xl border divide-y text-sm">
                    {(detailData.invoice.feeComponents || []).map((c, idx) => (
                      <div key={idx} className="flex justify-between px-4 py-2.5">
                        <span>{c.name}</span>
                        <span className="font-mono">{formatCurrency(c.amount)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between px-4 py-2.5 bg-muted/30 font-semibold">
                      <span>Gross Total</span>
                      <span className="font-mono">{formatCurrency(detailData.invoice.totalAmount)}</span>
                    </div>
                    {detailData.invoice.discountAmount > 0 && (
                      <div className="flex justify-between px-4 py-2 text-emerald-600">
                        <span>Discounts / Concessions</span>
                        <span className="font-mono">- {formatCurrency(detailData.invoice.discountAmount)}</span>
                      </div>
                    )}
                    {detailData.invoice.lateFeeAmount > 0 && (
                      <div className="flex justify-between px-4 py-2 text-amber-600">
                        <span>Late Fee Charges</span>
                        <span className="font-mono">+ {formatCurrency(detailData.invoice.lateFeeAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between px-4 py-2 text-emerald-600">
                      <span>Approved Paid</span>
                      <span className="font-mono">{formatCurrency(detailData.invoice.paidAmount)}</span>
                    </div>
                    {detailData.invoice.refundedAmount > 0 && (
                      <div className="flex justify-between px-4 py-2 text-rose-600">
                        <span>Completed Refunds</span>
                        <span className="font-mono">- {formatCurrency(detailData.invoice.refundedAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between px-4 py-2.5 font-bold text-primary bg-primary/5">
                      <span>Outstanding Balance</span>
                      <span className="font-mono">{formatCurrency(detailData.invoice.balanceAmount)}</span>
                    </div>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <Button size="sm" variant="outline" onClick={() => handleDownloadInvoicePdf(detailData.invoice)}>
                      <Download className="h-3.5 w-3.5 mr-1.5" /> Download Invoice PDF
                    </Button>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold mb-2">Payment Submissions</h4>
                  {(!detailData.payments || detailData.payments.length === 0) ? (
                    <p className="text-sm text-muted-foreground border rounded-xl p-4 text-center">No payments submitted against this invoice yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {detailData.payments.map((p) => (
                        <div key={p._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
                          <div>
                            <div className="font-medium flex items-center gap-2">
                              <span className="font-mono text-xs">{p.paymentReference}</span>
                              <FeeStatusBadge status={p.status} />
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              UTR: <span className="font-mono">{p.transactionReference}</span> · Paid {formatDateTime(p.paymentDate)}
                            </p>
                            {p.rejectionReason && (
                              <p className="text-xs text-destructive mt-1">Rejected: {p.rejectionReason}</p>
                            )}
                          </div>
                          <div className="font-mono font-semibold">{formatCurrency(p.amount)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!cancelTarget}
        title="Cancel Fee Invoice"
        message={`Cancel invoice ${cancelTarget?.invoiceNumber} for ${cancelTarget?.studentId?.fullName}? Cancelled invoices cannot receive payments.`}
        confirmLabel="Confirm Cancel"
        onConfirm={handleCancelInvoice}
        onCancel={() => setCancelTarget(null)}
      />

      {/* Shareable Payment Link Modal */}
      {linkModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl border bg-card shadow-2xl my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h3 className="text-lg font-display font-bold flex items-center gap-2">
                  <Link2 className="h-5 w-5 text-primary" /> Share Payment Link
                </h3>
                <p className="text-xs text-muted-foreground">
                  {linkModalInvoice.invoiceNumber} · {linkModalInvoice.studentId?.fullName} · Bal{' '}
                  {formatCurrency(linkModalInvoice.balanceAmount)}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setLinkModalInvoice(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-6 space-y-5">
              <form onSubmit={handleGeneratePaymentLink} className="space-y-3 rounded-xl border bg-muted/20 p-4">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Payer Label</label>
                    <Input
                      value={linkForm.payerLabel}
                      onChange={(e) => setLinkForm({ ...linkForm, payerLabel: e.target.value })}
                      placeholder="e.g. Father / Sponsor"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Expiration</label>
                    <select
                      value={linkForm.expiresInHours}
                      onChange={(e) => setLinkForm({ ...linkForm, expiresInHours: e.target.value })}
                      className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                    >
                      <option value="24">24 Hours</option>
                      <option value="72">3 Days</option>
                      <option value="168">7 Days</option>
                      <option value="720">30 Days</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={linkForm.allowPartial}
                    onChange={(e) => setLinkForm({ ...linkForm, allowPartial: e.target.checked })}
                  />
                  Allow partial payment amounts through this link
                </label>
                <Button type="submit" size="sm" disabled={submitting}>
                  {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Link2 className="h-4 w-4 mr-1.5" />}
                  Generate New Payment Link
                </Button>
              </form>

              {createdShareUrl && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    Link Created — Copy Now (token shown once for security)
                  </p>
                  <div className="flex gap-2">
                    <Input readOnly value={createdShareUrl} className="font-mono text-xs bg-background" />
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(createdShareUrl);
                          setCopiedShareUrl(true);
                          addToast('Payment link copied to clipboard', 'success');
                        } catch {
                          addToast('Select and copy the URL manually', 'info');
                        }
                      }}
                    >
                      {copiedShareUrl ? <Check className="h-4 w-4 mr-1" /> : <Copy className="h-4 w-4 mr-1" />}
                      Copy
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Existing Links for Invoice ({invoiceLinks.length})
                </h4>
                {loadingLinks ? (
                  <p className="text-xs text-muted-foreground">Loading links...</p>
                ) : invoiceLinks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No links generated yet.</p>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto">
                    {invoiceLinks.map((lk) => {
                      const expired = lk.expiresAt && new Date(lk.expiresAt) <= new Date();
                      const revoked = Boolean(lk.revokedAt);
                      return (
                        <div key={lk._id} className="flex items-center justify-between gap-2 rounded-xl border p-3 text-xs">
                          <div>
                            <div className="font-medium flex items-center gap-2">
                              <span className="font-mono">{lk.tokenPrefix}••••</span>
                              <span>{lk.payerLabel}</span>
                              {revoked ? (
                                <span className="px-1.5 py-0.5 rounded bg-destructive/15 text-destructive text-[10px]">Revoked</span>
                              ) : expired ? (
                                <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[10px]">Expired</span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 text-[10px]">Active</span>
                              )}
                            </div>
                            <div className="text-muted-foreground mt-0.5">
                              Uses: {lk.usageCount || 0} · Expires {formatDate(lk.expiresAt)}
                            </div>
                          </div>
                          {!revoked && !expired && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive h-7 text-xs"
                              onClick={() => handleRevokePaymentLink(lk._id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 mr-1" /> Revoke
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoicesTab;

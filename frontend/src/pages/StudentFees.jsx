import { useState, useEffect } from 'react';
import { feesApi } from '../api/studentApi';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import UpiPaymentModal from '../components/fees/UpiPaymentModal';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  FeeStatusBadge,
  downloadBlobFile,
} from '../components/fees/FeeShared';
import {
  IndianRupee,
  CheckCircle2,
  Clock,
  Calendar,
  FileDown,
  QrCode,
  AlertCircle,
  Loader2,
  Users,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  MessageSquareWarning,
  FileText,
} from 'lucide-react';

const StudentFees = ({ initialSection = 'invoices', addToast }) => {
  const [students, setStudents] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(true);

  const [feeData, setFeeData] = useState(null);
  const [payments, setPayments] = useState([]);
  const [loadingFees, setLoadingFees] = useState(false);

  const [expandedInvoiceId, setExpandedInvoiceId] = useState(null);
  const [payModalState, setPayModalState] = useState(null); // { invoice, clarifyPayment? }
  const [activeSection, setActiveSection] = useState(initialSection); // 'invoices' | 'history' | 'receipts'

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    loadMyStudents();
  }, []);

  useEffect(() => {
    if (selectedStudentId) {
      localStorage.setItem('stuman_selected_child_id', selectedStudentId);
      loadStudentFeeData(selectedStudentId);
    }
  }, [selectedStudentId]);

  const loadMyStudents = async () => {
    setLoadingStudents(true);
    try {
      const res = await feesApi.getMyStudents();
      const list = res.data.students || [];
      setStudents(list);
      if (list.length > 0) {
        const saved = localStorage.getItem('stuman_selected_child_id');
        const match = list.find((s) => String(s._id) === String(saved));
        setSelectedStudentId((match || list[0])._id);
      }
    } catch {
      addToast('Failed to load linked student records', 'error');
    } finally {
      setLoadingStudents(false);
    }
  };

  const loadStudentFeeData = async (studentId) => {
    setLoadingFees(true);
    try {
      const [invRes, payRes] = await Promise.all([
        feesApi.getStudentInvoices(studentId),
        feesApi.getStudentPayments(studentId),
      ]);
      setFeeData(invRes.data);
      setPayments(payRes.data.payments || []);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load student fees', 'error');
    } finally {
      setLoadingFees(false);
    }
  };

  const handleDownloadReceipt = async (payment) => {
    try {
      const res = await feesApi.downloadReceiptPdf(payment._id);
      downloadBlobFile(res.data, `${payment.receiptNumber || payment.paymentReference}.pdf`);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to download receipt PDF', 'error');
    }
  };

  const handleDownloadInvoice = async (invoice) => {
    try {
      const res = await feesApi.downloadInvoicePdf(invoice._id);
      downloadBlobFile(res.data, `${invoice.invoiceNumber}.pdf`);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to download invoice PDF', 'error');
    }
  };

  if (loadingStudents) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading your student fee profile...</p>
      </div>
    );
  }

  if (students.length === 0) {
    return (
      <Card className="glass-card border-border/60 max-w-xl mx-auto mt-10">
        <CardContent className="p-10 text-center space-y-3">
          <Users className="h-10 w-10 mx-auto text-muted-foreground" />
          <h3 className="text-xl font-display font-bold">No Linked Student Record</h3>
          <p className="text-sm text-muted-foreground">
            Your account does not have a student record linked yet. Please ask your school administrator to link your account to your student profile.
          </p>
        </CardContent>
      </Card>
    );
  }

  const summary = feeData?.summary || {
    totalPayable: 0,
    totalPaid: 0,
    totalRefunded: 0,
    outstandingBalance: 0,
    pendingVerificationAmount: 0,
    upcomingDueDates: [],
  };
  const invoices = feeData?.invoices || [];
  const pendingPayments = payments.filter((p) => p.status === 'Pending Verification');
  const clarificationPayments = payments.filter((p) => p.status === 'Needs Clarification');
  const approvedPayments = payments.filter((p) => p.status === 'Approved');
  const activeStudent = students.find((s) => s._id === selectedStudentId);

  return (
    <div className="space-y-6 pb-12">
      {/* Header + Child Switcher */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-3xl font-display font-bold tracking-tight">Student Fees &amp; UPI Payments</h2>
          <p className="text-sm text-muted-foreground mt-1">
            View invoices, pay safely via UPI QR, respond to verification queries, and download official PDF invoices and receipts.
          </p>
        </div>

        {students.length > 1 && (
          <div className="w-full md:w-auto">
            <label className="text-xs font-medium text-muted-foreground block mb-1">Switch Linked Child</label>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="h-10 w-full md:w-72 rounded-xl border border-primary/40 bg-card px-3 text-sm font-medium"
            >
              {students.map((st) => (
                <option key={st._id} value={st._id}>
                  {st.fullName} ({st.studentId}) — {st.course}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Selected Student Banner */}
      {activeStudent && (
        <Card className="glass-card border-border/60">
          <CardContent className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold">
                {activeStudent.fullName?.charAt(0)?.toUpperCase()}
              </div>
              <div>
                <h3 className="font-semibold text-base">{activeStudent.fullName}</h3>
                <p className="text-xs text-muted-foreground">
                  Admission No: <span className="font-mono font-semibold text-foreground">{activeStudent.admissionNumber || activeStudent.studentId}</span>
                  {' · '}Class {activeStudent.className || activeStudent.course}
                  {activeStudent.section ? ` · Sec ${activeStudent.section}` : ''}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => loadStudentFeeData(selectedStudentId)} disabled={loadingFees}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loadingFees ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Clarification Required Alert */}
      {clarificationPayments.length > 0 && (
        <div className="rounded-2xl border border-orange-500/45 bg-orange-500/10 p-4 space-y-2.5">
          <div className="flex items-start gap-3">
            <MessageSquareWarning className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
            <div className="text-sm flex-1">
              <p className="font-semibold text-orange-900 dark:text-orange-200">
                Action Needed: {clarificationPayments.length} payment submission(s) require clarification
              </p>
              {clarificationPayments.map((cp) => {
                const linkedInv = invoices.find((i) => String(i._id) === String(cp.invoiceId?._id || cp.invoiceId));
                return (
                  <div key={cp._id} className="mt-2 rounded-xl border border-orange-500/30 bg-background/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold">{cp.paymentReference}</span> ({cp.invoiceId?.invoiceNumber}) · {formatCurrency(cp.amount)}
                      <p className="text-orange-800 dark:text-orange-300 mt-0.5">
                        <strong>Admin Question:</strong> {cp.clarificationMessage}
                      </p>
                    </div>
                    {linkedInv && (
                      <Button size="sm" onClick={() => setPayModalState({ invoice: linkedInv, clarifyPayment: cp })}>
                        Update &amp; Resubmit
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Pending Verification Alert */}
      {pendingPayments.length > 0 && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Clock className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                {pendingPayments.length} payment submission(s) totaling {formatCurrency(summary.pendingVerificationAmount)} awaiting verification
              </p>
              <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                Submitting a UTR does not confirm payment immediately. Your balance updates once verified by the school administrator.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setActiveSection('history')}>
            Track Status
          </Button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Total Payable</span>
            <IndianRupee className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-display font-bold">{formatCurrency(summary.totalPayable)}</div>
        </div>

        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Approved Paid</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">
            {formatCurrency(summary.totalPaid)}
          </div>
          {summary.totalRefunded > 0 && (
            <p className="text-[11px] text-muted-foreground mt-0.5">Net after {formatCurrency(summary.totalRefunded)} refund</p>
          )}
        </div>

        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Outstanding</span>
            <AlertCircle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-2xl font-display font-bold text-rose-600 dark:text-rose-400">
            {formatCurrency(summary.outstandingBalance)}
          </div>
        </div>

        <div className="kpi-card p-5">
          <div className="flex items-center justify-between pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Next Due Date</span>
            <Calendar className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-lg font-display font-bold">
            {summary.upcomingDueDates?.[0] ? formatDate(summary.upcomingDueDates[0].dueDate) : 'All Settled'}
          </div>
          {summary.upcomingDueDates?.[0] && (
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {summary.upcomingDueDates[0].invoiceNumber} · {formatCurrency(summary.upcomingDueDates[0].balanceAmount)}
            </p>
          )}
        </div>
      </div>

      {/* Section Switcher */}
      <div className="flex flex-wrap gap-2 border-b border-border/60 pb-2">
        <button
          onClick={() => setActiveSection('invoices')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeSection === 'invoices' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
          }`}
        >
          Fee Invoices ({invoices.length})
        </button>
        <button
          onClick={() => setActiveSection('history')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeSection === 'history' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
          }`}
        >
          Payment History ({payments.length})
        </button>
        <button
          onClick={() => setActiveSection('receipts')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeSection === 'receipts' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
          }`}
        >
          Receipts ({approvedPayments.length})
        </button>
      </div>

      {loadingFees ? (
        <div className="flex items-center justify-center h-48 gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading fee records...
        </div>
      ) : activeSection === 'invoices' ? (
        invoices.length === 0 ? (
          <Card className="glass-card border-border/60">
            <CardContent className="p-12 text-center text-muted-foreground">
              No fee invoices have been issued for this student yet.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {invoices.map((inv) => {
              const canPay = ['Unpaid', 'Partially Paid', 'Overdue'].includes(inv.status) && inv.balanceAmount > 0;
              const isExpanded = expandedInvoiceId === inv._id;
              const netTotal = Math.max(0, (inv.totalAmount || 0) - (inv.discountAmount || 0) + (inv.lateFeeAmount || 0));

              return (
                <Card key={inv._id} className="glass-card border-border/60 overflow-hidden">
                  <CardContent className="p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-secondary">
                            {inv.invoiceNumber}
                          </span>
                          <FeeStatusBadge status={inv.status} />
                          <span className="text-xs text-muted-foreground">{inv.academicYear} · {inv.billingPeriod}</span>
                        </div>
                        <h4 className="text-lg font-semibold">{inv.title}</h4>
                        {inv.description && <p className="text-xs text-muted-foreground">{inv.description}</p>}
                      </div>

                      <div className="flex flex-wrap sm:flex-col sm:items-end justify-between gap-2">
                        <div className="text-left sm:text-right">
                          <span className="text-xs text-muted-foreground block">Outstanding Balance</span>
                          <span className="text-xl font-bold font-mono text-primary">
                            {formatCurrency(inv.balanceAmount)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" onClick={() => handleDownloadInvoice(inv)}>
                            <FileText className="h-3.5 w-3.5 mr-1.5" /> Invoice PDF
                          </Button>
                          {canPay && (
                            <Button size="sm" onClick={() => setPayModalState({ invoice: inv })}>
                              <QrCode className="h-4 w-4 mr-1.5" /> Pay Fee via UPI
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-muted/30 p-3 text-xs">
                      <div>
                        <span className="text-muted-foreground block">Amount Payable</span>
                        <span className="font-mono font-semibold">{formatCurrency(netTotal)}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Amount Approved</span>
                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(Math.max(0, (inv.paidAmount || 0) - (inv.refundedAmount || 0)))}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Submitted (Pending)</span>
                        <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                          {formatCurrency(inv.pendingSubmittedAmount || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Due Date</span>
                        <span className="font-semibold">{formatDate(inv.dueDate)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedInvoiceId(isExpanded ? null : inv._id)}
                      className="text-xs font-medium text-primary flex items-center gap-1 hover:underline"
                    >
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      {isExpanded ? 'Hide fee breakdown' : 'View fee component breakdown'}
                    </button>

                    {isExpanded && (
                      <div className="rounded-xl border divide-y text-sm bg-background/50">
                        {(inv.feeComponents || []).map((c, idx) => (
                          <div key={idx} className="flex justify-between px-4 py-2">
                            <span>{c.name}</span>
                            <span className="font-mono">{formatCurrency(c.amount)}</span>
                          </div>
                        ))}
                        {inv.discountAmount > 0 && (
                          <div className="flex justify-between px-4 py-2 text-emerald-600">
                            <span>Discounts / Concessions</span>
                            <span className="font-mono">- {formatCurrency(inv.discountAmount)}</span>
                          </div>
                        )}
                        {inv.lateFeeAmount > 0 && (
                          <div className="flex justify-between px-4 py-2 text-amber-600">
                            <span>Late Fee Charges</span>
                            <span className="font-mono">+ {formatCurrency(inv.lateFeeAmount)}</span>
                          </div>
                        )}
                        {inv.refundedAmount > 0 && (
                          <div className="flex justify-between px-4 py-2 text-rose-600">
                            <span>Completed Refunds</span>
                            <span className="font-mono">{formatCurrency(inv.refundedAmount)}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : (activeSection === 'receipts' ? approvedPayments : payments).length === 0 ? (
        <Card className="glass-card border-border/60">
          <CardContent className="p-12 text-center text-muted-foreground">
            {activeSection === 'receipts'
              ? 'No approved receipts available yet. Paid fees generate receipts automatically.'
              : 'No fee payment submissions recorded yet.'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {(activeSection === 'receipts' ? approvedPayments : payments).map((p) => {
            const linkedInvoice = invoices.find((inv) => String(inv._id) === String(p.invoiceId?._id || p.invoiceId));
            const canResubmitRejected =
              p.status === 'Rejected' &&
              linkedInvoice &&
              ['Unpaid', 'Partially Paid', 'Overdue'].includes(linkedInvoice.status) &&
              linkedInvoice.balanceAmount > 0;

            return (
              <Card key={p._id} className="glass-card border-border/60">
                <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold">{p.paymentReference}</span>
                      <FeeStatusBadge status={p.status} />
                      <Badge variant="secondary" className="text-[10px]">
                        {p.paymentSource === 'razorpay' ? `Razorpay (${(p.gatewayMethod || p.paymentMethod || 'Online').toUpperCase()})` : 'Manual UPI QR'}
                      </Badge>
                      {p.receiptNumber && (
                        <Badge variant="outline" className="font-mono text-xs text-emerald-600 border-emerald-500/30">
                          {p.receiptNumber}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium">
                      {p.invoiceId?.invoiceNumber} — {p.invoiceId?.title}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {p.paymentSource === 'razorpay' ? (
                        <>
                          {p.gatewayPaymentId ? (
                            <>Gateway ID: <span className="font-mono font-semibold text-foreground">{p.gatewayPaymentId}</span> · </>
                          ) : null}
                          Order: <span className="font-mono text-foreground">{p.gatewayOrderId || '—'}</span> · {formatDateTime(p.createdAt)}
                        </>
                      ) : (
                        <>
                          UTR: <span className="font-mono font-semibold text-foreground">{p.transactionReference}</span> · Paid on {formatDate(p.paymentDate)} · Submitted {formatDateTime(p.createdAt)}
                        </>
                      )}
                    </p>
                    {p.status === 'Failed' && p.failureDescription && (
                      <p className="text-xs text-destructive mt-1">
                        <strong>Gateway Error:</strong> {p.failureDescription}
                      </p>
                    )}
                    {p.status === 'Pending Verification' && (
                      <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                        Awaiting administrator verification against school bank statement.
                      </p>
                    )}
                    {p.status === 'Needs Clarification' && p.clarificationMessage && (
                      <p className="text-xs text-orange-700 dark:text-orange-300 mt-1">
                        <strong>Clarification Requested:</strong> {p.clarificationMessage}
                      </p>
                    )}
                    {p.status === 'Rejected' && p.rejectionReason && (
                      <p className="text-xs text-destructive mt-1">
                        <strong>Rejection Reason:</strong> {p.rejectionReason}
                      </p>
                    )}
                    {p.refundedAmount > 0 && (
                      <p className="text-xs text-rose-600 mt-1">
                        Refunded: {formatCurrency(p.refundedAmount)} (Net Retained: {formatCurrency(Math.max(0, p.amount - p.refundedAmount))})
                      </p>
                    )}
                  </div>

                  <div className="flex sm:flex-col sm:items-end justify-between items-center gap-2 shrink-0">
                    <span className="text-lg font-mono font-bold">{formatCurrency(p.amount)}</span>
                    {p.status === 'Approved' && (
                      <Button size="sm" variant="outline" onClick={() => handleDownloadReceipt(p)}>
                        <FileDown className="h-3.5 w-3.5 mr-1.5" /> Download Receipt PDF
                      </Button>
                    )}
                    {p.status === 'Needs Clarification' && linkedInvoice && (
                      <Button size="sm" onClick={() => setPayModalState({ invoice: linkedInvoice, clarifyPayment: p })}>
                        Respond &amp; Update
                      </Button>
                    )}
                    {canResubmitRejected && (
                      <Button size="sm" onClick={() => setPayModalState({ invoice: linkedInvoice })}>
                        Submit Corrected Payment
                      </Button>
                    )}
                    {['Failed', 'Cancelled'].includes(p.status) &&
                      linkedInvoice &&
                      ['Unpaid', 'Partially Paid', 'Overdue'].includes(linkedInvoice.status) &&
                      linkedInvoice.balanceAmount > 0 && (
                        <Button size="sm" onClick={() => setPayModalState({ invoice: linkedInvoice })}>
                          Retry Payment
                        </Button>
                      )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {payModalState && (
        <UpiPaymentModal
          invoice={payModalState.invoice}
          clarifyPayment={payModalState.clarifyPayment || null}
          onClose={() => setPayModalState(null)}
          onSubmitted={() => {
            setPayModalState(null);
            loadStudentFeeData(selectedStudentId);
          }}
          addToast={addToast}
        />
      )}
    </div>
  );
};

export default StudentFees;

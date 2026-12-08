import { useState } from 'react';
import { feesApi } from '../../api/studentApi';
import ConfirmDialog from '../ConfirmDialog';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Input } from '../ui/input';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  FeeStatusBadge,
  ProtectedEvidenceImage,
} from './FeeShared';
import {
  CheckCircle2,
  XCircle,
  Eye,
  ShieldAlert,
  Image as ImageIcon,
  X,
  Loader2,
  MessageSquareWarning,
  History,
  FileText,
} from 'lucide-react';

const PendingVerificationTab = ({
  pendingPayments,
  clarificationCount = 0,
  includeClarification = false,
  onToggleIncludeClarification,
  loading,
  onActionComplete,
  addToast,
}) => {
  const [selectedPayment, setSelectedPayment] = useState(null);
  const [actionMode, setActionMode] = useState(null); // 'approve' | 'reject' | 'clarify'
  const [verificationNotes, setVerificationNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [clarificationMsg, setClarificationMsg] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [processing, setProcessing] = useState(false);

  // Quick-view sub-modals inside drawer
  const [invoiceModal, setInvoiceModal] = useState(null);
  const [historyModal, setHistoryModal] = useState(null);
  const [subModalLoading, setSubModalLoading] = useState(false);

  const openDrawer = (payment) => {
    setSelectedPayment(payment);
    setActionMode(null);
    setVerificationNotes('');
    setRejectionReason('');
    setClarificationMsg('');
  };

  const handleViewInvoice = async (invoiceId) => {
    if (!invoiceId) return;
    setSubModalLoading(true);
    try {
      const res = await feesApi.getInvoiceById(invoiceId);
      setInvoiceModal(res.data);
    } catch {
      addToast('Failed to load invoice details', 'error');
    } finally {
      setSubModalLoading(false);
    }
  };

  const handleViewStudentHistory = async (studentId) => {
    if (!studentId) return;
    setSubModalLoading(true);
    try {
      const [invRes, payRes] = await Promise.all([
        feesApi.getStudentInvoices(studentId),
        feesApi.getStudentPayments(studentId),
      ]);
      setHistoryModal({ ...invRes.data, payments: payRes.data.payments || [] });
    } catch {
      addToast('Failed to load student fee history', 'error');
    } finally {
      setSubModalLoading(false);
    }
  };

  const requestAction = (mode) => {
    if (mode === 'reject' && rejectionReason.trim().length < 3) {
      return addToast('Please provide a rejection reason (at least 3 characters)', 'error');
    }
    if (mode === 'clarify' && clarificationMsg.trim().length < 5) {
      return addToast('Please enter a clear clarification message (at least 5 characters)', 'error');
    }
    setActionMode(mode);
    setConfirmOpen(true);
  };

  const executeAction = async () => {
    if (!selectedPayment || !actionMode) return;
    setProcessing(true);
    try {
      if (actionMode === 'approve') {
        const res = await feesApi.approvePayment(selectedPayment._id, {
          verificationNotes: verificationNotes.trim(),
        });
        addToast(res.data?.message || 'Payment approved and receipt generated', 'success');
      } else if (actionMode === 'clarify') {
        const res = await feesApi.requestClarification(selectedPayment._id, {
          clarificationMessage: clarificationMsg.trim(),
        });
        addToast(res.data?.message || 'Clarification request sent', 'info');
      } else {
        const res = await feesApi.rejectPayment(selectedPayment._id, {
          rejectionReason: rejectionReason.trim(),
        });
        addToast(res.data?.message || 'Payment rejected', 'info');
      }
      setConfirmOpen(false);
      setSelectedPayment(null);
      onActionComplete();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to process verification action', 'error');
      setConfirmOpen(false);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-xl font-display font-bold">Payment Verification Queue</h3>
          <p className="text-sm text-muted-foreground">
            Verify submitted UTRs and amounts against your school bank/UPI statement before approving.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs rounded-xl border px-3 py-1.5 cursor-pointer bg-card">
            <input
              type="checkbox"
              checked={includeClarification}
              onChange={(e) => onToggleIncludeClarification?.(e.target.checked)}
            />
            <span>Include Needs Clarification ({clarificationCount})</span>
          </label>
          <Badge variant="warning" className="text-sm px-3 py-1">
            {pendingPayments.length} In Queue
          </Badge>
        </div>
      </div>

      <Card className="glass-card border-border/60 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading verification queue...
          </div>
        ) : pendingPayments.length === 0 ? (
          <div className="p-14 text-center space-y-2">
            <CheckCircle2 className="h-10 w-10 mx-auto text-emerald-500/80" />
            <h4 className="font-semibold text-lg">All caught up!</h4>
            <p className="text-sm text-muted-foreground">
              There are no UPI payment submissions waiting for verification.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                <tr>
                  <th className="px-4 py-3 font-semibold">Student &amp; Class</th>
                  <th className="px-4 py-3 font-semibold">Invoice &amp; Balances</th>
                  <th className="px-4 py-3 font-semibold text-right">Submitted</th>
                  <th className="px-4 py-3 font-semibold">UTR Reference</th>
                  <th className="px-4 py-3 font-semibold">Dates</th>
                  <th className="px-4 py-3 font-semibold">Evidence</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pendingPayments.map((p) => {
                  const inv = p.invoiceId || {};
                  const netInvTotal = Math.max(0, (inv.totalAmount || 0) - (inv.discountAmount || 0) + (inv.lateFeeAmount || 0));
                  return (
                    <tr key={p._id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-medium">{p.studentId?.fullName || 'N/A'}</div>
                        <div className="text-xs font-mono text-muted-foreground">{p.studentId?.studentId}</div>
                        <div className="text-xs text-muted-foreground">
                          {p.studentId?.course}
                          {p.studentId?.section ? ` · Sec ${p.studentId.section}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs space-y-0.5">
                        <div className="font-mono font-semibold text-foreground">{inv.invoiceNumber || '—'}</div>
                        <div className="text-muted-foreground">
                          Inv: {formatCurrency(netInvTotal)} · Paid: {formatCurrency(inv.paidAmount)}
                        </div>
                        <div className="font-medium text-rose-600 dark:text-rose-400">
                          Due Bal: {formatCurrency(inv.balanceAmount)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-primary whitespace-nowrap">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold">{p.transactionReference}</td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div>Paid: {formatDate(p.paymentDate)}</div>
                        <div className="text-muted-foreground">Sub: {formatDateTime(p.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3">
                        {p.evidenceId || p.paymentScreenshotUrl ? (
                          <Badge variant="outline" className="text-xs gap-1">
                            <ImageIcon className="h-3 w-3" /> Attached
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">None</span>
                        )}
                      </td>
                      <td className="px-4 py-3"><FeeStatusBadge status={p.status} /></td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" onClick={() => openDrawer(p)}>
                          <Eye className="h-3.5 w-3.5 mr-1.5" /> Review
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Verification Review Drawer */}
      {selectedPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/60 backdrop-blur-sm">
          <div className="h-full w-full max-w-2xl bg-card text-card-foreground border-l shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-display font-bold">Verify UPI Payment</h3>
                  <FeeStatusBadge status={selectedPayment.status} />
                </div>
                <p className="text-xs font-mono text-muted-foreground">{selectedPayment.paymentReference}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setSelectedPayment(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex gap-3 text-xs text-amber-900 dark:text-amber-200">
                <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <p className="font-semibold">Bank Statement Cross-Check Required</p>
                  <p className="mt-0.5 leading-relaxed">
                    Confirm that UTR <span className="font-mono font-bold">{selectedPayment.transactionReference}</span> for{' '}
                    <span className="font-bold">{formatCurrency(selectedPayment.amount)}</span> is actually credited in your bank/UPI statement before approving.
                  </p>
                </div>
              </div>

              {/* Quick Navigation Actions */}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={subModalLoading}
                  onClick={() => handleViewInvoice(selectedPayment.invoiceId?._id || selectedPayment.invoiceId)}
                >
                  <FileText className="h-3.5 w-3.5 mr-1.5" /> View Invoice
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={subModalLoading}
                  onClick={() => handleViewStudentHistory(selectedPayment.studentId?._id || selectedPayment.studentId)}
                >
                  <History className="h-3.5 w-3.5 mr-1.5" /> View Student Fee History
                </Button>
              </div>

              {/* Complete Invoice & Payment Context */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border bg-muted/20 p-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Student</p>
                  <p className="font-semibold">{selectedPayment.studentId?.fullName}</p>
                  <p className="text-xs text-muted-foreground font-mono">{selectedPayment.studentId?.studentId}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Class / Section</p>
                  <p className="font-medium text-xs">{selectedPayment.studentId?.course}</p>
                  <p className="text-xs text-muted-foreground">
                    {[selectedPayment.studentId?.year ? `Yr ${selectedPayment.studentId.year}` : '', selectedPayment.studentId?.section ? `Sec ${selectedPayment.studentId.section}` : '']
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Invoice #</p>
                  <p className="font-mono font-semibold">{selectedPayment.invoiceId?.invoiceNumber}</p>
                  <p className="text-xs text-muted-foreground">{selectedPayment.invoiceId?.academicYear}</p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Invoice Net Amount</p>
                  <p className="font-mono font-medium">
                    {formatCurrency(
                      Math.max(
                        0,
                        (selectedPayment.invoiceId?.totalAmount || 0) -
                          (selectedPayment.invoiceId?.discountAmount || 0) +
                          (selectedPayment.invoiceId?.lateFeeAmount || 0)
                      )
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Previously Paid</p>
                  <p className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(selectedPayment.invoiceId?.paidAmount || 0)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Outstanding Balance</p>
                  <p className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                    {formatCurrency(selectedPayment.invoiceId?.balanceAmount || 0)}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Submitted Amount</p>
                  <p className="text-lg font-bold font-mono text-primary">{formatCurrency(selectedPayment.amount)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">UTR Reference</p>
                  <p className="font-mono font-bold select-all">{selectedPayment.transactionReference}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Paid / Submitted</p>
                  <p className="text-xs font-medium">{formatDate(selectedPayment.paymentDate)}</p>
                  <p className="text-[11px] text-muted-foreground">{formatDateTime(selectedPayment.createdAt)}</p>
                </div>
              </div>

              {selectedPayment.clarificationMessage && (
                <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-3 text-xs space-y-1">
                  <p className="font-semibold text-orange-800 dark:text-orange-300">Previous Clarification Request</p>
                  <p>{selectedPayment.clarificationMessage}</p>
                  {selectedPayment.clarificationResponseNote && (
                    <p className="text-foreground"><strong>Parent Response:</strong> {selectedPayment.clarificationResponseNote}</p>
                  )}
                </div>
              )}

              {selectedPayment.remarks && (
                <div className="rounded-xl border p-3 text-sm">
                  <p className="text-xs font-semibold text-muted-foreground mb-1">Parent/Student Remarks</p>
                  <p>{selectedPayment.remarks}</p>
                </div>
              )}

              {/* Evidence Screenshot */}
              <div className="space-y-2">
                <p className="text-sm font-semibold">Payment Evidence Screenshot</p>
                {selectedPayment.evidenceId || selectedPayment.paymentScreenshotUrl ? (
                  <div className="rounded-xl border bg-muted/20 p-3 flex justify-center">
                    <ProtectedEvidenceImage
                      paymentId={selectedPayment._id}
                      alt={`UPI screenshot for ${selectedPayment.transactionReference}`}
                      className="max-h-72 rounded-lg object-contain"
                    />
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed p-5 text-center text-xs text-muted-foreground">
                    No screenshot uploaded with this submission.
                  </div>
                )}
              </div>

              {/* Submission History & Previous Student Payments */}
              {Array.isArray(selectedPayment.submissionHistory) && selectedPayment.submissionHistory.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Submission Audit Timeline</p>
                  <div className="rounded-xl border divide-y text-xs">
                    {selectedPayment.submissionHistory.map((h, i) => (
                      <div key={i} className="p-2.5 flex justify-between gap-2">
                        <div>
                          <span className="font-semibold">{h.action}</span> · UTR <span className="font-mono">{h.transactionReference}</span> · {formatCurrency(h.amount)}
                          {h.note && <p className="text-muted-foreground mt-0.5">{h.note}</p>}
                        </div>
                        <span className="text-muted-foreground shrink-0">{formatDateTime(h.timestamp)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {Array.isArray(selectedPayment.studentPaymentHistory) && selectedPayment.studentPaymentHistory.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Student&apos;s Previous Payment History</p>
                  <div className="rounded-xl border divide-y text-xs">
                    {selectedPayment.studentPaymentHistory.map((h) => (
                      <div key={h._id} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold">{h.paymentReference}</span> · UTR <span className="font-mono">{h.transactionReference}</span>
                          <div className="text-muted-foreground">{formatDate(h.paymentDate)}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold">{formatCurrency(h.amount)}</span>
                          <FeeStatusBadge status={h.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Admin Action Inputs */}
              <div className="space-y-4 pt-2 border-t">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Verification Notes (Optional for Approval)</label>
                  <Input
                    value={verificationNotes}
                    onChange={(e) => setVerificationNotes(e.target.value)}
                    placeholder="e.g. Verified in SBI bank statement"
                  />
                </div>

                {selectedPayment.status === 'Pending Verification' && (
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Clarification Request Message (If asking parent to fix/clarify)</label>
                    <textarea
                      rows={2}
                      value={clarificationMsg}
                      onChange={(e) => setClarificationMsg(e.target.value)}
                      placeholder="e.g. Screenshot is cropped / UTR appears 11 digits instead of 12. Please recheck and resubmit."
                      className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Rejection Reason (Required if rejecting)</label>
                  <textarea
                    rows={2}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="e.g. UTR not found in school bank statement / invalid transaction"
                    className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 border-t bg-muted/20 flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setSelectedPayment(null)}>
                Close
              </Button>
              {selectedPayment.status === 'Pending Verification' && (
                <Button
                  variant="outline"
                  className="border-orange-500/40 text-orange-700 dark:text-orange-300 hover:bg-orange-500/10"
                  onClick={() => requestAction('clarify')}
                  disabled={processing}
                >
                  <MessageSquareWarning className="h-4 w-4 mr-1.5" /> Request Clarification
                </Button>
              )}
              <Button variant="destructive" onClick={() => requestAction('reject')} disabled={processing}>
                <XCircle className="h-4 w-4 mr-1.5" /> Reject
              </Button>
              {selectedPayment.status === 'Pending Verification' && (
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => requestAction('approve')}
                  disabled={processing}
                >
                  <CheckCircle2 className="h-4 w-4 mr-1.5" /> Approve &amp; Receipt
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal: View Invoice */}
      {invoiceModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card p-5 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b pb-3">
              <h4 className="font-bold">Invoice {invoiceModal.invoice?.invoiceNumber}</h4>
              <Button variant="ghost" size="icon" onClick={() => setInvoiceModal(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span>Title</span><span className="font-medium">{invoiceModal.invoice?.title}</span></div>
              <div className="flex justify-between"><span>Gross Total</span><span className="font-mono">{formatCurrency(invoiceModal.invoice?.totalAmount)}</span></div>
              <div className="flex justify-between"><span>Discounts</span><span className="font-mono">- {formatCurrency(invoiceModal.invoice?.discountAmount)}</span></div>
              <div className="flex justify-between"><span>Late Fee</span><span className="font-mono">+ {formatCurrency(invoiceModal.invoice?.lateFeeAmount)}</span></div>
              <div className="flex justify-between"><span>Approved Paid</span><span className="font-mono text-emerald-600">{formatCurrency(invoiceModal.invoice?.paidAmount)}</span></div>
              <div className="flex justify-between font-bold border-t pt-2"><span>Balance Due</span><span className="font-mono text-primary">{formatCurrency(invoiceModal.invoice?.balanceAmount)}</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal: Student Fee History */}
      {historyModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl border bg-card p-5 space-y-4 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h4 className="font-bold">{historyModal.student?.fullName} — Fee History</h4>
                <p className="text-xs font-mono text-muted-foreground">{historyModal.student?.studentId}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setHistoryModal(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border p-2.5">
                <span className="text-muted-foreground block">Total Payable</span>
                <span className="font-mono font-bold text-sm">{formatCurrency(historyModal.summary?.totalPayable)}</span>
              </div>
              <div className="rounded-lg border p-2.5">
                <span className="text-muted-foreground block">Total Paid</span>
                <span className="font-mono font-bold text-sm text-emerald-600">{formatCurrency(historyModal.summary?.totalPaid)}</span>
              </div>
              <div className="rounded-lg border p-2.5">
                <span className="text-muted-foreground block">Outstanding</span>
                <span className="font-mono font-bold text-sm text-rose-600">{formatCurrency(historyModal.summary?.outstandingBalance)}</span>
              </div>
            </div>
            <div className="overflow-y-auto space-y-2 text-xs">
              {(historyModal.payments || []).map((hp) => (
                <div key={hp._id} className="rounded-lg border p-2.5 flex justify-between items-center">
                  <div>
                    <span className="font-mono font-semibold">{hp.paymentReference}</span> · {hp.invoiceId?.invoiceNumber} · UTR {hp.transactionReference}
                    <div className="text-muted-foreground">{formatDate(hp.paymentDate)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{formatCurrency(hp.amount)}</span>
                    <FeeStatusBadge status={hp.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title={
          actionMode === 'approve'
            ? 'Confirm Payment Approval'
            : actionMode === 'clarify'
              ? 'Send Clarification Request'
              : 'Confirm Payment Rejection'
        }
        message={
          actionMode === 'approve'
            ? `Approve ${formatCurrency(selectedPayment?.amount)} (UTR: ${selectedPayment?.transactionReference}) for ${selectedPayment?.studentId?.fullName}? This updates the invoice balance and generates an official receipt.`
            : actionMode === 'clarify'
              ? `Ask parent/student to clarify submission ${selectedPayment?.paymentReference}? Status will change to "Needs Clarification".`
              : `Reject submission ${selectedPayment?.paymentReference} with reason: "${rejectionReason}"? The invoice balance will NOT change.`
        }
        confirmLabel={
          actionMode === 'approve' ? 'Approve Payment' : actionMode === 'clarify' ? 'Send Request' : 'Reject Payment'
        }
        confirmVariant={actionMode === 'reject' ? 'destructive' : 'default'}
        loading={processing}
        onConfirm={executeAction}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};

export default PendingVerificationTab;

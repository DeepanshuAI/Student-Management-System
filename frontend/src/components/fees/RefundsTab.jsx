import { useState, useEffect } from 'react';
import { feesApi } from '../../api/studentApi';
import ConfirmDialog from '../ConfirmDialog';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatCurrency, formatDate, FeeStatusBadge } from './FeeShared';
import { Plus, CheckCircle2, XCircle, RotateCcw, Loader2, X } from 'lucide-react';

const RefundsTab = ({ onDataChanged, addToast }) => {
  const [refunds, setRefunds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [approvedPayments, setApprovedPayments] = useState([]);
  const [form, setForm] = useState({
    paymentId: '',
    refundAmount: '',
    refundMethod: 'UPI',
    reason: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  // Lifecycle modals
  const [confirmApprove, setConfirmApprove] = useState(null);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [completeModal, setCompleteModal] = useState(null);
  const [completeForm, setCompleteForm] = useState({
    refundTransactionRef: '',
    refundDate: new Date().toISOString().split('T')[0],
    notes: '',
  });

  useEffect(() => {
    fetchRefunds();
  }, [statusFilter]);

  const fetchRefunds = async () => {
    setLoading(true);
    try {
      const res = await feesApi.getRefunds(statusFilter !== 'all' ? { status: statusFilter } : {});
      setRefunds(res.data.refunds || []);
    } catch {
      addToast('Failed to load refund records', 'error');
    } finally {
      setLoading(false);
    }
  };

  const openCreateModal = async () => {
    setForm({ paymentId: '', refundAmount: '', refundMethod: 'UPI', reason: '', notes: '' });
    setCreateOpen(true);
    try {
      const res = await feesApi.getAllPayments({ status: 'Approved', limit: 100 });
      setApprovedPayments((res.data.payments || []).filter((p) => (p.amount - (p.refundedAmount || 0)) > 0));
    } catch {
      addToast('Failed to load approved payments', 'error');
    }
  };

  const selectedPayment = approvedPayments.find((p) => p._id === form.paymentId);
  const maxRefundable = selectedPayment ? Math.max(0, selectedPayment.amount - (selectedPayment.refundedAmount || 0)) : 0;

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await feesApi.createRefund({
        ...form,
        refundAmount: Number(form.refundAmount),
      });
      addToast(res.data?.message || 'Refund request created', 'success');
      setCreateOpen(false);
      fetchRefunds();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to initiate refund', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async () => {
    if (!confirmApprove) return;
    setSubmitting(true);
    try {
      const res = await feesApi.approveRefund(confirmApprove._id);
      addToast(res.data?.message || 'Refund approved', 'success');
      setConfirmApprove(null);
      fetchRefunds();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to approve refund', 'error');
      setConfirmApprove(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async (e) => {
    e.preventDefault();
    if (rejectionReason.trim().length < 3) return addToast('Enter rejection reason', 'error');
    setSubmitting(true);
    try {
      await feesApi.rejectRefund(rejectModal._id, { rejectionReason: rejectionReason.trim() });
      addToast('Refund request rejected', 'info');
      setRejectModal(null);
      setRejectionReason('');
      fetchRefunds();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to reject refund', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleComplete = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await feesApi.completeRefund(completeModal._id, completeForm);
      addToast(res.data?.message || 'Refund marked completed', 'success');
      setCompleteModal(null);
      fetchRefunds();
      onDataChanged?.();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to complete refund', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-xl font-display font-bold">Refunds &amp; Fee Reversals</h3>
          <p className="text-sm text-muted-foreground">
            Manage manual refunds against approved payments. Only completed refunds reduce net collected revenue.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-xl border border-input bg-card px-3 text-sm"
          >
            {['all', 'Requested', 'Approved', 'Completed', 'Rejected'].map((s) => (
              <option key={s} value={s}>{s === 'all' ? 'All Refund Statuses' : s}</option>
            ))}
          </select>
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4 mr-1.5" /> Initiate Refund
          </Button>
        </div>
      </div>

      <Card className="glass-card border-border/60 overflow-hidden">
        {loading ? (
          <div className="p-14 flex items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading refunds...
          </div>
        ) : refunds.length === 0 ? (
          <div className="p-14 text-center space-y-2">
            <RotateCcw className="h-9 w-9 mx-auto text-muted-foreground/60" />
            <p className="font-semibold">No refund records found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                <tr>
                  <th className="px-4 py-3">Refund Ref</th>
                  <th className="px-4 py-3">Student &amp; Invoice</th>
                  <th className="px-4 py-3">Original Payment</th>
                  <th className="px-4 py-3 text-right">Refund Amount</th>
                  <th className="px-4 py-3">Reason &amp; Refund UTR</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {refunds.map((r) => (
                  <tr key={r._id} className="hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold">{r.refundReference}</div>
                      <div className="text-[11px] text-muted-foreground">{formatDate(r.createdAt)}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold">{r.studentId?.fullName}</div>
                      <div className="text-muted-foreground">{r.studentId?.studentId} · {r.invoiceId?.invoiceNumber}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-mono">{r.paymentId?.paymentReference}</div>
                      <div className="text-muted-foreground">Paid: {formatCurrency(r.originalAmount)}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                      {formatCurrency(r.refundAmount)}
                    </td>
                    <td className="px-4 py-3 text-xs max-w-xs">
                      <div>{r.reason}</div>
                      {r.refundTransactionRef && (
                        <div className="font-mono text-emerald-600 mt-0.5">
                          Refund UTR: {r.refundTransactionRef} ({formatDate(r.refundDate)})
                        </div>
                      )}
                      {r.rejectionReason && (
                        <div className="text-destructive mt-0.5">Rejected: {r.rejectionReason}</div>
                      )}
                    </td>
                    <td className="px-4 py-3"><FeeStatusBadge status={r.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1">
                        {r.status === 'Requested' && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setConfirmApprove(r)}>
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" /> Approve
                            </Button>
                            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setRejectModal(r); setRejectionReason(''); }}>
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                        {r.status === 'Approved' && (
                          <>
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              onClick={() => {
                                setCompleteModal(r);
                                setCompleteForm({ refundTransactionRef: '', refundDate: new Date().toISOString().split('T')[0], notes: '' });
                              }}
                            >
                              Complete Payout
                            </Button>
                            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setRejectModal(r); setRejectionReason(''); }}>
                              <XCircle className="h-3.5 w-3.5" />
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
      </Card>

      {/* Create Refund Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <h4 className="font-bold">Initiate Refund Request</h4>
              <Button variant="ghost" size="icon" onClick={() => setCreateOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Approved Payment *</label>
                <select
                  value={form.paymentId}
                  onChange={(e) => setForm({ ...form, paymentId: e.target.value })}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                >
                  <option value="">Select approved payment...</option>
                  {approvedPayments.map((p) => {
                    const rem = Math.max(0, p.amount - (p.refundedAmount || 0));
                    return (
                      <option key={p._id} value={p._id}>
                        {p.paymentReference} · {p.studentId?.fullName} · Refundable: {formatCurrency(rem)}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Refund Amount (₹) *</label>
                  <Input
                    type="number"
                    min="1"
                    max={maxRefundable || undefined}
                    step="0.01"
                    value={form.refundAmount}
                    onChange={(e) => setForm({ ...form, refundAmount: e.target.value })}
                    required
                  />
                  {selectedPayment && (
                    <span className="text-[11px] text-muted-foreground">Max refundable: {formatCurrency(maxRefundable)}</span>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Payout Method</label>
                  <select
                    value={form.refundMethod}
                    onChange={(e) => setForm({ ...form, refundMethod: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    <option value="UPI">UPI Transfer</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Original Mode">Original Mode</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Refund Reason *</label>
                <Input
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="e.g. Duplicate payment / Admission cancellation"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>Submit Request</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Refund Modal */}
      {completeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 space-y-4 shadow-2xl">
            <h4 className="font-bold">Confirm Manual Refund Payout ({completeModal.refundReference})</h4>
            <p className="text-xs text-muted-foreground">
              Enter the actual UPI/bank reference from transferring {formatCurrency(completeModal.refundAmount)} externally. Completing updates net collections and invoice balance.
            </p>
            <form onSubmit={handleComplete} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Refund Bank/UPI Transaction Reference *</label>
                <Input
                  value={completeForm.refundTransactionRef}
                  onChange={(e) => setCompleteForm({ ...completeForm, refundTransactionRef: e.target.value.toUpperCase() })}
                  placeholder="e.g. REFUTR98765432"
                  className="font-mono uppercase"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Refund Transfer Date *</label>
                <Input
                  type="date"
                  value={completeForm.refundDate}
                  onChange={(e) => setCompleteForm({ ...completeForm, refundDate: e.target.value })}
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setCompleteModal(null)}>Cancel</Button>
                <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white" disabled={submitting}>
                  Confirm &amp; Complete Refund
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Refund Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 space-y-4 shadow-2xl">
            <h4 className="font-bold">Reject Refund {rejectModal.refundReference}</h4>
            <form onSubmit={handleReject} className="space-y-3">
              <textarea
                rows={3}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Reason for rejecting this refund request..."
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                required
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setRejectModal(null)}>Cancel</Button>
                <Button type="submit" variant="destructive" disabled={submitting}>Reject Refund</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmApprove}
        title="Approve Refund Request"
        message={`Approve refund ${confirmApprove?.refundReference} of ${formatCurrency(confirmApprove?.refundAmount)}? Actual money transfer happens externally before marking it Completed.`}
        confirmLabel="Approve Refund"
        confirmVariant="default"
        loading={submitting}
        onConfirm={handleApprove}
        onCancel={() => setConfirmApprove(null)}
      />
    </div>
  );
};

export default RefundsTab;

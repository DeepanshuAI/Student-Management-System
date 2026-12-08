import { useState, useEffect } from 'react';
import { feesApi } from '../../api/studentApi';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  FeeStatusBadge,
  downloadBlobFile,
  ProtectedEvidenceImage,
} from './FeeShared';
import { Search, Download, Eye, FileDown, Loader2, X, CreditCard } from 'lucide-react';

const PAYMENT_STATUSES = [
  'all',
  'Pending Verification',
  'Needs Clarification',
  'Approved',
  'Rejected',
  'Gateway Created',
  'Gateway Authorized',
  'Failed',
  'Cancelled',
];

const PAYMENT_SOURCES = [
  { value: 'all', label: 'All Channels' },
  { value: 'razorpay', label: 'Razorpay Gateway' },
  { value: 'manual_upi', label: 'Manual School UPI' },
];

const PaymentsHistoryTab = ({ addToast }) => {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [paymentSource, setPaymentSource] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [detailPayment, setDetailPayment] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    fetchPayments();
  }, [debouncedSearch, status, paymentSource, startDate, endDate, page]);

  const fetchPayments = async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20 };
      if (debouncedSearch) params.search = debouncedSearch;
      if (status !== 'all') params.status = status;
      if (paymentSource !== 'all') params.paymentSource = paymentSource;
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      const res = await feesApi.getAllPayments(params);
      setPayments(res.data.payments || []);
      setTotal(res.data.total || 0);
      setTotalPages(res.data.totalPages || 1);
    } catch {
      addToast('Failed to load payment records', 'error');
    } finally {
      setLoading(false);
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

  const handleExportCsv = async () => {
    try {
      const res = await feesApi.exportPaymentsCsv({ status, paymentSource, startDate, endDate });
      downloadBlobFile(res.data, `fee-payments-${new Date().toISOString().split('T')[0]}.csv`);
      addToast('Payment history exported to CSV', 'success');
    } catch {
      addToast('Failed to export payment history', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-xl font-display font-bold">Payment Records &amp; Audit History</h3>
          <p className="text-sm text-muted-foreground">
            Unified ledger of Razorpay gateway &amp; Manual UPI submissions ({total} record{total === 1 ? '' : 's'}). Failed or pending gateway orders never inflate revenue.
          </p>
        </div>
        <Button variant="outline" onClick={handleExportCsv}>
          <Download className="h-4 w-4 mr-2" /> Export CSV
        </Button>
      </div>

      {/* Filters */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3 p-4 glass-card rounded-2xl">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search student, invoice #, UTR, order_id, pay_id..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-9"
          />
        </div>
        <select
          value={paymentSource}
          onChange={(e) => { setPaymentSource(e.target.value); setPage(1); }}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          {PAYMENT_SOURCES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="h-10 rounded-md border border-input bg-card px-3 text-sm"
        >
          {PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>{s === 'all' ? 'All Statuses' : s}</option>
          ))}
        </select>
        <Input
          type="date"
          value={startDate}
          onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
          title="From Payment Date"
        />
        <Input
          type="date"
          value={endDate}
          onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
          title="To Payment Date"
        />
      </div>

      <Card className="glass-card border-border/60 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading transactions...
          </div>
        ) : payments.length === 0 ? (
          <div className="p-14 text-center space-y-2">
            <CreditCard className="h-9 w-9 mx-auto text-muted-foreground/60" />
            <p className="font-semibold">No payment transactions found</p>
            <p className="text-sm text-muted-foreground">Adjust your search or date filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                <tr>
                  <th className="px-4 py-3 font-semibold">Payment Ref / Receipt</th>
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Invoice #</th>
                  <th className="px-4 py-3 font-semibold">Channel / Gateway Refs</th>
                  <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  <th className="px-4 py-3 font-semibold">Payment Date</th>
                  <th className="px-4 py-3 font-semibold">Status &amp; Settlement</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {payments.map((p) => {
                  const isRp = p.paymentSource === 'razorpay';
                  return (
                  <tr key={p._id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold">{p.paymentReference}</div>
                      {p.receiptNumber && (
                        <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">{p.receiptNumber}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{p.studentId?.fullName || 'N/A'}</div>
                      <div className="text-xs text-muted-foreground">{p.studentId?.studentId}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{p.invoiceId?.invoiceNumber || '—'}</td>
                    <td className="px-4 py-3 text-xs space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${isRp ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'bg-secondary text-secondary-foreground'}`}>
                          {isRp ? `Razorpay (${(p.gatewayMethod || p.paymentMethod || 'Online').toUpperCase()})` : 'Manual UPI QR'}
                        </span>
                        {isRp && p.gatewayMode === 'test' && (
                          <span className="px-1 py-0.5 rounded text-[10px] font-mono bg-amber-500/15 text-amber-700">TEST</span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] font-semibold">
                        {p.gatewayPaymentId || p.transactionReference || p.gatewayOrderId || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{formatCurrency(p.amount)}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">{formatDate(p.paymentDate)}</td>
                    <td className="px-4 py-3 space-y-1">
                      <FeeStatusBadge status={p.status} />
                      {isRp && p.status === 'Approved' && (
                        <div className="text-[10px] text-muted-foreground">{p.settlementStatus || 'Captured Pending Settlement'}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDetailPayment(p)} title="View Details">
                          <Eye className="h-4 w-4" />
                        </Button>
                        {p.status === 'Approved' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => handleDownloadReceipt(p)}
                          >
                            <FileDown className="h-3.5 w-3.5 mr-1" /> Receipt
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

      {/* Transaction Detail Modal */}
      {detailPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h3 className="text-lg font-display font-bold">Payment Details</h3>
                <p className="text-xs font-mono text-muted-foreground">{detailPayment.paymentReference}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setDetailPayment(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/20 p-4">
                <div>
                  <span className="text-xs text-muted-foreground block">Student</span>
                  <span className="font-semibold">{detailPayment.studentId?.fullName}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Status</span>
                  <FeeStatusBadge status={detailPayment.status} />
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Amount</span>
                  <span className="font-mono font-bold text-primary">{formatCurrency(detailPayment.amount)}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">UTR Reference</span>
                  <span className="font-mono font-semibold">{detailPayment.transactionReference}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Payment Date</span>
                  <span>{formatDate(detailPayment.paymentDate)}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Verified By / Method</span>
                  <span>
                    {detailPayment.paymentSource === 'razorpay'
                      ? `Razorpay Auto (${detailPayment.webhookVerified ? 'Webhook + ' : ''}${detailPayment.gatewaySignatureVerified ? 'HMAC Verified' : 'Gateway'})`
                      : detailPayment.verifiedBy?.name || 'Pending'}
                  </span>
                </div>
                {detailPayment.paymentSource === 'razorpay' && (
                  <>
                    <div>
                      <span className="text-xs text-muted-foreground block">Gateway Order ID</span>
                      <span className="font-mono text-xs">{detailPayment.gatewayOrderId || '—'}</span>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground block">Gateway Payment ID</span>
                      <span className="font-mono text-xs">{detailPayment.gatewayPaymentId || '—'}</span>
                    </div>
                  </>
                )}
              </div>

              {detailPayment.failureDescription && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive text-xs">
                  <strong>Gateway Failure ({detailPayment.failureCode || 'ERROR'}):</strong> {detailPayment.failureDescription}
                </div>
              )}

              {detailPayment.verificationDate && (
                <p className="text-xs text-muted-foreground">
                  Verified on {formatDateTime(detailPayment.verificationDate)}
                  {detailPayment.verificationNotes ? ` · "${detailPayment.verificationNotes}"` : ''}
                </p>
              )}

              {detailPayment.rejectionReason && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive text-xs">
                  <strong>Rejection Reason:</strong> {detailPayment.rejectionReason}
                </div>
              )}

              {(detailPayment.evidenceId || detailPayment.paymentScreenshotUrl) && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground">Supporting Evidence Screenshot</p>
                  <div className="rounded-xl border p-2 flex justify-center bg-muted/20">
                    <ProtectedEvidenceImage
                      paymentId={detailPayment._id}
                      alt="Payment screenshot"
                      className="max-h-56 rounded object-contain"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button variant="outline" onClick={() => setDetailPayment(null)}>Close</Button>
                {detailPayment.status === 'Approved' && (
                  <Button onClick={() => handleDownloadReceipt(detailPayment)}>
                    <FileDown className="h-4 w-4 mr-1.5" /> Download Receipt PDF
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentsHistoryTab;

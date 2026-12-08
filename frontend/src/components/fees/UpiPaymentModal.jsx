import { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { feesApi } from '../../api/studentApi';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { formatCurrency, ProtectedEvidenceImage } from './FeeShared';
import {
  X,
  Copy,
  Check,
  QrCode,
  ShieldAlert,
  Upload,
  Loader2,
  ExternalLink,
  CheckCircle2,
  Smartphone,
  MessageSquareWarning,
} from 'lucide-react';

const UpiPaymentModal = ({ invoice, clarifyPayment = null, onClose, onSubmitted, addToast }) => {
  const isClarifying = Boolean(clarifyPayment);
  const [amount, setAmount] = useState(
    String(clarifyPayment ? clarifyPayment.amount : invoice.balanceAmount || '')
  );
  const [paymentInfo, setPaymentInfo] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [copied, setCopied] = useState(false);

  // Submission / Clarification fields
  const [utr, setUtr] = useState(clarifyPayment?.transactionReference || '');
  const [paymentDate, setPaymentDate] = useState(
    clarifyPayment?.paymentDate
      ? new Date(clarifyPayment.paymentDate).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0]
  );
  const [screenshot, setScreenshot] = useState(null);
  const [remarks, setRemarks] = useState(clarifyPayment?.remarks || '');
  const [clarificationNote, setClarificationNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    loadPaymentInfo(clarifyPayment ? clarifyPayment.amount : invoice.balanceAmount);
  }, [invoice._id]);

  useEffect(() => {
    if (!paymentInfo || paymentInfo.qrMode !== 'dynamic' || !paymentInfo.upiId || !paymentInfo.payeeName) {
      return;
    }
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > invoice.balanceAmount) {
      setQrDataUrl(null);
      return;
    }
    const uri = `upi://pay?pa=${encodeURIComponent(paymentInfo.upiId)}&pn=${encodeURIComponent(paymentInfo.payeeName)}&am=${numAmt.toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoice.invoiceNumber)}`;
    QRCode.toDataURL(uri, { width: 280, margin: 2, errorCorrectionLevel: 'M' })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(paymentInfo.dynamicQrDataUrl || null));
  }, [amount, paymentInfo, invoice.invoiceNumber, invoice.balanceAmount]);

  const loadPaymentInfo = async (initialAmount) => {
    setLoadingInfo(true);
    try {
      const res = await feesApi.getInvoicePaymentInfo(invoice._id, initialAmount);
      const info = res.data.paymentInfo;
      setPaymentInfo(info);
      setQrDataUrl(info?.dynamicQrDataUrl || null);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load payment details', 'error');
      onClose();
    } finally {
      setLoadingInfo(false);
    }
  };

  const handleCopyUpi = async () => {
    if (!paymentInfo?.upiId) return;
    try {
      await navigator.clipboard.writeText(paymentInfo.upiId);
      setCopied(true);
      addToast('UPI ID copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      addToast('Unable to copy automatically — please copy the UPI ID manually', 'info');
    }
  };

  const currentUpiUri = (() => {
    const numAmt = Number(amount);
    if (!paymentInfo?.upiId || !paymentInfo?.payeeName || !Number.isFinite(numAmt) || numAmt <= 0) return null;
    return `upi://pay?pa=${encodeURIComponent(paymentInfo.upiId)}&pn=${encodeURIComponent(paymentInfo.payeeName)}&am=${numAmt.toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoice.invoiceNumber)}`;
  })();

  const handleSubmit = async (e) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt < 1 || numAmt > invoice.balanceAmount) {
      return addToast(`Enter an amount between ₹1 and ${formatCurrency(invoice.balanceAmount)}`, 'error');
    }
    const cleanUtr = utr.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{8,35}$/.test(cleanUtr)) {
      return addToast('Enter a valid 8–35 character UPI UTR / Transaction Reference', 'error');
    }
    if (!paymentDate) {
      return addToast('Select the date you made the UPI payment', 'error');
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      if (!isClarifying) formData.append('invoiceId', invoice._id);
      formData.append('amount', String(numAmt));
      formData.append('transactionReference', cleanUtr);
      formData.append('paymentDate', paymentDate);
      if (remarks.trim()) formData.append('remarks', remarks.trim());
      if (isClarifying && clarificationNote.trim()) {
        formData.append('clarificationResponseNote', clarificationNote.trim());
      }
      if (screenshot) formData.append('screenshot', screenshot);

      const res = isClarifying
        ? await feesApi.submitClarification(clarifyPayment._id, formData)
        : await feesApi.submitPayment(formData);

      addToast(res.data?.message || 'Payment submitted for verification', 'success');
      onSubmitted();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to submit payment details', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl border bg-card text-card-foreground shadow-2xl my-4 max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h3 className="text-lg font-display font-bold">
              {isClarifying
                ? `Respond to Clarification — ${clarifyPayment.paymentReference}`
                : 'Pay Fee via School UPI QR'}
            </h3>
            <p className="text-xs text-muted-foreground">
              Invoice <span className="font-mono font-semibold text-foreground">{invoice.invoiceNumber}</span> · {invoice.title}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {loadingInfo ? (
          <div className="p-16 flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <span className="text-sm">Loading payment options...</span>
          </div>
        ) : (
          <div className="overflow-y-auto p-5 space-y-5">
            {isClarifying && clarifyPayment.clarificationMessage && (
              <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-3.5 flex gap-3 text-xs text-orange-900 dark:text-orange-200">
                <MessageSquareWarning className="h-5 w-5 shrink-0 mt-0.5 text-orange-600" />
                <div>
                  <p className="font-semibold text-sm">Administrator Clarification Request</p>
                  <p className="mt-0.5 leading-relaxed">{clarifyPayment.clarificationMessage}</p>
                </div>
              </div>
            )}

            {/* Important Verification Notice */}
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex gap-3 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-semibold text-sm">Manual Verification Notice</p>
                <p className="leading-relaxed">
                  {paymentInfo?.verificationNotice}
                </p>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              {/* Left: QR Code & Manual UPI Details */}
              <div className="space-y-4 rounded-2xl border bg-muted/20 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <QrCode className="h-4 w-4 text-primary" /> Step 1: Scan or Copy UPI ID
                  </span>
                  <span className="text-sm font-bold text-primary">
                    Pay {formatCurrency(Number(amount) || 0)}
                  </span>
                </div>

                {!paymentInfo?.isPaymentConfigured ? (
                  <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                    The school administrator has not configured UPI payment details yet. Please contact the school office.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col items-center justify-center rounded-xl bg-white p-4 border shadow-sm">
                      {paymentInfo.qrMode === 'uploaded' && paymentInfo.uploadedQrUrl ? (
                        <ProtectedEvidenceImage
                          type="school_qr"
                          alt="School Official UPI QR Code"
                          className="h-60 w-auto max-w-full object-contain rounded-lg"
                        />
                      ) : qrDataUrl ? (
                        <img src={qrDataUrl} alt="Invoice UPI QR Code" className="h-52 w-52 object-contain" />
                      ) : (
                        <div className="h-52 w-52 flex items-center justify-center text-xs text-slate-500 text-center px-4">
                          Enter a valid amount to generate QR code
                        </div>
                      )}
                      <p className="mt-2 text-xs font-semibold text-slate-800">{paymentInfo.payeeName || paymentInfo.schoolName}</p>
                      <p className="text-[11px] text-slate-500">GPay · PhonePe · Paytm · BHIM · Any UPI App</p>
                    </div>

                    {paymentInfo.upiId && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 rounded-xl border bg-background px-3 py-2">
                          <div className="min-w-0">
                            <span className="text-[11px] text-muted-foreground block">School UPI ID (VPA)</span>
                            <span className="font-mono text-sm font-semibold truncate block">{paymentInfo.upiId}</span>
                          </div>
                          <Button type="button" variant="outline" size="sm" onClick={handleCopyUpi}>
                            {copied ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                            {copied ? 'Copied' : 'Copy'}
                          </Button>
                        </div>

                        {currentUpiUri && (
                          <a href={currentUpiUri} className="block">
                            <Button type="button" variant="secondary" className="w-full text-xs">
                              <Smartphone className="h-3.5 w-3.5 mr-1.5" /> Open in Mobile UPI App
                              <ExternalLink className="h-3 w-3 ml-1.5" />
                            </Button>
                          </a>
                        )}
                      </div>
                    )}
                  </>
                )}

                {paymentInfo?.paymentInstructions && (
                  <div className="text-xs text-muted-foreground whitespace-pre-line border-t pt-3 leading-relaxed">
                    <p className="font-semibold text-foreground mb-1">Instructions</p>
                    {paymentInfo.paymentInstructions}
                  </div>
                )}
              </div>

              {/* Right: Submit / Clarify Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  {isClarifying ? 'Step 2: Update Proof & Resubmit' : 'Step 2: Submit Payment Proof'}
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <label className="font-medium">Amount Paid (₹) *</label>
                    <span className="text-xs text-muted-foreground">
                      Outstanding: {formatCurrency(invoice.balanceAmount)}
                    </span>
                  </div>
                  <Input
                    type="number"
                    min="1"
                    max={invoice.balanceAmount}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                  />
                  <p className="text-[11px] text-muted-foreground">
                    You may pay the full balance or a partial amount up to {formatCurrency(invoice.balanceAmount)}.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">UPI Transaction Reference / UTR Number *</label>
                  <Input
                    value={utr}
                    onChange={(e) => setUtr(e.target.value.toUpperCase())}
                    placeholder="e.g. 432198765432"
                    className="font-mono uppercase"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Payment Date *</label>
                  <Input
                    type="date"
                    max={new Date().toISOString().split('T')[0]}
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">
                    {isClarifying ? 'Upload Updated Screenshot (Optional)' : 'Payment Screenshot (Optional)'}
                  </label>
                  <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 p-4 cursor-pointer hover:bg-muted/40 transition-colors text-center">
                    <Upload className="h-5 w-5 text-primary mb-1" />
                    <span className="text-xs font-medium">
                      {screenshot ? screenshot.name : 'Click to upload screenshot (JPG, PNG, WebP · max 5 MB)'}
                    </span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      className="hidden"
                      onChange={(e) => setScreenshot(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                {isClarifying ? (
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Clarification Response Note *</label>
                    <Input
                      value={clarificationNote}
                      onChange={(e) => setClarificationNote(e.target.value)}
                      placeholder="Explain what was updated (e.g. Uploaded full uncropped screenshot)"
                      required
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Remarks (Optional)</label>
                    <Input
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="e.g. Paid via Google Pay"
                    />
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t">
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                    {isClarifying ? 'Resubmit Clarification' : 'Submit for Verification'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default UpiPaymentModal;

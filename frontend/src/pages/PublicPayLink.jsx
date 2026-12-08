import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { feesApi } from '../api/studentApi';
import { loadRazorpayCheckout } from '../utils/loadRazorpay';
import { formatCurrency, formatDate, FeeStatusBadge, downloadBlobFile } from '../components/fees/FeeShared';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import {
  ShieldCheck,
  CreditCard,
  AlertCircle,
  CheckCircle2,
  Loader2,
  FileDown,
  Clock,
  GraduationCap,
  RefreshCw,
} from 'lucide-react';

const PublicPayLink = () => {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState(null);
  const [payload, setPayload] = useState(null);

  const [amount, setAmount] = useState('');
  const [payerName, setPayerName] = useState('');
  const [payerEmail, setPayerEmail] = useState('');
  const [payerPhone, setPayerPhone] = useState('');

  const [processing, setProcessing] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [receiptResult, setReceiptResult] = useState(null);

  const loadLinkDetails = async () => {
    setLoading(true);
    setErrorState(null);
    try {
      const res = await feesApi.getPublicPayLink(token);
      setPayload(res.data);
      setAmount(String(res.data.invoice?.balanceAmount || ''));
      if (res.data.link?.payerLabel && !payerName) {
        setPayerName(res.data.link.payerLabel);
      }
    } catch (err) {
      setErrorState(err.response?.data?.message || 'Payment link is invalid, expired, or revoked.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) loadLinkDetails();
  }, [token]);

  const handlePayOnline = async (e) => {
    e.preventDefault();
    setPaymentError('');
    if (!payload?.invoice) return;

    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt < 1 || numAmt > payload.invoice.balanceAmount) {
      setPaymentError(`Please enter an amount between ₹1 and ${formatCurrency(payload.invoice.balanceAmount)}`);
      return;
    }

    setProcessing(true);
    try {
      const orderRes = await feesApi.createPublicPayOrder(token, {
        amount: numAmt,
        payerName: payerName.trim(),
        payerEmail: payerEmail.trim(),
        payerPhone: payerPhone.trim(),
      });
      const { order, keyId, mode, prefill } = orderRes.data;

      const RazorpayCtor = await loadRazorpayCheckout();
      const options = {
        key: keyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: payload.schoolName || 'School Fee Payment',
        description: `${payload.invoice.invoiceNumber} — ${payload.invoice.title}`,
        order_id: order.id,
        prefill: {
          name: prefill?.name || payerName || '',
          email: prefill?.email || payerEmail || '',
          contact: prefill?.contact || payerPhone || '',
        },
        notes: {
          invoiceNumber: payload.invoice.invoiceNumber,
          mode,
        },
        theme: { color: '#4C1D95' },
        handler: async (response) => {
          setProcessing(true);
          try {
            const verifyRes = await feesApi.verifyPublicPayOrder(token, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            if (verifyRes.data.pendingCapture) {
              setPaymentError(
                'Payment is authorized and awaiting final bank settlement confirmation. Refresh in a few moments.'
              );
            } else {
              setReceiptResult(verifyRes.data);
              await loadLinkDetails();
            }
          } catch (vErr) {
            setPaymentError(
              vErr.response?.data?.message ||
                'Payment signature verification failed. Please contact the school office if money was debited.'
            );
          } finally {
            setProcessing(false);
          }
        },
        modal: {
          ondismiss: () => {
            setProcessing(false);
            setPaymentError('Checkout was cancelled before payment completed. You can safely retry anytime.');
          },
        },
      };

      const rzp = new RazorpayCtor(options);
      rzp.on('payment.failed', (failResp) => {
        setProcessing(false);
        setPaymentError(
          failResp?.error?.description || 'Payment failed at gateway. Please retry with another method.'
        );
      });
      rzp.open();
    } catch (err) {
      setProcessing(false);
      setPaymentError(err.response?.data?.message || 'Unable to start online checkout.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading verified invoice link...
        </div>
      </div>
    );
  }

  if (errorState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md border-destructive/40">
          <CardContent className="p-8 text-center space-y-4">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
            <h1 className="text-xl font-display font-bold">Payment Link Unavailable</h1>
            <p className="text-sm text-muted-foreground">{errorState}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { schoolName, student, invoice, link, gateway } = payload;
  const isSettled = invoice.status === 'Paid' || invoice.balanceAmount <= 0;

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5 py-10 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-md">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-display font-bold">{schoolName}</h1>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Authorized Third-Party Fee Payment Link
                {gateway?.isTestMode && (
                  <Badge variant="outline" className="ml-1 text-[10px] border-amber-500/40 text-amber-600">
                    TEST MODE
                  </Badge>
                )}
              </p>
            </div>
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> Link valid until {formatDate(link.expiresAt)}
          </div>
        </div>

        {receiptResult?.receipt && (
          <Card className="border-emerald-500/40 bg-emerald-500/5">
            <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-semibold text-emerald-800 dark:text-emerald-300">
                    Payment Confirmed — {receiptResult.receipt.receiptNumber}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Paid {formatCurrency(receiptResult.receipt.amount)} · Gateway ID:{' '}
                    <span className="font-mono font-semibold">{receiptResult.receipt.gatewayPaymentId}</span>
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={async () => {
                  try {
                    const res = await feesApi.downloadPublicPayReceipt(token, receiptResult.receipt.paymentId);
                    downloadBlobFile(res.data, `${receiptResult.receipt.receiptNumber || 'receipt'}.pdf`);
                  } catch {
                    setPaymentError('Unable to download receipt PDF right now.');
                  }
                }}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <FileDown className="h-4 w-4 mr-1.5" /> Download Receipt PDF
              </Button>
            </CardContent>
          </Card>
        )}

        <div className="grid md:grid-cols-5 gap-6">
          <Card className="md:col-span-2 glass-card border-border/60 h-fit">
            <CardHeader className="pb-3 border-b">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-secondary">
                  {invoice.invoiceNumber}
                </span>
                <FeeStatusBadge status={invoice.status} />
              </div>
              <CardTitle className="text-base pt-2">{invoice.title}</CardTitle>
              <CardDescription>
                {student.fullName} {student.admissionNo ? `(${student.admissionNo})` : ''}
                {student.classLabel ? ` · ${student.classLabel}` : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 space-y-4 text-sm">
              <div className="space-y-2">
                {(invoice.feeComponents || []).map((comp, idx) => (
                  <div key={idx} className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{comp.name}</span>
                    <span className="font-mono">{formatCurrency(comp.amount)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Payable</span>
                  <span className="font-mono font-semibold">{formatCurrency(invoice.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-emerald-600">
                  <span>Paid So Far</span>
                  <span className="font-mono font-semibold">{formatCurrency(invoice.paidAmount)}</span>
                </div>
                <div className="flex justify-between text-base font-bold pt-1 border-t">
                  <span>Balance Due</span>
                  <span className="font-mono text-primary">{formatCurrency(invoice.balanceAmount)}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="md:col-span-3 glass-card border-border/60">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-primary" /> Complete Fee Payment
              </CardTitle>
              <CardDescription>
                Pay directly via Razorpay (UPI App, QR, Card, NetBanking, or Wallet). No student account login required.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isSettled ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-2">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">Invoice Paid in Full</p>
                  <p className="text-xs text-muted-foreground">
                    This invoice has zero outstanding balance. No further payment is required.
                  </p>
                </div>
              ) : !gateway?.isReady ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-2 text-sm">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">
                    Online Payment Gateway Unavailable
                  </p>
                  <p className="text-xs text-muted-foreground">
                    The school&apos;s online Razorpay gateway is currently disabled or unconfigured. Please contact the accounts office to pay directly.
                  </p>
                </div>
              ) : (
                <form onSubmit={handlePayOnline} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Amount to Pay (INR)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="1"
                      max={invoice.balanceAmount}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      disabled={!link.allowPartial}
                      className="font-mono text-base font-bold"
                      required
                    />
                    {link.allowPartial ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setAmount(String((invoice.balanceAmount / 2).toFixed(2)))}
                          className="text-xs text-primary hover:underline"
                        >
                          50% ({formatCurrency(invoice.balanceAmount / 2)})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAmount(String(invoice.balanceAmount))}
                          className="text-xs text-primary hover:underline"
                        >
                          Full ({formatCurrency(invoice.balanceAmount)})
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        This payment link requires full settlement of {formatCurrency(invoice.balanceAmount)}.
                      </p>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Payer Name</label>
                      <Input
                        value={payerName}
                        onChange={(e) => setPayerName(e.target.value)}
                        placeholder="Parent / Sponsor Name"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Email (Optional)</label>
                      <Input
                        type="email"
                        value={payerEmail}
                        onChange={(e) => setPayerEmail(e.target.value)}
                        placeholder="receipt@example.com"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium">Phone (Optional — prefilled for UPI)</label>
                    <Input
                      value={payerPhone}
                      onChange={(e) => setPayerPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                    />
                  </div>

                  {paymentError && (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{paymentError}</span>
                    </div>
                  )}

                  <Button type="submit" className="w-full h-11 text-sm font-semibold" disabled={processing}>
                    {processing ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Opening Razorpay Checkout...
                      </>
                    ) : (
                      <>
                        {paymentError ? <RefreshCw className="h-4 w-4 mr-2" /> : <CreditCard className="h-4 w-4 mr-2" />}
                        {paymentError ? 'Retry Online Payment' : `Pay ${formatCurrency(Number(amount) || 0)} Online`}
                      </>
                    )}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default PublicPayLink;

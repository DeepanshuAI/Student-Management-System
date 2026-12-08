import { useState, useEffect } from 'react';
import { feesApi } from '../../api/studentApi';
import { loadRazorpayCheckout } from '../../utils/loadRazorpay';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { FeeStatusBadge, formatCurrency, formatDateTime, downloadBlobFile } from './FeeShared';
import {
  FlaskConical,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Loader2,
  Play,
  FileDown,
  Webhook,
  Copy,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

const PRESET_AMOUNTS = [1, 10, 50, 100, 500, 1000, 5000];

const SCENARIOS = [
  { id: 'standard_checkout', label: 'Standard Test Checkout (Full Lifecycle)' },
  { id: 'partial_flow', label: 'Small / Partial Amount Verification' },
  { id: 'failure_simulation', label: 'Failure & Retry Observation (failure@razorpay)' },
  { id: 'webhook_replay', label: 'Webhook Idempotency & Signature Stress Test' },
  { id: 'custom', label: 'Custom Amount Experiment' },
];

const TestingPlaygroundTab = ({ addToast }) => {
  const [statusData, setStatusData] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);

  const [amount, setAmount] = useState('10');
  const [label, setLabel] = useState('Test Fee Checkout ₹10');
  const [scenarioType, setScenarioType] = useState('standard_checkout');
  const [running, setRunning] = useState(false);
  const [diagLoadingId, setDiagLoadingId] = useState(null);
  const [lastFeedback, setLastFeedback] = useState(null);

  const loadPlayground = async () => {
    setLoading(true);
    try {
      const statusRes = await feesApi.getPlaygroundStatus();
      setStatusData(statusRes.data);
      if (!statusRes.data.blockedInLiveMode) {
        const txRes = await feesApi.getPlaygroundTransactions({ limit: 25 });
        setTransactions(txRes.data.transactions || []);
      }
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to load Testing Playground', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPlayground();
  }, []);

  const handleSelectPreset = (val) => {
    setAmount(String(val));
    setLabel(`Sandbox Gateway Test INR ${val}`);
  };

  const handleCopyText = async (txt) => {
    try {
      await navigator.clipboard.writeText(txt);
      addToast(`Copied "${txt}"`, 'success');
    } catch {
      addToast(`Copy manually: ${txt}`, 'info');
    }
  };

  const handleLaunchCheckout = async (e) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 1 || num > 500000) {
      return addToast('Enter a test amount between ₹1 and ₹5,00,000', 'error');
    }

    setRunning(true);
    setLastFeedback(null);
    try {
      const orderRes = await feesApi.createPlaygroundOrder({
        amount: num,
        label: label.trim() || `Test Payment ₹${num}`,
        scenarioType,
      });
      const { order, keyId } = orderRes.data;
      const RazorpayCtor = await loadRazorpayCheckout();

      const rzp = new RazorpayCtor({
        key: keyId,
        amount: order.amountPaise,
        currency: 'INR',
        name: 'SMS Gateway Testing Playground',
        description: `TEST MODE ONLY — ${label || order.receipt}`,
        order_id: order.id,
        prefill: {
          name: 'Test Payer',
          email: 'sandbox.tester@example.com',
          contact: '9999999999',
        },
        notes: { playground: 'true', scenarioType },
        theme: { color: '#B45309' },
        handler: async (resp) => {
          setRunning(true);
          try {
            const verifyRes = await feesApi.verifyPlaygroundPayment(resp);
            setLastFeedback({
              type: verifyRes.data.pendingCapture ? 'warning' : 'success',
              message:
                verifyRes.data.message ||
                'Authorized only (not yet captured). Observe authorized state cleanly separated from captured!',
            });
            addToast(verifyRes.data.message || 'Playground verification recorded', 'success');
            await loadPlayground();
          } catch (vErr) {
            const msg = vErr.response?.data?.message || 'Playground verification failed';
            setLastFeedback({ type: 'error', message: msg });
            addToast(msg, 'error');
            await loadPlayground();
          } finally {
            setRunning(false);
          }
        },
        modal: {
          ondismiss: async () => {
            setRunning(false);
            await feesApi
              .recordPlaygroundFailure({
                orderId: order.id,
                code: 'USER_CANCELLED',
                description: 'Admin closed Checkout modal before finishing test payment',
              })
              .catch(() => {});
            await loadPlayground();
          },
        },
      });

      rzp.on('payment.failed', async (failResp) => {
        setRunning(false);
        const desc = failResp?.error?.description || 'Simulated Razorpay test payment failure';
        await feesApi
          .recordPlaygroundFailure({
            orderId: order.id,
            paymentId: failResp?.error?.metadata?.payment_id || '',
            code: failResp?.error?.code || 'GATEWAY_FAILED',
            description: desc,
          })
          .catch(() => {});
        setLastFeedback({ type: 'error', message: `Observed gateway failure lifecycle cleanly: ${desc}` });
        await loadPlayground();
      });

      rzp.open();
    } catch (err) {
      setRunning(false);
      const msg = err.response?.data?.message || err.message || 'Unable to launch test checkout';
      setLastFeedback({ type: 'error', message: msg });
      addToast(msg, 'error');
    }
  };

  const handleRunWebhookDiagnostic = async (tx, opts) => {
    setDiagLoadingId(`${tx._id}-${opts.key}`);
    try {
      const res = await feesApi.simulatePlaygroundWebhook({
        transactionId: tx._id,
        eventType: opts.eventType || 'payment.captured',
        tamperSignature: Boolean(opts.tamperSignature),
        forceAmountMismatch: Boolean(opts.forceAmountMismatch),
      });
      setLastFeedback({ type: 'success', message: res.data.message });
      addToast(res.data.message, 'success');
      await loadPlayground();
    } catch (err) {
      const msg = err.response?.data?.message || 'Webhook diagnostic failed';
      setLastFeedback({ type: 'error', message: msg });
      addToast(msg, 'error');
    } finally {
      setDiagLoadingId(null);
    }
  };

  const handleDownloadTestReceipt = async (tx) => {
    try {
      const res = await feesApi.downloadPlaygroundReceiptPdf(tx._id);
      downloadBlobFile(res.data, `${tx.receiptNumber || tx.reference}-TEST.pdf`);
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to download test receipt', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading Razorpay Testing Playground...
      </div>
    );
  }

  const blockedLive = Boolean(statusData?.blockedInLiveMode);
  const gw = statusData?.gateway || {};
  const stats = statusData?.stats || {};

  return (
    <div className="space-y-6">
      {/* Mode Safety & Environment Guard Banner */}
      <div
        className={`rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          blockedLive
            ? 'border-destructive/50 bg-destructive/10'
            : gw.playgroundAvailable
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-slate-500/30 bg-muted/40'
        }`}
      >
        <div className="flex items-start gap-3">
          {blockedLive ? (
            <ShieldAlert className="h-6 w-6 text-destructive shrink-0 mt-0.5" />
          ) : (
            <FlaskConical className="h-6 w-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-display font-bold">
                Payment Testing Playground
              </h3>
              <Badge variant="outline" className="font-mono text-xs uppercase">
                Mode: {gw.mode || 'test'}
              </Badge>
              <Badge variant={gw.playgroundAvailable ? 'default' : 'secondary'} className="text-xs">
                {blockedLive ? 'Blocked in Live Mode' : gw.playgroundAvailable ? 'Test Gateway Ready' : 'Not Enabled'}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {blockedLive
                ? 'Live Mode (RAZORPAY_MODE=live) is active. Testing Playground operations are strictly blocked so real student accounts and revenue reports stay protected.'
                : 'Runs strictly against Razorpay Test Mode using an isolated sandbox ledger (PlaygroundTransaction). Live student invoices and school financial reports are never altered.'}
            </p>
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={loadPlayground}>
          <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh Status
        </Button>
      </div>

      {/* Config Checklist & Test Mode Instructions */}
      {!blockedLive && (
        <div className="grid lg:grid-cols-2 gap-5">
          <Card className="glass-card border-border/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary" /> Backend Environment &amp; Readiness Check
              </CardTitle>
              <CardDescription className="text-xs">
                Configured safely via <code>backend/.env</code>. API secrets never leave the server.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {(gw.checklist || []).map((item) => (
                <div key={item.key} className="flex items-center justify-between py-1 border-b border-border/40 last:border-0">
                  <span>{item.label}</span>
                  {item.ok ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5" /> OK
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-600 font-semibold">
                      <XCircle className="h-3.5 w-3.5" /> Missing
                    </span>
                  )}
                </div>
              ))}
              {(gw.errors || []).length > 0 && (
                <div className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-destructive">
                  {gw.errors.map((e, i) => (
                    <p key={i}>{e}</p>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="glass-card border-border/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Razorpay Test Mode Credentials Guide</CardTitle>
              <CardDescription className="text-xs">
                Use these official Razorpay sandbox inputs inside the Checkout popup (no real money is debited).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-muted/40 p-2.5">
                <div>
                  <span className="font-semibold block">Simulated UPI Success ID</span>
                  <span className="font-mono text-emerald-600">success@razorpay</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => handleCopyText('success@razorpay')}>
                  <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                </Button>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-muted/40 p-2.5">
                <div>
                  <span className="font-semibold block">Simulated UPI Failure ID</span>
                  <span className="font-mono text-rose-600">failure@razorpay</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => handleCopyText('failure@razorpay')}>
                  <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                </Button>
              </div>
              <div className="grid grid-cols-4 gap-2 pt-1 text-center">
                <div className="rounded-lg border p-2">
                  <div className="text-lg font-bold">{stats.totalTestOrders || 0}</div>
                  <div className="text-[10px] text-muted-foreground">Orders</div>
                </div>
                <div className="rounded-lg border p-2">
                  <div className="text-lg font-bold text-emerald-600">{stats.capturedCount || 0}</div>
                  <div className="text-[10px] text-muted-foreground">Captured</div>
                </div>
                <div className="rounded-lg border p-2">
                  <div className="text-lg font-bold text-rose-600">{stats.failedCount || 0}</div>
                  <div className="text-[10px] text-muted-foreground">Failed</div>
                </div>
                <div className="rounded-lg border p-2">
                  <div className="text-lg font-bold text-primary">{stats.webhookVerifiedCount || 0}</div>
                  <div className="text-[10px] text-muted-foreground">Webhooks</div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Test Order Runner */}
      {!blockedLive && (
        <Card className="glass-card border-border/60">
          <CardHeader>
            <CardTitle className="text-base">Run Test Amount Payment Scenario</CardTitle>
            <CardDescription className="text-xs">
              Creates a real Razorpay Test Order using backend order API, opens Razorpay Standard Checkout, and runs signature + server capture verification.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {PRESET_AMOUNTS.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={Number(amount) === preset ? 'default' : 'outline'}
                  onClick={() => handleSelectPreset(preset)}
                >
                  ₹{preset.toLocaleString('en-IN')}
                </Button>
              ))}
            </div>

            <form onSubmit={handleLaunchCheckout} className="grid sm:grid-cols-4 gap-3 items-end">
              <div className="space-y-1">
                <label className="text-xs font-medium">Custom Amount (INR)</label>
                <Input
                  type="number"
                  step="0.01"
                  min="1"
                  max="500000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="font-mono font-bold"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Scenario Label</label>
                <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Scenario description" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Scenario Focus</label>
                <select
                  value={scenarioType}
                  onChange={(e) => setScenarioType(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                >
                  {SCENARIOS.map((sc) => (
                    <option key={sc.id} value={sc.id}>{sc.label}</option>
                  ))}
                </select>
              </div>
              <Button type="submit" disabled={running || !gw.playgroundAvailable}>
                {running ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Running...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 mr-1.5" /> Test Pay ₹{amount || '0'}
                  </>
                )}
              </Button>
            </form>

            {!gw.playgroundAvailable && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Set <code>RAZORPAY_ENABLED=true</code>, <code>RAZORPAY_MODE=test</code>, and valid <code>rzp_test_</code> credentials in <code>backend/.env</code> to execute live Test Mode checkouts.
              </p>
            )}

            {lastFeedback && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  lastFeedback.type === 'success'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                    : lastFeedback.type === 'warning'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      : 'border-destructive/40 bg-destructive/10 text-destructive'
                }`}
              >
                {lastFeedback.message}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Isolated Sandbox History & Webhook Verification Tools */}
      {!blockedLive && (
        <Card className="glass-card border-border/60 overflow-hidden">
          <CardHeader className="border-b">
            <CardTitle className="text-base">Sandbox Transactions &amp; Lifecycle Trace ({transactions.length})</CardTitle>
            <CardDescription className="text-xs">
              Every row is tagged <code>isTest: true</code> and stored strictly outside real school invoices &amp; collections.
            </CardDescription>
          </CardHeader>
          {transactions.length === 0 ? (
            <CardContent className="p-10 text-center text-sm text-muted-foreground">
              No playground transactions run yet. Pick a preset amount above to create your first test order.
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="uppercase text-muted-foreground bg-muted/30 border-b">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Ref / Label</th>
                    <th className="px-4 py-3 font-semibold">Gateway IDs</th>
                    <th className="px-4 py-3 font-semibold text-right">Amount</th>
                    <th className="px-4 py-3 font-semibold">Status &amp; Checks</th>
                    <th className="px-4 py-3 font-semibold">Diagnostics &amp; Test Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {transactions.map((tx) => (
                    <tr key={tx._id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold">{tx.reference}</div>
                        <div className="text-muted-foreground">{tx.label}</div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">{formatDateTime(tx.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3 font-mono space-y-0.5">
                        <div>Ord: {tx.gatewayOrderId}</div>
                        {tx.gatewayPaymentId && <div className="text-emerald-600">Pay: {tx.gatewayPaymentId}</div>}
                        {tx.failureDescription && <div className="text-rose-600 font-sans">{tx.failureDescription}</div>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold">{formatCurrency(tx.amount)}</td>
                      <td className="px-4 py-3 space-y-1">
                        <FeeStatusBadge status={tx.status} />
                        <div className="text-[10px] text-muted-foreground">
                          Sig: {tx.gatewaySignatureVerified ? 'Verified' : 'Pending'} · WH:{' '}
                          {tx.webhookVerified ? `Yes (${tx.webhookEventCount || 1})` : 'No'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={!gw.hasWebhookSecret || diagLoadingId !== null}
                            onClick={() =>
                              handleRunWebhookDiagnostic(tx, { key: 'cap', eventType: 'payment.captured' })
                            }
                          >
                            <Webhook className="h-3 w-3 mr-1" /> Sim Capture WH
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={!gw.hasWebhookSecret || diagLoadingId !== null}
                            onClick={() =>
                              handleRunWebhookDiagnostic(tx, { key: 'tamper', tamperSignature: true })
                            }
                          >
                            Bad Sig Test
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={!gw.hasWebhookSecret || diagLoadingId !== null}
                            onClick={() =>
                              handleRunWebhookDiagnostic(tx, { key: 'mismatch', forceAmountMismatch: true })
                            }
                          >
                            Amt Mismatch
                          </Button>
                          {tx.status === 'Captured' && (
                            <Button
                              size="sm"
                              className="h-7 text-[11px]"
                              onClick={() => handleDownloadTestReceipt(tx)}
                            >
                              <FileDown className="h-3 w-3 mr-1" /> TEST RECEIPT
                            </Button>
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
      )}
    </div>
  );
};

export default TestingPlaygroundTab;

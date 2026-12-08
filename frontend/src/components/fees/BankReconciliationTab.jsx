import { useState, useEffect } from 'react';
import { feesApi, studentApi } from '../../api/studentApi';
import ConfirmDialog from '../ConfirmDialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import {
  formatCurrency,
  formatDate,
  FeeStatusBadge,
  downloadBlobFile,
} from './FeeShared';
import {
  Upload,
  CheckCircle2,
  Link2,
  AlertTriangle,
  Download,
  Loader2,
  FileSpreadsheet,
  X,
} from 'lucide-react';

const BankReconciliationTab = ({ onDataChanged, addToast }) => {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statementFilter, setStatementFilter] = useState('all');
  const [activeBucket, setActiveBucket] = useState('matched'); // matched | unmatchedBank | unmatchedApp | discrepancies

  // CSV Upload & Column Mapping
  const [csvFile, setCsvFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [bankName, setBankName] = useState('');
  const [accountLabel, setAccountLabel] = useState('');
  const [importing, setImporting] = useState(false);

  // Actions
  const [confirmMatchTx, setConfirmMatchTx] = useState(null);
  const [linkModalTx, setLinkModalTx] = useState(null);
  const [students, setStudents] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [studentInvoices, setStudentInvoices] = useState([]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [linkNotes, setLinkNotes] = useState('');
  const [resolvingTx, setResolvingTx] = useState(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    fetchDashboard();
  }, [statementFilter]);

  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const res = await feesApi.getReconciliationDashboard(
        statementFilter !== 'all' ? { statementId: statementFilter } : {}
      );
      setDashboard(res.data);
    } catch {
      addToast('Failed to load bank reconciliation dashboard', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewCsv = async (file) => {
    if (!file) return;
    setCsvFile(file);
    try {
      const fd = new FormData();
      fd.append('statement', file);
      const res = await feesApi.previewBankCsv(fd);
      setPreview(res.data);
      setMapping(res.data.suggestedMapping || {});
    } catch (err) {
      addToast(err.response?.data?.message || 'Unable to parse CSV preview', 'error');
      setCsvFile(null);
      setPreview(null);
    }
  };

  const handleImportCsv = async (e) => {
    e.preventDefault();
    if (!csvFile) return addToast('Select a CSV statement file first', 'error');
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('statement', csvFile);
      fd.append('columnMapping', JSON.stringify(mapping));
      if (bankName.trim()) fd.append('bankName', bankName.trim());
      if (accountLabel.trim()) fd.append('accountLabel', accountLabel.trim());

      const res = await feesApi.importBankStatement(fd);
      addToast(res.data?.message || 'Bank statement imported', 'success');
      setCsvFile(null);
      setPreview(null);
      fetchDashboard();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to import bank statement', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmMatched = async () => {
    if (!confirmMatchTx) return;
    setProcessing(true);
    try {
      const res = await feesApi.confirmMatchedTx(confirmMatchTx._id, {
        verificationNotes: 'Confirmed via Bank Reconciliation',
      });
      addToast(res.data?.message || 'Matched transaction confirmed and payment approved', 'success');
      setConfirmMatchTx(null);
      fetchDashboard();
      onDataChanged?.();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to confirm match', 'error');
      setConfirmMatchTx(null);
    } finally {
      setProcessing(false);
    }
  };

  const openLinkModal = async (tx) => {
    setLinkModalTx(tx);
    setSelectedStudentId('');
    setStudentInvoices([]);
    setSelectedInvoiceId('');
    setLinkNotes('');
    if (students.length === 0) {
      try {
        const res = await studentApi.getAll({ limit: 1000, sortBy: 'fullName', sortOrder: 'asc' });
        setStudents(res.data.students || []);
      } catch {
        addToast('Failed to load students', 'error');
      }
    }
  };

  const handleStudentSelectForLink = async (stId) => {
    setSelectedStudentId(stId);
    setSelectedInvoiceId('');
    if (!stId) {
      setStudentInvoices([]);
      return;
    }
    try {
      const res = await feesApi.getStudentInvoices(stId);
      const open = (res.data.invoices || []).filter(
        (i) => ['Unpaid', 'Partially Paid', 'Overdue'].includes(i.status) && i.balanceAmount > 0
      );
      setStudentInvoices(open);
    } catch {
      addToast('Failed to load student invoices', 'error');
    }
  };

  const handleManualLinkSubmit = async (e) => {
    e.preventDefault();
    if (!selectedStudentId || !selectedInvoiceId) {
      return addToast('Select student and open invoice', 'error');
    }
    setProcessing(true);
    try {
      const res = await feesApi.linkUnmatchedTx(linkModalTx._id, {
        studentId: selectedStudentId,
        invoiceId: selectedInvoiceId,
        notes: linkNotes.trim(),
      });
      addToast(res.data?.message || 'Bank credit linked and receipt generated', 'success');
      setLinkModalTx(null);
      fetchDashboard();
      onDataChanged?.();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to link bank credit', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleResolveDiscrepancy = async (e) => {
    e.preventDefault();
    if (resolutionNotes.trim().length < 3) {
      return addToast('Enter resolution notes', 'error');
    }
    setProcessing(true);
    try {
      await feesApi.resolveDiscrepancy(resolvingTx._id, { resolutionNotes: resolutionNotes.trim() });
      addToast('Discrepancy resolved and logged in audit trail', 'success');
      setResolvingTx(null);
      setResolutionNotes('');
      fetchDashboard();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to resolve discrepancy', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await feesApi.exportReconciliationCsv(
        statementFilter !== 'all' ? { statementId: statementFilter } : {}
      );
      downloadBlobFile(res.data, `bank-reconciliation-${new Date().toISOString().split('T')[0]}.csv`);
    } catch {
      addToast('Failed to export reconciliation CSV', 'error');
    }
  };

  const sum = dashboard?.summary || {};
  const statements = dashboard?.statements || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-xl font-display font-bold">Bank Statement Reconciliation</h3>
          <p className="text-sm text-muted-foreground">
            Import bank CSV statements, match UTR credits against submissions, investigate discrepancies, and link unmatched receipts.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={statementFilter}
            onChange={(e) => setStatementFilter(e.target.value)}
            className="h-9 rounded-xl border border-input bg-card px-3 text-xs"
          >
            <option value="all">All Imported Statements</option>
            {statements.map((st) => (
              <option key={st._id} value={st._id}>
                {st.fileName} ({formatDate(st.createdAt)})
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-4 w-4 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* CSV Upload Card */}
      <Card className="glass-card border-border/60">
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-base flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-primary" /> Import Bank CSV Statement
          </CardTitle>
          <CardDescription>
            Supports standard CSV exports. Exact UTR matching runs automatically without auto-approving pending payments until confirmed.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5 space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Input
              type="file"
              accept=".csv,.txt"
              onChange={(e) => handlePreviewCsv(e.target.files?.[0])}
              className="text-xs"
            />
            <Input
              placeholder="Bank Name (optional, e.g. SBI)"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
            />
            <Input
              placeholder="Account Label (e.g. Fees A/c ••••4321)"
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
            />
          </div>

          {preview && (
            <form onSubmit={handleImportCsv} className="space-y-4 rounded-xl border bg-muted/20 p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">
                  Column Mapping — {preview.fileName} ({preview.totalRows} row(s))
                </p>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setPreview(null); setCsvFile(null); }}>
                  Cancel
                </Button>
              </div>
              <div className="grid sm:grid-cols-3 lg:grid-cols-4 gap-3 text-xs">
                {[
                  ['dateCol', 'Date Column *'],
                  ['utrCol', 'UTR / Ref Column'],
                  ['narrationCol', 'Narration / Particulars'],
                  ['amountCol', 'Amount Column (if single)'],
                  ['directionCol', 'Direction (CR/DR)'],
                  ['creditCol', 'Credit Column (if split)'],
                  ['debitCol', 'Debit Column (if split)'],
                ].map(([key, label]) => (
                  <div key={key} className="space-y-1">
                    <label className="font-medium text-muted-foreground">{label}</label>
                    <select
                      value={mapping[key] || ''}
                      onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-card px-2 text-xs"
                    >
                      <option value="">-- Not Mapped --</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={importing}>
                  {importing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                  Import &amp; Match Statement
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="kpi-card p-4">
          <span className="text-[11px] font-semibold uppercase text-muted-foreground">Bank Credits</span>
          <div className="text-xl font-bold mt-1">{formatCurrency(sum.totalBankCreditsAmount)}</div>
          <span className="text-xs text-muted-foreground">{sum.totalBankCreditsCount || 0} tx(s)</span>
        </div>
        <div className="kpi-card p-4">
          <span className="text-[11px] font-semibold uppercase text-emerald-600">Matched</span>
          <div className="text-xl font-bold text-emerald-600 mt-1">{formatCurrency(sum.matchedAmount)}</div>
          <span className="text-xs text-muted-foreground">{sum.matchedCount || 0} tx(s)</span>
        </div>
        <div className="kpi-card p-4">
          <span className="text-[11px] font-semibold uppercase text-amber-600">Unmatched Bank</span>
          <div className="text-xl font-bold text-amber-600 mt-1">{formatCurrency(sum.unmatchedBankCreditsAmount)}</div>
          <span className="text-xs text-muted-foreground">{sum.unmatchedBankCreditsCount || 0} tx(s)</span>
        </div>
        <div className="kpi-card p-4">
          <span className="text-[11px] font-semibold uppercase text-blue-600">Unmatched App</span>
          <div className="text-xl font-bold mt-1">{formatCurrency(sum.unmatchedApplicationPaymentsAmount)}</div>
          <span className="text-xs text-muted-foreground">{sum.unmatchedApplicationPaymentsCount || 0} sub(s)</span>
        </div>
        <div className="kpi-card p-4">
          <span className="text-[11px] font-semibold uppercase text-destructive">Discrepancies / Completion</span>
          <div className="text-xl font-bold mt-1">
            {sum.discrepanciesCount || 0} <span className="text-sm font-normal text-muted-foreground">/ {sum.completionPercentage || 0}%</span>
          </div>
          <span className="text-xs text-muted-foreground">{formatCurrency(sum.discrepanciesAmount)}</span>
        </div>
      </div>

      {/* 4 Bucket Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {[
          { id: 'matched', label: `Matched (${dashboard?.matchedTransactions?.length || 0})` },
          { id: 'unmatchedBank', label: `Unmatched Bank Credits (${dashboard?.unmatchedBankCredits?.length || 0})` },
          { id: 'unmatchedApp', label: `Unmatched App Payments (${dashboard?.unmatchedApplicationPayments?.length || 0})` },
          { id: 'discrepancies', label: `Discrepancies (${dashboard?.discrepancies?.length || 0})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveBucket(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors ${
              activeBucket === tab.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <Card className="glass-card border-border/60 overflow-hidden">
        {loading ? (
          <div className="p-14 flex items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading reconciliation rows...
          </div>
        ) : activeBucket === 'matched' ? (
          <div className="overflow-x-auto">
            {(dashboard?.matchedTransactions || []).length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">No matched bank credits yet.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                  <tr>
                    <th className="px-4 py-3">Date &amp; UTR</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Matched Payment &amp; Student</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {dashboard.matchedTransactions.map((tx) => {
                    const p = tx.matchedPaymentId;
                    const needsApproval = p && p.status === 'Pending Verification';
                    return (
                      <tr key={tx._id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold">{tx.utr || '—'}</div>
                          <div className="text-xs text-muted-foreground">{formatDate(tx.transactionDate)}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-600">{formatCurrency(tx.amount)}</td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold">{p?.studentId?.fullName || 'N/A'} ({p?.studentId?.studentId})</div>
                          <div className="text-muted-foreground">
                            {p?.paymentReference} · {p?.invoiceId?.invoiceNumber}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <FeeStatusBadge status={tx.reconciliationStatus} />
                            {p && <FeeStatusBadge status={p.status} />}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {needsApproval ? (
                            <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => setConfirmMatchTx(tx)}>
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Confirm &amp; Approve
                            </Button>
                          ) : (
                            <span className="text-xs font-mono text-muted-foreground">{p?.receiptNumber || 'Reconciled'}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ) : activeBucket === 'unmatchedBank' ? (
          <div className="overflow-x-auto">
            {(dashboard?.unmatchedBankCredits || []).length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">No unmatched bank credits.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                  <tr>
                    <th className="px-4 py-3">Date &amp; UTR</th>
                    <th className="px-4 py-3">Narration</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Suggestions (Amount + Date Only)</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {dashboard.unmatchedBankCredits.map((tx) => (
                    <tr key={tx._id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold">{tx.utr || 'No UTR detected'}</div>
                        <div className="text-xs text-muted-foreground">{formatDate(tx.transactionDate)}</div>
                      </td>
                      <td className="px-4 py-3 text-xs max-w-xs truncate">{tx.narration || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-amber-600">{formatCurrency(tx.amount)}</td>
                      <td className="px-4 py-3 text-xs">
                        {(tx.suggestedPaymentIds || []).length === 0 ? (
                          <span className="text-muted-foreground">No approximate matches</span>
                        ) : (
                          <div className="space-y-1">
                            {tx.suggestedPaymentIds.map((sp) => (
                              <Badge key={sp._id} variant="outline" className="text-[11px] block w-fit">
                                Possible: {sp.studentId?.fullName} · {sp.paymentReference}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => openLinkModal(tx)}>
                          <Link2 className="h-3.5 w-3.5 mr-1.5" /> Link to Student/Invoice
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : activeBucket === 'unmatchedApp' ? (
          <div className="overflow-x-auto">
            {(dashboard?.unmatchedApplicationPayments || []).length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">All application payments have matching bank credits.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                  <tr>
                    <th className="px-4 py-3">Payment Ref &amp; UTR</th>
                    <th className="px-4 py-3">Student &amp; Invoice</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Payment Date</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {dashboard.unmatchedApplicationPayments.map((p) => (
                    <tr key={p._id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold">{p.paymentReference}</div>
                        <div className="font-mono text-xs text-muted-foreground">UTR: {p.transactionReference}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold">{p.studentId?.fullName} ({p.studentId?.studentId})</div>
                        <div className="text-muted-foreground">{p.invoiceId?.invoiceNumber}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatCurrency(p.amount)}</td>
                      <td className="px-4 py-3 text-xs">{formatDate(p.paymentDate)}</td>
                      <td className="px-4 py-3"><FeeStatusBadge status={p.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {(dashboard?.discrepancies || []).length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">No discrepancies detected.</div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                  <tr>
                    <th className="px-4 py-3">Date &amp; UTR</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Details</th>
                    <th className="px-4 py-3 text-right">Bank Amount</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {dashboard.discrepancies.map((tx) => (
                    <tr key={tx._id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold">{tx.utr || '—'}</div>
                        <div className="text-xs text-muted-foreground">{formatDate(tx.transactionDate)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="destructive" className="text-xs">{tx.discrepancyType}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs max-w-md">
                        <p>{tx.discrepancyDetails}</p>
                        {tx.resolutionNotes && (
                          <p className="text-emerald-600 mt-1"><strong>Resolved:</strong> {tx.resolutionNotes}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{formatCurrency(tx.amount)}</td>
                      <td className="px-4 py-3 text-right">
                        {tx.discrepancyResolved ? (
                          <Badge variant="success">Resolved</Badge>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => { setResolvingTx(tx); setResolutionNotes(''); }}>
                            <AlertTriangle className="h-3.5 w-3.5 mr-1" /> Resolve
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Card>

      {/* Manual Link Modal */}
      {linkModalTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h4 className="font-bold">Link Bank Credit to Student Invoice</h4>
                <p className="text-xs text-muted-foreground font-mono">
                  UTR: {linkModalTx.utr || 'N/A'} · Amount: {formatCurrency(linkModalTx.amount)}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setLinkModalTx(null)}><X className="h-4 w-4" /></Button>
            </div>
            <form onSubmit={handleManualLinkSubmit} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Student *</label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => handleStudentSelectForLink(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                >
                  <option value="">Select student...</option>
                  {students.map((s) => (
                    <option key={s._id} value={s._id}>{s.fullName} ({s.studentId}) — {s.course}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Open Invoice *</label>
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                  disabled={!selectedStudentId}
                >
                  <option value="">Select invoice...</option>
                  {studentInvoices.map((inv) => (
                    <option key={inv._id} value={inv._id}>
                      {inv.invoiceNumber} — {inv.title} (Bal: {formatCurrency(inv.balanceAmount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Reconciliation Notes</label>
                <Input
                  value={linkNotes}
                  onChange={(e) => setLinkNotes(e.target.value)}
                  placeholder="e.g. Confirmed via bank narration / parent call"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setLinkModalTx(null)}>Cancel</Button>
                <Button type="submit" disabled={processing}>
                  {processing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Confirm &amp; Credit Invoice
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resolve Discrepancy Modal */}
      {resolvingTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 space-y-4 shadow-2xl">
            <h4 className="font-bold">Resolve Discrepancy ({resolvingTx.discrepancyType})</h4>
            <p className="text-xs text-muted-foreground">{resolvingTx.discrepancyDetails}</p>
            <form onSubmit={handleResolveDiscrepancy} className="space-y-3">
              <textarea
                rows={3}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Explain how this discrepancy was verified or resolved..."
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                required
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setResolvingTx(null)}>Cancel</Button>
                <Button type="submit" disabled={processing}>Mark Resolved</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmMatchTx}
        title="Confirm Bank Match & Approve Payment"
        message={`Confirm that bank credit UTR ${confirmMatchTx?.utr} (${formatCurrency(confirmMatchTx?.amount)}) matches submission ${confirmMatchTx?.matchedPaymentId?.paymentReference} and approve it?`}
        confirmLabel="Confirm & Approve"
        confirmVariant="default"
        loading={processing}
        onConfirm={handleConfirmMatched}
        onCancel={() => setConfirmMatchTx(null)}
      />
    </div>
  );
};

export default BankReconciliationTab;

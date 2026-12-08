import { useState, useEffect } from 'react';
import { feesApi } from '../../api/studentApi';
import ConfirmDialog from '../ConfirmDialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { formatCurrency, formatDate, DEFAULT_COURSES } from './FeeShared';
import { Percent, Clock, Plus, Power, Eye, CheckCircle2, Loader2, X } from 'lucide-react';

const CONCESSION_TYPES = [
  'Scholarship',
  'Sibling Discount',
  'Financial Assistance',
  'Special Concession',
  'Administrative Adjustment',
];

const ConcessionsAndLateFeesTab = ({ structures, courses, onDataChanged, addToast }) => {
  const [policies, setPolicies] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [loading, setLoading] = useState(true);

  // Concession form
  const [concessionForm, setConcessionForm] = useState({
    invoiceId: '',
    type: 'Scholarship',
    mode: 'FIXED',
    value: '',
    reason: '',
  });
  const [applyingConcession, setApplyingConcession] = useState(false);

  // Late fee policy form
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    name: '',
    academicYear: `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
    gracePeriodDays: '7',
    chargeType: 'FIXED',
    amount: '200',
    percentage: '5',
    maxLateFeeAmount: '',
    applicableClasses: [],
  });
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Late fee preview & apply
  const [previewData, setPreviewData] = useState(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState([]);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);
  const [applyingLateFee, setApplyingLateFee] = useState(false);

  const availableCourses = Array.from(new Set([...DEFAULT_COURSES, ...(courses || [])])).filter(Boolean);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [polRes, invRes] = await Promise.all([
        feesApi.getLateFeePolicies(),
        feesApi.getInvoices({ limit: 100 }),
      ]);
      setPolicies(polRes.data.policies || []);
      const activeOpen = (invRes.data.invoices || []).filter(
        (i) => i.status !== 'Cancelled' && i.balanceAmount > 0
      );
      setOpenInvoices(activeOpen);
    } catch {
      addToast('Failed to load concessions and late fee policies', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyConcession = async (e) => {
    e.preventDefault();
    if (!concessionForm.invoiceId) return addToast('Select an invoice', 'error');
    setApplyingConcession(true);
    try {
      const res = await feesApi.applyConcession(concessionForm.invoiceId, {
        type: concessionForm.type,
        mode: concessionForm.mode,
        value: Number(concessionForm.value),
        reason: concessionForm.reason,
      });
      addToast(res.data?.message || 'Concession applied', 'success');
      setConcessionForm({ invoiceId: '', type: 'Scholarship', mode: 'FIXED', value: '', reason: '' });
      loadData();
      onDataChanged?.();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to apply concession', 'error');
    } finally {
      setApplyingConcession(false);
    }
  };

  const handleCreatePolicy = async (e) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      await feesApi.createLateFeePolicy({
        ...policyForm,
        gracePeriodDays: Number(policyForm.gracePeriodDays || 0),
        amount: policyForm.chargeType === 'FIXED' ? Number(policyForm.amount) : 0,
        percentage: policyForm.chargeType === 'PERCENTAGE' ? Number(policyForm.percentage) : 0,
        maxLateFeeAmount: policyForm.maxLateFeeAmount || undefined,
      });
      addToast('Late fee policy created', 'success');
      setPolicyModalOpen(false);
      loadData();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to create late fee policy', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleTogglePolicy = async (policyId) => {
    try {
      await feesApi.toggleLateFeePolicy(policyId);
      addToast('Policy status updated', 'success');
      loadData();
    } catch {
      addToast('Failed to update policy', 'error');
    }
  };

  const handlePreviewPolicy = async (policyId) => {
    try {
      const res = await feesApi.previewLateFee(policyId);
      setPreviewData(res.data);
      setSelectedInvoiceIds((res.data.candidates || []).map((c) => c.invoiceId));
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to preview eligible invoices', 'error');
    }
  };

  const handleConfirmApplyLateFees = async () => {
    if (!previewData?.policy?._id || selectedInvoiceIds.length === 0) return;
    setApplyingLateFee(true);
    try {
      const res = await feesApi.applyLateFees(previewData.policy._id, { invoiceIds: selectedInvoiceIds });
      addToast(res.data?.message || 'Late fees applied', 'success');
      setConfirmApplyOpen(false);
      setPreviewData(null);
      loadData();
      onDataChanged?.();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to apply late fees', 'error');
      setConfirmApplyOpen(false);
    } finally {
      setApplyingLateFee(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading concessions and policies...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Apply Concession / Discount */}
        <Card className="glass-card border-border/60">
          <CardHeader className="border-b">
            <CardTitle className="text-lg flex items-center gap-2">
              <Percent className="h-5 w-5 text-emerald-500" /> Apply Discount / Concession
            </CardTitle>
            <CardDescription>
              Grant scholarships, sibling discounts, or assistance on issued invoices while preserving original fee snapshots.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6">
            <form onSubmit={handleApplyConcession} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Target Open Invoice *</label>
                <select
                  value={concessionForm.invoiceId}
                  onChange={(e) => setConcessionForm({ ...concessionForm, invoiceId: e.target.value })}
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  required
                >
                  <option value="">Select student invoice...</option>
                  {openInvoices.map((inv) => (
                    <option key={inv._id} value={inv._id}>
                      {inv.invoiceNumber} · {inv.studentId?.fullName} (Bal: {formatCurrency(inv.balanceAmount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Concession Type</label>
                  <select
                    value={concessionForm.type}
                    onChange={(e) => setConcessionForm({ ...concessionForm, type: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  >
                    {CONCESSION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Mode</label>
                  <select
                    value={concessionForm.mode}
                    onChange={(e) => setConcessionForm({ ...concessionForm, mode: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                  >
                    <option value="FIXED">Fixed Amount (₹)</option>
                    <option value="PERCENTAGE">Percentage (%)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">
                    Value {concessionForm.mode === 'PERCENTAGE' ? '(%)' : '(₹)'} *
                  </label>
                  <Input
                    type="number"
                    min="0.01"
                    max={concessionForm.mode === 'PERCENTAGE' ? '100' : undefined}
                    step="0.01"
                    value={concessionForm.value}
                    onChange={(e) => setConcessionForm({ ...concessionForm, value: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Reason / Approval Note *</label>
                <Input
                  value={concessionForm.reason}
                  onChange={(e) => setConcessionForm({ ...concessionForm, reason: e.target.value })}
                  placeholder="e.g. Merit scholarship approved by Principal"
                  required
                />
              </div>

              <Button type="submit" disabled={applyingConcession}>
                {applyingConcession ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Apply Concession with Audit Trail
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Late Fee Policies */}
        <Card className="glass-card border-border/60">
          <CardHeader className="border-b flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <Clock className="h-5 w-5 text-amber-500" /> Late Fee Policies
              </CardTitle>
              <CardDescription>
                Optional policies. Late fees are previewed and explicitly confirmed before application.
              </CardDescription>
            </div>
            <Button size="sm" onClick={() => setPolicyModalOpen(true)}>
              <Plus className="h-4 w-4 mr-1" /> New Policy
            </Button>
          </CardHeader>
          <CardContent className="p-5 space-y-3">
            {policies.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No late fee policies configured.</p>
            ) : (
              policies.map((pol) => (
                <div key={pol._id} className="rounded-xl border p-4 space-y-2.5 bg-muted/15">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{pol.name}</span>
                        <Badge variant={pol.isActive ? 'success' : 'secondary'}>
                          {pol.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        AY {pol.academicYear} · Grace: {pol.gracePeriodDays} day(s) ·{' '}
                        {pol.chargeType === 'FIXED' ? `Fixed ${formatCurrency(pol.amount)}` : `${pol.percentage}%`}
                        {pol.maxLateFeeAmount ? ` (Max ${formatCurrency(pol.maxLateFeeAmount)})` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => handleTogglePolicy(pol._id)}>
                      <Power className="h-3.5 w-3.5 mr-1" /> {pol.isActive ? 'Disable' : 'Enable'}
                    </Button>
                    <Button size="sm" disabled={!pol.isActive} onClick={() => handlePreviewPolicy(pol._id)}>
                      <Eye className="h-3.5 w-3.5 mr-1" /> Review &amp; Apply
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Preview Eligible Overdue Invoices Modal */}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border bg-card shadow-2xl max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h4 className="font-bold">Review Eligible Invoices — {previewData.policy?.name}</h4>
                <p className="text-xs text-muted-foreground">
                  Only invoices past due date + {previewData.policy?.gracePeriodDays} grace day(s) are listed.
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setPreviewData(null)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="overflow-y-auto p-6 space-y-3">
              {(previewData.candidates || []).length === 0 ? (
                <p className="text-center text-sm text-muted-foreground py-8">
                  No eligible overdue invoices found for this policy.
                </p>
              ) : (
                previewData.candidates.map((c) => {
                  const checked = selectedInvoiceIds.includes(c.invoiceId);
                  return (
                    <label
                      key={c.invoiceId}
                      className={`flex items-center justify-between rounded-xl border p-3 text-sm cursor-pointer ${
                        checked ? 'border-primary bg-primary/5' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedInvoiceIds((prev) =>
                              prev.includes(c.invoiceId) ? prev.filter((id) => id !== c.invoiceId) : [...prev, c.invoiceId]
                            )
                          }
                        />
                        <div>
                          <div className="font-semibold">{c.student?.fullName} ({c.invoiceNumber})</div>
                          <div className="text-xs text-muted-foreground">
                            Due {formatDate(c.dueDate)} · Current Bal: {formatCurrency(c.currentBalance)}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-amber-600">+ {formatCurrency(c.suggestedLateFee)}</span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="p-4 border-t flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreviewData(null)}>Cancel</Button>
              <Button
                disabled={selectedInvoiceIds.length === 0}
                onClick={() => setConfirmApplyOpen(true)}
              >
                <CheckCircle2 className="h-4 w-4 mr-1.5" /> Confirm Late Fee ({selectedInvoiceIds.length})
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* New Policy Modal */}
      {policyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <h4 className="font-bold">Create Late Fee Policy</h4>
              <Button variant="ghost" size="icon" onClick={() => setPolicyModalOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <form onSubmit={handleCreatePolicy} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Policy Name *</label>
                  <Input value={policyForm.name} onChange={(e) => setPolicyForm({ ...policyForm, name: e.target.value })} required />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Academic Year *</label>
                  <Input value={policyForm.academicYear} onChange={(e) => setPolicyForm({ ...policyForm, academicYear: e.target.value })} required />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Grace Days</label>
                  <Input type="number" min="0" value={policyForm.gracePeriodDays} onChange={(e) => setPolicyForm({ ...policyForm, gracePeriodDays: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Charge Type</label>
                  <select
                    value={policyForm.chargeType}
                    onChange={(e) => setPolicyForm({ ...policyForm, chargeType: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-2 text-sm"
                  >
                    <option value="FIXED">Fixed (₹)</option>
                    <option value="PERCENTAGE">Percentage (%)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">{policyForm.chargeType === 'FIXED' ? 'Amount (₹)' : 'Percent (%)'}</label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={policyForm.chargeType === 'FIXED' ? policyForm.amount : policyForm.percentage}
                    onChange={(e) =>
                      setPolicyForm(
                        policyForm.chargeType === 'FIXED'
                          ? { ...policyForm, amount: e.target.value }
                          : { ...policyForm, percentage: e.target.value }
                      )
                    }
                    required
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Maximum Late Fee Cap (₹, Optional)</label>
                <Input type="number" min="0" value={policyForm.maxLateFeeAmount} onChange={(e) => setPolicyForm({ ...policyForm, maxLateFeeAmount: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setPolicyModalOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={savingPolicy}>Create Policy</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmApplyOpen}
        title="Confirm Late Fee Application"
        message={`Apply late fee policy "${previewData?.policy?.name}" to ${selectedInvoiceIds.length} selected overdue invoice(s)? This adds a separate late fee line item without altering original fee components.`}
        confirmLabel="Apply Late Fees"
        confirmVariant="default"
        loading={applyingLateFee}
        onConfirm={handleConfirmApplyLateFees}
        onCancel={() => setConfirmApplyOpen(false)}
      />
    </div>
  );
};

export default ConcessionsAndLateFeesTab;

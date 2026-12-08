import { useState } from 'react';
import { feesApi } from '../../api/studentApi';
import ConfirmDialog from '../ConfirmDialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { formatCurrency, formatDate, DEFAULT_COURSES } from './FeeShared';
import { Plus, Edit, Power, Trash2, X, Layers, Loader2 } from 'lucide-react';

const COMPONENT_PRESETS = [
  'Tuition Fee',
  'Admission Fee',
  'Examination Fee',
  'Transport Fee',
  'Laboratory Fee',
  'Library Fee',
  'Other Charges',
];

const SCHEDULES = ['Annual', 'Semester', 'Quarterly', 'Monthly', 'One-Time'];

const emptyForm = () => ({
  name: '',
  description: '',
  academicYear: `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
  applicableClasses: [],
  applicableYears: [],
  feeComponents: [{ name: 'Tuition Fee', amount: '' }],
  paymentSchedule: 'Annual',
  dueDate: '',
  isActive: true,
});

const FeeStructuresTab = ({ structures, courses, onRefresh, addToast }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [filterYear, setFilterYear] = useState('all');

  const availableCourses = Array.from(new Set([...DEFAULT_COURSES, ...(courses || [])])).filter(Boolean);
  const academicYears = Array.from(new Set(structures.map((s) => s.academicYear))).sort().reverse();

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (st) => {
    setEditingId(st._id);
    setForm({
      name: st.name || '',
      description: st.description || '',
      academicYear: st.academicYear || '',
      applicableClasses: st.applicableClasses || [],
      applicableYears: st.applicableYears || [],
      feeComponents: (st.feeComponents || []).map((c) => ({ name: c.name, amount: String(c.amount) })),
      paymentSchedule: st.paymentSchedule || 'Annual',
      dueDate: st.dueDate ? new Date(st.dueDate).toISOString().split('T')[0] : '',
      isActive: st.isActive,
    });
    setModalOpen(true);
  };

  const toggleClass = (courseName) => {
    setForm((prev) => {
      const exists = prev.applicableClasses.includes(courseName);
      return {
        ...prev,
        applicableClasses: exists
          ? prev.applicableClasses.filter((c) => c !== courseName)
          : [...prev.applicableClasses, courseName],
      };
    });
  };

  const addComponentRow = (presetName = '') => {
    setForm((prev) => ({
      ...prev,
      feeComponents: [...prev.feeComponents, { name: presetName, amount: '' }],
    }));
  };

  const updateComponent = (idx, field, val) => {
    setForm((prev) => {
      const next = [...prev.feeComponents];
      next[idx] = { ...next[idx], [field]: val };
      return { ...prev, feeComponents: next };
    });
  };

  const removeComponent = (idx) => {
    setForm((prev) => ({
      ...prev,
      feeComponents: prev.feeComponents.filter((_, i) => i !== idx),
    }));
  };

  const computedTotal = form.feeComponents.reduce((sum, c) => sum + (parseFloat(c.amount) || 0), 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.academicYear.trim()) {
      return addToast('Structure name and academic year are required', 'error');
    }
    if (form.applicableClasses.length === 0) {
      return addToast('Select at least one applicable class/course', 'error');
    }
    const cleanComponents = form.feeComponents
      .map((c) => ({ name: c.name.trim(), amount: Number(c.amount) }))
      .filter((c) => c.name && Number.isFinite(c.amount) && c.amount >= 0);

    if (cleanComponents.length === 0 || computedTotal <= 0) {
      return addToast('Add valid fee components totaling more than ₹0', 'error');
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        feeComponents: cleanComponents,
        dueDate: form.dueDate || undefined,
      };
      if (editingId) {
        await feesApi.updateStructure(editingId, payload);
        addToast('Fee structure updated (existing invoices remain unchanged)', 'success');
      } else {
        await feesApi.createStructure(payload);
        addToast('Fee structure created successfully', 'success');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.message || err.response?.data?.errors?.[0] || 'Failed to save fee structure', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (st) => {
    try {
      await feesApi.toggleStructureStatus(st._id, { isActive: !st.isActive });
      addToast(`Fee structure ${!st.isActive ? 'activated' : 'deactivated'}`, 'success');
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to update status', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await feesApi.deleteStructure(deleteTarget._id);
      addToast(res.data?.message || 'Fee structure removed', 'success');
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to remove fee structure', 'error');
      setDeleteTarget(null);
    }
  };

  const visibleStructures = filterYear === 'all' ? structures : structures.filter((s) => s.academicYear === filterYear);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-xl font-display font-bold">Fee Structures</h3>
          <p className="text-sm text-muted-foreground">
            Define fee heads and assign them to classes. Editing a structure never alters historical invoices.
          </p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <select
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
            className="h-10 rounded-xl border border-border/60 bg-card text-card-foreground px-3 text-sm"
          >
            <option value="all">All Academic Years</option>
            {academicYears.map((yr) => (
              <option key={yr} value={yr}>{yr}</option>
            ))}
          </select>
          <Button onClick={openCreate} className="ml-auto sm:ml-0">
            <Plus className="h-4 w-4 mr-2" /> New Structure
          </Button>
        </div>
      </div>

      {visibleStructures.length === 0 ? (
        <Card className="glass-card border-border/60">
          <CardContent className="p-12 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Layers className="h-6 w-6" />
            </div>
            <h4 className="text-lg font-semibold">No fee structures configured</h4>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Create your first fee structure with components like Tuition, Examination, and Laboratory fees to start issuing student invoices.
            </p>
            <Button onClick={openCreate}>Create Fee Structure</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          {visibleStructures.map((st) => (
            <Card key={st._id} className="glass-card border-border/60 flex flex-col justify-between">
              <CardHeader className="pb-3 border-b border-border/50">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <CardTitle className="text-lg">{st.name}</CardTitle>
                      <Badge variant={st.isActive ? 'success' : 'secondary'}>
                        {st.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1">
                      Academic Year: <span className="font-medium text-foreground">{st.academicYear}</span> • {st.paymentSchedule}
                      {st.dueDate ? ` • Due ${formatDate(st.dueDate)}` : ''}
                    </CardDescription>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs text-muted-foreground block">Total</span>
                    <span className="text-lg font-bold text-primary">{formatCurrency(st.totalAmount)}</span>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-4">
                {st.description && <p className="text-sm text-muted-foreground">{st.description}</p>}

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Components</p>
                  <div className="rounded-xl border border-border/50 bg-muted/20 divide-y divide-border/50">
                    {(st.feeComponents || []).map((c, idx) => (
                      <div key={idx} className="flex items-center justify-between px-3 py-2 text-sm">
                        <span>{c.name}</span>
                        <span className="font-mono font-medium">{formatCurrency(c.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Applicable Classes</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(st.applicableClasses || []).map((cls) => (
                      <Badge key={cls} variant="outline" className="text-xs font-normal">
                        {cls}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/50">
                  <Button variant="outline" size="sm" onClick={() => openEdit(st)}>
                    <Edit className="h-3.5 w-3.5 mr-1.5" /> Edit
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleToggleActive(st)}>
                    <Power className="h-3.5 w-3.5 mr-1.5" /> {st.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setDeleteTarget(st)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border bg-card text-card-foreground shadow-2xl my-8 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <h3 className="text-lg font-display font-bold">
                  {editingId ? 'Edit Fee Structure' : 'Create Fee Structure'}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Configure fee breakdown and assign applicable classes.
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Structure Name *</label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Annual Tuition & Lab Fee"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Academic Year *</label>
                  <Input
                    value={form.academicYear}
                    onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                    placeholder="e.g. 2026-2027"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Description</label>
                <Input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional details about this fee package"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Payment Schedule</label>
                  <select
                    value={form.paymentSchedule}
                    onChange={(e) => setForm({ ...form, paymentSchedule: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  >
                    {SCHEDULES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Default Due Date</label>
                  <Input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  />
                </div>
              </div>

              {/* Applicable Classes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium">Applicable Classes / Courses *</label>
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        applicableClasses:
                          prev.applicableClasses.length === availableCourses.length ? [] : [...availableCourses],
                      }))
                    }
                  >
                    {form.applicableClasses.length === availableCourses.length ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {availableCourses.map((c) => {
                    const checked = form.applicableClasses.includes(c);
                    return (
                      <label
                        key={c}
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors ${
                          checked ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border/70 hover:bg-muted/40'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleClass(c)}
                          className="rounded border-border text-primary focus:ring-primary"
                        />
                        <span className="truncate">{c}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Fee Components */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-medium">Fee Components *</label>
                  <div className="flex flex-wrap gap-1.5">
                    {COMPONENT_PRESETS.slice(0, 5).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => addComponentRow(preset)}
                        className="text-xs rounded-full border border-border/70 px-2.5 py-0.5 hover:bg-primary/10 hover:text-primary transition-colors"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  {form.feeComponents.map((comp, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        placeholder="Component name (e.g. Tuition Fee)"
                        value={comp.name}
                        onChange={(e) => updateComponent(idx, 'name', e.target.value)}
                        className="flex-1"
                        required
                      />
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Amount (₹)"
                        value={comp.amount}
                        onChange={(e) => updateComponent(idx, 'amount', e.target.value)}
                        className="w-36"
                        required
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeComponent(idx)}
                        disabled={form.feeComponents.length === 1}
                        className="text-destructive shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => addComponentRow('')}>
                    <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
                  </Button>
                  <div className="text-sm font-semibold">
                    Total Package: <span className="text-primary text-base ml-1">{formatCurrency(computedTotal)}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  {editingId ? 'Save Changes' : 'Create Fee Structure'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Remove Fee Structure"
        message={`Remove "${deleteTarget?.name}"? If invoices already exist for this structure, it will be deactivated safely to preserve historical records.`}
        confirmLabel="Confirm Remove"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default FeeStructuresTab;

import { useState, useEffect } from 'react';
import { feesApi } from '../../api/studentApi';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { formatCurrency, formatDate, formatDateTime, FeeStatusBadge, DEFAULT_COURSES } from './FeeShared';
import { BellRing, Send, Clock, Loader2, PlayCircle } from 'lucide-react';

const MILESTONES = [
  { offset: -7, label: '7 days before due' },
  { offset: -3, label: '3 days before due' },
  { offset: 0, label: 'On due date' },
  { offset: 3, label: '3 days after due' },
];

const RemindersTab = ({ courses, addToast }) => {
  const [policy, setPolicy] = useState({ enabledMilestones: [-7, -3, 0, 3], isActive: true });
  const [pendingItems, setPendingItems] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [courseFilter, setCourseFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [urgencyFilter, setUrgencyFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);
  const [customMessage, setCustomMessage] = useState('');
  const [sending, setSending] = useState(false);

  const availableCourses = Array.from(new Set([...DEFAULT_COURSES, ...(courses || [])])).filter(Boolean);

  useEffect(() => {
    loadAll();
  }, [courseFilter, sectionFilter, urgencyFilter]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [polRes, listRes, histRes] = await Promise.all([
        feesApi.getReminderPolicy(),
        feesApi.getPendingReminderStudents({
          course: courseFilter,
          section: sectionFilter,
          urgency: urgencyFilter,
        }),
        feesApi.getReminderHistory(),
      ]);
      setPolicy(polRes.data.policy || { enabledMilestones: [-7, -3, 0, 3], isActive: true });
      setPendingItems(listRes.data.items || []);
      setHistory(histRes.data.logs || []);
    } catch {
      addToast('Failed to load reminder data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const toggleMilestone = async (offset) => {
    const exists = (policy.enabledMilestones || []).includes(offset);
    const next = exists
      ? policy.enabledMilestones.filter((m) => m !== offset)
      : [...(policy.enabledMilestones || []), offset];
    try {
      const res = await feesApi.updateReminderPolicy({ enabledMilestones: next, isActive: policy.isActive });
      setPolicy(res.data.policy);
      addToast('Reminder schedule updated', 'success');
    } catch {
      addToast('Failed to update reminder policy', 'error');
    }
  };

  const handleBulkSend = async () => {
    if (selectedIds.length === 0) return addToast('Select at least one pending invoice', 'error');
    setSending(true);
    try {
      const res = await feesApi.sendBulkReminders({
        invoiceIds: selectedIds,
        customMessage: customMessage.trim(),
      });
      addToast(res.data?.message || 'Reminders sent', 'success');
      setSelectedIds([]);
      setCustomMessage('');
      loadAll();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to send reminders', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleRunDueSweep = async () => {
    setSending(true);
    try {
      const res = await feesApi.runDueReminderCheck();
      addToast(res.data?.message || 'Due-date reminder sweep complete', 'success');
      loadAll();
    } catch (err) {
      addToast(err.response?.data?.message || 'Failed to run reminder sweep', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h3 className="text-xl font-display font-bold">Due Dates &amp; In-App Fee Reminders</h3>
          <p className="text-sm text-muted-foreground">
            Identify upcoming/overdue balances and send idempotent in-app notifications (prevents duplicate daily alerts).
          </p>
        </div>
        <Button variant="outline" onClick={handleRunDueSweep} disabled={sending}>
          <PlayCircle className="h-4 w-4 mr-1.5" /> Run Milestone Sweep Now
        </Button>
      </div>

      {/* Configurable Reminder Milestones */}
      <Card className="glass-card border-border/60">
        <CardHeader className="pb-3 border-b">
          <CardTitle className="text-base flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" /> Configurable Reminder Milestones
          </CardTitle>
          <CardDescription>Select due-date offsets used during scheduled/manual milestone sweeps.</CardDescription>
        </CardHeader>
        <CardContent className="p-4 flex flex-wrap gap-3">
          {MILESTONES.map((m) => {
            const active = (policy.enabledMilestones || []).includes(m.offset);
            return (
              <label
                key={m.offset}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm cursor-pointer ${
                  active ? 'border-primary bg-primary/10 text-primary font-medium' : 'border-border/60'
                }`}
              >
                <input type="checkbox" checked={active} onChange={() => toggleMilestone(m.offset)} />
                <span>{m.label}</span>
              </label>
            );
          })}
        </CardContent>
      </Card>

      {/* Pending Students Filter & Bulk Send */}
      <Card className="glass-card border-border/60 overflow-hidden">
        <CardHeader className="border-b space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <CardTitle className="text-base flex items-center gap-2">
              <BellRing className="h-4 w-4 text-amber-500" /> Students with Pending Fees ({pendingItems.length})
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              <select
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="h-9 rounded-md border border-input bg-card px-2.5 text-xs"
              >
                <option value="all">All Classes</option>
                {availableCourses.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <Input
                placeholder="Section (e.g. A)"
                value={sectionFilter === 'all' ? '' : sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value || 'all')}
                className="h-9 w-28 text-xs"
              />
              <select
                value={urgencyFilter}
                onChange={(e) => setUrgencyFilter(e.target.value)}
                className="h-9 rounded-md border border-input bg-card px-2.5 text-xs"
              >
                <option value="all">All Due States</option>
                <option value="Overdue">Overdue</option>
                <option value="Due Today">Due Today</option>
                <option value="Approaching Due">Approaching (≤ 7 days)</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Upcoming">Upcoming</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              placeholder="Optional custom reminder note (appended with invoice # & balance)..."
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="flex-1 h-9 text-xs"
            />
            <Button size="sm" onClick={handleBulkSend} disabled={sending || selectedIds.length === 0}>
              {sending ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}
              Send Bulk Reminders ({selectedIds.length})
            </Button>
          </div>
        </CardHeader>

        {loading ? (
          <div className="p-12 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
        ) : pendingItems.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No pending fee balances match these filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-muted-foreground bg-muted/30 border-b">
                <tr>
                  <th className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === pendingItems.length && pendingItems.length > 0}
                      onChange={() =>
                        setSelectedIds(
                          selectedIds.length === pendingItems.length ? [] : pendingItems.map((i) => i.invoiceId)
                        )
                      }
                    />
                  </th>
                  <th className="px-4 py-3">Student &amp; Class</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Due Date &amp; Urgency</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {pendingItems.map((item) => (
                  <tr key={item.invoiceId} className="hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.invoiceId)}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(item.invoiceId)
                              ? prev.filter((id) => id !== item.invoiceId)
                              : [...prev, item.invoiceId]
                          )
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-sm">{item.student?.fullName}</div>
                      <div className="text-muted-foreground">
                        {item.student?.studentId} · {item.student?.course} {item.student?.section ? `Sec ${item.student.section}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-mono font-semibold">{item.invoiceNumber}</div>
                      <div className="text-muted-foreground">{item.title}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex items-center gap-2">
                        <span>{formatDate(item.dueDate)}</span>
                        <Badge variant={item.urgency === 'Overdue' ? 'destructive' : 'warning'}>{item.urgency}</Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-rose-600">
                      {formatCurrency(item.outstandingBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Reminder History */}
      <Card className="glass-card border-border/60">
        <CardHeader className="border-b pb-3">
          <CardTitle className="text-base">Reminder Dispatch History</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {history.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No reminders sent yet.</div>
          ) : (
            <div className="divide-y divide-border/50 max-h-72 overflow-y-auto">
              {history.map((log) => (
                <div key={log._id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-semibold">{log.studentId?.fullName}</span> ({log.invoiceId?.invoiceNumber}) ·{' '}
                    <Badge variant="outline" className="text-[10px]">{log.milestoneKey}</Badge>
                    <p className="text-muted-foreground mt-0.5">{log.message}</p>
                  </div>
                  <div className="text-right shrink-0 text-muted-foreground">
                    <div>{formatDateTime(log.sentAt)}</div>
                    <div>{log.recipientCount} recipient(s)</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default RemindersTab;

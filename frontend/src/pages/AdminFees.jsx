import { useState, useEffect } from 'react';
import { feesApi, studentApi } from '../api/studentApi';
import { formatCurrency } from '../components/fees/FeeShared';
import FeeStructuresTab from '../components/fees/FeeStructuresTab';
import InvoicesTab from '../components/fees/InvoicesTab';
import PendingVerificationTab from '../components/fees/PendingVerificationTab';
import PaymentsHistoryTab from '../components/fees/PaymentsHistoryTab';
import BankReconciliationTab from '../components/fees/BankReconciliationTab';
import RefundsTab from '../components/fees/RefundsTab';
import ConcessionsAndLateFeesTab from '../components/fees/ConcessionsAndLateFeesTab';
import RemindersTab from '../components/fees/RemindersTab';
import TestingPlaygroundTab from '../components/fees/TestingPlaygroundTab';
import { FinancialReportsView, SettingsAndPortalView } from '../components/fees/ReportsAndSettingsTab';
import {
  IndianRupee,
  CheckCircle2,
  Clock,
  AlertCircle,
  Layers,
  FileText,
  ShieldCheck,
  CreditCard,
  BarChart3,
  Settings,
  Scale,
  RotateCcw,
  Percent,
  BellRing,
  FlaskConical,
  LayoutDashboard,
} from 'lucide-react';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'pending', label: 'Pending Verification', icon: Clock },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'structures', label: 'Fee Structures', icon: Layers },
  { id: 'payments', label: 'Payment Records', icon: CreditCard },
  { id: 'reconciliation', label: 'Bank Reconciliation', icon: Scale },
  { id: 'refunds', label: 'Refunds', icon: RotateCcw },
  { id: 'adjustments', label: 'Discounts & Late Fees', icon: Percent },
  { id: 'reminders', label: 'Reminders', icon: BellRing },
  { id: 'playground', label: 'Testing Playground', icon: FlaskConical },
  { id: 'reports', label: 'Reports & Audit', icon: BarChart3 },
  { id: 'settings', label: 'UPI & Portal Settings', icon: Settings },
];

const AdminFees = ({ initialTab = 'overview', addToast }) => {
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [structures, setStructures] = useState([]);
  const [pendingPayments, setPendingPayments] = useState([]);
  const [clarificationCount, setClarificationCount] = useState(0);
  const [includeClarification, setIncludeClarification] = useState(false);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(true);
  const [reportFilters, setReportFilters] = useState({
    academicYear: 'all',
    course: 'all',
    invoiceStatus: 'all',
    paymentStatus: 'all',
    startDate: '',
    endDate: '',
  });
  const [courses, setCourses] = useState([]);

  useEffect(() => {
    fetchStructures();
    fetchCourses();
  }, []);

  useEffect(() => {
    fetchPending(includeClarification);
  }, [includeClarification]);

  useEffect(() => {
    fetchSummaryReport(reportFilters);
  }, [reportFilters]);

  const fetchCourses = async () => {
    try {
      const res = await studentApi.getStats();
      setCourses(Object.keys(res.data?.byCourse || {}));
    } catch {
      // ignore fallback to default courses
    }
  };

  const fetchStructures = async () => {
    try {
      const res = await feesApi.getStructures({ limit: 100 });
      setStructures(res.data.structures || []);
    } catch {
      addToast('Failed to load fee structures', 'error');
    }
  };

  const fetchPending = async (withClarification = includeClarification) => {
    setPendingLoading(true);
    try {
      const res = await feesApi.getPendingPayments({
        limit: 100,
        includeClarification: withClarification ? 'true' : 'false',
      });
      setPendingPayments(res.data.payments || []);
      setClarificationCount(res.data.clarificationCount || 0);
    } catch {
      addToast('Failed to load pending verification queue', 'error');
    } finally {
      setPendingLoading(false);
    }
  };

  const fetchSummaryReport = async (filters = reportFilters) => {
    setReportLoading(true);
    try {
      const params = {};
      Object.entries(filters).forEach(([k, v]) => {
        if (v && v !== 'all') params[k] = v;
      });
      const res = await feesApi.getSummaryReport(params);
      setReport(res.data);
    } catch {
      addToast('Failed to load financial summary', 'error');
    } finally {
      setReportLoading(false);
    }
  };

  const refreshAllFinancialData = () => {
    fetchPending(includeClarification);
    fetchSummaryReport(reportFilters);
  };

  const summary = report?.summary || {
    totalInvoicedAmount: 0,
    totalApprovedCollections: 0,
    totalRefunds: 0,
    netCollectionsAfterRefunds: 0,
    totalOutstandingBalance: 0,
    pendingVerificationAmount: 0,
    pendingVerificationCount: 0,
    overdueInvoicesCount: 0,
    overdueAmount: 0,
    collectionPercentage: 0,
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pt-1">
        <div>
          <h2 className="text-3xl font-display font-bold tracking-tight">Fee Management &amp; Financial Operations</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Structures, invoices, manual UPI verification, bank CSV reconciliation, refunds, concessions, reminders, and analytics.
          </p>
        </div>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="kpi-card p-4">
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Invoiced</span>
            <IndianRupee className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-display font-bold">{formatCurrency(summary.totalInvoicedAmount)}</div>
          <p className="text-xs text-muted-foreground mt-1">{summary.totalInvoices || 0} active invoice(s)</p>
        </div>

        <div className="kpi-card p-4">
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Net Collected</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">
            {formatCurrency(summary.netCollectionsAfterRefunds)}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Gross {formatCurrency(summary.totalApprovedCollections)} · Refunds {formatCurrency(summary.totalRefunds)}
          </p>
        </div>

        <div className="kpi-card p-4">
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Outstanding</span>
            <AlertCircle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-2xl font-display font-bold">{formatCurrency(summary.totalOutstandingBalance)}</div>
          <p className="text-xs text-rose-600 mt-1">
            {summary.overdueInvoicesCount || 0} overdue ({formatCurrency(summary.overdueAmount)})
          </p>
        </div>

        <div
          onClick={() => setActiveTab('pending')}
          className="kpi-card p-4 cursor-pointer border-amber-500/30 bg-amber-500/5"
        >
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Pending Review
            </span>
            <ShieldCheck className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-display font-bold text-amber-600 dark:text-amber-400">
            {formatCurrency(summary.pendingVerificationAmount)}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {summary.pendingVerificationCount || 0} pending · {clarificationCount} clarification
          </p>
        </div>

        <div className="kpi-card p-4">
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Collection Rate</span>
            <BarChart3 className="h-4 w-4 text-primary" />
          </div>
          <div className="text-2xl font-display font-bold text-primary">{summary.collectionPercentage || 0}%</div>
          <p className="text-xs text-muted-foreground mt-1">
            Rejected submissions: {summary.rejectedPaymentsCount || 0}
          </p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-border/60">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors ${
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {id === 'pending' && (summary.pendingVerificationCount || 0) > 0 && (
                <span
                  className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {summary.pendingVerificationCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'overview' && (
        <FinancialReportsView
          report={report}
          loading={reportLoading}
          filters={reportFilters}
          onFiltersChange={setReportFilters}
          structures={structures}
          courses={courses}
          addToast={addToast}
        />
      )}

      {activeTab === 'pending' && (
        <PendingVerificationTab
          pendingPayments={pendingPayments}
          clarificationCount={clarificationCount}
          includeClarification={includeClarification}
          onToggleIncludeClarification={setIncludeClarification}
          loading={pendingLoading}
          onActionComplete={refreshAllFinancialData}
          addToast={addToast}
        />
      )}

      {activeTab === 'invoices' && (
        <InvoicesTab
          structures={structures}
          courses={courses}
          onRefreshSummary={refreshAllFinancialData}
          addToast={addToast}
        />
      )}

      {activeTab === 'structures' && (
        <FeeStructuresTab
          structures={structures}
          courses={courses}
          onRefresh={fetchStructures}
          addToast={addToast}
        />
      )}

      {activeTab === 'payments' && <PaymentsHistoryTab addToast={addToast} />}

      {activeTab === 'reconciliation' && (
        <BankReconciliationTab onDataChanged={refreshAllFinancialData} addToast={addToast} />
      )}

      {activeTab === 'refunds' && (
        <RefundsTab onDataChanged={refreshAllFinancialData} addToast={addToast} />
      )}

      {activeTab === 'adjustments' && (
        <ConcessionsAndLateFeesTab
          structures={structures}
          courses={courses}
          onDataChanged={refreshAllFinancialData}
          addToast={addToast}
        />
      )}

      {activeTab === 'reminders' && <RemindersTab courses={courses} addToast={addToast} />}

      {activeTab === 'playground' && <TestingPlaygroundTab addToast={addToast} />}

      {activeTab === 'reports' && (
        <FinancialReportsView
          report={report}
          loading={reportLoading}
          filters={reportFilters}
          onFiltersChange={setReportFilters}
          structures={structures}
          courses={courses}
          addToast={addToast}
        />
      )}

      {activeTab === 'settings' && <SettingsAndPortalView addToast={addToast} />}
    </div>
  );
};

export default AdminFees;

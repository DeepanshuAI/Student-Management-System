import { useState, useEffect } from 'react';
import { feesApi } from '../../api/studentApi';
import { Badge } from '../ui/badge';
import { Loader2, ImageOff } from 'lucide-react';

export const DEFAULT_COURSES = [
  '1st',
  '2nd',
  '3rd',
  '4th',
  '5th',
  '6th',
  '7th',
  '8th',
  '9th',
  '10th',
];

export const formatCurrency = (amount) => {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const formatDate = (dateVal) => {
  if (!dateVal) return '—';
  return new Date(dateVal).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
};

export const formatDateTime = (dateVal) => {
  if (!dateVal) return '—';
  return new Date(dateVal).toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const FeeStatusBadge = ({ status }) => {
  const map = {
    Paid: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    Approved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    Completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    Matched: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    'Manually Linked': 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
    'Partially Paid': 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
    'Pending Verification': 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    Requested: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    'Needs Clarification': 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30',
    'Unmatched Bank Credit': 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    Unpaid: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    Overdue: 'bg-destructive/15 text-destructive border-destructive/30',
    Rejected: 'bg-destructive/15 text-destructive border-destructive/30',
    Failed: 'bg-destructive/15 text-destructive border-destructive/30',
    'Gateway Created': 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    'Gateway Authorized': 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    Created: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    Authorized: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    Captured: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    Refunded: 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30',
    Discrepancy: 'bg-destructive/15 text-destructive border-destructive/30',
    Cancelled: 'bg-muted text-muted-foreground border-border',
  };
  return (
    <Badge variant="outline" className={`whitespace-nowrap font-medium ${map[status] || ''}`}>
      {status}
    </Badge>
  );
};

export const downloadBlobFile = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/**
 * Fetches a protected binary image endpoint using the authenticated Axios client
 * so JWT headers are always sent and no credentials appear in URLs.
 */
export const ProtectedEvidenceImage = ({ paymentId, type = 'payment', alt = 'Payment evidence', className = '' }) => {
  const [objectUrl, setObjectUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let currentUrl = null;
    setLoading(true);
    setFailed(false);

    const fetchImage = async () => {
      try {
        const res =
          type === 'school_qr'
            ? await feesApi.getSchoolQrImageBlob()
            : await feesApi.getPaymentEvidenceBlob(paymentId);
        if (!active) return;
        currentUrl = URL.createObjectURL(res.data);
        setObjectUrl(currentUrl);
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };

    if (type === 'school_qr' || paymentId) {
      fetchImage();
    } else {
      setLoading(false);
      setFailed(true);
    }

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [paymentId, type]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-border/60 bg-muted/30 p-8 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-primary mb-2" />
        <span className="text-xs">Loading image...</span>
      </div>
    );
  }

  if (failed || !objectUrl) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/70 bg-muted/20 p-8 text-muted-foreground">
        <ImageOff className="h-7 w-7 mb-2 opacity-60" />
        <span className="text-xs">Image unavailable</span>
      </div>
    );
  }

  return <img src={objectUrl} alt={alt} className={className} />;
};

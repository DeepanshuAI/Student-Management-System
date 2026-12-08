import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'https://student-management-system-2-58fe.onrender.com/api',
});

// Separate unauthenticated client for Shareable Third-Party Payment Links (/pay/:token)
const publicApi = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'https://student-management-system-2-58fe.onrender.com/api',
});

// ── Request Interceptor: Attach JWT ──────────────────────────────────────────
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ── Response Interceptor: Handle 401 (expired / invalid token) ───────────────
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Clear stale token
      localStorage.removeItem('token');
      // Notify AuthContext / App to reset auth state
      window.dispatchEvent(new CustomEvent('auth:logout', { detail: { reason: 'token_expired' } }));
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  login:         (credentials) => api.post('/auth/login', credentials),
  getMe:         ()            => api.get('/auth/me'),
  getDemoStatus: ()            => publicApi.get('/auth/demo/status'),
  getDemoOptions:()            => publicApi.get('/auth/demo/options'),
  demoLogin:     (payload)     => publicApi.post('/auth/demo-login', payload),
};

export const studentApi = {
  getAll:          (params)         => api.get('/students', { params }),
  getStats:        ()               => api.get('/students/stats'),
  getById:         (id)             => api.get(`/students/${id}`),
  create:          (data)           => api.post('/students', data),
  bulkImport:      (students)       => api.post('/students/bulk', { students }),
  update:          (id, data)       => api.put(`/students/${id}`, data),
  delete:          (id)             => api.delete(`/students/${id}`),
  uploadPhoto:     (id, formData)   => api.post(`/students/${id}/photo`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  uploadDocument:  (id, formData)   => api.post(`/students/${id}/documents`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
};

export const attendanceApi = {
  get:          (course, date, section) => api.get('/attendance', { params: { course, date, ...(section ? { section } : {}) } }),
  getForStudent:(studentId)             => api.get(`/attendance/student/${studentId}`),
  save:         (payload)               => api.post('/attendance', payload),
};

export const gradesApi = {
  getBatch:     (semester, subject, extra = {}) => api.get('/grades/batch', { params: { semester, subject, ...extra } }),
  saveBatch:    (payload)           => api.post('/grades/batch', payload),
  getForStudent:(studentId)         => api.get(`/grades/${studentId}`),
  addGrade:     (studentId, data)   => api.post(`/grades/${studentId}`, data),
  deleteGrade:  (gradeId)           => api.delete(`/grades/${gradeId}`),
};

export const schoolApi = {
  getClasses:              (params)       => api.get('/school/classes', { params }),
  updateClassConfig:       (level, data)  => api.put(`/school/classes/${level}`, data),
  getTeachers:             ()             => api.get('/school/teachers'),
  updateTeacherAssignments:(id, data)     => api.put(`/school/teachers/${id}/assignments`, data),
};

export const feesApi = {
  // Fee Structures
  getStructures:        (params)     => api.get('/fees/structures', { params }),
  createStructure:      (data)       => api.post('/fees/structures', data),
  updateStructure:      (id, data)   => api.put(`/fees/structures/${id}`, data),
  toggleStructureStatus:(id, data)   => api.patch(`/fees/structures/${id}/status`, data),
  deleteStructure:      (id)         => api.delete(`/fees/structures/${id}`),

  // Invoices & Concessions
  createInvoice:        (data)       => api.post('/fees/invoices', data),
  createBulkInvoices:   (data)       => api.post('/fees/invoices/bulk', data),
  getInvoices:          (params)     => api.get('/fees/invoices', { params }),
  getInvoiceById:       (id)         => api.get(`/fees/invoices/${id}`),
  downloadInvoicePdf:   (id)         => api.get(`/fees/invoices/${id}/pdf`, { responseType: 'blob' }),
  applyConcession:      (id, data)   => api.post(`/fees/invoices/${id}/concessions`, data),
  cancelInvoice:        (id, data)   => api.patch(`/fees/invoices/${id}/cancel`, data),
  getStudentInvoices:   (studentId)  => api.get(`/fees/students/${studentId}/invoices`),
  getInvoicePaymentInfo:(id, amount) => api.get(`/fees/invoices/${id}/payment-info`, { params: amount ? { amount } : {} }),

  // Late Fee Policies
  getLateFeePolicies:   ()           => api.get('/fees/late-fee-policies'),
  createLateFeePolicy:  (data)       => api.post('/fees/late-fee-policies', data),
  toggleLateFeePolicy:  (id)         => api.patch(`/fees/late-fee-policies/${id}/status`),
  previewLateFee:       (policyId)   => api.post(`/fees/late-fee-policies/${policyId}/preview`),
  applyLateFees:        (policyId, data) => api.post(`/fees/late-fee-policies/${policyId}/apply`, data),

  // Payments, Clarification & Verification
  submitPayment:        (formData)   => api.post('/fees/payments/submit', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  getPendingPayments:   (params)     => api.get('/fees/payments/pending', { params }),
  getAllPayments:        (params)     => api.get('/fees/payments', { params }),
  getPaymentById:       (id)         => api.get(`/fees/payments/${id}`),
  getStudentPayments:   (studentId)  => api.get(`/fees/students/${studentId}/payments`),
  requestClarification: (id, data)   => api.patch(`/fees/payments/${id}/request-clarification`, data),
  submitClarification:  (id, formData) => api.patch(`/fees/payments/${id}/clarify`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  approvePayment:       (id, data)   => api.patch(`/fees/payments/${id}/approve`, data),
  rejectPayment:        (id, data)   => api.patch(`/fees/payments/${id}/reject`, data),
  getPaymentEvidenceBlob:(id)        => api.get(`/fees/payments/${id}/evidence`, { responseType: 'blob' }),

  // Receipts
  searchReceipts:       (params)     => api.get('/fees/receipts/search', { params }),
  downloadReceiptPdf:   (paymentId)  => api.get(`/fees/receipts/${paymentId}`, { responseType: 'blob' }),

  // Bank Reconciliation
  previewBankCsv:       (formData)   => api.post('/fees/reconciliation/preview-csv', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  importBankStatement:  (formData)   => api.post('/fees/reconciliation/import', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  getReconciliationDashboard: (params) => api.get('/fees/reconciliation/dashboard', { params }),
  confirmMatchedTx:     (txId, data) => api.post(`/fees/reconciliation/transactions/${txId}/confirm-match`, data),
  linkUnmatchedTx:      (txId, data) => api.post(`/fees/reconciliation/transactions/${txId}/link-invoice`, data),
  resolveDiscrepancy:   (txId, data) => api.patch(`/fees/reconciliation/transactions/${txId}/resolve`, data),
  exportReconciliationCsv: (params)  => api.get('/fees/reconciliation/export', { params, responseType: 'blob' }),

  // Refunds & Reversals
  getRefunds:           (params)     => api.get('/fees/refunds', { params }),
  createRefund:         (data)       => api.post('/fees/refunds', data),
  approveRefund:        (id)         => api.patch(`/fees/refunds/${id}/approve`),
  rejectRefund:         (id, data)   => api.patch(`/fees/refunds/${id}/reject`, data),
  completeRefund:       (id, data)   => api.patch(`/fees/refunds/${id}/complete`, data),

  // Reminders
  getReminderPolicy:    ()           => api.get('/fees/reminders/policy'),
  updateReminderPolicy: (data)       => api.put('/fees/reminders/policy', data),
  getPendingReminderStudents: (params) => api.get('/fees/reminders/pending-students', { params }),
  sendBulkReminders:    (data)       => api.post('/fees/reminders/send-bulk', data),
  runDueReminderCheck:  ()           => api.post('/fees/reminders/run-due-check'),
  getReminderHistory:   ()           => api.get('/fees/reminders/history'),

  // Settings
  getSettings:          ()           => api.get('/fees/settings'),
  updateSettings:       (data)       => api.put('/fees/settings', data),
  uploadSchoolQrImage:  (formData)   => api.post('/fees/settings/qr-image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  getSchoolQrImageBlob: ()           => api.get('/fees/settings/qr-image', { responseType: 'blob' }),

  // Reports, Audit Logs & Exports
  getSummaryReport:     (params)     => api.get('/fees/reports/summary', { params }),
  exportReportCsv:      (params)     => api.get('/fees/reports/export', { params, responseType: 'blob' }),
  getAuditLogs:         (params)     => api.get('/fees/audit-logs', { params }),
  exportInvoicesCsv:    (params)     => api.get('/fees/export/invoices', { params, responseType: 'blob' }),
  exportPaymentsCsv:    (params)     => api.get('/fees/export/payments', { params, responseType: 'blob' }),

  // Portal User Linking
  getMyStudents:        ()           => api.get('/fees/my-students'),
  getPortalUsers:       ()           => api.get('/fees/portal-users'),
  createPortalUser:     (data)       => api.post('/fees/portal-users', data),
  updatePortalUserLinks:(userId, data) => api.patch(`/fees/portal-users/${userId}/links`, data),

  // Razorpay Online Payment Gateway & Shareable Third-Party Payment Links
  getRazorpayStatus:    ()           => api.get('/fees/razorpay/status'),
  createRazorpayOrder:  (data)       => api.post('/fees/razorpay/create-order', data),
  verifyRazorpayPayment:(data)       => api.post('/fees/razorpay/verify', data),
  markRazorpayAttemptFailed: (data)  => api.post('/fees/razorpay/mark-failed', data),

  createPaymentLink:    (invoiceId, data) => api.post(`/fees/invoices/${invoiceId}/payment-link`, data),
  getInvoicePaymentLinks:(invoiceId) => api.get(`/fees/invoices/${invoiceId}/payment-links`),
  revokePaymentLink:    (linkId)     => api.delete(`/fees/payment-links/${linkId}`),

  // Public Unauthenticated Payment Link Endpoints
  getPublicPayLink:     (token)      => publicApi.get(`/fees/public/pay/${token}`),
  createPublicPayOrder: (token, data)=> publicApi.post(`/fees/public/pay/${token}/create-order`, data),
  verifyPublicPayOrder: (token, data)=> publicApi.post(`/fees/public/pay/${token}/verify`, data),
  downloadPublicPayReceipt: (token, paymentId) =>
    publicApi.get(`/fees/public/pay/${token}/receipt/${paymentId}`, { responseType: 'blob' }),

  // Admin Test-Mode Payment Playground (Blocked in Live Mode)
  getPlaygroundStatus:  ()           => api.get('/fees/playground/status'),
  getPlaygroundTransactions: (params)=> api.get('/fees/playground/transactions', { params }),
  createPlaygroundOrder:(data)       => api.post('/fees/playground/create-order', data),
  verifyPlaygroundPayment: (data)    => api.post('/fees/playground/verify', data),
  recordPlaygroundFailure: (data)    => api.post('/fees/playground/mark-failed', data),
  simulatePlaygroundWebhook: (data)  => api.post('/fees/playground/simulate-webhook', data),
  downloadPlaygroundReceiptPdf: (id) => api.get(`/fees/playground/receipt/${id}`, { responseType: 'blob' }),
};

export const notificationsApi = {
  getAll:      ()   => api.get('/fees/notifications'),
  markRead:    (id) => api.patch(`/fees/notifications/${id}/read`),
  markAllRead: ()   => api.patch('/fees/notifications/read-all'),
};

// ── Utility: Decode JWT payload without verifying signature ───────────────────
// Used client-side only to check expiry before making a request.
export const decodeToken = (token) => {
  try {
    const payload = token.split('.')[1];
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
};

export const isTokenExpired = (token) => {
  const decoded = decodeToken(token);
  if (!decoded?.exp) return true;
  // Add 10-second buffer so we don't try an expired token at the last moment
  return decoded.exp * 1000 < Date.now() + 10_000;
};

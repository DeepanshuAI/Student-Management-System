const express = require('express');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { uploadEvidenceMemory } = require('../utils/evidenceStorage');
const feeController = require('../controllers/feeController');
const reconciliationController = require('../controllers/reconciliationController');
const refundController = require('../controllers/refundController');
const adjustmentController = require('../controllers/adjustmentController');
const reminderController = require('../controllers/reminderController');
const reportController = require('../controllers/reportController');
const razorpayController = require('../controllers/razorpayController');
const paymentLinkController = require('../controllers/paymentLinkController');
const playgroundController = require('../controllers/playgroundController');

const router = express.Router();

// ── Public Third-Party Shareable Payment Link Routes (NO Login Required) ─────
router.get('/public/pay/:token', paymentLinkController.getPublicPaymentDetails);
router.post('/public/pay/:token/create-order', paymentLinkController.createPublicPaymentOrder);
router.post('/public/pay/:token/verify', paymentLinkController.verifyPublicPayment);
router.get('/public/pay/:token/receipt/:paymentId', paymentLinkController.downloadPublicLinkReceipt);

// All remaining fee management endpoints require a valid authenticated JWT
router.use(authenticateToken);

// ── Razorpay Online Payment Gateway & Shareable Links ─────────────────────────
router.get('/razorpay/status', requireRole(['admin', 'parent', 'student']), razorpayController.getGatewayStatus);
router.post('/razorpay/create-order', requireRole(['admin', 'parent', 'student']), razorpayController.createOrder);
router.post('/razorpay/verify', requireRole(['admin', 'parent', 'student']), razorpayController.verifyCheckoutPayment);
router.post('/razorpay/mark-failed', requireRole(['admin', 'parent', 'student']), razorpayController.markAttemptFailed);

router.post('/invoices/:id/payment-link', requireRole(['admin']), paymentLinkController.createPaymentLink);
router.get('/invoices/:id/payment-links', requireRole(['admin']), paymentLinkController.getInvoicePaymentLinks);
router.delete('/payment-links/:linkId', requireRole(['admin']), paymentLinkController.revokePaymentLink);

// ── Admin Payment Testing Playground (Strictly Blocked in Live Mode) ──────────
router.get('/playground/status', requireRole(['admin']), playgroundController.getPlaygroundStatus);
router.get('/playground/transactions', requireRole(['admin']), playgroundController.getPlaygroundTransactions);
router.post('/playground/create-order', requireRole(['admin']), playgroundController.createPlaygroundOrder);
router.post('/playground/verify', requireRole(['admin']), playgroundController.verifyPlaygroundPayment);
router.post('/playground/mark-failed', requireRole(['admin']), playgroundController.recordPlaygroundFailure);
router.post('/playground/simulate-webhook', requireRole(['admin']), playgroundController.simulatePlaygroundWebhookCheck);
router.get('/playground/receipt/:id', requireRole(['admin']), playgroundController.downloadPlaygroundReceiptPdf);

// ── Fee Structures (Admin Only) ───────────────────────────────────────────────
router.get('/structures', requireRole(['admin']), feeController.getFeeStructures);
router.post('/structures', requireRole(['admin']), feeController.createFeeStructure);
router.put('/structures/:id', requireRole(['admin']), feeController.updateFeeStructure);
router.patch('/structures/:id/status', requireRole(['admin']), feeController.toggleFeeStructureStatus);
router.delete('/structures/:id', requireRole(['admin']), feeController.deleteFeeStructure);

// ── Invoices ──────────────────────────────────────────────────────────────────
router.post('/invoices/bulk', requireRole(['admin']), feeController.createBulkInvoices);
router.post('/invoices', requireRole(['admin']), feeController.createInvoice);
router.get('/invoices', requireRole(['admin']), feeController.getInvoices);
router.get('/invoices/:id/pdf', requireRole(['admin', 'parent', 'student']), feeController.downloadInvoicePdf);
router.get('/invoices/:id/payment-info', requireRole(['admin', 'parent', 'student']), feeController.getInvoicePaymentInfo);
router.post('/invoices/:id/concessions', requireRole(['admin']), adjustmentController.applyInvoiceConcession);
router.patch('/invoices/:id/cancel', requireRole(['admin']), feeController.cancelInvoice);
router.get('/invoices/:id', requireRole(['admin', 'parent', 'student']), feeController.getInvoiceById);
router.get('/students/:studentId/invoices', requireRole(['admin', 'parent', 'student']), feeController.getStudentInvoices);

// ── Late Fee Policies (Admin Only) ────────────────────────────────────────────
router.get('/late-fee-policies', requireRole(['admin']), adjustmentController.getLateFeePolicies);
router.post('/late-fee-policies', requireRole(['admin']), adjustmentController.createLateFeePolicy);
router.patch('/late-fee-policies/:id/status', requireRole(['admin']), adjustmentController.toggleLateFeePolicy);
router.post('/late-fee-policies/:policyId/preview', requireRole(['admin']), adjustmentController.previewLateFeeForPolicy);
router.post('/late-fee-policies/:policyId/apply', requireRole(['admin']), adjustmentController.applyLateFeesConfirmed);

// ── Payments, Clarification & Manual Verification ─────────────────────────────
router.post(
  '/payments/submit',
  requireRole(['admin', 'parent', 'student']),
  uploadEvidenceMemory.single('screenshot'),
  feeController.submitPayment
);
router.get('/payments/pending', requireRole(['admin']), feeController.getPendingPayments);
router.get('/payments', requireRole(['admin']), feeController.getAllPayments);
router.get('/payments/:id/evidence', requireRole(['admin', 'parent', 'student']), feeController.getPaymentEvidence);
router.patch('/payments/:id/request-clarification', requireRole(['admin']), feeController.requestPaymentClarification);
router.patch(
  '/payments/:id/clarify',
  requireRole(['admin', 'parent', 'student']),
  uploadEvidenceMemory.single('screenshot'),
  feeController.submitPaymentClarification
);
router.patch('/payments/:id/approve', requireRole(['admin']), feeController.approvePayment);
router.patch('/payments/:id/reject', requireRole(['admin']), feeController.rejectPayment);
router.get('/payments/:id', requireRole(['admin', 'parent', 'student']), feeController.getPaymentById);
router.get('/students/:studentId/payments', requireRole(['admin', 'parent', 'student']), feeController.getStudentPayments);

// ── Digital Receipts (PDF & Search) ───────────────────────────────────────────
router.get('/receipts/search', requireRole(['admin']), feeController.searchReceipts);
router.get('/receipts/:paymentId', requireRole(['admin', 'parent', 'student']), feeController.downloadReceiptPdf);

// ── Bank Statement Reconciliation (Admin Only) ────────────────────────────────
router.post(
  '/reconciliation/preview-csv',
  requireRole(['admin']),
  reconciliationController.uploadCsvMiddleware,
  reconciliationController.previewBankCsv
);
router.post(
  '/reconciliation/import',
  requireRole(['admin']),
  reconciliationController.uploadCsvMiddleware,
  reconciliationController.importBankStatement
);
router.get('/reconciliation/dashboard', requireRole(['admin']), reconciliationController.getReconciliationDashboard);
router.get('/reconciliation/export', requireRole(['admin']), reconciliationController.exportReconciliationCsv);
router.post(
  '/reconciliation/transactions/:txId/confirm-match',
  requireRole(['admin']),
  reconciliationController.confirmMatchedTransaction
);
router.post(
  '/reconciliation/transactions/:txId/link-invoice',
  requireRole(['admin']),
  reconciliationController.linkUnmatchedCreditToInvoice
);
router.patch(
  '/reconciliation/transactions/:txId/resolve',
  requireRole(['admin']),
  reconciliationController.resolveDiscrepancy
);

// ── Refunds & Reversals (Admin Only) ──────────────────────────────────────────
router.get('/refunds', requireRole(['admin']), refundController.getRefunds);
router.post('/refunds', requireRole(['admin']), refundController.createRefundRequest);
router.patch('/refunds/:id/approve', requireRole(['admin']), refundController.approveRefundRequest);
router.patch('/refunds/:id/reject', requireRole(['admin']), refundController.rejectRefundRequest);
router.patch('/refunds/:id/complete', requireRole(['admin']), refundController.completeRefund);

// ── Due Dates & Payment Reminders (Admin Only) ────────────────────────────────
router.get('/reminders/policy', requireRole(['admin']), reminderController.getReminderPolicy);
router.put('/reminders/policy', requireRole(['admin']), reminderController.updateReminderPolicy);
router.get('/reminders/pending-students', requireRole(['admin']), reminderController.getPendingFeeStudents);
router.post('/reminders/send-bulk', requireRole(['admin']), reminderController.sendBulkReminders);
router.post('/reminders/run-due-check', requireRole(['admin']), reminderController.runDueMilestoneCheck);
router.get('/reminders/history', requireRole(['admin']), reminderController.getReminderHistory);

// ── School Fee Settings & UPI QR ──────────────────────────────────────────────
router.get('/settings/qr-image', requireRole(['admin', 'parent', 'student']), feeController.getSchoolQrImage);
router.post(
  '/settings/qr-image',
  requireRole(['admin']),
  uploadEvidenceMemory.single('qrImage'),
  feeController.uploadSchoolQrImage
);
router.get('/settings', requireRole(['admin', 'parent', 'student']), feeController.getFeeSettings);
router.put('/settings', requireRole(['admin']), feeController.updateFeeSettings);

// ── Financial Reports, Audit Logs & CSV Exports (Admin Only) ──────────────────
router.get('/reports/summary', requireRole(['admin']), reportController.getFinancialSummaryReport);
router.get('/reports/export', requireRole(['admin']), reportController.exportReportCsv);
router.get('/audit-logs', requireRole(['admin']), reportController.getAuditLogs);
router.get('/export/invoices', requireRole(['admin']), feeController.exportInvoicesCsv);
router.get('/export/payments', requireRole(['admin']), feeController.exportPaymentsCsv);

// ── Parent/Student Portal Linking & Notifications ─────────────────────────────
router.get('/my-students', requireRole(['admin', 'parent', 'student']), feeController.getMyLinkedStudents);
router.get('/portal-users', requireRole(['admin']), feeController.getPortalUsers);
router.post('/portal-users', requireRole(['admin']), feeController.createPortalUser);
router.patch('/portal-users/:userId/links', requireRole(['admin']), feeController.updatePortalUserLinks);

router.get('/notifications', feeController.getNotifications);
router.patch('/notifications/read-all', feeController.markAllNotificationsRead);
router.patch('/notifications/:id/read', feeController.markNotificationRead);

module.exports = router;

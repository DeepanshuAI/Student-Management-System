const mongoose = require('mongoose');

const feeAuditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
    },
    actorEmail: {
      type: String,
      required: true,
    },
    actorRole: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      required: true,
      enum: [
        'STRUCTURE_CREATED',
        'STRUCTURE_UPDATED',
        'STRUCTURE_TOGGLED',
        'STRUCTURE_DELETED',
        'INVOICE_CREATED',
        'INVOICE_BULK_CREATED',
        'INVOICE_CANCELLED',
        'CONCESSION_APPLIED',
        'LATE_FEE_POLICY_CREATED',
        'LATE_FEE_POLICY_UPDATED',
        'LATE_FEE_APPLIED',
        'PAYMENT_SUBMITTED',
        'PAYMENT_CLARIFICATION_REQUESTED',
        'PAYMENT_CLARIFICATION_SUBMITTED',
        'PAYMENT_APPROVED',
        'PAYMENT_REJECTED',
        'RAZORPAY_ORDER_CREATED',
        'RAZORPAY_PAYMENT_VERIFIED',
        'RAZORPAY_PAYMENT_CAPTURED',
        'RAZORPAY_PAYMENT_FAILED',
        'RAZORPAY_WEBHOOK_PROCESSED',
        'RAZORPAY_OVERPAYMENT_REVIEW',
        'RAZORPAY_REFUND_WEBHOOK',
        'PAYMENT_LINK_CREATED',
        'PAYMENT_LINK_REVOKED',
        'PLAYGROUND_TEST_RUN',
        'REFUND_REQUESTED',
        'REFUND_APPROVED',
        'REFUND_REJECTED',
        'REFUND_COMPLETED',
        'BANK_STATEMENT_IMPORTED',
        'RECONCILIATION_MATCH_CONFIRMED',
        'RECONCILIATION_MANUAL_LINK',
        'RECONCILIATION_DISCREPANCY_RESOLVED',
        'REMINDER_SENT',
        'REMINDER_POLICY_UPDATED',
        'SETTINGS_UPDATED',
        'PORTAL_USER_LINKED',
      ],
    },
    entityType: {
      type: String,
      required: true,
      enum: [
        'FeeStructure',
        'Invoice',
        'Payment',
        'FeeSettings',
        'User',
        'Refund',
        'BankStatement',
        'BankTransaction',
        'LateFeePolicy',
        'ReminderPolicy',
        'FeeReminderLog',
        'PaymentLink',
        'RazorpayWebhookEvent',
        'PlaygroundTransaction',
      ],
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    ipAddress: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

feeAuditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
feeAuditLogSchema.index({ action: 1, createdAt: -1 });

module.exports = mongoose.model('FeeAuditLog', feeAuditLogSchema);

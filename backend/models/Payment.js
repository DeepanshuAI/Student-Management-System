const mongoose = require('mongoose');
const { toPaise, paiseToRupees } = require('../utils/money');

const submissionHistorySchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    action: {
      type: String,
      enum: [
        'SUBMITTED',
        'CLARIFICATION_REQUESTED',
        'RESUBMITTED_WITH_CLARIFICATION',
        'APPROVED',
        'REJECTED',
        'RECONCILED_MANUAL_LINK',
        'GATEWAY_ORDER_CREATED',
        'GATEWAY_AUTHORIZED',
        'GATEWAY_CAPTURED',
        'GATEWAY_FAILED',
        'WEBHOOK_CONFIRMED',
      ],
      required: true,
    },
    amount: { type: Number, required: true },
    amountPaise: { type: Number, required: true },
    transactionReference: { type: String, default: '' },
    paymentDate: { type: Date, required: true },
    evidenceId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentEvidence' },
    remarks: { type: String, default: '' },
    note: { type: String, default: '' },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorRole: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    paymentReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    receiptNumber: {
      type: String,
      trim: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: [true, 'Student is required'],
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: [true, 'Invoice is required'],
    },
    amount: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [1, 'Payment amount must be at least 1'],
    },
    amountPaise: {
      type: Number,
      min: 100,
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundedAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentSource: {
      type: String,
      enum: ['manual_upi', 'razorpay', 'bank_reconciliation'],
      default: 'manual_upi',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: {
        values: ['UPI', 'Razorpay', 'Card', 'NetBanking', 'Wallet', 'EMI'],
        message: 'Unsupported payment method',
      },
      default: 'UPI',
      required: true,
    },
    transactionReference: {
      type: String,
      required: [
        function () {
          return this.paymentSource !== 'razorpay';
        },
        'UPI transaction reference (UTR) is required',
      ],
      trim: true,
      uppercase: true,
      default: undefined,
      validate: {
        validator(val) {
          if (val === undefined || val === null || val === '') {
            return this.paymentSource === 'razorpay';
          }
          return /^[A-Z0-9_-]{8,35}$/.test(String(val));
        },
        message: 'UTR / transaction reference must be 8–35 alphanumeric characters',
      },
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
      trim: true,
    },
    isTest: {
      type: Boolean,
      default: false,
      index: true,
    },
    gatewayProvider: {
      type: String,
      enum: ['none', 'razorpay'],
      default: 'none',
    },
    gatewayMode: {
      type: String,
      enum: ['none', 'test', 'live'],
      default: 'none',
    },
    gatewayOrderId: {
      type: String,
      trim: true,
      default: undefined,
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
      default: undefined,
    },
    gatewaySignature: {
      type: String,
      trim: true,
      default: '',
    },
    gatewaySignatureVerified: {
      type: Boolean,
      default: false,
    },
    webhookVerified: {
      type: Boolean,
      default: false,
    },
    gatewayMethod: {
      type: String,
      trim: true,
      default: '',
    },
    gatewayMethodDetails: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    gatewayStatus: {
      type: String,
      trim: true,
      default: '',
    },
    settlementStatus: {
      type: String,
      enum: [
        'Not Applicable',
        'Awaiting Verification',
        'Captured Pending Settlement',
        'Settled',
        'Failed',
        'Rejected',
      ],
      default: 'Awaiting Verification',
    },
    gatewayFeePaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    gatewayTaxPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    capturedAt: {
      type: Date,
      default: null,
    },
    settledAt: {
      type: Date,
      default: null,
    },
    failureCode: {
      type: String,
      trim: true,
      default: '',
    },
    failureDescription: {
      type: String,
      trim: true,
      default: '',
    },
    paymentDate: {
      type: Date,
      required: [true, 'Payment date is required'],
    },
    paymentScreenshotUrl: {
      type: String,
      trim: true,
      default: '',
    },
    evidenceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PaymentEvidence',
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    status: {
      type: String,
      enum: {
        values: [
          'Pending Verification',
          'Needs Clarification',
          'Approved',
          'Rejected',
          'Gateway Created',
          'Gateway Authorized',
          'Failed',
          'Cancelled',
        ],
        message: 'Invalid payment status',
      },
      default: 'Pending Verification',
    },
    clarificationMessage: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    clarificationRequestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    clarificationRequestedAt: {
      type: Date,
    },
    clarificationResponseNote: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    clarificationRespondedAt: {
      type: Date,
    },
    submissionHistory: {
      type: [submissionHistorySchema],
      default: [],
    },
    reconciliationStatus: {
      type: String,
      enum: ['Unreconciled', 'Matched', 'Manually Linked', 'Discrepancy'],
      default: 'Unreconciled',
    },
    reconciledBankTxId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BankTransaction',
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null,
    },
    submittedByLabel: {
      type: String,
      trim: true,
      default: '',
    },
    paymentLinkId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PaymentLink',
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verificationDate: {
      type: Date,
    },
    verificationNotes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

paymentSchema.pre('validate', function syncPaymentPaise(next) {
  const amtPaise = Number.isInteger(this.amountPaise) ? this.amountPaise : toPaise(this.amount || 0);
  const refPaise = Number.isInteger(this.refundedAmountPaise)
    ? this.refundedAmountPaise
    : toPaise(this.refundedAmount || 0);
  this.amountPaise = amtPaise;
  this.amount = paiseToRupees(amtPaise);
  this.refundedAmountPaise = refPaise;
  this.refundedAmount = paiseToRupees(refPaise);
  next();
});

// Prevent duplicate UTR submissions while an earlier submission is pending, needs clarification, or is already approved
paymentSchema.index(
  { transactionReference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      transactionReference: { $exists: true, $type: 'string' },
      status: { $in: ['Pending Verification', 'Needs Clarification', 'Approved'] },
    },
  }
);
// Unique Razorpay order & payment references when present
paymentSchema.index(
  { gatewayOrderId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      gatewayOrderId: { $exists: true, $type: 'string' },
    },
  }
);
paymentSchema.index(
  { gatewayPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      gatewayPaymentId: { $exists: true, $type: 'string' },
    },
  }
);
// Unique receipt number assigned once on approval
paymentSchema.index({ receiptNumber: 1 }, { unique: true, sparse: true });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ paymentSource: 1, status: 1, createdAt: -1 });
paymentSchema.index({ studentId: 1, createdAt: -1 });
paymentSchema.index({ invoiceId: 1, status: 1 });

module.exports = mongoose.model('Payment', paymentSchema);

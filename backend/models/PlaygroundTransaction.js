const mongoose = require('mongoose');

/**
 * Isolated Test-Mode-only payment sandbox records.
 * Kept completely separate from live Invoice, Payment, and Financial Report collections
 * so admin gateway experiments never alter live student balances or school revenue totals.
 */
const playgroundTransactionSchema = new mongoose.Schema(
  {
    reference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    receiptNumber: {
      type: String,
      trim: true,
      default: '',
    },
    isTest: {
      type: Boolean,
      default: true,
      immutable: true,
    },
    mode: {
      type: String,
      enum: ['test'],
      default: 'test',
      immutable: true,
    },
    label: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'Test Fee Scenario',
    },
    scenarioType: {
      type: String,
      enum: ['standard_checkout', 'partial_flow', 'failure_simulation', 'webhook_replay', 'custom'],
      default: 'standard_checkout',
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 100,
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
    },
    gatewayOrderId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    gatewayPaymentId: {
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
    webhookEventCount: {
      type: Number,
      default: 0,
    },
    gatewayMethod: {
      type: String,
      trim: true,
      default: '',
    },
    gatewayStatus: {
      type: String,
      trim: true,
      default: 'created',
    },
    status: {
      type: String,
      enum: ['Created', 'Authorized', 'Captured', 'Failed', 'Refunded'],
      default: 'Created',
    },
    failureCode: {
      type: String,
      default: '',
    },
    failureDescription: {
      type: String,
      default: '',
    },
    eventTimeline: [
      {
        source: { type: String, enum: ['order_api', 'checkout_callback', 'verify_api', 'webhook', 'refund_api', 'test_tool'], required: true },
        status: { type: String, required: true },
        note: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    capturedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

playgroundTransactionSchema.index({ createdAt: -1 });
playgroundTransactionSchema.index({ gatewayPaymentId: 1 });

module.exports = mongoose.model('PlaygroundTransaction', playgroundTransactionSchema);

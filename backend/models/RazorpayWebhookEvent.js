const mongoose = require('mongoose');

const razorpayWebhookEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    gatewayOrderId: {
      type: String,
      trim: true,
      default: '',
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
      default: '',
    },
    gatewayRefundId: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['processed', 'ignored', 'failed'],
      default: 'processed',
    },
    isTest: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      default: '',
    },
    payloadSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    processedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

razorpayWebhookEventSchema.index({ gatewayOrderId: 1, createdAt: -1 });
razorpayWebhookEventSchema.index({ gatewayPaymentId: 1, createdAt: -1 });

module.exports = mongoose.model('RazorpayWebhookEvent', razorpayWebhookEventSchema);

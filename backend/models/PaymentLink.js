const mongoose = require('mongoose');

const paymentLinkSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    tokenPrefix: {
      type: String,
      required: true,
      trim: true,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    payerLabel: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'Guardian / Third-Party Payer',
    },
    allowPartial: {
      type: Boolean,
      default: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    usageCount: {
      type: Number,
      default: 0,
    },
    lastUsedAt: {
      type: Date,
      default: null,
    },
    lastPaymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      default: null,
    },
  },
  { timestamps: true }
);

paymentLinkSchema.virtual('isExpired').get(function () {
  return Boolean(this.expiresAt && new Date(this.expiresAt) <= new Date());
});

paymentLinkSchema.virtual('isRevoked').get(function () {
  return Boolean(this.revokedAt);
});

module.exports = mongoose.model('PaymentLink', paymentLinkSchema);

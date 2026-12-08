const mongoose = require('mongoose');

const feeReminderLogSchema = new mongoose.Schema(
  {
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
    },
    milestoneKey: {
      type: String,
      required: true,
      trim: true,
    },
    channel: {
      type: String,
      enum: ['IN_APP'],
      default: 'IN_APP',
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    outstandingAmount: {
      type: Number,
      required: true,
    },
    outstandingAmountPaise: {
      type: Number,
      required: true,
    },
    recipientCount: {
      type: Number,
      default: 0,
    },
    sentBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    sentAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

feeReminderLogSchema.index({ studentId: 1, sentAt: -1 });
feeReminderLogSchema.index({ invoiceId: 1, sentAt: -1 });

module.exports = mongoose.model('FeeReminderLog', feeReminderLogSchema);

const mongoose = require('mongoose');
const { toPaise, paiseToRupees } = require('../utils/money');

const refundSchema = new mongoose.Schema(
  {
    refundReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      required: [true, 'Original approved payment is required'],
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
    },
    originalAmount: {
      type: Number,
      required: true,
      min: 1,
    },
    originalAmountPaise: {
      type: Number,
      required: true,
      min: 100,
    },
    refundAmount: {
      type: Number,
      required: [true, 'Refund amount is required'],
      min: [1, 'Refund amount must be at least 1'],
    },
    refundAmountPaise: {
      type: Number,
      min: 100,
    },
    reason: {
      type: String,
      required: [true, 'Refund reason is required'],
      trim: true,
      minlength: [3, 'Refund reason must be at least 3 characters'],
      maxlength: 500,
    },
    refundMethod: {
      type: String,
      enum: ['UPI', 'Bank Transfer', 'Original Mode'],
      default: 'UPI',
    },
    refundTransactionRef: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 60,
      default: '',
    },
    refundDate: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['Requested', 'Approved', 'Rejected', 'Completed'],
      default: 'Requested',
    },
    initiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvedAt: {
      type: Date,
    },
    completedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    completedAt: {
      type: Date,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    rejectedAt: {
      type: Date,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 400,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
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

refundSchema.pre('validate', function syncRefundPaise(next) {
  const origPaise = Number.isInteger(this.originalAmountPaise)
    ? this.originalAmountPaise
    : toPaise(this.originalAmount || 0);
  const refPaise = Number.isInteger(this.refundAmountPaise)
    ? this.refundAmountPaise
    : toPaise(this.refundAmount || 0);
  this.originalAmountPaise = origPaise;
  this.originalAmount = paiseToRupees(origPaise);
  this.refundAmountPaise = refPaise;
  this.refundAmount = paiseToRupees(refPaise);
  next();
});

refundSchema.index({ paymentId: 1, status: 1 });
refundSchema.index({ studentId: 1, createdAt: -1 });
refundSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('Refund', refundSchema);

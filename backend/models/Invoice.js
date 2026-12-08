const mongoose = require('mongoose');
const { toPaise, paiseToRupees } = require('../utils/money');

const invoiceComponentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    amountPaise: {
      type: Number,
      min: 0,
    },
  },
  { _id: false }
);

const invoiceConcessionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        'Scholarship',
        'Sibling Discount',
        'Financial Assistance',
        'Special Concession',
        'Administrative Adjustment',
      ],
      required: true,
    },
    mode: {
      type: String,
      enum: ['FIXED', 'PERCENTAGE'],
      default: 'FIXED',
    },
    value: {
      type: Number,
      required: true,
      min: 0,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 0,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    appliedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    appliedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const invoiceAdjustmentSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ['CONCESSION', 'LATE_FEE', 'WAIVER'],
      required: true,
    },
    label: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
    },
    amountPaise: {
      type: Number,
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    policyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LateFeePolicy',
    },
    appliedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    appliedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: [true, 'Student is required'],
    },
    feeStructureId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FeeStructure',
      required: [true, 'Fee structure is required'],
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required'],
      trim: true,
    },
    billingPeriod: {
      type: String,
      required: [true, 'Billing period is required'],
      trim: true,
      default: 'Annual',
    },
    // Immutable snapshot of charged components at invoice generation time
    feeComponents: {
      type: [invoiceComponentSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Invoice must contain at least one fee component snapshot',
      },
    },
    totalAmount: {
      type: Number,
      required: true,
      min: [0, 'Total amount cannot be negative'],
    },
    totalAmountPaise: {
      type: Number,
      min: 0,
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: [0, 'Discount cannot be negative'],
    },
    discountAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    lateFeeAmount: {
      type: Number,
      default: 0,
      min: [0, 'Late fee cannot be negative'],
    },
    lateFeeAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: [0, 'Paid amount cannot be negative'],
    },
    paidAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: [0, 'Refunded amount cannot be negative'],
    },
    refundedAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceAmount: {
      type: Number,
      required: true,
      min: [0, 'Balance amount cannot be negative'],
    },
    balanceAmountPaise: {
      type: Number,
      min: 0,
    },
    concessions: {
      type: [invoiceConcessionSchema],
      default: [],
    },
    adjustments: {
      type: [invoiceAdjustmentSchema],
      default: [],
    },
    dueDate: {
      type: Date,
      required: [true, 'Due date is required'],
    },
    status: {
      type: String,
      enum: {
        values: ['Unpaid', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled'],
        message: 'Invalid invoice status',
      },
      default: 'Unpaid',
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    cancelledAt: {
      type: Date,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
    demoKey: {
      type: String,
      trim: true,
      default: undefined,
    },
  },
  {
    timestamps: true,
  }
);

invoiceSchema.pre('validate', function syncInvoicePaise(next) {
  if (Array.isArray(this.feeComponents)) {
    this.feeComponents = this.feeComponents.map((c) => {
      const p = Number.isInteger(c.amountPaise) ? c.amountPaise : toPaise(c.amount || 0);
      return { name: c.name, amount: paiseToRupees(p), amountPaise: p };
    });
  }

  const totalPaise = Number.isInteger(this.totalAmountPaise)
    ? this.totalAmountPaise
    : toPaise(this.totalAmount || 0);
  const discountPaise = Number.isInteger(this.discountAmountPaise)
    ? this.discountAmountPaise
    : toPaise(this.discountAmount || 0);
  const lateFeePaise = Number.isInteger(this.lateFeeAmountPaise)
    ? this.lateFeeAmountPaise
    : toPaise(this.lateFeeAmount || 0);
  const paidPaise = Number.isInteger(this.paidAmountPaise)
    ? this.paidAmountPaise
    : toPaise(this.paidAmount || 0);
  const refundedPaise = Number.isInteger(this.refundedAmountPaise)
    ? this.refundedAmountPaise
    : toPaise(this.refundedAmount || 0);

  const netPayablePaise = Math.max(0, totalPaise - discountPaise + lateFeePaise);
  const netCollectedPaise = Math.max(0, paidPaise - refundedPaise);
  const balancePaise = Math.max(0, netPayablePaise - netCollectedPaise);

  this.totalAmountPaise = totalPaise;
  this.totalAmount = paiseToRupees(totalPaise);
  this.discountAmountPaise = discountPaise;
  this.discountAmount = paiseToRupees(discountPaise);
  this.lateFeeAmountPaise = lateFeePaise;
  this.lateFeeAmount = paiseToRupees(lateFeePaise);
  this.paidAmountPaise = paidPaise;
  this.paidAmount = paiseToRupees(paidPaise);
  this.refundedAmountPaise = refundedPaise;
  this.refundedAmount = paiseToRupees(refundedPaise);
  this.balanceAmountPaise = balancePaise;
  this.balanceAmount = paiseToRupees(balancePaise);

  next();
});

// Prevent accidental duplicate active invoices for same student, structure, year, and billing period
invoiceSchema.index(
  { studentId: 1, feeStructureId: 1, academicYear: 1, billingPeriod: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['Unpaid', 'Partially Paid', 'Paid', 'Overdue'] } },
  }
);
invoiceSchema.index({ studentId: 1, status: 1, createdAt: -1 });
invoiceSchema.index({ academicYear: 1, status: 1 });
invoiceSchema.index({ dueDate: 1, status: 1 });
invoiceSchema.index(
  { demoKey: 1 },
  { unique: true, partialFilterExpression: { demoKey: { $exists: true, $type: 'string' } } }
);

module.exports = mongoose.model('Invoice', invoiceSchema);

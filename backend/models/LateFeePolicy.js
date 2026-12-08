const mongoose = require('mongoose');
const { toPaise, paiseToRupees } = require('../utils/money');

const lateFeePolicySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Policy name is required'],
      trim: true,
      maxlength: 120,
    },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required'],
      trim: true,
    },
    applicableClasses: {
      type: [{ type: String, trim: true }],
      default: [],
    },
    feeStructureIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'FeeStructure',
      },
    ],
    gracePeriodDays: {
      type: Number,
      default: 0,
      min: 0,
      max: 365,
    },
    chargeType: {
      type: String,
      enum: ['FIXED', 'PERCENTAGE'],
      required: true,
    },
    amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    amountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    percentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    maxLateFeeAmount: {
      type: Number,
      min: 0,
    },
    maxLateFeePaise: {
      type: Number,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

lateFeePolicySchema.pre('validate', function syncPolicyPaise(next) {
  if (this.chargeType === 'FIXED') {
    const p = Number.isInteger(this.amountPaise) && this.amountPaise > 0 ? this.amountPaise : toPaise(this.amount || 0);
    this.amountPaise = p;
    this.amount = paiseToRupees(p);
  }
  if (this.maxLateFeeAmount !== undefined && this.maxLateFeeAmount !== null && this.maxLateFeeAmount !== '') {
    const maxP = Number.isInteger(this.maxLateFeePaise) ? this.maxLateFeePaise : toPaise(this.maxLateFeeAmount);
    this.maxLateFeePaise = maxP;
    this.maxLateFeeAmount = paiseToRupees(maxP);
  } else if (Number.isInteger(this.maxLateFeePaise)) {
    this.maxLateFeeAmount = paiseToRupees(this.maxLateFeePaise);
  }
  next();
});

lateFeePolicySchema.index({ academicYear: 1, isActive: 1 });

module.exports = mongoose.model('LateFeePolicy', lateFeePolicySchema);

const mongoose = require('mongoose');
const { toPaise, paiseToRupees } = require('../utils/money');

const feeComponentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Fee component name is required'],
      trim: true,
      maxlength: [100, 'Component name cannot exceed 100 characters'],
    },
    amount: {
      type: Number,
      required: [true, 'Fee component amount is required'],
      min: [0, 'Component amount cannot be negative'],
    },
    amountPaise: {
      type: Number,
      min: 0,
    },
  },
  { _id: false }
);

const feeStructureSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Fee structure name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [150, 'Name cannot exceed 150 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
      default: '',
    },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required'],
      trim: true,
      maxlength: [30, 'Academic year cannot exceed 30 characters'],
    },
    applicableClasses: {
      type: [
        {
          type: String,
          trim: true,
        },
      ],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0 && arr.every((c) => c && c.trim().length > 0),
        message: 'At least one applicable class/course must be selected',
      },
      required: [true, 'Applicable classes are required'],
    },
    applicableYears: {
      type: [
        {
          type: String,
          trim: true,
        },
      ],
      default: [],
    },
    feeComponents: {
      type: [feeComponentSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one fee component is required',
      },
      required: [true, 'Fee components are required'],
    },
    totalAmount: {
      type: Number,
      required: [true, 'Total amount is required'],
      min: [0.01, 'Total amount must be greater than zero'],
    },
    totalAmountPaise: {
      type: Number,
      min: 1,
    },
    paymentSchedule: {
      type: String,
      enum: {
        values: ['One-Time', 'Semester', 'Annual', 'Quarterly', 'Monthly'],
        message: 'Payment schedule must be One-Time, Semester, Annual, Quarterly, or Monthly',
      },
      default: 'Annual',
    },
    dueDate: {
      type: Date,
    },
    isActive: {
      type: Boolean,
      default: true,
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

feeStructureSchema.pre('validate', function syncPaise(next) {
  if (Array.isArray(this.feeComponents) && this.feeComponents.length > 0) {
    let sumPaise = 0;
    this.feeComponents = this.feeComponents.map((c) => {
      const p = Number.isInteger(c.amountPaise) ? c.amountPaise : toPaise(c.amount || 0);
      sumPaise += p;
      return {
        name: c.name,
        amount: paiseToRupees(p),
        amountPaise: p,
      };
    });
    this.totalAmountPaise = sumPaise;
    this.totalAmount = paiseToRupees(sumPaise);
  } else if (Number.isInteger(this.totalAmountPaise)) {
    this.totalAmount = paiseToRupees(this.totalAmountPaise);
  } else if (this.totalAmount !== undefined) {
    this.totalAmountPaise = toPaise(this.totalAmount);
    this.totalAmount = paiseToRupees(this.totalAmountPaise);
  }
  next();
});

feeStructureSchema.index({ academicYear: 1, isActive: 1 });
feeStructureSchema.index({ applicableClasses: 1 });
feeStructureSchema.index({ createdAt: -1 });
feeStructureSchema.index(
  { demoKey: 1 },
  { unique: true, partialFilterExpression: { demoKey: { $exists: true, $type: 'string' } } }
);

module.exports = mongoose.model('FeeStructure', feeStructureSchema);

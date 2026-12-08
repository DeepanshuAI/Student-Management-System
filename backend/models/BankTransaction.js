const mongoose = require('mongoose');

const bankTransactionSchema = new mongoose.Schema(
  {
    statementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BankStatement',
      required: true,
    },
    rowNumber: {
      type: Number,
      required: true,
    },
    transactionFingerprint: {
      type: String,
      required: true,
      unique: true,
    },
    transactionDate: {
      type: Date,
      required: true,
    },
    utr: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    narration: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    direction: {
      type: String,
      enum: ['CREDIT', 'DEBIT'],
      required: true,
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
    reconciliationStatus: {
      type: String,
      enum: [
        'Matched',
        'Unmatched Bank Credit',
        'Discrepancy',
        'Manually Linked',
        'Ignored Debit',
      ],
      required: true,
    },
    discrepancyType: {
      type: String,
      enum: [
        'NONE',
        'AMOUNT_MISMATCH',
        'DUPLICATE_UTR',
        'DUPLICATE_CREDIT',
        'INVALID_CLASSIFICATION',
      ],
      default: 'NONE',
    },
    discrepancyDetails: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    discrepancyResolved: {
      type: Boolean,
      default: false,
    },
    resolutionNotes: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    matchedPaymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
    },
    suggestedPaymentIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Payment',
      },
    ],
    linkedStudentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
    },
    linkedInvoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
    },
    reconciledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    reconciledAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

bankTransactionSchema.index({ statementId: 1, reconciliationStatus: 1 });
bankTransactionSchema.index({ utr: 1 });
bankTransactionSchema.index({ matchedPaymentId: 1 });
bankTransactionSchema.index({ transactionDate: -1 });

module.exports = mongoose.model('BankTransaction', bankTransactionSchema);

const mongoose = require('mongoose');

const bankStatementSchema = new mongoose.Schema(
  {
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    fileHash: {
      type: String,
      required: true,
      unique: true,
    },
    bankName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    accountLabel: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    columnMapping: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    totalRows: {
      type: Number,
      default: 0,
    },
    creditRowsCount: {
      type: Number,
      default: 0,
    },
    skippedDuplicateRows: {
      type: Number,
      default: 0,
    },
    totalCreditAmount: {
      type: Number,
      default: 0,
    },
    totalCreditAmountPaise: {
      type: Number,
      default: 0,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

bankStatementSchema.index({ createdAt: -1 });

module.exports = mongoose.model('BankStatement', bankStatementSchema);

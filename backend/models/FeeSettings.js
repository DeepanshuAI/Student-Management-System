const mongoose = require('mongoose');

const feeSettingsSchema = new mongoose.Schema(
  {
    settingsKey: {
      type: String,
      unique: true,
      default: 'default',
    },
    schoolName: {
      type: String,
      required: [true, 'School name is required'],
      trim: true,
      maxlength: [150, 'School name cannot exceed 150 characters'],
      default: 'Institution Fee Portal',
    },
    schoolAddress: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    schoolPhone: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    schoolEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 120,
      default: '',
    },
    upiId: {
      type: String,
      trim: true,
      default: '',
      validate: {
        validator: (val) => !val || /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$/.test(val),
        message: 'Please provide a valid UPI ID (VPA), e.g. school@sbi',
      },
    },
    payeeName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    bankName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    accountNumber: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    ifscCode: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 20,
      default: '',
    },
    qrMode: {
      type: String,
      enum: ['dynamic', 'uploaded'],
      default: 'dynamic',
    },
    qrCodeUrl: {
      type: String,
      trim: true,
      default: '',
    },
    qrCodeEvidenceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PaymentEvidence',
    },
    paymentInstructions: {
      type: String,
      trim: true,
      maxlength: 2000,
      default:
        '1. Scan the UPI QR code or copy the UPI ID into Google Pay, PhonePe, Paytm, or BHIM.\n2. Confirm the exact payable amount and payee name before authorizing.\n3. After payment, enter the 12-digit UTR / UPI Transaction Reference number and upload your payment screenshot (optional).\n4. Your payment status will stay "Pending Verification" until verified by the school accounts office.',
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

module.exports = mongoose.model('FeeSettings', feeSettingsSchema);

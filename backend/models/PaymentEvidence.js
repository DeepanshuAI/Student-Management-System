const mongoose = require('mongoose');

const paymentEvidenceSchema = new mongoose.Schema(
  {
    purpose: {
      type: String,
      enum: ['payment_screenshot', 'school_qr'],
      required: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      required: true,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
    },
    size: {
      type: Number,
      required: true,
      max: 5 * 1024 * 1024,
    },
    sha256: {
      type: String,
      required: true,
    },
    data: {
      type: Buffer,
      required: true,
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

paymentEvidenceSchema.index({ studentId: 1, purpose: 1 });

module.exports = mongoose.model('PaymentEvidence', paymentEvidenceSchema);

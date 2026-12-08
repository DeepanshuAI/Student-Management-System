const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/User');
const Counter = require('../models/Counter');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const FeeSettings = require('../models/FeeSettings');
const PaymentEvidence = require('../models/PaymentEvidence');
const FeeAuditLog = require('../models/FeeAuditLog');
const Notification = require('../models/Notification');
const { toPaise, paiseToRupees, getPaymentPaise } = require('./money');
const { storeEvidenceBuffer } = require('./evidenceStorage');

const DEFAULT_UPI_ID = 'raijin4551@oksbi';
const DEFAULT_PAYEE_NAME = 'Deepanshu';
const DEFAULT_UPI_QR_PATH = path.join(__dirname, '..', 'assets', 'default-upi-qr.png');

const round2 = (num) => paiseToRupees(toPaise(num || 0));

function startOfTodayUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function getVerifiedActor(req) {
  const dbUser = await User.findById(req.user._id)
    .select('name email role linkedStudentIds assignedClasses isDemo status')
    .lean();
  if (!dbUser) {
    throw httpError(401, 'Authenticated user account no longer exists');
  }
  return dbUser;
}

function demoMatch(actor) {
  return Boolean(actor?.isDemo) ? { isDemo: true } : { isDemo: { $ne: true } };
}

function assertDemoScope(actor, record, label = 'record') {
  if (!record) return;
  if (Boolean(actor?.isDemo) !== Boolean(record.isDemo)) {
    throw httpError(403, `Access denied: cannot access ${label} across demo/production boundary.`);
  }
}

function canAccessStudent(actor, studentId) {
  if (actor.role === 'admin') return true;
  if (actor.role === 'parent' || actor.role === 'student') {
    const target = String(studentId);
    return (actor.linkedStudentIds || []).some((id) => String(id) === target);
  }
  return false;
}

async function syncOverdueInvoices(filter = {}) {
  await Invoice.updateMany(
    {
      ...filter,
      status: 'Unpaid',
      balanceAmount: { $gt: 0 },
      dueDate: { $lt: startOfTodayUtc() },
    },
    { $set: { status: 'Overdue' } }
  );
}

async function createAuditLog({
  actor = null,
  action,
  entityType,
  entityId,
  details = {},
  req = null,
  session = null,
}) {
  const log = new FeeAuditLog({
    actorId: actor?._id || null,
    actorEmail: actor?.email || 'system@razorpay-webhook',
    actorRole: actor?.role || 'system',
    action,
    entityType,
    entityId,
    details,
    ipAddress: req?.ip || '',
  });
  await log.save({ session: session || undefined });
}

async function notifyStudentPortalUsers({ studentId, type, title, message, invoiceId = null, paymentId = null, session = null }) {
  const recipients = await User.find({
    role: { $in: ['parent', 'student'] },
    linkedStudentIds: studentId,
  })
    .select('_id')
    .lean();

  if (recipients.length === 0) return;

  const docs = recipients.map((r) => ({
    recipientUserId: r._id,
    studentId,
    type,
    title: String(title).slice(0, 140),
    message: String(message).slice(0, 500),
    relatedInvoiceId: invoiceId,
    relatedPaymentId: paymentId,
  }));

  await Notification.insertMany(docs, session ? { session } : {});
}

async function notifyAdminUsers({ studentId = null, type, title, message, invoiceId = null, paymentId = null, session = null }) {
  const admins = await User.find({ role: 'admin' }).select('_id').lean();
  if (admins.length === 0) return;

  const docs = admins.map((a) => ({
    recipientUserId: a._id,
    studentId,
    type,
    title: String(title).slice(0, 140),
    message: String(message).slice(0, 500),
    relatedInvoiceId: invoiceId,
    relatedPaymentId: paymentId,
  }));

  await Notification.insertMany(docs, session ? { session } : {});
}

/**
 * Ensures the default FeeSettings document exists and populates the configured
 * school UPI ID and untouched default QR image when initializing or upgrading
 * an unconfigured record.
 */
async function ensureDefaultFeeSettings({
  uploadedBy = null,
  schoolName = 'StuManSys — Student Management System',
  schoolAddress = 'Academic Campus, Sector 14',
  schoolPhone = '+91-90000-00000',
  schoolEmail = 'accounts@example.test',
  upgradeUninitialized = false,
} = {}) {
  let settings = await FeeSettings.findOne({ settingsKey: 'default' });
  const shouldPopulateDefaults =
    !settings ||
    (upgradeUninitialized &&
      !settings.qrCodeEvidenceId &&
      (!settings.upiId || settings.upiId === 'stumansys.demo@okaxis'));

  if (!shouldPopulateDefaults) {
    return settings;
  }

  let uploaderId = uploadedBy;
  if (!uploaderId) {
    const admin = await User.findOne({ role: 'admin' }).select('_id').lean();
    const anyUser = admin ? null : await User.findOne().select('_id').lean();
    uploaderId = admin?._id || anyUser?._id || new mongoose.Types.ObjectId();
  }

  let evidenceId = settings?.qrCodeEvidenceId || null;
  if (fs.existsSync(DEFAULT_UPI_QR_PATH)) {
    const existingEvidence = evidenceId ? await PaymentEvidence.exists({ _id: evidenceId }) : null;
    if (!existingEvidence) {
      const qrBuffer = fs.readFileSync(DEFAULT_UPI_QR_PATH);
      const evidence = await storeEvidenceBuffer({
        file: {
          buffer: qrBuffer,
          originalname: 'default-upi-qr.png',
          mimetype: 'image/png',
          size: qrBuffer.length,
        },
        purpose: 'school_qr',
        uploadedBy: uploaderId,
      });
      evidenceId = evidence._id;
    }
  }

  const defaults = {
    upiId: DEFAULT_UPI_ID,
    payeeName: DEFAULT_PAYEE_NAME,
    qrMode: evidenceId ? 'uploaded' : 'dynamic',
    qrCodeUrl: evidenceId ? '/api/fees/settings/qr-image' : '',
    qrCodeEvidenceId: evidenceId,
    updatedBy: uploaderId,
  };

  if (!settings) {
    settings = await FeeSettings.create({
      settingsKey: 'default',
      schoolName,
      schoolAddress,
      schoolPhone,
      schoolEmail,
      ...defaults,
    });
  } else {
    Object.assign(settings, defaults);
    await settings.save();
  }

  return settings;
}

async function getOrCreateFeeSettings() {
  let settings = await FeeSettings.findOne({ settingsKey: 'default' });
  if (!settings) {
    if (process.env.NODE_ENV === 'test') {
      settings = await FeeSettings.create({ settingsKey: 'default' });
    } else {
      settings = await ensureDefaultFeeSettings();
    }
  }
  return settings;
}

function serializeSettingsForRole(settingsDoc, role) {
  const obj = settingsDoc.toObject ? settingsDoc.toObject() : { ...settingsDoc };
  const base = {
    _id: obj._id,
    schoolName: obj.schoolName,
    schoolAddress: obj.schoolAddress,
    schoolPhone: obj.schoolPhone,
    schoolEmail: obj.schoolEmail,
    upiId: obj.upiId,
    payeeName: obj.payeeName,
    qrMode: obj.qrMode,
    qrCodeUrl: obj.qrCodeUrl,
    hasUploadedQr: Boolean(obj.qrCodeEvidenceId || obj.qrCodeUrl),
    paymentInstructions: obj.paymentInstructions,
    isUpiConfigured: Boolean((obj.upiId && obj.payeeName) || (obj.qrMode === 'uploaded' && obj.qrCodeUrl)),
    updatedAt: obj.updatedAt,
  };

  if (role === 'admin') {
    return {
      ...base,
      bankName: obj.bankName || '',
      accountNumber: obj.accountNumber || '',
      ifscCode: obj.ifscCode || '',
    };
  }
  return base;
}

function annotateInvoice(inv) {
  const obj = inv.toObject ? inv.toObject() : { ...inv };
  const today = startOfTodayUtc();
  const isPastDue = Boolean(
    obj.dueDate && new Date(obj.dueDate) < today && (obj.balanceAmount > 0 || obj.balanceAmountPaise > 0) && obj.status !== 'Cancelled'
  );
  return {
    ...obj,
    lateFeeAmount: obj.lateFeeAmount || 0,
    refundedAmount: obj.refundedAmount || 0,
    isOverdue: obj.status === 'Overdue' || isPastDue,
  };
}

/**
 * Shared atomic paise-exact payment approval core.
 * Used by both manual payment verification and reconciliation match confirmation.
 */
async function approvePaymentCore({ paymentId, actor, verificationNotes = '', req = null, session = null }) {
  const yr = new Date().getFullYear();
  const receiptSeq = await Counter.getNextSequence(`receipt-${yr}`, session);
  const receiptNumber = `RCP-${yr}-${String(receiptSeq).padStart(5, '0')}`;
  const now = new Date();

  const existingBefore = await Payment.findById(paymentId).session(session || null).lean();
  if (!existingBefore) {
    throw httpError(404, 'Payment record not found');
  }
  if (existingBefore.status !== 'Pending Verification') {
    throw httpError(
      409,
      `Payment is currently "${existingBefore.status}". Only "Pending Verification" payments can be approved.`
    );
  }

  const paymentPaise = getPaymentPaise(existingBefore);
  const nextVersion = (existingBefore.submissionHistory?.length || 0) + 1;

  const historyEntry = {
    version: nextVersion,
    action: 'APPROVED',
    amount: paiseToRupees(paymentPaise),
    amountPaise: paymentPaise,
    transactionReference: existingBefore.transactionReference,
    paymentDate: existingBefore.paymentDate,
    evidenceId: existingBefore.evidenceId,
    remarks: existingBefore.remarks || '',
    note: verificationNotes || 'Approved after verification',
    actorId: actor._id,
    actorRole: actor.role,
    timestamp: now,
  };

  // Atomically claim ONLY if still Pending Verification
  const claimedPayment = await Payment.findOneAndUpdate(
    { _id: paymentId, status: 'Pending Verification' },
    {
      $set: {
        status: 'Approved',
        verifiedBy: actor._id,
        verificationDate: now,
        verificationNotes,
        receiptNumber,
        amountPaise: paymentPaise,
        amount: paiseToRupees(paymentPaise),
      },
      $push: { submissionHistory: historyEntry },
    },
    { new: true, session: session || undefined }
  );

  if (!claimedPayment) {
    throw httpError(409, 'Payment has already been processed. Double approval is blocked.');
  }

  // Exact integer-paise aggregation expression with backward-compatible $ifNull fallback for legacy documents
  const totalP = { $ifNull: ['$totalAmountPaise', { $round: [{ $multiply: ['$totalAmount', 100] }, 0] }] };
  const discP = { $ifNull: ['$discountAmountPaise', { $round: [{ $multiply: ['$discountAmount', 100] }, 0] }] };
  const lateP = { $ifNull: ['$lateFeeAmountPaise', { $round: [{ $multiply: [{ $ifNull: ['$lateFeeAmount', 0] }, 100] }, 0] }] };
  const paidP = { $ifNull: ['$paidAmountPaise', { $round: [{ $multiply: ['$paidAmount', 100] }, 0] }] };
  const refP = { $ifNull: ['$refundedAmountPaise', { $round: [{ $multiply: [{ $ifNull: ['$refundedAmount', 0] }, 100] }, 0] }] };
  const netPayableP = { $max: [0, { $add: [{ $subtract: [totalP, discP] }, lateP] }] };
  const newPaidP = { $add: [paidP, paymentPaise] };
  const newNetCollectedP = { $subtract: [newPaidP, refP] };

  const updatedInvoice = await Invoice.findOneAndUpdate(
    {
      _id: claimedPayment.invoiceId,
      status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
      $expr: {
        $lte: [newNetCollectedP, netPayableP],
      },
    },
    [
      {
        $set: {
          totalAmountPaise: totalP,
          discountAmountPaise: discP,
          lateFeeAmountPaise: lateP,
          refundedAmountPaise: refP,
          paidAmountPaise: newPaidP,
          paidAmount: { $divide: [newPaidP, 100] },
          balanceAmountPaise: { $max: [0, { $subtract: [netPayableP, newNetCollectedP] }] },
          balanceAmount: { $divide: [{ $max: [0, { $subtract: [netPayableP, newNetCollectedP] }] }, 100] },
        },
      },
      {
        $set: {
          status: {
            $cond: [{ $lte: ['$balanceAmountPaise', 0] }, 'Paid', 'Partially Paid'],
          },
        },
      },
    ],
    { new: true, session: session || undefined }
  );

  if (!updatedInvoice) {
    if (!session) {
      await Payment.findByIdAndUpdate(claimedPayment._id, {
        $set: { status: 'Pending Verification' },
        $unset: { verifiedBy: '', verificationDate: '', verificationNotes: '', receiptNumber: '' },
        $pop: { submissionHistory: 1 },
      });
    }
    throw httpError(
      409,
      'Approval blocked: payment exceeds current invoice balance or invoice is already settled/cancelled.'
    );
  }

  await createAuditLog({
    actor,
    action: 'PAYMENT_APPROVED',
    entityType: 'Payment',
    entityId: claimedPayment._id,
    details: {
      paymentReference: claimedPayment.paymentReference,
      receiptNumber,
      invoiceNumber: updatedInvoice.invoiceNumber,
      amount: claimedPayment.amount,
      amountPaise: paymentPaise,
      newInvoiceStatus: updatedInvoice.status,
      newBalanceAmount: updatedInvoice.balanceAmount,
    },
    req,
    session,
  });

  await notifyStudentPortalUsers({
    studentId: claimedPayment.studentId,
    type: 'payment_approved',
    title: `Fee Payment Approved — ${receiptNumber}`,
    message: `Your UPI payment of INR ${claimedPayment.amount.toFixed(2)} (UTR: ${claimedPayment.transactionReference}) for ${updatedInvoice.invoiceNumber} has been verified. Receipt ${receiptNumber} is ready to download.`,
    invoiceId: updatedInvoice._id,
    paymentId: claimedPayment._id,
    session,
  });

  return { payment: claimedPayment, invoice: updatedInvoice };
}

/**
 * Shared atomic integer-paise finalization core for Razorpay payments.
 * Used identically by Checkout Verify API, Public Payment Link Verify API, and Webhooks
 * so out-of-order or concurrent events NEVER double-count invoice balances or receipts.
 */
async function finalizeRazorpayPaymentCore({
  orderId,
  gatewayPaymentId,
  signature = '',
  signatureVerified = false,
  viaWebhook = false,
  gatewayPaymentEntity = null,
  actor = null,
  req = null,
  session = null,
}) {
  const existingBefore = await Payment.findOne({ gatewayOrderId: orderId })
    .session(session || null)
    .lean();

  if (!existingBefore) {
    throw httpError(404, `No payment record found for Razorpay order "${orderId}"`);
  }

  // Idempotent exit if already settled by checkout or webhook
  if (existingBefore.status === 'Approved') {
    if (
      existingBefore.gatewayPaymentId &&
      gatewayPaymentId &&
      existingBefore.gatewayPaymentId !== gatewayPaymentId
    ) {
      throw httpError(
        409,
        `Order ${orderId} is already settled against payment ${existingBefore.gatewayPaymentId}`
      );
    }

    const patch = {};
    if (signatureVerified && !existingBefore.gatewaySignatureVerified) {
      patch.gatewaySignatureVerified = true;
      if (signature) patch.gatewaySignature = signature;
    }
    if (viaWebhook && !existingBefore.webhookVerified) {
      patch.webhookVerified = true;
    }
    if (gatewayPaymentEntity) {
      if (gatewayPaymentEntity.method && !existingBefore.gatewayMethod) {
        patch.gatewayMethod = gatewayPaymentEntity.method;
      }
      if (typeof gatewayPaymentEntity.fee === 'number') {
        patch.gatewayFeePaise = gatewayPaymentEntity.fee;
      }
      if (typeof gatewayPaymentEntity.tax === 'number') {
        patch.gatewayTaxPaise = gatewayPaymentEntity.tax;
      }
      if (!existingBefore.capturedAt) {
        patch.capturedAt = new Date();
      }
    }

    const updated =
      Object.keys(patch).length > 0
        ? await Payment.findByIdAndUpdate(
            existingBefore._id,
            { $set: patch },
            { new: true, session: session || undefined }
          )
        : existingBefore;

    const existingInvoice = await Invoice.findById(existingBefore.invoiceId).session(session || null);
    return { payment: updated, invoice: existingInvoice, alreadySettled: true };
  }

  const paymentPaise = getPaymentPaise(existingBefore);

  // Validate amount, currency & status from Razorpay payment entity if present
  if (gatewayPaymentEntity) {
    const entityCurrency = String(gatewayPaymentEntity.currency || '').toUpperCase();
    if (entityCurrency && entityCurrency !== String(existingBefore.currency || 'INR').toUpperCase()) {
      throw httpError(400, `Currency mismatch for order ${orderId}: got ${entityCurrency}`);
    }
    const entityAmountPaise = Number(gatewayPaymentEntity.amount);
    if (Number.isFinite(entityAmountPaise) && entityAmountPaise !== paymentPaise) {
      throw httpError(
        400,
        `Amount mismatch for order ${orderId}: expected ${paymentPaise} paise, got ${entityAmountPaise} paise`
      );
    }
    const gwStatus = String(gatewayPaymentEntity.status || '').toLowerCase();
    if (gwStatus === 'authorized') {
      const authPay = await Payment.findOneAndUpdate(
        {
          _id: existingBefore._id,
          status: { $in: ['Gateway Created', 'Gateway Authorized', 'Failed'] },
        },
        {
          $set: {
            gatewayPaymentId,
            gatewayStatus: 'authorized',
            status: 'Gateway Authorized',
            gatewayMethod: gatewayPaymentEntity.method || existingBefore.gatewayMethod || '',
            gatewaySignatureVerified: Boolean(existingBefore.gatewaySignatureVerified || signatureVerified),
          },
          $push: {
            submissionHistory: {
              version: (existingBefore.submissionHistory?.length || 0) + 1,
              action: 'GATEWAY_AUTHORIZED',
              amount: paiseToRupees(paymentPaise),
              amountPaise: paymentPaise,
              transactionReference: String(gatewayPaymentId || '').toUpperCase(),
              paymentDate: existingBefore.paymentDate,
              note: 'Payment authorized at Razorpay but not yet captured. Awaiting capture.',
              actorId: actor?._id || null,
              actorRole: actor?.role || 'system',
              timestamp: new Date(),
            },
          },
        },
        { new: true, session: session || undefined }
      );
      return { payment: authPay, invoice: null, authorizedOnly: true };
    }
    if (gwStatus !== 'captured') {
      throw httpError(
        409,
        `Razorpay payment "${gatewayPaymentId}" status is "${gwStatus}". Only captured payments settle fee invoices.`
      );
    }
  }

  const yr = new Date().getFullYear();
  const receiptSeq = await Counter.getNextSequence(`receipt-${yr}`, session);
  const receiptNumber = `RCP-${yr}-${String(receiptSeq).padStart(5, '0')}`;
  const now = new Date();
  const cleanRef = String(gatewayPaymentEntity?.acquirer_data?.rrn || gatewayPaymentId)
    .trim()
    .toUpperCase()
    .slice(0, 35);

  const methodMap = {
    upi: 'UPI',
    card: 'Card',
    netbanking: 'NetBanking',
    wallet: 'Wallet',
    emi: 'EMI',
  };
  const resolvedMethod =
    methodMap[String(gatewayPaymentEntity?.method || '').toLowerCase()] || 'Razorpay';

  const methodDetails = gatewayPaymentEntity
    ? {
        vpa: gatewayPaymentEntity.vpa || gatewayPaymentEntity.upi?.vpa || '',
        rrn: gatewayPaymentEntity.acquirer_data?.rrn || '',
        bank: gatewayPaymentEntity.bank || '',
        wallet: gatewayPaymentEntity.wallet || '',
        cardNetwork: gatewayPaymentEntity.card?.network || '',
        cardLast4: gatewayPaymentEntity.card?.last4 || '',
      }
    : existingBefore.gatewayMethodDetails || {};

  const historyEntry = {
    version: (existingBefore.submissionHistory?.length || 0) + 1,
    action: viaWebhook ? 'WEBHOOK_CONFIRMED' : 'GATEWAY_CAPTURED',
    amount: paiseToRupees(paymentPaise),
    amountPaise: paymentPaise,
    transactionReference: cleanRef,
    paymentDate: now,
    note: viaWebhook
      ? 'Captured & verified via signed Razorpay Webhook'
      : 'Verified via Razorpay HMAC signature & capture check',
    actorId: actor?._id || null,
    actorRole: actor?.role || (viaWebhook ? 'system' : 'third_party'),
    timestamp: now,
  };

  const claimedPayment = await Payment.findOneAndUpdate(
    {
      _id: existingBefore._id,
      status: { $in: ['Gateway Created', 'Gateway Authorized', 'Failed'] },
    },
    {
      $set: {
        status: 'Approved',
        paymentMethod: resolvedMethod,
        transactionReference: cleanRef,
        gatewayPaymentId,
        gatewaySignature: signature || existingBefore.gatewaySignature || '',
        gatewaySignatureVerified: Boolean(existingBefore.gatewaySignatureVerified || signatureVerified),
        webhookVerified: Boolean(existingBefore.webhookVerified || viaWebhook),
        gatewayMethod: gatewayPaymentEntity?.method || existingBefore.gatewayMethod || 'online',
        gatewayMethodDetails: methodDetails,
        gatewayStatus: 'captured',
        settlementStatus: 'Captured Pending Settlement',
        gatewayFeePaise: typeof gatewayPaymentEntity?.fee === 'number' ? gatewayPaymentEntity.fee : existingBefore.gatewayFeePaise || 0,
        gatewayTaxPaise: typeof gatewayPaymentEntity?.tax === 'number' ? gatewayPaymentEntity.tax : existingBefore.gatewayTaxPaise || 0,
        capturedAt: now,
        paymentDate: now,
        verificationDate: now,
        verificationNotes: viaWebhook
          ? 'Auto-verified via Razorpay Webhook'
          : 'Auto-verified via Razorpay Standard Checkout',
        receiptNumber,
        amountPaise: paymentPaise,
        amount: paiseToRupees(paymentPaise),
      },
      $push: { submissionHistory: historyEntry },
    },
    { new: true, session: session || undefined }
  );

  if (!claimedPayment) {
    const reread = await Payment.findById(existingBefore._id).session(session || null);
    if (reread?.status === 'Approved') {
      const inv = await Invoice.findById(reread.invoiceId).session(session || null);
      return { payment: reread, invoice: inv, alreadySettled: true };
    }
    throw httpError(409, 'Payment could not be claimed cleanly');
  }

  const totalP = { $ifNull: ['$totalAmountPaise', { $round: [{ $multiply: ['$totalAmount', 100] }, 0] }] };
  const discP = { $ifNull: ['$discountAmountPaise', { $round: [{ $multiply: ['$discountAmount', 100] }, 0] }] };
  const lateP = { $ifNull: ['$lateFeeAmountPaise', { $round: [{ $multiply: [{ $ifNull: ['$lateFeeAmount', 0] }, 100] }, 0] }] };
  const paidP = { $ifNull: ['$paidAmountPaise', { $round: [{ $multiply: ['$paidAmount', 100] }, 0] }] };
  const refP = { $ifNull: ['$refundedAmountPaise', { $round: [{ $multiply: [{ $ifNull: ['$refundedAmount', 0] }, 100] }, 0] }] };
  const netPayableP = { $max: [0, { $add: [{ $subtract: [totalP, discP] }, lateP] }] };
  const newPaidP = { $add: [paidP, paymentPaise] };
  const newNetCollectedP = { $subtract: [newPaidP, refP] };

  const updatedInvoice = await Invoice.findOneAndUpdate(
    {
      _id: claimedPayment.invoiceId,
      status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
      $expr: {
        $lte: [newNetCollectedP, netPayableP],
      },
    },
    [
      {
        $set: {
          totalAmountPaise: totalP,
          discountAmountPaise: discP,
          lateFeeAmountPaise: lateP,
          refundedAmountPaise: refP,
          paidAmountPaise: newPaidP,
          paidAmount: { $divide: [newPaidP, 100] },
          balanceAmountPaise: { $max: [0, { $subtract: [netPayableP, newNetCollectedP] }] },
          balanceAmount: { $divide: [{ $max: [0, { $subtract: [netPayableP, newNetCollectedP] }] }, 100] },
        },
      },
      {
        $set: {
          status: {
            $cond: [{ $lte: ['$balanceAmountPaise', 0] }, 'Paid', 'Partially Paid'],
          },
        },
      },
    ],
    { new: true, session: session || undefined }
  );

  if (!updatedInvoice) {
    if (!session) {
      await Payment.findByIdAndUpdate(claimedPayment._id, {
        $set: {
          status: 'Gateway Authorized',
          verificationNotes:
            'Razorpay captured funds, but invoice balance was concurrently reduced below payment amount. Admin review / refund required.',
        },
        $unset: { receiptNumber: '' },
      });
    }
    await createAuditLog({
      actor: actor || { email: 'system@razorpay', role: 'system' },
      action: 'RAZORPAY_OVERPAYMENT_REVIEW',
      entityType: 'Payment',
      entityId: claimedPayment._id,
      details: {
        gatewayOrderId: orderId,
        gatewayPaymentId,
        amountPaise: paymentPaise,
      },
      req,
    });
    await notifyAdminUsers({
      studentId: claimedPayment.studentId,
      type: 'razorpay_overpayment_review',
      title: `Overpayment Review Needed — Order ${orderId}`,
      message: `Razorpay payment ${gatewayPaymentId} (${paiseToRupees(paymentPaise)} INR) captured after invoice balance changed. Please inspect and issue a refund if duplicate.`,
      invoiceId: claimedPayment.invoiceId,
      paymentId: claimedPayment._id,
    });
    throw httpError(
      409,
      'Payment captured on Razorpay, but invoice balance is already lower than this amount. Admin review flagged.'
    );
  }

  await createAuditLog({
    actor: actor || { email: viaWebhook ? 'webhook@razorpay' : 'payer@payment-link', role: viaWebhook ? 'system' : 'third_party' },
    action: 'RAZORPAY_PAYMENT_CAPTURED',
    entityType: 'Payment',
    entityId: claimedPayment._id,
    details: {
      paymentReference: claimedPayment.paymentReference,
      receiptNumber,
      gatewayOrderId: orderId,
      gatewayPaymentId,
      gatewayMethod: claimedPayment.gatewayMethod,
      gatewayMode: claimedPayment.gatewayMode,
      viaWebhook,
      invoiceNumber: updatedInvoice.invoiceNumber,
      amount: claimedPayment.amount,
      amountPaise: paymentPaise,
      newInvoiceStatus: updatedInvoice.status,
      newBalanceAmount: updatedInvoice.balanceAmount,
    },
    req,
    session,
  });

  await notifyStudentPortalUsers({
    studentId: claimedPayment.studentId,
    type: 'payment_approved',
    title: `Online Fee Payment Confirmed — ${receiptNumber}`,
    message: `Your online Razorpay payment of INR ${claimedPayment.amount.toFixed(2)} (ID: ${gatewayPaymentId}) for ${updatedInvoice.invoiceNumber} is confirmed. Receipt ${receiptNumber} is ready.`,
    invoiceId: updatedInvoice._id,
    paymentId: claimedPayment._id,
    session,
  });

  await notifyAdminUsers({
    studentId: claimedPayment.studentId,
    type: 'payment_approved',
    title: `Razorpay Payment Settled — ${receiptNumber}`,
    message: `Online payment ${gatewayPaymentId} of INR ${claimedPayment.amount.toFixed(2)} settled invoice ${updatedInvoice.invoiceNumber}.`,
    invoiceId: updatedInvoice._id,
    paymentId: claimedPayment._id,
    session,
  });

  return { payment: claimedPayment, invoice: updatedInvoice, alreadySettled: false };
}

module.exports = {
  DEFAULT_UPI_ID,
  DEFAULT_PAYEE_NAME,
  DEFAULT_UPI_QR_PATH,
  round2,
  startOfTodayUtc,
  escapeRegex,
  sanitizeCsvCell,
  httpError,
  getVerifiedActor,
  demoMatch,
  assertDemoScope,
  canAccessStudent,
  syncOverdueInvoices,
  createAuditLog,
  notifyStudentPortalUsers,
  notifyAdminUsers,
  ensureDefaultFeeSettings,
  getOrCreateFeeSettings,
  serializeSettingsForRole,
  annotateInvoice,
  approvePaymentCore,
  finalizeRazorpayPaymentCore,
};

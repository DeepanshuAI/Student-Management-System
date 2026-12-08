const crypto = require('crypto');
const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const PaymentLink = require('../models/PaymentLink');
const Counter = require('../models/Counter');
const FeeSettings = require('../models/FeeSettings');
const { toPaise, paiseToRupees, getInvoicePaiseSnapshot } = require('../utils/money');
const { runWithTransaction } = require('../utils/transactionHelper');
const {
  httpError,
  getVerifiedActor,
  createAuditLog,
  getOrCreateFeeSettings,
  finalizeRazorpayPaymentCore,
} = require('../utils/feeHelpers');
const { streamReceiptPdf } = require('../utils/receiptGenerator');
const {
  assertRazorpayReady,
  getRazorpayClient,
  verifyCheckoutSignature,
  getPublicGatewayStatus,
} = require('../utils/razorpayConfig');

function hashLinkToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

async function resolvePublicLink(rawToken) {
  const clean = String(rawToken || '').trim();
  if (!clean || clean.length < 16) {
    throw httpError(404, 'Payment link is invalid or malformed');
  }

  const tokenHash = hashLinkToken(clean);
  const link = await PaymentLink.findOne({ tokenHash })
    .populate('invoiceId')
    .populate('studentId', 'studentId fullName course year section')
    .lean();

  if (!link) {
    throw httpError(404, 'Payment link not found or does not exist');
  }

  if (link.revokedAt) {
    throw httpError(410, 'This payment link has been revoked by the school administration');
  }

  if (link.expiresAt && new Date(link.expiresAt) <= new Date()) {
    throw httpError(410, 'This payment link has expired. Please request a fresh payment link.');
  }

  if (!link.invoiceId) {
    throw httpError(404, 'Associated invoice no longer exists');
  }

  return link;
}

function buildPublicInvoicePayload(link, settings) {
  const inv = link.invoiceId;
  const student = link.studentId;
  const snap = getInvoicePaiseSnapshot(inv);
  const classLabel = [
    student?.course,
    student?.year ? `Year ${student.year}` : '',
    student?.section ? `Sec ${student.section}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    link: {
      id: link._id,
      payerLabel: link.payerLabel,
      allowPartial: link.allowPartial,
      expiresAt: link.expiresAt,
      usageCount: link.usageCount || 0,
    },
    schoolName: settings?.schoolName || 'Student Management System',
    student: {
      fullName: student?.fullName || 'Student',
      admissionNo: student?.studentId || '',
      classLabel,
    },
    invoice: {
      invoiceNumber: inv.invoiceNumber,
      title: inv.title,
      academicYear: inv.academicYear,
      dueDate: inv.dueDate,
      status: inv.status,
      totalAmount: paiseToRupees(snap.netPayablePaise),
      paidAmount: paiseToRupees(snap.paidAmountPaise),
      balanceAmount: paiseToRupees(snap.balanceAmountPaise),
      balanceAmountPaise: snap.balanceAmountPaise,
      feeComponents: (inv.feeComponents || []).map((c) => ({ name: c.name, amount: c.amount })),
    },
    gateway: getPublicGatewayStatus(false),
  };
}

// ── Admin Link Management ─────────────────────────────────────────────────────

exports.createPaymentLink = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { id: invoiceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      throw httpError(400, 'Invalid invoice ID');
    }

    const invoice = await Invoice.findById(invoiceId)
      .populate('studentId', 'studentId fullName course year section')
      .lean();
    if (!invoice) throw httpError(404, 'Invoice not found');

    const snap = getInvoicePaiseSnapshot(invoice);
    if (invoice.status === 'Cancelled') {
      throw httpError(400, 'Cannot create payment link for a cancelled invoice');
    }
    if (invoice.status === 'Paid' || snap.balanceAmountPaise <= 0) {
      throw httpError(400, 'Invoice is already settled with zero balance');
    }

    const expiryHoursRaw = Number(req.body.expiresInHours || 168); // default 7 days
    const expiryHours = Math.min(24 * 90, Math.max(1, Number.isFinite(expiryHoursRaw) ? expiryHoursRaw : 168));
    const expiresAt = new Date(Date.now() + expiryHours * 3600 * 1000);
    const allowPartial = req.body.allowPartial !== undefined ? Boolean(req.body.allowPartial) : true;
    const payerLabel = String(req.body.payerLabel || 'Parent / Guardian / Sponsor').trim().slice(0, 120);

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashLinkToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);

    const link = await PaymentLink.create({
      tokenHash,
      tokenPrefix,
      invoiceId: invoice._id,
      studentId: invoice.studentId?._id || invoice.studentId,
      createdBy: actor._id,
      payerLabel,
      allowPartial,
      expiresAt,
    });

    await createAuditLog({
      actor,
      action: 'PAYMENT_LINK_CREATED',
      entityType: 'PaymentLink',
      entityId: link._id,
      details: {
        invoiceNumber: invoice.invoiceNumber,
        payerLabel,
        allowPartial,
        expiresAt,
        tokenPrefix,
      },
      req,
    });

    res.status(201).json({
      success: true,
      message: 'Shareable payment link created',
      paymentLink: {
        _id: link._id,
        token: rawToken, // returned ONCE upon creation
        sharePath: `/pay/${rawToken}`,
        tokenPrefix,
        payerLabel,
        allowPartial,
        expiresAt,
        invoiceNumber: invoice.invoiceNumber,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.getInvoicePaymentLinks = async (req, res, next) => {
  try {
    const { id: invoiceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      throw httpError(400, 'Invalid invoice ID');
    }

    const links = await PaymentLink.find({ invoiceId })
      .populate('createdBy', 'name email')
      .populate('revokedBy', 'name email')
      .select('-tokenHash')
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, paymentLinks: links });
  } catch (err) {
    next(err);
  }
};

exports.revokePaymentLink = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { linkId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(linkId)) {
      throw httpError(400, 'Invalid payment link ID');
    }

    const link = await PaymentLink.findOneAndUpdate(
      { _id: linkId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedBy: actor._id } },
      { new: true }
    ).select('-tokenHash');

    if (!link) {
      const existing = await PaymentLink.findById(linkId).lean();
      if (!existing) throw httpError(404, 'Payment link not found');
      throw httpError(409, 'Payment link is already revoked');
    }

    await createAuditLog({
      actor,
      action: 'PAYMENT_LINK_REVOKED',
      entityType: 'PaymentLink',
      entityId: link._id,
      details: { invoiceId: link.invoiceId, tokenPrefix: link.tokenPrefix },
      req,
    });

    res.json({ success: true, message: 'Payment link revoked', paymentLink: link });
  } catch (err) {
    next(err);
  }
};

// ── Public Unauthenticated Third-Party Payer Endpoints ────────────────────────

exports.getPublicPaymentDetails = async (req, res, next) => {
  try {
    const link = await resolvePublicLink(req.params.token);
    const settings = await getOrCreateFeeSettings();
    res.json({
      success: true,
      ...buildPublicInvoicePayload(link, settings),
    });
  } catch (err) {
    next(err);
  }
};

exports.createPublicPaymentOrder = async (req, res, next) => {
  try {
    const cfg = assertRazorpayReady();
    const client = getRazorpayClient();
    const link = await resolvePublicLink(req.params.token);

    const inv = link.invoiceId;
    if (inv.status === 'Cancelled') {
      throw httpError(400, 'This invoice has been cancelled');
    }

    const snap = getInvoicePaiseSnapshot(inv);
    if (inv.status === 'Paid' || snap.balanceAmountPaise <= 0) {
      throw httpError(400, `Invoice ${inv.invoiceNumber} is already paid in full`);
    }

    let requestedPaise = snap.balanceAmountPaise;
    if (req.body.amount !== undefined && req.body.amount !== null && String(req.body.amount).trim() !== '') {
      const parsedNum = Number(req.body.amount);
      if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
        throw httpError(400, 'Payment amount must be positive');
      }
      requestedPaise = toPaise(parsedNum);
    }

    if (!link.allowPartial && requestedPaise !== snap.balanceAmountPaise) {
      throw httpError(400, 'Partial payment is disabled on this payment link. Full balance is required.');
    }

    if (!Number.isInteger(requestedPaise) || requestedPaise < 100) {
      throw httpError(400, 'Minimum payment amount is INR 1.00');
    }
    if (requestedPaise > snap.balanceAmountPaise) {
      throw httpError(400, 'Payment amount cannot exceed remaining invoice balance');
    }

    const payerName = String(req.body.payerName || link.payerLabel || 'Third-Party Payer').trim().slice(0, 100);
    const payerEmail = String(req.body.payerEmail || '').trim().slice(0, 120);
    const payerPhone = String(req.body.payerPhone || '').trim().slice(0, 20);

    const yr = new Date().getFullYear();
    const seq = await Counter.getNextSequence(`payment-${yr}`);
    const paymentReference = `PAY-${yr}-${String(seq).padStart(5, '0')}`;

    let rpOrder;
    try {
      rpOrder = await client.orders.create({
        amount: requestedPaise,
        currency: 'INR',
        receipt: paymentReference,
        notes: {
          invoiceId: String(inv._id),
          invoiceNumber: inv.invoiceNumber,
          studentId: String(link.studentId?._id || link.studentId),
          paymentLinkId: String(link._id),
          payerName,
          channel: 'public_payment_link',
        },
      });
    } catch (sdkErr) {
      const e = new Error(sdkErr?.error?.description || sdkErr?.message || 'Razorpay order creation failed');
      e.status = 502;
      throw e;
    }

    const now = new Date();
    const paymentDoc = await Payment.create({
      paymentReference,
      studentId: link.studentId?._id || link.studentId,
      invoiceId: inv._id,
      amount: paiseToRupees(requestedPaise),
      amountPaise: requestedPaise,
      paymentSource: 'razorpay',
      paymentMethod: 'Razorpay',
      currency: 'INR',
      isTest: false,
      gatewayProvider: 'razorpay',
      gatewayMode: cfg.mode,
      gatewayOrderId: rpOrder.id,
      gatewayStatus: rpOrder.status || 'created',
      settlementStatus: 'Awaiting Verification',
      paymentDate: now,
      remarks: payerEmail ? `Third-party payer (${payerName}, ${payerEmail})` : `Third-party payer (${payerName})`,
      submittedBy: null,
      submittedByLabel: `${payerName} (Payment Link)`,
      paymentLinkId: link._id,
      status: 'Gateway Created',
      submissionHistory: [
        {
          version: 1,
          action: 'GATEWAY_ORDER_CREATED',
          amount: paiseToRupees(requestedPaise),
          amountPaise: requestedPaise,
          transactionReference: rpOrder.id,
          paymentDate: now,
          note: `Razorpay order created via shareable payment link (${link.tokenPrefix}...)`,
          actorRole: 'third_party',
          timestamp: now,
        },
      ],
    });

    await PaymentLink.findByIdAndUpdate(link._id, {
      $inc: { usageCount: 1 },
      $set: { lastUsedAt: now },
    });

    await createAuditLog({
      actor: { email: payerEmail || 'payer@payment-link', role: 'third_party' },
      action: 'RAZORPAY_ORDER_CREATED',
      entityType: 'Payment',
      entityId: paymentDoc._id,
      details: {
        paymentReference,
        gatewayOrderId: rpOrder.id,
        paymentLinkId: link._id,
        invoiceNumber: inv.invoiceNumber,
        amountPaise: requestedPaise,
      },
      req,
    });

    res.status(201).json({
      success: true,
      order: {
        id: rpOrder.id,
        amount: paiseToRupees(requestedPaise),
        amountPaise: requestedPaise,
        currency: 'INR',
        receipt: paymentReference,
      },
      keyId: cfg.keyId,
      mode: cfg.mode,
      paymentId: paymentDoc._id,
      paymentReference,
      prefill: {
        name: payerName,
        email: payerEmail,
        contact: payerPhone,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.verifyPublicPayment = async (req, res, next) => {
  try {
    const cfg = assertRazorpayReady();
    const client = getRazorpayClient();
    const link = await resolvePublicLink(req.params.token);

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw httpError(400, 'Missing Razorpay checkout verification parameters');
    }

    // Bind strictly to this link + invoice to block cross-invoice tampering
    const existing = await Payment.findOne({
      gatewayOrderId: razorpay_order_id,
      paymentLinkId: link._id,
      invoiceId: link.invoiceId._id,
    }).lean();

    if (!existing) {
      throw httpError(404, 'Order does not belong to this payment link');
    }

    const sigValid = verifyCheckoutSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      keySecret: cfg.keySecret,
    });

    if (!sigValid) {
      throw httpError(400, 'Invalid Razorpay signature. Payment verification failed.');
    }

    const rpPaymentEntity = await client.payments.fetch(razorpay_payment_id);
    if (rpPaymentEntity.order_id && rpPaymentEntity.order_id !== razorpay_order_id) {
      throw httpError(400, 'Razorpay payment order mismatch');
    }

    const { result } = await runWithTransaction(async (session) => {
      return finalizeRazorpayPaymentCore({
        orderId: razorpay_order_id,
        gatewayPaymentId: razorpay_payment_id,
        signature: razorpay_signature,
        signatureVerified: true,
        viaWebhook: false,
        gatewayPaymentEntity: rpPaymentEntity,
        actor: { email: existing.submittedByLabel || 'payer@payment-link', role: 'third_party' },
        req,
        session,
      });
    });

    if (!result.authorizedOnly && result.payment?._id) {
      await PaymentLink.findByIdAndUpdate(link._id, {
        $set: { lastPaymentId: result.payment._id, lastUsedAt: new Date() },
      });
    }

    res.json({
      success: !result.authorizedOnly,
      pendingCapture: Boolean(result.authorizedOnly),
      receipt: result.payment?.status === 'Approved'
        ? {
            paymentId: result.payment._id,
            receiptNumber: result.payment.receiptNumber,
            paymentReference: result.payment.paymentReference,
            amount: result.payment.amount,
            paymentDate: result.payment.paymentDate,
            gatewayPaymentId: result.payment.gatewayPaymentId,
          }
        : null,
      invoice: result.invoice
        ? {
            invoiceNumber: result.invoice.invoiceNumber,
            status: result.invoice.status,
            paidAmount: result.invoice.paidAmount,
            balanceAmount: result.invoice.balanceAmount,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
};

exports.downloadPublicLinkReceipt = async (req, res, next) => {
  try {
    const link = await resolvePublicLink(req.params.token);
    const { paymentId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const payment = await Payment.findOne({
      _id: paymentId,
      paymentLinkId: link._id,
      status: 'Approved',
    })
      .populate('studentId', 'studentId fullName course year section')
      .populate('invoiceId')
      .lean();

    if (!payment) {
      throw httpError(404, 'Approved receipt for this payment link not found');
    }

    const settings = (await FeeSettings.findOne({ settingsKey: 'default' }).lean()) || {};
    streamReceiptPdf(res, {
      payment,
      invoice: payment.invoiceId,
      student: payment.studentId,
      settings,
      verifier: null,
    });
  } catch (err) {
    next(err);
  }
};

const crypto = require('crypto');
const mongoose = require('mongoose');
const Counter = require('../models/Counter');
const PlaygroundTransaction = require('../models/PlaygroundTransaction');
const FeeSettings = require('../models/FeeSettings');
const { toPaise, paiseToRupees } = require('../utils/money');
const { httpError, getVerifiedActor, createAuditLog } = require('../utils/feeHelpers');
const { streamReceiptPdf } = require('../utils/receiptGenerator');
const {
  readRazorpayConfig,
  getRazorpayClient,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  getPublicGatewayStatus,
} = require('../utils/razorpayConfig');

function assertPlaygroundEnvironment(requireReady = true) {
  const cfg = readRazorpayConfig();
  if (cfg.mode !== 'test' || cfg.isLiveMode) {
    throw httpError(
      403,
      'Payment Testing Playground is strictly blocked in Live Mode. Switch RAZORPAY_MODE=test to use the testing sandbox.'
    );
  }
  if (requireReady) {
    if (!cfg.enabled) {
      throw httpError(
        503,
        'Razorpay Test Gateway is disabled (RAZORPAY_ENABLED=false). Enable Test Mode with rzp_test_ keys in backend .env to run checkout tests.'
      );
    }
    if (!cfg.isConfigured) {
      throw httpError(503, `Razorpay Test Mode misconfigured: ${cfg.errors.join(' ')}`);
    }
  }
  return cfg;
}

exports.getPlaygroundStatus = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const cfg = readRazorpayConfig();

    const [createdCount, capturedCount, failedCount, webhookVerifiedCount] = await Promise.all([
      PlaygroundTransaction.countDocuments({}),
      PlaygroundTransaction.countDocuments({ status: 'Captured' }),
      PlaygroundTransaction.countDocuments({ status: 'Failed' }),
      PlaygroundTransaction.countDocuments({ webhookVerified: true }),
    ]);

    res.json({
      success: true,
      blockedInLiveMode: cfg.isLiveMode,
      gateway: getPublicGatewayStatus(actor.role === 'admin'),
      stats: {
        totalTestOrders: createdCount,
        capturedCount,
        failedCount,
        webhookVerifiedCount,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.getPlaygroundTransactions = async (req, res, next) => {
  try {
    assertPlaygroundEnvironment(false);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const transactions = await PlaygroundTransaction.find({})
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    res.json({ success: true, transactions });
  } catch (err) {
    next(err);
  }
};

exports.createPlaygroundOrder = async (req, res, next) => {
  try {
    const cfg = assertPlaygroundEnvironment(true);
    const client = getRazorpayClient();
    const actor = await getVerifiedActor(req);

    const { amount, label = 'Admin Gateway Test', scenarioType = 'standard_checkout' } = req.body;
    const parsedNum = Number(amount);
    if (!Number.isFinite(parsedNum) || parsedNum < 1 || parsedNum > 500000) {
      throw httpError(400, 'Test payment amount must be between INR 1 and INR 5,00,000');
    }
    const amountPaise = toPaise(parsedNum);
    const amountRupees = paiseToRupees(amountPaise);

    const yr = new Date().getFullYear();
    const seq = await Counter.getNextSequence(`playground-${yr}`);
    const reference = `PG-TEST-${yr}-${String(seq).padStart(5, '0')}`;

    let rpOrder;
    try {
      rpOrder = await client.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt: reference,
        notes: {
          isPlaygroundTest: 'true',
          scenarioType: String(scenarioType || 'standard_checkout'),
          label: String(label || 'Admin Gateway Test').slice(0, 80),
        },
      });
    } catch (sdkErr) {
      const e = new Error(sdkErr?.error?.description || sdkErr?.message || 'Razorpay Test Order API error');
      e.status = 502;
      throw e;
    }

    const tx = await PlaygroundTransaction.create({
      reference,
      isTest: true,
      mode: 'test',
      label: String(label || `Test Payment INR ${amountRupees}`).trim().slice(0, 120),
      scenarioType,
      amount: amountRupees,
      amountPaise,
      currency: 'INR',
      gatewayOrderId: rpOrder.id,
      gatewayStatus: rpOrder.status || 'created',
      status: 'Created',
      createdBy: actor._id,
      eventTimeline: [
        {
          source: 'order_api',
          status: 'created',
          note: `Razorpay Test Order ${rpOrder.id} created for INR ${amountRupees}`,
          timestamp: new Date(),
        },
      ],
    });

    await createAuditLog({
      actor,
      action: 'PLAYGROUND_TEST_RUN',
      entityType: 'PlaygroundTransaction',
      entityId: tx._id,
      details: { action: 'order_created', reference, gatewayOrderId: rpOrder.id, amountPaise, scenarioType },
      req,
    });

    res.status(201).json({
      success: true,
      transaction: tx,
      order: {
        id: rpOrder.id,
        amount: amountRupees,
        amountPaise,
        currency: 'INR',
        receipt: reference,
      },
      keyId: cfg.keyId,
      mode: 'test',
    });
  } catch (err) {
    next(err);
  }
};

exports.verifyPlaygroundPayment = async (req, res, next) => {
  try {
    const cfg = assertPlaygroundEnvironment(true);
    const client = getRazorpayClient();
    const actor = await getVerifiedActor(req);

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw httpError(400, 'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required');
    }

    const tx = await PlaygroundTransaction.findOne({ gatewayOrderId: razorpay_order_id });
    if (!tx) throw httpError(404, 'Playground test order not found');

    const sigValid = verifyCheckoutSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      keySecret: cfg.keySecret,
    });

    if (!sigValid) {
      await PlaygroundTransaction.findByIdAndUpdate(tx._id, {
        $push: {
          eventTimeline: {
            source: 'verify_api',
            status: 'signature_rejected',
            note: 'Checkout HMAC SHA256 signature verification failed cleanly (blocked)',
            timestamp: new Date(),
          },
        },
      });
      throw httpError(400, 'Invalid Checkout HMAC signature — verification rejected cleanly.');
    }

    const rpPayment = await client.payments.fetch(razorpay_payment_id);
    if (Number(rpPayment.amount) !== tx.amountPaise) {
      throw httpError(400, 'Amount mismatch between Razorpay Test Payment and Playground Order');
    }

    if (rpPayment.status === 'authorized') {
      const updated = await PlaygroundTransaction.findByIdAndUpdate(
        tx._id,
        {
          $set: {
            status: 'Authorized',
            gatewayStatus: 'authorized',
            gatewayPaymentId: razorpay_payment_id,
            gatewaySignatureVerified: true,
            gatewayMethod: rpPayment.method || 'card',
          },
          $push: {
            eventTimeline: {
              source: 'verify_api',
              status: 'authorized_only',
              note: 'Payment authorized only — held before capture',
              timestamp: new Date(),
            },
          },
        },
        { new: true }
      );
      return res.status(202).json({ success: false, pendingCapture: true, transaction: updated });
    }

    if (rpPayment.status !== 'captured') {
      throw httpError(409, `Test payment status is "${rpPayment.status}" (expected "captured")`);
    }

    const yr = new Date().getFullYear();
    const seq = await Counter.getNextSequence(`pg-receipt-${yr}`);
    const receiptNumber = tx.receiptNumber || `TEST-RCP-${yr}-${String(seq).padStart(5, '0')}`;

    const updated = await PlaygroundTransaction.findByIdAndUpdate(
      tx._id,
      {
        $set: {
          status: 'Captured',
          gatewayStatus: 'captured',
          gatewayPaymentId: razorpay_payment_id,
          gatewaySignatureVerified: true,
          gatewayMethod: rpPayment.method || 'upi',
          receiptNumber,
          capturedAt: tx.capturedAt || new Date(),
        },
        $push: {
          eventTimeline: {
            source: 'verify_api',
            status: 'captured',
            note: `Signature verified + Razorpay Test API confirmed capture (${razorpay_payment_id})`,
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    await createAuditLog({
      actor,
      action: 'PLAYGROUND_TEST_RUN',
      entityType: 'PlaygroundTransaction',
      entityId: updated._id,
      details: { action: 'verified', receiptNumber, gatewayOrderId: razorpay_order_id, gatewayPaymentId: razorpay_payment_id },
      req,
    });

    res.json({
      success: true,
      message: `Playground payment captured. Watermarked test receipt ${receiptNumber} ready.`,
      transaction: updated,
    });
  } catch (err) {
    next(err);
  }
};

exports.recordPlaygroundFailure = async (req, res, next) => {
  try {
    assertPlaygroundEnvironment(false);
    const { orderId, paymentId = '', code = '', description = 'Simulated / Test payment failure' } = req.body;
    const tx = await PlaygroundTransaction.findOne({ gatewayOrderId: orderId });
    if (!tx) throw httpError(404, 'Playground order not found');
    if (tx.status === 'Captured') return res.json({ success: true, transaction: tx });

    const updated = await PlaygroundTransaction.findByIdAndUpdate(
      tx._id,
      {
        $set: {
          status: 'Failed',
          gatewayStatus: 'failed',
          failureCode: String(code || 'TEST_FAILURE'),
          failureDescription: String(description).slice(0, 300),
          ...(paymentId ? { gatewayPaymentId: paymentId } : {}),
        },
        $push: {
          eventTimeline: {
            source: 'checkout_callback',
            status: 'failed',
            note: description,
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    res.json({ success: true, transaction: updated });
  } catch (err) {
    next(err);
  }
};

exports.simulatePlaygroundWebhookCheck = async (req, res, next) => {
  try {
    const cfg = assertPlaygroundEnvironment(true);
    const actor = await getVerifiedActor(req);
    const { transactionId, eventType = 'payment.captured', tamperSignature = false, forceAmountMismatch = false } = req.body;

    if (!mongoose.Types.ObjectId.isValid(transactionId)) {
      throw httpError(400, 'Valid playground transaction ID required');
    }
    const tx = await PlaygroundTransaction.findById(transactionId);
    if (!tx) throw httpError(404, 'Playground transaction not found');

    if (!cfg.webhookSecret) {
      throw httpError(400, 'Configure RAZORPAY_WEBHOOK_SECRET in backend .env to run signed webhook diagnostics.');
    }

    const simAmount = forceAmountMismatch ? tx.amountPaise + 100 : tx.amountPaise;
    const simPaymentId = tx.gatewayPaymentId || `pay_test_${crypto.randomBytes(6).toString('hex')}`;
    const bodyObj = {
      entity: 'event',
      account_id: 'acc_test_sandbox',
      event: eventType,
      payload: {
        payment: {
          entity: {
            id: simPaymentId,
            entity: 'payment',
            amount: simAmount,
            currency: 'INR',
            status: eventType === 'payment.failed' ? 'failed' : 'captured',
            order_id: tx.gatewayOrderId,
            method: 'upi',
          },
        },
      },
    };
    const rawBuffer = Buffer.from(JSON.stringify(bodyObj), 'utf8');
    let sig = crypto.createHmac('sha256', cfg.webhookSecret).update(rawBuffer).digest('hex');
    if (tamperSignature) {
      sig = '0'.repeat(64);
    }

    const sigOk = verifyWebhookSignature({ rawBody: rawBuffer, signature: sig, webhookSecret: cfg.webhookSecret });
    if (!sigOk) {
      await PlaygroundTransaction.findByIdAndUpdate(tx._id, {
        $push: {
          eventTimeline: {
            source: 'test_tool',
            status: 'webhook_tamper_blocked',
            note: 'Tampered webhook signature correctly rejected by HMAC-SHA256 guard.',
            timestamp: new Date(),
          },
        },
      });
      return res.json({
        success: true,
        outcome: 'blocked_tampered_signature',
        message: 'Success: Tampered webhook signature was cleanly rejected by HMAC verification.',
      });
    }

    if (forceAmountMismatch && simAmount !== tx.amountPaise) {
      await PlaygroundTransaction.findByIdAndUpdate(tx._id, {
        $push: {
          eventTimeline: {
            source: 'test_tool',
            status: 'webhook_mismatch_blocked',
            note: `Amount mismatch detected cleanly (Order: ${tx.amountPaise}p vs Webhook: ${simAmount}p).`,
            timestamp: new Date(),
          },
        },
      });
      return res.json({
        success: true,
        outcome: 'blocked_amount_mismatch',
        message: 'Success: Amount tampering mismatch was cleanly caught and blocked.',
      });
    }

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const receiptSeq = await Counter.getNextSequence(`pg-receipt-${new Date().getFullYear()}`);
      const receiptNumber = tx.receiptNumber || `TEST-RCP-${new Date().getFullYear()}-${String(receiptSeq).padStart(5, '0')}`;
      const updated = await PlaygroundTransaction.findByIdAndUpdate(
        tx._id,
        {
          $set: {
            status: 'Captured',
            gatewayStatus: 'captured',
            gatewayPaymentId: simPaymentId,
            webhookVerified: true,
            receiptNumber,
            capturedAt: tx.capturedAt || new Date(),
          },
          $inc: { webhookEventCount: 1 },
          $push: {
            eventTimeline: {
              source: 'webhook',
              status: eventType,
              note: `Signed Test-Mode webhook (${eventType}) verified cleanly`,
              timestamp: new Date(),
            },
          },
        },
        { new: true }
      );
      await createAuditLog({
        actor,
        action: 'PLAYGROUND_TEST_RUN',
        entityType: 'PlaygroundTransaction',
        entityId: tx._id,
        details: { action: 'webhook_diagnostic', eventType, simPaymentId },
        req,
      });
      return res.json({
        success: true,
        outcome: 'verified_webhook_processed',
        message: `Signed ${eventType} webhook diagnostic succeeded.`,
        transaction: updated,
      });
    }

    const updated = await PlaygroundTransaction.findByIdAndUpdate(
      tx._id,
      {
        $set: {
          status: eventType === 'payment.failed' ? 'Failed' : tx.status,
          gatewayStatus: eventType === 'payment.failed' ? 'failed' : tx.gatewayStatus,
          webhookVerified: true,
        },
        $inc: { webhookEventCount: 1 },
        $push: {
          eventTimeline: {
            source: 'webhook',
            status: eventType,
            note: `Signed diagnostic webhook (${eventType}) recorded`,
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    res.json({
      success: true,
      outcome: 'verified_webhook_processed',
      message: `Signed ${eventType} webhook diagnostic succeeded.`,
      transaction: updated,
    });
  } catch (err) {
    next(err);
  }
};

exports.downloadPlaygroundReceiptPdf = async (req, res, next) => {
  try {
    assertPlaygroundEnvironment(false);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) throw httpError(400, 'Invalid test transaction ID');

    const tx = await PlaygroundTransaction.findById(id).populate('createdBy', 'name email').lean();
    if (!tx) throw httpError(404, 'Test transaction not found');
    if (tx.status !== 'Captured') {
      throw httpError(400, 'Watermarked test receipts are available for Captured test transactions only');
    }

    const settings = (await FeeSettings.findOne({ settingsKey: 'default' }).lean()) || {};
    const syntheticInvoice = {
      invoiceNumber: `SANDBOX-${tx.reference}`,
      title: `Testing Playground — ${tx.label}`,
      academicYear: 'SANDBOX-TEST',
      totalAmount: tx.amount,
      discountAmount: 0,
      lateFeeAmount: 0,
      paidAmount: tx.amount,
      balanceAmount: 0,
      feeComponents: [{ name: tx.label || 'Test Scenario Amount', amount: tx.amount }],
    };
    const syntheticStudent = {
      fullName: 'Sandbox Test Student',
      studentId: 'TEST-MODE-000',
      course: 'Testing Playground',
      year: 'Test',
      section: 'A',
    };
    const syntheticPayment = {
      ...tx,
      paymentReference: tx.reference,
      paymentSource: 'razorpay',
      paymentMethod: 'Razorpay',
      transactionReference: tx.gatewayPaymentId || tx.gatewayOrderId,
      paymentDate: tx.capturedAt || tx.createdAt,
      verificationDate: tx.capturedAt || tx.createdAt,
      status: 'Approved',
      isTest: true,
    };

    streamReceiptPdf(res, {
      payment: syntheticPayment,
      invoice: syntheticInvoice,
      student: syntheticStudent,
      settings,
      verifier: tx.createdBy,
      previouslyPaidAmount: 0,
      isTestReceipt: true,
    });
  } catch (err) {
    next(err);
  }
};

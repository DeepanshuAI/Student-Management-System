const crypto = require('crypto');
const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Counter = require('../models/Counter');
const Refund = require('../models/Refund');
const PaymentLink = require('../models/PaymentLink');
const RazorpayWebhookEvent = require('../models/RazorpayWebhookEvent');
const PlaygroundTransaction = require('../models/PlaygroundTransaction');
const { toPaise, paiseToRupees, getInvoicePaiseSnapshot } = require('../utils/money');
const { runWithTransaction } = require('../utils/transactionHelper');
const {
  httpError,
  getVerifiedActor,
  assertDemoScope,
  canAccessStudent,
  createAuditLog,
  notifyAdminUsers,
  finalizeRazorpayPaymentCore,
} = require('../utils/feeHelpers');
const {
  readRazorpayConfig,
  assertRazorpayReady,
  getRazorpayClient,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  getPublicGatewayStatus,
} = require('../utils/razorpayConfig');

function buildSyntheticWebhookEventId(rawBodyBuffer, payload) {
  const evt = payload?.event || 'unknown';
  const entityId =
    payload?.payload?.payment?.entity?.id ||
    payload?.payload?.order?.entity?.id ||
    payload?.payload?.refund?.entity?.id ||
    '';
  const digest = crypto.createHash('sha256').update(rawBodyBuffer).digest('hex').slice(0, 16);
  return `evt_hash_${evt}_${entityId}_${digest}`;
}

function normalizeGatewayError(err, fallback = 'Razorpay API communication failed') {
  const apiDesc = err?.error?.description || err?.description || err?.message || fallback;
  const wrapped = new Error(apiDesc);
  wrapped.status = err?.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502;
  return wrapped;
}

exports.getGatewayStatus = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    res.json({
      success: true,
      gateway: getPublicGatewayStatus(actor.role === 'admin'),
    });
  } catch (err) {
    next(err);
  }
};

exports.createOrder = async (req, res, next) => {
  try {
    const cfg = assertRazorpayReady();
    const client = getRazorpayClient();
    const actor = await getVerifiedActor(req);

    const { invoiceId, amount, remarks = '' } = req.body;
    if (!invoiceId || !mongoose.Types.ObjectId.isValid(invoiceId)) {
      throw httpError(400, 'Valid invoice ID is required');
    }

    const invoice = await Invoice.findById(invoiceId)
      .populate('studentId', 'studentId admissionNumber fullName email phone className course year section isDemo')
      .lean();

    if (!invoice) {
      throw httpError(404, 'Invoice not found');
    }

    assertDemoScope(actor, invoice, 'invoice');
    if (cfg.isLiveMode && invoice.isDemo) {
      throw httpError(403, 'Live Razorpay checkout cannot be used against demo student invoices.');
    }

    const studentObjectId = invoice.studentId?._id || invoice.studentId;
    if (!canAccessStudent(actor, studentObjectId)) {
      throw httpError(403, 'Access denied. You cannot initiate online payment for this invoice.');
    }

    if (invoice.status === 'Cancelled') {
      throw httpError(400, `Invoice ${invoice.invoiceNumber} is cancelled and cannot be paid`);
    }

    const snap = getInvoicePaiseSnapshot(invoice);
    if (invoice.status === 'Paid' || snap.balanceAmountPaise <= 0) {
      throw httpError(400, `Invoice ${invoice.invoiceNumber} is already paid in full`);
    }

    // Server always validates & computes amount in integer paise; never trust client totals/balances
    let requestedPaise = snap.balanceAmountPaise;
    if (amount !== undefined && amount !== null && String(amount).trim() !== '') {
      const parsedNum = Number(amount);
      if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
        throw httpError(400, 'Payment amount must be a positive number');
      }
      requestedPaise = toPaise(parsedNum);
    }

    if (!Number.isInteger(requestedPaise) || requestedPaise < 100) {
      throw httpError(400, 'Minimum online payment amount is INR 1.00');
    }

    if (requestedPaise > snap.balanceAmountPaise) {
      throw httpError(
        400,
        `Payment amount (INR ${paiseToRupees(requestedPaise)}) exceeds remaining balance (INR ${paiseToRupees(
          snap.balanceAmountPaise
        )})`
      );
    }

    // Prevent accidental duplicate order creation from repeated button clicks within 10 minutes
    const recentWindow = new Date(Date.now() - 10 * 60 * 1000);
    const existingOpenOrder = await Payment.findOne({
      invoiceId: invoice._id,
      paymentSource: 'razorpay',
      gatewayMode: cfg.mode,
      amountPaise: requestedPaise,
      status: 'Gateway Created',
      submittedBy: actor._id,
      createdAt: { $gte: recentWindow },
    })
      .sort({ createdAt: -1 })
      .lean();

    if (existingOpenOrder?.gatewayOrderId) {
      return res.json({
        success: true,
        reusedOrder: true,
        order: {
          id: existingOpenOrder.gatewayOrderId,
          amount: existingOpenOrder.amount,
          amountPaise: existingOpenOrder.amountPaise,
          currency: 'INR',
          receipt: existingOpenOrder.paymentReference,
        },
        keyId: cfg.keyId,
        mode: cfg.mode,
        paymentId: existingOpenOrder._id,
        paymentReference: existingOpenOrder.paymentReference,
        prefill: {
          name: invoice.studentId?.fullName || actor.name || '',
          email: invoice.studentId?.email || actor.email || '',
          contact: invoice.studentId?.phone || '',
        },
        invoice: {
          _id: invoice._id,
          invoiceNumber: invoice.invoiceNumber,
          title: invoice.title,
          balanceAmount: paiseToRupees(snap.balanceAmountPaise),
        },
      });
    }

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
          invoiceId: String(invoice._id),
          invoiceNumber: invoice.invoiceNumber,
          studentId: String(studentObjectId),
          studentAdmissionNo: invoice.studentId?.studentId || '',
          paymentReference,
          gatewayMode: cfg.mode,
        },
      });
    } catch (sdkErr) {
      throw normalizeGatewayError(sdkErr, 'Failed to create Razorpay order');
    }

    const now = new Date();
    const paymentDoc = await Payment.create({
      paymentReference,
      studentId: studentObjectId,
      invoiceId: invoice._id,
      amount: paiseToRupees(requestedPaise),
      amountPaise: requestedPaise,
      paymentSource: 'razorpay',
      paymentMethod: 'Razorpay',
      currency: 'INR',
      isDemo: Boolean(invoice.isDemo),
      isTest: Boolean(invoice.isDemo && cfg.isTestMode),
      gatewayProvider: 'razorpay',
      gatewayMode: cfg.mode,
      gatewayOrderId: rpOrder.id,
      gatewayStatus: rpOrder.status || 'created',
      settlementStatus: 'Awaiting Verification',
      paymentDate: now,
      remarks: String(remarks || '').trim().slice(0, 500),
      status: 'Gateway Created',
      submittedBy: actor._id,
      submittedByLabel: `${actor.name} (${actor.role})`,
      submissionHistory: [
        {
          version: 1,
          action: 'GATEWAY_ORDER_CREATED',
          amount: paiseToRupees(requestedPaise),
          amountPaise: requestedPaise,
          transactionReference: rpOrder.id,
          paymentDate: now,
          note: `Razorpay order ${rpOrder.id} created (${cfg.mode.toUpperCase()} mode)`,
          actorId: actor._id,
          actorRole: actor.role,
          timestamp: now,
        },
      ],
    });

    await createAuditLog({
      actor,
      action: 'RAZORPAY_ORDER_CREATED',
      entityType: 'Payment',
      entityId: paymentDoc._id,
      details: {
        paymentReference,
        gatewayOrderId: rpOrder.id,
        gatewayMode: cfg.mode,
        invoiceNumber: invoice.invoiceNumber,
        amount: paiseToRupees(requestedPaise),
        amountPaise: requestedPaise,
      },
      req,
    });

    res.status(201).json({
      success: true,
      reusedOrder: false,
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
        name: invoice.studentId?.fullName || actor.name || '',
        email: invoice.studentId?.email || actor.email || '',
        contact: invoice.studentId?.phone || '',
      },
      invoice: {
        _id: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        title: invoice.title,
        balanceAmount: paiseToRupees(snap.balanceAmountPaise),
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.verifyCheckoutPayment = async (req, res, next) => {
  try {
    const cfg = assertRazorpayReady();
    const client = getRazorpayClient();
    const actor = await getVerifiedActor(req);

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      throw httpError(
        400,
        'razorpay_order_id, razorpay_payment_id, and razorpay_signature are all required'
      );
    }

    const existing = await Payment.findOne({ gatewayOrderId: razorpay_order_id }).lean();
    if (!existing) {
      throw httpError(404, `No fee payment order found for "${razorpay_order_id}"`);
    }

    assertDemoScope(actor, existing, 'payment');
    if (cfg.isLiveMode && existing.isDemo) {
      throw httpError(403, 'Live Razorpay verification cannot settle demo payment records.');
    }

    if (!canAccessStudent(actor, existing.studentId)) {
      throw httpError(403, 'Access denied. You cannot verify payments for this student.');
    }

    // 1. Strict cryptographic HMAC SHA256 signature verification
    const signatureValid = verifyCheckoutSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      keySecret: cfg.keySecret,
    });

    if (!signatureValid) {
      await createAuditLog({
        actor,
        action: 'RAZORPAY_PAYMENT_FAILED',
        entityType: 'Payment',
        entityId: existing._id,
        details: {
          gatewayOrderId: razorpay_order_id,
          gatewayPaymentId: razorpay_payment_id,
          reason: 'Checkout HMAC signature mismatch',
        },
        req,
      });
      throw httpError(400, 'Invalid Razorpay signature. Payment could not be verified.');
    }

    // 2. Fetch authoritative payment state from Razorpay Server API
    let rpPaymentEntity;
    try {
      rpPaymentEntity = await client.payments.fetch(razorpay_payment_id);
    } catch (sdkErr) {
      throw normalizeGatewayError(sdkErr, 'Unable to verify payment status with Razorpay API');
    }

    if (rpPaymentEntity.order_id && rpPaymentEntity.order_id !== razorpay_order_id) {
      throw httpError(400, 'Razorpay payment does not belong to the requested order');
    }

    const { result } = await runWithTransaction(async (session) => {
      return finalizeRazorpayPaymentCore({
        orderId: razorpay_order_id,
        gatewayPaymentId: razorpay_payment_id,
        signature: razorpay_signature,
        signatureVerified: true,
        viaWebhook: false,
        gatewayPaymentEntity: rpPaymentEntity,
        actor,
        req,
        session,
      });
    });

    if (result.authorizedOnly) {
      return res.status(202).json({
        success: false,
        pendingCapture: true,
        message:
          'Payment is authorized by your bank but not yet captured. Invoice balance will update automatically once Razorpay captures the payment.',
        payment: result.payment,
      });
    }

    res.json({
      success: true,
      alreadyVerified: Boolean(result.alreadySettled),
      message: result.alreadySettled
        ? `Payment already confirmed (${result.payment.receiptNumber}).`
        : `Payment confirmed! Receipt ${result.payment.receiptNumber} generated.`,
      payment: result.payment,
      invoice: result.invoice,
    });
  } catch (err) {
    next(err);
  }
};

exports.markAttemptFailed = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { orderId, paymentId = '', code = '', description = '', status = 'Failed' } = req.body;

    if (!orderId) {
      throw httpError(400, 'Razorpay orderId is required');
    }

    const normalizedStatus = status === 'Cancelled' ? 'Cancelled' : 'Failed';
    const existing = await Payment.findOne({ gatewayOrderId: orderId });
    if (!existing) {
      throw httpError(404, 'Gateway payment attempt not found');
    }

    if (!canAccessStudent(actor, existing.studentId)) {
      throw httpError(403, 'Access denied');
    }

    // Never downgrade an already Approved payment
    if (existing.status === 'Approved') {
      return res.json({
        success: true,
        alreadyApproved: true,
        payment: existing,
      });
    }

    const updated = await Payment.findOneAndUpdate(
      { _id: existing._id, status: { $in: ['Gateway Created', 'Gateway Authorized'] } },
      {
        $set: {
          status: normalizedStatus,
          gatewayStatus: normalizedStatus === 'Cancelled' ? 'cancelled' : 'failed',
          settlementStatus: 'Failed',
          failureCode: String(code || '').slice(0, 80),
          failureDescription: String(description || (normalizedStatus === 'Cancelled' ? 'Cancelled by user' : 'Payment failed')).slice(0, 300),
          ...(paymentId ? { gatewayPaymentId: String(paymentId) } : {}),
        },
        $push: {
          submissionHistory: {
            version: (existing.submissionHistory?.length || 0) + 1,
            action: 'GATEWAY_FAILED',
            amount: existing.amount,
            amountPaise: existing.amountPaise,
            transactionReference: String(paymentId || orderId).toUpperCase(),
            paymentDate: new Date(),
            note: description || normalizedStatus,
            actorId: actor._id,
            actorRole: actor.role,
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    if (updated) {
      await createAuditLog({
        actor,
        action: 'RAZORPAY_PAYMENT_FAILED',
        entityType: 'Payment',
        entityId: updated._id,
        details: {
          gatewayOrderId: orderId,
          gatewayPaymentId: paymentId,
          status: normalizedStatus,
          code,
          description,
        },
        req,
      });
    }

    res.json({
      success: true,
      message:
        normalizedStatus === 'Cancelled'
          ? 'Checkout was cancelled. You can retry anytime without duplicate charges.'
          : 'Payment failure recorded. You may retry payment now.',
      payment: updated || existing,
    });
  } catch (err) {
    next(err);
  }
};

exports.handleWebhook = async (req, res, next) => {
  try {
    const cfg = readRazorpayConfig();
    if (!cfg.webhookSecret) {
      return res.status(503).json({
        success: false,
        message: 'Razorpay webhook secret is not configured on the server',
      });
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.body;

    if (!Buffer.isBuffer(rawBody) || !signature) {
      return res.status(400).json({
        success: false,
        message: 'Missing raw webhook body or X-Razorpay-Signature header',
      });
    }

    const valid = verifyWebhookSignature({
      rawBody,
      signature: String(signature),
      webhookSecret: cfg.webhookSecret,
    });

    if (!valid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Razorpay webhook signature',
      });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ success: false, message: 'Malformed webhook JSON payload' });
    }

    const eventType = String(payload?.event || 'unknown');
    const paymentEntity = payload?.payload?.payment?.entity || null;
    const orderEntity = payload?.payload?.order?.entity || null;
    const refundEntity = payload?.payload?.refund?.entity || null;

    const gatewayOrderId = String(paymentEntity?.order_id || orderEntity?.id || '');
    const gatewayPaymentId = String(paymentEntity?.id || refundEntity?.payment_id || '');
    const gatewayRefundId = String(refundEntity?.id || '');

    const headerEventId = req.headers['x-razorpay-event-id'];
    const eventId = String(headerEventId || '').trim() || buildSyntheticWebhookEventId(rawBody, payload);

    // Idempotent webhook deduplication
    let webhookDoc;
    try {
      webhookDoc = await RazorpayWebhookEvent.create({
        eventId,
        eventType,
        gatewayOrderId,
        gatewayPaymentId,
        gatewayRefundId,
        status: 'processed',
        payloadSummary: {
          amount: paymentEntity?.amount || orderEntity?.amount || refundEntity?.amount || 0,
          currency: paymentEntity?.currency || orderEntity?.currency || 'INR',
          status: paymentEntity?.status || orderEntity?.status || refundEntity?.status || '',
        },
      });
    } catch (dupErr) {
      if (dupErr?.code === 11000) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          eventId,
          message: 'Webhook event already processed',
        });
      }
      throw dupErr;
    }

    try {
      // Check first if this order belongs to the isolated Admin Testing Playground
      const pgTx = gatewayOrderId
        ? await PlaygroundTransaction.findOne({ gatewayOrderId })
        : gatewayPaymentId
          ? await PlaygroundTransaction.findOne({ gatewayPaymentId })
          : null;

      if (pgTx) {
        webhookDoc.isTest = true;
        if (eventType === 'payment.captured' || eventType === 'order.paid') {
          const capturedEntity = paymentEntity || {
            id: gatewayPaymentId || `pay_wh_${Date.now()}`,
            status: 'captured',
            method: pgTx.gatewayMethod || 'upi',
            amount: pgTx.amountPaise,
            currency: 'INR',
          };
          const receiptSeq = await Counter.getNextSequence(`pg-receipt-${new Date().getFullYear()}`);
          const testReceiptNumber = pgTx.receiptNumber || `TEST-RCP-${new Date().getFullYear()}-${String(receiptSeq).padStart(5, '0')}`;
          await PlaygroundTransaction.findByIdAndUpdate(pgTx._id, {
            $set: {
              status: 'Captured',
              gatewayStatus: 'captured',
              gatewayPaymentId: capturedEntity.id || pgTx.gatewayPaymentId,
              gatewayMethod: capturedEntity.method || pgTx.gatewayMethod,
              receiptNumber: testReceiptNumber,
              webhookVerified: true,
              capturedAt: pgTx.capturedAt || new Date(),
            },
            $inc: { webhookEventCount: 1 },
            $push: {
              eventTimeline: {
                source: 'webhook',
                status: eventType,
                note: `Webhook ${eventType} processed idempotently (${eventId})`,
                timestamp: new Date(),
              },
            },
          });
        } else if (eventType === 'payment.failed') {
          if (pgTx.status !== 'Captured') {
            await PlaygroundTransaction.findByIdAndUpdate(pgTx._id, {
              $set: {
                status: 'Failed',
                gatewayStatus: 'failed',
                webhookVerified: true,
                failureCode: paymentEntity?.error_code || 'PAYMENT_FAILED',
                failureDescription: paymentEntity?.error_description || 'Webhook reported failed payment',
              },
              $inc: { webhookEventCount: 1 },
              $push: {
                eventTimeline: {
                  source: 'webhook',
                  status: 'payment.failed',
                  note: paymentEntity?.error_description || 'Payment failed via webhook',
                  timestamp: new Date(),
                },
              },
            });
          }
        } else if (eventType === 'refund.processed') {
          await PlaygroundTransaction.findByIdAndUpdate(pgTx._id, {
            $set: { status: 'Refunded', gatewayStatus: 'refunded', webhookVerified: true },
            $inc: { webhookEventCount: 1 },
            $push: {
              eventTimeline: {
                source: 'webhook',
                status: 'refund.processed',
                note: `Refund ${gatewayRefundId || 'processed'} acknowledged via webhook`,
                timestamp: new Date(),
              },
            },
          });
        }
        await webhookDoc.save();
        return res.status(200).json({ success: true, playground: true, eventId, eventType });
      }

      // Handle real Student Fee / Payment Link Razorpay transactions
      if (eventType === 'payment.captured' || eventType === 'order.paid') {
        const orderIdToFinalize = gatewayOrderId;
        const payEntity = paymentEntity || {
          id: gatewayPaymentId,
          order_id: orderIdToFinalize,
          amount: orderEntity?.amount,
          currency: orderEntity?.currency || 'INR',
          status: 'captured',
        };

        if (!orderIdToFinalize) {
          webhookDoc.status = 'ignored';
          webhookDoc.notes = 'Missing order_id on webhook event';
          await webhookDoc.save();
          return res.status(200).json({ success: true, ignored: true, reason: webhookDoc.notes });
        }

        const existingPay = await Payment.findOne({ gatewayOrderId: orderIdToFinalize }).lean();
        if (!existingPay) {
          webhookDoc.status = 'ignored';
          webhookDoc.notes = `No matching fee order found for ${orderIdToFinalize}`;
          await webhookDoc.save();
          return res.status(200).json({ success: true, ignored: true, reason: webhookDoc.notes });
        }

        await runWithTransaction(async (session) => {
          return finalizeRazorpayPaymentCore({
            orderId: orderIdToFinalize,
            gatewayPaymentId: payEntity.id || gatewayPaymentId,
            viaWebhook: true,
            gatewayPaymentEntity: payEntity,
            req,
            session,
          });
        });

        await createAuditLog({
          actor: { email: 'webhook@razorpay', role: 'system' },
          action: 'RAZORPAY_WEBHOOK_PROCESSED',
          entityType: 'RazorpayWebhookEvent',
          entityId: webhookDoc._id,
          details: { eventId, eventType, gatewayOrderId: orderIdToFinalize, gatewayPaymentId: payEntity.id },
          req,
        });
      } else if (eventType === 'payment.failed') {
        if (gatewayOrderId) {
          const existing = await Payment.findOne({ gatewayOrderId });
          if (existing && existing.status !== 'Approved') {
            await Payment.findByIdAndUpdate(existing._id, {
              $set: {
                status: 'Failed',
                gatewayStatus: 'failed',
                settlementStatus: 'Failed',
                webhookVerified: true,
                failureCode: String(paymentEntity?.error_code || 'GATEWAY_FAILED'),
                failureDescription: String(
                  paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed at Razorpay'
                ).slice(0, 300),
                ...(gatewayPaymentId && !existing.gatewayPaymentId ? { gatewayPaymentId } : {}),
              },
              $push: {
                submissionHistory: {
                  version: (existing.submissionHistory?.length || 0) + 1,
                  action: 'GATEWAY_FAILED',
                  amount: existing.amount,
                  amountPaise: existing.amountPaise,
                  transactionReference: String(gatewayPaymentId || gatewayOrderId).toUpperCase(),
                  paymentDate: new Date(),
                  note: paymentEntity?.error_description || 'Payment failed webhook received',
                  actorRole: 'system',
                  timestamp: new Date(),
                },
              },
            });

            await createAuditLog({
              actor: { email: 'webhook@razorpay', role: 'system' },
              action: 'RAZORPAY_PAYMENT_FAILED',
              entityType: 'Payment',
              entityId: existing._id,
              details: {
                eventId,
                gatewayOrderId,
                gatewayPaymentId,
                errorCode: paymentEntity?.error_code,
                errorDescription: paymentEntity?.error_description,
              },
              req,
            });
          }
        }
      } else if (eventType === 'refund.processed') {
        if (gatewayPaymentId) {
          const existing = await Payment.findOne({ gatewayPaymentId }).lean();
          if (existing) {
            await createAuditLog({
              actor: { email: 'webhook@razorpay', role: 'system' },
              action: 'RAZORPAY_REFUND_WEBHOOK',
              entityType: 'Payment',
              entityId: existing._id,
              details: {
                eventId,
                gatewayPaymentId,
                gatewayRefundId,
                refundAmountPaise: refundEntity?.amount || 0,
              },
              req,
            });

            await notifyAdminUsers({
              studentId: existing.studentId,
              type: 'refund_updated',
              title: `Razorpay Refund Webhook — ${gatewayRefundId || existing.paymentReference}`,
              message: `Razorpay processed refund ${gatewayRefundId} for INR ${paiseToRupees(
                refundEntity?.amount || 0
              )} on payment ${existing.paymentReference}.`,
              invoiceId: existing.invoiceId,
              paymentId: existing._id,
            });
          }
        }
      } else if (eventType === 'payment.authorized') {
        if (gatewayOrderId) {
          await Payment.findOneAndUpdate(
            { gatewayOrderId, status: 'Gateway Created' },
            {
              $set: {
                status: 'Gateway Authorized',
                gatewayStatus: 'authorized',
                webhookVerified: true,
                ...(gatewayPaymentId ? { gatewayPaymentId } : {}),
              },
            }
          );
        }
      } else {
        webhookDoc.status = 'ignored';
        webhookDoc.notes = `Unhandled webhook event type "${eventType}"`;
        await webhookDoc.save();
      }

      return res.status(200).json({ success: true, eventId, eventType });
    } catch (procErr) {
      webhookDoc.status = 'failed';
      webhookDoc.notes = procErr.message;
      await webhookDoc.save();
      if (procErr.status && procErr.status >= 400 && procErr.status < 500) {
        // Return 200 or 409/400 carefully; for deterministic validation errors on webhook keep event logged
        return res.status(procErr.status).json({ success: false, message: procErr.message });
      }
      throw procErr;
    }
  } catch (err) {
    next(err);
  }
};

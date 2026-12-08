const mongoose = require('mongoose');
const Refund = require('../models/Refund');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const Counter = require('../models/Counter');
const {
  toPaise,
  paiseToRupees,
  getPaymentPaise,
  getPaymentRefundedPaise,
  getInvoicePaiseSnapshot,
} = require('../utils/money');
const { runWithTransaction } = require('../utils/transactionHelper');
const {
  httpError,
  getVerifiedActor,
  demoMatch,
  assertDemoScope,
  createAuditLog,
  notifyStudentPortalUsers,
} = require('../utils/feeHelpers');

exports.getRefunds = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { status, search, page = 1, limit = 25 } = req.query;
    const query = { ...demoMatch(actor) };
    if (status && status !== 'all') query.status = status;

    if (search) {
      const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [{ refundReference: rx }, { refundTransactionRef: rx }, { reason: rx }];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [refunds, total] = await Promise.all([
      Refund.find(query)
        .populate('studentId', 'studentId fullName course year section')
        .populate('invoiceId', 'invoiceNumber title academicYear balanceAmount status')
        .populate('paymentId', 'paymentReference receiptNumber transactionReference amount refundedAmount paymentDate')
        .populate('initiatedBy', 'name email')
        .populate('approvedBy', 'name email')
        .populate('completedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Refund.countDocuments(query),
    ]);

    res.json({
      success: true,
      refunds,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

exports.createRefundRequest = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { paymentId, refundAmount, reason, refundMethod = 'UPI', notes = '' } = req.body;

    if (!paymentId || !refundAmount || !reason) {
      throw httpError(400, 'Approved payment ID, refund amount, and refund reason are required');
    }

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const payment = await Payment.findById(paymentId).lean();
    if (!payment) throw httpError(404, 'Payment record not found');
    assertDemoScope(actor, payment, 'payment');
    if (payment.status !== 'Approved') {
      throw httpError(400, 'Refunds can only be initiated against Approved payments');
    }

    const origPaise = getPaymentPaise(payment);
    const refundPaise = toPaise(refundAmount);
    if (!Number.isInteger(refundPaise) || refundPaise < 100) {
      throw httpError(400, 'Refund amount must be at least INR 1');
    }

    const existingOpenOrCompleted = await Refund.find({
      paymentId: payment._id,
      status: { $in: ['Requested', 'Approved', 'Completed'] },
    })
      .select('refundAmount refundAmountPaise status')
      .lean();

    const committedPaise = existingOpenOrCompleted.reduce(
      (sum, r) => sum + (Number.isInteger(r.refundAmountPaise) ? r.refundAmountPaise : toPaise(r.refundAmount)),
      0
    );
    const completedRefundedPaise = Math.max(
      getPaymentRefundedPaise(payment),
      existingOpenOrCompleted
        .filter((r) => r.status === 'Completed')
        .reduce((s, r) => s + (Number.isInteger(r.refundAmountPaise) ? r.refundAmountPaise : toPaise(r.refundAmount)), 0)
    );
    const pendingRefundPaise = existingOpenOrCompleted
      .filter((r) => r.status !== 'Completed')
      .reduce((s, r) => s + (Number.isInteger(r.refundAmountPaise) ? r.refundAmountPaise : toPaise(r.refundAmount)), 0);

    const refundablePaise = Math.max(0, origPaise - Math.max(committedPaise, completedRefundedPaise + pendingRefundPaise));

    if (refundPaise > refundablePaise) {
      throw httpError(
        400,
        `Refund amount (INR ${paiseToRupees(refundPaise).toFixed(2)}) exceeds remaining refundable balance (INR ${paiseToRupees(refundablePaise).toFixed(2)})`
      );
    }

    const yr = new Date().getFullYear();
    const seq = await Counter.getNextSequence(`refund-${yr}`);
    const refundReference = `REF-${yr}-${String(seq).padStart(5, '0')}`;

    const refund = await Refund.create({
      refundReference,
      paymentId: payment._id,
      studentId: payment.studentId,
      invoiceId: payment.invoiceId,
      originalAmount: paiseToRupees(origPaise),
      originalAmountPaise: origPaise,
      refundAmount: paiseToRupees(refundPaise),
      refundAmountPaise: refundPaise,
      reason: String(reason).trim(),
      refundMethod,
      notes: String(notes || '').trim(),
      status: 'Requested',
      isDemo: Boolean(payment.isDemo),
      initiatedBy: actor._id,
    });

    await createAuditLog({
      actor,
      action: 'REFUND_REQUESTED',
      entityType: 'Refund',
      entityId: refund._id,
      details: {
        refundReference,
        paymentReference: payment.paymentReference,
        refundAmount: refund.refundAmount,
        reason: refund.reason,
      },
      req,
    });

    const populated = await Refund.findById(refund._id)
      .populate('studentId', 'studentId fullName course')
      .populate('invoiceId', 'invoiceNumber title')
      .populate('paymentId', 'paymentReference receiptNumber transactionReference amount')
      .lean();

    res.status(201).json({
      success: true,
      message: `Refund request ${refundReference} created (pending approval & bank payout).`,
      refund: populated,
    });
  } catch (err) {
    next(err);
  }
};

exports.approveRefundRequest = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const refund = await Refund.findOneAndUpdate(
      { _id: req.params.id, status: 'Requested' },
      {
        $set: {
          status: 'Approved',
          approvedBy: actor._id,
          approvedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!refund) {
      const existing = await Refund.findById(req.params.id).lean();
      if (!existing) throw httpError(404, 'Refund record not found');
      throw httpError(409, `Refund is already ${existing.status}`);
    }

    await createAuditLog({
      actor,
      action: 'REFUND_APPROVED',
      entityType: 'Refund',
      entityId: refund._id,
      details: { refundReference: refund.refundReference, refundAmount: refund.refundAmount },
      req,
    });

    res.json({
      success: true,
      message: 'Refund approved. Transfer money via school bank/UPI and record the refund UTR to complete.',
      refund,
    });
  } catch (err) {
    next(err);
  }
};

exports.rejectRefundRequest = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const rejectionReason = String(req.body.rejectionReason || '').trim();
    if (!rejectionReason || rejectionReason.length < 3) {
      throw httpError(400, 'A rejection reason (at least 3 characters) is required');
    }

    const refund = await Refund.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ['Requested', 'Approved'] } },
      {
        $set: {
          status: 'Rejected',
          rejectedBy: actor._id,
          rejectedAt: new Date(),
          rejectionReason,
        },
      },
      { new: true }
    );

    if (!refund) {
      const existing = await Refund.findById(req.params.id).lean();
      if (!existing) throw httpError(404, 'Refund record not found');
      throw httpError(409, `Cannot reject a refund in status "${existing.status}"`);
    }

    await createAuditLog({
      actor,
      action: 'REFUND_REJECTED',
      entityType: 'Refund',
      entityId: refund._id,
      details: { refundReference: refund.refundReference, rejectionReason },
      req,
    });

    res.json({ success: true, message: 'Refund request rejected', refund });
  } catch (err) {
    next(err);
  }
};

exports.completeRefund = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { refundTransactionRef, refundDate, notes = '' } = req.body;
    const cleanRef = String(refundTransactionRef || '').trim().toUpperCase();

    if (!/^[A-Z0-9_-]{6,40}$/.test(cleanRef)) {
      throw httpError(400, 'Please enter the actual bank/UPI refund transaction reference (6–40 alphanumeric chars)');
    }

    const parsedDate = refundDate ? new Date(refundDate) : new Date();
    if (Number.isNaN(parsedDate.getTime())) {
      throw httpError(400, 'Invalid refund date');
    }

    const { result } = await runWithTransaction(async (session) => {
      const claimedRefund = await Refund.findOneAndUpdate(
        { _id: req.params.id, status: 'Approved' },
        {
          $set: {
            status: 'Completed',
            refundTransactionRef: cleanRef,
            refundDate: parsedDate,
            completedBy: actor._id,
            completedAt: new Date(),
            ...(notes ? { notes: String(notes).trim() } : {}),
          },
        },
        { new: true, session: session || undefined }
      );

      if (!claimedRefund) {
        const existing = await Refund.findById(req.params.id).session(session || null).lean();
        if (!existing) throw httpError(404, 'Refund record not found');
        if (existing.status === 'Requested') {
          throw httpError(409, 'Refund must be approved before marking as completed');
        }
        throw httpError(409, `Refund has already been ${existing.status.toLowerCase()}`);
      }

      const refundPaise = Number.isInteger(claimedRefund.refundAmountPaise)
        ? claimedRefund.refundAmountPaise
        : toPaise(claimedRefund.refundAmount);

      // Atomically guard against exceeding original payment amount
      const payAmtP = { $ifNull: ['$amountPaise', { $round: [{ $multiply: ['$amount', 100] }, 0] }] };
      const payRefP = { $ifNull: ['$refundedAmountPaise', { $round: [{ $multiply: [{ $ifNull: ['$refundedAmount', 0] }, 100] }, 0] }] };
      const newPayRefP = { $add: [payRefP, refundPaise] };

      const updatedPayment = await Payment.findOneAndUpdate(
        {
          _id: claimedRefund.paymentId,
          status: 'Approved',
          $expr: { $lte: [newPayRefP, payAmtP] },
        },
        [
          {
            $set: {
              amountPaise: payAmtP,
              refundedAmountPaise: newPayRefP,
              refundedAmount: { $divide: [newPayRefP, 100] },
            },
          },
        ],
        { new: true, session: session || undefined }
      );

      if (!updatedPayment) {
        if (!session) {
          await Refund.findByIdAndUpdate(claimedRefund._id, {
            $set: { status: 'Approved', refundTransactionRef: '' },
            $unset: { completedBy: '', completedAt: '', refundDate: '' },
          });
        }
        throw httpError(409, 'Refund exceeds original approved payment balance');
      }

      // Update Invoice refundedAmount and recalculate balanceAmount / status in integer paise
      const invoice = await Invoice.findById(claimedRefund.invoiceId).session(session || null);
      if (invoice) {
        const snap = getInvoicePaiseSnapshot(invoice);
        const nextRefundedP = snap.refundedAmountPaise + refundPaise;
        const nextNetPaidP = Math.max(0, snap.paidAmountPaise - nextRefundedP);
        const nextBalanceP = Math.max(0, snap.netPayablePaise - nextNetPaidP);

        invoice.totalAmountPaise = snap.totalAmountPaise;
        invoice.discountAmountPaise = snap.discountAmountPaise;
        invoice.lateFeeAmountPaise = snap.lateFeeAmountPaise;
        invoice.paidAmountPaise = snap.paidAmountPaise;
        invoice.refundedAmountPaise = nextRefundedP;
        invoice.refundedAmount = paiseToRupees(nextRefundedP);
        invoice.balanceAmountPaise = nextBalanceP;
        invoice.balanceAmount = paiseToRupees(nextBalanceP);

        if (invoice.status !== 'Cancelled') {
          if (nextBalanceP <= 0) invoice.status = 'Paid';
          else if (nextNetPaidP > 0) invoice.status = 'Partially Paid';
          else invoice.status = new Date(invoice.dueDate) < new Date() ? 'Overdue' : 'Unpaid';
        }
        await invoice.save({ session: session || undefined });
      }

      await createAuditLog({
        actor,
        action: 'REFUND_COMPLETED',
        entityType: 'Refund',
        entityId: claimedRefund._id,
        details: {
          refundReference: claimedRefund.refundReference,
          refundTransactionRef: cleanRef,
          refundAmount: claimedRefund.refundAmount,
          paymentReference: updatedPayment.paymentReference,
          invoiceNumber: invoice?.invoiceNumber,
        },
        req,
        session,
      });

      await notifyStudentPortalUsers({
        studentId: claimedRefund.studentId,
        type: 'refund_updated',
        title: `Fee Refund Completed — ${claimedRefund.refundReference}`,
        message: `Your refund of INR ${claimedRefund.refundAmount.toFixed(2)} (Ref: ${cleanRef}) against ${updatedPayment.paymentReference} has been completed.`,
        invoiceId: claimedRefund.invoiceId,
        paymentId: claimedRefund.paymentId,
        session,
      });

      return { refund: claimedRefund, payment: updatedPayment, invoice };
    });

    res.json({
      success: true,
      message: `Refund ${result.refund.refundReference} completed and financial balances updated.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

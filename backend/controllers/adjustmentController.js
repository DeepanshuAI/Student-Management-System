const mongoose = require('mongoose');
const Invoice = require('../models/Invoice');
const LateFeePolicy = require('../models/LateFeePolicy');
const {
  toPaise,
  paiseToRupees,
  calculatePercentagePaise,
  getInvoicePaiseSnapshot,
} = require('../utils/money');
const {
  httpError,
  getVerifiedActor,
  createAuditLog,
  annotateInvoice,
  startOfTodayUtc,
} = require('../utils/feeHelpers');

const CONCESSION_TYPES = [
  'Scholarship',
  'Sibling Discount',
  'Financial Assistance',
  'Special Concession',
  'Administrative Adjustment',
];

exports.applyInvoiceConcession = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { id } = req.params;
    const { type, mode = 'FIXED', value, reason, approvedBy } = req.body;

    if (!CONCESSION_TYPES.includes(type)) {
      throw httpError(400, `Concession type must be one of: ${CONCESSION_TYPES.join(', ')}`);
    }
    if (!reason || String(reason).trim().length < 3) {
      throw httpError(400, 'Please enter a valid concession/discount reason');
    }

    const numericVal = Number(value);
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      throw httpError(400, 'Concession value must be greater than zero');
    }

    const invoice = await Invoice.findById(id);
    if (!invoice) throw httpError(404, 'Invoice not found');
    if (invoice.status === 'Cancelled') {
      throw httpError(400, 'Cannot apply discount to a cancelled invoice');
    }

    const snap = getInvoicePaiseSnapshot(invoice);
    let concessionPaise = 0;

    if (mode === 'PERCENTAGE') {
      if (numericVal > 100) {
        throw httpError(400, 'Percentage discount cannot exceed 100%');
      }
      concessionPaise = calculatePercentagePaise(snap.totalAmountPaise, numericVal);
    } else if (mode === 'FIXED') {
      concessionPaise = toPaise(numericVal);
    } else {
      throw httpError(400, 'Discount mode must be FIXED or PERCENTAGE');
    }

    if (concessionPaise <= 0) {
      throw httpError(400, 'Calculated discount must be greater than ₹0.00');
    }

    const newTotalDiscountPaise = snap.discountAmountPaise + concessionPaise;
    if (newTotalDiscountPaise > snap.totalAmountPaise) {
      throw httpError(
        400,
        `Total discounts (INR ${paiseToRupees(newTotalDiscountPaise).toFixed(2)}) cannot exceed gross fee amount (INR ${paiseToRupees(snap.totalAmountPaise).toFixed(2)})`
      );
    }

    const newNetPayablePaise = Math.max(0, snap.totalAmountPaise - newTotalDiscountPaise + snap.lateFeeAmountPaise);
    if (snap.netPaidPaise > newNetPayablePaise) {
      throw httpError(
        409,
        `Cannot reduce payable below net collected amount (INR ${paiseToRupees(snap.netPaidPaise).toFixed(2)}). Process a refund first if adjusting a paid invoice.`
      );
    }

    const newBalancePaise = Math.max(0, newNetPayablePaise - snap.netPaidPaise);
    const concessionRupees = paiseToRupees(concessionPaise);
    const now = new Date();

    invoice.totalAmountPaise = snap.totalAmountPaise;
    invoice.discountAmountPaise = newTotalDiscountPaise;
    invoice.discountAmount = paiseToRupees(newTotalDiscountPaise);
    invoice.lateFeeAmountPaise = snap.lateFeeAmountPaise;
    invoice.paidAmountPaise = snap.paidAmountPaise;
    invoice.refundedAmountPaise = snap.refundedAmountPaise;
    invoice.balanceAmountPaise = newBalancePaise;
    invoice.balanceAmount = paiseToRupees(newBalancePaise);
    invoice.status = newBalancePaise <= 0 ? 'Paid' : snap.netPaidPaise > 0 ? 'Partially Paid' : invoice.status;

    invoice.concessions.push({
      type,
      mode,
      value: numericVal,
      amount: concessionRupees,
      amountPaise: concessionPaise,
      reason: String(reason).trim(),
      appliedBy: actor._id,
      approvedBy: approvedBy && mongoose.Types.ObjectId.isValid(approvedBy) ? approvedBy : actor._id,
      appliedAt: now,
    });

    invoice.adjustments.push({
      kind: 'CONCESSION',
      label: `${type} (${mode === 'PERCENTAGE' ? `${numericVal}%` : `INR ${concessionRupees.toFixed(2)}`})`,
      amount: -concessionRupees,
      amountPaise: -concessionPaise,
      reason: String(reason).trim(),
      appliedBy: actor._id,
      appliedAt: now,
    });

    await invoice.save();

    await createAuditLog({
      actor,
      action: 'CONCESSION_APPLIED',
      entityType: 'Invoice',
      entityId: invoice._id,
      details: {
        invoiceNumber: invoice.invoiceNumber,
        type,
        mode,
        value: numericVal,
        concessionAmount: concessionRupees,
        newBalanceAmount: invoice.balanceAmount,
        reason: String(reason).trim(),
      },
      req,
    });

    res.json({
      success: true,
      message: `${type} of INR ${concessionRupees.toFixed(2)} applied to ${invoice.invoiceNumber}`,
      invoice: annotateInvoice(invoice),
    });
  } catch (err) {
    next(err);
  }
};

exports.getLateFeePolicies = async (req, res, next) => {
  try {
    const policies = await LateFeePolicy.find()
      .populate('feeStructureIds', 'name academicYear')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, policies });
  } catch (err) {
    next(err);
  }
};

exports.createLateFeePolicy = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const {
      name,
      academicYear,
      applicableClasses = [],
      feeStructureIds = [],
      gracePeriodDays = 0,
      chargeType,
      amount = 0,
      percentage = 0,
      maxLateFeeAmount,
      isActive = true,
    } = req.body;

    if (!name || !academicYear || !['FIXED', 'PERCENTAGE'].includes(chargeType)) {
      throw httpError(400, 'Policy name, academic year, and charge type (FIXED or PERCENTAGE) are required');
    }

    if (chargeType === 'FIXED' && Number(amount) <= 0) {
      throw httpError(400, 'Fixed late fee amount must be greater than zero');
    }
    if (chargeType === 'PERCENTAGE' && (Number(percentage) <= 0 || Number(percentage) > 100)) {
      throw httpError(400, 'Percentage late fee must be between 0 and 100');
    }

    const policy = await LateFeePolicy.create({
      name: String(name).trim(),
      academicYear: String(academicYear).trim(),
      applicableClasses: Array.isArray(applicableClasses) ? applicableClasses.filter(Boolean) : [],
      feeStructureIds: Array.isArray(feeStructureIds) ? feeStructureIds.filter(Boolean) : [],
      gracePeriodDays: Math.max(0, parseInt(gracePeriodDays, 10) || 0),
      chargeType,
      amount: chargeType === 'FIXED' ? Number(amount) : 0,
      amountPaise: chargeType === 'FIXED' ? toPaise(amount) : 0,
      percentage: chargeType === 'PERCENTAGE' ? Number(percentage) : 0,
      maxLateFeeAmount: maxLateFeeAmount !== undefined && maxLateFeeAmount !== '' ? Number(maxLateFeeAmount) : undefined,
      maxLateFeePaise: maxLateFeeAmount !== undefined && maxLateFeeAmount !== '' ? toPaise(maxLateFeeAmount) : undefined,
      isActive: Boolean(isActive),
      createdBy: actor._id,
    });

    await createAuditLog({
      actor,
      action: 'LATE_FEE_POLICY_CREATED',
      entityType: 'LateFeePolicy',
      entityId: policy._id,
      details: { name: policy.name, academicYear: policy.academicYear, chargeType, gracePeriodDays: policy.gracePeriodDays },
      req,
    });

    res.status(201).json({ success: true, message: 'Late fee policy created', policy });
  } catch (err) {
    next(err);
  }
};

exports.toggleLateFeePolicy = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const policy = await LateFeePolicy.findById(req.params.id);
    if (!policy) throw httpError(404, 'Late fee policy not found');
    policy.isActive = !policy.isActive;
    policy.updatedBy = actor._id;
    await policy.save();

    await createAuditLog({
      actor,
      action: 'LATE_FEE_POLICY_UPDATED',
      entityType: 'LateFeePolicy',
      entityId: policy._id,
      details: { isActive: policy.isActive },
      req,
    });

    res.json({ success: true, message: `Late fee policy ${policy.isActive ? 'activated' : 'deactivated'}`, policy });
  } catch (err) {
    next(err);
  }
};

function computePolicyLateFeePaise(policy, invoice) {
  const snap = getInvoicePaiseSnapshot(invoice);
  const basePaise = Math.max(0, snap.totalAmountPaise - snap.discountAmountPaise);
  let feePaise = 0;

  if (policy.chargeType === 'FIXED') {
    feePaise = Number.isInteger(policy.amountPaise) ? policy.amountPaise : toPaise(policy.amount || 0);
  } else {
    feePaise = calculatePercentagePaise(basePaise, policy.percentage || 0);
  }

  const maxP = Number.isInteger(policy.maxLateFeePaise)
    ? policy.maxLateFeePaise
    : policy.maxLateFeeAmount
      ? toPaise(policy.maxLateFeeAmount)
      : null;
  if (maxP !== null && maxP >= 0) {
    feePaise = Math.min(feePaise, maxP);
  }

  return Math.max(0, feePaise);
}

exports.previewLateFeeForPolicy = async (req, res, next) => {
  try {
    const policy = await LateFeePolicy.findById(req.params.policyId).lean();
    if (!policy) throw httpError(404, 'Late fee policy not found');

    const cutoffDate = startOfTodayUtc();
    cutoffDate.setUTCDate(cutoffDate.getUTCDate() - (policy.gracePeriodDays || 0));

    const query = {
      academicYear: policy.academicYear,
      status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
      balanceAmount: { $gt: 0 },
      dueDate: { $lt: cutoffDate },
    };

    if (policy.feeStructureIds?.length > 0) {
      query.feeStructureId = { $in: policy.feeStructureIds };
    }

    const candidates = await Invoice.find(query)
      .populate('studentId', 'studentId fullName course year section')
      .sort({ dueDate: 1 })
      .lean();

    const filtered = candidates.filter((inv) => {
      if (policy.applicableClasses?.length > 0 && !policy.applicableClasses.includes(inv.studentId?.course)) {
        return false;
      }
      // Exclude invoices that already had this specific policy applied
      const alreadyApplied = (inv.adjustments || []).some(
        (adj) => adj.kind === 'LATE_FEE' && String(adj.policyId) === String(policy._id)
      );
      return !alreadyApplied;
    });

    const preview = filtered.map((inv) => {
      const suggestedPaise = computePolicyLateFeePaise(policy, inv);
      return {
        invoiceId: inv._id,
        invoiceNumber: inv.invoiceNumber,
        student: inv.studentId,
        dueDate: inv.dueDate,
        currentBalance: inv.balanceAmount,
        existingLateFee: inv.lateFeeAmount || 0,
        suggestedLateFee: paiseToRupees(suggestedPaise),
      };
    });

    res.json({ success: true, policy, candidates: preview });
  } catch (err) {
    next(err);
  }
};

exports.applyLateFeesConfirmed = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { policyId } = req.params;
    const { invoiceIds, customAmounts = {} } = req.body;

    if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
      throw httpError(400, 'Select at least one invoice to apply late fee after review');
    }

    const policy = await LateFeePolicy.findById(policyId).lean();
    if (!policy) throw httpError(404, 'Late fee policy not found');
    if (!policy.isActive) throw httpError(400, 'Late fee policy is inactive');

    const updatedInvoices = [];
    const skipped = [];

    for (const invId of invoiceIds) {
      const invoice = await Invoice.findById(invId);
      if (!invoice || !['Unpaid', 'Partially Paid', 'Overdue'].includes(invoice.status)) {
        skipped.push({ invoiceId: invId, reason: 'Invoice not eligible or already settled/cancelled' });
        continue;
      }

      const alreadyApplied = (invoice.adjustments || []).some(
        (adj) => adj.kind === 'LATE_FEE' && String(adj.policyId) === String(policy._id)
      );
      if (alreadyApplied) {
        skipped.push({ invoiceId: invId, invoiceNumber: invoice.invoiceNumber, reason: 'Policy already applied to this invoice' });
        continue;
      }

      const feePaise =
        customAmounts[invId] !== undefined
          ? toPaise(customAmounts[invId])
          : computePolicyLateFeePaise(policy, invoice);

      if (feePaise <= 0) {
        skipped.push({ invoiceId: invId, invoiceNumber: invoice.invoiceNumber, reason: 'Fee amount is zero' });
        continue;
      }

      const snap = getInvoicePaiseSnapshot(invoice);
      const nextLateFeePaise = snap.lateFeeAmountPaise + feePaise;
      const nextNetPayablePaise = Math.max(0, snap.totalAmountPaise - snap.discountAmountPaise + nextLateFeePaise);
      const nextBalancePaise = Math.max(0, nextNetPayablePaise - snap.netPaidPaise);
      const addedRupees = paiseToRupees(feePaise);

      invoice.totalAmountPaise = snap.totalAmountPaise;
      invoice.discountAmountPaise = snap.discountAmountPaise;
      invoice.paidAmountPaise = snap.paidAmountPaise;
      invoice.refundedAmountPaise = snap.refundedAmountPaise;
      invoice.lateFeeAmountPaise = nextLateFeePaise;
      invoice.lateFeeAmount = paiseToRupees(nextLateFeePaise);
      invoice.balanceAmountPaise = nextBalancePaise;
      invoice.balanceAmount = paiseToRupees(nextBalancePaise);
      if (invoice.status === 'Unpaid' && new Date(invoice.dueDate) < startOfTodayUtc()) {
        invoice.status = 'Overdue';
      }

      invoice.adjustments.push({
        kind: 'LATE_FEE',
        label: policy.name,
        amount: addedRupees,
        amountPaise: feePaise,
        reason: `Late fee policy "${policy.name}" confirmed after ${policy.gracePeriodDays} day grace period`,
        policyId: policy._id,
        appliedBy: actor._id,
        appliedAt: new Date(),
      });

      await invoice.save();
      updatedInvoices.push(annotateInvoice(invoice));

      await createAuditLog({
        actor,
        action: 'LATE_FEE_APPLIED',
        entityType: 'Invoice',
        entityId: invoice._id,
        details: {
          invoiceNumber: invoice.invoiceNumber,
          policyName: policy.name,
          addedLateFee: addedRupees,
          newBalanceAmount: invoice.balanceAmount,
        },
        req,
      });
    }

    res.json({
      success: true,
      message: `Late fee applied to ${updatedInvoices.length} invoice(s). Skipped ${skipped.length}.`,
      appliedCount: updatedInvoices.length,
      skipped,
      invoices: updatedInvoices,
    });
  } catch (err) {
    next(err);
  }
};

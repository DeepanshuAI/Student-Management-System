const Invoice = require('../models/Invoice');
const Student = require('../models/Student');
const ReminderPolicy = require('../models/ReminderPolicy');
const FeeReminderLog = require('../models/FeeReminderLog');
const { getInvoicePaiseSnapshot, paiseToRupees } = require('../utils/money');
const {
  httpError,
  getVerifiedActor,
  createAuditLog,
  notifyStudentPortalUsers,
  syncOverdueInvoices,
  startOfTodayUtc,
} = require('../utils/feeHelpers');

function classifyUrgency(dueDate, status) {
  const today = startOfTodayUtc();
  const due = new Date(dueDate);
  const dueUtc = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()));
  const diffDays = Math.round((dueUtc.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));

  if (diffDays < 0) return { urgency: 'Overdue', daysDelta: diffDays };
  if (diffDays === 0) return { urgency: 'Due Today', daysDelta: 0 };
  if (diffDays <= 7) return { urgency: 'Approaching Due', daysDelta: diffDays };
  if (status === 'Partially Paid') return { urgency: 'Partially Paid', daysDelta: diffDays };
  return { urgency: 'Upcoming', daysDelta: diffDays };
}

exports.getReminderPolicy = async (req, res, next) => {
  try {
    let policy = await ReminderPolicy.findOne({ policyKey: 'default' }).lean();
    if (!policy) {
      policy = await ReminderPolicy.create({ policyKey: 'default' });
    }
    res.json({ success: true, policy });
  } catch (err) {
    next(err);
  }
};

exports.updateReminderPolicy = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { enabledMilestones, isActive } = req.body;

    let policy = await ReminderPolicy.findOne({ policyKey: 'default' });
    if (!policy) policy = new ReminderPolicy({ policyKey: 'default' });

    if (Array.isArray(enabledMilestones)) {
      policy.enabledMilestones = Array.from(
        new Set(enabledMilestones.map((n) => parseInt(n, 10)).filter((n) => Number.isInteger(n) && n >= -60 && n <= 90))
      ).sort((a, b) => a - b);
    }
    if (isActive !== undefined) policy.isActive = Boolean(isActive);
    policy.updatedBy = actor._id;
    await policy.save();

    await createAuditLog({
      actor,
      action: 'REMINDER_POLICY_UPDATED',
      entityType: 'ReminderPolicy',
      entityId: policy._id,
      details: { enabledMilestones: policy.enabledMilestones, isActive: policy.isActive },
      req,
    });

    res.json({ success: true, message: 'Reminder schedule updated', policy });
  } catch (err) {
    next(err);
  }
};

exports.getPendingFeeStudents = async (req, res, next) => {
  try {
    await syncOverdueInvoices();
    const { course, section, urgency = 'all', academicYear } = req.query;

    const studentFilter = {};
    if (course && course !== 'all') studentFilter.course = course;
    if (section && section !== 'all') studentFilter.section = section;

    const matchingStudents = Object.keys(studentFilter).length
      ? await Student.find(studentFilter).select('_id').lean()
      : null;

    const invoiceQuery = {
      status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
      balanceAmount: { $gt: 0 },
    };
    if (academicYear && academicYear !== 'all') invoiceQuery.academicYear = academicYear;
    if (matchingStudents) invoiceQuery.studentId = { $in: matchingStudents.map((s) => s._id) };

    const openInvoices = await Invoice.find(invoiceQuery)
      .populate('studentId', 'studentId fullName course year section email phone')
      .sort({ dueDate: 1 })
      .lean();

    const rows = openInvoices
      .map((inv) => {
        const cls = classifyUrgency(inv.dueDate, inv.status);
        return {
          invoiceId: inv._id,
          invoiceNumber: inv.invoiceNumber,
          title: inv.title,
          academicYear: inv.academicYear,
          student: inv.studentId,
          dueDate: inv.dueDate,
          status: inv.status,
          outstandingBalance: inv.balanceAmount,
          urgency: cls.urgency,
          daysDelta: cls.daysDelta,
        };
      })
      .filter((r) => urgency === 'all' || r.urgency === urgency);

    res.json({ success: true, items: rows, total: rows.length });
  } catch (err) {
    next(err);
  }
};

async function sendSingleInvoiceReminder({ invoice, milestoneKey, actor, customMessage = '', req = null }) {
  const todayKey = new Date().toISOString().split('T')[0];
  const idempotencyKey = `${invoice._id}:${milestoneKey}:${todayKey}`;

  const existing = await FeeReminderLog.findOne({ idempotencyKey }).lean();
  if (existing) {
    return { sent: false, skippedReason: 'Already reminded today for this milestone' };
  }

  const snap = getInvoicePaiseSnapshot(invoice);
  if (snap.balanceAmountPaise <= 0) {
    return { sent: false, skippedReason: 'No outstanding balance' };
  }

  const outstandingRupees = paiseToRupees(snap.balanceAmountPaise);
  const dueStr = new Date(invoice.dueDate).toLocaleDateString('en-IN');
  const title = `Fee Payment Reminder — ${invoice.invoiceNumber}`;
  const defaultMsg =
    new Date(invoice.dueDate) < startOfTodayUtc()
      ? `Reminder: Invoice ${invoice.invoiceNumber} (${invoice.title}) for ${invoice.studentId?.fullName || 'Student'} has an overdue balance of INR ${outstandingRupees.toFixed(2)} (was due ${dueStr}).`
      : `Reminder: Invoice ${invoice.invoiceNumber} (${invoice.title}) for ${invoice.studentId?.fullName || 'Student'} has an outstanding balance of INR ${outstandingRupees.toFixed(2)} due on ${dueStr}.`;
  const message = customMessage ? `${customMessage} (${invoice.invoiceNumber}: INR ${outstandingRupees.toFixed(2)}, due ${dueStr})` : defaultMsg;

  await notifyStudentPortalUsers({
    studentId: invoice.studentId?._id || invoice.studentId,
    type: 'fee_reminder',
    title,
    message,
    invoiceId: invoice._id,
  });

  const User = require('../models/User');
  const recipientCount = await User.countDocuments({
    role: { $in: ['parent', 'student'] },
    linkedStudentIds: invoice.studentId?._id || invoice.studentId,
  });

  const log = await FeeReminderLog.create({
    idempotencyKey,
    invoiceId: invoice._id,
    studentId: invoice.studentId?._id || invoice.studentId,
    milestoneKey,
    channel: 'IN_APP',
    title,
    message,
    outstandingAmount: outstandingRupees,
    outstandingAmountPaise: snap.balanceAmountPaise,
    recipientCount,
    sentBy: actor._id,
  });

  await createAuditLog({
    actor,
    action: 'REMINDER_SENT',
    entityType: 'FeeReminderLog',
    entityId: log._id,
    details: { invoiceNumber: invoice.invoiceNumber, milestoneKey, recipientCount },
    req,
  });

  return { sent: true, log };
}

exports.sendBulkReminders = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { invoiceIds, customMessage = '' } = req.body;

    if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
      throw httpError(400, 'Select at least one invoice/student to remind');
    }

    const invoices = await Invoice.find({
      _id: { $in: invoiceIds },
      status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
      balanceAmount: { $gt: 0 },
    })
      .populate('studentId', 'studentId fullName course')
      .lean();

    let sentCount = 0;
    let skippedCount = 0;

    for (const inv of invoices) {
      try {
        const result = await sendSingleInvoiceReminder({
          invoice: inv,
          milestoneKey: 'MANUAL',
          actor,
          customMessage: String(customMessage || '').trim(),
          req,
        });
        if (result.sent) sentCount += 1;
        else skippedCount += 1;
      } catch (err) {
        if (err.code === 11000) skippedCount += 1;
        else throw err;
      }
    }

    res.json({
      success: true,
      message: `Sent ${sentCount} reminder(s). Skipped ${skippedCount} duplicate/settled item(s).`,
      sentCount,
      skippedCount,
    });
  } catch (err) {
    next(err);
  }
};

exports.runDueMilestoneCheck = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    await syncOverdueInvoices();

    let policy = await ReminderPolicy.findOne({ policyKey: 'default' }).lean();
    if (!policy) policy = { enabledMilestones: [-7, -3, 0, 3], isActive: true };
    if (!policy.isActive) {
      return res.json({ success: true, message: 'Reminder policy is currently paused', sentCount: 0, skippedCount: 0 });
    }

    const openInvoices = await Invoice.find({
      status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
      balanceAmount: { $gt: 0 },
    })
      .populate('studentId', 'studentId fullName')
      .lean();

    const today = startOfTodayUtc();
    let sentCount = 0;
    let skippedCount = 0;

    for (const inv of openInvoices) {
      const due = new Date(inv.dueDate);
      const dueUtc = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()));
      // Negative = before due date (e.g. -7 means 7 days before), Positive = after due date (+3)
      const deltaFromDue = Math.round((today.getTime() - dueUtc.getTime()) / (24 * 60 * 60 * 1000));
      if (!policy.enabledMilestones.includes(deltaFromDue)) continue;

      const milestoneKey =
        deltaFromDue === 0
          ? 'ON_DUE_DATE'
          : deltaFromDue < 0
            ? `BEFORE_${Math.abs(deltaFromDue)}_DAYS`
            : `AFTER_${deltaFromDue}_DAYS`;

      try {
        const result = await sendSingleInvoiceReminder({ invoice: inv, milestoneKey, actor, req });
        if (result.sent) sentCount += 1;
        else skippedCount += 1;
      } catch (err) {
        if (err.code === 11000) skippedCount += 1;
        else throw err;
      }
    }

    res.json({
      success: true,
      message: `Due-date reminder sweep finished: sent ${sentCount}, skipped ${skippedCount} already-notified.`,
      sentCount,
      skippedCount,
    });
  } catch (err) {
    next(err);
  }
};

exports.getReminderHistory = async (req, res, next) => {
  try {
    const logs = await FeeReminderLog.find()
      .populate('studentId', 'studentId fullName course year section')
      .populate('invoiceId', 'invoiceNumber title dueDate status')
      .populate('sentBy', 'name email')
      .sort({ sentAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, logs });
  } catch (err) {
    next(err);
  }
};

const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/Student');
const Counter = require('../models/Counter');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const FeeSettings = require('../models/FeeSettings');
const FeeAuditLog = require('../models/FeeAuditLog');
const Notification = require('../models/Notification');
const { storeEvidenceBuffer, loadEvidenceById, deleteEvidenceById } = require('../utils/evidenceStorage');
const { buildUpiPaymentUri, generateUpiQrDataUrl } = require('../utils/upiQr');
const { runWithTransaction } = require('../utils/transactionHelper');
const { streamReceiptPdf } = require('../utils/receiptGenerator');
const { streamInvoicePdf } = require('../utils/invoicePdfGenerator');
const { getPublicGatewayStatus } = require('../utils/razorpayConfig');
const {
  toPaise,
  paiseToRupees,
  getInvoicePaiseSnapshot,
  getPaymentPaise,
} = require('../utils/money');
const {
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
  getOrCreateFeeSettings,
  serializeSettingsForRole,
  annotateInvoice,
  approvePaymentCore,
} = require('../utils/feeHelpers');

// ═════════════════════════════════════════════════════════════════════════════
// FEE STRUCTURES (Admin Only)
// ═════════════════════════════════════════════════════════════════════════════

exports.getFeeStructures = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { academicYear, isActive, className, search, page = 1, limit = 50 } = req.query;
    const query = { ...demoMatch(actor) };

    if (academicYear && academicYear !== 'all') query.academicYear = academicYear;
    if (isActive === 'true') query.isActive = true;
    if (isActive === 'false') query.isActive = false;
    if (className && className !== 'all') query.applicableClasses = className;
    if (search) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [{ name: rx }, { description: rx }, { academicYear: rx }];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const [structures, total] = await Promise.all([
      FeeStructure.find(query)
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      FeeStructure.countDocuments(query),
    ]);

    res.json({
      success: true,
      structures,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

exports.createFeeStructure = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { name, description, academicYear, applicableClasses, applicableYears, feeComponents, paymentSchedule, dueDate, isActive } = req.body;

    if (!Array.isArray(feeComponents) || feeComponents.length === 0) {
      throw httpError(400, 'At least one fee component is required');
    }

    const sanitizedComponents = feeComponents.map((c) => {
      const compName = String(c?.name || '').trim();
      const compAmt = round2(Number(c?.amount));
      if (!compName) throw httpError(400, 'Every fee component must have a name');
      if (!Number.isFinite(compAmt) || compAmt < 0) throw httpError(400, `Invalid amount for component "${compName}"`);
      return { name: compName, amount: compAmt };
    });

    const totalAmount = round2(sanitizedComponents.reduce((sum, c) => sum + c.amount, 0));
    if (totalAmount <= 0) {
      throw httpError(400, 'Total fee structure amount must be greater than 0');
    }

    const structure = await FeeStructure.create({
      name: String(name || '').trim(),
      description: String(description || '').trim(),
      academicYear: String(academicYear || '').trim(),
      applicableClasses: Array.isArray(applicableClasses) ? applicableClasses.map((c) => String(c).trim()).filter(Boolean) : [],
      applicableYears: Array.isArray(applicableYears) ? applicableYears.map((y) => String(y).trim()).filter(Boolean) : [],
      feeComponents: sanitizedComponents,
      totalAmount,
      paymentSchedule: paymentSchedule || 'Annual',
      dueDate: dueDate ? new Date(dueDate) : undefined,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      isDemo: Boolean(actor.isDemo),
      createdBy: actor._id,
    });

    await createAuditLog({
      actor,
      action: 'STRUCTURE_CREATED',
      entityType: 'FeeStructure',
      entityId: structure._id,
      details: { name: structure.name, totalAmount: structure.totalAmount, academicYear: structure.academicYear },
      req,
    });

    res.status(201).json({ success: true, message: 'Fee structure created', structure });
  } catch (err) {
    next(err);
  }
};

exports.updateFeeStructure = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const structure = await FeeStructure.findById(req.params.id);
    if (!structure) throw httpError(404, 'Fee structure not found');

    const { name, description, academicYear, applicableClasses, applicableYears, feeComponents, paymentSchedule, dueDate, isActive } = req.body;

    if (name !== undefined) structure.name = String(name).trim();
    if (description !== undefined) structure.description = String(description).trim();
    if (academicYear !== undefined) structure.academicYear = String(academicYear).trim();
    if (applicableClasses !== undefined) {
      structure.applicableClasses = Array.isArray(applicableClasses)
        ? applicableClasses.map((c) => String(c).trim()).filter(Boolean)
        : [];
    }
    if (applicableYears !== undefined) {
      structure.applicableYears = Array.isArray(applicableYears)
        ? applicableYears.map((y) => String(y).trim()).filter(Boolean)
        : [];
    }
    if (feeComponents !== undefined) {
      if (!Array.isArray(feeComponents) || feeComponents.length === 0) {
        throw httpError(400, 'At least one fee component is required');
      }
      const sanitizedComponents = feeComponents.map((c) => {
        const compName = String(c?.name || '').trim();
        const compAmt = round2(Number(c?.amount));
        if (!compName) throw httpError(400, 'Every fee component must have a name');
        if (!Number.isFinite(compAmt) || compAmt < 0) throw httpError(400, `Invalid amount for component "${compName}"`);
        return { name: compName, amount: compAmt };
      });
      const totalAmount = round2(sanitizedComponents.reduce((sum, c) => sum + c.amount, 0));
      if (totalAmount <= 0) throw httpError(400, 'Total fee amount must be greater than 0');
      structure.feeComponents = sanitizedComponents;
      structure.totalAmount = totalAmount;
    }
    if (paymentSchedule !== undefined) structure.paymentSchedule = paymentSchedule;
    if (dueDate !== undefined) structure.dueDate = dueDate ? new Date(dueDate) : undefined;
    if (isActive !== undefined) structure.isActive = Boolean(isActive);
    structure.updatedBy = actor._id;

    // Historical invoices keep their own snapshots and are never modified
    await structure.save();

    await createAuditLog({
      actor,
      action: 'STRUCTURE_UPDATED',
      entityType: 'FeeStructure',
      entityId: structure._id,
      details: { name: structure.name, totalAmount: structure.totalAmount, isActive: structure.isActive },
      req,
    });

    res.json({ success: true, message: 'Fee structure updated (existing invoices remain unchanged)', structure });
  } catch (err) {
    next(err);
  }
};

exports.toggleFeeStructureStatus = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const structure = await FeeStructure.findById(req.params.id);
    if (!structure) throw httpError(404, 'Fee structure not found');

    const nextActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !structure.isActive;
    structure.isActive = nextActive;
    structure.updatedBy = actor._id;
    await structure.save();

    await createAuditLog({
      actor,
      action: 'STRUCTURE_TOGGLED',
      entityType: 'FeeStructure',
      entityId: structure._id,
      details: { isActive: nextActive },
      req,
    });

    res.json({ success: true, message: `Fee structure ${nextActive ? 'activated' : 'deactivated'}`, structure });
  } catch (err) {
    next(err);
  }
};

exports.deleteFeeStructure = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const structure = await FeeStructure.findById(req.params.id);
    if (!structure) throw httpError(404, 'Fee structure not found');

    const hasInvoices = await Invoice.exists({ feeStructureId: structure._id });
    if (hasInvoices) {
      structure.isActive = false;
      structure.updatedBy = actor._id;
      await structure.save();

      await createAuditLog({
        actor,
        action: 'STRUCTURE_TOGGLED',
        entityType: 'FeeStructure',
        entityId: structure._id,
        details: { isActive: false, reason: 'Deactivated instead of hard delete because invoices exist' },
        req,
      });

      return res.json({
        success: true,
        deactivatedOnly: true,
        message: 'Fee structure has existing invoices so it was deactivated instead of deleted to preserve financial history.',
        structure,
      });
    }

    await structure.deleteOne();
    await createAuditLog({
      actor,
      action: 'STRUCTURE_DELETED',
      entityType: 'FeeStructure',
      entityId: structure._id,
      details: { name: structure.name },
      req,
    });

    res.json({ success: true, message: 'Fee structure deleted' });
  } catch (err) {
    next(err);
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// INVOICES
// ═════════════════════════════════════════════════════════════════════════════

async function buildAndSaveInvoice({ student, structure, academicYear, billingPeriod, dueDate, discountAmount, notes, actor, session = null }) {
  const totalPaise = Number.isInteger(structure.totalAmountPaise)
    ? structure.totalAmountPaise
    : toPaise(structure.totalAmount);
  const netDiscountPaise = toPaise(discountAmount || 0);
  if (!Number.isInteger(netDiscountPaise) || netDiscountPaise < 0 || netDiscountPaise > totalPaise) {
    throw httpError(400, `Discount must be between 0 and ${paiseToRupees(totalPaise)}`);
  }

  const resolvedYear = String(academicYear || structure.academicYear).trim();
  const resolvedPeriod = String(billingPeriod || structure.paymentSchedule || 'Annual').trim();
  const resolvedDueDate = dueDate ? new Date(dueDate) : structure.dueDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  if (Number.isNaN(resolvedDueDate.getTime())) {
    throw httpError(400, 'Invalid due date');
  }

  const yr = new Date().getFullYear();
  const seq = await Counter.getNextSequence(`invoice-${yr}`, session);
  const invoiceNumber = `INV-${yr}-${String(seq).padStart(5, '0')}`;

  const balancePaise = totalPaise - netDiscountPaise;
  const initialStatus = balancePaise <= 0 ? 'Paid' : 'Unpaid';

  const invoice = new Invoice({
    invoiceNumber,
    studentId: student._id,
    feeStructureId: structure._id,
    title: structure.name,
    description: structure.description || '',
    academicYear: resolvedYear,
    billingPeriod: resolvedPeriod,
    feeComponents: structure.feeComponents.map((c) => {
      const p = Number.isInteger(c.amountPaise) ? c.amountPaise : toPaise(c.amount || 0);
      return { name: c.name, amount: paiseToRupees(p), amountPaise: p };
    }),
    totalAmount: paiseToRupees(totalPaise),
    totalAmountPaise: totalPaise,
    discountAmount: paiseToRupees(netDiscountPaise),
    discountAmountPaise: netDiscountPaise,
    lateFeeAmount: 0,
    lateFeeAmountPaise: 0,
    paidAmount: 0,
    paidAmountPaise: 0,
    refundedAmount: 0,
    refundedAmountPaise: 0,
    balanceAmount: paiseToRupees(balancePaise),
    balanceAmountPaise: balancePaise,
    dueDate: resolvedDueDate,
    status: initialStatus,
    notes: String(notes || '').trim(),
    isDemo: Boolean(actor?.isDemo || student?.isDemo),
    createdBy: actor._id,
  });

  await invoice.save({ session: session || undefined });
  return invoice;
}

exports.createInvoice = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { studentId, feeStructureId, academicYear, billingPeriod, dueDate, discountAmount = 0, notes = '' } = req.body;

    if (!studentId || !feeStructureId) {
      throw httpError(400, 'Student and Fee Structure are required');
    }

    const [student, structure] = await Promise.all([
      Student.findById(studentId).lean(),
      FeeStructure.findById(feeStructureId).lean(),
    ]);

    if (!student) throw httpError(404, 'Student not found');
    if (!structure) throw httpError(404, 'Fee structure not found');
    assertDemoScope(actor, student, 'student');
    assertDemoScope(actor, structure, 'fee structure');
    if (!structure.isActive) throw httpError(400, 'Cannot generate invoice from an inactive fee structure');

    const resolvedYear = String(academicYear || structure.academicYear).trim();
    const resolvedPeriod = String(billingPeriod || structure.paymentSchedule || 'Annual').trim();

    const duplicate = await Invoice.exists({
      studentId: student._id,
      feeStructureId: structure._id,
      academicYear: resolvedYear,
      billingPeriod: resolvedPeriod,
      status: { $ne: 'Cancelled' },
    });
    if (duplicate) {
      throw httpError(409, 'An active invoice already exists for this student, fee structure, and billing period');
    }

    const invoice = await buildAndSaveInvoice({
      student,
      structure,
      academicYear: resolvedYear,
      billingPeriod: resolvedPeriod,
      dueDate,
      discountAmount,
      notes,
      actor,
    });

    await Promise.all([
      createAuditLog({
        actor,
        action: 'INVOICE_CREATED',
        entityType: 'Invoice',
        entityId: invoice._id,
        details: { invoiceNumber: invoice.invoiceNumber, studentId: student.studentId, totalAmount: invoice.totalAmount },
        req,
      }),
      notifyStudentPortalUsers({
        studentId: student._id,
        type: 'invoice_generated',
        title: `New Fee Invoice ${invoice.invoiceNumber}`,
        message: `${invoice.title} (${invoice.academicYear}) for INR ${invoice.balanceAmount.toFixed(2)} is due on ${new Date(invoice.dueDate).toLocaleDateString('en-IN')}.`,
        invoiceId: invoice._id,
      }),
    ]);

    const populated = await Invoice.findById(invoice._id)
      .populate('studentId', 'studentId fullName email phone course year section status')
      .lean();

    res.status(201).json({ success: true, message: 'Invoice generated successfully', invoice: annotateInvoice(populated) });
  } catch (err) {
    next(err);
  }
};

exports.createBulkInvoices = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const {
      feeStructureId,
      course,
      year,
      section,
      academicYear,
      billingPeriod,
      dueDate,
      discountAmount = 0,
      notes = '',
      includeInactive = false,
    } = req.body;

    if (!feeStructureId) throw httpError(400, 'Fee structure is required');

    const structure = await FeeStructure.findById(feeStructureId).lean();
    if (!structure) throw httpError(404, 'Fee structure not found');
    assertDemoScope(actor, structure, 'fee structure');
    if (!structure.isActive) throw httpError(400, 'Cannot generate bulk invoices from an inactive fee structure');

    const resolvedYear = String(academicYear || structure.academicYear).trim();
    const resolvedPeriod = String(billingPeriod || structure.paymentSchedule || 'Annual').trim();

    const studentFilter = { ...demoMatch(actor) };
    if (!includeInactive) studentFilter.status = 'Active';

    if (course && course !== 'all') {
      studentFilter.course = course;
    } else if (structure.applicableClasses?.length) {
      studentFilter.course = { $in: structure.applicableClasses };
    }

    if (year && year !== 'all') {
      studentFilter.year = String(year);
    } else if (structure.applicableYears?.length) {
      studentFilter.year = { $in: structure.applicableYears };
    }

    if (section && section !== 'all') {
      studentFilter.section = String(section).trim();
    }

    const students = await Student.find(studentFilter).lean();
    if (students.length === 0) {
      throw httpError(404, 'No matching students found for the selected class/filters');
    }

    const existingInvoices = await Invoice.find({
      studentId: { $in: students.map((s) => s._id) },
      feeStructureId: structure._id,
      academicYear: resolvedYear,
      billingPeriod: resolvedPeriod,
      status: { $ne: 'Cancelled' },
    })
      .select('studentId')
      .lean();

    const existingSet = new Set(existingInvoices.map((inv) => String(inv.studentId)));
    const createdInvoices = [];
    const skippedStudents = [];

    for (const student of students) {
      if (existingSet.has(String(student._id))) {
        skippedStudents.push({ _id: student._id, studentId: student.studentId, fullName: student.fullName });
        continue;
      }

      try {
        const invoice = await buildAndSaveInvoice({
          student,
          structure,
          academicYear: resolvedYear,
          billingPeriod: resolvedPeriod,
          dueDate,
          discountAmount,
          notes,
          actor,
        });
        createdInvoices.push(invoice);

        await notifyStudentPortalUsers({
          studentId: student._id,
          type: 'invoice_generated',
          title: `New Fee Invoice ${invoice.invoiceNumber}`,
          message: `${invoice.title} (${invoice.academicYear}) for INR ${invoice.balanceAmount.toFixed(2)} has been issued.`,
          invoiceId: invoice._id,
        });
      } catch (err) {
        if (err.code === 11000) {
          skippedStudents.push({ _id: student._id, studentId: student.studentId, fullName: student.fullName });
        } else {
          throw err;
        }
      }
    }

    if (createdInvoices.length > 0) {
      await createAuditLog({
        actor,
        action: 'INVOICE_BULK_CREATED',
        entityType: 'FeeStructure',
        entityId: structure._id,
        details: {
          course: course || structure.applicableClasses,
          academicYear: resolvedYear,
          billingPeriod: resolvedPeriod,
          createdCount: createdInvoices.length,
          skippedCount: skippedStudents.length,
        },
        req,
      });
    }

    res.status(201).json({
      success: true,
      message: `Generated ${createdInvoices.length} invoice(s). Skipped ${skippedStudents.length} duplicate(s).`,
      createdCount: createdInvoices.length,
      skippedCount: skippedStudents.length,
      skippedStudents,
      invoices: createdInvoices,
    });
  } catch (err) {
    next(err);
  }
};

exports.getInvoices = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    await syncOverdueInvoices(scopeFilter);

    const { search, course, section, academicYear, status, studentId, page = 1, limit = 20 } = req.query;
    const query = { ...scopeFilter };

    if (academicYear && academicYear !== 'all') query.academicYear = academicYear;
    if (status && status !== 'all') query.status = status;
    if (studentId) query.studentId = studentId;

    let matchingStudentIds = null;
    if ((course && course !== 'all') || (section && section !== 'all') || search) {
      const studentQuery = { ...scopeFilter };
      if (course && course !== 'all') studentQuery.course = course;
      if (section && section !== 'all') studentQuery.section = section;
      if (search) {
        const rx = new RegExp(escapeRegex(search.trim()), 'i');
        studentQuery.$or = [{ fullName: rx }, { studentId: rx }, { admissionNumber: rx }, { email: rx }];
      }
      const matchedStudents = await Student.find(studentQuery).select('_id').lean();
      matchingStudentIds = matchedStudents.map((s) => s._id);

      if (search) {
        const rx = new RegExp(escapeRegex(search.trim()), 'i');
        if ((course && course !== 'all') || (section && section !== 'all')) {
          // Class filter restricts students; search can match invoiceNumber within those students OR matching student name/ID
          const classStudents = await Student.find({
            ...scopeFilter,
            ...(course && course !== 'all' ? { course } : {}),
            ...(section && section !== 'all' ? { section } : {}),
          })
            .select('_id')
            .lean();
          const classIds = classStudents.map((s) => s._id);
          query.$and = [
            { studentId: { $in: classIds } },
            { $or: [{ invoiceNumber: rx }, { title: rx }, { studentId: { $in: matchingStudentIds } }] },
          ];
        } else {
          query.$or = [{ invoiceNumber: rx }, { title: rx }, { studentId: { $in: matchingStudentIds } }];
        }
      } else {
        query.studentId = { $in: matchingStudentIds };
      }
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [invoices, total] = await Promise.all([
      Invoice.find(query)
        .populate('studentId', 'studentId fullName email phone course year section status')
        .populate('feeStructureId', 'name paymentSchedule')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Invoice.countDocuments(query),
    ]);

    res.json({
      success: true,
      invoices: invoices.map(annotateInvoice),
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

exports.getInvoiceById = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    await syncOverdueInvoices({ _id: req.params.id });

    const invoice = await Invoice.findById(req.params.id)
      .populate('studentId', 'studentId fullName email phone course year section status guardianName guardianPhone')
      .populate('feeStructureId', 'name paymentSchedule description')
      .lean();

    if (!invoice) throw httpError(404, 'Invoice not found');

    const studentObjectId = invoice.studentId?._id || invoice.studentId;
    if (!canAccessStudent(actor, studentObjectId)) {
      throw httpError(403, 'Access denied. You are not authorized to view this invoice.');
    }

    const payments = await Payment.find({ invoiceId: invoice._id })
      .populate('submittedBy', 'name email role')
      .populate('verifiedBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      invoice: annotateInvoice(invoice),
      payments,
    });
  } catch (err) {
    next(err);
  }
};

exports.cancelInvoice = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) throw httpError(404, 'Invoice not found');

    if (invoice.status === 'Cancelled') {
      throw httpError(400, 'Invoice is already cancelled');
    }
    if (invoice.paidAmount > 0 || invoice.status === 'Paid') {
      throw httpError(409, 'Cannot cancel an invoice that already has approved payments');
    }

    const hasPending = await Payment.exists({ invoiceId: invoice._id, status: 'Pending Verification' });
    if (hasPending) {
      throw httpError(409, 'Reject pending payment submissions on this invoice before cancelling it');
    }

    invoice.status = 'Cancelled';
    invoice.cancelledBy = actor._id;
    invoice.cancelledAt = new Date();
    invoice.cancellationReason = String(req.body.reason || 'Cancelled by administrator').trim();
    await invoice.save();

    await createAuditLog({
      actor,
      action: 'INVOICE_CANCELLED',
      entityType: 'Invoice',
      entityId: invoice._id,
      details: { invoiceNumber: invoice.invoiceNumber, reason: invoice.cancellationReason },
      req,
    });

    res.json({ success: true, message: 'Invoice cancelled', invoice: annotateInvoice(invoice) });
  } catch (err) {
    next(err);
  }
};

exports.getStudentInvoices = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { studentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(studentId)) {
      throw httpError(400, 'Invalid student ID');
    }

    if (!canAccessStudent(actor, studentId)) {
      throw httpError(403, 'Access denied. You cannot access financial records for this student.');
    }

    const student = await Student.findById(studentId).lean();
    if (!student) throw httpError(404, 'Student not found');
    assertDemoScope(actor, student, 'student');

    await syncOverdueInvoices({ studentId });

    const [invoices, payments] = await Promise.all([
      Invoice.find({ studentId }).sort({ dueDate: 1, createdAt: -1 }).lean(),
      Payment.find({ studentId }).select('invoiceId status amount').lean(),
    ]);

    const pendingByInvoice = {};
    payments.forEach((p) => {
      if (p.status === 'Pending Verification') {
        const key = String(p.invoiceId);
        pendingByInvoice[key] = round2((pendingByInvoice[key] || 0) + p.amount);
      }
    });

    const enrichedInvoices = invoices.map((inv) => ({
      ...annotateInvoice(inv),
      pendingSubmittedAmount: pendingByInvoice[String(inv._id)] || 0,
    }));

    const activeInvoices = enrichedInvoices.filter((i) => i.status !== 'Cancelled');
    let totalPayableP = 0;
    let totalPaidP = 0;
    let totalRefundedP = 0;
    let outstandingP = 0;
    activeInvoices.forEach((inv) => {
      const snap = getInvoicePaiseSnapshot(inv);
      totalPayableP += snap.netPayablePaise;
      totalPaidP += snap.netPaidPaise;
      totalRefundedP += snap.refundedAmountPaise;
      outstandingP += snap.balanceAmountPaise;
    });
    const pendingVerifP = payments
      .filter((p) => p.status === 'Pending Verification')
      .reduce((s, p) => s + getPaymentPaise(p), 0);

    const summary = {
      totalPayable: paiseToRupees(totalPayableP),
      totalPaid: paiseToRupees(totalPaidP),
      totalRefunded: paiseToRupees(totalRefundedP),
      outstandingBalance: paiseToRupees(outstandingP),
      pendingVerificationAmount: paiseToRupees(pendingVerifP),
      upcomingDueDates: activeInvoices
        .filter((i) => i.balanceAmount > 0)
        .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
        .slice(0, 3)
        .map((i) => ({
          invoiceId: i._id,
          invoiceNumber: i.invoiceNumber,
          title: i.title,
          dueDate: i.dueDate,
          balanceAmount: i.balanceAmount,
          status: i.status,
        })),
    };

    res.json({
      success: true,
      student: {
        _id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
        course: student.course,
        year: student.year,
        section: student.section,
        email: student.email,
        status: student.status,
      },
      summary,
      invoices: enrichedInvoices,
    });
  } catch (err) {
    next(err);
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// FEE SETTINGS & UPI PAYMENT INFO
// ═════════════════════════════════════════════════════════════════════════════

exports.getFeeSettings = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    if (!['admin', 'parent', 'student'].includes(actor.role)) {
      throw httpError(403, 'Access denied to fee configuration');
    }
    const settings = await getOrCreateFeeSettings();
    res.json({ success: true, settings: serializeSettingsForRole(settings, actor.role) });
  } catch (err) {
    next(err);
  }
};

exports.updateFeeSettings = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const settings = await getOrCreateFeeSettings();

    const {
      schoolName,
      schoolAddress,
      schoolPhone,
      schoolEmail,
      upiId,
      payeeName,
      bankName,
      accountNumber,
      ifscCode,
      qrMode,
      paymentInstructions,
      clearUploadedQr,
    } = req.body;

    if (schoolName !== undefined) settings.schoolName = String(schoolName).trim();
    if (schoolAddress !== undefined) settings.schoolAddress = String(schoolAddress).trim();
    if (schoolPhone !== undefined) settings.schoolPhone = String(schoolPhone).trim();
    if (schoolEmail !== undefined) settings.schoolEmail = String(schoolEmail).trim();
    if (upiId !== undefined) settings.upiId = String(upiId).trim();
    if (payeeName !== undefined) settings.payeeName = String(payeeName).trim();
    if (bankName !== undefined) settings.bankName = String(bankName).trim();
    if (accountNumber !== undefined) settings.accountNumber = String(accountNumber).trim();
    if (ifscCode !== undefined) settings.ifscCode = String(ifscCode).trim().toUpperCase();
    if (qrMode !== undefined && ['dynamic', 'uploaded'].includes(qrMode)) {
      if (qrMode === 'uploaded' && !settings.qrCodeEvidenceId && !settings.qrCodeUrl) {
        throw httpError(400, 'Upload a permanent school QR code image before selecting Uploaded QR mode');
      }
      settings.qrMode = qrMode;
    }
    if (paymentInstructions !== undefined) settings.paymentInstructions = String(paymentInstructions).trim();

    if (clearUploadedQr === true && settings.qrCodeEvidenceId) {
      await deleteEvidenceById(settings.qrCodeEvidenceId);
      settings.qrCodeEvidenceId = undefined;
      settings.qrCodeUrl = '';
      settings.qrMode = 'dynamic';
    }

    settings.updatedBy = actor._id;
    await settings.save();

    await createAuditLog({
      actor,
      action: 'SETTINGS_UPDATED',
      entityType: 'FeeSettings',
      entityId: settings._id,
      details: {
        schoolName: settings.schoolName,
        upiId: settings.upiId,
        payeeName: settings.payeeName,
        qrMode: settings.qrMode,
      },
      req,
    });

    res.json({
      success: true,
      message: 'School fee payment settings updated',
      settings: serializeSettingsForRole(settings, 'admin'),
    });
  } catch (err) {
    next(err);
  }
};

exports.uploadSchoolQrImage = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    if (!req.file) {
      throw httpError(400, 'Please select a QR code image file (JPG, PNG, or WebP)');
    }

    const settings = await getOrCreateFeeSettings();
    const oldEvidenceId = settings.qrCodeEvidenceId;

    const evidence = await storeEvidenceBuffer({
      file: req.file,
      purpose: 'school_qr',
      uploadedBy: actor._id,
    });

    settings.qrCodeEvidenceId = evidence._id;
    settings.qrCodeUrl = '/api/fees/settings/qr-image';
    if (req.body.setAsActive === 'true' || req.body.setAsActive === true) {
      settings.qrMode = 'uploaded';
    }
    settings.updatedBy = actor._id;
    await settings.save();

    if (oldEvidenceId) {
      await deleteEvidenceById(oldEvidenceId);
    }

    await createAuditLog({
      actor,
      action: 'SETTINGS_UPDATED',
      entityType: 'FeeSettings',
      entityId: settings._id,
      details: { uploadedSchoolQr: true, qrMode: settings.qrMode },
      req,
    });

    res.status(201).json({
      success: true,
      message: 'Permanent school QR code uploaded (original QR image preserved untouched)',
      settings: serializeSettingsForRole(settings, 'admin'),
    });
  } catch (err) {
    next(err);
  }
};

exports.getSchoolQrImage = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    if (!['admin', 'parent', 'student'].includes(actor.role)) {
      throw httpError(403, 'Access denied');
    }
    const settings = await getOrCreateFeeSettings();
    if (!settings.qrCodeEvidenceId) {
      throw httpError(404, 'No permanent school QR code has been uploaded');
    }

    const evidence = await loadEvidenceById(settings.qrCodeEvidenceId);
    if (!evidence || !evidence.data) {
      throw httpError(404, 'QR code image data not found');
    }

    res.setHeader('Content-Type', evidence.mimeType);
    res.setHeader('Content-Length', evidence.data.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end(evidence.data);
  } catch (err) {
    next(err);
  }
};

exports.getInvoicePaymentInfo = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const invoice = await Invoice.findById(req.params.id)
      .populate('studentId', 'studentId fullName course year section isDemo')
      .lean();

    if (!invoice) throw httpError(404, 'Invoice not found');
    assertDemoScope(actor, invoice, 'invoice');

    const studentObjectId = invoice.studentId?._id || invoice.studentId;
    if (!canAccessStudent(actor, studentObjectId)) {
      throw httpError(403, 'Access denied. You cannot access payment details for this invoice.');
    }

    if (invoice.status === 'Paid' || invoice.status === 'Cancelled' || invoice.balanceAmount <= 0) {
      throw httpError(400, `Invoice ${invoice.invoiceNumber} is ${invoice.status} and cannot accept further payments`);
    }

    const customAmount = req.query.amount ? round2(Number(req.query.amount)) : invoice.balanceAmount;
    if (!Number.isFinite(customAmount) || customAmount <= 0 || customAmount > invoice.balanceAmount) {
      throw httpError(400, `Payment amount must be between INR 1 and INR ${invoice.balanceAmount}`);
    }

    const settings = await getOrCreateFeeSettings();
    const effectivePayeeName = settings.payeeName || settings.schoolName;
    const hasDynamicUpi = Boolean(settings.upiId && effectivePayeeName);
    const hasUploadedQr = Boolean(settings.qrCodeEvidenceId || settings.qrCodeUrl);

    const upiUri = hasDynamicUpi
      ? buildUpiPaymentUri({
          upiId: settings.upiId,
          payeeName: effectivePayeeName,
          amount: customAmount,
          reference: invoice.invoiceNumber,
        })
      : null;

    const dynamicQrDataUrl = upiUri ? await generateUpiQrDataUrl(upiUri) : null;

    const activeQrMode = settings.qrMode === 'uploaded' && hasUploadedQr ? 'uploaded' : 'dynamic';

    res.json({
      success: true,
      paymentInfo: {
        invoiceId: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        title: invoice.title,
        academicYear: invoice.academicYear,
        student: invoice.studentId,
        payableAmount: customAmount,
        outstandingBalance: invoice.balanceAmount,
        schoolName: settings.schoolName,
        upiId: settings.upiId || '',
        payeeName: effectivePayeeName || '',
        qrMode: activeQrMode,
        upiUri,
        dynamicQrDataUrl,
        uploadedQrUrl: hasUploadedQr ? '/api/fees/settings/qr-image' : null,
        paymentInstructions: settings.paymentInstructions,
        isPaymentConfigured: activeQrMode === 'uploaded' ? hasUploadedQr : hasDynamicUpi,
        razorpayGateway: getPublicGatewayStatus(actor.role === 'admin'),
        verificationNotice:
          'Manual verification required: scanning the QR code or paying via your UPI app does not automatically confirm fee payment. Return here and submit your UTR number for school verification.',
      },
    });
  } catch (err) {
    next(err);
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// PAYMENTS & VERIFICATION
// ═════════════════════════════════════════════════════════════════════════════

exports.submitPayment = async (req, res, next) => {
  let savedEvidenceId = null;
  try {
    const actor = await getVerifiedActor(req);
    if (!['parent', 'student', 'admin'].includes(actor.role)) {
      throw httpError(403, 'Only authorized parents, students, or administrators can submit fee payments');
    }

    const { invoiceId, amount, transactionReference, paymentDate, remarks = '' } = req.body;

    if (!invoiceId || !amount || !transactionReference || !paymentDate) {
      throw httpError(400, 'Invoice, amount, UPI transaction reference (UTR), and payment date are required');
    }

    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      throw httpError(400, 'Invalid invoice ID');
    }

    const invoice = await Invoice.findById(invoiceId).populate('studentId', 'studentId fullName course isDemo');
    if (!invoice) throw httpError(404, 'Invoice not found');
    assertDemoScope(actor, invoice, 'invoice');

    const studentObjectId = invoice.studentId?._id || invoice.studentId;
    if (!canAccessStudent(actor, studentObjectId)) {
      throw httpError(403, 'Access denied. You are not authorized to submit payments for this student.');
    }

    if (invoice.status === 'Paid' || invoice.status === 'Cancelled' || invoice.balanceAmount <= 0) {
      throw httpError(400, `Cannot submit payment for an invoice with status "${invoice.status}"`);
    }

    const amountPaise = toPaise(amount);
    const invSnap = getInvoicePaiseSnapshot(invoice);
    if (!Number.isInteger(amountPaise) || amountPaise < 100) {
      throw httpError(400, 'Payment amount must be at least INR 1');
    }
    if (amountPaise > invSnap.balanceAmountPaise) {
      throw httpError(
        400,
        `Payment amount (INR ${paiseToRupees(amountPaise).toFixed(2)}) cannot exceed the outstanding balance (INR ${paiseToRupees(invSnap.balanceAmountPaise).toFixed(2)})`
      );
    }

    const normalizedUtr = String(transactionReference).trim().toUpperCase();
    if (!/^[A-Z0-9_-]{8,35}$/.test(normalizedUtr)) {
      throw httpError(400, 'UPI transaction reference (UTR) must be 8–35 alphanumeric characters (letters, digits, - or _)');
    }

    // Check duplicate active/clarification/approved UTR explicitly
    const existingUtr = await Payment.findOne({
      transactionReference: normalizedUtr,
      status: { $in: ['Pending Verification', 'Needs Clarification', 'Approved'] },
    }).lean();

    if (existingUtr) {
      throw httpError(
        409,
        `UPI reference ${normalizedUtr} has already been submitted (${existingUtr.paymentReference} — ${existingUtr.status}). Duplicate UTR submissions are not allowed.`
      );
    }

    const parsedDate = new Date(paymentDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw httpError(400, 'Invalid payment date');
    }
    const maxAllowedDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (parsedDate > maxAllowedDate) {
      throw httpError(400, 'Payment date cannot be in the future');
    }

    if (req.file) {
      const evidence = await storeEvidenceBuffer({
        file: req.file,
        purpose: 'payment_screenshot',
        uploadedBy: actor._id,
        studentId: studentObjectId,
      });
      savedEvidenceId = evidence._id;
    }

    const yr = new Date().getFullYear();
    const seq = await Counter.getNextSequence(`payment-${yr}`);
    const paymentReference = `PAY-${yr}-${String(seq).padStart(5, '0')}`;
    const amountRupees = paiseToRupees(amountPaise);

    const payment = new Payment({
      paymentReference,
      studentId: studentObjectId,
      invoiceId: invoice._id,
      amount: amountRupees,
      amountPaise,
      paymentMethod: 'UPI',
      transactionReference: normalizedUtr,
      paymentDate: parsedDate,
      evidenceId: savedEvidenceId || undefined,
      remarks: String(remarks || '').trim(),
      status: 'Pending Verification', // Always enforced server-side
      isDemo: Boolean(invoice.isDemo),
      submittedBy: actor._id,
      submissionHistory: [
        {
          version: 1,
          action: 'SUBMITTED',
          amount: amountRupees,
          amountPaise,
          transactionReference: normalizedUtr,
          paymentDate: parsedDate,
          evidenceId: savedEvidenceId || undefined,
          remarks: String(remarks || '').trim(),
          note: 'Initial UPI payment submission',
          actorId: actor._id,
          actorRole: actor.role,
          timestamp: new Date(),
        },
      ],
    });

    if (savedEvidenceId) {
      payment.paymentScreenshotUrl = `/api/fees/payments/${payment._id}/evidence`;
    }

    await payment.save();

    await Promise.all([
      createAuditLog({
        actor,
        action: 'PAYMENT_SUBMITTED',
        entityType: 'Payment',
        entityId: payment._id,
        details: {
          paymentReference: payment.paymentReference,
          invoiceNumber: invoice.invoiceNumber,
          amount: payment.amount,
          utr: payment.transactionReference,
        },
        req,
      }),
      notifyAdminUsers({
        studentId: studentObjectId,
        type: 'payment_submitted',
        title: `New UPI Payment Pending Verification`,
        message: `${invoice.studentId?.fullName || 'Student'} submitted INR ${payment.amount.toFixed(2)} (UTR: ${payment.transactionReference}) for ${invoice.invoiceNumber}.`,
        invoiceId: invoice._id,
        paymentId: payment._id,
      }),
    ]);

    res.status(201).json({
      success: true,
      message: 'Payment submitted and is now awaiting administrator verification. Your invoice balance will update after approval.',
      payment,
    });
  } catch (err) {
    if (savedEvidenceId) {
      await deleteEvidenceById(savedEvidenceId).catch(() => {});
    }
    if (err.code === 11000 && err.keyPattern?.transactionReference) {
      return next(httpError(409, 'This UPI transaction reference (UTR) has already been submitted'));
    }
    next(err);
  }
};

exports.getPendingPayments = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    const { page = 1, limit = 50, includeClarification = 'false' } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const statuses =
      includeClarification === 'true'
        ? ['Pending Verification', 'Needs Clarification']
        : ['Pending Verification'];
    const query = { ...scopeFilter, status: { $in: statuses } };

    const [payments, total, clarificationCount] = await Promise.all([
      Payment.find(query)
        .populate('studentId', 'studentId fullName email phone course year section')
        .populate(
          'invoiceId',
          'invoiceNumber title academicYear totalAmount discountAmount lateFeeAmount paidAmount refundedAmount balanceAmount status dueDate'
        )
        .populate('submittedBy', 'name email role')
        .populate('clarificationRequestedBy', 'name email')
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Payment.countDocuments(query),
      Payment.countDocuments({ ...scopeFilter, status: 'Needs Clarification' }),
    ]);

    // Attach prior payments summary for each student so admin verification drawer shows full context
    const studentIds = Array.from(new Set(payments.map((p) => String(p.studentId?._id || p.studentId))));
    const priorPayments = await Payment.find({
      studentId: { $in: studentIds },
    })
      .select('studentId invoiceId paymentReference amount status transactionReference paymentDate createdAt receiptNumber')
      .sort({ createdAt: -1 })
      .lean();

    const byStudent = {};
    priorPayments.forEach((pp) => {
      const k = String(pp.studentId);
      if (!byStudent[k]) byStudent[k] = [];
      byStudent[k].push(pp);
    });

    const enrichedPayments = payments.map((p) => ({
      ...p,
      studentPaymentHistory: (byStudent[String(p.studentId?._id || p.studentId)] || [])
        .filter((h) => String(h._id) !== String(p._id))
        .slice(0, 8),
    }));

    res.json({
      success: true,
      payments: enrichedPayments,
      total,
      clarificationCount,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

exports.getAllPayments = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    const { status, paymentSource, gatewayMode, search, startDate, endDate, course, page = 1, limit = 25 } = req.query;
    const query = { ...scopeFilter };

    if (status && status !== 'all') query.status = status;
    if (paymentSource && paymentSource !== 'all') query.paymentSource = paymentSource;
    if (gatewayMode && gatewayMode !== 'all') query.gatewayMode = gatewayMode;

    if (startDate || endDate) {
      query.paymentDate = {};
      if (startDate) query.paymentDate.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setUTCHours(23, 59, 59, 999);
        query.paymentDate.$lte = end;
      }
    }

    if (course && course !== 'all') {
      const classStudents = await Student.find({ ...scopeFilter, course }).select('_id').lean();
      query.studentId = { $in: classStudents.map((s) => s._id) };
    }

    if (search) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      const [matchedStudents, matchedInvoices] = await Promise.all([
        Student.find({ ...scopeFilter, $or: [{ fullName: rx }, { studentId: rx }] }).select('_id').lean(),
        Invoice.find({ ...scopeFilter, invoiceNumber: rx }).select('_id').lean(),
      ]);

      const searchOr = [
        { transactionReference: rx },
        { paymentReference: rx },
        { receiptNumber: rx },
        { gatewayOrderId: rx },
        { gatewayPaymentId: rx },
        { studentId: { $in: matchedStudents.map((s) => s._id) } },
        { invoiceId: { $in: matchedInvoices.map((i) => i._id) } },
      ];

      if (query.studentId) {
        query.$and = [{ studentId: query.studentId }, { $or: searchOr }];
        delete query.studentId;
      } else {
        query.$or = searchOr;
      }
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [payments, total] = await Promise.all([
      Payment.find(query)
        .populate('studentId', 'studentId fullName email phone course year section')
        .populate('invoiceId', 'invoiceNumber title academicYear totalAmount discountAmount paidAmount balanceAmount status')
        .populate('submittedBy', 'name email role')
        .populate('verifiedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Payment.countDocuments(query),
    ]);

    res.json({
      success: true,
      payments,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

exports.getPaymentById = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const payment = await Payment.findById(req.params.id)
      .populate('studentId', 'studentId fullName email phone course year section')
      .populate('invoiceId', 'invoiceNumber title academicYear totalAmount discountAmount paidAmount balanceAmount status dueDate feeComponents')
      .populate('submittedBy', 'name email role')
      .populate('verifiedBy', 'name email')
      .lean();

    if (!payment) throw httpError(404, 'Payment record not found');

    const studentObjectId = payment.studentId?._id || payment.studentId;
    if (!canAccessStudent(actor, studentObjectId)) {
      throw httpError(403, 'Access denied. You cannot view this payment record.');
    }

    res.json({ success: true, payment });
  } catch (err) {
    next(err);
  }
};

exports.getPaymentEvidence = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const payment = await Payment.findById(req.params.id).select('studentId evidenceId').lean();
    if (!payment) throw httpError(404, 'Payment not found');

    if (!canAccessStudent(actor, payment.studentId)) {
      throw httpError(403, 'Access denied. You are not authorized to view this payment evidence.');
    }

    if (!payment.evidenceId) {
      throw httpError(404, 'No payment screenshot was attached to this submission');
    }

    const evidence = await loadEvidenceById(payment.evidenceId);
    if (!evidence || !evidence.data) {
      throw httpError(404, 'Payment screenshot file not found');
    }

    res.setHeader('Content-Type', evidence.mimeType);
    res.setHeader('Content-Length', evidence.data.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end(evidence.data);
  } catch (err) {
    next(err);
  }
};

exports.getStudentPayments = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { studentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(studentId)) {
      throw httpError(400, 'Invalid student ID');
    }
    if (!canAccessStudent(actor, studentId)) {
      throw httpError(403, 'Access denied. You cannot access payment history for this student.');
    }

    const payments = await Payment.find({ studentId, ...demoMatch(actor) })
      .populate('invoiceId', 'invoiceNumber title academicYear totalAmount discountAmount paidAmount balanceAmount status dueDate')
      .populate('verifiedBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, payments });
  } catch (err) {
    next(err);
  }
};

exports.approvePayment = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const paymentId = req.params.id;
    const verificationNotes = String(req.body.verificationNotes || '').trim();

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const { result } = await runWithTransaction(async (session) =>
      approvePaymentCore({ paymentId, actor, verificationNotes, req, session })
    );

    res.json({
      success: true,
      message: `Payment approved and receipt ${result.payment.receiptNumber} generated`,
      payment: result.payment,
      invoice: annotateInvoice(result.invoice),
    });
  } catch (err) {
    next(err);
  }
};

exports.requestPaymentClarification = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const paymentId = req.params.id;
    const clarificationMessage = String(req.body.clarificationMessage || req.body.message || '').trim();

    if (!clarificationMessage || clarificationMessage.length < 5) {
      throw httpError(400, 'Please enter a clear clarification request (at least 5 characters)');
    }
    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const existing = await Payment.findById(paymentId);
    if (!existing) throw httpError(404, 'Payment record not found');
    if (existing.status !== 'Pending Verification') {
      throw httpError(409, `Cannot request clarification for a payment with status "${existing.status}"`);
    }

    const now = new Date();
    const nextVersion = (existing.submissionHistory?.length || 0) + 1;
    const historyEntry = {
      version: nextVersion,
      action: 'CLARIFICATION_REQUESTED',
      amount: existing.amount,
      amountPaise: getPaymentPaise(existing),
      transactionReference: existing.transactionReference,
      paymentDate: existing.paymentDate,
      evidenceId: existing.evidenceId,
      remarks: existing.remarks || '',
      note: clarificationMessage,
      actorId: actor._id,
      actorRole: actor.role,
      timestamp: now,
    };

    const updated = await Payment.findOneAndUpdate(
      { _id: paymentId, status: 'Pending Verification' },
      {
        $set: {
          status: 'Needs Clarification',
          clarificationMessage,
          clarificationRequestedBy: actor._id,
          clarificationRequestedAt: now,
        },
        $push: { submissionHistory: historyEntry },
      },
      { new: true }
    );

    if (!updated) {
      throw httpError(409, 'Payment status changed before clarification could be requested');
    }

    const invoice = await Invoice.findById(updated.invoiceId).select('invoiceNumber').lean();

    await Promise.all([
      createAuditLog({
        actor,
        action: 'PAYMENT_CLARIFICATION_REQUESTED',
        entityType: 'Payment',
        entityId: updated._id,
        details: {
          paymentReference: updated.paymentReference,
          invoiceNumber: invoice?.invoiceNumber,
          clarificationMessage,
        },
        req,
      }),
      notifyStudentPortalUsers({
        studentId: updated.studentId,
        type: 'payment_clarification_requested',
        title: `Clarification Requested — ${updated.paymentReference}`,
        message: `Admin requested clarification on payment ${updated.paymentReference} (${invoice?.invoiceNumber || 'Invoice'}): "${clarificationMessage}"`,
        invoiceId: updated.invoiceId,
        paymentId: updated._id,
      }),
    ]);

    res.json({
      success: true,
      message: 'Clarification request sent to parent/student',
      payment: updated,
    });
  } catch (err) {
    next(err);
  }
};

exports.submitPaymentClarification = async (req, res, next) => {
  let savedEvidenceId = null;
  try {
    const actor = await getVerifiedActor(req);
    if (!['parent', 'student', 'admin'].includes(actor.role)) {
      throw httpError(403, 'Not authorized to update payment submissions');
    }

    const paymentId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const payment = await Payment.findById(paymentId);
    if (!payment) throw httpError(404, 'Payment submission not found');

    if (!canAccessStudent(actor, payment.studentId)) {
      throw httpError(403, 'Access denied. You cannot update this payment submission.');
    }

    if (payment.status !== 'Needs Clarification') {
      throw httpError(409, `Payment is "${payment.status}". Only submissions marked "Needs Clarification" can be updated.`);
    }

    const invoice = await Invoice.findById(payment.invoiceId).populate('studentId', 'studentId fullName');
    if (!invoice || invoice.status === 'Paid' || invoice.status === 'Cancelled') {
      throw httpError(400, 'Associated invoice is no longer open for verification');
    }

    const invSnap = getInvoicePaiseSnapshot(invoice);
    const nextAmountPaise =
      req.body.amount !== undefined && req.body.amount !== ''
        ? toPaise(req.body.amount)
        : getPaymentPaise(payment);

    if (!Number.isInteger(nextAmountPaise) || nextAmountPaise < 100) {
      throw httpError(400, 'Payment amount must be at least INR 1');
    }
    if (nextAmountPaise > invSnap.balanceAmountPaise) {
      throw httpError(
        400,
        `Updated amount (INR ${paiseToRupees(nextAmountPaise).toFixed(2)}) exceeds outstanding balance (INR ${paiseToRupees(invSnap.balanceAmountPaise).toFixed(2)})`
      );
    }

    const nextUtr =
      req.body.transactionReference !== undefined && String(req.body.transactionReference).trim() !== ''
        ? String(req.body.transactionReference).trim().toUpperCase()
        : payment.transactionReference;

    if (!/^[A-Z0-9_-]{8,35}$/.test(nextUtr)) {
      throw httpError(400, 'UPI transaction reference (UTR) must be 8–35 alphanumeric characters');
    }

    // Check duplicate UTR against OTHER submissions (exclude self)
    const dupOther = await Payment.findOne({
      _id: { $ne: payment._id },
      transactionReference: nextUtr,
      status: { $in: ['Pending Verification', 'Needs Clarification', 'Approved'] },
    }).lean();

    if (dupOther) {
      throw httpError(409, `UPI reference ${nextUtr} is already used by ${dupOther.paymentReference}`);
    }

    const nextDate =
      req.body.paymentDate !== undefined && req.body.paymentDate !== ''
        ? new Date(req.body.paymentDate)
        : payment.paymentDate;
    if (Number.isNaN(nextDate.getTime()) || nextDate > new Date(Date.now() + 24 * 60 * 60 * 1000)) {
      throw httpError(400, 'Invalid payment date');
    }

    if (req.file) {
      const evidence = await storeEvidenceBuffer({
        file: req.file,
        purpose: 'payment_screenshot',
        uploadedBy: actor._id,
        studentId: payment.studentId,
      });
      savedEvidenceId = evidence._id;
    }

    const responseNote = String(req.body.clarificationResponseNote || req.body.remarks || '').trim();
    const nextRemarks = req.body.remarks !== undefined ? String(req.body.remarks).trim() : payment.remarks;
    const nextEvidenceId = savedEvidenceId || payment.evidenceId;
    const nextVersion = (payment.submissionHistory?.length || 0) + 1;
    const now = new Date();

    const historyEntry = {
      version: nextVersion,
      action: 'RESUBMITTED_WITH_CLARIFICATION',
      amount: paiseToRupees(nextAmountPaise),
      amountPaise: nextAmountPaise,
      transactionReference: nextUtr,
      paymentDate: nextDate,
      evidenceId: nextEvidenceId,
      remarks: nextRemarks || '',
      note: responseNote || 'Clarification provided and resubmitted',
      actorId: actor._id,
      actorRole: actor.role,
      timestamp: now,
    };

    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: 'Needs Clarification' },
      {
        $set: {
          amount: paiseToRupees(nextAmountPaise),
          amountPaise: nextAmountPaise,
          transactionReference: nextUtr,
          paymentDate: nextDate,
          remarks: nextRemarks,
          evidenceId: nextEvidenceId,
          paymentScreenshotUrl: nextEvidenceId ? `/api/fees/payments/${payment._id}/evidence` : '',
          clarificationResponseNote: responseNote,
          clarificationRespondedAt: now,
          status: 'Pending Verification',
        },
        $push: { submissionHistory: historyEntry },
      },
      { new: true }
    );

    if (!updated) {
      if (savedEvidenceId) await deleteEvidenceById(savedEvidenceId).catch(() => {});
      throw httpError(409, 'Payment status changed while submitting clarification');
    }

    await Promise.all([
      createAuditLog({
        actor,
        action: 'PAYMENT_CLARIFICATION_SUBMITTED',
        entityType: 'Payment',
        entityId: updated._id,
        details: {
          paymentReference: updated.paymentReference,
          utr: updated.transactionReference,
          amount: updated.amount,
          responseNote,
        },
        req,
      }),
      notifyAdminUsers({
        studentId: updated.studentId,
        type: 'payment_clarification_submitted',
        title: `Clarification Submitted — ${updated.paymentReference}`,
        message: `${invoice.studentId?.fullName || 'Parent/Student'} updated ${updated.paymentReference} (UTR: ${updated.transactionReference}, INR ${updated.amount.toFixed(2)}) for re-verification.`,
        invoiceId: updated.invoiceId,
        paymentId: updated._id,
      }),
    ]);

    res.json({
      success: true,
      message: 'Clarification submitted. Payment is back in Pending Verification.',
      payment: updated,
    });
  } catch (err) {
    if (savedEvidenceId) {
      await deleteEvidenceById(savedEvidenceId).catch(() => {});
    }
    if (err.code === 11000 && err.keyPattern?.transactionReference) {
      return next(httpError(409, 'This UPI transaction reference (UTR) is already active on another submission'));
    }
    next(err);
  }
};

exports.rejectPayment = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const paymentId = req.params.id;
    const rejectionReason = String(req.body.rejectionReason || '').trim();

    if (!rejectionReason || rejectionReason.length < 3) {
      throw httpError(400, 'A clear rejection reason (at least 3 characters) is required');
    }

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const existing = await Payment.findById(paymentId).lean();
    if (!existing) throw httpError(404, 'Payment record not found');
    if (!['Pending Verification', 'Needs Clarification'].includes(existing.status)) {
      throw httpError(409, `Payment has already been ${existing.status.toLowerCase()}`);
    }

    const now = new Date();
    const historyEntry = {
      version: (existing.submissionHistory?.length || 0) + 1,
      action: 'REJECTED',
      amount: existing.amount,
      amountPaise: getPaymentPaise(existing),
      transactionReference: existing.transactionReference,
      paymentDate: existing.paymentDate,
      evidenceId: existing.evidenceId,
      remarks: existing.remarks || '',
      note: rejectionReason,
      actorId: actor._id,
      actorRole: actor.role,
      timestamp: now,
    };

    const rejectedPayment = await Payment.findOneAndUpdate(
      { _id: paymentId, status: { $in: ['Pending Verification', 'Needs Clarification'] } },
      {
        $set: {
          status: 'Rejected',
          verifiedBy: actor._id,
          verificationDate: now,
          rejectionReason,
        },
        $push: { submissionHistory: historyEntry },
      },
      { new: true }
    );

    if (!rejectedPayment) {
      throw httpError(409, 'Payment has already been processed');
    }

    const invoice = await Invoice.findById(rejectedPayment.invoiceId).select('invoiceNumber').lean();

    await Promise.all([
      createAuditLog({
        actor,
        action: 'PAYMENT_REJECTED',
        entityType: 'Payment',
        entityId: rejectedPayment._id,
        details: {
          paymentReference: rejectedPayment.paymentReference,
          invoiceNumber: invoice?.invoiceNumber,
          utr: rejectedPayment.transactionReference,
          rejectionReason,
        },
        req,
      }),
      notifyStudentPortalUsers({
        studentId: rejectedPayment.studentId,
        type: 'payment_rejected',
        title: `Payment Submission Rejected`,
        message: `Your payment submission (${rejectedPayment.paymentReference}, INR ${rejectedPayment.amount.toFixed(2)}) for ${invoice?.invoiceNumber || 'your invoice'} was rejected: "${rejectionReason}". You may submit a corrected payment record.`,
        invoiceId: rejectedPayment.invoiceId,
        paymentId: rejectedPayment._id,
      }),
    ]);

    res.json({
      success: true,
      message: 'Payment rejected. Invoice balance remains unchanged and student/parent has been notified.',
      payment: rejectedPayment,
    });
  } catch (err) {
    next(err);
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// RECEIPTS
// ═════════════════════════════════════════════════════════════════════════════

exports.downloadReceiptPdf = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { paymentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      throw httpError(400, 'Invalid payment ID');
    }

    const payment = await Payment.findById(paymentId)
      .populate('verifiedBy', 'name email')
      .lean();

    if (!payment) throw httpError(404, 'Payment record not found');
    assertDemoScope(actor, payment, 'payment');

    if (!canAccessStudent(actor, payment.studentId)) {
      throw httpError(403, 'Access denied. You are not authorized to download this receipt.');
    }

    if (payment.status !== 'Approved' || !payment.receiptNumber) {
      throw httpError(400, 'Receipts are available only for approved payments');
    }

    const [invoice, student, settings, priorPayments] = await Promise.all([
      Invoice.findById(payment.invoiceId).lean(),
      Student.findById(payment.studentId).lean(),
      getOrCreateFeeSettings(),
      Payment.find({
        invoiceId: payment.invoiceId,
        status: 'Approved',
        verificationDate: { $lt: payment.verificationDate || payment.createdAt },
        _id: { $ne: payment._id },
      })
        .select('amount amountPaise')
        .lean(),
    ]);

    const prevPaise = priorPayments.reduce((sum, p) => sum + getPaymentPaise(p), 0);

    streamReceiptPdf(res, {
      payment,
      invoice,
      student,
      settings,
      verifier: payment.verifiedBy,
      previouslyPaidAmount: paiseToRupees(prevPaise),
    });
  } catch (err) {
    next(err);
  }
};

exports.downloadInvoicePdf = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw httpError(400, 'Invalid invoice ID');
    }

    await syncOverdueInvoices({ _id: id });
    const invoice = await Invoice.findById(id).lean();
    if (!invoice) throw httpError(404, 'Invoice not found');

    if (!canAccessStudent(actor, invoice.studentId)) {
      throw httpError(403, 'Access denied. You are not authorized to download this invoice.');
    }

    const [student, settings] = await Promise.all([
      Student.findById(invoice.studentId).lean(),
      getOrCreateFeeSettings(),
    ]);

    streamInvoicePdf(res, {
      invoice: annotateInvoice(invoice),
      student,
      settings,
    });
  } catch (err) {
    next(err);
  }
};

exports.searchReceipts = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    const { search, startDate, endDate, page = 1, limit = 25 } = req.query;
    const query = {
      ...scopeFilter,
      status: 'Approved',
      receiptNumber: { $exists: true, $ne: '' },
    };

    if (startDate || endDate) {
      query.verificationDate = {};
      if (startDate) query.verificationDate.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setUTCHours(23, 59, 59, 999);
        query.verificationDate.$lte = end;
      }
    }

    if (search) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      const [matchedStudents, matchedInvoices] = await Promise.all([
        Student.find({ $or: [{ fullName: rx }, { studentId: rx }] }).select('_id').lean(),
        Invoice.find({ invoiceNumber: rx }).select('_id').lean(),
      ]);
      query.$or = [
        { receiptNumber: rx },
        { paymentReference: rx },
        { transactionReference: rx },
        { studentId: { $in: matchedStudents.map((s) => s._id) } },
        { invoiceId: { $in: matchedInvoices.map((i) => i._id) } },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [receipts, total] = await Promise.all([
      Payment.find(query)
        .populate('studentId', 'studentId fullName course year section')
        .populate('invoiceId', 'invoiceNumber title academicYear balanceAmount status')
        .populate('verifiedBy', 'name email')
        .sort({ verificationDate: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Payment.countDocuments(query),
    ]);

    res.json({
      success: true,
      receipts,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    next(err);
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// REPORTS & CSV EXPORTS (Admin Only)
// ═════════════════════════════════════════════════════════════════════════════

exports.getFinancialSummaryReport = async (req, res, next) => {
  try {
    await syncOverdueInvoices();

    const { academicYear } = req.query;
    const invoiceMatch = { status: { $ne: 'Cancelled' } };
    if (academicYear && academicYear !== 'all') {
      invoiceMatch.academicYear = academicYear;
    }

    // Optional scoping of payments by academicYear invoices
    let paymentMatch = {};
    if (academicYear && academicYear !== 'all') {
      const yearInvoices = await Invoice.find({ academicYear }).select('_id').lean();
      paymentMatch.invoiceId = { $in: yearInvoices.map((i) => i._id) };
    }

    const [
      invoiceTotals,
      invoiceStatusAgg,
      paymentStatusAgg,
      classWiseAgg,
      monthlyCollectionAgg,
    ] = await Promise.all([
      Invoice.aggregate([
        { $match: invoiceMatch },
        {
          $group: {
            _id: null,
            totalExpectedFees: { $sum: { $subtract: ['$totalAmount', '$discountAmount'] } },
            totalInvoicePaid: { $sum: '$paidAmount' },
            outstandingFees: { $sum: '$balanceAmount' },
            totalInvoices: { $sum: 1 },
          },
        },
      ]),
      Invoice.aggregate([
        ...(academicYear && academicYear !== 'all' ? [{ $match: { academicYear } }] : []),
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$balanceAmount' },
          },
        },
      ]),
      Payment.aggregate([
        ...(Object.keys(paymentMatch).length ? [{ $match: paymentMatch }] : []),
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ]),
      Invoice.aggregate([
        { $match: invoiceMatch },
        {
          $lookup: {
            from: 'students',
            localField: 'studentId',
            foreignField: '_id',
            as: 'student',
          },
        },
        { $unwind: '$student' },
        {
          $group: {
            _id: '$student.course',
            expected: { $sum: { $subtract: ['$totalAmount', '$discountAmount'] } },
            collected: { $sum: '$paidAmount' },
            outstanding: { $sum: '$balanceAmount' },
            invoiceCount: { $sum: 1 },
          },
        },
        { $sort: { expected: -1 } },
      ]),
      Payment.aggregate([
        {
          $match: {
            ...paymentMatch,
            status: 'Approved',
          },
        },
        {
          $group: {
            _id: {
              year: { $year: '$paymentDate' },
              month: { $month: '$paymentDate' },
            },
            collected: { $sum: '$amount' },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
        { $limit: 12 },
      ]),
    ]);

    const invStats = invoiceTotals[0] || {
      totalExpectedFees: 0,
      totalInvoicePaid: 0,
      outstandingFees: 0,
      totalInvoices: 0,
    };

    const payByStatus = {};
    paymentStatusAgg.forEach((p) => {
      payByStatus[p._id] = { count: p.count, amount: round2(p.amount) };
    });

    const approvedStats = payByStatus['Approved'] || { count: 0, amount: 0 };
    const pendingStats = payByStatus['Pending Verification'] || { count: 0, amount: 0 };
    const rejectedStats = payByStatus['Rejected'] || { count: 0, amount: 0 };

    const invoiceStatusDistribution = {};
    invoiceStatusAgg.forEach((s) => {
      invoiceStatusDistribution[s._id] = { count: s.count, balance: round2(s.amount) };
    });

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyCollection = monthlyCollectionAgg.map((m) => ({
      period: `${monthNames[(m._id.month || 1) - 1]} ${m._id.year}`,
      collected: round2(m.collected),
      count: m.count,
    }));

    res.json({
      success: true,
      summary: {
        totalExpectedFees: round2(invStats.totalExpectedFees),
        totalCollectedFees: round2(approvedStats.amount),
        outstandingFees: round2(invStats.outstandingFees),
        pendingVerificationAmount: round2(pendingStats.amount),
        pendingVerificationCount: pendingStats.count,
        approvedPaymentsCount: approvedStats.count,
        rejectedPaymentsCount: rejectedStats.count,
        rejectedPaymentsAmount: round2(rejectedStats.amount),
        totalInvoices: invStats.totalInvoices,
      },
      classWiseCollection: classWiseAgg.map((c) => ({
        course: c._id || 'Unassigned',
        expected: round2(c.expected),
        collected: round2(c.collected),
        outstanding: round2(c.outstanding),
        invoiceCount: c.invoiceCount,
      })),
      monthlyCollection,
      invoiceStatusDistribution,
      paymentStatusDistribution: {
        Approved: approvedStats,
        'Pending Verification': pendingStats,
        Rejected: rejectedStats,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.exportInvoicesCsv = async (req, res, next) => {
  try {
    await syncOverdueInvoices();
    const { academicYear, status, course } = req.query;
    const query = {};
    if (academicYear && academicYear !== 'all') query.academicYear = academicYear;
    if (status && status !== 'all') query.status = status;
    if (course && course !== 'all') {
      const students = await Student.find({ course }).select('_id').lean();
      query.studentId = { $in: students.map((s) => s._id) };
    }

    const invoices = await Invoice.find(query)
      .populate('studentId', 'studentId fullName course year section email')
      .sort({ createdAt: -1 })
      .lean();

    const headers = [
      'Invoice Number',
      'Admission No',
      'Student Name',
      'Class / Course',
      'Academic Year',
      'Billing Period',
      'Fee Title',
      'Total Amount',
      'Discount',
      'Paid Amount',
      'Balance Amount',
      'Due Date',
      'Status',
    ];

    const rows = invoices.map((inv) => [
      inv.invoiceNumber,
      inv.studentId?.studentId || '',
      inv.studentId?.fullName || '',
      inv.studentId?.course || '',
      inv.academicYear,
      inv.billingPeriod,
      inv.title,
      inv.totalAmount,
      inv.discountAmount,
      inv.paidAmount,
      inv.balanceAmount,
      inv.dueDate ? new Date(inv.dueDate).toISOString().split('T')[0] : '',
      inv.status,
    ]);

    const csv = [headers, ...rows].map((r) => r.map(sanitizeCsvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fee-invoices.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
};

exports.exportPaymentsCsv = async (req, res, next) => {
  try {
    const { status, paymentSource, startDate, endDate } = req.query;
    const query = {};
    if (status && status !== 'all') query.status = status;
    if (paymentSource && paymentSource !== 'all') query.paymentSource = paymentSource;
    if (startDate || endDate) {
      query.paymentDate = {};
      if (startDate) query.paymentDate.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setUTCHours(23, 59, 59, 999);
        query.paymentDate.$lte = end;
      }
    }

    const payments = await Payment.find(query)
      .populate('studentId', 'studentId fullName course')
      .populate('invoiceId', 'invoiceNumber academicYear title')
      .populate('verifiedBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    const headers = [
      'Payment Reference',
      'Receipt Number',
      'Invoice Number',
      'Admission No',
      'Student Name',
      'Class / Course',
      'Amount',
      'Payment Source',
      'Payment Method',
      'Gateway Mode',
      'Gateway Order ID',
      'Gateway Payment ID',
      'UTR Reference',
      'Settlement Status',
      'Payment Date',
      'Status',
      'Verified By',
      'Verification Date',
      'Rejection Reason',
    ];

    const rows = payments.map((p) => [
      p.paymentReference,
      p.receiptNumber || '',
      p.invoiceId?.invoiceNumber || '',
      p.studentId?.studentId || '',
      p.studentId?.fullName || '',
      p.studentId?.course || '',
      p.amount,
      p.paymentSource || 'manual_upi',
      p.paymentMethod,
      p.gatewayMode || 'none',
      p.gatewayOrderId || '',
      p.gatewayPaymentId || '',
      p.transactionReference || '',
      p.settlementStatus || '',
      p.paymentDate ? new Date(p.paymentDate).toISOString().split('T')[0] : '',
      p.status,
      p.verifiedBy?.name || (p.paymentSource === 'razorpay' && p.status === 'Approved' ? 'Razorpay Auto-Verified' : ''),
      p.verificationDate ? new Date(p.verificationDate).toISOString().split('T')[0] : '',
      p.rejectionReason || p.failureDescription || '',
    ]);

    const csv = [headers, ...rows].map((r) => r.map(sanitizeCsvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fee-payments.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// PORTAL LINKING & NOTIFICATIONS
// ═════════════════════════════════════════════════════════════════════════════

exports.getMyLinkedStudents = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    const selectFields =
      'studentId admissionNumber rollNumber fullName classLevel className course year section academicYear dateOfBirth photoUrl status email phone guardianName guardianPhone guardianRelationship isDemo';
    if (actor.role === 'admin') {
      const students = await Student.find(scopeFilter).select(selectFields).sort({ classLevel: 1, rollNumber: 1, fullName: 1 }).limit(150).lean();
      return res.json({ success: true, students });
    }
    if (!['parent', 'student'].includes(actor.role)) {
      throw httpError(403, 'Access denied');
    }

    const students = await Student.find({ _id: { $in: actor.linkedStudentIds || [] }, ...scopeFilter })
      .select(selectFields)
      .sort({ classLevel: 1, rollNumber: 1, fullName: 1 })
      .lean();

    res.json({ success: true, students });
  } catch (err) {
    next(err);
  }
};

exports.getPortalUsers = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const users = await User.find({ role: { $in: ['parent', 'student'] }, ...demoMatch(actor) })
      .select('name email role phone linkedStudentIds isDemo createdAt')
      .populate('linkedStudentIds', 'studentId admissionNumber fullName classLevel className course year section')
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, users });
  } catch (err) {
    next(err);
  }
};

exports.createPortalUser = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { name, email, password, role, phone, linkedStudentIds } = req.body;

    if (!name || !email || !password || !['parent', 'student'].includes(role)) {
      throw httpError(400, 'Name, email, password, and role (parent or student) are required');
    }

    const ids = Array.isArray(linkedStudentIds) ? linkedStudentIds.filter(Boolean) : [];
    if (ids.length === 0) {
      throw httpError(400, 'At least one student must be linked to the portal account');
    }

    if (role === 'student' && ids.length > 1) {
      throw httpError(400, 'A student portal account can only be linked to a single student record');
    }

    const foundCount = await Student.countDocuments({ _id: { $in: ids } });
    if (foundCount !== ids.length) {
      throw httpError(404, 'One or more selected students could not be found');
    }

    const created = await User.create({
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      password,
      role,
      phone: phone ? String(phone).trim() : '',
      linkedStudentIds: ids,
    });

    await createAuditLog({
      actor,
      action: 'PORTAL_USER_LINKED',
      entityType: 'User',
      entityId: created._id,
      details: { email: created.email, role: created.role, linkedStudentIds: ids },
      req,
    });

    const populated = await User.findById(created._id)
      .select('name email role phone linkedStudentIds createdAt')
      .populate('linkedStudentIds', 'studentId fullName course year section')
      .lean();

    res.status(201).json({ success: true, message: `${role} portal account created`, user: populated });
  } catch (err) {
    next(err);
  }
};

exports.updatePortalUserLinks = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { userId } = req.params;
    const { linkedStudentIds } = req.body;

    const targetUser = await User.findById(userId);
    if (!targetUser || !['parent', 'student'].includes(targetUser.role)) {
      throw httpError(404, 'Parent or student portal account not found');
    }

    const ids = Array.isArray(linkedStudentIds) ? linkedStudentIds.filter(Boolean) : [];
    if (targetUser.role === 'student' && ids.length > 1) {
      throw httpError(400, 'A student account can only be linked to one student record');
    }

    const foundCount = await Student.countDocuments({ _id: { $in: ids } });
    if (foundCount !== ids.length) {
      throw httpError(404, 'One or more selected students could not be found');
    }

    targetUser.linkedStudentIds = ids;
    await targetUser.save();

    await createAuditLog({
      actor,
      action: 'PORTAL_USER_LINKED',
      entityType: 'User',
      entityId: targetUser._id,
      details: { email: targetUser.email, linkedStudentIds: ids },
      req,
    });

    const populated = await User.findById(targetUser._id)
      .select('name email role phone linkedStudentIds createdAt')
      .populate('linkedStudentIds', 'studentId fullName course year section')
      .lean();

    res.json({ success: true, message: 'Student links updated', user: populated });
  } catch (err) {
    next(err);
  }
};

exports.getNotifications = async (req, res, next) => {
  try {
    const notifications = await Notification.find({ recipientUserId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    res.json({ success: true, notifications, unreadCount });
  } catch (err) {
    next(err);
  }
};

exports.markNotificationRead = async (req, res, next) => {
  try {
    const notif = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipientUserId: req.user._id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    ).lean();
    if (!notif) throw httpError(404, 'Notification not found');
    res.json({ success: true, notification: notif });
  } catch (err) {
    next(err);
  }
};

exports.markAllNotificationsRead = async (req, res, next) => {
  try {
    await Notification.updateMany(
      { recipientUserId: req.user._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ success: true, message: 'All notifications marked as read' });
  } catch (err) {
    next(err);
  }
};

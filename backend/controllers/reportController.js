const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const Student = require('../models/Student');
const BankTransaction = require('../models/BankTransaction');
const FeeAuditLog = require('../models/FeeAuditLog');
const { paiseToRupees, toPaise, getInvoicePaiseSnapshot, getPaymentPaise } = require('../utils/money');
const {
  syncOverdueInvoices,
  sanitizeCsvCell,
  startOfTodayUtc,
  getVerifiedActor,
  demoMatch,
} = require('../utils/feeHelpers');

function buildDateRange(startDate, endDate) {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) range.$gte = new Date(startDate);
  if (endDate) {
    const end = new Date(endDate);
    end.setUTCHours(23, 59, 59, 999);
    range.$lte = end;
  }
  return range;
}

exports.getFinancialSummaryReport = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    await syncOverdueInvoices(scopeFilter);

    const { academicYear, startDate, endDate, course, section, paymentStatus, invoiceStatus, paymentSource } = req.query;

    const studentFilter = { ...scopeFilter };
    if (course && course !== 'all') studentFilter.course = course;
    if (section && section !== 'all') studentFilter.section = section;
    const hasStudentScope = Boolean((course && course !== 'all') || (section && section !== 'all'));
    const scopedStudents = hasStudentScope
      ? await Student.find(studentFilter).select('_id').lean()
      : null;

    const baseInvoiceMatch = { ...scopeFilter, status: { $ne: 'Cancelled' } };
    if (academicYear && academicYear !== 'all') baseInvoiceMatch.academicYear = academicYear;
    if (invoiceStatus && invoiceStatus !== 'all') baseInvoiceMatch.status = invoiceStatus;
    if (scopedStudents) baseInvoiceMatch.studentId = { $in: scopedStudents.map((s) => s._id) };

    const invoices = await Invoice.find(baseInvoiceMatch)
      .populate('studentId', 'studentId admissionNumber fullName classLevel className course year section')
      .lean();

    const scopedInvoiceIds = invoices.map((i) => i._id);
    const dateRange = buildDateRange(startDate, endDate);

    const paymentQuery = { ...scopeFilter };
    if ((academicYear && academicYear !== 'all') || scopedStudents) {
      paymentQuery.invoiceId = { $in: scopedInvoiceIds };
    }
    if (paymentStatus && paymentStatus !== 'all') paymentQuery.status = paymentStatus;
    if (paymentSource && paymentSource !== 'all') paymentQuery.paymentSource = paymentSource;
    if (dateRange) paymentQuery.paymentDate = dateRange;

    const refundQuery = { ...scopeFilter };
    if ((academicYear && academicYear !== 'all') || scopedStudents) {
      refundQuery.invoiceId = { $in: scopedInvoiceIds };
    }
    if (dateRange) refundQuery.createdAt = dateRange;

    const [payments, refunds, bankStats] = await Promise.all([
      Payment.find(paymentQuery)
        .populate('studentId', 'studentId fullName course year section')
        .populate('invoiceId', 'invoiceNumber academicYear title')
        .lean(),
      Refund.find(refundQuery)
        .populate('studentId', 'studentId fullName course')
        .populate('invoiceId', 'invoiceNumber')
        .populate('paymentId', 'paymentReference transactionReference')
        .lean(),
      BankTransaction.aggregate([
        { $match: { direction: 'CREDIT' } },
        {
          $group: {
            _id: '$reconciliationStatus',
            count: { $sum: 1 },
            amountPaise: { $sum: '$amountPaise' },
          },
        },
      ]),
    ]);

    // Compute exact paise totals from live records
    let totalInvoicedPaise = 0;
    let totalOutstandingPaise = 0;
    let overdueInvoicesCount = 0;
    let overdueAmountPaise = 0;
    const invoiceStatusDistribution = {};
    const classMap = {};
    const yearMap = {};
    const ledgerMap = {};

    const today = startOfTodayUtc();

    invoices.forEach((inv) => {
      const snap = getInvoicePaiseSnapshot(inv);
      totalInvoicedPaise += snap.netPayablePaise;
      totalOutstandingPaise += snap.balanceAmountPaise;

      const isOverdue = inv.status === 'Overdue' || (new Date(inv.dueDate) < today && snap.balanceAmountPaise > 0);
      if (isOverdue) {
        overdueInvoicesCount += 1;
        overdueAmountPaise += snap.balanceAmountPaise;
      }

      if (!invoiceStatusDistribution[inv.status]) {
        invoiceStatusDistribution[inv.status] = { count: 0, balancePaise: 0 };
      }
      invoiceStatusDistribution[inv.status].count += 1;
      invoiceStatusDistribution[inv.status].balancePaise += snap.balanceAmountPaise;

      const cls = inv.studentId?.course || 'Unassigned';
      if (!classMap[cls]) {
        classMap[cls] = { course: cls, expectedPaise: 0, collectedPaise: 0, refundedPaise: 0, outstandingPaise: 0, invoiceCount: 0 };
      }
      classMap[cls].expectedPaise += snap.netPayablePaise;
      classMap[cls].collectedPaise += snap.paidAmountPaise;
      classMap[cls].refundedPaise += snap.refundedAmountPaise;
      classMap[cls].outstandingPaise += snap.balanceAmountPaise;
      classMap[cls].invoiceCount += 1;

      const yr = inv.academicYear || 'Unknown';
      if (!yearMap[yr]) {
        yearMap[yr] = { academicYear: yr, expectedPaise: 0, collectedPaise: 0, refundedPaise: 0, outstandingPaise: 0, invoiceCount: 0 };
      }
      yearMap[yr].expectedPaise += snap.netPayablePaise;
      yearMap[yr].collectedPaise += snap.paidAmountPaise;
      yearMap[yr].refundedPaise += snap.refundedAmountPaise;
      yearMap[yr].outstandingPaise += snap.balanceAmountPaise;
      yearMap[yr].invoiceCount += 1;

      const stId = String(inv.studentId?._id || inv.studentId);
      if (!ledgerMap[stId]) {
        ledgerMap[stId] = {
          studentId: inv.studentId?.studentId || '',
          fullName: inv.studentId?.fullName || 'Unknown',
          course: cls,
          section: inv.studentId?.section || '',
          invoicedPaise: 0,
          paidPaise: 0,
          refundedPaise: 0,
          outstandingPaise: 0,
          invoiceCount: 0,
        };
      }
      ledgerMap[stId].invoicedPaise += snap.netPayablePaise;
      ledgerMap[stId].paidPaise += snap.paidAmountPaise;
      ledgerMap[stId].refundedPaise += snap.refundedAmountPaise;
      ledgerMap[stId].outstandingPaise += snap.balanceAmountPaise;
      ledgerMap[stId].invoiceCount += 1;
    });

    const paymentStatusDistribution = {
      Approved: { count: 0, amountPaise: 0 },
      'Pending Verification': { count: 0, amountPaise: 0 },
      'Needs Clarification': { count: 0, amountPaise: 0 },
      Rejected: { count: 0, amountPaise: 0 },
      'Gateway Created': { count: 0, amountPaise: 0 },
      'Gateway Authorized': { count: 0, amountPaise: 0 },
      Failed: { count: 0, amountPaise: 0 },
      Cancelled: { count: 0, amountPaise: 0 },
    };

    const paymentSourceDistribution = {
      manual_upi: { count: 0, approvedCount: 0, approvedPaise: 0, pendingPaise: 0 },
      razorpay: {
        count: 0,
        approvedCount: 0,
        approvedPaise: 0,
        failedCount: 0,
        failedPaise: 0,
        createdCount: 0,
        authorizedCount: 0,
        settledToBankPaise: 0,
        capturedPendingSettlementPaise: 0,
        gatewayFeePaise: 0,
      },
      bank_reconciliation: { count: 0, approvedCount: 0, approvedPaise: 0 },
    };

    const monthlyMap = {};
    const dailyMap = {};

    payments.forEach((p) => {
      const pPaise = getPaymentPaise(p);
      if (!paymentStatusDistribution[p.status]) {
        paymentStatusDistribution[p.status] = { count: 0, amountPaise: 0 };
      }
      paymentStatusDistribution[p.status].count += 1;
      paymentStatusDistribution[p.status].amountPaise += pPaise;

      const src = p.paymentSource || 'manual_upi';
      if (!paymentSourceDistribution[src]) {
        paymentSourceDistribution[src] = { count: 0, approvedCount: 0, approvedPaise: 0 };
      }
      paymentSourceDistribution[src].count += 1;
      if (p.status === 'Approved') {
        paymentSourceDistribution[src].approvedCount += 1;
        paymentSourceDistribution[src].approvedPaise += pPaise;
      }
      if (src === 'manual_upi' && (p.status === 'Pending Verification' || p.status === 'Needs Clarification')) {
        paymentSourceDistribution.manual_upi.pendingPaise += pPaise;
      }
      if (src === 'razorpay') {
        if (p.status === 'Failed' || p.status === 'Cancelled') {
          paymentSourceDistribution.razorpay.failedCount += 1;
          paymentSourceDistribution.razorpay.failedPaise += pPaise;
        } else if (p.status === 'Gateway Created') {
          paymentSourceDistribution.razorpay.createdCount += 1;
        } else if (p.status === 'Gateway Authorized') {
          paymentSourceDistribution.razorpay.authorizedCount += 1;
        } else if (p.status === 'Approved') {
          paymentSourceDistribution.razorpay.gatewayFeePaise += Number(p.gatewayFeePaise || 0) + Number(p.gatewayTaxPaise || 0);
          if (p.settlementStatus === 'Settled') {
            paymentSourceDistribution.razorpay.settledToBankPaise += pPaise;
          } else {
            paymentSourceDistribution.razorpay.capturedPendingSettlementPaise += pPaise;
          }
        }
      }

      if (p.status === 'Approved') {
        const dt = new Date(p.paymentDate || p.createdAt);
        const monthKey = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
        const dayKey = dt.toISOString().split('T')[0];

        if (!monthlyMap[monthKey]) monthlyMap[monthKey] = { key: monthKey, collectedPaise: 0, count: 0 };
        monthlyMap[monthKey].collectedPaise += pPaise;
        monthlyMap[monthKey].count += 1;

        if (!dailyMap[dayKey]) dailyMap[dayKey] = { date: dayKey, collectedPaise: 0, count: 0 };
        dailyMap[dayKey].collectedPaise += pPaise;
        dailyMap[dayKey].count += 1;
      }
    });

    const completedRefunds = refunds.filter((r) => r.status === 'Completed');
    const totalCompletedRefundsPaise = completedRefunds.reduce(
      (s, r) => s + (Number.isInteger(r.refundAmountPaise) ? r.refundAmountPaise : toPaise(r.refundAmount)),
      0
    );

    const approvedCollectionsPaise = paymentStatusDistribution.Approved.amountPaise;
    const netCollectionsPaise = Math.max(0, approvedCollectionsPaise - totalCompletedRefundsPaise);
    const collectionPercentage =
      totalInvoicedPaise > 0 ? Math.round((netCollectionsPaise / totalInvoicedPaise) * 100) : 0;

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyCollection = Object.values(monthlyMap)
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-12)
      .map((m) => {
        const [yr, mo] = m.key.split('-');
        return {
          period: `${monthNames[parseInt(mo, 10) - 1]} ${yr}`,
          collected: paiseToRupees(m.collectedPaise),
          count: m.count,
        };
      });

    const dailyCollection = Object.values(dailyMap)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 30)
      .map((d) => ({
        date: d.date,
        collected: paiseToRupees(d.collectedPaise),
        count: d.count,
      }));

    const serializedInvStatus = {};
    Object.entries(invoiceStatusDistribution).forEach(([k, v]) => {
      serializedInvStatus[k] = { count: v.count, balance: paiseToRupees(v.balancePaise) };
    });

    const serializedPayStatus = {};
    Object.entries(paymentStatusDistribution).forEach(([k, v]) => {
      serializedPayStatus[k] = { count: v.count, amount: paiseToRupees(v.amountPaise) };
    });

    const reconciliationSummary = {};
    bankStats.forEach((b) => {
      reconciliationSummary[b._id] = { count: b.count, amount: paiseToRupees(b.amountPaise) };
    });

    res.json({
      success: true,
      summary: {
        totalExpectedFees: paiseToRupees(totalInvoicedPaise),
        totalInvoicedAmount: paiseToRupees(totalInvoicedPaise),
        totalCollectedFees: paiseToRupees(approvedCollectionsPaise),
        totalApprovedCollections: paiseToRupees(approvedCollectionsPaise),
        totalRefunds: paiseToRupees(totalCompletedRefundsPaise),
        netCollectionsAfterRefunds: paiseToRupees(netCollectionsPaise),
        outstandingFees: paiseToRupees(totalOutstandingPaise),
        totalOutstandingBalance: paiseToRupees(totalOutstandingPaise),
        pendingVerificationAmount: paiseToRupees(paymentStatusDistribution['Pending Verification'].amountPaise),
        pendingVerificationCount: paymentStatusDistribution['Pending Verification'].count,
        needsClarificationCount: paymentStatusDistribution['Needs Clarification'].count,
        approvedPaymentsCount: paymentStatusDistribution.Approved.count,
        rejectedPaymentsCount: paymentStatusDistribution.Rejected.count,
        rejectedPaymentsAmount: paiseToRupees(paymentStatusDistribution.Rejected.amountPaise),
        razorpayCollectedAmount: paiseToRupees(paymentSourceDistribution.razorpay.approvedPaise),
        razorpayCollectedCount: paymentSourceDistribution.razorpay.approvedCount,
        razorpayCapturedPendingSettlement: paiseToRupees(
          paymentSourceDistribution.razorpay.capturedPendingSettlementPaise
        ),
        razorpaySettledToBank: paiseToRupees(paymentSourceDistribution.razorpay.settledToBankPaise),
        razorpayFailedCount: paymentSourceDistribution.razorpay.failedCount,
        razorpayFailedAmount: paiseToRupees(paymentSourceDistribution.razorpay.failedPaise),
        razorpayPendingAttemptsCount:
          paymentSourceDistribution.razorpay.createdCount + paymentSourceDistribution.razorpay.authorizedCount,
        manualUpiCollectedAmount: paiseToRupees(paymentSourceDistribution.manual_upi.approvedPaise),
        manualUpiCollectedCount: paymentSourceDistribution.manual_upi.approvedCount,
        overdueInvoicesCount,
        overdueAmount: paiseToRupees(overdueAmountPaise),
        collectionPercentage,
        totalInvoices: invoices.length,
      },
      classWiseCollection: Object.values(classMap).map((c) => ({
        course: c.course,
        expected: paiseToRupees(c.expectedPaise),
        collected: paiseToRupees(Math.max(0, c.collectedPaise - c.refundedPaise)),
        grossCollected: paiseToRupees(c.collectedPaise),
        refunded: paiseToRupees(c.refundedPaise),
        outstanding: paiseToRupees(c.outstandingPaise),
        invoiceCount: c.invoiceCount,
      })),
      academicYearCollection: Object.values(yearMap).map((y) => ({
        academicYear: y.academicYear,
        expected: paiseToRupees(y.expectedPaise),
        collected: paiseToRupees(Math.max(0, y.collectedPaise - y.refundedPaise)),
        outstanding: paiseToRupees(y.outstandingPaise),
        invoiceCount: y.invoiceCount,
      })),
      monthlyCollection,
      dailyCollection,
      studentWiseLedger: Object.values(ledgerMap).map((l) => ({
        studentId: l.studentId,
        fullName: l.fullName,
        course: l.course,
        section: l.section,
        invoiced: paiseToRupees(l.invoicedPaise),
        paid: paiseToRupees(Math.max(0, l.paidPaise - l.refundedPaise)),
        refunded: paiseToRupees(l.refundedPaise),
        outstanding: paiseToRupees(l.outstandingPaise),
        invoiceCount: l.invoiceCount,
      })),
      outstandingReport: invoices
        .filter((i) => getInvoicePaiseSnapshot(i).balanceAmountPaise > 0)
        .map((i) => ({
          invoiceNumber: i.invoiceNumber,
          studentName: i.studentId?.fullName,
          admissionNo: i.studentId?.studentId,
          course: i.studentId?.course,
          dueDate: i.dueDate,
          status: i.status,
          balanceAmount: i.balanceAmount,
        })),
      overdueReport: invoices
        .filter((i) => {
          const snap = getInvoicePaiseSnapshot(i);
          return snap.balanceAmountPaise > 0 && (i.status === 'Overdue' || new Date(i.dueDate) < today);
        })
        .map((i) => ({
          invoiceNumber: i.invoiceNumber,
          studentName: i.studentId?.fullName,
          admissionNo: i.studentId?.studentId,
          course: i.studentId?.course,
          dueDate: i.dueDate,
          lateFeeAmount: i.lateFeeAmount || 0,
          balanceAmount: i.balanceAmount,
        })),
      refundReport: refunds,
      reconciliationSummary,
      invoiceStatusDistribution: serializedInvStatus,
      paymentStatusDistribution: serializedPayStatus,
      paymentSourceDistribution: {
        manual_upi: {
          count: paymentSourceDistribution.manual_upi.count,
          approvedCount: paymentSourceDistribution.manual_upi.approvedCount,
          approvedAmount: paiseToRupees(paymentSourceDistribution.manual_upi.approvedPaise),
          pendingAmount: paiseToRupees(paymentSourceDistribution.manual_upi.pendingPaise),
        },
        razorpay: {
          count: paymentSourceDistribution.razorpay.count,
          approvedCount: paymentSourceDistribution.razorpay.approvedCount,
          approvedAmount: paiseToRupees(paymentSourceDistribution.razorpay.approvedPaise),
          failedCount: paymentSourceDistribution.razorpay.failedCount,
          failedAmount: paiseToRupees(paymentSourceDistribution.razorpay.failedPaise),
          createdCount: paymentSourceDistribution.razorpay.createdCount,
          authorizedCount: paymentSourceDistribution.razorpay.authorizedCount,
          settledToBankAmount: paiseToRupees(paymentSourceDistribution.razorpay.settledToBankPaise),
          capturedPendingSettlementAmount: paiseToRupees(
            paymentSourceDistribution.razorpay.capturedPendingSettlementPaise
          ),
          gatewayFeeAmount: paiseToRupees(paymentSourceDistribution.razorpay.gatewayFeePaise),
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.exportReportCsv = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const scopeFilter = demoMatch(actor);
    const { type = 'ledger' } = req.query;
    let headers = [];
    let rows = [];
    let filename = `fee-report-${type}.csv`;

    if (type === 'refunds') {
      const refunds = await Refund.find(scopeFilter)
        .populate('studentId', 'studentId fullName course')
        .populate('invoiceId', 'invoiceNumber')
        .populate('paymentId', 'paymentReference receiptNumber')
        .sort({ createdAt: -1 })
        .lean();
      headers = ['Refund Ref', 'Student', 'Admission No', 'Invoice #', 'Payment Ref', 'Original Amount', 'Refund Amount', 'Status', 'Refund UTR', 'Reason'];
      rows = refunds.map((r) => [
        r.refundReference,
        r.studentId?.fullName || '',
        r.studentId?.studentId || '',
        r.invoiceId?.invoiceNumber || '',
        r.paymentId?.paymentReference || '',
        r.originalAmount,
        r.refundAmount,
        r.status,
        r.refundTransactionRef || '',
        r.reason,
      ]);
    } else if (type === 'overdue') {
      await syncOverdueInvoices(scopeFilter);
      const today = startOfTodayUtc();
      const overdue = await Invoice.find({
        ...scopeFilter,
        status: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] },
        balanceAmount: { $gt: 0 },
        dueDate: { $lt: today },
      })
        .populate('studentId', 'studentId fullName course section')
        .sort({ dueDate: 1 })
        .lean();
      headers = ['Invoice #', 'Admission No', 'Student Name', 'Class', 'Academic Year', 'Due Date', 'Total', 'Late Fee', 'Paid', 'Balance'];
      rows = overdue.map((i) => [
        i.invoiceNumber,
        i.studentId?.studentId || '',
        i.studentId?.fullName || '',
        i.studentId?.course || '',
        i.academicYear,
        new Date(i.dueDate).toISOString().split('T')[0],
        i.totalAmount,
        i.lateFeeAmount || 0,
        i.paidAmount,
        i.balanceAmount,
      ]);
    } else {
      // Student-wise fee ledger
      const invoices = await Invoice.find({ ...scopeFilter, status: { $ne: 'Cancelled' } })
        .populate('studentId', 'studentId fullName course year section')
        .lean();
      const map = {};
      invoices.forEach((inv) => {
        const snap = getInvoicePaiseSnapshot(inv);
        const key = String(inv.studentId?._id || inv.studentId);
        if (!map[key]) {
          map[key] = {
            admissionNo: inv.studentId?.studentId || '',
            name: inv.studentId?.fullName || '',
            course: inv.studentId?.course || '',
            invoicedP: 0,
            paidP: 0,
            refundedP: 0,
            outstandingP: 0,
          };
        }
        map[key].invoicedP += snap.netPayablePaise;
        map[key].paidP += snap.paidAmountPaise;
        map[key].refundedP += snap.refundedAmountPaise;
        map[key].outstandingP += snap.balanceAmountPaise;
      });
      headers = ['Admission No', 'Student Name', 'Class', 'Net Invoiced', 'Approved Paid', 'Completed Refunds', 'Net Retained', 'Outstanding'];
      rows = Object.values(map).map((r) => [
        r.admissionNo,
        r.name,
        r.course,
        paiseToRupees(r.invoicedP),
        paiseToRupees(r.paidP),
        paiseToRupees(r.refundedP),
        paiseToRupees(Math.max(0, r.paidP - r.refundedP)),
        paiseToRupees(r.outstandingP),
      ]);
    }

    const csv = [headers, ...rows].map((r) => r.map(sanitizeCsvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
};

exports.getAuditLogs = async (req, res, next) => {
  try {
    const { action, entityType, limit = 100 } = req.query;
    const query = {};
    if (action && action !== 'all') query.action = action;
    if (entityType && entityType !== 'all') query.entityType = entityType;

    const logs = await FeeAuditLog.find(query)
      .sort({ createdAt: -1 })
      .limit(Math.min(200, parseInt(limit, 10) || 100))
      .lean();
    res.json({ success: true, logs });
  } catch (err) {
    next(err);
  }
};

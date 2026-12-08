const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_upgrade_suite_12345';
process.env.NODE_ENV = 'test';

const app = require('../server');
const User = require('../models/User');
const Student = require('../models/Student');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const BankStatement = require('../models/BankStatement');
const BankTransaction = require('../models/BankTransaction');
const FeeAuditLog = require('../models/FeeAuditLog');
const FeeReminderLog = require('../models/FeeReminderLog');
const Notification = require('../models/Notification');
const { toPaise, paiseToRupees, calculatePercentagePaise } = require('../utils/money');

const VALID_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

describe('Upgraded Fee Management System — Full Lifecycle, Reconciliation, Refunds & Analytics', () => {
  let mongoServer;
  let adminToken;
  let teacherToken;
  let parentToken;
  let outsiderToken;

  let studentA;
  let studentB;
  let structureId;
  let invoiceAId;
  let invoiceBId;
  let overdueInvId;

  let clarifyPaymentId;
  let approvedPaymentForRefundId;

  before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await Promise.all([
      User.syncIndexes(),
      Student.syncIndexes(),
      FeeStructure.syncIndexes(),
      Invoice.syncIndexes(),
      Payment.syncIndexes(),
      BankStatement.syncIndexes(),
      BankTransaction.syncIndexes(),
      FeeReminderLog.syncIndexes(),
    ]);

    studentA = await Student.create({
      studentId: 'SMS-2026-3001',
      fullName: 'Meera Nair',
      email: 'meera@student.edu',
      phone: '+91 9811111111',
      age: 20,
      gender: 'Female',
      address: 'Port Blair',
      course: 'B.Sc B.Ed Computer Science',
      year: '2',
      section: 'A',
      enrollmentDate: new Date('2025-08-01'),
      status: 'Active',
    });

    studentB = await Student.create({
      studentId: 'SMS-2026-3002',
      fullName: 'Kabir Das',
      email: 'kabir@student.edu',
      phone: '+91 9822222222',
      age: 20,
      gender: 'Male',
      address: 'Port Blair',
      course: 'B.Sc B.Ed Computer Science',
      year: '2',
      section: 'B',
      enrollmentDate: new Date('2025-08-01'),
      status: 'Active',
    });

    await User.create([
      { name: 'Admin', email: 'admin-up@test.com', password: 'password123', role: 'admin' },
      { name: 'Teacher', email: 'teacher-up@test.com', password: 'password123', role: 'teacher' },
      { name: 'Parent Meera', email: 'parent-up@test.com', password: 'password123', role: 'parent', linkedStudentIds: [studentA._id] },
      { name: 'Student Kabir', email: 'kabir-up@test.com', password: 'password123', role: 'student', linkedStudentIds: [studentB._id] },
    ]);

    const login = async (email) =>
      (await request(app).post('/api/auth/login').send({ email, password: 'password123' })).body.token;

    adminToken = await login('admin-up@test.com');
    teacherToken = await login('teacher-up@test.com');
    parentToken = await login('parent-up@test.com');
    outsiderToken = await login('kabir-up@test.com');

    await request(app)
      .put('/api/fees/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        schoolName: 'TGCE Upgrade Test School',
        upiId: 'tgce@sbi',
        payeeName: 'TGCE Fees',
      });

    const stRes = await request(app)
      .post('/api/fees/structures')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Composite Fee 2026-27',
        academicYear: '2026-2027',
        applicableClasses: ['B.Sc B.Ed Computer Science'],
        feeComponents: [
          { name: 'Tuition Fee', amount: 8000.55 },
          { name: 'Lab Fee', amount: 1999.45 },
        ],
      });
    assert.equal(stRes.status, 201);
    assert.equal(stRes.body.structure.totalAmount, 10000);
    assert.equal(stRes.body.structure.totalAmountPaise, 1000000);
    structureId = stRes.body.structure._id;

    const invA = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: studentA._id, feeStructureId: structureId, billingPeriod: 'Sem-1' });
    assert.equal(invA.status, 201);
    invoiceAId = invA.body.invoice._id;

    const invB = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: studentB._id, feeStructureId: structureId, billingPeriod: 'Sem-1' });
    assert.equal(invB.status, 201);
    invoiceBId = invB.body.invoice._id;

    // Create an overdue invoice (10 days past due) for late fee & reminder tests
    const pastDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const invOverdue = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: studentA._id,
        feeStructureId: structureId,
        billingPeriod: 'Sem-2',
        dueDate: pastDate,
      });
    assert.equal(invOverdue.status, 201);
    overdueInvId = invOverdue.body.invoice._id;
  });

  after(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  it('1. Integer paise precision avoids IEEE-754 floating-point drift', () => {
    assert.equal(toPaise(19.99), 1999);
    assert.equal(toPaise('1000.355'), 100036);
    assert.equal(paiseToRupees(1999 + 1), 20);
    assert.equal(calculatePercentagePaise(toPaise(10000), 12.5), 125000);
  });

  it('2. Clarification lifecycle (Pending -> Needs Clarification -> Pending -> Approved) preserves immutable history', async () => {
    const sub = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentToken}`)
      .field('invoiceId', String(invoiceAId))
      .field('amount', '8000')
      .field('transactionReference', 'UTR8000CLARIFY1')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(sub.status, 201);
    clarifyPaymentId = sub.body.payment._id;
    assert.equal(sub.body.payment.submissionHistory.length, 1);

    // Non-admin cannot request clarification
    const unauthReq = await request(app)
      .patch(`/api/fees/payments/${clarifyPaymentId}/request-clarification`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ clarificationMessage: 'Please verify screenshot' });
    assert.equal(unauthReq.status, 403);

    // Admin requests clarification
    const reqClarify = await request(app)
      .patch(`/api/fees/payments/${clarifyPaymentId}/request-clarification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ clarificationMessage: 'Please upload UPI screenshot and confirm final UTR.' });
    assert.equal(reqClarify.status, 200);
    assert.equal(reqClarify.body.payment.status, 'Needs Clarification');
    assert.equal(reqClarify.body.payment.submissionHistory.length, 2);

    // Unrelated student cannot clarify Meera's payment
    const idorClarify = await request(app)
      .patch(`/api/fees/payments/${clarifyPaymentId}/clarify`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .field('clarificationResponseNote', 'Hijack attempt');
    assert.equal(idorClarify.status, 403);

    // Cannot approve while Needs Clarification
    const prematureApprove = await request(app)
      .patch(`/api/fees/payments/${clarifyPaymentId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(prematureApprove.status, 409);

    // Parent responds with corrected UTR & screenshot -> returns to Pending Verification
    const clarifyResp = await request(app)
      .patch(`/api/fees/payments/${clarifyPaymentId}/clarify`)
      .set('Authorization', `Bearer ${parentToken}`)
      .field('transactionReference', 'UTR8000CLARIFY2')
      .field('clarificationResponseNote', 'Corrected final digit and attached screenshot')
      .attach('screenshot', VALID_PNG_BUFFER, { filename: 'proof.png', contentType: 'image/png' });
    assert.equal(clarifyResp.status, 200);
    assert.equal(clarifyResp.body.payment.status, 'Pending Verification');
    assert.equal(clarifyResp.body.payment.transactionReference, 'UTR8000CLARIFY2');
    assert.equal(clarifyResp.body.payment.submissionHistory.length, 3);
    assert.equal(clarifyResp.body.payment.submissionHistory[0].transactionReference, 'UTR8000CLARIFY1');

    // Admin approves
    const appRes = await request(app)
      .patch(`/api/fees/payments/${clarifyPaymentId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verificationNotes: 'Verified after clarification' });
    assert.equal(appRes.status, 200);
    assert.equal(appRes.body.payment.status, 'Approved');
    assert.equal(appRes.body.invoice.paidAmount, 8000);
    assert.equal(appRes.body.invoice.balanceAmount, 2000);
    approvedPaymentForRefundId = appRes.body.payment._id;
  });

  it('3. Bank CSV statement import, UTR matching, discrepancies, manual linking & duplicate protection', async () => {
    // Submit another pending payment on invoiceB so reconciliation can match it (without auto-approving!)
    const pendingB = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .field('invoiceId', String(invoiceBId))
      .field('amount', '5000')
      .field('transactionReference', '440011223344')
      .field('paymentDate', '2026-12-07');
    assert.equal(pendingB.status, 201);

    // Also submit a payment that will have an amount mismatch in CSV
    const mismatchSub = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentToken}`)
      .field('invoiceId', String(invoiceAId))
      .field('amount', '2000')
      .field('transactionReference', '440099887766')
      .field('paymentDate', '2026-12-07');
    assert.equal(mismatchSub.status, 201);

    const csvContent = [
      'Date,UTR,Narration,Credit,Debit',
      '07/12/2026,440011223344,UPI/CR/440011223344/Kabir,5000.00,',
      '07/12/2026,440099887766,UPI/CR/440099887766/Mismatch,1500.00,',
      '07/12/2026,440055667788,UPI/CR/440055667788/Unmatched Direct Pay,2000.00,',
      '07/12/2026,DEBIT99900011,ATM Cash Withdrawal,,500.00',
    ].join('\n');

    // Non-admin blocked from reconciliation
    const teacherRecon = await request(app)
      .post('/api/fees/reconciliation/preview-csv')
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('statement', Buffer.from(csvContent), { filename: 'bank.csv', contentType: 'text/csv' });
    assert.equal(teacherRecon.status, 403);

    const previewRes = await request(app)
      .post('/api/fees/reconciliation/preview-csv')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('statement', Buffer.from(csvContent), { filename: 'bank.csv', contentType: 'text/csv' });
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.body.suggestedMapping.utrCol, 'UTR');

    const importRes = await request(app)
      .post('/api/fees/reconciliation/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('bankName', 'SBI')
      .field('accountLabel', 'Fees A/c ••••1234')
      .attach('statement', Buffer.from(csvContent), { filename: 'bank.csv', contentType: 'text/csv' });
    assert.equal(importRes.status, 201);
    assert.equal(importRes.body.importedCount, 4);

    // Exact same CSV cannot be imported twice
    const dupFileRes = await request(app)
      .post('/api/fees/reconciliation/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('statement', Buffer.from(csvContent), { filename: 'bank.csv', contentType: 'text/csv' });
    assert.equal(dupFileRes.status, 409);

    // Check that matched pending payment was NOT auto-approved by CSV import
    const pBAfterImport = await Payment.findById(pendingB.body.payment._id).lean();
    assert.equal(pBAfterImport.status, 'Pending Verification');

    const dashRes = await request(app)
      .get('/api/fees/reconciliation/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.matchedTransactions.length, 1);
    assert.equal(dashRes.body.unmatchedBankCredits.length, 1);
    assert.equal(dashRes.body.discrepancies.length, 1);
    assert.equal(dashRes.body.discrepancies[0].discrepancyType, 'AMOUNT_MISMATCH');

    // Confirm matched pending payment -> approves payment & updates invoiceB
    const matchedTxId = dashRes.body.matchedTransactions[0]._id;
    const confirmMatchRes = await request(app)
      .post(`/api/fees/reconciliation/transactions/${matchedTxId}/confirm-match`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(confirmMatchRes.status, 200);
    assert.equal(confirmMatchRes.body.payment.status, 'Approved');
    assert.equal(confirmMatchRes.body.invoice.paidAmount, 5000);

    // Manually link unmatched bank credit (₹2,000) to studentA's invoiceA (remaining balance ₹2,000)
    const unmatchedTxId = dashRes.body.unmatchedBankCredits[0]._id;
    const linkRes = await request(app)
      .post(`/api/fees/reconciliation/transactions/${unmatchedTxId}/link-invoice`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: studentA._id, invoiceId: invoiceAId, notes: 'Verified direct bank transfer' });
    assert.equal(linkRes.status, 201);
    assert.equal(linkRes.body.invoice.balanceAmount, 0);
    assert.equal(linkRes.body.invoice.status, 'Paid');

    // Same bank transaction cannot be linked twice
    const relinkRes = await request(app)
      .post(`/api/fees/reconciliation/transactions/${unmatchedTxId}/link-invoice`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: studentA._id, invoiceId: invoiceAId });
    assert.equal(relinkRes.status, 409);

    // Reject the mismatched pending submission cleanly
    await request(app)
      .patch(`/api/fees/payments/${mismatchSub.body.payment._id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rejectionReason: 'Bank credit was only 1500 instead of 2000' });

    // Resolve discrepancy
    const discTxId = dashRes.body.discrepancies[0]._id;
    const resDisc = await request(app)
      .patch(`/api/fees/reconciliation/transactions/${discTxId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolutionNotes: 'Parent submission rejected for mismatch' });
    assert.equal(resDisc.status, 200);

    // Overlapping statement with duplicate fingerprint row must skip duplicate transaction
    const overlapCsv = [
      'Date,UTR,Narration,Credit,Debit',
      '07/12/2026,440011223344,UPI/CR/440011223344/Kabir,5000.00,',
    ].join('\n');
    const overlapRes = await request(app)
      .post('/api/fees/reconciliation/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('statement', Buffer.from(overlapCsv), { filename: 'overlap.csv', contentType: 'text/csv' });
    assert.equal(overlapRes.status, 409);
  });

  it('4. Refunds & Reversals: partial refund, excess prevention, and net collection update on completion only', async () => {
    // Original approvedPaymentForRefundId = ₹8,000 on invoiceA (currently Paid ₹10,000 total)
    // Excess refund (> ₹8,000) must fail
    const excessRes = await request(app)
      .post('/api/fees/refunds')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentId: approvedPaymentForRefundId,
        refundAmount: 9000,
        reason: 'Excess attempt',
      });
    assert.equal(excessRes.status, 400);

    // Request ₹2,000 partial refund
    const reqRef = await request(app)
      .post('/api/fees/refunds')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentId: approvedPaymentForRefundId,
        refundAmount: 2000,
        reason: 'Fee concession adjustment refund',
      });
    assert.equal(reqRef.status, 201);
    const refundId = reqRef.body.refund._id;

    // Cannot complete before approval
    const prematureComplete = await request(app)
      .patch(`/api/fees/refunds/${refundId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ refundTransactionRef: 'REFUTR123456' });
    assert.equal(prematureComplete.status, 409);

    // Approve refund -> invoice balance MUST STILL NOT change yet
    const appRef = await request(app)
      .patch(`/api/fees/refunds/${refundId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(appRef.status, 200);
    const invBeforeComplete = await Invoice.findById(invoiceAId).lean();
    assert.equal(invBeforeComplete.balanceAmount, 0);

    // Complete refund with actual bank/UPI reference -> updates net collected & invoice balance
    const compRef = await request(app)
      .patch(`/api/fees/refunds/${refundId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ refundTransactionRef: 'REFUTR2000OK', refundDate: '2026-12-07' });
    assert.equal(compRef.status, 200);
    assert.equal(compRef.body.payment.refundedAmount, 2000);
    assert.equal(compRef.body.invoice.refundedAmount, 2000);
    assert.equal(compRef.body.invoice.balanceAmount, 2000);
    assert.equal(compRef.body.invoice.status, 'Partially Paid');

    // Verify original payment record amount was NOT overwritten
    const origPay = await Payment.findById(approvedPaymentForRefundId).lean();
    assert.equal(origPay.amount, 8000);
    assert.equal(origPay.refundedAmount, 2000);

    // Requesting another ₹7,000 (> ₹6,000 remaining refundable) must fail
    const overRef = await request(app)
      .post('/api/fees/refunds')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentId: approvedPaymentForRefundId,
        refundAmount: 7000,
        reason: 'Over refundable',
      });
    assert.equal(overRef.status, 400);
  });

  it('5. Concessions, Late Fee Policies (preview & confirm), and Invoice PDF download', async () => {
    // Apply 10% Sibling Discount (₹1,000) to invoiceB (₹10,000 gross, ₹5,000 paid -> balance ₹5,000 becomes ₹4,000)
    const concRes = await request(app)
      .post(`/api/fees/invoices/${invoiceBId}/concessions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'Sibling Discount',
        mode: 'PERCENTAGE',
        value: 10,
        reason: 'Sibling enrolled in same program',
      });
    assert.equal(concRes.status, 200);
    assert.equal(concRes.body.invoice.totalAmount, 10000); // Original snapshot preserved!
    assert.equal(concRes.body.invoice.discountAmount, 1000);
    assert.equal(concRes.body.invoice.balanceAmount, 4000);

    // Cannot apply concession exceeding gross fee
    const badConc = await request(app)
      .post(`/api/fees/invoices/${invoiceBId}/concessions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        type: 'Scholarship',
        mode: 'FIXED',
        value: 9500,
        reason: 'Too large',
      });
    assert.equal(badConc.status, 400);

    // Create Late Fee Policy (5 days grace, 5% charge capped at ₹300)
    const polRes = await request(app)
      .post('/api/fees/late-fee-policies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Late Payment Penalty 2026',
        academicYear: '2026-2027',
        gracePeriodDays: 5,
        chargeType: 'PERCENTAGE',
        percentage: 5,
        maxLateFeeAmount: 300,
      });
    assert.equal(polRes.status, 201);
    const policyId = polRes.body.policy._id;

    // Preview eligible overdue invoices (overdueInvId is 10 days past due -> eligible, fee capped at ₹300)
    const prevRes = await request(app)
      .post(`/api/fees/late-fee-policies/${policyId}/preview`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.body.candidates.length, 1);
    assert.equal(prevRes.body.candidates[0].suggestedLateFee, 300);

    // Confirm and apply late fee
    const applyRes = await request(app)
      .post(`/api/fees/late-fee-policies/${policyId}/apply`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ invoiceIds: [overdueInvId] });
    assert.equal(applyRes.status, 200);
    assert.equal(applyRes.body.appliedCount, 1);
    assert.equal(applyRes.body.invoices[0].lateFeeAmount, 300);
    assert.equal(applyRes.body.invoices[0].totalAmount, 10000); // Original snapshot preserved
    assert.equal(applyRes.body.invoices[0].balanceAmount, 10300);

    // Download Invoice PDF for parent (authorized) and verify outsider blocked (403)
    const pdfOk = await request(app)
      .get(`/api/fees/invoices/${overdueInvId}/pdf`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(pdfOk.status, 200);
    assert.equal(pdfOk.headers['content-type'], 'application/pdf');
    assert.equal(pdfOk.body.subarray(0, 4).toString('ascii'), '%PDF');

    const pdfForbidden = await request(app)
      .get(`/api/fees/invoices/${overdueInvId}/pdf`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    assert.equal(pdfForbidden.status, 403);
  });

  it('6. Reminders idempotency, extended analytics (10 reports), receipt search & audit trail', async () => {
    const pendStudents = await request(app)
      .get('/api/fees/reminders/pending-students?course=B.Sc%20B.Ed%20Computer%20Science&section=A')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(pendStudents.status, 200);
    assert.ok(pendStudents.body.items.length >= 1);

    // Send manual reminder
    const send1 = await request(app)
      .post('/api/fees/reminders/send-bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ invoiceIds: [overdueInvId], customMessage: 'Please settle promptly' });
    assert.equal(send1.status, 200);
    assert.equal(send1.body.sentCount, 1);

    // Second send on same day/milestone is idempotently skipped (no duplicate notification!)
    const send2 = await request(app)
      .post('/api/fees/reminders/send-bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ invoiceIds: [overdueInvId] });
    assert.equal(send2.status, 200);
    assert.equal(send2.body.sentCount, 0);
    assert.equal(send2.body.skippedCount, 1);

    // Extended Financial Analytics
    const repRes = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(repRes.status, 200);
    const s = repRes.body.summary;
    // Invoices: A (10000) + B (10000 - 1000 = 9000) + Overdue (10000 + 300 = 10300) = 29300
    assert.equal(s.totalInvoicedAmount, 29300);
    // Approved collections: A (8000 + 2000 = 10000) + B (5000) = 15000
    assert.equal(s.totalApprovedCollections, 15000);
    // Completed refunds: 2000
    assert.equal(s.totalRefunds, 2000);
    // Net collections after refunds: 13000
    assert.equal(s.netCollectionsAfterRefunds, 13000);
    // Outstanding: A (2000) + B (4000) + Overdue (10300) = 16300
    assert.equal(s.totalOutstandingBalance, 16300);
    assert.ok(Array.isArray(repRes.body.dailyCollection));
    assert.ok(Array.isArray(repRes.body.studentWiseLedger));
    assert.ok(Array.isArray(repRes.body.overdueReport));
    assert.ok(Array.isArray(repRes.body.refundReport));

    // Receipt Search
    const recSearch = await request(app)
      .get('/api/fees/receipts/search?search=Meera')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(recSearch.status, 200);
    assert.ok(recSearch.body.receipts.length >= 2);

    // Audit Logs
    const auditRes = await request(app)
      .get('/api/fees/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(auditRes.status, 200);
    const actions = new Set(auditRes.body.logs.map((l) => l.action));
    assert.ok(actions.has('PAYMENT_CLARIFICATION_REQUESTED'));
    assert.ok(actions.has('BANK_STATEMENT_IMPORTED'));
    assert.ok(actions.has('RECONCILIATION_MANUAL_LINK'));
    assert.ok(actions.has('REFUND_COMPLETED'));
    assert.ok(actions.has('CONCESSION_APPLIED'));
    assert.ok(actions.has('LATE_FEE_APPLIED'));
    assert.ok(actions.has('REMINDER_SENT'));
  });
});

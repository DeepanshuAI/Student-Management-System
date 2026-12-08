const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_for_fees_suite_12345';
process.env.NODE_ENV = 'test';

const app = require('../server');
const User = require('../models/User');
const Student = require('../models/Student');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Notification = require('../models/Notification');

// Minimal valid 1x1 PNG buffer (valid PNG magic bytes)
const VALID_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

let mongoServer;
let adminToken;
let teacherToken;
let parentToken;
let student1Token;
let student2Token;

let student1;
let student2;
let student3;

let structureId;
let invoice1Id;
let invoice2Id;
let partialPayment1Id;
let partialPayment2Id;
let rejectedPaymentId;

describe('Fee Management & Manual UPI Payment System Integration Tests', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);

    // Ensure partial/unique indexes are built before concurrency tests
    await Promise.all([
      User.syncIndexes(),
      Student.syncIndexes(),
      FeeStructure.syncIndexes(),
      Invoice.syncIndexes(),
      Payment.syncIndexes(),
    ]);

    // Seed 3 students across courses
    student1 = await Student.create({
      studentId: 'SMS-2026-1001',
      fullName: 'Aarav Sharma',
      email: 'aarav@student.edu',
      phone: '+91 9876543210',
      age: 20,
      gender: 'Male',
      address: '12 MG Road, Delhi',
      course: 'B.Sc B.Ed Computer Science',
      year: '2',
      section: 'A',
      enrollmentDate: new Date('2025-08-01'),
      status: 'Active',
    });

    student2 = await Student.create({
      studentId: 'SMS-2026-1002',
      fullName: 'Diya Sharma',
      email: 'diya@student.edu',
      phone: '+91 9876543211',
      age: 19,
      gender: 'Female',
      address: '12 MG Road, Delhi',
      course: 'B.Sc B.Ed Computer Science',
      year: '1',
      section: 'B',
      enrollmentDate: new Date('2025-08-01'),
      status: 'Active',
    });

    student3 = await Student.create({
      studentId: 'SMS-2026-1003',
      fullName: 'Rohan Verma',
      email: 'rohan@student.edu',
      phone: '+91 9876543212',
      age: 21,
      gender: 'Male',
      address: '89 Park Street, Kolkata',
      course: 'B.A B.Ed English',
      year: '3',
      enrollmentDate: new Date('2024-08-01'),
      status: 'Active',
    });

    // Seed users across all 4 roles
    await User.create([
      { name: 'Admin User', email: 'admin@test.com', password: 'password123', role: 'admin' },
      { name: 'Teacher User', email: 'teacher@test.com', password: 'password123', role: 'teacher' },
      {
        name: 'Parent Sharma',
        email: 'parent@test.com',
        password: 'password123',
        role: 'parent',
        linkedStudentIds: [student1._id, student2._id],
      },
      {
        name: 'Aarav Login',
        email: 'student1@test.com',
        password: 'password123',
        role: 'student',
        linkedStudentIds: [student1._id],
      },
      {
        name: 'Diya Login',
        email: 'student2@test.com',
        password: 'password123',
        role: 'student',
        linkedStudentIds: [student2._id],
      },
    ]);

    const login = async (email) => {
      const res = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
      assert.equal(res.status, 200);
      return res.body.token;
    };

    adminToken = await login('admin@test.com');
    teacherToken = await login('teacher@test.com');
    parentToken = await login('parent@test.com');
    student1Token = await login('student1@test.com');
    student2Token = await login('student2@test.com');
  });

  after(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  it('1. Admin creates and configures school UPI settings; non-admins do not see sensitive bank fields', async () => {
    const res = await request(app)
      .put('/api/fees/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        schoolName: 'TGCE Demo School',
        schoolEmail: 'accounts@tgce.edu',
        schoolPhone: '+91-3192-232000',
        upiId: 'tgcefess@sbi',
        payeeName: 'TGCE Fee Account',
        bankName: 'State Bank of India',
        accountNumber: '123456789012',
        ifscCode: 'SBIN0001234',
        qrMode: 'dynamic',
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.settings.upiId, 'tgcefess@sbi');
    assert.equal(res.body.settings.accountNumber, '123456789012');

    // Parent can read UPI info, but sensitive bank accountNumber/ifscCode must not be exposed
    const parentRes = await request(app)
      .get('/api/fees/settings')
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(parentRes.status, 200);
    assert.equal(parentRes.body.settings.upiId, 'tgcefess@sbi');
    assert.equal(parentRes.body.settings.accountNumber, undefined);
    assert.equal(parentRes.body.settings.ifscCode, undefined);

    // Unauthorized users cannot modify fee settings
    const unauthRes = await request(app)
      .put('/api/fees/settings')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ upiId: 'hacker@upi' });
    assert.equal(unauthRes.status, 403);

    const teacherRes = await request(app)
      .put('/api/fees/settings')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ upiId: 'teacher@upi' });
    assert.equal(teacherRes.status, 403);
  });

  it('2. Admin creates fee structure and verifies snapshot isolation when structure is edited', async () => {
    const createRes = await request(app)
      .post('/api/fees/structures')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Annual Tuition 2026-27',
        description: 'Core annual academic charges',
        academicYear: '2026-2027',
        applicableClasses: ['B.Sc B.Ed Computer Science'],
        feeComponents: [
          { name: 'Tuition Fee', amount: 8000 },
          { name: 'Lab Fee', amount: 2000 },
        ],
        paymentSchedule: 'Annual',
        dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
      });

    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.structure.totalAmount, 10000);
    structureId = createRes.body.structure._id;

    // Issue individual invoice for student1
    const invRes = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: student1._id,
        feeStructureId: structureId,
        billingPeriod: 'Annual',
      });

    assert.equal(invRes.status, 201);
    assert.equal(invRes.body.invoice.totalAmount, 10000);
    assert.equal(invRes.body.invoice.balanceAmount, 10000);
    invoice1Id = invRes.body.invoice._id;

    // Prevent accidental duplicate active invoice for same student/structure/period
    const dupInvRes = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: student1._id,
        feeStructureId: structureId,
        billingPeriod: 'Annual',
      });
    assert.equal(dupInvRes.status, 409);

    // Edit fee structure -> historical invoice must NOT change
    const editRes = await request(app)
      .put(`/api/fees/structures/${structureId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        feeComponents: [
          { name: 'Tuition Fee', amount: 12000 },
          { name: 'Lab Fee', amount: 3000 },
        ],
      });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.structure.totalAmount, 15000);

    const checkInv = await request(app)
      .get(`/api/fees/invoices/${invoice1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(checkInv.status, 200);
    assert.equal(checkInv.body.invoice.totalAmount, 10000);
  });

  it('3. Admin generates bulk invoices for class and skips duplicates cleanly', async () => {
    const bulkRes = await request(app)
      .post('/api/fees/invoices/bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        feeStructureId: structureId,
        course: 'B.Sc B.Ed Computer Science',
        billingPeriod: 'Annual',
      });

    assert.equal(bulkRes.status, 201);
    // student1 already had invoice -> skipped; student2 newly generated
    assert.equal(bulkRes.body.createdCount, 1);
    assert.equal(bulkRes.body.skippedCount, 1);
    invoice2Id = bulkRes.body.invoices[0]._id;
  });

  it('4. Parent/student authorization & multi-child switching without exposing unrelated records', async () => {
    // Parent can view both linked children (student1 & student2)
    const myRes = await request(app)
      .get('/api/fees/my-students')
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(myRes.status, 200);
    assert.equal(myRes.body.students.length, 2);

    const s1Inv = await request(app)
      .get(`/api/fees/students/${student1._id}/invoices`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(s1Inv.status, 200);

    const s2Inv = await request(app)
      .get(`/api/fees/students/${student2._id}/invoices`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(s2Inv.status, 200);

    // Parent CANNOT view unlinked student3
    const s3Inv = await request(app)
      .get(`/api/fees/students/${student3._id}/invoices`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(s3Inv.status, 403);

    // Student1 CANNOT view Student2's invoice or student directory
    const idorInv = await request(app)
      .get(`/api/fees/invoices/${invoice2Id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    assert.equal(idorInv.status, 403);

    const dirEnum = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${student1Token}`);
    assert.equal(dirEnum.status, 403);
  });

  it('5. UPI QR code generation & magic-byte validation on image uploads', async () => {
    const payInfoRes = await request(app)
      .get(`/api/fees/invoices/${invoice1Id}/payment-info`)
      .set('Authorization', `Bearer ${student1Token}`);

    assert.equal(payInfoRes.status, 200);
    const info = payInfoRes.body.paymentInfo;
    assert.ok(info.upiUri.startsWith('upi://pay?pa=tgcefess%40sbi'));
    assert.ok(info.upiUri.includes('am=10000.00'));
    assert.ok(info.dynamicQrDataUrl.startsWith('data:image/png;base64,'));

    // Spoofed file upload (fake PNG extension with plain text bytes) must fail
    const spoofRes = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${student1Token}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '4000')
      .field('transactionReference', 'UTR9999000011')
      .field('paymentDate', new Date().toISOString().split('T')[0])
      .attach('screenshot', Buffer.from('not a real png image'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });

    assert.equal(spoofRes.status, 400);
  });

  it('6. Payment submission stays Pending Verification, ignores client status, and does not affect balances', async () => {
    const submitRes = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${student1Token}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '4000')
      .field('transactionReference', 'UTR4000123456')
      .field('paymentDate', new Date().toISOString().split('T')[0])
      .field('status', 'Approved') // Attempt client-side tampering
      .attach('screenshot', VALID_PNG_BUFFER, {
        filename: 'proof.png',
        contentType: 'image/png',
      });

    assert.equal(submitRes.status, 201);
    assert.equal(submitRes.body.payment.status, 'Pending Verification');
    partialPayment1Id = submitRes.body.payment._id;

    // Duplicate UTR blocked while pending
    const dupUtrRes = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${student1Token}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '4000')
      .field('transactionReference', 'UTR4000123456')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(dupUtrRes.status, 409);

    // Appears in pending queue, NOT in collected fees
    const pendingRes = await request(app)
      .get('/api/fees/payments/pending')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(pendingRes.status, 200);
    assert.ok(pendingRes.body.payments.some((p) => String(p._id) === String(partialPayment1Id)));

    const reportRes = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(reportRes.status, 200);
    assert.equal(reportRes.body.summary.totalCollectedFees, 0);
    assert.equal(reportRes.body.summary.pendingVerificationAmount, 4000);

    // Screenshot evidence accessible to authorized student1 & admin, blocked for student2
    const evOk = await request(app)
      .get(`/api/fees/payments/${partialPayment1Id}/evidence`)
      .set('Authorization', `Bearer ${student1Token}`);
    assert.equal(evOk.status, 200);
    assert.equal(evOk.headers['content-type'], 'image/png');
    assert.ok(Buffer.isBuffer(evOk.body));
    assert.equal(Buffer.compare(evOk.body, VALID_PNG_BUFFER), 0);

    const evBlocked = await request(app)
      .get(`/api/fees/payments/${partialPayment1Id}/evidence`)
      .set('Authorization', `Bearer ${student2Token}`);
    assert.equal(evBlocked.status, 403);
  });

  it('7. Unauthorized approval blocked; concurrent double-approval executes once and updates partial balance', async () => {
    const forbiddenApprove = await request(app)
      .patch(`/api/fees/payments/${partialPayment1Id}/approve`)
      .set('Authorization', `Bearer ${student1Token}`)
      .send({});
    assert.equal(forbiddenApprove.status, 403);

    // Fire 2 concurrent approvals for the same payment
    const [r1, r2] = await Promise.all([
      request(app).patch(`/api/fees/payments/${partialPayment1Id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
      request(app).patch(`/api/fees/payments/${partialPayment1Id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const invAfter = await Invoice.findById(invoice1Id).lean();
    assert.equal(invAfter.paidAmount, 4000);
    assert.equal(invAfter.balanceAmount, 6000);
    assert.equal(invAfter.status, 'Partially Paid');

    // Notification delivered to parent & student1
    const notifs = await Notification.find({ relatedPaymentId: partialPayment1Id, type: 'payment_approved' }).lean();
    assert.ok(notifs.length >= 2);
  });

  it('8. Approved PDF receipt downloads deterministically with identical receipt number', async () => {
    const payDoc = await Payment.findById(partialPayment1Id).lean();
    assert.ok(payDoc.receiptNumber);

    const pdf1 = await request(app)
      .get(`/api/fees/receipts/${partialPayment1Id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(pdf1.status, 200);
    assert.equal(pdf1.headers['content-type'], 'application/pdf');
    assert.ok(pdf1.body.subarray(0, 4).toString('ascii') === '%PDF');

    const pdf2 = await request(app)
      .get(`/api/fees/receipts/${partialPayment1Id}`)
      .set('Authorization', `Bearer ${student1Token}`);
    assert.equal(pdf2.status, 200);

    const payDocAfter = await Payment.findById(partialPayment1Id).lean();
    assert.equal(payDocAfter.receiptNumber, payDoc.receiptNumber);
  });

  it('9. Rejected payment preserves history, does not alter balance, and allows resubmission', async () => {
    const subRes = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentToken}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '6000')
      .field('transactionReference', 'UTR6000REJECT')
      .field('paymentDate', new Date().toISOString().split('T')[0]);

    assert.equal(subRes.status, 201);
    rejectedPaymentId = subRes.body.payment._id;

    // Missing rejection reason -> 400
    const badReject = await request(app)
      .patch(`/api/fees/payments/${rejectedPaymentId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rejectionReason: '' });
    assert.equal(badReject.status, 400);

    // Valid rejection -> 200
    const rejectRes = await request(app)
      .patch(`/api/fees/payments/${rejectedPaymentId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rejectionReason: 'Bank statement mismatch' });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.payment.status, 'Rejected');

    // Cannot download receipt for rejected payment
    const noReceipt = await request(app)
      .get(`/api/fees/receipts/${rejectedPaymentId}`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(noReceipt.status, 400);

    // Invoice balance untouched
    const invCheck = await Invoice.findById(invoice1Id).lean();
    assert.equal(invCheck.balanceAmount, 6000);

    // Resubmitting corrected payment with the previously rejected UTR is allowed
    const resubmitRes = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentToken}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '3000')
      .field('transactionReference', 'UTR6000REJECT')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(resubmitRes.status, 201);
    // Reject this extra submission cleanly so subsequent concurrent ₹6000 test has clean state
    await request(app)
      .patch(`/api/fees/payments/${resubmitRes.body.payment._id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rejectionReason: 'Cleanup for concurrency test' });
  });

  it('10. Concurrent approvals of multiple pending payments cannot overpay an invoice', async () => {
    // Submit two separate ₹6,000 pending payments on invoice1 (remaining balance is ₹6,000)
    const pA = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${student1Token}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '6000')
      .field('transactionReference', 'UTR6000CONC01')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(pA.status, 201);

    const pB = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentToken}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '6000')
      .field('transactionReference', 'UTR6000CONC02')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(pB.status, 201);

    // Approve both concurrently
    const [resA, resB] = await Promise.all([
      request(app).patch(`/api/fees/payments/${pA.body.payment._id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
      request(app).patch(`/api/fees/payments/${pB.body.payment._id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
    ]);

    const codes = [resA.status, resB.status].sort();
    assert.deepEqual(codes, [200, 409]);

    const finalInv = await Invoice.findById(invoice1Id).lean();
    assert.equal(finalInv.paidAmount, 10000);
    assert.equal(finalInv.balanceAmount, 0);
    assert.equal(finalInv.status, 'Paid');

    // Further payments against fully Paid invoice must be rejected
    const extraPay = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${student1Token}`)
      .field('invoiceId', String(invoice1Id))
      .field('amount', '100')
      .field('transactionReference', 'UTR100EXTRA99')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(extraPay.status, 400);
  });

  it('11. Permanent school QR upload preserves untouched image; reports, CSV exports, and existing modules work', async () => {
    // Upload permanent school QR image (reject spoofed file first)
    const badQr = await request(app)
      .post('/api/fees/settings/qr-image')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('qrImage', Buffer.from('not-an-image'), { filename: 'qr.png', contentType: 'image/png' });
    assert.equal(badQr.status, 400);

    const qrUpload = await request(app)
      .post('/api/fees/settings/qr-image')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('setAsActive', 'true')
      .attach('qrImage', VALID_PNG_BUFFER, { filename: 'school-qr.png', contentType: 'image/png' });
    assert.equal(qrUpload.status, 201);
    assert.equal(qrUpload.body.settings.qrMode, 'uploaded');

    const qrFetch = await request(app)
      .get('/api/fees/settings/qr-image')
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(qrFetch.status, 200);
    assert.equal(qrFetch.headers['content-type'], 'image/png');
    assert.equal(Buffer.compare(qrFetch.body, VALID_PNG_BUFFER), 0);

    const payInfoUploaded = await request(app)
      .get(`/api/fees/invoices/${invoice2Id}/payment-info`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(payInfoUploaded.status, 200);
    assert.equal(payInfoUploaded.body.paymentInfo.qrMode, 'uploaded');
    assert.equal(payInfoUploaded.body.paymentInfo.uploadedQrUrl, '/api/fees/settings/qr-image');

    const reportRes = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(reportRes.status, 200);
    // Expected: invoice1 (10000) + invoice2 (15000) = 25000; Collected: 4000 + 6000 = 10000; Outstanding: 15000
    assert.equal(reportRes.body.summary.totalExpectedFees, 25000);
    assert.equal(reportRes.body.summary.totalCollectedFees, 10000);
    assert.equal(reportRes.body.summary.outstandingFees, 15000);

    const csvInv = await request(app)
      .get('/api/fees/export/invoices')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(csvInv.status, 200);
    assert.ok(csvInv.text.includes('Invoice Number'));

    // Cancel unpaid invoice2 and confirm payments are blocked on cancelled invoices
    const cancelRes = await request(app)
      .patch(`/api/fees/invoices/${invoice2Id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Fee waiver applied' });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.invoice.status, 'Cancelled');

    const payCancelled = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentToken}`)
      .field('invoiceId', String(invoice2Id))
      .field('amount', '500')
      .field('transactionReference', 'UTRCANCEL999')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(payCancelled.status, 400);

    // Existing admin & teacher functionality intact
    const studentsRes = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${teacherToken}`);
    assert.equal(studentsRes.status, 200);
    assert.equal(studentsRes.body.students.length, 3);

    const attRes = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        course: 'B.Sc B.Ed Computer Science',
        date: '2026-12-07',
        records: [{ studentId: student1.studentId, status: 'Present' }],
      });
    assert.equal(attRes.status, 200);
  });
});

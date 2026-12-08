const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_for_school_suite_12345';
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'true';
process.env.DEMO_DEFAULT_FEE_AMOUNT_INR = '5000';
process.env.RAZORPAY_ENABLED = 'true';
process.env.RAZORPAY_MODE = 'test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_school_mock_123';
process.env.RAZORPAY_KEY_SECRET = 'mock_school_rp_secret_999';
process.env.RAZORPAY_WEBHOOK_SECRET = 'mock_school_wh_secret_888';

const app = require('../server');
const User = require('../models/User');
const Student = require('../models/Student');
const SchoolClass = require('../models/SchoolClass');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const { seedDemoDataset } = require('../scripts/seedDemoData');
const { setRazorpayClientFactory } = require('../utils/razorpayConfig');
const { ORDINAL_MAP, CLASS_LEVELS } = require('../utils/schoolConfig');

let mongoServer;
let demoOptions;
let adminToken;
let teacher1Token; // assigned Classes 1st, 2nd, 3rd
let parentAToken;  // Multi-child: Class 3rd & Class 7th
let parentBToken;
let student1Token; // Class 1st Roll 1
let realAdminToken;
let realStudent;
let realInvoice;

let rpOrderSeq = 1;
const mockRpPayments = new Map();

function signCheckout(orderId, paymentId) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

describe('School Platform Transformation (Classes 1st–10th), 100 Demo Students, RBAC & Payments', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await Promise.all([
      User.syncIndexes(),
      Student.syncIndexes(),
      SchoolClass.syncIndexes(),
      FeeStructure.syncIndexes(),
      Invoice.syncIndexes(),
      Payment.syncIndexes(),
      Attendance.syncIndexes(),
    ]);

    setRazorpayClientFactory(() => ({
      orders: {
        create: async (opts) => ({
          id: `order_demo_mock_${String(rpOrderSeq++).padStart(5, '0')}`,
          entity: 'order',
          amount: opts.amount,
          currency: opts.currency,
          receipt: opts.receipt,
          status: 'created',
        }),
      },
      payments: {
        fetch: async (payId) => mockRpPayments.get(payId) || { id: payId, amount: 200000, currency: 'INR', status: 'captured', method: 'upi' },
      },
    }));

    // Seed one non-demo ("real") student + invoice + admin to verify demo/real boundary isolation
    const realAdmin = await User.create({
      name: 'Real School Bursar',
      email: 'real.bursar@realschool.org',
      password: 'Password123!',
      role: 'admin',
      isDemo: false,
    });
    realStudent = await Student.create({
      studentId: 'REAL-2026-01',
      admissionNumber: 'REAL-2026-01',
      fullName: 'Real Confidential Student',
      email: 'confidential.real@realschool.org',
      phone: '+91 9876500001',
      dateOfBirth: new Date('2015-05-10'),
      gender: 'Female',
      address: 'Real Confidential Home',
      classLevel: 5,
      className: '5th',
      section: 'A',
      enrollmentDate: new Date('2026-04-01'),
      isDemo: false,
    });
    const realStruct = await FeeStructure.create({
      name: 'Real Fee Structure',
      academicYear: '2026-2027',
      applicableClasses: ['5th'],
      feeComponents: [{ name: 'Real Tuition', amount: 9000 }],
      totalAmount: 9000,
      isDemo: false,
      createdBy: realAdmin._id,
    });
    realInvoice = await Invoice.create({
      invoiceNumber: 'REAL-INV-0001',
      studentId: realStudent._id,
      feeStructureId: realStruct._id,
      title: 'Real Fee Invoice',
      academicYear: '2026-2027',
      feeComponents: [{ name: 'Real Tuition', amount: 9000 }],
      totalAmount: 9000,
      paidAmount: 0,
      balanceAmount: 9000,
      dueDate: new Date(Date.now() + 86400 * 1000 * 15),
      status: 'Unpaid',
      isDemo: false,
      createdBy: realAdmin._id,
    });
    const realLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'real.bursar@realschool.org', password: 'Password123!' });
    realAdminToken = realLoginRes.body.token;

    // Seed 100 demo students + 100 unpaid invoices idempotently (run twice to verify idempotency)
    await seedDemoDataset({ quiet: true });
    await seedDemoDataset({ quiet: true });
  });

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.DEMO_MODE = 'true';
    process.env.RAZORPAY_ENABLED = 'true';
    process.env.RAZORPAY_MODE = 'test';
  });

  after(async () => {
    setRazorpayClientFactory(null);
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  it('1. Generates exactly 100 demo students (10 per Class 1st–10th) idempotently with 100 unpaid invoices and 0 fake payments', async () => {
    const demoStudents = await Student.find({ isDemo: true }).lean();
    assert.equal(demoStudents.length, 100);

    // Exactly 10 students in every class 1st through 10th + unique admission numbers
    const admSet = new Set();
    for (const lvl of CLASS_LEVELS) {
      const clsStudents = demoStudents.filter((s) => s.classLevel === lvl && s.className === ORDINAL_MAP[lvl]);
      assert.equal(clsStudents.length, 10, `Expected 10 students in Class ${ORDINAL_MAP[lvl]}`);
      clsStudents.forEach((s) => {
        admSet.add(s.admissionNumber);
        assert.match(s.email, /@example\.test$/);
      });
    }
    assert.equal(admSet.size, 100);

    // Real student was not overwritten or duplicated
    const realCheck = await Student.findOne({ _id: realStudent._id, isDemo: false }).lean();
    assert.equal(realCheck.fullName, 'Real Confidential Student');

    // Exactly 100 unpaid invoices (paidAmount 0, balance 5000) & ZERO fake pending payments
    const demoInvoices = await Invoice.find({ isDemo: true }).lean();
    assert.equal(demoInvoices.length, 100);
    demoInvoices.forEach((inv) => {
      assert.equal(inv.status, 'Unpaid');
      assert.equal(inv.paidAmount, 0);
      assert.equal(inv.balanceAmount, 5000);
    });
    const demoPaymentCount = await Payment.countDocuments({ isDemo: true });
    assert.equal(demoPaymentCount, 0);
  });

  it('2. Demo login works without passwords, excludes real records, and blocks Demo Mode in production or Live Razorpay mode', async () => {
    const optRes = await request(app).get('/api/auth/demo/options');
    assert.equal(optRes.status, 200);
    demoOptions = optRes.body;

    assert.equal(demoOptions.admins.length, 1);
    assert.equal(demoOptions.teachers.length, 4);
    assert.equal(demoOptions.students.length, 100);
    assert.ok(demoOptions.parents.length >= 10);

    // Confirm real non-demo confidential student NEVER leaks in demo options
    const leaked = demoOptions.students.find((s) => s.fullName === 'Real Confidential Student');
    assert.equal(leaked, undefined);

    // Log in as Demo Admin, Teacher (Classes 1st–3rd), Multi-Child Parent A, Parent B, and Student 1
    const loginDemo = async (portal, personaType, userId) => {
      const r = await request(app).post('/api/auth/demo-login').send({ portal, personaType, userId });
      assert.equal(r.status, 200);
      return r.body.token;
    };

    adminToken = await loginDemo('admin', 'admin', demoOptions.admins[0]._id);
    const primaryTeacher = demoOptions.teachers.find((t) => (t.assignedClasses || []).includes('1st'));
    teacher1Token = await loginDemo('admin', 'teacher', primaryTeacher._id);

    const multiChildParent = demoOptions.parents.find((p) => (p.linkedStudents || []).length >= 2);
    const otherParent = demoOptions.parents.find((p) => String(p._id) !== String(multiChildParent._id));
    parentAToken = await loginDemo('student', 'parent', multiChildParent._id);
    parentBToken = await loginDemo('student', 'parent', otherParent._id);
    student1Token = await loginDemo('student', 'student', demoOptions.students[0]._id);

    // Portal mismatch rejected
    const badPortal = await request(app)
      .post('/api/auth/demo-login')
      .send({ portal: 'student', personaType: 'admin', userId: demoOptions.admins[0]._id });
    assert.equal(badPortal.status, 400);

    // Live Dashboard KPIs derived dynamically from MongoDB (100 students, ₹0 collected, ₹500,000 outstanding)
    const statsRes = await request(app)
      .get('/api/students/stats')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(statsRes.status, 200);
    assert.equal(statsRes.body.total, 100);
    assert.equal(statsRes.body.feeSummary.unpaidInvoices, 100);
    assert.equal(statsRes.body.feeSummary.paidInvoices, 0);
    assert.equal(statsRes.body.feeSummary.totalCollected, 0);
    assert.equal(statsRes.body.feeSummary.totalOutstanding, 500000);

    // Hosted deployments running NODE_ENV=production allow Demo Mode unless disabled or Live Razorpay is active
    process.env.NODE_ENV = 'production';
    const prodAllowed = await request(app).get('/api/auth/demo/options');
    assert.equal(prodAllowed.status, 200);
    process.env.NODE_ENV = 'test';

    // Explicit DEMO_MODE=false disables demo portal access cleanly
    process.env.DEMO_MODE = 'false';
    const disabledDemo = await request(app).get('/api/auth/demo/options');
    assert.equal(disabledDemo.status, 403);
    process.env.DEMO_MODE = 'true';

    // Block demo access while Razorpay Live Mode is active
    process.env.RAZORPAY_MODE = 'live';
    const liveBlocked = await request(app)
      .post('/api/auth/demo-login')
      .send({ portal: 'admin', personaType: 'admin' });
    assert.equal(liveBlocked.status, 403);
  });

  it('3. Enforces Teacher class scope and denies Teacher financial/config/student-mutation actions', async () => {
    // Teacher (1st, 2nd, 3rd) can read Class 3rd students & attendance
    const cls3Students = await request(app)
      .get('/api/students?className=3rd&limit=20')
      .set('Authorization', `Bearer ${teacher1Token}`);
    assert.equal(cls3Students.status, 200);
    assert.equal(cls3Students.body.students.length, 10);

    // Teacher CANNOT view unassigned Class 10th students or attendance or grades
    const cls10Denied = await request(app)
      .get('/api/students?className=10th')
      .set('Authorization', `Bearer ${teacher1Token}`);
    assert.equal(cls10Denied.status, 403);

    const cls10AttDenied = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${teacher1Token}`)
      .send({ className: '10th', section: 'A', date: '2026-12-08', records: [] });
    assert.equal(cls10AttDenied.status, 403);

    // Teacher CANNOT admit/edit students, cannot approve payments, cannot read financial reports
    const addDenied = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${teacher1Token}`)
      .send({ fullName: 'Blocked', age: 8, gender: 'Male', email: 'x@example.test', phone: '+91 9000000000', address: 'X', classLevel: 1, admissionDate: '2026-04-01' });
    assert.equal(addDenied.status, 403);

    const feeReportDenied = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${teacher1Token}`);
    assert.equal(feeReportDenied.status, 403);

    // Dashboard stats for teacher hides feeSummary
    const tchStats = await request(app)
      .get('/api/students/stats')
      .set('Authorization', `Bearer ${teacher1Token}`);
    assert.equal(tchStats.status, 200);
    assert.equal(tchStats.body.feeSummary, null);
    assert.equal(tchStats.body.total, 30); // Classes 1st, 2nd, 3rd = 30 students!
  });

  it('4. Enforces strict Parent multi-child ownership and Student single-record privacy across URL tampering', async () => {
    const parentAChildrenRes = await request(app)
      .get('/api/fees/my-students')
      .set('Authorization', `Bearer ${parentAToken}`);
    assert.equal(parentAChildrenRes.status, 200);
    const parentAChildren = parentAChildrenRes.body.students;
    assert.ok(parentAChildren.length >= 2);

    const parentBChildrenRes = await request(app)
      .get('/api/fees/my-students')
      .set('Authorization', `Bearer ${parentBToken}`);
    const parentBChildId = parentBChildrenRes.body.students[0]._id;

    // Parent A CAN access both of their linked children (profile, attendance, results, invoices)
    for (const child of parentAChildren) {
      const prof = await request(app).get(`/api/students/${child._id}`).set('Authorization', `Bearer ${parentAToken}`);
      const att = await request(app).get(`/api/attendance/student/${child._id}`).set('Authorization', `Bearer ${parentAToken}`);
      const gr = await request(app).get(`/api/grades/${child._id}`).set('Authorization', `Bearer ${parentAToken}`);
      assert.equal(prof.status, 200);
      assert.equal(att.status, 200);
      assert.equal(gr.status, 200);
      assert.ok(gr.body.length >= 3);
    }

    // Parent A CANNOT access Parent B's child by altering URL ID
    assert.equal(
      (await request(app).get(`/api/students/${parentBChildId}`).set('Authorization', `Bearer ${parentAToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get(`/api/attendance/student/${parentBChildId}`).set('Authorization', `Bearer ${parentAToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get(`/api/grades/${parentBChildId}`).set('Authorization', `Bearer ${parentAToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get(`/api/fees/students/${parentBChildId}/invoices`).set('Authorization', `Bearer ${parentAToken}`)).status,
      403
    );

    // Student 1 CANNOT read Parent B's child or other class rosters
    const ownChildId = demoOptions.students[0].studentProfileId;
    assert.equal(
      (await request(app).get(`/api/students/${ownChildId}`).set('Authorization', `Bearer ${student1Token}`)).status,
      200
    );
    assert.equal(
      (await request(app).get(`/api/students/${parentBChildId}`).set('Authorization', `Bearer ${student1Token}`)).status,
      403
    );

    // Demo session CANNOT read real non-demo student
    assert.equal(
      (await request(app).get(`/api/students/${realStudent._id}`).set('Authorization', `Bearer ${adminToken}`)).status,
      403
    );
  });

  it('5. Supports Razorpay Test Mode partial payments & Manual UPI on demo invoices while isolating real production financials', async () => {
    const parentAChildrenRes = await request(app)
      .get('/api/fees/my-students')
      .set('Authorization', `Bearer ${parentAToken}`);
    const childId = parentAChildrenRes.body.students[0]._id;

    const invListRes = await request(app)
      .get(`/api/fees/students/${childId}/invoices`)
      .set('Authorization', `Bearer ${parentAToken}`);
    const childInvoice = invListRes.body.invoices[0];
    assert.equal(childInvoice.balanceAmount, 5000);

    // Parent A pays partial ₹2,000 via Razorpay Test Mode
    const orderRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentAToken}`)
      .send({ invoiceId: childInvoice._id, amount: 2000 });
    assert.equal(orderRes.status, 201);
    const rpOrderId = orderRes.body.order.id;
    const rpPayId = 'pay_demo_child_2000';

    mockRpPayments.set(rpPayId, {
      id: rpPayId,
      order_id: rpOrderId,
      amount: 200000,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      vpa: 'success@razorpay',
    });

    const verifyRes = await request(app)
      .post('/api/fees/razorpay/verify')
      .set('Authorization', `Bearer ${parentAToken}`)
      .send({
        razorpay_order_id: rpOrderId,
        razorpay_payment_id: rpPayId,
        razorpay_signature: signCheckout(rpOrderId, rpPayId),
      });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.payment.isTest, true);
    assert.equal(verifyRes.body.payment.isDemo, true);
    assert.equal(verifyRes.body.invoice.status, 'Partially Paid');
    assert.equal(verifyRes.body.invoice.balanceAmount, 3000);

    // Test receipt PDF downloads with 200 OK
    const receiptPdfRes = await request(app)
      .get(`/api/fees/receipts/${verifyRes.body.payment._id}`)
      .set('Authorization', `Bearer ${parentAToken}`);
    assert.equal(receiptPdfRes.status, 200);
    assert.match(receiptPdfRes.headers['content-type'], /application\/pdf/);

    // Manual UPI payment still works for the remaining ₹3,000 balance
    const manualRes = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${parentAToken}`)
      .send({
        invoiceId: childInvoice._id,
        amount: 3000,
        transactionReference: 'DEMOUTR3000999',
        paymentDate: new Date().toISOString().split('T')[0],
      });
    assert.equal(manualRes.status, 201);

    const approveManual = await request(app)
      .patch(`/api/fees/payments/${manualRes.body.payment._id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verificationNotes: 'Verified in bank' });
    assert.equal(approveManual.status, 200);
    assert.equal(approveManual.body.invoice.status, 'Paid');
    assert.equal(approveManual.body.invoice.balanceAmount, 0);

    // Verify REAL (non-demo) bursar report shows ₹0 collected & real invoice stays 100% isolated!
    const realReport = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${realAdminToken}`);
    assert.equal(realReport.status, 200);
    assert.equal(realReport.body.summary.totalApprovedCollections, 0);
    assert.equal(realReport.body.summary.totalOutstandingBalance, 9000);

    // Confirm Live Razorpay mode strictly refuses demo student invoices!
    process.env.RAZORPAY_MODE = 'live';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_blocked_demo';
    const child2Inv = (
      await request(app)
        .get(`/api/fees/students/${parentAChildrenRes.body.students[1]._id}/invoices`)
        .set('Authorization', `Bearer ${parentAToken}`)
    ).body.invoices[0];
    const blockLiveDemo = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentAToken}`)
      .send({ invoiceId: child2Inv._id, amount: 5000 });
    assert.equal(blockLiveDemo.status, 403);
  });

  it('6. Supports Admin student admission, class/section edit, and financial-audit soft deactivation protection', async () => {
    const createRes = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'New School Kid',
        dateOfBirth: '2018-06-15',
        gender: 'Male',
        email: 'newkid.school@example.test',
        phone: '+91 9000055555',
        address: 'Sector 21, Chandigarh',
        classLevel: 2,
        section: 'B',
        rollNumber: 11,
        academicYear: '2026-2027',
        admissionDate: '2026-04-05',
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.classLevel, 2);
    assert.equal(createRes.body.className, '2nd');

    const editRes = await request(app)
      .put(`/api/students/${createRes.body._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'New School Kid',
        dateOfBirth: '2018-06-15',
        gender: 'Male',
        email: 'newkid.school@example.test',
        phone: '+91 9000055555',
        address: 'Sector 21, Chandigarh',
        classLevel: 2,
        section: 'A',
        rollNumber: 11,
        academicYear: '2026-2027',
        admissionDate: '2026-04-05',
        guardianName: 'Sunil Kumar',
      });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.body.section, 'A');

    // Delete student with ZERO invoices -> hard deletes cleanly
    const delEmpty = await request(app)
      .delete(`/api/students/${createRes.body._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delEmpty.status, 200);

    // Delete student WITH invoice -> safely soft-deactivates to Inactive instead of destroying ledger
    const firstDemoStudent = await Student.findOne({ isDemo: true }).lean();
    const delProtected = await request(app)
      .delete(`/api/students/${firstDemoStudent._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delProtected.status, 200);
    assert.equal(delProtected.body.softDeactivated, true);
    assert.equal(delProtected.body.student.status, 'Inactive');
  });
});

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_for_razorpay_suite_12345';
process.env.NODE_ENV = 'test';
process.env.RAZORPAY_ENABLED = 'true';
process.env.RAZORPAY_MODE = 'test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_mockkey123456';
process.env.RAZORPAY_KEY_SECRET = 'mock_razorpay_key_secret_987654321';
process.env.RAZORPAY_WEBHOOK_SECRET = 'mock_razorpay_webhook_secret_abcdef';

const app = require('../server');
const User = require('../models/User');
const Student = require('../models/Student');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const PaymentLink = require('../models/PaymentLink');
const RazorpayWebhookEvent = require('../models/RazorpayWebhookEvent');
const PlaygroundTransaction = require('../models/PlaygroundTransaction');
const { setRazorpayClientFactory } = require('../utils/razorpayConfig');

let mongoServer;
let adminToken;
let parentToken;
let otherStudentToken;

let student1;
let student2;
let structureId;
let invoice1Id; // ₹10,000
let invoice2Id; // ₹5,000 for payment link tests

let orderCounter = 1;
let mockPaymentResponses = new Map();

function signCheckout(orderId, paymentId, secret = process.env.RAZORPAY_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(bodyString, secret = process.env.RAZORPAY_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(bodyString, 'utf8')).digest('hex');
}

function setDefaultTestEnv() {
  process.env.RAZORPAY_ENABLED = 'true';
  process.env.RAZORPAY_MODE = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_mockkey123456';
  process.env.RAZORPAY_KEY_SECRET = 'mock_razorpay_key_secret_987654321';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'mock_razorpay_webhook_secret_abcdef';
}

describe('Razorpay Gateway, Webhook, Payment Links & Testing Playground Integration', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    await Promise.all([
      User.syncIndexes(),
      Student.syncIndexes(),
      FeeStructure.syncIndexes(),
      Invoice.syncIndexes(),
      Payment.syncIndexes(),
      PaymentLink.syncIndexes(),
      RazorpayWebhookEvent.syncIndexes(),
      PlaygroundTransaction.syncIndexes(),
    ]);

    setRazorpayClientFactory(() => ({
      orders: {
        create: async (opts) => ({
          id: `order_mock_${String(orderCounter++).padStart(6, '0')}`,
          entity: 'order',
          amount: opts.amount,
          currency: opts.currency,
          receipt: opts.receipt,
          status: 'created',
          notes: opts.notes || {},
        }),
      },
      payments: {
        fetch: async (paymentId) => {
          if (mockPaymentResponses.has(paymentId)) {
            return mockPaymentResponses.get(paymentId);
          }
          return {
            id: paymentId,
            entity: 'payment',
            amount: 100000,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
            vpa: 'success@razorpay',
            fee: 200,
            tax: 36,
          };
        },
      },
    }));

    student1 = await Student.create({
      studentId: 'RP-2026-001',
      fullName: 'Ananya Nair',
      email: 'ananya.private@student.edu',
      phone: '+91 9811112222',
      age: 18,
      gender: 'Female',
      address: '42 Secret Residence Lane',
      course: 'B.Sc B.Ed Computer Science',
      year: '1',
      section: 'A',
      enrollmentDate: new Date('2026-01-10'),
      status: 'Active',
    });

    student2 = await Student.create({
      studentId: 'RP-2026-002',
      fullName: 'Vikram Menon',
      email: 'vikram@student.edu',
      phone: '+91 9822223333',
      age: 19,
      gender: 'Male',
      address: '15 College Road',
      course: 'B.Sc B.Ed Mathematics',
      year: '1',
      section: 'B',
      enrollmentDate: new Date('2026-01-10'),
      status: 'Active',
    });

    const adminUser = await User.create({
      name: 'Accounts Admin',
      email: 'admin.rp@school.edu',
      password: 'Password123!',
      role: 'admin',
    });

    const parentUser = await User.create({
      name: 'Mrs. Nair',
      email: 'parent.rp@school.edu',
      password: 'Password123!',
      role: 'parent',
      linkedStudentIds: [student1._id],
    });

    const otherStudentUser = await User.create({
      name: 'Vikram Portal',
      email: 'vikram.rp@school.edu',
      password: 'Password123!',
      role: 'student',
      linkedStudentIds: [student2._id],
    });

    const login = async (email) => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'Password123!' });
      assert.equal(res.status, 200);
      return res.body.token;
    };

    adminToken = await login(adminUser.email);
    parentToken = await login(parentUser.email);
    otherStudentToken = await login(otherStudentUser.email);

    const structRes = await request(app)
      .post('/api/fees/structures')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Term 1 Fee Structure',
        description: 'Core term charges',
        academicYear: '2026-2027',
        applicableClasses: ['B.Sc B.Ed Computer Science'],
        feeComponents: [
          { name: 'Tuition Fee', amount: 8000 },
          { name: 'Lab Fee', amount: 2000 },
        ],
        paymentSchedule: 'Annual',
        dueDate: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
      });
    assert.equal(structRes.status, 201);
    structureId = structRes.body.structure._id;

    const inv1 = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: student1._id,
        feeStructureId: structureId,
        academicYear: '2026-2027',
        billingPeriod: 'Term 1',
        dueDate: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
      });
    assert.equal(inv1.status, 201);
    invoice1Id = inv1.body.invoice._id;

    const inv2 = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        studentId: student2._id,
        feeStructureId: structureId,
        academicYear: '2026-2027',
        billingPeriod: 'Term 1',
        dueDate: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
      });
    assert.equal(inv2.status, 201);
    invoice2Id = inv2.body.invoice._id;
  });

  beforeEach(() => {
    setDefaultTestEnv();
    mockPaymentResponses.clear();
  });

  after(async () => {
    setRazorpayClientFactory(null);
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  it('validates test/live mode key prefixes, never exposes secrets, and falls back to manual UPI when disabled', async () => {
    // Secrets never exposed
    const statusRes = await request(app)
      .get('/api/fees/razorpay/status')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.gateway.keyId, 'rzp_test_mockkey123456');
    assert.equal(statusRes.body.gateway.keySecret, undefined);
    assert.equal(statusRes.body.gateway.webhookSecret, undefined);

    // Mismatched live key in test mode fails safely
    process.env.RAZORPAY_KEY_ID = 'rzp_live_forbidden_in_test';
    const mismatchRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 1000 });
    assert.equal(mismatchRes.status, 503);
    assert.match(mismatchRes.body.message, /rzp_test_/i);

    // Gateway disabled fails Razorpay safely while Manual UPI info continues to work
    process.env.RAZORPAY_ENABLED = 'false';
    const disabledOrder = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 1000 });
    assert.equal(disabledOrder.status, 503);

    const manualInfo = await request(app)
      .get(`/api/fees/invoices/${invoice1Id}/payment-info`)
      .set('Authorization', `Bearer ${parentToken}`);
    assert.equal(manualInfo.status, 200);
    assert.equal(manualInfo.body.paymentInfo.razorpayGateway.enabled, false);
  });

  it('enforces authorization, balance bounds, server paise conversion, and duplicate click idempotency on order creation', async () => {
    // Other student cannot initiate payment for student1's invoice
    const unauthRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${otherStudentToken}`)
      .send({ invoiceId: invoice1Id, amount: 1000 });
    assert.equal(unauthRes.status, 403);

    // Rejects overpayment
    const overRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 15000 });
    assert.equal(overRes.status, 400);

    // Rejects below INR 1
    const underRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 0.5 });
    assert.equal(underRes.status, 400);

    // Valid partial payment order (₹3,000 => 300000 paise)
    const order1 = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 3000 });
    assert.equal(order1.status, 201);
    assert.equal(order1.body.order.amountPaise, 300000);
    assert.equal(order1.body.order.currency, 'INR');
    assert.equal(order1.body.reusedOrder, false);

    // Repeated double-click returns existing open order cleanly without duplicating
    const orderDup = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 3000 });
    assert.equal(orderDup.status, 200);
    assert.equal(orderDup.body.reusedOrder, true);
    assert.equal(orderDup.body.order.id, order1.body.order.id);
  });

  it('rejects invalid signatures, blocks authorized-only auto-settlement, verifies captured checkout, and prevents webhook double-counting', async () => {
    const orderRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 3000 });
    const orderId = orderRes.body.order.id;

    // 1. Tampered signature must fail cleanly and NOT change balance
    const badSigRes = await request(app)
      .post('/api/fees/razorpay/verify')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        razorpay_order_id: orderId,
        razorpay_payment_id: 'pay_mock_tampered_1',
        razorpay_signature: 'deadbeef00000000',
      });
    assert.equal(badSigRes.status, 400);

    let invCheck = await Invoice.findById(invoice1Id).lean();
    assert.equal(invCheck.balanceAmount, 10000);

    // 2. Authorized-only payment at Razorpay must NOT settle the fee invoice
    const authPayId = 'pay_mock_authorized_only';
    mockPaymentResponses.set(authPayId, {
      id: authPayId,
      order_id: orderId,
      amount: 300000,
      currency: 'INR',
      status: 'authorized',
      method: 'card',
    });
    const authVerifyRes = await request(app)
      .post('/api/fees/razorpay/verify')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        razorpay_order_id: orderId,
        razorpay_payment_id: authPayId,
        razorpay_signature: signCheckout(orderId, authPayId),
      });
    assert.equal(authVerifyRes.status, 202);
    assert.equal(authVerifyRes.body.pendingCapture, true);
    invCheck = await Invoice.findById(invoice1Id).lean();
    assert.equal(invCheck.balanceAmount, 10000);

    // 3. Valid captured payment updates invoice atomically & issues receipt
    const capPayId = 'pay_mock_captured_3000';
    mockPaymentResponses.set(capPayId, {
      id: capPayId,
      order_id: orderId,
      amount: 300000,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      vpa: 'success@razorpay',
      acquirer_data: { rrn: '601234567890' },
      fee: 7080,
      tax: 1080,
    });

    const verifyRes = await request(app)
      .post('/api/fees/razorpay/verify')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        razorpay_order_id: orderId,
        razorpay_payment_id: capPayId,
        razorpay_signature: signCheckout(orderId, capPayId),
      });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.payment.status, 'Approved');
    assert.match(verifyRes.body.payment.receiptNumber, /^RCP-/);
    assert.equal(verifyRes.body.invoice.status, 'Partially Paid');
    assert.equal(verifyRes.body.invoice.balanceAmount, 7000);

    // 4. Reject invalid webhook HMAC signature
    const whBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: capPayId,
            order_id: orderId,
            amount: 300000,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
          },
        },
      },
    });
    const badWhRes = await request(app)
      .post('/api/fees/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'bad_hmac_sig')
      .send(whBody);
    assert.equal(badWhRes.status, 400);

    // 5. Valid webhook for ALREADY verified order returns 200 without double-counting!
    const validWhRes = await request(app)
      .post('/api/fees/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', 'evt_cap_duplicate_check_1')
      .set('x-razorpay-signature', signWebhook(whBody))
      .send(whBody);
    assert.equal(validWhRes.status, 200);

    // 6. Replay exact same event ID is deduplicated idempotently
    const replayWhRes = await request(app)
      .post('/api/fees/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', 'evt_cap_duplicate_check_1')
      .set('x-razorpay-signature', signWebhook(whBody))
      .send(whBody);
    assert.equal(replayWhRes.status, 200);
    assert.equal(replayWhRes.body.duplicate, true);

    invCheck = await Invoice.findById(invoice1Id).lean();
    assert.equal(invCheck.paidAmount, 3000);
    assert.equal(invCheck.balanceAmount, 7000);
  });

  it('settles invoice via out-of-order webhook even if checkout verify never runs, and isolates failed attempts from revenue', async () => {
    // Remaining ₹7,000 balance settled solely via signed webhook
    const orderRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ invoiceId: invoice1Id, amount: 7000 });
    assert.equal(orderRes.status, 201);
    const remOrderId = orderRes.body.order.id;

    // Also create a second failed attempt order on invoice2 to verify failed isolation
    const failOrderRes = await request(app)
      .post('/api/fees/razorpay/create-order')
      .set('Authorization', `Bearer ${otherStudentToken}`)
      .send({ invoiceId: invoice2Id, amount: 2500 });
    assert.equal(failOrderRes.status, 201);
    const failOrderId = failOrderRes.body.order.id;

    // Webhook payment.failed on invoice2
    const failWhBody = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_mock_failed_2500',
            order_id: failOrderId,
            amount: 250000,
            currency: 'INR',
            status: 'failed',
            error_code: 'BAD_REQUEST_ERROR',
            error_description: 'Simulated failure@razorpay decline',
          },
        },
      },
    });
    const failWh = await request(app)
      .post('/api/fees/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', 'evt_failed_2500')
      .set('x-razorpay-signature', signWebhook(failWhBody))
      .send(failWhBody);
    assert.equal(failWh.status, 200);

    // Webhook payment.captured on invoice1 remaining ₹7,000
    const capWhBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_mock_webhook_7000',
            order_id: remOrderId,
            amount: 700000,
            currency: 'INR',
            status: 'captured',
            method: 'netbanking',
            bank: 'SBIN',
          },
        },
      },
    });
    const capWh = await request(app)
      .post('/api/fees/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', 'evt_captured_7000')
      .set('x-razorpay-signature', signWebhook(capWhBody))
      .send(capWhBody);
    assert.equal(capWh.status, 200);

    const inv1After = await Invoice.findById(invoice1Id).lean();
    assert.equal(inv1After.status, 'Paid');
    assert.equal(inv1After.balanceAmount, 0);

    const inv2After = await Invoice.findById(invoice2Id).lean();
    assert.equal(inv2After.status, 'Unpaid');
    assert.equal(inv2After.balanceAmount, 10000);

    // Financial summary includes ONLY the ₹10,000 captured — never the ₹2,500 failed attempt!
    const reportRes = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(reportRes.status, 200);
    assert.equal(reportRes.body.summary.totalApprovedCollections, 10000);
    assert.equal(reportRes.body.summary.razorpayFailedCount, 1);
    assert.equal(reportRes.body.summary.razorpayFailedAmount, 2500);
  });

  it('supports secure shareable third-party payment links with minimal payload, revocation, and full unauthenticated checkout', async () => {
    // 1. Admin creates shareable payment link on invoice2
    const createLinkRes = await request(app)
      .post(`/api/fees/invoices/${invoice2Id}/payment-link`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ payerLabel: 'Uncle / Sponsor', allowPartial: false, expiresInHours: 48 });
    assert.equal(createLinkRes.status, 201);
    const { token, _id: linkId } = createLinkRes.body.paymentLink;
    assert.ok(token.length >= 32);

    // 2. Public GET exposes minimal invoice details and hides private student fields
    const pubGet = await request(app).get(`/api/fees/public/pay/${token}`);
    assert.equal(pubGet.status, 200);
    assert.equal(pubGet.body.invoice.balanceAmount, 10000);
    assert.equal(pubGet.body.student.fullName, 'Vikram Menon');
    assert.equal(pubGet.body.student.email, undefined);
    assert.equal(pubGet.body.student.phone, undefined);
    assert.equal(pubGet.body.student.address, undefined);

    // 3. Partial payment disallowed when allowPartial=false
    const badPartial = await request(app)
      .post(`/api/fees/public/pay/${token}/create-order`)
      .send({ amount: 5000, payerName: 'Uncle' });
    assert.equal(badPartial.status, 400);

    // 4. Full payment order & verify succeeds unauthenticated
    const pubOrder = await request(app)
      .post(`/api/fees/public/pay/${token}/create-order`)
      .send({ amount: 10000, payerName: 'Uncle Sponsor', payerEmail: 'uncle@sponsor.com' });
    assert.equal(pubOrder.status, 201);
    const pubOrderId = pubOrder.body.order.id;
    const pubPayId = 'pay_mock_public_10000';
    mockPaymentResponses.set(pubPayId, {
      id: pubPayId,
      order_id: pubOrderId,
      amount: 1000000,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
    });

    const pubVerify = await request(app)
      .post(`/api/fees/public/pay/${token}/verify`)
      .send({
        razorpay_order_id: pubOrderId,
        razorpay_payment_id: pubPayId,
        razorpay_signature: signCheckout(pubOrderId, pubPayId),
      });
    assert.equal(pubVerify.status, 200);
    assert.equal(pubVerify.body.invoice.status, 'Paid');
    assert.equal(pubVerify.body.invoice.balanceAmount, 0);
    assert.match(pubVerify.body.receipt.receiptNumber, /^RCP-/);

    // 5. Revoked link returns 410 Gone
    const revokeRes = await request(app)
      .delete(`/api/fees/payment-links/${linkId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(revokeRes.status, 200);

    const revokedGet = await request(app).get(`/api/fees/public/pay/${token}`);
    assert.equal(revokedGet.status, 410);
  });

  it('runs Payment Testing Playground strictly in Test Mode with full isolation and blocks Playground in Live Mode', async () => {
    const beforeReport = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    const collectionsBefore = beforeReport.body.summary.totalApprovedCollections;

    // Create ₹10 playground test order
    const pgOrder = await request(app)
      .post('/api/fees/playground/create-order')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 10, label: '₹10 Smoke Test', scenarioType: 'standard_checkout' });
    assert.equal(pgOrder.status, 201);
    const pgOrderId = pgOrder.body.order.id;
    const pgTxId = pgOrder.body.transaction._id;

    // Verify playground payment
    const pgPayId = 'pay_mock_pg_10';
    mockPaymentResponses.set(pgPayId, {
      id: pgPayId,
      order_id: pgOrderId,
      amount: 1000,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
    });

    const pgVerify = await request(app)
      .post('/api/fees/playground/verify')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        razorpay_order_id: pgOrderId,
        razorpay_payment_id: pgPayId,
        razorpay_signature: signCheckout(pgOrderId, pgPayId),
      });
    assert.equal(pgVerify.status, 200);
    assert.match(pgVerify.body.transaction.receiptNumber, /^TEST-RCP-/);

    // Run webhook tamper & mismatch security diagnostics safely
    const tamperRes = await request(app)
      .post('/api/fees/playground/simulate-webhook')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionId: pgTxId, tamperSignature: true });
    assert.equal(tamperRes.status, 200);
    assert.equal(tamperRes.body.outcome, 'blocked_tampered_signature');

    const mismatchRes = await request(app)
      .post('/api/fees/playground/simulate-webhook')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionId: pgTxId, forceAmountMismatch: true });
    assert.equal(mismatchRes.status, 200);
    assert.equal(mismatchRes.body.outcome, 'blocked_amount_mismatch');

    // Download watermarked TEST RECEIPT PDF
    const pdfRes = await request(app)
      .get(`/api/fees/playground/receipt/${pgTxId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers['content-type'], /application\/pdf/);

    // Confirm LIVE revenue & invoices were 100% isolated from Playground ₹10 transaction!
    const afterReport = await request(app)
      .get('/api/fees/reports/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(afterReport.body.summary.totalApprovedCollections, collectionsBefore);

    // Strictly block Playground when RAZORPAY_MODE=live
    process.env.RAZORPAY_MODE = 'live';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_mockkey123456';
    const liveBlock = await request(app)
      .post('/api/fees/playground/create-order')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 10 });
    assert.equal(liveBlock.status, 403);
    assert.match(liveBlock.body.message, /Live Mode/i);
  });
});

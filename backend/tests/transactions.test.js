const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_replset_12345';
process.env.NODE_ENV = 'test';

const app = require('../server');
const User = require('../models/User');
const Student = require('../models/Student');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Counter = require('../models/Counter');
const FeeAuditLog = require('../models/FeeAuditLog');
const Notification = require('../models/Notification');

describe('MongoDB Replica Set Transaction Safety Tests', () => {
  let replSet;
  let adminToken;
  let studentToken;
  let invoiceId;

  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(replSet.getUri());

    await Promise.all([
      User.createCollection(),
      Student.createCollection(),
      FeeStructure.createCollection(),
      Invoice.createCollection(),
      Payment.createCollection(),
      Counter.createCollection(),
      FeeAuditLog.createCollection(),
      Notification.createCollection(),
    ]);

    await Promise.all([
      User.syncIndexes(),
      Student.syncIndexes(),
      FeeStructure.syncIndexes(),
      Invoice.syncIndexes(),
      Payment.syncIndexes(),
    ]);

    const student = await Student.create({
      studentId: 'SMS-2026-2001',
      fullName: 'ReplSet Student',
      email: 'repl@student.edu',
      phone: '+91 9876500001',
      age: 20,
      gender: 'Female',
      address: 'Port Blair',
      course: 'B.Sc B.Ed Computer Science',
      enrollmentDate: new Date('2025-08-01'),
      status: 'Active',
    });

    await User.create([
      { name: 'Admin', email: 'admin-rs@test.com', password: 'password123', role: 'admin' },
      { name: 'Student', email: 'stud-rs@test.com', password: 'password123', role: 'student', linkedStudentIds: [student._id] },
    ]);

    adminToken = (await request(app).post('/api/auth/login').send({ email: 'admin-rs@test.com', password: 'password123' })).body.token;
    studentToken = (await request(app).post('/api/auth/login').send({ email: 'stud-rs@test.com', password: 'password123' })).body.token;

    const stRes = await request(app)
      .post('/api/fees/structures')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Tx Fee',
        academicYear: '2026-2027',
        applicableClasses: ['B.Sc B.Ed Computer Science'],
        feeComponents: [{ name: 'Tuition', amount: 5000 }],
      });
    assert.equal(stRes.status, 201);

    const invRes = await request(app)
      .post('/api/fees/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ studentId: student._id, feeStructureId: stRes.body.structure._id });
    assert.equal(invRes.status, 201);
    invoiceId = invRes.body.invoice._id;
  });

  after(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  it('Executes concurrent payment approvals safely inside MongoDB Replica Set transactions', async () => {
    const p1 = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .field('invoiceId', String(invoiceId))
      .field('amount', '5000')
      .field('transactionReference', 'UTRRS00000001')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(p1.status, 201);

    const p2 = await request(app)
      .post('/api/fees/payments/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .field('invoiceId', String(invoiceId))
      .field('amount', '5000')
      .field('transactionReference', 'UTRRS00000002')
      .field('paymentDate', new Date().toISOString().split('T')[0]);
    assert.equal(p2.status, 201);

    const [a1, a2] = await Promise.all([
      request(app).patch(`/api/fees/payments/${p1.body.payment._id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
      request(app).patch(`/api/fees/payments/${p2.body.payment._id}/approve`).set('Authorization', `Bearer ${adminToken}`).send({}),
    ]);

    assert.deepEqual([a1.status, a2.status].sort(), [200, 409]);

    const inv = await Invoice.findById(invoiceId).lean();
    assert.equal(inv.paidAmount, 5000);
    assert.equal(inv.balanceAmount, 0);
    assert.equal(inv.status, 'Paid');
  });
});

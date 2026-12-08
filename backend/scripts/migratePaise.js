/**
 * Non-destructive, idempotent backfill script to populate integer-paise fields
 * on historical FeeStructure, Invoice, and Payment documents in MongoDB Atlas.
 * Existing Rupee fields are preserved without mutation.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const { toPaise, getInvoicePaiseSnapshot, getPaymentPaise, getPaymentRefundedPaise } = require('../utils/money');

async function migrate() {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is required to run paise backfill');
  }
  await mongoose.connect(process.env.MONGO_URI);

  let updatedStructures = 0;
  for await (const st of FeeStructure.find({ totalAmountPaise: { $exists: false } })) {
    st.totalAmountPaise = toPaise(st.totalAmount);
    st.feeComponents = (st.feeComponents || []).map((c) => ({
      name: c.name,
      amount: c.amount,
      amountPaise: Number.isInteger(c.amountPaise) ? c.amountPaise : toPaise(c.amount),
    }));
    await st.save();
    updatedStructures += 1;
  }

  let updatedInvoices = 0;
  for await (const inv of Invoice.find({ totalAmountPaise: { $exists: false } })) {
    const snap = getInvoicePaiseSnapshot(inv);
    inv.totalAmountPaise = snap.totalAmountPaise;
    inv.discountAmountPaise = snap.discountAmountPaise;
    inv.lateFeeAmountPaise = snap.lateFeeAmountPaise;
    inv.paidAmountPaise = snap.paidAmountPaise;
    inv.refundedAmountPaise = snap.refundedAmountPaise;
    inv.balanceAmountPaise = snap.balanceAmountPaise;
    await inv.save();
    updatedInvoices += 1;
  }

  let updatedPayments = 0;
  for await (const pay of Payment.find({ amountPaise: { $exists: false } })) {
    pay.amountPaise = getPaymentPaise(pay);
    pay.refundedAmountPaise = getPaymentRefundedPaise(pay);
    await pay.save();
    updatedPayments += 1;
  }

  console.log(
    `Backfill complete: ${updatedStructures} FeeStructure(s), ${updatedInvoices} Invoice(s), ${updatedPayments} Payment(s) updated.`
  );
  await mongoose.disconnect();
}

if (require.main === module) {
  migrate().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}

module.exports = { migrate };

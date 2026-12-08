/**
 * Integer-paise monetary precision helpers for INR.
 * All financial arithmetic happens in integer paise (1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point rounding drift.
 */

function toPaise(amount) {
  if (amount === null || amount === undefined || amount === '') return 0;
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) {
      throw new Error('Monetary amount must be a finite number');
    }
    return Math.round((amount + Number.EPSILON) * 100);
  }
  const str = String(amount).trim().replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    throw new Error(`Invalid monetary format: ${amount}`);
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 3);
  let paise = parseInt(wholePart, 10) * 100 + parseInt(paddedFrac.slice(0, 2), 10);
  if (parseInt(paddedFrac[2] || '0', 10) >= 5) {
    paise += 1;
  }
  return negative ? -paise : paise;
}

function paiseToRupees(paise) {
  const safe = Math.round(Number(paise || 0));
  return Number((safe / 100).toFixed(2));
}

function sumPaise(items, selector) {
  return (items || []).reduce((acc, item) => {
    const val = typeof selector === 'function' ? selector(item) : item;
    return acc + Math.round(Number(val || 0));
  }, 0);
}

function calculatePercentagePaise(basePaise, percentage) {
  const base = Math.round(Number(basePaise || 0));
  const pct = Number(percentage || 0);
  if (!Number.isFinite(pct) || pct < 0) {
    throw new Error('Percentage must be a non-negative number');
  }
  return Math.round((base * pct) / 100);
}

/**
 * Backward-compatible getters for documents created before *Paise fields existed.
 */
function getInvoicePaiseSnapshot(inv) {
  const totalAmountPaise = Number.isInteger(inv.totalAmountPaise)
    ? inv.totalAmountPaise
    : toPaise(inv.totalAmount || 0);
  const discountAmountPaise = Number.isInteger(inv.discountAmountPaise)
    ? inv.discountAmountPaise
    : toPaise(inv.discountAmount || 0);
  const lateFeeAmountPaise = Number.isInteger(inv.lateFeeAmountPaise)
    ? inv.lateFeeAmountPaise
    : toPaise(inv.lateFeeAmount || 0);
  const paidAmountPaise = Number.isInteger(inv.paidAmountPaise)
    ? inv.paidAmountPaise
    : toPaise(inv.paidAmount || 0);
  const refundedAmountPaise = Number.isInteger(inv.refundedAmountPaise)
    ? inv.refundedAmountPaise
    : toPaise(inv.refundedAmount || 0);

  const netPayablePaise = Math.max(0, totalAmountPaise - discountAmountPaise + lateFeeAmountPaise);
  const netPaidPaise = Math.max(0, paidAmountPaise - refundedAmountPaise);
  const balanceAmountPaise = Math.max(0, netPayablePaise - netPaidPaise);

  return {
    totalAmountPaise,
    discountAmountPaise,
    lateFeeAmountPaise,
    paidAmountPaise,
    refundedAmountPaise,
    netPayablePaise,
    netPaidPaise,
    balanceAmountPaise,
  };
}

function getPaymentPaise(payment) {
  if (Number.isInteger(payment.amountPaise)) return payment.amountPaise;
  return toPaise(payment.amount || 0);
}

function getPaymentRefundedPaise(payment) {
  if (Number.isInteger(payment.refundedAmountPaise)) return payment.refundedAmountPaise;
  return toPaise(payment.refundedAmount || 0);
}

module.exports = {
  toPaise,
  paiseToRupees,
  sumPaise,
  calculatePercentagePaise,
  getInvoicePaiseSnapshot,
  getPaymentPaise,
  getPaymentRefundedPaise,
};

const QRCode = require('qrcode');

/**
 * Builds standard NPCI UPI deep link URI:
 * upi://pay?pa=PAYEE_VPA&pn=PAYEE_NAME&am=AMOUNT&cu=INR&tn=INVOICE_REFERENCE
 */
function buildUpiPaymentUri({ upiId, payeeName, amount, reference }) {
  const cleanVpa = String(upiId || '').trim();
  const cleanName = String(payeeName || '').trim();
  const numericAmount = Number(amount);

  if (!cleanVpa || !cleanName || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    return null;
  }

  const params = [
    `pa=${encodeURIComponent(cleanVpa)}`,
    `pn=${encodeURIComponent(cleanName)}`,
    `am=${numericAmount.toFixed(2)}`,
    'cu=INR',
    `tn=${encodeURIComponent(String(reference || 'FEE').slice(0, 50))}`,
  ];

  return `upi://pay?${params.join('&')}`;
}

async function generateUpiQrDataUrl(upiUri) {
  if (!upiUri) return null;
  return QRCode.toDataURL(upiUri, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  });
}

module.exports = {
  buildUpiPaymentUri,
  generateUpiQrDataUrl,
};

const PDFDocument = require('pdfkit');

function formatInr(amount) {
  const num = Number(amount || 0);
  return `INR ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(dateVal) {
  if (!dateVal) return 'N/A';
  return new Date(dateVal).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

/**
 * Streams a deterministic, single-page PDF fee receipt for an approved payment.
 * Expects populated student, invoice, verifier, and school fee settings.
 */
function streamReceiptPdf(
  res,
  { payment, invoice, student, settings, verifier, previouslyPaidAmount = null, isTestReceipt = false }
) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  const testModeReceipt = Boolean(isTestReceipt || payment?.isTest);

  const safeFilename = `${payment.receiptNumber || payment.paymentReference || 'receipt'}.pdf`.replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  res.setHeader('Cache-Control', 'no-store');

  doc.pipe(res);

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const startX = doc.page.margins.left;

  // Header Banner
  doc
    .roundedRect(startX, 40, pageWidth, 86, 8)
    .fill(testModeReceipt ? '#7C2D12' : '#4C1D95');

  // Monogram Crest / School Brand Mark
  doc.roundedRect(startX + 16, 56, 46, 46, 8).fill(testModeReceipt ? '#B45309' : '#6D28D9');
  const monogram = String(settings?.schoolName || 'SMS')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'SM';
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(monogram, startX + 16, 71, { width: 46, align: 'center' });

  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(17)
    .text(settings?.schoolName || 'Student Management System', startX + 74, 56, {
      width: pageWidth - 234,
    });

  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#DDD6FE')
    .text(
      [settings?.schoolAddress, settings?.schoolPhone, settings?.schoolEmail]
        .filter(Boolean)
        .join('  |  ') || 'Official Fee Payment Receipt',
      startX + 74,
      82,
      { width: pageWidth - 234 }
    );

  // Badge on top-right
  doc
    .roundedRect(startX + pageWidth - 150, 56, 130, 48, 6)
    .fill('#FFFFFF');
  doc
    .fillColor(testModeReceipt ? '#9A3412' : '#4C1D95')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(testModeReceipt ? 'TEST RECEIPT' : 'FEE RECEIPT', startX + pageWidth - 142, 65, { width: 114, align: 'center' });
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor(testModeReceipt ? '#DC2626' : '#059669')
    .text(testModeReceipt ? 'SANDBOX ONLY' : 'APPROVED', startX + pageWidth - 142, 81, { width: 114, align: 'center' });

  let y = 144;

  // Receipt Meta Strip
  doc
    .roundedRect(startX, y, pageWidth, 54, 6)
    .fillAndStroke('#F8FAFC', '#E2E8F0');

  const colW = pageWidth / 4;
  const metaItems = [
    ['Receipt Number', payment.receiptNumber],
    ['Payment Ref', payment.paymentReference],
    ['Payment Date', formatDate(payment.paymentDate)],
    ['Approved Date', formatDate(payment.verificationDate)],
  ];

  metaItems.forEach(([label, val], idx) => {
    const x = startX + idx * colW + 12;
    doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(label.toUpperCase(), x, y + 11, { width: colW - 18 });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(val || 'N/A', x, y + 26, { width: colW - 18 });
  });

  y += 72;

  // Two-column Student & Payment Details
  const boxWidth = (pageWidth - 14) / 2;

  // Left: Student Details
  doc.roundedRect(startX, y, boxWidth, 126, 6).fillAndStroke('#FFFFFF', '#E2E8F0');
  doc.fillColor('#4C1D95').font('Helvetica-Bold').fontSize(10).text('STUDENT INFORMATION', startX + 14, y + 12);
  doc.moveTo(startX + 14, y + 29).lineTo(startX + boxWidth - 14, y + 29).stroke('#E2E8F0');

  const classLabel = [
    student?.course,
    student?.year ? `Year ${student.year}` : '',
    student?.section ? `Sec ${student.section}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const studentRows = [
    ['Student Name', student?.fullName || 'N/A'],
    ['Admission No.', student?.studentId || 'N/A'],
    ['Class / Section', classLabel || 'N/A'],
    ['Academic Year', invoice?.academicYear || 'N/A'],
  ];

  studentRows.forEach(([label, val], idx) => {
    const rowY = y + 39 + idx * 20;
    doc.fillColor('#64748B').font('Helvetica').fontSize(9).text(label, startX + 14, rowY, { width: 92 });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(val, startX + 108, rowY, { width: boxWidth - 122 });
  });

  // Right: UPI Payment Details
  const rightX = startX + boxWidth + 14;
  doc.roundedRect(rightX, y, boxWidth, 126, 6).fillAndStroke('#FFFFFF', '#E2E8F0');
  doc.fillColor('#4C1D95').font('Helvetica-Bold').fontSize(10).text('PAYMENT TRANSACTION', rightX + 14, y + 12);
  doc.moveTo(rightX + 14, y + 29).lineTo(rightX + boxWidth - 14, y + 29).stroke('#E2E8F0');

  const isRazorpay = payment.paymentSource === 'razorpay' || Boolean(payment.gatewayPaymentId || payment.gatewayOrderId);
  const paymentRows = isRazorpay
    ? [
        ['Invoice Number', invoice?.invoiceNumber || 'TEST-SCENARIO'],
        [
          'Payment Mode',
          `Razorpay (${String(payment.gatewayMethod || payment.paymentMethod || 'Online').toUpperCase()})`,
        ],
        ['Gateway Pay ID', payment.gatewayPaymentId || payment.transactionReference || 'N/A'],
        ['Gateway Order ID', payment.gatewayOrderId || 'N/A'],
      ]
    : [
        ['Invoice Number', invoice?.invoiceNumber || 'N/A'],
        ['Payment Method', payment.paymentMethod || 'UPI'],
        ['UPI Ref (UTR)', payment.transactionReference || 'N/A'],
        ['Payment Status', payment.status || 'Approved'],
      ];

  paymentRows.forEach(([label, val], idx) => {
    const rowY = y + 39 + idx * 20;
    doc.fillColor('#64748B').font('Helvetica').fontSize(9).text(label, rightX + 14, rowY, { width: 96 });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(val, rightX + 112, rowY, { width: boxWidth - 126 });
  });

  y += 144;

  // Fee Components Table
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text(`Fee Breakdown — ${invoice?.title || 'Tuition & Fees'}`, startX, y);
  y += 18;

  // Table header
  doc.rect(startX, y, pageWidth, 24).fill('#F1F5F9');
  doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9);
  doc.text('FEE COMPONENT', startX + 12, y + 7, { width: pageWidth - 160 });
  doc.text('AMOUNT', startX + pageWidth - 140, y + 7, { width: 126, align: 'right' });
  y += 24;

  const components = Array.isArray(invoice?.feeComponents) ? invoice.feeComponents : [];
  components.forEach((comp, idx) => {
    if (idx % 2 === 1) {
      doc.rect(startX, y, pageWidth, 22).fill('#FAFAFA');
    }
    doc.fillColor('#1E293B').font('Helvetica').fontSize(9.5).text(comp.name, startX + 12, y + 6, { width: pageWidth - 160 });
    doc.fillColor('#1E293B').font('Helvetica').fontSize(9.5).text(formatInr(comp.amount), startX + pageWidth - 140, y + 6, { width: 126, align: 'right' });
    y += 22;
  });

  doc.moveTo(startX, y).lineTo(startX + pageWidth, y).stroke('#CBD5E1');
  y += 12;

  // Totals Summary Box
  const summaryRows = [
    ['Invoice Gross Total', formatInr(invoice?.totalAmount)],
  ];
  if (Number(invoice?.discountAmount || 0) > 0) {
    summaryRows.push(['Discounts / Concessions', `- ${formatInr(invoice.discountAmount)}`]);
  }
  if (Number(invoice?.lateFeeAmount || 0) > 0) {
    summaryRows.push(['Late Fee Charges', `+ ${formatInr(invoice.lateFeeAmount)}`]);
  }
  const computedPrevPaid =
    previouslyPaidAmount !== null
      ? Number(previouslyPaidAmount)
      : Math.max(0, Number(invoice?.paidAmount || 0) - Number(payment.amount || 0));
  if (computedPrevPaid > 0) {
    summaryRows.push(['Previously Paid (Prior Receipts)', formatInr(computedPrevPaid)]);
  }
  summaryRows.push(['Amount Received in This Receipt', formatInr(payment.amount), true]);
  summaryRows.push(['Total Approved Paid to Date', formatInr(invoice?.paidAmount)]);
  if (Number(payment.refundedAmount || 0) > 0) {
    summaryRows.push(['Refunded Against This Receipt', formatInr(payment.refundedAmount)]);
  }
  summaryRows.push(['Remaining Invoice Balance', formatInr(invoice?.balanceAmount)]);

  summaryRows.forEach(([label, val, highlight]) => {
    if (highlight) {
      doc.roundedRect(startX + pageWidth - 310, y - 3, 310, 22, 4).fill('#ECFDF5');
      doc.fillColor('#065F46').font('Helvetica-Bold').fontSize(10);
    } else {
      doc.fillColor('#475569').font('Helvetica').fontSize(9.5);
    }
    doc.text(label, startX + pageWidth - 300, y + 2, { width: 180 });
    doc.font('Helvetica-Bold').text(val, startX + pageWidth - 120, y + 2, { width: 108, align: 'right' });
    y += 22;
  });

  // Footer & Signature Area
  const footerY = Math.max(y + 38, doc.page.height - 150);
  doc.moveTo(startX, footerY).lineTo(startX + pageWidth, footerY).stroke('#E2E8F0');

  doc
    .fillColor(testModeReceipt ? '#991B1B' : '#64748B')
    .font(testModeReceipt ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(8.5)
    .text(
      testModeReceipt
        ? 'SIMULATED RECEIPT — TEST MODE ONLY (RAZORPAY SANDBOX). NOT VALID FOR ACTUAL SCHOOL FEE SETTLEMENT.'
        : isRazorpay
          ? `Verified electronically via Razorpay Gateway (Order: ${payment.gatewayOrderId || 'N/A'} | Payment: ${payment.gatewayPaymentId || 'N/A'})`
          : `Verified by: ${verifier?.name || 'Authorized Administrator'} (${verifier?.email || 'Accounts Office'})`,
      startX,
      footerY + 14,
      { width: pageWidth - 180 }
    )
    .fillColor('#64748B')
    .font('Helvetica')
    .text(
      testModeReceipt
        ? 'Note: Generated from the Admin Payment Testing Playground. Live student balances and financial reports are completely unaffected.'
        : isRazorpay
          ? 'Note: Captured online via Razorpay Checkout / Webhook signature verification. Bank settlement occurs per Razorpay T+1/T+2 schedule.'
          : 'Note: This receipt is generated only after manual verification of the UPI credit in the institution bank account.',
      startX,
      footerY + 29,
      { width: pageWidth - 180 }
    );

  // Diagonal Watermark for Test Mode Receipts
  if (testModeReceipt) {
    doc.save();
    doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
    doc
      .fillOpacity(0.14)
      .fillColor('#DC2626')
      .font('Helvetica-Bold')
      .fontSize(42)
      .text('TEST RECEIPT - SANDBOX', 40, doc.page.height / 2 - 20, {
        width: doc.page.width - 80,
        align: 'center',
      });
    doc.restore();
  }

  // Signature block
  const sigX = startX + pageWidth - 170;
  doc.moveTo(sigX, footerY + 46).lineTo(sigX + 165, footerY + 46).stroke('#94A3B8');
  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text('Authorized School Representative', sigX, footerY + 52, { width: 165, align: 'center' });

  doc.end();
}

module.exports = { streamReceiptPdf };

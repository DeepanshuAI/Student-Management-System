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
 * Streams a printable single-page Fee Invoice PDF with branding, fee breakdown,
 * discounts/concessions, late fees, amount already paid, balance, and UPI instructions.
 */
function streamInvoicePdf(res, { invoice, student, settings }) {
  const doc = new PDFDocument({ size: 'A4', margin: 45 });
  const safeFilename = `${invoice.invoiceNumber || 'invoice'}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '_');

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
  res.setHeader('Cache-Control', 'no-store');

  doc.pipe(res);

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const startX = doc.page.margins.left;

  // Header Banner
  doc.roundedRect(startX, 40, pageWidth, 84, 8).fill('#312E81');

  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(17)
    .text(settings?.schoolName || 'Student Management System', startX + 18, 55, {
      width: pageWidth - 175,
    });

  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#C7D2FE')
    .text(
      [settings?.schoolAddress, settings?.schoolPhone, settings?.schoolEmail]
        .filter(Boolean)
        .join('  |  ') || 'Fee Demand & Payment Invoice',
      startX + 18,
      80,
      { width: pageWidth - 175 }
    );

  // Invoice Badge
  doc.roundedRect(startX + pageWidth - 145, 54, 128, 50, 6).fill('#FFFFFF');
  doc
    .fillColor('#312E81')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('FEE INVOICE', startX + pageWidth - 139, 64, { width: 116, align: 'center' });
  const statusColor =
    invoice.status === 'Paid'
      ? '#059669'
      : invoice.status === 'Overdue'
        ? '#DC2626'
        : '#4F46E5';
  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor(statusColor)
    .text(String(invoice.status || 'Unpaid').toUpperCase(), startX + pageWidth - 139, 81, {
      width: 116,
      align: 'center',
    });

  let y = 140;

  // Meta Strip
  doc.roundedRect(startX, y, pageWidth, 52, 6).fillAndStroke('#F8FAFC', '#E2E8F0');
  const colW = pageWidth / 4;
  const meta = [
    ['Invoice Number', invoice.invoiceNumber],
    ['Academic Year', invoice.academicYear],
    ['Billing Period', invoice.billingPeriod],
    ['Due Date', formatDate(invoice.dueDate)],
  ];
  meta.forEach(([label, val], i) => {
    const x = startX + i * colW + 12;
    doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(label.toUpperCase(), x, y + 10, { width: colW - 18 });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(val || 'N/A', x, y + 25, { width: colW - 18 });
  });

  y += 68;

  // Student Information Box
  doc.roundedRect(startX, y, pageWidth, 76, 6).fillAndStroke('#FFFFFF', '#E2E8F0');
  doc.fillColor('#312E81').font('Helvetica-Bold').fontSize(10).text('BILLED TO', startX + 14, y + 10);
  const classLabel = [
    student?.course,
    student?.year ? `Year ${student.year}` : '',
    student?.section ? `Sec ${student.section}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(student?.fullName || 'N/A', startX + 14, y + 28);
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(9)
    .text(`Admission No: ${student?.studentId || 'N/A'}   |   Class: ${classLabel || 'N/A'}`, startX + 14, y + 46);

  y += 92;

  // Fee Breakdown Table
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text(invoice.title || 'Fee Particulars', startX, y);
  y += 18;

  doc.rect(startX, y, pageWidth, 24).fill('#F1F5F9');
  doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9);
  doc.text('FEE COMPONENT', startX + 12, y + 7, { width: pageWidth - 160 });
  doc.text('AMOUNT', startX + pageWidth - 140, y + 7, { width: 126, align: 'right' });
  y += 24;

  (invoice.feeComponents || []).forEach((comp, idx) => {
    if (idx % 2 === 1) doc.rect(startX, y, pageWidth, 22).fill('#FAFAFA');
    doc.fillColor('#1E293B').font('Helvetica').fontSize(9.5).text(comp.name, startX + 12, y + 6, { width: pageWidth - 160 });
    doc.text(formatInr(comp.amount), startX + pageWidth - 140, y + 6, { width: 126, align: 'right' });
    y += 22;
  });

  doc.moveTo(startX, y).lineTo(startX + pageWidth, y).stroke('#CBD5E1');
  y += 12;

  const totalGross = Number(invoice.totalAmount || 0);
  const discount = Number(invoice.discountAmount || 0);
  const lateFee = Number(invoice.lateFeeAmount || 0);
  const netPayable = Math.max(0, totalGross - discount + lateFee);
  const netPaid = Math.max(0, Number(invoice.paidAmount || 0) - Number(invoice.refundedAmount || 0));

  const summaryRows = [['Gross Fee Total', formatInr(totalGross)]];
  if (discount > 0) summaryRows.push(['Discounts / Concessions', `- ${formatInr(discount)}`]);
  if (lateFee > 0) summaryRows.push(['Late Fee Charges', `+ ${formatInr(lateFee)}`]);
  summaryRows.push(['Total Payable', formatInr(netPayable)]);
  summaryRows.push(['Amount Already Paid (Approved)', formatInr(netPaid)]);
  if (Number(invoice.refundedAmount || 0) > 0) {
    summaryRows.push(['Completed Refunds', formatInr(invoice.refundedAmount)]);
  }
  summaryRows.push(['Outstanding Balance Due', formatInr(invoice.balanceAmount), true]);

  summaryRows.forEach(([label, val, highlight]) => {
    if (highlight) {
      doc.roundedRect(startX + pageWidth - 310, y - 3, 310, 24, 4).fill('#EEF2FF');
      doc.fillColor('#312E81').font('Helvetica-Bold').fontSize(10);
    } else {
      doc.fillColor('#475569').font('Helvetica').fontSize(9.5);
    }
    doc.text(label, startX + pageWidth - 300, y + 3, { width: 180 });
    doc.font('Helvetica-Bold').text(val, startX + pageWidth - 120, y + 3, { width: 108, align: 'right' });
    y += 23;
  });

  // Payment Instructions Box
  y += 18;
  doc.roundedRect(startX, y, pageWidth, 108, 6).fillAndStroke('#F8FAFC', '#E2E8F0');
  doc.fillColor('#312E81').font('Helvetica-Bold').fontSize(9.5).text('UPI PAYMENT INSTRUCTIONS', startX + 14, y + 12);

  const upiLine = settings?.upiId
    ? `UPI ID (VPA): ${settings.upiId}   |   Payee: ${settings.payeeName || settings.schoolName}`
    : 'Check the student fee portal for configured UPI QR code and payment ID.';
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(upiLine, startX + 14, y + 30, { width: pageWidth - 28 });

  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(8.5)
    .text(
      settings?.paymentInstructions ||
        'Pay via UPI and submit your 12-digit UTR number in the student/parent portal. Payments require manual administrator verification.',
      startX + 14,
      y + 48,
      { width: pageWidth - 28, height: 52 }
    );

  doc.end();
}

module.exports = { streamInvoicePdf };

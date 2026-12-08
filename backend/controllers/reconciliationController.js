const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const BankStatement = require('../models/BankStatement');
const BankTransaction = require('../models/BankTransaction');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const Student = require('../models/Student');
const Counter = require('../models/Counter');
const { toPaise, paiseToRupees, getPaymentPaise, getInvoicePaiseSnapshot } = require('../utils/money');
const { runWithTransaction } = require('../utils/transactionHelper');
const {
  httpError,
  getVerifiedActor,
  createAuditLog,
  notifyStudentPortalUsers,
  sanitizeCsvCell,
  approvePaymentCore,
} = require('../utils/feeHelpers');

const uploadCsvMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const name = (file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    const okExt = name.endsWith('.csv') || name.endsWith('.txt');
    const okMime = ['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel', ''].includes(mime);
    if (!okExt && !okMime) {
      return cb(httpError(400, 'Only CSV bank statement files are supported in this version'));
    }
    cb(null, true);
  },
});

/**
 * RFC-4180 compliant CSV parser handling BOM, CRLF/LF, and quoted commas/quotes.
 */
function parseCsvText(rawText) {
  const clean = String(rawText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentVal += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentVal.trim());
      currentVal = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentVal.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentVal = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentVal.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += ch;
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((c) => c !== '')) rows.push(currentRow);
  }

  if (rows.length < 2) {
    throw httpError(400, 'CSV file must contain a header row and at least one transaction row');
  }

  const headers = rows[0].map((h, idx) => h || `Column_${idx + 1}`);
  const dataRows = rows.slice(1).map((cols, idx) => {
    const obj = { __rowNumber: idx + 2 };
    headers.forEach((h, i) => {
      obj[h] = cols[i] !== undefined ? cols[i] : '';
    });
    return obj;
  });

  return { headers, dataRows };
}

function autoDetectMapping(headers) {
  const findCol = (patterns) =>
    headers.find((h) => patterns.some((rx) => rx.test(h.toLowerCase()))) || '';

  return {
    dateCol: findCol([/txn.*date/, /trans.*date/, /value.*date/, /^date$/, /date/]),
    utrCol: findCol([/utr/, /ref.*no/, /reference/, /chq/, /rrn/, /tran.*id/]),
    narrationCol: findCol([/narration/, /description/, /particular/, /remark/, /details/]),
    creditCol: findCol([/^credit/, /cr.*amt/, /deposit/, /credit/]),
    debitCol: findCol([/^debit/, /dr.*amt/, /withdraw/, /debit/]),
    amountCol: findCol([/^amount/, /txn.*amt/, /amount/]),
    directionCol: findCol([/type/, /dr.*cr/, /direction/, /cr\/dr/]),
  };
}

function parseFlexibleDate(val) {
  const str = String(val || '').trim();
  if (!str) return null;
  // Handle DD/MM/YYYY or DD-MM-YYYY common in Indian bank CSVs
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1;
    let year = parseInt(dmy[3], 10);
    if (year < 100) year += 2000;
    const d = new Date(Date.UTC(year, month, day));
    if (!Number.isNaN(d.getTime())) return d;
  }
  const iso = new Date(str);
  return Number.isNaN(iso.getTime()) ? null : iso;
}

function parseMonetaryCell(val) {
  const raw = String(val || '')
    .replace(/[₹,\s]/g, '')
    .replace(/^(INR|RS\.?)/i, '')
    .trim();
  if (!raw || raw === '-' || raw === '--') return 0;
  return Math.abs(toPaise(raw));
}

function extractUtrFromText(utrCell, narrationCell) {
  const direct = String(utrCell || '').trim().toUpperCase();
  if (/^[A-Z0-9_-]{8,35}$/.test(direct)) return direct;

  const text = `${direct} ${String(narrationCell || '').toUpperCase()}`;
  const upiSlash = text.match(/(?:UPI|IMPS|NEFT|RTGS)[/\-\s]+(?:CR|DR)?[/\-\s]*([A-Z0-9]{10,22})/);
  if (upiSlash) return upiSlash[1];

  const rrn = text.match(/\b(\d{12})\b/);
  if (rrn) return rrn[1];

  const token = text.match(/\b([A-Z0-9]{10,22})\b/);
  return token ? token[1] : '';
}

function extractDirectionAndAmount(row, mapping) {
  let direction = null;
  let amountPaise = 0;

  if (mapping.creditCol || mapping.debitCol) {
    const creditP = mapping.creditCol ? parseMonetaryCell(row[mapping.creditCol]) : 0;
    const debitP = mapping.debitCol ? parseMonetaryCell(row[mapping.debitCol]) : 0;
    if (creditP > 0 && debitP === 0) {
      direction = 'CREDIT';
      amountPaise = creditP;
    } else if (debitP > 0 && creditP === 0) {
      direction = 'DEBIT';
      amountPaise = debitP;
    } else if (creditP > 0 && debitP > 0) {
      return { invalidClassification: true, direction: 'CREDIT', amountPaise: creditP };
    }
  }

  if (amountPaise === 0 && mapping.amountCol) {
    const rawAmtStr = String(row[mapping.amountCol] || '').trim();
    const isNeg = rawAmtStr.startsWith('-');
    amountPaise = parseMonetaryCell(rawAmtStr);
    const dirCell = mapping.directionCol ? String(row[mapping.directionCol] || '').toUpperCase().trim() : '';
    if (/^(CR|CREDIT|C)$/.test(dirCell) || dirCell.includes('CREDIT')) {
      direction = 'CREDIT';
    } else if (/^(DR|DEBIT|D)$/.test(dirCell) || dirCell.includes('DEBIT') || isNeg) {
      direction = 'DEBIT';
    } else if (amountPaise > 0) {
      direction = 'CREDIT';
    }
  }

  return { invalidClassification: false, direction, amountPaise };
}

exports.uploadCsvMiddleware = uploadCsvMemory.single('statement');

exports.previewBankCsv = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      throw httpError(400, 'Please upload a CSV bank statement file');
    }
    const text = req.file.buffer.toString('utf8');
    if (/\0/.test(text)) {
      throw httpError(400, 'Invalid CSV file: binary content detected');
    }
    const { headers, dataRows } = parseCsvText(text);
    const suggestedMapping = autoDetectMapping(headers);
    res.json({
      success: true,
      fileName: req.file.originalname,
      headers,
      suggestedMapping,
      totalRows: dataRows.length,
      previewRows: dataRows.slice(0, 5),
    });
  } catch (err) {
    next(err);
  }
};

exports.importBankStatement = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    if (!req.file || !req.file.buffer) {
      throw httpError(400, 'Please upload a CSV bank statement file');
    }

    const fileHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const duplicateStatement = await BankStatement.findOne({ fileHash }).lean();
    if (duplicateStatement) {
      throw httpError(
        409,
        `This exact bank statement ("${duplicateStatement.fileName}") was already imported on ${new Date(duplicateStatement.createdAt).toLocaleDateString('en-IN')}.`
      );
    }

    const rawText = req.file.buffer.toString('utf8');
    if (/\0/.test(rawText)) {
      throw httpError(400, 'Invalid CSV file: binary content detected');
    }

    const { headers, dataRows } = parseCsvText(rawText);
    const autoMap = autoDetectMapping(headers);
    let mapping = autoMap;
    if (req.body.columnMapping) {
      const parsedMap =
        typeof req.body.columnMapping === 'string'
          ? JSON.parse(req.body.columnMapping)
          : req.body.columnMapping;
      mapping = { ...autoMap, ...parsedMap };
    }

    if (!mapping.dateCol || (!mapping.amountCol && !mapping.creditCol)) {
      throw httpError(400, 'Column mapping requires at least Date and Amount (or Credit) columns');
    }

    const bankName = String(req.body.bankName || '').trim();
    const accountLabel = String(req.body.accountLabel || '').trim();

    const statement = await BankStatement.create({
      fileName: req.file.originalname,
      fileHash,
      bankName,
      accountLabel,
      columnMapping: mapping,
      totalRows: dataRows.length,
      uploadedBy: actor._id,
    });

    const allPayments = await Payment.find({
      status: { $in: ['Pending Verification', 'Needs Clarification', 'Approved'] },
    })
      .select('_id paymentReference transactionReference amount amountPaise paymentDate status studentId invoiceId')
      .lean();

    const paymentsByUtr = {};
    allPayments.forEach((p) => {
      if (!paymentsByUtr[p.transactionReference]) paymentsByUtr[p.transactionReference] = [];
      paymentsByUtr[p.transactionReference].push(p);
    });

    // Track UTRs appearing multiple times within this statement for duplicate credit detection
    const utrCountInFile = {};
    const parsedCandidates = [];

    for (const row of dataRows) {
      const txDate = parseFlexibleDate(row[mapping.dateCol]);
      if (!txDate) continue;

      const { invalidClassification, direction, amountPaise } = extractDirectionAndAmount(row, mapping);
      if (!direction || amountPaise <= 0) continue;

      const narration = mapping.narrationCol ? String(row[mapping.narrationCol] || '').slice(0, 300) : '';
      const utr = extractUtrFromText(mapping.utrCol ? row[mapping.utrCol] : '', narration);

      if (direction === 'CREDIT' && utr) {
        utrCountInFile[utr] = (utrCountInFile[utr] || 0) + 1;
      }

      const fpSource = `${txDate.toISOString().split('T')[0]}|${direction}|${amountPaise}|${utr || narration.toLowerCase()}`;
      const transactionFingerprint = crypto.createHash('sha256').update(fpSource).digest('hex');

      parsedCandidates.push({
        rowNumber: row.__rowNumber,
        transactionFingerprint,
        transactionDate: txDate,
        utr,
        narration,
        direction,
        amountPaise,
        invalidClassification,
      });
    }

    const existingFingerprints = new Set(
      (
        await BankTransaction.find({
          transactionFingerprint: { $in: parsedCandidates.map((c) => c.transactionFingerprint) },
        })
          .select('transactionFingerprint')
          .lean()
      ).map((d) => d.transactionFingerprint)
    );

    const docsToInsert = [];
    let skippedDuplicateRows = 0;
    let creditRowsCount = 0;
    let totalCreditAmountPaise = 0;

    for (const c of parsedCandidates) {
      if (existingFingerprints.has(c.transactionFingerprint)) {
        skippedDuplicateRows += 1;
        continue;
      }
      existingFingerprints.add(c.transactionFingerprint);

      let reconciliationStatus = 'Unmatched Bank Credit';
      let discrepancyType = 'NONE';
      let discrepancyDetails = '';
      let matchedPaymentId = null;
      let suggestedPaymentIds = [];

      if (c.invalidClassification) {
        reconciliationStatus = 'Discrepancy';
        discrepancyType = 'INVALID_CLASSIFICATION';
        discrepancyDetails = 'Both Credit and Debit columns contain values on this row.';
      } else if (c.direction === 'DEBIT') {
        const matchingUtrPayments = c.utr ? paymentsByUtr[c.utr] || [] : [];
        if (matchingUtrPayments.length > 0) {
          reconciliationStatus = 'Discrepancy';
          discrepancyType = 'INVALID_CLASSIFICATION';
          discrepancyDetails = `UTR ${c.utr} matched an application payment, but bank row is classified as DEBIT.`;
          matchedPaymentId = matchingUtrPayments[0]._id;
        } else {
          reconciliationStatus = 'Ignored Debit';
        }
      } else {
        // CREDIT transaction
        creditRowsCount += 1;
        totalCreditAmountPaise += c.amountPaise;

        const utrMatches = c.utr ? paymentsByUtr[c.utr] || [] : [];
        if (c.utr && utrCountInFile[c.utr] > 1) {
          reconciliationStatus = 'Discrepancy';
          discrepancyType = 'DUPLICATE_CREDIT';
          discrepancyDetails = `UTR ${c.utr} appears ${utrCountInFile[c.utr]} times in statement credits.`;
          if (utrMatches[0]) matchedPaymentId = utrMatches[0]._id;
        } else if (utrMatches.length > 1) {
          reconciliationStatus = 'Discrepancy';
          discrepancyType = 'DUPLICATE_UTR';
          discrepancyDetails = `Multiple application payments match UTR ${c.utr}.`;
          matchedPaymentId = utrMatches[0]._id;
        } else if (utrMatches.length === 1) {
          const matchedPay = utrMatches[0];
          const payPaise = getPaymentPaise(matchedPay);
          matchedPaymentId = matchedPay._id;
          if (payPaise !== c.amountPaise) {
            reconciliationStatus = 'Discrepancy';
            discrepancyType = 'AMOUNT_MISMATCH';
            discrepancyDetails = `Bank credited INR ${paiseToRupees(c.amountPaise).toFixed(2)}, but submission ${matchedPay.paymentReference} states INR ${paiseToRupees(payPaise).toFixed(2)}.`;
          } else {
            reconciliationStatus = 'Matched';
          }
        } else {
          // Approximate suggestions ONLY (amount + ±3 days) — NEVER auto-approved
          const txTime = c.transactionDate.getTime();
          const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
          suggestedPaymentIds = allPayments
            .filter((p) => {
              const pPaise = getPaymentPaise(p);
              const diff = Math.abs(new Date(p.paymentDate).getTime() - txTime);
              return pPaise === c.amountPaise && diff <= threeDaysMs;
            })
            .slice(0, 5)
            .map((p) => p._id);
        }
      }

      docsToInsert.push({
        statementId: statement._id,
        rowNumber: c.rowNumber,
        transactionFingerprint: c.transactionFingerprint,
        transactionDate: c.transactionDate,
        utr: c.utr,
        narration: c.narration,
        direction: c.direction,
        amount: paiseToRupees(c.amountPaise),
        amountPaise: c.amountPaise,
        reconciliationStatus,
        discrepancyType,
        discrepancyDetails,
        matchedPaymentId,
        suggestedPaymentIds,
      });
    }

    if (docsToInsert.length === 0) {
      await statement.deleteOne();
      throw httpError(
        409,
        skippedDuplicateRows > 0
          ? 'All transactions in this CSV were already imported previously. No duplicate rows were added.'
          : 'No valid transaction rows found in this CSV.'
      );
    }

    const insertedTxs = await BankTransaction.insertMany(docsToInsert);

    // Tag matched payments with reconciliationStatus (without changing Payment.status!)
    for (const tx of insertedTxs) {
      if (tx.matchedPaymentId && ['Matched', 'Discrepancy'].includes(tx.reconciliationStatus)) {
        await Payment.findByIdAndUpdate(tx.matchedPaymentId, {
          $set: {
            reconciliationStatus: tx.reconciliationStatus === 'Matched' ? 'Matched' : 'Discrepancy',
            reconciledBankTxId: tx._id,
          },
        });
      }
    }

    statement.creditRowsCount = creditRowsCount;
    statement.skippedDuplicateRows = skippedDuplicateRows;
    statement.totalCreditAmountPaise = totalCreditAmountPaise;
    statement.totalCreditAmount = paiseToRupees(totalCreditAmountPaise);
    await statement.save();

    await createAuditLog({
      actor,
      action: 'BANK_STATEMENT_IMPORTED',
      entityType: 'BankStatement',
      entityId: statement._id,
      details: {
        fileName: statement.fileName,
        importedRows: insertedTxs.length,
        skippedDuplicateRows,
        creditRowsCount,
        totalCreditAmount: statement.totalCreditAmount,
      },
      req,
    });

    res.status(201).json({
      success: true,
      message: `Imported ${insertedTxs.length} bank transaction(s) (${skippedDuplicateRows} already-imported duplicate row(s) skipped).`,
      statement,
      importedCount: insertedTxs.length,
      skippedDuplicateRows,
    });
  } catch (err) {
    if (err.code === 11000) {
      return next(httpError(409, 'Duplicate bank statement or transaction detected'));
    }
    next(err);
  }
};

exports.getReconciliationDashboard = async (req, res, next) => {
  try {
    const { statementId } = req.query;
    const txFilter = {};
    if (statementId && statementId !== 'all') {
      txFilter.statementId = statementId;
    }

    const [statements, bankTxs, appPayments] = await Promise.all([
      BankStatement.find().populate('uploadedBy', 'name email').sort({ createdAt: -1 }).limit(30).lean(),
      BankTransaction.find({ ...txFilter, direction: { $in: ['CREDIT', 'DEBIT'] } })
        .populate({
          path: 'matchedPaymentId',
          populate: [
            { path: 'studentId', select: 'studentId fullName course year section' },
            { path: 'invoiceId', select: 'invoiceNumber title balanceAmount status' },
          ],
        })
        .populate({
          path: 'suggestedPaymentIds',
          populate: [
            { path: 'studentId', select: 'studentId fullName course' },
            { path: 'invoiceId', select: 'invoiceNumber balanceAmount' },
          ],
        })
        .populate('linkedStudentId', 'studentId fullName course')
        .populate('linkedInvoiceId', 'invoiceNumber title balanceAmount status')
        .sort({ transactionDate: -1, rowNumber: 1 })
        .lean(),
      Payment.find({
        status: { $in: ['Pending Verification', 'Needs Clarification', 'Approved'] },
      })
        .populate('studentId', 'studentId fullName course year section')
        .populate('invoiceId', 'invoiceNumber title balanceAmount status')
        .sort({ paymentDate: -1 })
        .lean(),
    ]);

    const creditTxs = bankTxs.filter((t) => t.direction === 'CREDIT');
    const matchedTransactions = creditTxs.filter((t) => ['Matched', 'Manually Linked'].includes(t.reconciliationStatus));
    const unmatchedBankCredits = creditTxs.filter((t) => t.reconciliationStatus === 'Unmatched Bank Credit');
    const discrepancies = bankTxs.filter((t) => t.reconciliationStatus === 'Discrepancy');

    const matchedPaymentIds = new Set(
      bankTxs.filter((t) => t.matchedPaymentId).map((t) => String(t.matchedPaymentId._id || t.matchedPaymentId))
    );
    const bankUtrSet = new Set(creditTxs.map((t) => t.utr).filter(Boolean));

    const unmatchedApplicationPayments = appPayments.filter(
      (p) => !matchedPaymentIds.has(String(p._id)) && !bankUtrSet.has(p.transactionReference)
    );

    const totalBankCreditsPaise = creditTxs.reduce((s, t) => s + t.amountPaise, 0);
    const matchedPaise = matchedTransactions.reduce((s, t) => s + t.amountPaise, 0);
    const unmatchedBankPaise = unmatchedBankCredits.reduce((s, t) => s + t.amountPaise, 0);
    const unmatchedAppPaise = unmatchedApplicationPayments.reduce((s, p) => s + getPaymentPaise(p), 0);
    const discrepancyPaise = discrepancies.reduce((s, t) => s + t.amountPaise, 0);

    const resolvedDiscrepancies = discrepancies.filter((d) => d.discrepancyResolved).length;
    const totalActionable = creditTxs.length;
    const reconciledCount = matchedTransactions.length + resolvedDiscrepancies;
    const completionPct = totalActionable > 0 ? Math.round((reconciledCount / totalActionable) * 100) : 0;

    res.json({
      success: true,
      statements,
      summary: {
        totalBankCreditsCount: creditTxs.length,
        totalBankCreditsAmount: paiseToRupees(totalBankCreditsPaise),
        matchedCount: matchedTransactions.length,
        matchedAmount: paiseToRupees(matchedPaise),
        unmatchedBankCreditsCount: unmatchedBankCredits.length,
        unmatchedBankCreditsAmount: paiseToRupees(unmatchedBankPaise),
        unmatchedApplicationPaymentsCount: unmatchedApplicationPayments.length,
        unmatchedApplicationPaymentsAmount: paiseToRupees(unmatchedAppPaise),
        discrepanciesCount: discrepancies.length,
        discrepanciesAmount: paiseToRupees(discrepancyPaise),
        completionPercentage: completionPct,
      },
      matchedTransactions,
      unmatchedBankCredits,
      unmatchedApplicationPayments,
      discrepancies,
    });
  } catch (err) {
    next(err);
  }
};

exports.confirmMatchedTransaction = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { txId } = req.params;
    const verificationNotes = String(req.body.verificationNotes || 'Confirmed via Bank Reconciliation').trim();

    const bankTx = await BankTransaction.findById(txId);
    if (!bankTx) throw httpError(404, 'Bank transaction not found');
    if (bankTx.direction !== 'CREDIT') throw httpError(400, 'Only credit transactions can confirm payments');
    if (!bankTx.matchedPaymentId) throw httpError(400, 'No matched application payment linked to this bank row');

    const { result } = await runWithTransaction(async (session) => {
      const approval = await approvePaymentCore({
        paymentId: bankTx.matchedPaymentId,
        actor,
        verificationNotes,
        req,
        session,
      });

      bankTx.reconciliationStatus = 'Matched';
      bankTx.reconciledBy = actor._id;
      bankTx.reconciledAt = new Date();
      bankTx.linkedStudentId = approval.payment.studentId;
      bankTx.linkedInvoiceId = approval.invoice._id;
      await bankTx.save({ session: session || undefined });

      await Payment.findByIdAndUpdate(
        approval.payment._id,
        { $set: { reconciliationStatus: 'Matched', reconciledBankTxId: bankTx._id } },
        { session: session || undefined }
      );

      await createAuditLog({
        actor,
        action: 'RECONCILIATION_MATCH_CONFIRMED',
        entityType: 'BankTransaction',
        entityId: bankTx._id,
        details: {
          utr: bankTx.utr,
          amount: bankTx.amount,
          paymentReference: approval.payment.paymentReference,
          receiptNumber: approval.payment.receiptNumber,
        },
        req,
        session,
      });

      return approval;
    });

    res.json({
      success: true,
      message: `Bank credit matched and payment ${result.payment.paymentReference} approved (Receipt: ${result.payment.receiptNumber})`,
      payment: result.payment,
      invoice: result.invoice,
    });
  } catch (err) {
    next(err);
  }
};

exports.linkUnmatchedCreditToInvoice = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { txId } = req.params;
    const { studentId, invoiceId, notes = '' } = req.body;

    if (!studentId || !invoiceId) {
      throw httpError(400, 'Student and Invoice are required to link a bank credit');
    }

    const { result } = await runWithTransaction(async (session) => {
      const claimedTx = await BankTransaction.findOneAndUpdate(
        {
          _id: txId,
          direction: 'CREDIT',
          reconciliationStatus: { $in: ['Unmatched Bank Credit', 'Discrepancy'] },
          matchedPaymentId: null,
        },
        {
          $set: {
            reconciliationStatus: 'Manually Linked',
            linkedStudentId: studentId,
            linkedInvoiceId: invoiceId,
            reconciledBy: actor._id,
            reconciledAt: new Date(),
            resolutionNotes: String(notes || '').trim(),
            discrepancyResolved: true,
          },
        },
        { new: true, session: session || undefined }
      );

      if (!claimedTx) {
        const existing = await BankTransaction.findById(txId).session(session || null).lean();
        if (!existing) throw httpError(404, 'Bank transaction not found');
        throw httpError(409, 'This bank transaction has already been reconciled or linked.');
      }

      const [student, invoice] = await Promise.all([
        Student.findById(studentId).session(session || null).lean(),
        Invoice.findById(invoiceId).session(session || null),
      ]);

      if (!student) throw httpError(404, 'Student not found');
      if (!invoice || String(invoice.studentId) !== String(student._id)) {
        throw httpError(400, 'Selected invoice does not belong to the selected student');
      }

      const invSnap = getInvoicePaiseSnapshot(invoice);
      if (!['Unpaid', 'Partially Paid', 'Overdue'].includes(invoice.status) || invSnap.balanceAmountPaise <= 0) {
        throw httpError(400, `Invoice ${invoice.invoiceNumber} is ${invoice.status} and cannot receive credit`);
      }

      if (claimedTx.amountPaise > invSnap.balanceAmountPaise) {
        if (!session) {
          await BankTransaction.findByIdAndUpdate(claimedTx._id, {
            $set: { reconciliationStatus: 'Unmatched Bank Credit', discrepancyResolved: false },
            $unset: { linkedStudentId: '', linkedInvoiceId: '', reconciledBy: '', reconciledAt: '' },
          });
        }
        throw httpError(
          400,
          `Bank credit (INR ${claimedTx.amount.toFixed(2)}) exceeds invoice outstanding balance (INR ${paiseToRupees(invSnap.balanceAmountPaise).toFixed(2)})`
        );
      }

      const yr = new Date().getFullYear();
      const [paySeq, recSeq] = await Promise.all([
        Counter.getNextSequence(`payment-${yr}`, session),
        Counter.getNextSequence(`receipt-${yr}`, session),
      ]);
      const paymentReference = `PAY-${yr}-${String(paySeq).padStart(5, '0')}`;
      const receiptNumber = `RCP-${yr}-${String(recSeq).padStart(5, '0')}`;
      const resolvedUtr = claimedTx.utr || `BANKTX-${claimedTx._id.toString().slice(-10).toUpperCase()}`;
      const now = new Date();

      const newPayment = new Payment({
        paymentReference,
        receiptNumber,
        studentId: student._id,
        invoiceId: invoice._id,
        amount: claimedTx.amount,
        amountPaise: claimedTx.amountPaise,
        paymentMethod: 'UPI',
        transactionReference: resolvedUtr,
        paymentDate: claimedTx.transactionDate,
        remarks: String(notes || `Linked from bank statement row #${claimedTx.rowNumber}`).trim(),
        status: 'Approved',
        submittedBy: actor._id,
        verifiedBy: actor._id,
        verificationDate: now,
        verificationNotes: 'Confirmed & manually linked from imported bank credit',
        reconciliationStatus: 'Manually Linked',
        reconciledBankTxId: claimedTx._id,
        submissionHistory: [
          {
            version: 1,
            action: 'RECONCILED_MANUAL_LINK',
            amount: claimedTx.amount,
            amountPaise: claimedTx.amountPaise,
            transactionReference: resolvedUtr,
            paymentDate: claimedTx.transactionDate,
            note: 'Confirmed and linked by administrator from bank statement',
            actorId: actor._id,
            actorRole: actor.role,
            timestamp: now,
          },
        ],
      });

      await newPayment.save({ session: session || undefined });

      claimedTx.matchedPaymentId = newPayment._id;
      await claimedTx.save({ session: session || undefined });

      const newPaidPaise = invSnap.paidAmountPaise + claimedTx.amountPaise;
      const newNetCollectedPaise = Math.max(0, newPaidPaise - invSnap.refundedAmountPaise);
      const newBalancePaise = Math.max(0, invSnap.netPayablePaise - newNetCollectedPaise);

      invoice.totalAmountPaise = invSnap.totalAmountPaise;
      invoice.discountAmountPaise = invSnap.discountAmountPaise;
      invoice.lateFeeAmountPaise = invSnap.lateFeeAmountPaise;
      invoice.refundedAmountPaise = invSnap.refundedAmountPaise;
      invoice.paidAmountPaise = newPaidPaise;
      invoice.paidAmount = paiseToRupees(newPaidPaise);
      invoice.balanceAmountPaise = newBalancePaise;
      invoice.balanceAmount = paiseToRupees(newBalancePaise);
      invoice.status = newBalancePaise <= 0 ? 'Paid' : 'Partially Paid';
      await invoice.save({ session: session || undefined });

      await createAuditLog({
        actor,
        action: 'RECONCILIATION_MANUAL_LINK',
        entityType: 'BankTransaction',
        entityId: claimedTx._id,
        details: {
          utr: resolvedUtr,
          amount: claimedTx.amount,
          studentId: student.studentId,
          invoiceNumber: invoice.invoiceNumber,
          paymentReference,
          receiptNumber,
        },
        req,
        session,
      });

      await notifyStudentPortalUsers({
        studentId: student._id,
        type: 'payment_approved',
        title: `Bank Payment Recorded — ${receiptNumber}`,
        message: `A verified bank credit of INR ${claimedTx.amount.toFixed(2)} (Ref: ${resolvedUtr}) was linked to ${invoice.invoiceNumber}. Receipt ${receiptNumber} is available.`,
        invoiceId: invoice._id,
        paymentId: newPayment._id,
        session,
      });

      return { bankTx: claimedTx, payment: newPayment, invoice };
    });

    res.status(201).json({
      success: true,
      message: `Bank credit linked to ${result.invoice.invoiceNumber} and receipt ${result.payment.receiptNumber} generated.`,
      ...result,
    });
  } catch (err) {
    if (err.code === 11000) {
      return next(httpError(409, 'UTR already exists on an active/approved payment submission'));
    }
    next(err);
  }
};

exports.resolveDiscrepancy = async (req, res, next) => {
  try {
    const actor = await getVerifiedActor(req);
    const { txId } = req.params;
    const resolutionNotes = String(req.body.resolutionNotes || '').trim();
    if (!resolutionNotes || resolutionNotes.length < 3) {
      throw httpError(400, 'Please enter discrepancy resolution notes');
    }

    const tx = await BankTransaction.findByIdAndUpdate(
      txId,
      {
        $set: {
          discrepancyResolved: true,
          resolutionNotes,
          reconciledBy: actor._id,
          reconciledAt: new Date(),
        },
      },
      { new: true }
    );
    if (!tx) throw httpError(404, 'Bank transaction not found');

    await createAuditLog({
      actor,
      action: 'RECONCILIATION_DISCREPANCY_RESOLVED',
      entityType: 'BankTransaction',
      entityId: tx._id,
      details: { utr: tx.utr, discrepancyType: tx.discrepancyType, resolutionNotes },
      req,
    });

    res.json({ success: true, message: 'Discrepancy marked resolved', transaction: tx });
  } catch (err) {
    next(err);
  }
};

exports.exportReconciliationCsv = async (req, res, next) => {
  try {
    const { statementId } = req.query;
    const filter = statementId && statementId !== 'all' ? { statementId } : {};
    const txs = await BankTransaction.find(filter)
      .populate('matchedPaymentId', 'paymentReference receiptNumber status')
      .populate('linkedStudentId', 'studentId fullName')
      .populate('linkedInvoiceId', 'invoiceNumber')
      .sort({ transactionDate: -1, rowNumber: 1 })
      .lean();

    const headers = [
      'Row',
      'Date',
      'Direction',
      'Amount',
      'UTR',
      'Reconciliation Status',
      'Discrepancy Type',
      'Discrepancy Details',
      'Linked Payment Ref',
      'Linked Invoice',
      'Student',
      'Resolution Notes',
    ];

    const rows = txs.map((t) => [
      t.rowNumber,
      t.transactionDate ? new Date(t.transactionDate).toISOString().split('T')[0] : '',
      t.direction,
      t.amount,
      t.utr,
      t.reconciliationStatus,
      t.discrepancyType,
      t.discrepancyDetails,
      t.matchedPaymentId?.paymentReference || '',
      t.linkedInvoiceId?.invoiceNumber || '',
      t.linkedStudentId ? `${t.linkedStudentId.fullName} (${t.linkedStudentId.studentId})` : '',
      t.resolutionNotes,
    ]);

    const csv = [headers, ...rows].map((r) => r.map(sanitizeCsvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bank-reconciliation-report.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
};

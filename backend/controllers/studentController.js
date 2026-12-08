const Student = require('../models/Student');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const { paiseToRupees, getInvoicePaiseSnapshot } = require('../utils/money');
const {
  CLASS_LEVELS,
  ORDINAL_MAP,
  parseClassLevel,
  formatClassName,
  normalizeSchoolClassInput,
} = require('../utils/schoolConfig');
const {
  loadActorUser,
  getNormalizedTeacherClasses,
  hasTeacherScopeConfigured,
  isTeacherAssignedToClass,
  canActorReadStudent,
} = require('../utils/rbacHelpers');

const generateAdmissionNumber = async (isSchool = true) => {
  const year = new Date().getFullYear();
  const prefix = isSchool ? 'ADM' : 'SMS';
  const lastStudent = await Student.findOne({ studentId: new RegExp(`^${prefix}-${year}-`) })
    .sort({ studentId: -1 })
    .lean();
  if (!lastStudent) return `${prefix}-${year}-1001`;
  const lastIdNum = parseInt(String(lastStudent.studentId).split('-')[2], 10) || 1000;
  return `${prefix}-${year}-${lastIdNum + 1}`;
};

// GET /api/students
const getAllStudents = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const {
      search,
      course,
      className,
      classLevel,
      section,
      academicYear,
      status,
      year,
      sortBy = 'rollNumber',
      sortOrder = 'asc',
      page = 1,
      limit = 10,
    } = req.query;

    const query = {
      isDemo: Boolean(actor.isDemo) ? true : { $ne: true },
    };

    const requestedClass = classLevel || className || (course && course !== 'all' ? course : '');
    const parsedRequestedLevel = parseClassLevel(requestedClass);
    const resolvedClassFilter = parsedRequestedLevel
      ? ORDINAL_MAP[parsedRequestedLevel]
      : requestedClass && requestedClass !== 'all'
        ? String(requestedClass).trim()
        : '';

    // Teacher RBAC enforcement: restrict strictly to assigned classes when configured or in demo mode
    if (actor.role === 'teacher' && hasTeacherScopeConfigured(actor)) {
      const assigned = actor.assignedClasses || [];
      const assignedFormatted = assigned.map((c) => formatClassName(c));
      if (resolvedClassFilter) {
        if (!isTeacherAssignedToClass(actor, resolvedClassFilter, parsedRequestedLevel)) {
          return res.status(403).json({
            success: false,
            message: `Access denied. You are not assigned to Class ${resolvedClassFilter}.`,
          });
        }
        query.$or = query.$or || [];
        query.className = resolvedClassFilter;
      } else {
        query.className = { $in: assignedFormatted };
      }
    } else if (resolvedClassFilter) {
      if (parsedRequestedLevel) {
        query.$and = query.$and || [];
        query.$and.push({ $or: [{ classLevel: parsedRequestedLevel }, { className: resolvedClassFilter }, { course: resolvedClassFilter }] });
      } else {
        query.course = resolvedClassFilter;
      }
    }

    if (section && section !== 'all') {
      query.section = String(section).trim().toUpperCase();
    }

    if (academicYear && academicYear !== 'all') {
      query.academicYear = String(academicYear).trim();
    }

    if (status && status !== 'all') {
      query.status = String(status).trim();
    }

    if (year && year !== 'all') {
      const start = new Date(`${year}-01-01`);
      const end = new Date(`${year}-12-31T23:59:59.999Z`);
      query.enrollmentDate = { $gte: start, $lte: end };
    }

    if (search) {
      const searchRx = { $regex: String(search).trim(), $options: 'i' };
      const searchClause = {
        $or: [
          { fullName: searchRx },
          { admissionNumber: searchRx },
          { studentId: searchRx },
          { email: searchRx },
          { guardianName: searchRx },
        ],
      };
      query.$and = [...(query.$and || []), searchClause];
    }

    const allowedSortFields = new Set([
      'createdAt',
      'fullName',
      'studentId',
      'admissionNumber',
      'classLevel',
      'course',
      'rollNumber',
      'enrollmentDate',
    ]);
    const safeSortBy = allowedSortFields.has(sortBy) ? sortBy : 'rollNumber';
    const sortObj =
      safeSortBy === 'classLevel'
        ? { classLevel: sortOrder === 'desc' ? -1 : 1, section: 1, rollNumber: 1 }
        : { [safeSortBy]: sortOrder === 'desc' ? -1 : 1, createdAt: -1 };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(1000, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const [students, total] = await Promise.all([
      Student.find(query).sort(sortObj).skip(skip).limit(limitNum).lean(),
      Student.countDocuments(query),
    ]);

    res.json({
      students,
      total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
    });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Server error', error: err.message });
  }
};

// GET /api/students/stats
const getStats = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const todayStr = new Date().toISOString().split('T')[0];

    const demoMatch = Boolean(actor.isDemo) ? { isDemo: true } : { isDemo: { $ne: true } };
    const studentMatch = { ...demoMatch };

    if (actor.role === 'teacher' && hasTeacherScopeConfigured(actor)) {
      const assigned = (actor.assignedClasses || []).map((c) => formatClassName(c));
      studentMatch.className = { $in: assigned };
    }

    const [total, classAgg, yearAgg, recent, todayAttendance, totalTeachers] = await Promise.all([
      Student.countDocuments(studentMatch),
      Student.aggregate([
        { $match: studentMatch },
        {
          $group: {
            _id: { $ifNull: ['$className', '$course'] },
            classLevel: { $first: '$classLevel' },
            count: { $sum: 1 },
          },
        },
      ]),
      Student.aggregate([
        { $match: { ...studentMatch, enrollmentDate: { $exists: true, $ne: null } } },
        {
          $group: {
            _id: { $year: { $toDate: '$enrollmentDate' } },
            count: { $sum: 1 },
          },
        },
      ]),
      Student.find(studentMatch).sort({ createdAt: -1 }).limit(6).lean(),
      Attendance.find({
        date: todayStr,
        ...demoMatch,
        ...(actor.role === 'teacher' && hasTeacherScopeConfigured(actor)
          ? { className: { $in: (actor.assignedClasses || []).map((c) => formatClassName(c)) } }
          : {}),
      }).lean(),
      User.countDocuments({ role: 'teacher', status: { $ne: 'Inactive' }, ...demoMatch }),
    ]);

    const byCourse = {};
    const byClass = {};
    classAgg
      .sort((a, b) => (a.classLevel || 99) - (b.classLevel || 99))
      .forEach((c) => {
        if (c._id) {
          byCourse[c._id] = c.count;
          byClass[c._id] = c.count;
        }
      });

    // Ensure ordered Class 1st..10th list for UI charts
    const classDistribution = CLASS_LEVELS.map((lvl) => {
      const name = ORDINAL_MAP[lvl];
      return { classLevel: lvl, className: name, count: byClass[name] || 0 };
    }).filter((row) => row.count > 0 || actor.role === 'admin' || getNormalizedTeacherClasses(actor).includes(row.className.toLowerCase()));

    const byYear = {};
    yearAgg.forEach((y) => {
      if (y._id) byYear[y._id] = y.count;
    });

    let presentToday = 0;
    let markedToday = 0;
    todayAttendance.forEach((attendanceDoc) => {
      (attendanceDoc.records || []).forEach((r) => {
        markedToday += 1;
        if (r.status === 'Present') presentToday += 1;
      });
    });

    // Dynamic financial snapshot for Admin ONLY (never sent to teachers)
    let feeSummary = null;
    if (actor.role === 'admin') {
      const [invoices, pendingPaymentsCount] = await Promise.all([
        Invoice.find({ ...demoMatch, status: { $ne: 'Cancelled' } })
          .select('totalAmount discountAmount lateFeeAmount paidAmount refundedAmount balanceAmount totalAmountPaise discountAmountPaise lateFeeAmountPaise paidAmountPaise refundedAmountPaise balanceAmountPaise status')
          .lean(),
        Payment.countDocuments({ ...demoMatch, status: { $in: ['Pending Verification', 'Needs Clarification'] } }),
      ]);

      let unpaidInvoices = 0;
      let paidInvoices = 0;
      let partialInvoices = 0;
      let collectedPaise = 0;
      let outstandingPaise = 0;

      invoices.forEach((inv) => {
        const snap = getInvoicePaiseSnapshot(inv);
        collectedPaise += Math.max(0, snap.paidAmountPaise - snap.refundedAmountPaise);
        outstandingPaise += snap.balanceAmountPaise;
        if (inv.status === 'Paid' || snap.balanceAmountPaise === 0) paidInvoices += 1;
        else if (inv.status === 'Partially Paid') partialInvoices += 1;
        else unpaidInvoices += 1;
      });

      feeSummary = {
        totalInvoices: invoices.length,
        unpaidInvoices,
        partialInvoices,
        paidInvoices,
        pendingVerificationCount: pendingPaymentsCount,
        totalCollected: paiseToRupees(collectedPaise),
        totalOutstanding: paiseToRupees(outstandingPaise),
      };
    }

    res.json({
      total,
      totalTeachers,
      byCourse,
      byClass,
      classDistribution,
      byYear,
      recent,
      presentToday,
      markedToday,
      feeSummary,
    });
  } catch (err) {
    console.error('getStats error:', err.message);
    res.status(err.status || 500).json({ message: err.message || 'Server error', error: err.message });
  }
};

// GET /api/students/:id
const getStudentById = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const student = await Student.findById(req.params.id)
      .populate('classTeacherId', 'name email phone')
      .lean();
    if (!student) return res.status(404).json({ message: 'Student not found' });

    if (!canActorReadStudent(actor, student)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to view this student record.',
      });
    }

    res.json(student);
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid student ID format' });
    }
    res.status(err.status || 500).json({ message: err.message || 'Server error', error: err.message });
  }
};

// POST /api/students
const createStudent = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const normalized = normalizeSchoolClassInput(req.body);
    const studentId = req.body.admissionNumber || req.body.studentId || (await generateAdmissionNumber(Boolean(normalized.classLevel)));

    const payload = {
      ...req.body,
      studentId,
      admissionNumber: studentId,
      classLevel: normalized.classLevel,
      className: normalized.className,
      course: normalized.course || req.body.course,
      isDemo: Boolean(actor.isDemo),
    };

    const student = await Student.create(payload);
    res.status(201).json(student);
  } catch (err) {
    if (err.code === 11000) {
      const field = Object.keys(err.keyValue || {})[0] || 'identifier';
      return res.status(409).json({
        message: `A student with this ${field} already exists`,
      });
    }
    if (err.name === 'ValidationError') {
      const errors = Object.values(err.errors).map((e) => e.message);
      return res.status(400).json({ message: 'Validation failed', errors });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// POST /api/students/bulk
const bulkImportStudents = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const rows = Array.isArray(req.body.students) ? req.body.students : [];
    if (rows.length === 0) {
      return res.status(400).json({ message: 'Provide a non-empty students array to import' });
    }
    if (rows.length > 200) {
      return res.status(400).json({ message: 'Maximum 200 students can be imported in a single batch' });
    }

    const created = [];
    const skipped = [];

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      try {
        const normalized = normalizeSchoolClassInput(r);
        const admNo = r.admissionNumber || r.studentId || (await generateAdmissionNumber(Boolean(normalized.classLevel)));
        const doc = await Student.create({
          fullName: r.fullName,
          email: r.email,
          phone: r.phone,
          age: r.age,
          dateOfBirth: r.dateOfBirth ? new Date(r.dateOfBirth) : undefined,
          gender: r.gender || 'Male',
          address: r.address || 'School Campus Record',
          classLevel: normalized.classLevel,
          className: normalized.className,
          course: normalized.course || r.course,
          section: r.section || 'A',
          rollNumber: Number(r.rollNumber) || i + 1,
          academicYear: r.academicYear || '2026-2027',
          enrollmentDate: r.admissionDate || r.enrollmentDate || new Date(),
          guardianName: r.guardianName || '',
          guardianPhone: r.guardianPhone || '',
          guardianEmail: r.guardianEmail || '',
          studentId: admNo,
          admissionNumber: admNo,
          isDemo: Boolean(actor.isDemo),
        });
        created.push(doc);
      } catch (rowErr) {
        skipped.push({ row: i + 1, fullName: r.fullName, reason: rowErr.message });
      }
    }

    res.status(created.length > 0 ? 201 : 400).json({
      success: created.length > 0,
      message: `Imported ${created.length} student(s)${skipped.length ? `, skipped ${skipped.length}` : ''}.`,
      createdCount: created.length,
      skipped,
      students: created,
    });
  } catch (err) {
    res.status(500).json({ message: 'Bulk import error', error: err.message });
  }
};

// PUT /api/students/:id
const updateStudent = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const existing = await Student.findById(req.params.id).lean();
    if (!existing) return res.status(404).json({ message: 'Student not found' });
    if (Boolean(actor.isDemo) !== Boolean(existing.isDemo)) {
      return res.status(403).json({ message: 'Access denied across demo/production boundary' });
    }

    const normalized = normalizeSchoolClassInput(req.body);
    const updates = {
      ...req.body,
      ...(normalized.classLevel
        ? { classLevel: normalized.classLevel, className: normalized.className, course: normalized.className }
        : {}),
    };
    delete updates.isDemo;
    delete updates.demoKey;

    const student = await Student.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    );
    res.json(student);
  } catch (err) {
    if (err.code === 11000) {
      const field = Object.keys(err.keyValue || {})[0] || 'identifier';
      return res.status(409).json({ message: `A student with this ${field} already exists` });
    }
    if (err.name === 'ValidationError') {
      const errors = Object.values(err.errors).map((e) => e.message);
      return res.status(400).json({ message: 'Validation failed', errors });
    }
    if (err.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid student ID format' });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// DELETE /api/students/:id — deactivates automatically if student has fee invoices/payments
const deleteStudent = async (req, res) => {
  try {
    const actor = await loadActorUser(req);
    const existing = await Student.findById(req.params.id).lean();
    if (!existing) return res.status(404).json({ message: 'Student not found' });
    if (Boolean(actor.isDemo) !== Boolean(existing.isDemo)) {
      return res.status(403).json({ message: 'Access denied across demo/production boundary' });
    }

    const hasFinancialRecords = await Invoice.exists({ studentId: existing._id });
    if (hasFinancialRecords) {
      const deactivated = await Student.findByIdAndUpdate(
        existing._id,
        { $set: { status: 'Inactive' } },
        { new: true }
      );
      return res.json({
        message: 'Student has linked fee records and was marked Inactive to preserve financial audit history.',
        softDeactivated: true,
        student: deactivated,
      });
    }

    const student = await Student.findByIdAndDelete(req.params.id);
    res.json({ message: 'Student deleted successfully', student });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid student ID format' });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

module.exports = {
  getAllStudents,
  getStudentById,
  createStudent,
  bulkImportStudents,
  updateStudent,
  deleteStudent,
  getStats,
};

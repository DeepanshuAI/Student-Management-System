const express = require('express');
const Attendance = require('../models/Attendance');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { formatClassName, normalizeSchoolClassInput } = require('../utils/schoolConfig');
const { loadActorUser, isTeacherAssignedToClass, resolveStudentRecord, canActorReadStudent } = require('../utils/rbacHelpers');

const router = express.Router();

// GET /api/attendance?course=1st&section=A&date=YYYY-MM-DD (Admin or assigned Teacher only)
router.get('/', authenticateToken, requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const { course, className, classLevel, section = '', date } = req.query;
    const normalized = normalizeSchoolClassInput({ classLevel, className, course });
    const targetClass = normalized.className || normalized.course || course;

    if (!targetClass || !date) {
      return res.status(400).json({ message: 'Class and date are required' });
    }

    if (actor.role === 'teacher' && !isTeacherAssignedToClass(actor, targetClass, normalized.classLevel)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. You are not assigned to Class ${formatClassName(targetClass)}.`,
      });
    }

    const demoMatch = Boolean(actor.isDemo) ? true : { $ne: true };
    const cleanSection = section && section !== 'all' ? String(section).trim().toUpperCase() : '';

    if (cleanSection) {
      const record = await Attendance.findOne({
        course: targetClass,
        section: cleanSection,
        date,
        isDemo: demoMatch,
      }).lean();
      return res.json(record || { course: targetClass, className: targetClass, section: cleanSection, date, records: [] });
    }

    // Check exact default section '' first (legacy compatibility), or merge section sheets
    const docs = await Attendance.find({ course: targetClass, date, isDemo: demoMatch }).lean();
    if (docs.length === 0) {
      return res.json({ course: targetClass, className: targetClass, section: '', date, records: [] });
    }
    if (docs.length === 1) {
      return res.json(docs[0]);
    }
    const mergedRecords = docs.flatMap((d) => d.records || []);
    return res.json({ course: targetClass, className: targetClass, section: 'all', date, records: mergedRecords });
  } catch (err) {
    next(err);
  }
});

// GET /api/attendance/student/:studentId — single-student summary for Parent/Student/Staff portals
router.get('/student/:studentId', authenticateToken, async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const student = await resolveStudentRecord(req.params.studentId);
    if (!student) {
      return res.status(404).json({ success: false, message: 'Student not found' });
    }

    if (!canActorReadStudent(actor, student)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You cannot view attendance for this student.',
      });
    }

    const sheets = await Attendance.find({
      isDemo: Boolean(student.isDemo) ? true : { $ne: true },
      'records.studentId': { $in: [student.studentId, student.admissionNumber, String(student._id)].filter(Boolean) },
    })
      .sort({ date: -1 })
      .limit(90)
      .lean();

    const identifiers = new Set([student.studentId, student.admissionNumber, String(student._id)].filter(Boolean));
    const history = [];
    let present = 0;
    let absent = 0;
    let late = 0;

    sheets.forEach((sheet) => {
      const match = (sheet.records || []).find((r) => identifiers.has(r.studentId));
      if (match) {
        if (match.status === 'Present') present += 1;
        else if (match.status === 'Absent') absent += 1;
        else if (match.status === 'Late') late += 1;
        history.push({
          date: sheet.date,
          className: sheet.className || sheet.course,
          section: sheet.section || student.section || '',
          status: match.status,
        });
      }
    });

    const totalDays = history.length;
    const attendancePercentage = totalDays > 0 ? Math.round(((present + late) / totalDays) * 100) : 0;

    res.json({
      success: true,
      student: {
        _id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
        className: student.className || student.course,
        section: student.section,
      },
      summary: { totalDays, present, absent, late, attendancePercentage },
      history,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/attendance — Save or update attendance for a class (+ optional section) & date
router.post('/', authenticateToken, requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const { course, className, classLevel, section = '', academicYear, date, records } = req.body;
    const normalized = normalizeSchoolClassInput({ classLevel, className, course });
    const targetClass = normalized.className || normalized.course || course;

    if (!targetClass || !date || !Array.isArray(records)) {
      return res.status(400).json({ message: 'Class, date, and records are required' });
    }

    if (actor.role === 'teacher' && !isTeacherAssignedToClass(actor, targetClass, normalized.classLevel)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. You cannot mark attendance for unassigned Class ${formatClassName(targetClass)}.`,
      });
    }

    const cleanSection = section && section !== 'all' ? String(section).trim().toUpperCase() : '';
    const isDemo = Boolean(actor.isDemo);

    const attendance = await Attendance.findOneAndUpdate(
      { course: targetClass, section: cleanSection, date, isDemo },
      {
        $set: {
          classLevel: normalized.classLevel,
          className: targetClass,
          course: targetClass,
          section: cleanSection,
          ...(academicYear ? { academicYear } : {}),
          records,
          isDemo,
          updatedBy: req.user.email,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    res.json({ message: 'Attendance saved successfully', attendance });
  } catch (err) {
    if (err.name === 'ValidationError') {
      const errors = Object.values(err.errors).map((e) => e.message);
      return res.status(400).json({ message: 'Validation failed', errors });
    }
    next(err);
  }
});

module.exports = router;

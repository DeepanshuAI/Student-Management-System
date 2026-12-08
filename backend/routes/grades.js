const express = require('express');
const Grade = require('../models/Grade');
const Student = require('../models/Student');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { DEFAULT_ACADEMIC_YEAR, formatClassName, normalizeSchoolClassInput } = require('../utils/schoolConfig');
const {
  loadActorUser,
  isTeacherAssignedToClass,
  resolveStudentRecord,
  canActorReadStudent,
} = require('../utils/rbacHelpers');

const router = express.Router();

function computeLetterGrade(marks) {
  const num = Number(marks);
  if (Number.isNaN(num)) return '';
  if (num >= 90) return 'A+';
  if (num >= 80) return 'A';
  if (num >= 70) return 'B';
  if (num >= 60) return 'C';
  if (num >= 50) return 'D';
  if (num >= 35) return 'E';
  return 'F';
}

// GET /api/grades/batch?semester=Term%201&subject=Mathematics&course=1st
router.get('/batch', authenticateToken, requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const { semester, examTerm, subject, course, className, classLevel, section } = req.query;
    const termFilter = examTerm || semester;

    const query = {
      isDemo: Boolean(actor.isDemo) ? true : { $ne: true },
    };
    if (termFilter) query.semester = termFilter;
    if (subject) query.subject = subject;

    const normalized = normalizeSchoolClassInput({ classLevel, className, course });
    const targetClass = normalized.className || normalized.course || (course && course !== 'all' ? course : '');

    if (actor.role === 'teacher') {
      if (targetClass && !isTeacherAssignedToClass(actor, targetClass, normalized.classLevel)) {
        return res.status(403).json({
          success: false,
          message: `Access denied. You cannot view examination results for unassigned Class ${formatClassName(targetClass)}.`,
        });
      }
      const allowedClasses = (actor.assignedClasses || []).map((c) => formatClassName(c));
      query.className = targetClass || { $in: allowedClasses };
    } else if (targetClass) {
      query.className = targetClass;
    }

    if (section && section !== 'all') {
      query.section = String(section).trim().toUpperCase();
    }

    const grades = await Grade.find(query).sort({ createdAt: -1 }).lean();
    res.json(grades);
  } catch (err) {
    next(err);
  }
});

// POST /api/grades/batch — Bulk upsert marks/grades (Admin or assigned Teacher)
router.post('/batch', authenticateToken, requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const { semester, examTerm, subject, course, className, classLevel, section = '', academicYear, records } = req.body;
    const resolvedTerm = examTerm || semester;

    if (!resolvedTerm || !subject || !Array.isArray(records)) {
      return res.status(400).json({ message: 'Examination term, subject, and records are required' });
    }

    const normalized = normalizeSchoolClassInput({ classLevel, className, course });
    const targetClass = normalized.className || normalized.course || '';

    // Validate teacher class permission against target class and target student records
    if (actor.role === 'teacher') {
      if (targetClass && !isTeacherAssignedToClass(actor, targetClass, normalized.classLevel)) {
        return res.status(403).json({
          success: false,
          message: `Access denied. You are not assigned to Class ${formatClassName(targetClass)}.`,
        });
      }
      const studentIds = records.map((r) => r.studentId).filter(Boolean);
      const stuDocs = await Student.find({
        $or: [{ studentId: { $in: studentIds } }, { admissionNumber: { $in: studentIds } }],
        isDemo: Boolean(actor.isDemo) ? true : { $ne: true },
      })
        .select('studentId classLevel className course')
        .lean();

      for (const s of stuDocs) {
        if (!isTeacherAssignedToClass(actor, s.className || s.course, s.classLevel)) {
          return res.status(403).json({
            success: false,
            message: `Access denied. Student ${s.studentId} belongs to an unassigned class.`,
          });
        }
      }
    }

    const ops = records.map((r) => {
      const numericMarks = Number.isFinite(Number(r.grade)) ? Number(r.grade) : (Number.isFinite(Number(r.marks)) ? Number(r.marks) : undefined);
      return {
        updateOne: {
          filter: { studentId: r.studentId, subject, semester: resolvedTerm },
          update: {
            $set: {
              examTerm: resolvedTerm,
              semester: resolvedTerm,
              ...(targetClass ? { className: targetClass, classLevel: normalized.classLevel } : {}),
              ...(section && section !== 'all' ? { section: String(section).trim().toUpperCase() } : {}),
              academicYear: academicYear || DEFAULT_ACADEMIC_YEAR,
              grade: String(r.grade),
              ...(numericMarks !== undefined ? { marks: Math.min(100, Math.max(0, numericMarks)) } : {}),
              comments: r.comments || (numericMarks !== undefined ? `Grade ${computeLetterGrade(numericMarks)}` : ''),
              isDemo: Boolean(actor.isDemo),
              createdBy: req.user.email,
            },
          },
          upsert: true,
        },
      };
    });

    const result = await Grade.bulkWrite(ops);
    res.json({
      message: 'Examination results synchronized successfully',
      count: (result.upsertedCount || 0) + (result.modifiedCount || 0),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/grades/:studentId — Report card & grades for one student (strictly authorized)
router.get('/:studentId', authenticateToken, async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const student = await resolveStudentRecord(req.params.studentId);
    if (!student) {
      return res.status(404).json({ success: false, message: 'Student not found' });
    }

    if (!canActorReadStudent(actor, student)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You cannot view examination results for this student.',
      });
    }

    const identifiers = [String(student._id), student.studentId, student.admissionNumber].filter(Boolean);
    const grades = await Grade.find({
      studentId: { $in: identifiers },
      isDemo: Boolean(student.isDemo) ? true : { $ne: true },
    })
      .sort({ createdAt: -1 })
      .lean();

    // Preserves array shape expected by existing StudentDetail callers while also exposing response headers
    res.json(grades);
  } catch (err) {
    next(err);
  }
});

// POST /api/grades/:studentId — Add single grade/marks entry (Admin or assigned Teacher)
router.post('/:studentId', authenticateToken, requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const student = await resolveStudentRecord(req.params.studentId);
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }
    if (Boolean(actor.isDemo) !== Boolean(student.isDemo)) {
      return res.status(403).json({ message: 'Access denied across demo/production boundary' });
    }
    if (actor.role === 'teacher' && !isTeacherAssignedToClass(actor, student.className || student.course, student.classLevel)) {
      return res.status(403).json({ message: 'Access denied. Student is not in your assigned classes.' });
    }

    const { subject, grade, semester, examTerm, comments, marks } = req.body;
    const resolvedTerm = examTerm || semester;
    if (!subject || !grade || !resolvedTerm) {
      return res.status(400).json({ message: 'Subject, marks/grade, and examination term are required' });
    }

    const parsedMarks = marks !== undefined ? Number(marks) : (!Number.isNaN(Number(grade)) ? Number(grade) : undefined);

    const newGrade = await Grade.create({
      studentId: student.studentId,
      classLevel: student.classLevel,
      className: student.className || student.course,
      section: student.section || 'A',
      academicYear: student.academicYear || DEFAULT_ACADEMIC_YEAR,
      subject,
      examTerm: resolvedTerm,
      semester: resolvedTerm,
      grade: String(grade),
      ...(parsedMarks !== undefined ? { marks: Math.min(100, Math.max(0, parsedMarks)) } : {}),
      comments: comments || '',
      isDemo: Boolean(student.isDemo),
      createdBy: req.user.email,
    });

    res.status(201).json(newGrade);
  } catch (err) {
    if (err.name === 'ValidationError') {
      const errors = Object.values(err.errors).map((e) => e.message);
      return res.status(400).json({ message: 'Validation failed', errors });
    }
    next(err);
  }
});

// DELETE /api/grades/:gradeId — Admin only
router.delete('/:gradeId', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const grade = await Grade.findByIdAndDelete(req.params.gradeId);
    if (!grade) return res.status(404).json({ message: 'Grade not found' });
    res.json({ message: 'Grade deleted successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

const express = require('express');
const mongoose = require('mongoose');
const SchoolClass = require('../models/SchoolClass');
const Student = require('../models/Student');
const User = require('../models/User');
const { authenticateToken, requireRole } = require('../middleware/auth');
const {
  CLASS_LEVELS,
  ORDINAL_MAP,
  DEFAULT_ACADEMIC_YEAR,
  getDefaultSubjectsForClass,
  formatClassName,
  parseClassLevel,
} = require('../utils/schoolConfig');
const { loadActorUser, getNormalizedTeacherClasses } = require('../utils/rbacHelpers');

const router = express.Router();

router.use(authenticateToken);

// GET /api/school/classes — Lists Classes 1st–10th, sections, subjects & student/teacher counts
router.get('/classes', requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const isDemoMatch = Boolean(actor.isDemo);
    const academicYear = String(req.query.academicYear || DEFAULT_ACADEMIC_YEAR);

    let classes = await SchoolClass.find({ isDemo: isDemoMatch, academicYear })
      .populate('classTeacherAssignments.teacherId', 'name email phone assignedSubjects')
      .sort({ classLevel: 1 })
      .lean();

    // Auto-bootstrap baseline Class 1st–10th rows if none exist yet in DB
    if (classes.length === 0) {
      const defaults = CLASS_LEVELS.map((level) => ({
        classLevel: level,
        className: ORDINAL_MAP[level],
        academicYear,
        sections: ['A', 'B'],
        subjects: getDefaultSubjectsForClass(level),
        isDemo: isDemoMatch,
      }));
      await SchoolClass.insertMany(defaults, { ordered: false }).catch(() => {});
      classes = await SchoolClass.find({ isDemo: isDemoMatch, academicYear })
        .populate('classTeacherAssignments.teacherId', 'name email phone assignedSubjects')
        .sort({ classLevel: 1 })
        .lean();
    }

    if (actor.role === 'teacher') {
      const assigned = new Set(getNormalizedTeacherClasses(actor));
      classes = classes.filter((c) => assigned.has(String(c.className).toLowerCase()));
    }

    const stuCounts = await Student.aggregate([
      { $match: { isDemo: isDemoMatch ? true : { $ne: true }, status: 'Active' } },
      { $group: { _id: { classLevel: '$classLevel', section: '$section' }, count: { $sum: 1 } } },
    ]);

    const countMap = new Map();
    stuCounts.forEach((row) => {
      const lvl = row._id?.classLevel;
      if (!lvl) return;
      if (!countMap.has(lvl)) countMap.set(lvl, { total: 0, bySection: {} });
      const entry = countMap.get(lvl);
      entry.total += row.count;
      if (row._id?.section) entry.bySection[row._id.section] = row.count;
    });

    const enriched = classes.map((c) => {
      const counts = countMap.get(c.classLevel) || { total: 0, bySection: {} };
      return {
        ...c,
        studentCount: counts.total,
        sectionCounts: counts.bySection,
      };
    });

    res.json({ success: true, academicYear, classes: enriched });
  } catch (err) {
    next(err);
  }
});

// PUT /api/school/classes/:classLevel — Configure sections, subjects & section teachers (Admin only)
router.put('/classes/:classLevel', requireRole(['admin']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const level = parseClassLevel(req.params.classLevel);
    if (!level) {
      return res.status(400).json({ success: false, message: 'Class level must be between 1 and 10' });
    }

    const academicYear = String(req.body.academicYear || DEFAULT_ACADEMIC_YEAR);
    const isDemo = Boolean(actor.isDemo);
    const updates = {};

    if (Array.isArray(req.body.sections)) {
      const cleanSec = Array.from(
        new Set(req.body.sections.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))
      );
      if (cleanSec.length === 0) {
        return res.status(400).json({ success: false, message: 'At least one section is required' });
      }
      updates.sections = cleanSec;
    }

    if (Array.isArray(req.body.subjects)) {
      updates.subjects = Array.from(
        new Set(req.body.subjects.map((s) => String(s || '').trim()).filter(Boolean))
      );
    }

    if (Array.isArray(req.body.classTeacherAssignments)) {
      updates.classTeacherAssignments = req.body.classTeacherAssignments.map((a) => ({
        section: String(a.section || 'A').trim().toUpperCase(),
        teacherId: mongoose.Types.ObjectId.isValid(a.teacherId) ? a.teacherId : null,
      }));
    }

    const updated = await SchoolClass.findOneAndUpdate(
      { classLevel: level, academicYear, isDemo },
      {
        $set: updates,
        $setOnInsert: {
          classLevel: level,
          className: ORDINAL_MAP[level],
          academicYear,
          isDemo,
        },
      },
      { upsert: true, new: true }
    ).populate('classTeacherAssignments.teacherId', 'name email phone');

    res.json({ success: true, message: `Class ${ORDINAL_MAP[level]} updated`, schoolClass: updated });
  } catch (err) {
    next(err);
  }
});

// GET /api/school/teachers — List teachers with assigned classes/subjects (Admin only for full staff roster, teacher sees own)
router.get('/teachers', requireRole(['admin', 'teacher']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const demoMatch = Boolean(actor.isDemo) ? true : { $ne: true };
    const filter = { role: 'teacher', isDemo: demoMatch };
    if (actor.role === 'teacher') filter._id = actor._id;

    const teachers = await User.find(filter)
      .select('name email phone assignedClasses assignedSubjects status isDemo createdAt')
      .sort({ name: 1 })
      .lean();

    res.json({ success: true, teachers });
  } catch (err) {
    next(err);
  }
});

// PUT /api/school/teachers/:id/assignments — Assign classes & subjects to a teacher (Admin only)
router.put('/teachers/:id/assignments', requireRole(['admin']), async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid teacher ID' });
    }

    const target = await User.findOne({ _id: req.params.id, role: 'teacher' });
    if (!target) return res.status(404).json({ success: false, message: 'Teacher not found' });
    if (Boolean(actor.isDemo) !== Boolean(target.isDemo)) {
      return res.status(403).json({ success: false, message: 'Demo/production teacher isolation mismatch' });
    }

    if (Array.isArray(req.body.assignedClasses)) {
      target.assignedClasses = Array.from(
        new Set(req.body.assignedClasses.map((c) => formatClassName(c)).filter(Boolean))
      );
    }
    if (Array.isArray(req.body.assignedSubjects)) {
      target.assignedSubjects = Array.from(
        new Set(req.body.assignedSubjects.map((s) => String(s || '').trim()).filter(Boolean))
      );
    }
    if (req.body.status && ['Active', 'Inactive'].includes(req.body.status)) {
      target.status = req.body.status;
    }

    await target.save();
    res.json({
      success: true,
      message: `Updated class assignments for ${target.name}`,
      teacher: {
        _id: target._id,
        name: target.name,
        email: target.email,
        phone: target.phone,
        assignedClasses: target.assignedClasses,
        assignedSubjects: target.assignedSubjects,
        status: target.status,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Student = require('../models/Student');
const { authenticateToken, JWT_SECRET } = require('../middleware/auth');
const { getDemoModeStatus } = require('../utils/schoolConfig');
const { ensureDemoDataReady } = require('../scripts/seedDemoData');

const router = express.Router();

const POPULATED_STUDENT_FIELDS =
  'studentId admissionNumber rollNumber fullName classLevel className course year section academicYear dateOfBirth photoUrl status guardianName guardianPhone isDemo';

// ── GET /api/auth/demo/status — inspect safe demo configuration ──────────────
router.get('/demo/status', (req, res) => {
  const status = getDemoModeStatus(process.env);
  res.json({
    success: true,
    demoModeEnabled: status.enabled,
    blockReasons: status.enabled ? [] : status.blockReasons,
  });
});

// ── GET /api/auth/demo/options — list ONLY isDemo: true accounts for landing page
router.get('/demo/options', async (req, res) => {
  try {
    const status = getDemoModeStatus(process.env);
    if (!status.enabled) {
      return res.status(403).json({
        success: false,
        message: status.blockReasons.join(' ') || 'Demo mode is disabled.',
      });
    }

    if (process.env.NODE_ENV !== 'test') {
      await ensureDemoDataReady({ quiet: true });
    }

    const demoUsers = await User.find({ isDemo: true, status: { $ne: 'Inactive' } })
      .select('name role assignedClasses assignedSubjects linkedStudentIds isDemo')
      .populate(
        'linkedStudentIds',
        'studentId admissionNumber rollNumber fullName classLevel className section photoUrl status isDemo'
      )
      .lean();

    const admins = demoUsers.filter((u) => u.role === 'admin').map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
    }));

    const teachers = demoUsers
      .filter((u) => u.role === 'teacher')
      .map((u) => ({
        _id: u._id,
        name: u.name,
        role: u.role,
        assignedClasses: u.assignedClasses || [],
        assignedSubjects: u.assignedSubjects || [],
      }));

    // Highlight multi-child demo parent accounts first
    const parents = demoUsers
      .filter((u) => u.role === 'parent')
      .map((u) => ({
        _id: u._id,
        name: u.name,
        role: u.role,
        linkedStudents: (u.linkedStudentIds || [])
          .filter((s) => s && s.isDemo)
          .map((s) => ({
            _id: s._id,
            fullName: s.fullName,
            admissionNumber: s.admissionNumber || s.studentId,
            classLevel: s.classLevel,
            className: s.className,
            section: s.section,
            rollNumber: s.rollNumber,
          })),
      }))
      .sort((a, b) => b.linkedStudents.length - a.linkedStudents.length || a.name.localeCompare(b.name));

    const students = demoUsers
      .filter((u) => u.role === 'student' && (u.linkedStudentIds || []).length > 0)
      .map((u) => {
        const s = u.linkedStudentIds.find((child) => child && child.isDemo);
        if (!s) return null;
        return {
          _id: u._id,
          name: u.name,
          role: 'student',
          studentProfileId: s._id,
          admissionNumber: s.admissionNumber || s.studentId,
          classLevel: s.classLevel || 1,
          className: s.className,
          section: s.section,
          rollNumber: s.rollNumber,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.classLevel - b.classLevel || (a.rollNumber || 0) - (b.rollNumber || 0));

    res.json({
      success: true,
      admins,
      teachers,
      parents,
      students,
    });
  } catch (error) {
    console.error('Demo options error:', error);
    res.status(500).json({ success: false, message: 'Failed to load demo profiles' });
  }
});

// ── POST /api/auth/demo-login — credential-free backend-signed demo session ONLY
router.post('/demo-login', async (req, res) => {
  try {
    const status = getDemoModeStatus(process.env);
    if (!status.enabled) {
      return res.status(403).json({
        success: false,
        message: status.blockReasons.join(' ') || 'Credential-free demo access is disabled.',
      });
    }

    if (process.env.NODE_ENV !== 'test') {
      await ensureDemoDataReady({ quiet: true });
    }

    const { portal, personaType, userId } = req.body;
    const validPortals = {
      admin: ['admin', 'teacher'],
      student: ['parent', 'student'],
    };

    if (!portal || !validPortals[portal] || !validPortals[portal].includes(personaType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid portal or demo persona selection.',
      });
    }

    const query = { isDemo: true, role: personaType, status: { $ne: 'Inactive' } };
    if (userId) query._id = userId;

    const user = await User.findOne(query)
      .select('-password')
      .populate('linkedStudentIds', POPULATED_STUDENT_FIELDS)
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Requested demo account was not found. Run npm run seed:demo to initialize demo records.',
      });
    }

    // Strict demo safety check: linked children must also belong to the demo dataset
    const safeLinkedStudents = (user.linkedStudentIds || []).filter((s) => s && s.isDemo);

    const payload = {
      _id: user._id,
      email: user.email,
      role: user.role,
      name: user.name,
      isDemo: true,
      demoSession: true,
      assignedClasses: user.assignedClasses || [],
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });

    res.json({
      success: true,
      message: `Entered demo ${user.role} session`,
      token,
      user: {
        ...payload,
        assignedSubjects: user.assignedSubjects || [],
        linkedStudents: safeLinkedStudents,
        linkedStudentIds: safeLinkedStudents.map((s) => s._id || s),
      },
    });
  } catch (error) {
    console.error('Demo login error:', error);
    res.status(500).json({ success: false, message: 'Failed to initialize demo session' });
  }
});

// ── POST /api/auth/login — standard production credential login ──────────────
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required',
      });
    }

    const user = await User.findOne({ email: email.toLowerCase() })
      .select('+password')
      .populate('linkedStudentIds', POPULATED_STUDENT_FIELDS);

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    const payload = {
      _id: user._id,
      email: user.email,
      role: user.role,
      name: user.name,
      isDemo: Boolean(user.isDemo),
      demoSession: Boolean(user.isDemo),
      assignedClasses: user.assignedClasses || [],
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });

    const linkedStudents = Array.isArray(user.linkedStudentIds) ? user.linkedStudentIds : [];

    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        ...payload,
        assignedSubjects: user.assignedSubjects || [],
        linkedStudents,
        linkedStudentIds: linkedStudents.map((s) => s._id || s),
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Internal server error during login' });
  }
});

// ── GET /api/auth/me — verify token & return fresh profile ───────────────────
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('-password')
      .populate('linkedStudentIds', POPULATED_STUDENT_FIELDS)
      .lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const linkedStudents = Array.isArray(user.linkedStudentIds)
      ? user.linkedStudentIds.filter((s) => !user.isDemo || (s && s.isDemo))
      : [];
    res.json({
      success: true,
      user: {
        ...user,
        demoSession: Boolean(req.user?.demoSession || user.isDemo),
        linkedStudents,
        linkedStudentIds: linkedStudents.map((s) => s._id || s),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error', error: err.message });
  }
});

// ── POST /api/auth/logout ────────────────────────────────────────────────────
router.post('/logout', (req, res) => {
  res.json({ success: true, message: 'Logged out. Please clear your token on the client.' });
});

module.exports = router;

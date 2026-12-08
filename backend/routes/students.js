const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Student = require('../models/Student');
const { authenticateToken, requireRole } = require('../middleware/auth');
const validateStudent = require('../middleware/validateStudent');
const { loadActorUser, canActorReadStudent } = require('../utils/rbacHelpers');
const {
  getAllStudents,
  getStudentById,
  createStudent,
  bulkImportStudents,
  updateStudent,
  deleteStudent,
  getStats,
} = require('../controllers/studentController');

const router = express.Router();

// Multer for student photographs & documents
const storage = multer.diskStorage({
  destination(req, file, cb) {
    const uploadPath = path.join(__dirname, '../uploads');
    if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename(req, file, cb) {
    cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// Restrict student profile reads based on role, assignedClasses (teacher), or linkedStudentIds (parent/student)
const requireStaffOrLinkedStudent = async (req, res, next) => {
  try {
    const actor = await loadActorUser(req);
    const student = await Student.findById(req.params.id).lean();
    if (!student) {
      return res.status(404).json({ success: false, message: 'Student not found' });
    }
    if (!canActorReadStudent(actor, student)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You cannot access this student record.',
      });
    }
    next();
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(400).json({ success: false, message: 'Invalid student ID format' });
    }
    next(err);
  }
};

// Stats — must be BEFORE /:id
router.get('/stats', authenticateToken, requireRole(['admin', 'teacher']), getStats);

// Bulk import (Admin only)
router.post('/bulk', authenticateToken, requireRole(['admin']), bulkImportStudents);

// CRUD
router.get('/', authenticateToken, requireRole(['admin', 'teacher']), getAllStudents);
router.get('/:id', authenticateToken, requireStaffOrLinkedStudent, getStudentById);
router.post('/', authenticateToken, requireRole(['admin']), validateStudent, createStudent);
router.put('/:id', authenticateToken, requireRole(['admin']), validateStudent, updateStudent);
router.delete('/:id', authenticateToken, requireRole(['admin']), deleteStudent);

// Student photograph upload (Admin only)
router.post('/:id/photo', authenticateToken, requireRole(['admin']), upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No image file uploaded' });
    const photoUrl = `/uploads/${req.file.filename}`;
    const student = await Student.findByIdAndUpdate(req.params.id, { $set: { photoUrl } }, { new: true });
    if (!student) {
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ message: 'Student not found' });
    }
    res.json({ success: true, message: 'Student photograph updated', photoUrl, student });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// Document upload for a student (Admin only)
router.post('/:id/documents', authenticateToken, requireRole(['admin']), upload.single('document'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });

    const documentInfo = {
      name: req.body.documentName || req.file.originalname,
      filename: req.file.filename,
      path: `/uploads/${req.file.filename}`,
      uploadedAt: new Date(),
    };

    const student = await Student.findByIdAndUpdate(
      req.params.id,
      { $push: { documents: documentInfo } },
      { new: true }
    );

    if (!student) {
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ message: 'Student not found' });
    }

    res.status(201).json({ message: 'Document uploaded successfully', document: documentInfo });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

module.exports = router;

const mongoose = require('mongoose');
const { DEFAULT_ACADEMIC_YEAR, normalizeSchoolClassInput } = require('../utils/schoolConfig');

const gradeSchema = new mongoose.Schema(
  {
    studentId: {
      type: String,
      required: [true, 'Student ID is required'],
      trim: true,
    },
    classLevel: {
      type: Number,
      min: 1,
      max: 10,
      default: null,
    },
    className: {
      type: String,
      trim: true,
      default: '',
    },
    section: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    academicYear: {
      type: String,
      trim: true,
      default: DEFAULT_ACADEMIC_YEAR,
    },
    subject: {
      type: String,
      required: [true, 'Subject is required'],
      trim: true,
      minlength: [1, 'Subject cannot be empty'],
    },
    examTerm: {
      type: String,
      trim: true,
      default: '',
    },
    semester: {
      type: String,
      required: [true, 'Examination term is required'],
      trim: true,
    },
    grade: {
      type: String,
      required: [true, 'Grade or score is required'],
    },
    marks: {
      type: Number,
      min: [0, 'Marks cannot be negative'],
      max: [100, 'Marks cannot exceed 100'],
    },
    maxMarks: {
      type: Number,
      default: 100,
      min: 1,
    },
    comments: {
      type: String,
      trim: true,
      default: '',
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
    createdBy: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

gradeSchema.pre('validate', function syncGradeFields(next) {
  if (this.examTerm && !this.semester) {
    this.semester = this.examTerm;
  } else if (this.semester && !this.examTerm) {
    this.examTerm = this.semester;
  }
  if (this.classLevel || this.className) {
    const normalized = normalizeSchoolClassInput({ classLevel: this.classLevel, className: this.className });
    this.classLevel = normalized.classLevel;
    this.className = normalized.className;
  }
  next();
});

// Prevent duplicate grade entries for same student/subject/term
gradeSchema.index({ studentId: 1, subject: 1, semester: 1 });
gradeSchema.index({ studentId: 1 });

module.exports = mongoose.model('Grade', gradeSchema);

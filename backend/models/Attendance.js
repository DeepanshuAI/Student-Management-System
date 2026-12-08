const mongoose = require('mongoose');
const { DEFAULT_ACADEMIC_YEAR, normalizeSchoolClassInput } = require('../utils/schoolConfig');

const attendanceRecordSchema = new mongoose.Schema(
  {
    studentId: {
      type: String,
      required: [true, 'Student ID is required'],
    },
    rollNumber: {
      type: Number,
    },
    status: {
      type: String,
      required: [true, 'Status is required'],
      enum: {
        values: ['Present', 'Absent', 'Late'],
        message: 'Status must be Present, Absent, or Late',
      },
    },
  },
  { _id: false }
);

const attendanceSchema = new mongoose.Schema(
  {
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
    course: {
      type: String,
      required: [true, 'Class is required'],
      trim: true,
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
    date: {
      type: String, // Stored as YYYY-MM-DD string
      required: [true, 'Date is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'],
    },
    records: {
      type: [attendanceRecordSchema],
      default: [],
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
    updatedBy: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

attendanceSchema.pre('validate', function syncAttendanceClass(next) {
  const normalized = normalizeSchoolClassInput({
    classLevel: this.classLevel,
    className: this.className,
    course: this.course,
  });
  if (normalized.classLevel) {
    this.classLevel = normalized.classLevel;
    this.className = normalized.className;
    this.course = normalized.className;
  } else if (this.className && !this.course) {
    this.course = this.className;
  } else if (this.course && !this.className) {
    this.className = this.course;
  }
  next();
});

// Unique constraint: one attendance record per class+section+date+demo scope
attendanceSchema.index({ course: 1, section: 1, date: 1, isDemo: 1 }, { unique: true });

module.exports = mongoose.model('Attendance', attendanceSchema);

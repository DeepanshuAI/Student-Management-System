const mongoose = require('mongoose');
const {
  DEFAULT_ACADEMIC_YEAR,
  computeAgeFromDob,
  normalizeSchoolClassInput,
} = require('../utils/schoolConfig');

const studentSchema = new mongoose.Schema(
  {
    studentId: {
      type: String,
      unique: true,
      trim: true,
    },
    admissionNumber: {
      type: String,
      trim: true,
    },
    rollNumber: {
      type: Number,
      min: [1, 'Roll number must be at least 1'],
      max: [500, 'Roll number cannot exceed 500'],
      default: 1,
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [150, 'Full name cannot exceed 150 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email'],
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      match: [/^\+91[-\s]?\d{10}$/, 'Phone must start with +91 followed by 10 digits'],
    },
    age: {
      type: Number,
      required: [true, 'Age is required'],
      min: [1, 'Age must be at least 1'],
      max: [120, 'Age cannot exceed 120'],
    },
    gender: {
      type: String,
      required: [true, 'Gender is required'],
      enum: {
        values: ['Male', 'Female', 'Other'],
        message: 'Gender must be Male, Female, or Other',
      },
    },
    dateOfBirth: {
      type: Date,
    },
    photoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      required: [true, 'Address is required'],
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
    course: {
      type: String,
      required: [true, 'Class is required'],
      trim: true,
    },
    year: {
      type: String,
      trim: true,
    },
    section: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'A',
    },
    academicYear: {
      type: String,
      trim: true,
      default: DEFAULT_ACADEMIC_YEAR,
    },
    admissionDate: {
      type: Date,
    },
    enrollmentDate: {
      type: Date,
      required: [true, 'Admission / enrollment date is required'],
    },
    classTeacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: {
        values: ['Active', 'Inactive', 'Transferred', 'Graduated', 'Suspended'],
        message: 'Status must be Active, Inactive, Transferred, Graduated, or Suspended',
      },
      default: 'Active',
    },
    guardianName: {
      type: String,
      trim: true,
      default: '',
    },
    guardianRelationship: {
      type: String,
      enum: ['Parent', 'Father', 'Mother', 'Guardian', ''],
      default: 'Parent',
    },
    guardianPhone: {
      type: String,
      trim: true,
      default: '',
    },
    guardianEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: '',
    },
    guardianAddress: {
      type: String,
      trim: true,
      default: '',
    },
    emergencyContact: {
      type: String,
      trim: true,
      default: '',
    },
    parentUserIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    studentUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true,
    },
    demoKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    documents: [
      {
        name: String,
        filename: String,
        path: String,
        uploadedAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
  }
);

studentSchema.pre('validate', function syncSchoolStudentFields(next) {
  // Sync Admission Number <-> studentId
  if (this.admissionNumber && !this.studentId) {
    this.studentId = this.admissionNumber;
  } else if (this.studentId && !this.admissionNumber) {
    this.admissionNumber = this.studentId;
  }

  // Sync Admission Date <-> enrollmentDate
  if (this.admissionDate && !this.enrollmentDate) {
    this.enrollmentDate = this.admissionDate;
  } else if (this.enrollmentDate && !this.admissionDate) {
    this.admissionDate = this.enrollmentDate;
  }

  // Derive age cleanly from DOB if age was not explicitly sent
  if ((!this.age || Number.isNaN(Number(this.age))) && this.dateOfBirth) {
    const derivedAge = computeAgeFromDob(this.dateOfBirth);
    if (derivedAge) this.age = derivedAge;
  }

  // Sync Class Level / Class Name / legacy course alias
  const normalized = normalizeSchoolClassInput({
    classLevel: this.classLevel,
    className: this.className,
    course: this.course,
  });
  if (normalized.classLevel) {
    this.classLevel = normalized.classLevel;
    this.className = normalized.className;
    this.course = normalized.className;
  } else if (this.course && !this.className) {
    this.className = this.course;
  } else if (this.className && !this.course) {
    this.course = this.className;
  }

  next();
});

// Auto-generate studentId / admissionNumber before saving if not set
studentSchema.pre('save', async function generateAdmissionIds(next) {
  if (!this.studentId) {
    const year = new Date().getFullYear();
    const prefix = this.classLevel ? 'ADM' : 'SMS';
    const lastStudent = await mongoose
      .model('Student')
      .findOne({ studentId: new RegExp(`^${prefix}-${year}-`) })
      .sort({ studentId: -1 })
      .lean();
    if (!lastStudent) {
      this.studentId = `${prefix}-${year}-1001`;
    } else {
      const lastIdNum = parseInt(String(lastStudent.studentId).split('-')[2], 10) || 1000;
      this.studentId = `${prefix}-${year}-${lastIdNum + 1}`;
    }
    this.admissionNumber = this.studentId;
  } else if (!this.admissionNumber) {
    this.admissionNumber = this.studentId;
  }
  next();
});

// Indexes for search & school class filtering performance
studentSchema.index({ fullName: 'text', email: 'text', studentId: 'text', admissionNumber: 'text' });
studentSchema.index({ classLevel: 1, section: 1, rollNumber: 1 });
studentSchema.index({ course: 1, section: 1 });
studentSchema.index({ academicYear: 1, classLevel: 1 });
studentSchema.index({ enrollmentDate: 1 });
studentSchema.index({ status: 1 });
studentSchema.index(
  { admissionNumber: 1 },
  { unique: true, partialFilterExpression: { admissionNumber: { $exists: true, $type: 'string' } } }
);
studentSchema.index(
  { demoKey: 1 },
  { unique: true, partialFilterExpression: { demoKey: { $exists: true, $type: 'string' } } }
);

module.exports = mongoose.model('Student', studentSchema);

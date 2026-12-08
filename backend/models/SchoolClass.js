const mongoose = require('mongoose');
const { DEFAULT_ACADEMIC_YEAR, ORDINAL_MAP, getDefaultSubjectsForClass } = require('../utils/schoolConfig');

const classTeacherAssignmentSchema = new mongoose.Schema(
  {
    section: { type: String, required: true, trim: true, uppercase: true },
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { _id: false }
);

const schoolClassSchema = new mongoose.Schema(
  {
    classLevel: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
    },
    className: {
      type: String,
      required: true,
      trim: true,
    },
    academicYear: {
      type: String,
      default: DEFAULT_ACADEMIC_YEAR,
      trim: true,
    },
    sections: {
      type: [String],
      default: ['A', 'B'],
    },
    subjects: {
      type: [String],
      default: function () {
        return getDefaultSubjectsForClass(this.classLevel);
      },
    },
    classTeacherAssignments: {
      type: [classTeacherAssignmentSchema],
      default: [],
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
  },
  { timestamps: true }
);

schoolClassSchema.pre('validate', function syncClassName(next) {
  if (this.classLevel && ORDINAL_MAP[this.classLevel]) {
    this.className = ORDINAL_MAP[this.classLevel];
  }
  if (Array.isArray(this.sections)) {
    this.sections = Array.from(
      new Set(
        this.sections
          .map((s) => String(s || '').trim().toUpperCase())
          .filter(Boolean)
      )
    );
    if (this.sections.length === 0) this.sections = ['A', 'B'];
  }
  next();
});

schoolClassSchema.index({ classLevel: 1, academicYear: 1, isDemo: 1 }, { unique: true });
schoolClassSchema.index(
  { demoKey: 1 },
  { unique: true, partialFilterExpression: { demoKey: { $exists: true, $type: 'string' } } }
);

module.exports = mongoose.model('SchoolClass', schoolClassSchema);

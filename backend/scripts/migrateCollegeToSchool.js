/**
 * Migration & Backup Script: College Schema -> School (Classes 1st–10th) Schema
 *
 * Step 1: Exports a timestamped JSON snapshot backup of existing MongoDB collections
 *         under backend/backups/<timestamp>/ before any records are modified.
 * Step 2: Safely normalizes existing Student, Attendance, and Grade documents to include
 *         school fields (admissionNumber, classLevel, className, section, academicYear, examTerm)
 *         without deleting legacy records or breaking existing payment histories.
 *
 * Usage:
 *   npm run migrate:school
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Student = require('../models/Student');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Grade = require('../models/Grade');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const { DEFAULT_ACADEMIC_YEAR, normalizeSchoolClassInput } = require('../utils/schoolConfig');

async function exportBackupSnapshot(backupDir) {
  fs.mkdirSync(backupDir, { recursive: true });
  const collections = {
    students: await Student.find({}).lean(),
    users: await User.find({}).select('-password').lean(),
    attendance: await Attendance.find({}).lean(),
    grades: await Grade.find({}).lean(),
    feestructures: await FeeStructure.find({}).lean(),
    invoices: await Invoice.find({}).lean(),
  };

  Object.entries(collections).forEach(([name, docs]) => {
    fs.writeFileSync(path.join(backupDir, `${name}.json`), JSON.stringify(docs, null, 2), 'utf8');
  });

  return Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, v.length]));
}

async function migrateDocuments() {
  const students = await Student.find({});
  let updatedStudents = 0;

  for (const s of students) {
    let changed = false;
    if (!s.admissionNumber && s.studentId) {
      s.admissionNumber = s.studentId;
      changed = true;
    }
    if (!s.admissionDate && s.enrollmentDate) {
      s.admissionDate = s.enrollmentDate;
      changed = true;
    }
    if (!s.academicYear) {
      s.academicYear = DEFAULT_ACADEMIC_YEAR;
      changed = true;
    }
    if (!s.section) {
      s.section = 'A';
      changed = true;
    }
    if (!s.classLevel && s.course) {
      const normalized = normalizeSchoolClassInput({ course: s.course });
      if (normalized.classLevel) {
        s.classLevel = normalized.classLevel;
        s.className = normalized.className;
        s.course = normalized.className;
        changed = true;
      } else if (!s.className) {
        s.className = s.course;
        changed = true;
      }
    }
    if (changed) {
      await s.save();
      updatedStudents += 1;
    }
  }

  const attendanceDocs = await Attendance.find({});
  let updatedAttendance = 0;
  for (const doc of attendanceDocs) {
    let changed = false;
    if (!doc.className && doc.course) {
      const normalized = normalizeSchoolClassInput({ course: doc.course });
      doc.classLevel = normalized.classLevel || undefined;
      doc.className = normalized.className || doc.course;
      changed = true;
    }
    if (!doc.academicYear) {
      doc.academicYear = DEFAULT_ACADEMIC_YEAR;
      changed = true;
    }
    if (changed) {
      await doc.save();
      updatedAttendance += 1;
    }
  }

  const gradeDocs = await Grade.find({});
  let updatedGrades = 0;
  for (const g of gradeDocs) {
    let changed = false;
    if (!g.examTerm && g.semester) {
      g.examTerm = g.semester;
      changed = true;
    }
    if (!g.academicYear) {
      g.academicYear = DEFAULT_ACADEMIC_YEAR;
      changed = true;
    }
    if (changed) {
      await g.save();
      updatedGrades += 1;
    }
  }

  return { updatedStudents, updatedAttendance, updatedGrades };
}

async function run() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('❌ MONGO_URI is not set in environment');
    process.exit(1);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(__dirname, '../backups', `pre-school-migration-${stamp}`);

  console.log(`📦 Creating pre-migration JSON backup at ${backupDir}...`);
  const counts = await exportBackupSnapshot(backupDir);
  console.log('   Backed up counts:', counts);

  console.log('🔄 Migrating legacy records safely...');
  const migrated = await migrateDocuments();
  console.log('✅ Migration complete:', migrated);

  await mongoose.disconnect();
}

if (require.main === module) {
  run().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}

module.exports = { exportBackupSnapshot, migrateDocuments };

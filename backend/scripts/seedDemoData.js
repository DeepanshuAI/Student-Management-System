/**
 * Idempotent School Demo Seeder (Classes 1st – 10th)
 *
 * Generates:
 *  - 1 Demo Administrator
 *  - 4 Demo Teachers assigned across Classes 1st–10th
 *  - 10 SchoolClass records (Classes 1st–10th, Sections A & B, Class Teachers)
 *  - Exactly 100 Demo Students (10 per class, unique Admission # & Roll # 1–10)
 *  - Demo Parent accounts (including multi-child families across classes)
 *  - 100 Demo Student portal accounts (1:1 with their own student record)
 *  - 10 Demo Fee Structures (1 per class) using DEMO_DEFAULT_FEE_AMOUNT_INR (default 5000)
 *  - Exactly 100 Unpaid Demo Fee Invoices (₹0 paid, full balance due, 0 fake Payment records)
 *  - Initial sample demo Attendance and Term 1 Marks for report cards & portals
 *
 * Safe to run repeatedly (`npm run seed:demo`): uses deterministic `demoKey` upserts
 * and never modifies or deletes non-demo records.
 * Pass `--reset` to rebuild ONLY `isDemo: true` records cleanly.
 */
require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/Student');
const SchoolClass = require('../models/SchoolClass');
const Attendance = require('../models/Attendance');
const Grade = require('../models/Grade');
const Counter = require('../models/Counter');
const FeeStructure = require('../models/FeeStructure');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const { ensureDefaultFeeSettings } = require('../utils/feeHelpers');
const Refund = require('../models/Refund');
const {
  DEFAULT_ACADEMIC_YEAR,
  CLASS_LEVELS,
  ORDINAL_MAP,
  getDefaultSubjectsForClass,
  getDemoModeStatus,
} = require('../utils/schoolConfig');

const FIRST_NAMES_M = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Reyansh', 'Sai', 'Arnav', 'Ayaan', 'Krishna',
  'Ishaan', 'Shaurya', 'Atharv', 'Advik', 'Pranav', 'Kabir', 'Rohan', 'Karthik', 'Rishi', 'Dev',
  'Siddharth', 'Manav', 'Nikhil', 'Parth', 'Harsh',
];

const FIRST_NAMES_F = [
  'Aadhya', 'Ananya', 'Diya', 'Pari', 'Anika', 'Navya', 'Myra', 'Sara', 'Ira', 'Meera',
  'Kavya', 'Riya', 'Saanvi', 'Niharika', 'Trisha', 'Tanvi', 'Shruti', 'Nandini', 'Pooja', 'Sneha',
  'Ishita', 'Aditi', 'Prisha', 'Bhavya', 'Gauri',
];

const LAST_NAMES = [
  'Sharma', 'Patel', 'Nair', 'Kulkarni', 'Reddy', 'Banerjee', 'Verma', 'Iyer', 'Desai', 'Mehta',
  'Joshi', 'Chopra', 'Menon', 'Saxena', 'Gupta', 'Tiwari', 'Bhatia', 'Agarwal', 'Chaudhary', 'Rao',
];

const GUARDIAN_MALE_FIRST = [
  'Rajesh', 'Suresh', 'Mahesh', 'Ramesh', 'Dinesh', 'Prakash', 'Anil', 'Sunil', 'Vijay', 'Ajay',
  'Sanjay', 'Manoj', 'Ashok', 'Vinod', 'Harish',
];

const CITIES = [
  'Sector 14, Chandigarh', 'Indiranagar, Bengaluru', 'Kothrud, Pune', 'Navrangpura, Ahmedabad',
  'Salt Lake, Kolkata', 'Alkapuri, Vadodara', 'T. Nagar, Chennai', 'Jubilee Hills, Hyderabad',
  'Gomti Nagar, Lucknow', 'Malviya Nagar, Jaipur',
];

// Explicit multi-child parent families: [parentDemoKey, guardianName, relation, [[classLevel, rollNumber], [classLevel, rollNumber]]]
const MULTI_CHILD_FAMILIES = [
  ['demo-parent-multi-01', 'Rajesh Sharma', 'Father', [[3, 1], [7, 1]]],
  ['demo-parent-multi-02', 'Priya Nair', 'Mother', [[1, 1], [5, 1]]],
  ['demo-parent-multi-03', 'Suresh Kulkarni', 'Father', [[2, 1], [6, 1]]],
  ['demo-parent-multi-04', 'Anjali Verma', 'Mother', [[4, 1], [8, 1]]],
  ['demo-parent-multi-05', 'Prakash Patel', 'Father', [[5, 2], [9, 1]]],
  ['demo-parent-multi-06', 'Meenakshi Iyer', 'Mother', [[6, 2], [10, 1]]],
  ['demo-parent-multi-07', 'Vinod Mehta', 'Father', [[1, 2], [4, 2]]],
  ['demo-parent-multi-08', 'Kavita Reddy', 'Mother', [[2, 2], [7, 2]]],
  ['demo-parent-multi-09', 'Sanjay Banerjee', 'Father', [[3, 2], [8, 2]]],
  ['demo-parent-multi-10', 'Deepa Joshi', 'Mother', [[4, 3], [10, 2]]],
];

const DEMO_TEACHER_SPECS = [
  {
    demoKey: 'demo-teacher-01',
    name: 'Mrs. Kavita Deshmukh',
    email: 'teacher.primary@example.test',
    phone: '+91 9000010001',
    assignedClasses: ['1st', '2nd', '3rd'],
    assignedSubjects: ['English', 'Hindi', 'Mathematics', 'Environmental Studies'],
  },
  {
    demoKey: 'demo-teacher-02',
    name: 'Mr. Arvind Kulkarni',
    email: 'teacher.middle@example.test',
    phone: '+91 9000010002',
    assignedClasses: ['4th', '5th', '6th'],
    assignedSubjects: ['Mathematics', 'Science', 'Hindi', 'Environmental Studies'],
  },
  {
    demoKey: 'demo-teacher-03',
    name: 'Ms. Sunita Banerjee',
    email: 'teacher.secondary@example.test',
    phone: '+91 9000010003',
    assignedClasses: ['7th', '8th'],
    assignedSubjects: ['Science', 'Social Science', 'Computer Science'],
  },
  {
    demoKey: 'demo-teacher-04',
    name: 'Mr. Rajeshwar Nair',
    email: 'teacher.senior@example.test',
    phone: '+91 9000010004',
    assignedClasses: ['9th', '10th'],
    assignedSubjects: ['Mathematics', 'Science', 'Information Technology'],
  },
];

function buildMultiChildLookup() {
  const map = new Map();
  MULTI_CHILD_FAMILIES.forEach((fam, famIdx) => {
    const [demoKey, guardianName, relationship, children] = fam;
    children.forEach(([cls, roll]) => {
      map.set(`${cls}:${roll}`, {
        demoKey,
        guardianName,
        relationship,
        email: `parent.family${String(famIdx + 1).padStart(2, '0')}@example.test`,
        phone: `+91 90000900${String(famIdx + 1).padStart(2, '0')}`,
      });
    });
  });
  return map;
}

function getDemoFeeBreakdown(amountInr) {
  const total = Math.max(100, Math.round(Number(amountInr) || 5000));
  const tuition = Math.round(total * 0.7);
  const labLib = Math.round(total * 0.2);
  const activity = Math.max(0, total - tuition - labLib);
  return {
    total,
    components: [
      { name: 'Annual Tuition Fee', amount: tuition },
      { name: 'Library & Activity Fee', amount: labLib },
      { name: 'Examination & Sports Fee', amount: activity },
    ],
  };
}

function letterGradeFromMarks(marks) {
  if (marks >= 90) return 'A+';
  if (marks >= 80) return 'A';
  if (marks >= 70) return 'B';
  if (marks >= 60) return 'C';
  if (marks >= 50) return 'D';
  return 'E';
}

async function seedDemoDataset({ resetDemo = false, defaultFeeAmountInr = null, quiet = false } = {}) {
  const log = (...args) => {
    if (!quiet) console.log(...args);
  };

  if (resetDemo) {
    await Promise.all([
      Payment.deleteMany({ isDemo: true }),
      Refund.deleteMany({ isDemo: true }),
      Invoice.deleteMany({ isDemo: true }),
      FeeStructure.deleteMany({ isDemo: true }),
      Attendance.deleteMany({ isDemo: true }),
      Grade.deleteMany({ isDemo: true }),
      SchoolClass.deleteMany({ isDemo: true }),
      Student.deleteMany({ isDemo: true }),
      User.deleteMany({ isDemo: true }),
    ]);
  }

  const configuredFee = Number(defaultFeeAmountInr || process.env.DEMO_DEFAULT_FEE_AMOUNT_INR || 5000);
  const feeBreakdown = getDemoFeeBreakdown(configuredFee);
  const academicYear = DEFAULT_ACADEMIC_YEAR;
  // Generate an unguessable per-run hash once for demo-only records so 195 demo accounts seed in <2s
  const demoPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 6);

  async function insertDemoUser(fields) {
    const inserted = await User.collection.insertOne({
      ...fields,
      password: demoPasswordHash,
      status: 'Active',
      isDemo: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return User.findById(inserted.insertedId);
  }

  // 1. Ensure Demo Admin
  let demoAdmin = await User.findOne({ demoKey: 'demo-admin-01' });
  if (!demoAdmin) {
    demoAdmin = await insertDemoUser({
      demoKey: 'demo-admin-01',
      name: 'Demo Administrator',
      email: 'demo.admin@example.test',
      role: 'admin',
      phone: '+91 9000000001',
      linkedStudentIds: [],
      assignedClasses: [],
      assignedSubjects: [],
    });
  }

  // 2. Ensure Demo Teachers
  const teacherByClass = new Map();
  const demoTeachers = [];
  for (const spec of DEMO_TEACHER_SPECS) {
    let t = await User.findOne({ demoKey: spec.demoKey });
    if (!t) {
      t = await insertDemoUser({
        demoKey: spec.demoKey,
        name: spec.name,
        email: spec.email,
        role: 'teacher',
        phone: spec.phone,
        linkedStudentIds: [],
        assignedClasses: spec.assignedClasses,
        assignedSubjects: spec.assignedSubjects,
      });
    }
    demoTeachers.push(t);
    spec.assignedClasses.forEach((clsName) => teacherByClass.set(clsName, t));
  }

  // 3. Ensure FeeSettings exists cleanly with default UPI ID & QR code (idempotent)
  await ensureDefaultFeeSettings({
    uploadedBy: demoAdmin._id,
    schoolName: 'StuManSys — Student Management System',
    schoolAddress: 'Academic Campus, Sector 14',
    schoolPhone: '+91-90000-00000',
    schoolEmail: 'accounts@example.test',
    upgradeUninitialized: true,
  });

  // 4. Ensure Classes 1st–10th + Fee Structures
  const classFeeStructureMap = new Map();
  for (const level of CLASS_LEVELS) {
    const className = ORDINAL_MAP[level];
    const assignedTeacher = teacherByClass.get(className);
    const classDemoKey = `demo-class-${String(level).padStart(2, '0')}`;
    await SchoolClass.findOneAndUpdate(
      { demoKey: classDemoKey },
      {
        $setOnInsert: {
          demoKey: classDemoKey,
          classLevel: level,
          className,
          academicYear,
          sections: ['A', 'B'],
          subjects: getDefaultSubjectsForClass(level),
          classTeacherAssignments: [
            { section: 'A', teacherId: assignedTeacher?._id || null },
            { section: 'B', teacherId: assignedTeacher?._id || null },
          ],
          isDemo: true,
        },
      },
      { upsert: true, new: true }
    );

    const structDemoKey = `demo-struct-c${String(level).padStart(2, '0')}`;
    let struct = await FeeStructure.findOne({ demoKey: structDemoKey });
    if (!struct) {
      struct = await FeeStructure.create({
        demoKey: structDemoKey,
        name: `Demo Annual Fee — Class ${className}`,
        description: `Configurable annual tuition & activity package for Class ${className}`,
        academicYear,
        applicableClasses: [className],
        feeComponents: feeBreakdown.components,
        totalAmount: feeBreakdown.total,
        paymentSchedule: 'Annual',
        dueDate: new Date(Date.now() + 25 * 24 * 60 * 60 * 1000),
        isActive: true,
        isDemo: true,
        createdBy: demoAdmin._id,
      });
    }
    classFeeStructureMap.set(level, struct);
  }

  // 5. Generate 100 Demo Students (10 per Class 1st–10th) + Linked Parents + Student Users + 100 Unpaid Invoices
  const multiChildLookup = buildMultiChildLookup();
  const parentUserMap = new Map(); // demoKey -> User doc
  const createdStudentsByClass = new Map();
  let studentOrdinal = 0;

  for (const level of CLASS_LEVELS) {
    const className = ORDINAL_MAP[level];
    const classTeacher = teacherByClass.get(className);
    const struct = classFeeStructureMap.get(level);
    const classStudents = [];

    for (let roll = 1; roll <= 10; roll += 1) {
      studentOrdinal += 1;
      const section = roll <= 5 ? 'A' : 'B';
      const isMale = studentOrdinal % 2 === 1;
      const firstPool = isMale ? FIRST_NAMES_M : FIRST_NAMES_F;
      const firstName = firstPool[(studentOrdinal * 3 + level) % firstPool.length];
      const multiMeta = multiChildLookup.get(`${level}:${roll}`);
      const lastName = multiMeta
        ? multiMeta.guardianName.split(' ').slice(-1)[0]
        : LAST_NAMES[(studentOrdinal + level * 2) % LAST_NAMES.length];
      const fullName = `${firstName} ${lastName}`;

      const studentDemoKey = `demo-student-c${String(level).padStart(2, '0')}-${String(roll).padStart(2, '0')}`;
      const admissionNumber = `ADM-2026-${String(level).padStart(2, '0')}${String(roll).padStart(2, '0')}`;
      const dobYear = 2026 - (level + 5);
      const dobMonth = (studentOrdinal % 12);
      const dobDay = ((roll * 2 + level) % 27) + 1;
      const dateOfBirth = new Date(Date.UTC(dobYear, dobMonth, dobDay));
      const phoneDigits = `9000${String(level).padStart(2, '0')}${String(roll + 10).padStart(4, '0')}`;
      const cityAddr = `${10 + studentOrdinal} ${(multiMeta ? 'Green Park' : 'Model Town')}, ${
        CITIES[studentOrdinal % CITIES.length]
      }`;

      const parentKey = multiMeta ? multiMeta.demoKey : `demo-parent-c${String(level).padStart(2, '0')}-${String(roll).padStart(2, '0')}`;
      const guardianName = multiMeta
        ? multiMeta.guardianName
        : `${GUARDIAN_MALE_FIRST[(studentOrdinal + roll) % GUARDIAN_MALE_FIRST.length]} ${lastName}`;
      const guardianRelationship = multiMeta ? multiMeta.relationship : 'Father';
      const guardianEmail = multiMeta ? multiMeta.email : `parent.c${level}r${roll}@example.test`;
      const guardianPhone = multiMeta ? multiMeta.phone : `+91 9001${String(level).padStart(2, '0')}${String(roll + 10).padStart(4, '0')}`;

      // Upsert Parent User idempotently
      let parentUser = parentUserMap.get(parentKey) || (await User.findOne({ demoKey: parentKey }));
      if (!parentUser) {
        parentUser = await insertDemoUser({
          demoKey: parentKey,
          name: guardianName,
          email: guardianEmail,
          role: 'parent',
          phone: guardianPhone,
          linkedStudentIds: [],
          assignedClasses: [],
          assignedSubjects: [],
        });
      }
      parentUserMap.set(parentKey, parentUser);

      // Upsert Student record idempotently
      let studentDoc = await Student.findOne({ demoKey: studentDemoKey });
      if (!studentDoc) {
        studentDoc = await Student.create({
          demoKey: studentDemoKey,
          studentId: admissionNumber,
          admissionNumber,
          rollNumber: roll,
          fullName,
          email: `student.c${level}r${String(roll).padStart(2, '0')}@example.test`,
          phone: `+91 ${phoneDigits}`,
          dateOfBirth,
          age: level + 5,
          gender: isMale ? 'Male' : 'Female',
          address: cityAddr,
          classLevel: level,
          className,
          course: className,
          section,
          academicYear,
          admissionDate: new Date(Date.UTC(2026, 3, 1)),
          enrollmentDate: new Date(Date.UTC(2026, 3, 1)),
          classTeacherId: classTeacher?._id || null,
          status: 'Active',
          guardianName,
          guardianRelationship,
          guardianPhone,
          guardianEmail,
          emergencyContact: guardianPhone,
          parentUserIds: [parentUser._id],
          isDemo: true,
        });
      }

      // Ensure Parent linkedStudentIds contains this student without duplicates
      await User.findByIdAndUpdate(parentUser._id, {
        $addToSet: { linkedStudentIds: studentDoc._id },
      });

      // Upsert Student portal account (1:1 linked)
      const stuUserKey = `demo-stuuser-c${String(level).padStart(2, '0')}-${String(roll).padStart(2, '0')}`;
      let stuUser = await User.findOne({ demoKey: stuUserKey });
      if (!stuUser) {
        stuUser = await insertDemoUser({
          demoKey: stuUserKey,
          name: fullName,
          email: `portal.c${level}r${String(roll).padStart(2, '0')}@example.test`,
          role: 'student',
          phone: `+91 ${phoneDigits}`,
          linkedStudentIds: [studentDoc._id],
          assignedClasses: [],
          assignedSubjects: [],
        });
      }
      if (!studentDoc.studentUserId || String(studentDoc.studentUserId) !== String(stuUser._id)) {
        await Student.findByIdAndUpdate(studentDoc._id, {
          $set: { studentUserId: stuUser._id },
          $addToSet: { parentUserIds: parentUser._id },
        });
      }

      // Ensure 1 Unpaid Invoice exists for this student (NEVER create fake pending payments!)
      const invDemoKey = `demo-inv-c${String(level).padStart(2, '0')}-${String(roll).padStart(2, '0')}`;
      const existingInv = await Invoice.findOne({ demoKey: invDemoKey });
      if (!existingInv) {
        const invSeq = await Counter.getNextSequence('invoice-2026');
        await Invoice.create({
          demoKey: invDemoKey,
          invoiceNumber: `INV-2026-${String(invSeq).padStart(5, '0')}`,
          studentId: studentDoc._id,
          feeStructureId: struct._id,
          title: struct.name,
          description: struct.description,
          academicYear,
          billingPeriod: 'Annual',
          feeComponents: struct.feeComponents,
          totalAmount: struct.totalAmount,
          discountAmount: 0,
          lateFeeAmount: 0,
          paidAmount: 0,
          refundedAmount: 0,
          balanceAmount: struct.totalAmount,
          dueDate: struct.dueDate,
          status: 'Unpaid',
          notes: `Initial demo invoice for ${fullName} (Class ${className}-${section})`,
          isDemo: true,
          createdBy: demoAdmin._id,
        });
      }

      classStudents.push(studentDoc);
    }

    createdStudentsByClass.set(level, classStudents);

    // Seed initial Attendance per Section A & B cleanly
    const todayStr = new Date().toISOString().split('T')[0];
    for (const sec of ['A', 'B']) {
      const secStudents = classStudents.filter((s) => s.section === sec);
      const attExisting = await Attendance.findOne({
        course: className,
        section: sec,
        date: todayStr,
        isDemo: true,
      });
      if (!attExisting && secStudents.length > 0) {
        await Attendance.create({
          classLevel: level,
          className,
          course: className,
          section: sec,
          academicYear,
          date: todayStr,
          isDemo: true,
          updatedBy: classTeacher?.email || demoAdmin.email,
          records: secStudents.map((s, idx) => ({
            studentId: s.studentId,
            rollNumber: s.rollNumber,
            status: idx === 4 && level % 2 === 0 ? 'Absent' : idx === 3 && level % 3 === 0 ? 'Late' : 'Present',
          })),
        });
      }
    }

    // Seed Term 1 Sample Examination Marks cleanly for report cards (for first 3 subjects in class)
    const classSubjects = getDefaultSubjectsForClass(level).slice(0, 3);
    for (const stu of classStudents) {
      for (let subIdx = 0; subIdx < classSubjects.length; subIdx += 1) {
        const subject = classSubjects[subIdx];
        const existsGrade = await Grade.findOne({
          studentId: stu.studentId,
          subject,
          semester: 'Term 1',
          isDemo: true,
        });
        if (!existsGrade) {
          const score = 68 + ((stu.rollNumber * 7 + level * 5 + subIdx * 9) % 30);
          await Grade.create({
            studentId: stu.studentId,
            classLevel: level,
            className,
            section: stu.section,
            academicYear,
            subject,
            examTerm: 'Term 1',
            semester: 'Term 1',
            marks: score,
            maxMarks: 100,
            grade: String(score),
            comments: `Term 1 assessment (${letterGradeFromMarks(score)})`,
            isDemo: true,
            createdBy: classTeacher?.email || demoAdmin.email,
          });
        }
      }
    }
  }

  const demoStudentCount = await Student.countDocuments({ isDemo: true });
  const demoInvoiceCount = await Invoice.countDocuments({ isDemo: true });
  const demoParentCount = await User.countDocuments({ isDemo: true, role: 'parent' });
  const demoTeacherCount = await User.countDocuments({ isDemo: true, role: 'teacher' });

  log(
    `✅ Demo dataset ready: ${demoStudentCount} students (Classes 1st–10th), ${demoTeacherCount} teachers, ${demoParentCount} parents, ${demoInvoiceCount} invoices.`
  );

  return {
    demoStudentCount,
    demoInvoiceCount,
    demoParentCount,
    demoTeacherCount,
    defaultFeeAmount: feeBreakdown.total,
  };
}

let _demoReadyPromise = null;

/**
 * Ensures the connected database has the complete 100-student demo dataset
 * and default UPI QR fee settings ready (safe & memoized across cold starts).
 */
async function ensureDemoDataReady({ quiet = false } = {}) {
  if (mongoose.connection.readyState !== 1) return null;
  if (!_demoReadyPromise) {
    _demoReadyPromise = (async () => {
      const [hasAdmin, demoStudentCount] = await Promise.all([
        User.exists({ demoKey: 'demo-admin-01' }),
        Student.countDocuments({ isDemo: true }),
      ]);
      if (!hasAdmin || demoStudentCount < 100) {
        await Promise.allSettled([
          User.syncIndexes(),
          Student.syncIndexes(),
          SchoolClass.syncIndexes(),
          FeeStructure.syncIndexes(),
          Invoice.syncIndexes(),
          Payment.syncIndexes(),
          Attendance.syncIndexes(),
        ]);
        return await seedDemoDataset({ quiet });
      }
      await ensureDefaultFeeSettings({ upgradeUninitialized: true });
      return { alreadyReady: true, demoStudentCount };
    })().catch((err) => {
      _demoReadyPromise = null;
      throw err;
    });
  }
  return _demoReadyPromise;
}

async function runCli() {
  const demoStatus = getDemoModeStatus(process.env);
  const uri = process.env.MONGO_DEMO_URI || process.env.MONGO_URI;
  if (!uri) {
    console.error('❌ Set MONGO_DEMO_URI or MONGO_URI in backend/.env before running npm run seed:demo');
    process.exit(1);
  }
  if (!demoStatus.enabled) {
    console.error('🚫 BLOCKED:', demoStatus.blockReasons.join(' ') || 'Demo mode is disabled.');
    process.exit(1);
  }

  const resetDemo = process.argv.includes('--reset');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  await Promise.all([
    User.syncIndexes(),
    Student.syncIndexes(),
    SchoolClass.syncIndexes(),
    FeeStructure.syncIndexes(),
    Invoice.syncIndexes(),
    Payment.syncIndexes(),
    Attendance.syncIndexes(),
  ]);

  const summary = await seedDemoDataset({ resetDemo });
  console.log('📊 Seed Summary:', { ...summary, demoModeAllowed: demoStatus.enabled });
  await mongoose.disconnect();
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('Demo seed failed:', err);
    process.exit(1);
  });
}

module.exports = { seedDemoDataset, ensureDemoDataReady };

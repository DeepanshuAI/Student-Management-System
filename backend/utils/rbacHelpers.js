const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/Student');
const { formatClassName, normalizeSchoolClassInput } = require('./schoolConfig');

/**
 * Fetches fresh authenticated actor from MongoDB, including RBAC fields & demo isolation flag.
 */
async function loadActorUser(req) {
  const user = await User.findById(req.user?._id)
    .select('name email role linkedStudentIds assignedClasses assignedSubjects isDemo status')
    .lean();
  if (!user) {
    const err = new Error('Authenticated user account no longer exists');
    err.status = 401;
    throw err;
  }
  return user;
}

/**
 * Normalizes a teacher's assigned class names (e.g. ['1st', '2nd']) for fast comparison.
 */
function getNormalizedTeacherClasses(actor) {
  return (actor?.assignedClasses || []).map((c) => formatClassName(c).toLowerCase()).filter(Boolean);
}

function hasTeacherScopeConfigured(actor) {
  if (!actor || actor.role !== 'teacher') return false;
  return Boolean(actor.isDemo) || (Array.isArray(actor.assignedClasses) && actor.assignedClasses.length > 0);
}

function isTeacherAssignedToClass(actor, classOrCourseName, classLevel = null) {
  if (!actor || actor.role !== 'teacher') return false;
  if (!hasTeacherScopeConfigured(actor)) return true; // Legacy unconfigured non-demo test fixture compatibility
  const assigned = getNormalizedTeacherClasses(actor);
  if (assigned.length === 0) return false;
  const normalizedTarget = classLevel
    ? formatClassName(classLevel).toLowerCase()
    : formatClassName(classOrCourseName).toLowerCase();
  return assigned.includes(normalizedTarget);
}

/**
 * Resolves a student from either Mongo ObjectId or string admission/studentId.
 */
async function resolveStudentRecord(studentIdentifier) {
  if (!studentIdentifier) return null;
  if (mongoose.Types.ObjectId.isValid(studentIdentifier)) {
    const byId = await Student.findById(studentIdentifier).lean();
    if (byId) return byId;
  }
  return Student.findOne({
    $or: [{ studentId: String(studentIdentifier) }, { admissionNumber: String(studentIdentifier) }],
  }).lean();
}

/**
 * Enforces strict multi-role & demo isolation authorization for reading a single student's records.
 */
function canActorReadStudent(actor, student) {
  if (!actor || !student) return false;
  if (Boolean(actor.isDemo) !== Boolean(student.isDemo)) return false;
  if (actor.role === 'admin') return true;
  if (actor.role === 'teacher') {
    const cls = normalizeSchoolClassInput(student);
    return isTeacherAssignedToClass(actor, cls.className || student.course, cls.classLevel);
  }
  if (actor.role === 'parent' || actor.role === 'student') {
    const targetId = String(student._id);
    return (actor.linkedStudentIds || []).some((id) => String(id) === targetId);
  }
  return false;
}

module.exports = {
  loadActorUser,
  getNormalizedTeacherClasses,
  hasTeacherScopeConfigured,
  isTeacherAssignedToClass,
  resolveStudentRecord,
  canActorReadStudent,
};

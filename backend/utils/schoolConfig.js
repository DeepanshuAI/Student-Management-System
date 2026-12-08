const DEFAULT_ACADEMIC_YEAR = '2026-2027';
const DEFAULT_SECTIONS = ['A', 'B'];
const SCHOOL_TERM_OPTIONS = ['Term 1', 'Half Yearly', 'Term 2', 'Annual Exam'];

const CLASS_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const ORDINAL_MAP = {
  1: '1st',
  2: '2nd',
  3: '3rd',
  4: '4th',
  5: '5th',
  6: '6th',
  7: '7th',
  8: '8th',
  9: '9th',
  10: '10th',
};

const SCHOOL_CLASSES = CLASS_LEVELS.map((level) => ({
  level,
  name: ORDINAL_MAP[level],
  displayLabel: `Class ${ORDINAL_MAP[level]}`,
}));

function formatClassName(levelOrName) {
  const level = parseClassLevel(levelOrName);
  if (level && ORDINAL_MAP[level]) return ORDINAL_MAP[level];
  return levelOrName ? String(levelOrName).trim() : '';
}

function parseClassLevel(input) {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= 10) {
    return input;
  }
  const str = String(input).trim();
  const match = str.match(/^(?:class\s*)?(10|[1-9])(?:st|nd|rd|th)?$/i);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return num >= 1 && num <= 10 ? num : null;
}

function getDefaultSubjectsForClass(level) {
  const num = Number(level) || 1;
  if (num <= 2) {
    return ['English', 'Hindi', 'Mathematics', 'Environmental Studies', 'Art & Craft'];
  }
  if (num <= 5) {
    return ['English', 'Hindi', 'Mathematics', 'Environmental Studies', 'Computer Basics'];
  }
  if (num <= 8) {
    return ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Computer Science'];
  }
  return ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Information Technology'];
}

function computeAgeFromDob(dob) {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const m = today.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return Math.max(1, age);
}

/**
 * Normalizes school class fields while preserving backward compatibility
 * for legacy/test queries that reference `course`.
 */
function normalizeSchoolClassInput({ classLevel, className, course } = {}) {
  const rawClass = className || course || '';
  const parsedLevel = parseClassLevel(classLevel !== undefined && classLevel !== null ? classLevel : rawClass);
  const resolvedClassName = parsedLevel ? ORDINAL_MAP[parsedLevel] : (rawClass ? String(rawClass).trim() : '');
  return {
    classLevel: parsedLevel,
    className: resolvedClassName,
    course: resolvedClassName || (course ? String(course).trim() : ''),
  };
}

/**
 * Evaluates whether credential-free DEMO_MODE is permitted safely.
 * Explicitly blocks credential-free demo access in production, when Razorpay Live Mode is active,
 * or when connected to a live production MongoDB Atlas cluster without explicit demo isolation.
 */
function getDemoModeStatus(env = process.env) {
  const demoEnabledFlag = String(env.DEMO_MODE || 'false').trim().toLowerCase() === 'true';
  const nodeEnv = String(env.NODE_ENV || 'development').trim().toLowerCase();
  const rpEnabled = String(env.RAZORPAY_ENABLED || 'false').trim().toLowerCase() === 'true';
  const rpMode = String(env.RAZORPAY_MODE || 'test').trim().toLowerCase();
  const mongoUri = String(env.MONGO_DEMO_URI || env.MONGO_URI || '').trim().toLowerCase();
  const hasDedicatedDemoDb = Boolean(String(env.MONGO_DEMO_URI || '').trim());

  const blockReasons = [];
  if (!demoEnabledFlag) {
    blockReasons.push('DEMO_MODE is disabled.');
  }
  if (nodeEnv === 'production') {
    blockReasons.push('Credential-free demo access is prohibited when NODE_ENV=production.');
  }
  if (rpEnabled && rpMode === 'live') {
    blockReasons.push('Credential-free demo access is blocked while Razorpay Live Mode is enabled.');
  }
  if (mongoUri && /prod|production/i.test(mongoUri) && !hasDedicatedDemoDb) {
    blockReasons.push('Demo access refused against a production database URI without MONGO_DEMO_URI.');
  }

  return {
    requested: demoEnabledFlag,
    enabled: demoEnabledFlag && blockReasons.length === 0,
    hasDedicatedDemoDb,
    blockReasons,
  };
}

function getEffectiveMongoUri(env = process.env) {
  const demoStatus = getDemoModeStatus(env);
  if (demoStatus.enabled && env.MONGO_DEMO_URI) {
    return env.MONGO_DEMO_URI;
  }
  return env.MONGO_URI;
}

module.exports = {
  DEFAULT_ACADEMIC_YEAR,
  DEFAULT_SECTIONS,
  SCHOOL_TERM_OPTIONS,
  CLASS_LEVELS,
  ORDINAL_MAP,
  SCHOOL_CLASSES,
  formatClassName,
  parseClassLevel,
  getDefaultSubjectsForClass,
  computeAgeFromDob,
  normalizeSchoolClassInput,
  getDemoModeStatus,
  getEffectiveMongoUri,
};

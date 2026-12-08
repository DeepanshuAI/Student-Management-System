const { parseClassLevel, computeAgeFromDob } = require('../utils/schoolConfig');

const validateStudent = (req, res, next) => {
  const {
    fullName,
    age,
    dateOfBirth,
    gender,
    email,
    phone,
    address,
    course,
    classLevel,
    className,
    enrollmentDate,
    admissionDate,
    rollNumber,
  } = req.body;
  const errors = [];

  if (!fullName || String(fullName).trim() === '') errors.push('Student full name is required');

  const resolvedAge = age !== undefined && age !== '' ? Number(age) : computeAgeFromDob(dateOfBirth);
  if (!resolvedAge || Number.isNaN(resolvedAge) || resolvedAge < 1 || resolvedAge > 120) {
    errors.push('Valid age or date of birth is required');
  }

  if (!gender || String(gender).trim() === '') errors.push('Gender is required');

  if (!email || String(email).trim() === '') {
    errors.push('Email is required');
  } else {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(String(email).trim())) errors.push('Email must be a valid format');
  }

  if (!phone || String(phone).trim() === '') {
    errors.push('Phone number is required');
  } else {
    const phoneRegex = /^\+91[-\s]?\d{10}$/;
    if (!phoneRegex.test(String(phone).trim())) errors.push('Phone must start with +91 followed by 10 digits');
  }

  if (!address || String(address).trim() === '') errors.push('Address is required');

  const hasClass = Boolean(classLevel || (className && String(className).trim()) || (course && String(course).trim()));
  if (!hasClass) {
    errors.push('Class (1st–10th) is required');
  } else if (classLevel !== undefined && classLevel !== null && classLevel !== '' && !parseClassLevel(classLevel)) {
    errors.push('Class level must be between 1 and 10');
  }

  const resolvedDate = admissionDate || enrollmentDate;
  if (!resolvedDate || String(resolvedDate).trim() === '') {
    errors.push('Admission date is required');
  }

  if (rollNumber !== undefined && rollNumber !== '' && (isNaN(rollNumber) || Number(rollNumber) < 1)) {
    errors.push('Roll number must be a positive number');
  }

  if (errors.length > 0) {
    return res.status(400).json({ message: 'Validation failed', errors });
  }

  next();
};

module.exports = validateStudent;

const crypto = require('crypto');
const multer = require('multer');
const PaymentEvidence = require('../models/PaymentEvidence');

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Inspects file header magic bytes to determine true image format.
 * Prevents extension or Content-Type spoofing.
 */
function detectImageMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

const uploadEvidenceMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    const ext = (file.originalname || '').toLowerCase();
    const hasAllowedExt = /\.(jpe?g|png|webp)$/i.test(ext);
    if (!ALLOWED_MIME_TYPES.includes(mime) || !hasAllowedExt) {
      const err = new Error('Only JPG, JPEG, PNG, and WebP image files are permitted');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

/**
 * Persists validated image bytes in MongoDB (production-safe persistent adapter).
 */
async function storeEvidenceBuffer({ file, purpose, uploadedBy, studentId = null, session = null }) {
  if (!file || !file.buffer) {
    const err = new Error('Uploaded file buffer is missing');
    err.status = 400;
    throw err;
  }

  const detectedMime = detectImageMimeType(file.buffer);
  if (!detectedMime || !ALLOWED_MIME_TYPES.includes(detectedMime)) {
    const err = new Error('Invalid image file content. File signature does not match JPG, PNG, or WebP.');
    err.status = 400;
    throw err;
  }

  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

  const doc = new PaymentEvidence({
    purpose,
    studentId,
    uploadedBy,
    originalName: file.originalname || `upload.${detectedMime.split('/')[1]}`,
    mimeType: detectedMime,
    size: file.buffer.length,
    sha256,
    data: file.buffer,
  });

  await doc.save({ session: session || undefined });
  return doc;
}

async function loadEvidenceById(evidenceId) {
  const doc = await PaymentEvidence.findById(evidenceId).select('+data');
  if (!doc) return null;
  const rawBuffer = Buffer.isBuffer(doc.data)
    ? doc.data
    : doc.data?.buffer
      ? Buffer.from(doc.data.buffer)
      : Buffer.from(doc.data);
  return {
    _id: doc._id,
    mimeType: doc.mimeType,
    originalName: doc.originalName,
    size: doc.size,
    data: rawBuffer,
  };
}

async function deleteEvidenceById(evidenceId, session = null) {
  if (!evidenceId) return;
  await PaymentEvidence.findByIdAndDelete(evidenceId, session ? { session } : {});
}

module.exports = {
  MAX_FILE_SIZE_BYTES,
  ALLOWED_MIME_TYPES,
  detectImageMimeType,
  uploadEvidenceMemory,
  storeEvidenceBuffer,
  loadEvidenceById,
  deleteEvidenceById,
};

import multer from 'multer';

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function validateImageMagicBytes(buffer) {
  if (!buffer || buffer.length < 12) return false;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return true;
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

function fileFilter(_req, file, cb) {
  if (!ALLOWED_MIMES.has(file.mimetype?.toLowerCase())) {
    return cb(new Error('Only JPEG, PNG, and WEBP image files are permitted'));
  }
  cb(null, true);
}

export const uploadPhotoMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB max per photo
    files: 20,
  },
  fileFilter,
});

export const uploadSelfieMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 6 * 1024 * 1024, // 6MB max for selfie/cover
    files: 1,
  },
  fileFilter,
});

export function assertValidImageBuffers(files) {
  for (const file of files) {
    if (!validateImageMagicBytes(file.buffer)) {
      throw new Error(`File "${file.originalname}" failed image signature validation`);
    }
  }
}

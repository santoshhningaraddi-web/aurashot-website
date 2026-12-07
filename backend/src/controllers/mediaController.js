import path from 'path';
import { verifyMediaSignature } from '../utils/tokens.js';
import { LocalSignedStorageProvider } from '../services/storage/localSignedStorage.js';

const localStorage = new LocalSignedStorageProvider();

const MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export async function serveSignedMedia(req, res) {
  try {
    const { key, exp, sig, dl = '' } = req.query;
    const valid = verifyMediaSignature({ key, exp, sig, dl });
    if (!valid) {
      return res.status(403).json({ error: 'Invalid or expired signed media URL' });
    }

    const filePath = localStorage.getFilePath(String(key));
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (dl) {
      const safeName = String(dl).replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    return res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(err.statusCode || 404).json({ error: 'Media object not found' });
      }
    });
  } catch {
    return res.status(400).json({ error: 'Invalid media request' });
  }
}

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { signMediaParams } from '../../utils/tokens.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRIVATE_ROOT = path.resolve(__dirname, '../../../storage/private');

function resolveSafePath(key) {
  const cleanKey = String(key).replace(/\\/g, '/').replace(/^\/+/, '');
  const target = path.resolve(PRIVATE_ROOT, cleanKey);
  if (!target.startsWith(PRIVATE_ROOT + path.sep) && target !== PRIVATE_ROOT) {
    throw new Error('Invalid storage key path');
  }
  return target;
}

export class LocalSignedStorageProvider {
  constructor() {
    this.name = 'local';
  }

  async putObject(key, buffer) {
    const filePath = resolveSafePath(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer);
    return { key, provider: 'local' };
  }

  async getBuffer(key) {
    const filePath = resolveSafePath(key);
    return fs.readFile(filePath);
  }

  getFilePath(key) {
    return resolveSafePath(key);
  }

  async deleteObject(key) {
    if (!key) return;
    try {
      const filePath = resolveSafePath(key);
      await fs.unlink(filePath);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  getSignedUrl(key, options = {}) {
    if (!key) return '';
    return signMediaParams({
      key,
      expiresInSec: options.expiresInSec || 7200,
      downloadName: options.downloadName || '',
    });
  }
}

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

export class PersistentUploadQueue {
  constructor(stateDir = './.agent-state') {
    this.stateDir = path.resolve(stateDir);
    this.stateFile = path.join(this.stateDir, 'uploaded-hashes.json');
    this.uploadedHashes = new Set();
  }

  async init() {
    await fs.mkdir(this.stateDir, { recursive: true });
    try {
      const raw = await fs.readFile(this.stateFile, 'utf8');
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        this.uploadedHashes = new Set(list);
      }
    } catch {
      this.uploadedHashes = new Set();
    }
  }

  async computeFileHash(filePath) {
    const buf = await fs.readFile(filePath);
    return {
      buffer: buf,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    };
  }

  hasUploaded(sha256) {
    return this.uploadedHashes.has(sha256);
  }

  async markUploaded(sha256) {
    this.uploadedHashes.add(sha256);
    const trimmed = Array.from(this.uploadedHashes).slice(-5000);
    await fs.writeFile(this.stateFile, JSON.stringify(trimmed, null, 2), 'utf8');
  }
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { createCameraAdapter } from '../src/adapters/index.js';
import { PersistentUploadQueue } from '../src/utils/uploadQueue.js';

describe('AuraShot DSLR Upload Agent', () => {
  it('supports modular camera adapters (tether-folder, digicamcontrol, gphoto2, simulator)', () => {
    const t = createCameraAdapter('tether-folder');
    const d = createCameraAdapter('digicamcontrol');
    const g = createCameraAdapter('gphoto2');
    const s = createCameraAdapter('simulator');
    assert.equal(t.adapterType, 'tether-folder');
    assert.equal(d.adapterType, 'digicamcontrol');
    assert.equal(g.adapterType, 'gphoto2');
    assert.equal(s.adapterType, 'simulator');
  });

  it('captures simulated DSLR frames and deduplicates via persistent SHA-256 queue', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aurashot-agent-'));
    try {
      const sim = createCameraAdapter('simulator', {
        watchDir: tmpDir,
        intervalMs: 0,
      });
      await sim.connect();

      let captured = null;
      await sim.captureSampleShot(async (evt) => {
        captured = evt;
      });
      assert.ok(captured);
      assert.ok(captured.fileName.endsWith('.jpg'));

      const queue = new PersistentUploadQueue(path.join(tmpDir, 'state'));
      await queue.init();
      const { sha256 } = await queue.computeFileHash(captured.filePath);
      assert.equal(queue.hasUploaded(sha256), false);
      await queue.markUploaded(sha256);
      assert.equal(queue.hasUploaded(sha256), true);

      // Re-loading queue persists uploaded hashes across restarts
      const reloaded = new PersistentUploadQueue(path.join(tmpDir, 'state'));
      await reloaded.init();
      assert.equal(reloaded.hasUploaded(sha256), true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

import fs from 'fs/promises';
import path from 'path';
import chokidar from 'chokidar';
import exifr from 'exifr';
import { BaseCameraAdapter } from './BaseCameraAdapter.js';

const SUPPORTED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const RAW_EXT = new Set(['.cr2', '.cr3', '.nef', '.arw', '.raf', '.orf', '.dng']);

export class TetherFolderAdapter extends BaseCameraAdapter {
  constructor(config = {}) {
    super(config);
    this.watchDir = path.resolve(config.watchDir || './tether-inbox');
    this.watcher = null;
  }

  get adapterType() {
    return 'tether-folder';
  }

  async connect() {
    await fs.mkdir(this.watchDir, { recursive: true });
    this.connected = true;
    return this.getCameraInfo();
  }

  async startWatching(onPhotoCaptured) {
    if (!this.connected) await this.connect();
    this.watching = true;

    this.watcher = chokidar.watch(this.watchDir, {
      persistent: true,
      ignoreInitial: Boolean(this.config.ignoreInitial),
      depth: 2,
      awaitWriteFinish: {
        stabilityThreshold: 700,
        pollInterval: 150,
      },
    });

    this.watcher.on('add', async (filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      if (RAW_EXT.has(ext)) {
        console.log(`[TetherFolder] RAW file detected (${path.basename(filePath)}). Configure camera to RAW+JPEG so web JPEG delivers instantaneously.`);
        return;
      }
      if (!SUPPORTED_EXT.has(ext)) return;

      let detectedCamera = this.cameraModel;
      try {
        const exif = await exifr.parse(filePath, { pick: ['Make', 'Model'] });
        if (exif?.Model) {
          detectedCamera = `${exif.Make ? `${exif.Make} ` : ''}${exif.Model}`.trim();
          this.cameraModel = detectedCamera;
        }
      } catch {
        // Ignore missing EXIF
      }

      await onPhotoCaptured({
        filePath,
        fileName: path.basename(filePath),
        cameraModel: detectedCamera,
        adapterType: this.adapterType,
      });
    });
  }

  async stopWatching() {
    this.watching = false;
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}

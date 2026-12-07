import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import { TetherFolderAdapter } from './TetherFolderAdapter.js';

const execFileAsync = promisify(execFile);

/**
 * libgphoto2 USB Tether Adapter (Linux / macOS / WSL2):
 * Runs `gphoto2 --auto-detect` and `gphoto2 --capture-tethered` into the watch folder.
 */
export class GPhoto2Adapter extends TetherFolderAdapter {
  constructor(config = {}) {
    super(config);
    this.cameraModel = config.cameraName || 'gPhoto2 USB DSLR';
    this.proc = null;
  }

  get adapterType() {
    return 'gphoto2';
  }

  async connect() {
    await super.connect();
    try {
      const { stdout } = await execFileAsync('gphoto2', ['--auto-detect']);
      const lines = stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('Model') && !l.startsWith('---'));
      if (lines.length > 0) {
        this.cameraModel = lines[0].split(/\s{2,}/)[0] || this.cameraModel;
      }
    } catch {
      console.warn('[gPhoto2] gphoto2 binary not detected on PATH. Falling back to watch directory.');
    }
    return this.getCameraInfo();
  }

  async startWatching(onPhotoCaptured) {
    await super.startWatching(onPhotoCaptured);
    try {
      this.proc = spawn('gphoto2', ['--capture-tethered', '--keep', '--force-overwrite'], {
        cwd: this.watchDir,
        stdio: 'ignore',
      });
      this.proc.on('error', () => {
        // Ignore if gphoto2 isn't installed in this environment
      });
    } catch {
      // Directory watch still works
    }
  }

  async stopWatching() {
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
    await super.stopWatching();
  }
}

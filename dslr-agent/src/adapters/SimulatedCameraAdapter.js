import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { BaseCameraAdapter } from './BaseCameraAdapter.js';

export class SimulatedCameraAdapter extends BaseCameraAdapter {
  constructor(config = {}) {
    super(config);
    this.watchDir = path.resolve(config.watchDir || './tether-inbox');
    this.cameraModel = config.cameraName || 'Canon EOS R5 (Simulated)';
    this.intervalMs = Number(config.intervalMs) || 8000;
    this.timer = null;
    this.shotNumber = 1;
  }

  get adapterType() {
    return 'simulator';
  }

  async connect() {
    await fs.mkdir(this.watchDir, { recursive: true });
    this.connected = true;
    return this.getCameraInfo();
  }

  async captureSampleShot(onPhotoCaptured) {
    const seq = String(this.shotNumber++).padStart(4, '0');
    const fileName = `IMG_DSLR_${seq}.jpg`;
    const filePath = path.join(this.watchDir, fileName);

    const palettes = [
      ['#2D1E1A', '#B5834B'],
      ['#182032', '#52709B'],
      ['#2E1928', '#A64D79'],
      ['#152824', '#3E826F'],
    ];
    const [c1, c2] = palettes[this.shotNumber % palettes.length];
    const svg = `
    <svg width="1280" height="853" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${c1}" />
          <stop offset="100%" stop-color="${c2}" />
        </linearGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#bg)" />
      <circle cx="980" cy="220" r="180" fill="rgba(255,255,255,0.08)" />
      <text x="64" y="720" fill="#FAF8F5" font-family="Georgia, serif" font-size="44" font-weight="bold">Live DSLR Capture #${seq}</text>
      <text x="64" y="772" fill="rgba(250,248,245,0.82)" font-family="Arial, sans-serif" font-size="24">${this.cameraModel} • 50mm f/1.4 • ISO 400</text>
    </svg>`;

    const buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
    await fs.writeFile(filePath, buffer);

    await onPhotoCaptured({
      filePath,
      fileName,
      cameraModel: this.cameraModel,
      adapterType: this.adapterType,
    });
  }

  async startWatching(onPhotoCaptured) {
    if (!this.connected) await this.connect();
    this.watching = true;
    await this.captureSampleShot(onPhotoCaptured);
    if (this.intervalMs > 0) {
      this.timer = setInterval(() => {
        if (this.watching) {
          this.captureSampleShot(onPhotoCaptured).catch((err) =>
            console.error('[Simulator] Error capturing shot:', err.message)
          );
        }
      }, this.intervalMs);
    }
  }

  async stopWatching() {
    this.watching = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

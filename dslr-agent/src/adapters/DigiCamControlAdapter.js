import axios from 'axios';
import { TetherFolderAdapter } from './TetherFolderAdapter.js';

/**
 * Windows digiCamControl adapter:
 * Probes digiCamControl's local WebServer (http://127.0.0.1:5513) for USB PTP/MTP DSLR status
 * while watching the digiCamControl session folder for newly written captures.
 */
export class DigiCamControlAdapter extends TetherFolderAdapter {
  constructor(config = {}) {
    super(config);
    this.dccUrl = config.dccUrl || 'http://127.0.0.1:5513';
    this.cameraModel = config.cameraName || 'digiCamControl USB DSLR';
    this.probeTimer = null;
  }

  get adapterType() {
    return 'digicamcontrol';
  }

  async probeCamera() {
    try {
      const res = await axios.get(`${this.dccUrl}/?CMD=GetCameraName`, { timeout: 1500 });
      if (res.data && typeof res.data === 'string' && res.data.trim()) {
        this.cameraModel = res.data.trim();
        this.connected = true;
      }
    } catch {
      // digiCamControl WebServer not active yet; tether folder watcher remains ready
    }
  }

  async connect() {
    await super.connect();
    await this.probeCamera();
    this.probeTimer = setInterval(() => this.probeCamera(), 15000);
    return this.getCameraInfo();
  }

  async disconnect() {
    if (this.probeTimer) {
      clearInterval(this.probeTimer);
      this.probeTimer = null;
    }
    await super.disconnect();
  }
}

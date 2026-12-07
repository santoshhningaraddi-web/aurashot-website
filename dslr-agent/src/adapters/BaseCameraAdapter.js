export class BaseCameraAdapter {
  constructor(config = {}) {
    this.config = config;
    this.cameraModel = config.cameraName || 'Generic Tethered DSLR';
    this.connected = false;
    this.watching = false;
  }

  get adapterType() {
    return 'base';
  }

  async connect() {
    throw new Error('connect() must be implemented by camera adapter');
  }

  async disconnect() {
    this.watching = false;
    this.connected = false;
  }

  async getCameraInfo() {
    return {
      connected: this.connected,
      cameraModel: this.cameraModel,
      adapterType: this.adapterType,
    };
  }

  async startWatching(_onPhotoCaptured) {
    throw new Error('startWatching() must be implemented by camera adapter');
  }

  async stopWatching() {
    this.watching = false;
  }
}

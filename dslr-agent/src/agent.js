import fs from 'fs';
import axios from 'axios';
import FormData from 'form-data';
import { io } from 'socket.io-client';
import pc from 'picocolors';
import { createCameraAdapter } from './adapters/index.js';
import { PersistentUploadQueue } from './utils/uploadQueue.js';

export class DslrUploadAgent {
  constructor(options) {
    this.backendUrl = options.backendUrl.replace(/\/+$/, '');
    this.agentToken = options.agentToken;
    this.adapterType = options.adapterType || 'tether-folder';
    this.watchDir = options.watchDir || './tether-inbox';
    this.cameraName = options.cameraName || '';
    this.album = options.album || 'DSLR Live';
    this.intervalMs = options.intervalMs ?? 8000;
    this.maxRetries = 3;

    this.adapter = createCameraAdapter(this.adapterType, {
      watchDir: this.watchDir,
      cameraName: this.cameraName,
      intervalMs: this.intervalMs,
      ignoreInitial: Boolean(options.ignoreInitial),
    });

    this.queueState = new PersistentUploadQueue(options.stateDir);
    this.pendingQueue = [];
    this.isProcessing = false;
    this.socket = null;
    this.heartbeatTimer = null;
  }

  async start() {
    await this.queueState.init();
    console.log(pc.cyan(`[Agent] Authenticating with ${this.backendUrl}...`));

    const handshake = await axios.get(`${this.backendUrl}/api/agent/handshake`, {
      headers: { 'x-agent-token': this.agentToken },
      timeout: 10000,
    });

    const { agent, event, photographer } = handshake.data;
    console.log(pc.green(`[Agent] Paired successfully!`));
    console.log(`        Device:       ${agent.name}`);
    console.log(`        Photographer: ${photographer.name} (${photographer.studioName || 'Studio'})`);
    console.log(`        Event:        ${event.title} (${event.slug})`);

    const camInfo = await this.adapter.connect();
    console.log(pc.yellow(`[Camera] Adapter "${camInfo.adapterType}" ready (${camInfo.cameraModel})`));
    if (this.adapter.watchDir) {
      console.log(pc.gray(`[Watch]  Monitoring folder: ${this.adapter.watchDir}`));
    }

    this.connectSocket(camInfo);

    await this.adapter.startWatching(async (photoEvent) => {
      this.enqueuePhoto(photoEvent);
    });
  }

  connectSocket(camInfo) {
    this.socket = io(this.backendUrl, {
      auth: { agentToken: this.agentToken },
      reconnection: true,
      reconnectionDelay: 2000,
    });

    this.socket.on('connect', () => {
      console.log(pc.green('[Socket] Real-time uplink connected'));
      this.socket.emit('agent:heartbeat', {
        status: 'connected',
        cameraModel: camInfo.cameraModel,
        adapterType: camInfo.adapterType,
      });
    });

    this.socket.on('disconnect', () => {
      console.log(pc.yellow('[Socket] Real-time uplink disconnected. Retrying...'));
    });

    this.heartbeatTimer = setInterval(async () => {
      const info = await this.adapter.getCameraInfo();
      const status = this.pendingQueue.length > 0 ? 'uploading' : 'connected';
      if (this.socket?.connected) {
        this.socket.emit('agent:heartbeat', {
          status,
          cameraModel: info.cameraModel,
          adapterType: info.adapterType,
        });
      }
    }, 10000);
  }

  enqueuePhoto(photoEvent) {
    this.pendingQueue.push({ ...photoEvent, attempts: 0 });
    this.processQueue().catch((err) => console.error(pc.red('[Queue] Fatal error:'), err.message));
  }

  async processQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.pendingQueue.length > 0) {
      const item = this.pendingQueue.shift();
      try {
        await this.uploadSingle(item);
      } catch (err) {
        item.attempts += 1;
        console.error(
          pc.red(`[Upload Error] ${item.fileName} (attempt ${item.attempts}/${this.maxRetries}): ${err.message}`)
        );
        if (this.socket?.connected) {
          this.socket.emit('agent:upload:error', {
            fileName: item.fileName,
            error: err.message,
          });
        }
        if (item.attempts < this.maxRetries) {
          const backoff = item.attempts * 2000;
          await new Promise((r) => setTimeout(r, backoff));
          this.pendingQueue.unshift(item);
        }
      }
    }

    this.isProcessing = false;
  }

  async uploadSingle(item) {
    const { sha256 } = await this.queueState.computeFileHash(item.filePath);
    if (this.queueState.hasUploaded(sha256)) {
      console.log(pc.gray(`[Skip] ${item.fileName} already uploaded (SHA-256 match)`));
      return;
    }

    const stats = fs.statSync(item.filePath);
    const form = new FormData();
    form.append('photo', fs.createReadStream(item.filePath), item.fileName);
    form.append('album', this.album);
    form.append('cameraModel', item.cameraModel || '');
    form.append('adapterType', item.adapterType || this.adapterType);

    console.log(pc.cyan(`[Uploading] ${item.fileName} (${Math.round(stats.size / 1024)} KB)...`));

    const response = await axios.post(`${this.backendUrl}/api/agent/upload`, form, {
      headers: {
        ...form.getHeaders(),
        'x-agent-token': this.agentToken,
      },
      maxBodyLength: Infinity,
      timeout: 60000,
      onUploadProgress: (progressEvent) => {
        const pct = progressEvent.total
          ? Math.round((progressEvent.loaded / progressEvent.total) * 100)
          : 50;
        if (this.socket?.connected) {
          this.socket.emit('agent:upload:progress', {
            fileName: item.fileName,
            progress: pct,
            loadedBytes: progressEvent.loaded,
            totalBytes: progressEvent.total || stats.size,
            cameraModel: item.cameraModel,
          });
        }
      },
    });

    await this.queueState.markUploaded(sha256);
    if (response.data?.skipped) {
      console.log(pc.gray(`[Deduplicated] ${item.fileName} already exists in event gallery`));
    } else {
      console.log(pc.green(`[Delivered] ${item.fileName} is now live in the event gallery!`));
    }
  }

  async stop() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    await this.adapter.stopWatching();
    await this.adapter.disconnect();
    if (this.socket) this.socket.disconnect();
  }
}

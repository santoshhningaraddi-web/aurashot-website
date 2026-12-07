import { v2 as cloudinary } from 'cloudinary';
import axios from 'axios';
import { env } from '../../config/env.js';

export class CloudinaryStorageProvider {
  constructor() {
    this.name = 'cloudinary';
    cloudinary.config({
      cloud_name: env.cloudinary.cloudName,
      api_key: env.cloudinary.apiKey,
      api_secret: env.cloudinary.apiSecret,
      secure: true,
    });
  }

  async putObject(key, buffer, { mimeType = 'image/jpeg' } = {}) {
    const publicId = key.replace(/\.[^.]+$/, '');
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: 'image',
          type: 'authenticated',
          overwrite: true,
          format: mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg',
        },
        (error, res) => {
          if (error) reject(error);
          else resolve(res);
        }
      );
      stream.end(buffer);
    });
    return { key: result.public_id, provider: 'cloudinary' };
  }

  async getBuffer(key) {
    const url = this.getSignedUrl(key, { expiresInSec: 300 });
    const resp = await axios.get(url, { responseType: 'arraybuffer' });
    return Buffer.from(resp.data);
  }

  async deleteObject(key) {
    if (!key) return;
    try {
      await cloudinary.uploader.destroy(key, { type: 'authenticated', resource_type: 'image' });
    } catch (err) {
      console.error('[Cloudinary] Failed delete:', err.message);
    }
  }

  getSignedUrl(key, { expiresInSec = 7200, downloadName = '' } = {}) {
    if (!key) return '';
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSec;
    const opts = {
      type: 'authenticated',
      sign_url: true,
      secure: true,
      expires_at: expiresAt,
    };
    if (downloadName) {
      opts.flags = `attachment:${downloadName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    }
    return cloudinary.url(key, opts);
  }
}

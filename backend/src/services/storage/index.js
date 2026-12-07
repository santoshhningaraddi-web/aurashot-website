import { env } from '../../config/env.js';
import { LocalSignedStorageProvider } from './localSignedStorage.js';
import { CloudinaryStorageProvider } from './cloudinaryStorage.js';

const localProvider = new LocalSignedStorageProvider();
let cloudinaryProvider = null;

function getCloudinaryProvider() {
  if (!cloudinaryProvider) {
    cloudinaryProvider = new CloudinaryStorageProvider();
  }
  return cloudinaryProvider;
}

export function getStorageProvider(providerName) {
  const chosen = providerName || env.storageProvider;
  if (
    chosen === 'cloudinary' &&
    env.cloudinary.cloudName &&
    env.cloudinary.apiKey &&
    env.cloudinary.apiSecret
  ) {
    return getCloudinaryProvider();
  }
  return localProvider;
}

export function getSignedAssetUrl(key, providerName, options = {}) {
  if (!key) return '';
  return getStorageProvider(providerName).getSignedUrl(key, options);
}

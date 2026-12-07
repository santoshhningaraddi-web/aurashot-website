import axios from 'axios';
import { io } from 'socket.io-client';

const IS_LOCAL_HOST_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i;

function isBrowserOnRemoteOrigin() {
  return (
    typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)
  );
}

function resolveApiBase() {
  const configured = (import.meta.env.VITE_API_URL || '').trim();
  if (!configured) return '/api';
  if (isBrowserOnRemoteOrigin() && IS_LOCAL_HOST_REGEX.test(configured)) {
    return '/api';
  }
  return configured;
}

export function resolveSocketUrl() {
  const configured = (import.meta.env.VITE_SOCKET_URL || '').trim();
  if (!configured) return '';
  if (isBrowserOnRemoteOrigin() && IS_LOCAL_HOST_REGEX.test(configured)) {
    return '';
  }
  return configured;
}

const API_BASE = resolveApiBase();
export const SOCKET_URL = resolveSocketUrl();

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 60000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('aurashot_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getApiErrorMessage(err, fallback = 'An unexpected error occurred') {
  const apiMsg = err?.response?.data?.error;
  if (typeof apiMsg === 'string' && apiMsg.trim()) {
    return apiMsg;
  }
  const status = err?.response?.status;
  if (!err?.response || err?.code === 'ERR_NETWORK' || (status >= 502 && status <= 504)) {
    return 'Cannot reach the AuraShot backend server (port 5000). Ensure the backend is running and try again.';
  }
  if (status === 429) {
    return 'Too many requests. Please wait a moment and try again.';
  }
  return err?.message || fallback;
}

export function resolveMediaUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const origin = API_BASE.startsWith('http') ? API_BASE.replace(/\/api\/?$/, '') : '';
  return `${origin}${url}`;
}

export function createSocketConnection() {
  const token = localStorage.getItem('aurashot_token') || '';
  return io(SOCKET_URL || undefined, {
    auth: token ? { token } : {},
    transports: ['websocket', 'polling'],
  });
}

export function createMobileSocketConnection(mobileToken) {
  return io(SOCKET_URL || undefined, {
    auth: { mobileToken },
    transports: ['websocket', 'polling'],
  });
}

export function formatBytes(bytes = 0) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

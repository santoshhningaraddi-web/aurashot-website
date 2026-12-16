import os from 'os';
import { env } from '../config/env.js';

const VIRTUAL_ADAPTER_REGEX =
  /vethernet|hyper-v|wsl|virtualbox|vbox|vmware|docker|loopback|bluetooth|npcap|tailscale|zerotier|hamachi|tunnel|teredo|isatap/i;
const PREFERRED_ADAPTER_REGEX = /wi-?fi|wlan|wireless|ethernet|en\d+|eth\d+|wlan\d+/i;

export function isLocalHostname(hostname = '') {
  const host = String(hostname || '').trim().toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host === '0.0.0.0';
}

export function isPrivateLanHostname(hostname = '') {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  if (host.endsWith('.local')) return true;

  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = nums;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function scoreInterface(name, address) {
  let score = 0;
  if (PREFERRED_ADAPTER_REGEX.test(name)) score += 50;
  if (/wi-?fi|wlan|wireless/i.test(name)) score += 20;
  if (VIRTUAL_ADAPTER_REGEX.test(name)) score -= 100;

  if (address.startsWith('192.168.')) score += 30;
  else if (address.startsWith('10.')) score += 25;
  else if (isPrivateLanHostname(address)) score += 20;

  // VirtualBox Host-Only default subnet
  if (address.startsWith('192.168.56.')) score -= 60;

  return score;
}

export function getLanIPv4Addresses() {
  let interfaces = {};
  try {
    interfaces = os.networkInterfaces() || {};
  } catch {
    return [];
  }

  const candidates = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const info of addrs) {
      if (!info || info.internal) continue;
      if (info.family !== 'IPv4' && info.family !== 4) continue;
      if (!info.address || info.address.startsWith('169.254.')) continue;
      candidates.push({
        name,
        address: info.address,
        score: scoreInterface(name, info.address),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.map(({ name, address }) => ({ name, address }));
}

export function getPrimaryLanIp() {
  const list = getLanIPv4Addresses();
  return list[0]?.address || null;
}

function parseOriginUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url;
  } catch {
    return null;
  }
}

export function isAllowedCorsOrigin(origin) {
  if (!origin) return true;

  const configured = String(env.clientUrl || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const normalized = origin.replace(/\/+$/, '');
  if (configured.includes(normalized)) return true;

  const parsed = parseOriginUrl(normalized);
  if (!parsed) return false;

  if (env.nodeEnv !== 'production' || process.env.ALLOW_LAN_ORIGINS !== 'false') {
    if (isLocalHostname(parsed.hostname) || isPrivateLanHostname(parsed.hostname)) {
      return true;
    }
  }

  return false;
}

function extractRequestOrigin(req) {
  if (!req) return null;

  const explicitHeader = req.headers?.['x-client-origin'];
  const originHeader = req.headers?.origin;
  const refererHeader = req.headers?.referer;
  const fwdHost = req.headers?.['x-forwarded-host'];
  const fwdProtoRaw = req.headers?.['x-forwarded-proto'];
  const fwdProto = Array.isArray(fwdProtoRaw)
    ? fwdProtoRaw[0]
    : String(fwdProtoRaw || '').split(',')[0].trim();

  if (explicitHeader) {
    const parsed = parseOriginUrl(explicitHeader);
    if (parsed) return parsed;
  }

  if (originHeader) {
    const parsed = parseOriginUrl(originHeader);
    if (parsed) return parsed;
  }

  if (refererHeader) {
    const parsed = parseOriginUrl(refererHeader);
    if (parsed) return parsed;
  }

  if (fwdHost) {
    const host = String(Array.isArray(fwdHost) ? fwdHost[0] : fwdHost).split(',')[0].trim();
    const proto = fwdProto === 'https' ? 'https' : 'http';
    const parsed = parseOriginUrl(`${proto}://${host}`);
    if (parsed) return parsed;
  }

  return null;
}

/**
 * Resolves the browser-accessible client origin for QR codes and share links.
 * Automatically replaces `localhost`/`127.0.0.1` with the laptop's active LAN IPv4
 * so phones scanning the QR code on the same Wi-Fi connect instead of hitting ERR_CONNECTION_REFUSED.
 */
export function resolvePublicClientOrigin(req, explicitOrigin) {
  const lanIp = getPrimaryLanIp();
  const explicitParsed = parseOriginUrl(explicitOrigin);

  if (explicitParsed) {
    if (isLocalHostname(explicitParsed.hostname) && lanIp) {
      explicitParsed.hostname = lanIp;
    }
    return explicitParsed.origin.replace(/\/+$/, '');
  }

  const envUrl = String(env.clientUrl || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  const envParsed = parseOriginUrl(envUrl);

  // Respect explicit non-local production/custom CLIENT_URL in .env
  if (envParsed && !isLocalHostname(envParsed.hostname)) {
    return envParsed.origin.replace(/\/+$/, '');
  }

  const reqOrigin = extractRequestOrigin(req);
  if (reqOrigin) {
    if (!isLocalHostname(reqOrigin.hostname)) {
      return reqOrigin.origin.replace(/\/+$/, '');
    }
    if (lanIp && env.nodeEnv !== 'test') {
      reqOrigin.hostname = lanIp;
      return reqOrigin.origin.replace(/\/+$/, '');
    }
    return reqOrigin.origin.replace(/\/+$/, '');
  }

  if (envParsed && isLocalHostname(envParsed.hostname) && lanIp && env.nodeEnv !== 'test') {
    envParsed.hostname = lanIp;
    return envParsed.origin.replace(/\/+$/, '');
  }

  return (envParsed?.origin || envUrl).replace(/\/+$/, '');
}

export function resolveBrowserClientOrigin(req) {
  const envUrl = String(env.clientUrl || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  const envParsed = parseOriginUrl(envUrl);

  if (envParsed && !isLocalHostname(envParsed.hostname)) {
    return envParsed.origin.replace(/\/+$/, '');
  }

  const reqOrigin = extractRequestOrigin(req);
  if (reqOrigin) {
    return reqOrigin.origin.replace(/\/+$/, '');
  }

  return (envParsed?.origin || envUrl).replace(/\/+$/, '');
}

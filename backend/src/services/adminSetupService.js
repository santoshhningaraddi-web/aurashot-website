import crypto from 'crypto';
import { env } from '../config/env.js';

let runtimeOwnerToken = '';

function safeConstantEqual(a = '', b = '') {
  const strA = String(a || '').trim();
  const strB = String(b || '').trim();
  if (!strA || !strB) return false;
  const hashA = crypto.createHash('sha256').update(strA).digest();
  const hashB = crypto.createHash('sha256').update(strB).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Generates an ephemeral, non-hardcoded cryptographic Owner Authorization Token
 * at startup whenever no administrator exists yet and no ADMIN_SETUP_KEY is set
 * in environment variables.
 */
export function ensureRuntimeOwnerToken(adminExists = false) {
  if (adminExists || env.adminSetupKey) {
    return '';
  }
  if (!runtimeOwnerToken) {
    runtimeOwnerToken = `OWNER-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
  }
  return runtimeOwnerToken;
}

export function clearRuntimeOwnerToken() {
  runtimeOwnerToken = '';
}

export function isOwnerSetupConfigured() {
  return Boolean(env.adminSetupKey || runtimeOwnerToken);
}

/**
 * Verifies that the caller holds the server-configured owner setup key (or the
 * ephemeral boot-time owner token printed to the backend console) and, if
 * ADMIN_OWNER_EMAIL is set, matches the designated owner email.
 */
export function verifyOwnerSetupAuthorization({ setupKey, email }) {
  const configuredKey = env.adminSetupKey || runtimeOwnerToken;
  if (!configuredKey) {
    return {
      ok: false,
      status: 503,
      error:
        'First-time owner setup authorization is unavailable on this server. Configure ADMIN_SETUP_KEY or restart the server to generate a boot-time owner token.',
    };
  }

  if (!safeConstantEqual(setupKey, configuredKey)) {
    return {
      ok: false,
      status: 403,
      error:
        'Unauthorized: Invalid Website Owner Setup Key. Obtain ADMIN_SETUP_KEY from server configuration or the boot-time token shown in the backend terminal.',
    };
  }

  if (env.adminOwnerEmail) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || normalizedEmail !== env.adminOwnerEmail) {
      return {
        ok: false,
        status: 403,
        error:
          'Unauthorized: Only the designated website owner email (ADMIN_OWNER_EMAIL) may complete First-Time Admin Setup.',
      };
    }
  }

  return { ok: true };
}

const INDIAN_MOBILE_E164_REGEX = /^\+91[6-9]\d{9}$/;
const INTERNATIONAL_E164_REGEX = /^\+[1-9]\d{6,14}$/;
const COUNTRY_CODE_REGEX = /^\+[1-9]\d{0,3}$/;

/**
 * Normalizes a mobile number with country code into strict E.164 format (+<country><digits>).
 * - Accepts any valid international E.164 number (e.g. "+14155552671", "+44 7911 123456", "+91 9876543210").
 * - Enforces Indian mobile subscriber rules (+91 followed by 10 digits starting with 6-9) when +91 is used.
 * - When no "+" prefix is provided:
 *   - Accepts 10-digit Indian mobile numbers starting with 6-9 (or "91" + 10 digits) when defaultCountryCode is empty or "+91".
 *   - Combines with explicit defaultCountryCode (e.g. "+1", "+44", "+971") if supplied.
 * Returns "" for blank input, or null for invalid numbers.
 */
export function normalizeMobileNumber(rawInput, defaultCountryCode = '') {
  if (rawInput === undefined || rawInput === null) return '';
  const cleaned = String(rawInput).trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';

  let candidate = cleaned;
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  }

  let normalized = '';
  if (candidate.startsWith('+')) {
    normalized = candidate;
  } else {
    const cleanCode = String(defaultCountryCode || '').trim().replace(/[\s\-().]/g, '');
    const validCode = COUNTRY_CODE_REGEX.test(cleanCode) ? cleanCode : '';

    if (!validCode || validCode === '+91') {
      if (/^91[6-9]\d{9}$/.test(candidate)) {
        normalized = `+${candidate}`;
      } else if (/^0[6-9]\d{9}$/.test(candidate)) {
        normalized = `+91${candidate.slice(1)}`;
      } else if (/^[6-9]\d{9}$/.test(candidate)) {
        normalized = `+91${candidate}`;
      } else {
        return null;
      }
    } else {
      const codeDigits = validCode.slice(1);
      const localDigits = candidate.startsWith('0') && candidate.length >= 8 ? candidate.slice(1) : candidate;
      if (!/^\d{5,14}$/.test(localDigits)) {
        return null;
      }
      if (localDigits.startsWith(codeDigits) && localDigits.length >= codeDigits.length + 7) {
        normalized = `+${localDigits}`;
      } else {
        normalized = `${validCode}${localDigits}`;
      }
    }
  }

  if (!INTERNATIONAL_E164_REGEX.test(normalized)) {
    return null;
  }
  if (normalized.startsWith('+91') && !INDIAN_MOBILE_E164_REGEX.test(normalized)) {
    return null;
  }
  return normalized;
}

export function isValidMobileNumber(rawInput, defaultCountryCode = '') {
  const normalized = normalizeMobileNumber(rawInput, defaultCountryCode);
  return Boolean(normalized && INTERNATIONAL_E164_REGEX.test(normalized));
}

export function isIndianMobile(rawInput) {
  const normalized = normalizeMobileNumber(rawInput);
  return Boolean(normalized && INDIAN_MOBILE_E164_REGEX.test(normalized));
}

export function normalizeIndianMobile(rawInput) {
  const normalized = normalizeMobileNumber(rawInput, '+91');
  if (normalized === '') return '';
  return normalized && INDIAN_MOBILE_E164_REGEX.test(normalized) ? normalized : null;
}

export function isValidIndianMobile(rawInput) {
  const normalized = normalizeIndianMobile(rawInput);
  return Boolean(normalized && INDIAN_MOBILE_E164_REGEX.test(normalized));
}

export function maskEmail(email) {
  const [local = '', domain = ''] = String(email).split('@');
  if (!domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

export function maskMobileNumber(phone) {
  const clean = normalizeMobileNumber(phone);
  if (!clean) return '+***********';
  if (clean.startsWith('+91') && clean.length === 13) {
    return `+91 ${clean.slice(3, 5)}******${clean.slice(-2)}`;
  }
  const head = clean.slice(0, Math.min(5, clean.length - 2));
  const tail = clean.slice(-2);
  const maskedLen = Math.max(4, clean.length - head.length - tail.length);
  return `${head}${'*'.repeat(maskedLen)}${tail}`;
}

export function maskIndianMobile(phone) {
  return maskMobileNumber(phone);
}

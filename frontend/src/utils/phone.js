const INDIAN_MOBILE_E164_REGEX = /^\+91[6-9]\d{9}$/;
const INTERNATIONAL_E164_REGEX = /^\+[1-9]\d{6,14}$/;

export const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)', short: 'IN +91', placeholder: '9876543210' },
  { code: '+1', label: 'USA / Canada (+1)', short: 'US +1', placeholder: '4155552671' },
  { code: '+44', label: 'United Kingdom (+44)', short: 'UK +44', placeholder: '7911123456' },
  { code: '+971', label: 'UAE (+971)', short: 'AE +971', placeholder: '501234567' },
  { code: '+65', label: 'Singapore (+65)', short: 'SG +65', placeholder: '81234567' },
  { code: '+61', label: 'Australia (+61)', short: 'AU +61', placeholder: '412345678' },
  { code: '+49', label: 'Germany (+49)', short: 'DE +49', placeholder: '15123456789' },
  { code: '+33', label: 'France (+33)', short: 'FR +33', placeholder: '612345678' },
  { code: '+81', label: 'Japan (+81)', short: 'JP +81', placeholder: '9012345678' },
  { code: '+966', label: 'Saudi Arabia (+966)', short: 'SA +966', placeholder: '501234567' },
  { code: '+60', label: 'Malaysia (+60)', short: 'MY +60', placeholder: '123456789' },
  { code: 'CUSTOM', label: 'Other Country (+)', short: 'Other +', placeholder: '+CCXXXXXXXXXX' },
];

/**
 * Validates and normalizes any international mobile number with country code (including +91 India)
 * into E.164 format (+<country><digits>).
 */
export function normalizeMobileInput(rawValue, countryCode = '+91') {
  const cleaned = String(rawValue || '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    return { valid: false, normalized: '', error: 'Mobile number is required' };
  }

  let candidate = cleaned;
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  }

  let normalized = '';
  if (candidate.startsWith('+')) {
    normalized = candidate;
  } else if (countryCode === 'CUSTOM' || !countryCode) {
    return {
      valid: false,
      normalized: '',
      error: 'Include a valid country code starting with + (e.g. +919876543210 or +14155552671).',
    };
  } else if (countryCode === '+91') {
    if (/^91[6-9]\d{9}$/.test(candidate)) {
      normalized = `+${candidate}`;
    } else if (/^0[6-9]\d{9}$/.test(candidate)) {
      normalized = `+91${candidate.slice(1)}`;
    } else if (/^[6-9]\d{9}$/.test(candidate)) {
      normalized = `+91${candidate}`;
    } else {
      return {
        valid: false,
        normalized: '',
        error: 'Enter a valid 10-digit Indian mobile number starting with 6–9 (for +91).',
      };
    }
  } else {
    const codeDigits = countryCode.replace(/^\+/, '');
    const localDigits = candidate.startsWith('0') && candidate.length >= 8 ? candidate.slice(1) : candidate;
    if (!/^\d{5,14}$/.test(localDigits)) {
      return {
        valid: false,
        normalized: '',
        error: `Enter a valid mobile number for ${countryCode}.`,
      };
    }
    normalized =
      localDigits.startsWith(codeDigits) && localDigits.length >= codeDigits.length + 7
        ? `+${localDigits}`
        : `${countryCode}${localDigits}`;
  }

  if (!INTERNATIONAL_E164_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a valid mobile number with country code (7–15 digits in E.164 format).',
    };
  }

  if (normalized.startsWith('+91') && !INDIAN_MOBILE_E164_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized: '',
      error: 'Indian mobile numbers (+91) must have 10 digits starting with 6–9.',
    };
  }

  return { valid: true, normalized, error: '' };
}

export function normalizeIndianMobileInput(rawValue) {
  return normalizeMobileInput(rawValue, '+91');
}

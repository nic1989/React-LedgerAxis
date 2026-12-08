export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const TAN_REGEX = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
export const LLPIN_REGEX = /^[A-Z]{3}-[0-9]{4}$/;
export const PHONE_REGEX = /^(\+?\d{1,3}[\s-]?)?[6-9]\d{9}$|^\+?[0-9\s-]{8,16}$/;

export function validateEmail(email: string): string | null {
  const clean = email.trim();
  if (!clean) return 'Email address is required.';
  if (clean.length > 160) return 'Email must be 160 characters or fewer.';
  if (!EMAIL_REGEX.test(clean)) return 'Enter a valid email address (e.g. name@firm.in).';
  return null;
}

export interface PasswordChecks {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordChecks {
  return {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };
}

export function validateSignupPassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  const checks = evaluatePasswordStrength(password);
  if (!checks.minLength) return 'Password must be at least 8 characters long.';
  if (!checks.hasUpper) return 'Include at least one uppercase letter (A–Z).';
  if (!checks.hasLower) return 'Include at least one lowercase letter (a–z).';
  if (!checks.hasNumber) return 'Include at least one number (0–9).';
  if (!checks.hasSpecial) return 'Include at least one special character (e.g. !@#$%).';
  return null;
}

export function validateSigninPassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 6) return 'Password must be at least 6 characters.';
  return null;
}

export function validateFullName(name: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Full name is required.';
  if (clean.length < 2) return 'Enter at least 2 characters.';
  if (clean.length > 80) return 'Name must be 80 characters or fewer.';
  return null;
}

export function validateOptionalPan(pan: string): string | null {
  const clean = pan.trim().toUpperCase();
  if (!clean) return null;
  if (!PAN_REGEX.test(clean)) {
    return 'Invalid PAN format (expected 10 chars, e.g. AABCM4821K).';
  }
  return null;
}

export function validateOptionalTan(tan: string): string | null {
  const clean = tan.trim().toUpperCase();
  if (!clean) return null;
  if (!TAN_REGEX.test(clean)) {
    return 'Invalid TAN format (expected 10 chars, e.g. MUMM29481C).';
  }
  return null;
}

export function validateOptionalCinOrLlpin(cin: string): string | null {
  const clean = cin.trim().toUpperCase();
  if (!clean) return null;
  if (!CIN_REGEX.test(clean) && !LLPIN_REGEX.test(clean)) {
    return 'Enter a valid 21-char CIN (e.g. U28910MH2019PTC329481) or LLPIN (e.g. AAY-4821).';
  }
  return null;
}

export function validateOptionalGstin(gstin: string): string | null {
  const clean = gstin.trim().toUpperCase();
  if (!clean) return null;
  if (!GSTIN_REGEX.test(clean)) {
    return 'Invalid 15-char GSTIN (e.g. 27AABCM4821K1Z5).';
  }
  return null;
}

export function validateOptionalPhone(phone: string): string | null {
  const clean = phone.trim();
  if (!clean) return null;
  const digitsOnly = clean.replace(/[\s\-()]/g, '');
  if (!PHONE_REGEX.test(clean) || digitsOnly.length < 8 || digitsOnly.length > 15) {
    return 'Enter a valid phone number (e.g. +91 98201 00000).';
  }
  return null;
}

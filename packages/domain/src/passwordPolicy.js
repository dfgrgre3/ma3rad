// Pure password-policy rules. Infrastructure adapters (localStorage, IPC, DB)
// live in the apps and call these functions with already-loaded raw values.

export const DEFAULT_PASSWORD_POLICY = Object.freeze({
  minLength: 8,
  requireUppercase: true,
  requireNumbers: true,
  requireSpecialChars: true,
});

/** @returns {boolean} true when `candidate` is a structurally valid policy object. */
export function isPasswordPolicyValid(candidate) {
  return Boolean(candidate)
    && typeof candidate === 'object'
    && Number.isInteger(candidate.minLength)
    && candidate.minLength >= 8
    && candidate.minLength <= 128
    && typeof candidate.requireUppercase === 'boolean'
    && typeof candidate.requireNumbers === 'boolean'
    && typeof candidate.requireSpecialChars === 'boolean';
}

/**
 * Validate an unknown value as a PasswordPolicy. Error messages are part of
 * the user-visible contract (Arabic UI strings) and must not change casually.
 * @returns {{minLength:number,requireUppercase:boolean,requireNumbers:boolean,requireSpecialChars:boolean}}
 */
export function validatePasswordPolicy(candidate) {
  if (!isPasswordPolicyValid(candidate)) {
    throw new Error('إعداد سياسة كلمة المرور غير صالح.');
  }
  return {
    minLength: Number(candidate.minLength),
    requireUppercase: candidate.requireUppercase,
    requireNumbers: candidate.requireNumbers,
    requireSpecialChars: candidate.requireSpecialChars,
  };
}

/**
 * Parse the serialized security_config blob (as stored by the app) and
 * extract its passwordPolicy. Pure string logic — storage stays in the app.
 */
export function parsePasswordPolicyFromSecurityConfig(serialized) {
  let value;
  try {
    value = JSON.parse(serialized);
  } catch (error) {
    throw new Error(`إعدادات الأمان غير صالحة: ${error instanceof Error ? error.message : String(error)}`);
  }
  const policy = value && typeof value === 'object' ? value.passwordPolicy : null;
  if (!policy || typeof policy !== 'object') {
    throw new Error('إعداد سياسة كلمة المرور غير موجود أو غير صالح.');
  }
  return validatePasswordPolicy(policy);
}

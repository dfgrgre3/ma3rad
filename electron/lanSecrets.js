'use strict';

/**
 * lanSecrets — encrypts LAN secrets at rest with the OS keystore (Electron
 * safeStorage: DPAPI on Windows). Used for the Host TLS private key, the Host's
 * paired-device secrets and the Client's device secret.
 *
 * Values are stored as `enc1:<base64>`. Plain values (written by an earlier
 * version, or when the OS keystore is unavailable) are still readable and are
 * re-sealed the next time the file is saved.
 */

const PREFIX = 'enc1:';
let storage = null;

function init(safeStorage) {
  storage = safeStorage || null;
}

function available() {
  try {
    return Boolean(storage && typeof storage.encryptString === 'function'
      && (typeof storage.isEncryptionAvailable !== 'function' || storage.isEncryptionAvailable()));
  } catch {
    return false;
  }
}

function seal(text) {
  const value = String(text ?? '');
  if (!value || value.startsWith(PREFIX) || !available()) return value;
  try {
    return PREFIX + Buffer.from(storage.encryptString(value)).toString('base64');
  } catch {
    return value;
  }
}

function open(value) {
  const text = String(value ?? '');
  if (!text.startsWith(PREFIX)) return text;
  if (!storage || typeof storage.decryptString !== 'function') {
    throw new Error('تعذر فك تشفير بيانات الشبكة المحلية: مخزن المفاتيح غير متاح على هذا الجهاز.');
  }
  return storage.decryptString(Buffer.from(text.slice(PREFIX.length), 'base64'));
}

function isSealed(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

module.exports = { init, seal, open, isSealed, available };

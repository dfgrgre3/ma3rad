/**
 * At-rest encryption for third-party integration secrets.
 *
 * New values are encrypted with the database key protected by Electron
 * safeStorage. The old device-ID-derived format remains readable only so it
 * can be migrated when the secret is next accessed or saved.
 */

const LEGACY_PREFIX = 'enc:v1:';
const SECURE_PREFIX = 'safe:v1:';

const te = new TextEncoder();
const td = new TextDecoder();

function deviceId(): string {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('central_device_id')) || 'dev_unknown';
  } catch {
    return 'dev_unknown';
  }
}

async function legacySecretKey(): Promise<CryptoKey> {
  const material = await crypto.subtle.digest(
    'SHA-256',
    te.encode(`ceramisys-restaurant-integration:${deviceId()}`)
  );
  return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['decrypt']);
}

const unb64 = (value: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(value);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

function secureStorage() {
  const api = typeof window !== 'undefined' ? window.ceramisys?.security : undefined;
  if (!api?.encryptDatabaseSecret || !api.decryptDatabaseSecret) {
    throw new Error('تشفير الأسرار الحساسة يتطلب تطبيق سطح المكتب ومخزن النظام الآمن.');
  }
  return api;
}

async function decryptLegacySecret(value: string): Promise<string> {
  try {
    const [ivB64, dataB64] = value.slice(LEGACY_PREFIX.length).split('.');
    if (!ivB64 || !dataB64) throw new Error('Invalid legacy secret format.');
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(ivB64) },
      await legacySecretKey(),
      unb64(dataB64)
    );
    return td.decode(plain);
  } catch (error) {
    throw new Error(
      'تعذر ترحيل سر تكامل قديم. أعد إدخال مفتاح API أو سر Webhook واحفظه من جديد.',
      { cause: error }
    );
  }
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string'
    && (value.startsWith(LEGACY_PREFIX) || value.startsWith(SECURE_PREFIX));
}

export function isSecureEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(SECURE_PREFIX);
}

export async function encryptSecret(plain: string): Promise<string> {
  if (!plain) return '';
  if (isSecureEncryptedSecret(plain)) return plain;
  const value = plain.startsWith(LEGACY_PREFIX) ? await decryptLegacySecret(plain) : plain;
  const encrypted = await secureStorage().encryptDatabaseSecret!(value);
  return `${SECURE_PREFIX}${encrypted}`;
}

export async function decryptSecret(value: string | null | undefined): Promise<string> {
  if (!value) return '';
  if (value.startsWith(LEGACY_PREFIX)) return decryptLegacySecret(value);
  if (!value.startsWith(SECURE_PREFIX)) return value;
  try {
    return await secureStorage().decryptDatabaseSecret!(value.slice(SECURE_PREFIX.length));
  } catch (error) {
    throw new Error('تعذر فك تشفير سر التكامل باستخدام مخزن النظام الآمن.', { cause: error });
  }
}

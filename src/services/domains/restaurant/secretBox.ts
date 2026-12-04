/**
 * At-rest encryption for third-party integration secrets (API keys, webhook
 * secrets) stored in `system_settings`.
 *
 * AES-256-GCM with a key derived from the device identity, so a copied
 * database file cannot be read on another machine. Values are stored with an
 * `enc:v1:` prefix; legacy plaintext values pass through unchanged so existing
 * configurations keep working until they are re-saved.
 */

const PREFIX = 'enc:v1:';
const IV_LENGTH = 12;

const te = new TextEncoder();
const td = new TextDecoder();

function deviceId(): string {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('central_device_id')) || 'dev_unknown';
  } catch {
    return 'dev_unknown';
  }
}

async function secretKey(): Promise<CryptoKey> {
  const material = await crypto.subtle.digest(
    'SHA-256',
    te.encode(`ceramisys-restaurant-integration:${deviceId()}`)
  );
  return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const b64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};

const unb64 = (value: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(value);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export async function encryptSecret(plain: string): Promise<string> {
  if (!plain) return '';
  if (isEncryptedSecret(plain)) return plain;
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await secretKey(),
    te.encode(plain)
  );
  return `${PREFIX}${b64(iv)}.${b64(new Uint8Array(cipher))}`;
}

export async function decryptSecret(value: string | null | undefined): Promise<string> {
  if (!value) return '';
  if (!isEncryptedSecret(value)) return value;
  try {
    const [ivB64, dataB64] = value.slice(PREFIX.length).split('.');
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(ivB64) },
      await secretKey(),
      unb64(dataB64)
    );
    return td.decode(plain);
  } catch {
    return '';
  }
}

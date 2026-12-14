import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { decryptSecret, encryptSecret, isSecureEncryptedSecret } from '../src/services/domains/restaurant/secretBox.ts';

test('restaurant secrets use the OS-protected key bridge and migrate legacy ciphertext', async (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const previousCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const storedValues = new Map<string, string>();
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (key: string) => storedValues.get(key) ?? null },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      ceramisys: {
        security: {
          encryptDatabaseSecret: async (value: string) => `protected:${Buffer.from(value).toString('base64')}`,
          decryptDatabaseSecret: async (value: string) => {
            if (!value.startsWith('protected:')) throw new Error('invalid secure payload');
            return Buffer.from(value.slice('protected:'.length), 'base64').toString('utf8');
          },
        },
      },
    },
    configurable: true,
  });
  t.after(() => {
    for (const [key, descriptor] of [
      ['window', previousWindow],
      ['localStorage', previousStorage],
      ['crypto', previousCrypto],
    ] as const) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  });

  const secret = 'test-secret-with-sufficient-strength';
  const encrypted = await encryptSecret(secret);
  assert.equal(isSecureEncryptedSecret(encrypted), true);
  assert.equal(encrypted.includes(secret), false);
  assert.equal(await decryptSecret(encrypted), secret);

  const deviceId = 'legacy-device-id';
  storedValues.set('central_device_id', deviceId);
  const legacyKeyMaterial = await webcrypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`ceramisys-restaurant-integration:${deviceId}`)
  );
  const legacyKey = await webcrypto.subtle.importKey('raw', legacyKeyMaterial, 'AES-GCM', false, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const legacyCipher = await webcrypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    legacyKey,
    new TextEncoder().encode(secret)
  );
  const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  const legacyValue = `enc:v1:${toBase64(iv)}.${toBase64(new Uint8Array(legacyCipher))}`;
  const migrated = await encryptSecret(legacyValue);
  assert.equal(isSecureEncryptedSecret(migrated), true);
  assert.equal(await decryptSecret(migrated), secret);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const lanSecrets = require('../electron/lanSecrets');
const lanTls = require('../electron/lanTls');

// Reversible fake keystore (stands in for DPAPI): output never contains the plaintext.
const fakeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(Buffer.from(s, 'utf8').map((b) => b ^ 0x5a)),
  decryptString: (b) => Buffer.from(Buffer.from(b).map((x) => x ^ 0x5a)).toString('utf8'),
};

test('TLS key is sealed at rest, reloads identically, and plain legacy files are upgraded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'));
  lanSecrets.init(null); // legacy: no keystore -> plain
  const plain = lanTls.loadOrCreateIdentity(dir);
  assert.ok(fs.readFileSync(path.join(dir, 'lan-host-tls.json'), 'utf8').includes('BEGIN PRIVATE KEY'));

  lanSecrets.init(fakeStorage);
  const upgraded = lanTls.loadOrCreateIdentity(dir);
  assert.equal(upgraded.keyPem, plain.keyPem, 'same key after upgrade');
  const onDisk = fs.readFileSync(path.join(dir, 'lan-host-tls.json'), 'utf8');
  assert.ok(!onDisk.includes('BEGIN PRIVATE KEY'), 'key no longer stored in clear text');
  assert.ok(onDisk.includes('enc1:'));

  const reloaded = lanTls.loadOrCreateIdentity(dir);
  assert.equal(reloaded.keyPem, plain.keyPem);
  assert.equal(reloaded.fingerprint, plain.fingerprint);
  lanSecrets.init(null);
});

test('sealed values are unreadable without the keystore instead of silently returning garbage', () => {
  lanSecrets.init(fakeStorage);
  const sealed = lanSecrets.seal('device-secret');
  assert.notEqual(sealed, 'device-secret');
  assert.equal(lanSecrets.open(sealed), 'device-secret');
  lanSecrets.init(null);
  assert.throws(() => lanSecrets.open(sealed), /مخزن المفاتيح/);
  assert.equal(lanSecrets.open('plain-old-value'), 'plain-old-value');
});

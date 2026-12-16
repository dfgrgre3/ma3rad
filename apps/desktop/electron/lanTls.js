'use strict';

/**
 * lanTls — self-signed TLS identity for the shop Host, with certificate pinning.
 *
 * The Host generates one ECDSA P-256 certificate (no CA, no internet). A
 * Client learns the certificate while pairing and from then on trusts ONLY
 * that exact certificate (it is used as the sole trust anchor), so a device
 * on the shop Wi-Fi cannot impersonate the Host. Hand-rolled DER keeps this
 * dependency-free.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const lanSecrets = require('./lanSecrets');

const IDENTITY_FILE = 'lan-host-tls.json';
const VALID_YEARS = 10;

/* ----------------------------- DER encoding ------------------------------ */

function derLength(length) {
  if (length < 0x80) return Buffer.from([length]);
  const bytes = [];
  for (let n = length; n > 0; n = Math.floor(n / 256)) bytes.unshift(n & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const der = (tag, content) => Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
const seq = (...parts) => der(0x30, Buffer.concat(parts));
const set = (...parts) => der(0x31, Buffer.concat(parts));
const utf8 = (text) => der(0x0c, Buffer.from(text, 'utf8'));

function oid(dotted) {
  const parts = dotted.split('.').map(Number);
  const bytes = [parts[0] * 40 + parts[1]];
  for (const part of parts.slice(2)) {
    const stack = [part & 0x7f];
    for (let n = part >> 7; n > 0; n >>= 7) stack.unshift((n & 0x7f) | 0x80);
    bytes.push(...stack);
  }
  return der(0x06, Buffer.from(bytes));
}

function integer(buffer) {
  let value = Buffer.from(buffer);
  while (value.length > 1 && value[0] === 0 && value[1] < 0x80) value = value.subarray(1);
  if (value[0] & 0x80) value = Buffer.concat([Buffer.from([0]), value]);
  return der(0x02, value);
}

function utcTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const text = `${pad(date.getUTCFullYear() % 100)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
    + `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return der(0x17, Buffer.from(text, 'ascii'));
}

function toPem(label, derBytes) {
  const b64 = Buffer.from(derBytes).toString('base64').match(/.{1,64}/g).join('\n');
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

function pemToDer(pem) {
  const body = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Buffer.from(body, 'base64');
}

const fingerprintOfDer = (derBytes) => crypto.createHash('sha256').update(derBytes).digest('hex');

/* ------------------------------- identity -------------------------------- */

function generateIdentity(commonName = 'CeramiSys Shop Host') {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaSha256 = seq(oid('1.2.840.10045.4.3.2'));
  const name = seq(set(seq(oid('2.5.4.3'), utf8(commonName))));
  const now = new Date();
  const notBefore = new Date(now.getTime() - 24 * 3600 * 1000);
  const notAfter = new Date(now);
  notAfter.setUTCFullYear(notAfter.getUTCFullYear() + VALID_YEARS);

  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))), // version v3
    integer(serial),
    ecdsaSha256,
    name,
    seq(utcTime(notBefore), utcTime(notAfter)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = crypto.sign('sha256', tbs, privateKey); // DER ECDSA signature
  const certDer = seq(tbs, ecdsaSha256, der(0x03, Buffer.concat([Buffer.from([0]), signature])));

  return {
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    certPem: toPem('CERTIFICATE', certDer),
    fingerprint: fingerprintOfDer(certDer),
    createdAt: now.toISOString(),
  };
}

function loadOrCreateIdentity(dir) {
  const file = path.join(dir, IDENTITY_FILE);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed.keyPem && parsed.certPem && parsed.fingerprint) {
      // Refuse a tampered file: the fingerprint must match the certificate.
      if (fingerprintOfDer(pemToDer(parsed.certPem)) === parsed.fingerprint) {
        const identity = { ...parsed, keyPem: lanSecrets.open(parsed.keyPem) };
        // Upgrade a plain-text key written by an earlier version.
        if (!lanSecrets.isSealed(parsed.keyPem) && lanSecrets.available()) writeIdentity(file, identity);
        return identity;
      }
    }
  } catch { /* create below */ }
  const identity = generateIdentity();
  writeIdentity(file, identity);
  return identity;
}

function writeIdentity(file, identity) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...identity, keyPem: lanSecrets.seal(identity.keyPem) }, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Channel-binding proof: ties the one-time pairing code to the certificate. */
function pairingProof(code, role, fingerprint) {
  return crypto.createHmac('sha256', String(code).toUpperCase()).update(`${role}|${fingerprint}`).digest('hex');
}

module.exports = {
  generateIdentity, loadOrCreateIdentity, toPem, pemToDer, fingerprintOfDer, pairingProof,
};

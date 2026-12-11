'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const pkijs = require('pkijs');
const asn1js = require('asn1js');
const { canonicalize, signEtaDocument } = require('../electron/etaSigner.js');

async function softwareSigner() {
  const { subtle } = crypto.webcrypto;
  pkijs.setEngine('node', new pkijs.CryptoEngine({ name: 'node', crypto: crypto.webcrypto, subtle }));
  const keys = await subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = new asn1js.Integer({ value: 7 });
  const name = new pkijs.RelativeDistinguishedNames({
    typesAndValues: [new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value: 'Test Signer' }) })],
  });
  cert.issuer = name; cert.subject = name;
  cert.notBefore.value = new Date(Date.now() - 86400000);
  cert.notAfter.value = new Date(Date.now() + 86400000);
  await cert.subjectPublicKeyInfo.importKey(keys.publicKey);
  await cert.sign(keys.privateKey, 'SHA-256');
  const certDer = Buffer.from(cert.toSchema(true).toBER(false));
  const privateKey = crypto.createPrivateKey({ key: Buffer.from(await subtle.exportKey('pkcs8', keys.privateKey)), format: 'der', type: 'pkcs8' });
  return {
    certDer,
    getCertificate: async () => certDer,
    signBytes: async (data) => crypto.sign('sha256', data, privateKey),
  };
}

test('canonicalize follows ETA rules: upper-case names, quoted scalars, arrays repeat the name', () => {
  const doc = { issuer: { type: 'B', id: '1' }, invoiceLines: [{ quantity: 2 }, { quantity: 3 }], totalAmount: 10.5 };
  assert.equal(
    canonicalize(doc),
    '"ISSUER""TYPE""B""ID""1""INVOICELINES""INVOICELINES""QUANTITY""2""INVOICELINES""QUANTITY""3""TOTALAMOUNT""10.5"',
  );
});

test('signEtaDocument attaches a CAdES-BES signature that verifies and binds the canonical content', async () => {
  const signer = await softwareSigner();
  const doc = { documentType: 'I', internalID: 'INV-1', totalAmount: 114, signatures: [{ stale: true }] };
  const signed = await signEtaDocument(doc, signer);

  assert.equal(signed.signatures.length, 1);
  assert.equal(signed.signatures[0].signatureType, 'I');
  const unsigned = { ...signed };
  delete unsigned.signatures;
  assert.deepEqual(unsigned, { documentType: 'I', internalID: 'INV-1', totalAmount: 114 });

  const der = Buffer.from(signed.signatures[0].value, 'base64');
  const parsed = pkijs.ContentInfo.fromBER(der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength));
  const sd = new pkijs.SignedData({ schema: parsed.content });
  const collect = (o) => (o.valueBlock.value && o.valueBlock.value.length
    ? Buffer.concat(o.valueBlock.value.map(collect)) : Buffer.from(o.valueBlock.valueHexView));
  const embedded = collect(sd.encapContentInfo.eContent).toString('utf8');
  assert.equal(embedded, canonicalize(unsigned), 'signed content equals the canonical document');
  assert.ok(sd.signerInfos[0].signedAttrs.attributes.some((a) => a.type === '1.2.840.113549.1.9.16.2.47'), 'signingCertificateV2 present');
  const ok = await sd.verify({ signer: 0, checkChain: false, extendedMode: false });
  assert.equal(ok, true, 'signature verifies against the embedded certificate');

  // A different document must not share a signature value.
  const other = await signEtaDocument({ ...doc, totalAmount: 115 }, signer);
  assert.notEqual(other.signatures[0].value, signed.signatures[0].value);
});

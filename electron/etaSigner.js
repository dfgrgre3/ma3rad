'use strict';

/**
 * ETA (Egyptian Tax Authority) document signing with a PKCS#11 USB token.
 *
 * Runs in the main process only: the token PIN and private key never reach the
 * renderer. Signature = CAdES-BES (CMS SignedData, SHA-256, signingCertificateV2,
 * encapsulated canonical content) over ETA's canonical serialization.
 *
 * The CAdES/canonicalization core is hardware-independent and unit-tested with a
 * software key. The PKCS#11 part (`createPkcs11Signer`) requires the vendor
 * driver and the optional `pkcs11js` module and has NOT been exercised against a
 * physical token in this repository.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const OID = {
  data: '1.2.840.113549.1.7.1',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  sha256: '2.16.840.1.101.3.4.2.1',
  rsaEncryption: '1.2.840.113549.1.1.1',
  sha256WithRsa: '1.2.840.113549.1.1.11',
};

/** ETA canonical serialization: property names upper-cased, values quoted, document order preserved. */
function canonicalize(value) {
  if (value === null || value === undefined || typeof value !== 'object') return `"${value}"`;
  let out = '';
  for (const prop of Object.keys(value)) {
    const name = `"${prop.toUpperCase()}"`;
    const v = value[prop];
    if (Array.isArray(v)) {
      out += name;
      for (const item of v) out += `"${prop.toUpperCase()}"${canonicalize(item)}`;
    } else {
      out += `${name}${canonicalize(v)}`;
    }
  }
  return out;
}

/**
 * Builds the base64 CAdES-BES signature.
 * @param {{ canonical: string, certDer: Buffer, signBytes: (data: Buffer) => Promise<Buffer>|Buffer, signingTime?: Date }} p
 *   signBytes must return an RSA PKCS#1 v1.5 SHA-256 signature over `data`.
 */
async function buildCadesSignature({ canonical, certDer, signBytes, signingTime = new Date() }) {
  const pkijs = require('pkijs');
  const asn1js = require('asn1js');
  const content = Buffer.from(canonical, 'utf8');
  const cert = pkijs.Certificate.fromBER(new Uint8Array(certDer).buffer);

  const attrs = [
    new pkijs.Attribute({ type: OID.contentType, values: [new asn1js.ObjectIdentifier({ value: OID.data })] }),
    new pkijs.Attribute({ type: OID.signingTime, values: [new asn1js.UTCTime({ valueDate: signingTime })] }),
    new pkijs.Attribute({
      type: OID.messageDigest,
      values: [new asn1js.OctetString({ valueHex: crypto.createHash('sha256').update(content).digest() })],
    }),
    new pkijs.Attribute({
      type: OID.signingCertificateV2,
      values: [new asn1js.Sequence({
        value: [new asn1js.Sequence({
          value: [new asn1js.Sequence({
            value: [new asn1js.OctetString({ valueHex: crypto.createHash('sha256').update(certDer).digest() })],
          })],
        })],
      })],
    }),
  ];

  // The signature covers the DER of the attributes as a SET (not the [0] implicit form stored in SignerInfo).
  const setDer = Buffer.from(new asn1js.Set({ value: attrs.map((a) => a.toSchema()) }).toBER(false));
  const signature = Buffer.from(await signBytes(setDer));

  const signerInfo = new pkijs.SignerInfo({
    version: 1,
    sid: new pkijs.IssuerAndSerialNumber({ issuer: cert.issuer, serialNumber: cert.serialNumber }),
    digestAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256, algorithmParams: new asn1js.Null() }),
    signedAttrs: new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes: attrs }),
    signatureAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256WithRsa, algorithmParams: new asn1js.Null() }),
    signature: new asn1js.OctetString({ valueHex: signature }),
  });

  const signedData = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({
      eContentType: OID.data,
      eContent: new asn1js.OctetString({ valueHex: content }),
    }),
    digestAlgorithms: [new pkijs.AlgorithmIdentifier({ algorithmId: OID.sha256, algorithmParams: new asn1js.Null() })],
    certificates: [cert],
    signerInfos: [signerInfo],
  });
  const contentInfo = new pkijs.ContentInfo({ contentType: pkijs.ContentInfo.SIGNED_DATA, content: signedData.toSchema(true) });
  return Buffer.from(contentInfo.toSchema().toBER(false)).toString('base64');
}

/** Returns the document with `signatures` attached (any previous signature is replaced). */
async function signEtaDocument(document, signer) {
  if (!document || typeof document !== 'object') throw new Error('مستند ETA غير صالح للتوقيع.');
  const unsigned = { ...document };
  delete unsigned.signatures;
  const value = await buildCadesSignature({
    canonical: canonicalize(unsigned),
    certDer: await signer.getCertificate(),
    signBytes: (data) => signer.signBytes(data),
  });
  return { ...unsigned, signatures: [{ signatureType: 'I', value }] };
}

// ── PKCS#11 token access (requires vendor driver + optional `pkcs11js`) ───────

function loadPkcs11() {
  try {
    // @ts-expect-error optional native peer dependency
    return require('pkcs11js');
  } catch {
    throw new Error('وحدة pkcs11js غير مثبتة. ثبّتها (npm i pkcs11js) مع تعريف التوكن من الجهة المصدرة للشهادة.');
  }
}

function createPkcs11Signer({ libPath, slotIndex = 0, getPin }) {
  const pkcs11js = loadPkcs11();
  if (!libPath || !fs.existsSync(libPath)) throw new Error('مسار مكتبة PKCS#11 للتوكن غير صحيح.');

  const withSession = async (fn) => {
    const pin = getPin();
    if (!pin) throw new Error('أدخل رمز PIN الخاص بالتوكن أولًا.');
    const mod = new pkcs11js.PKCS11();
    mod.load(libPath);
    mod.C_Initialize();
    let session = null;
    try {
      const slots = mod.C_GetSlotList(true);
      if (!slots.length) throw new Error('لم يتم العثور على توكن موصول.');
      const slot = slots[Math.min(slotIndex, slots.length - 1)];
      session = mod.C_OpenSession(slot, pkcs11js.CKF_SERIAL_SESSION);
      mod.C_Login(session, pkcs11js.CKU_USER, pin);
      return await fn(mod, session);
    } finally {
      if (session !== null) { try { mod.C_Logout(session); } catch { /* not logged in */ } try { mod.C_CloseSession(session); } catch { /* ignore */ } }
      try { mod.C_Finalize(); } catch { /* ignore */ }
    }
  };

  const find = (mod, session, template) => {
    mod.C_FindObjectsInit(session, template);
    try { return mod.C_FindObjects(session, 16); } finally { mod.C_FindObjectsFinal(session); }
  };

  const pickCert = (mod, session) => {
    for (const handle of find(mod, session, [{ type: pkcs11js.CKA_CLASS, value: pkcs11js.CKO_CERTIFICATE }])) {
      const [value, id] = mod.C_GetAttributeValue(handle, [{ type: pkcs11js.CKA_VALUE }, { type: pkcs11js.CKA_ID }]);
      const keys = find(mod, session, [
        { type: pkcs11js.CKA_CLASS, value: pkcs11js.CKO_PRIVATE_KEY },
        { type: pkcs11js.CKA_ID, value: id.value },
      ]);
      if (keys.length) return { der: Buffer.from(value.value), key: keys[0] };
    }
    throw new Error('لم يتم العثور على شهادة مرتبطة بمفتاح خاص على التوكن.');
  };

  return {
    getCertificate: () => withSession((mod, session) => pickCert(mod, session).der),
    signBytes: (data) => withSession((mod, session) => {
      const { key } = pickCert(mod, session);
      mod.C_SignInit(session, { mechanism: pkcs11js.CKM_SHA256_RSA_PKCS }, key);
      return Buffer.from(mod.C_Sign(session, Buffer.from(data), Buffer.alloc(512)));
    }),
  };
}

// ── IPC wiring ────────────────────────────────────────────────────────────────

function registerEtaSignerHandlers({ ipcMain, validateIpcSender, appDataDir }) {
  const configPath = path.join(appDataDir, 'eta-signer.json');
  let pin = null;
  let pinTimer = null;
  const PIN_TTL_MS = 30 * 60 * 1000;

  const readConfig = () => {
    try { return JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch { return {}; }
  };
  const pkcs11Available = () => { try { require.resolve('pkcs11js'); return true; } catch { return false; } };
  const setPin = (value) => {
    pin = value || null;
    clearTimeout(pinTimer);
    if (pin) { pinTimer = setTimeout(() => { pin = null; }, PIN_TTL_MS); pinTimer.unref?.(); }
  };
  const makeSigner = () => {
    const cfg = readConfig();
    return createPkcs11Signer({ libPath: cfg.libPath, slotIndex: cfg.slotIndex || 0, getPin: () => pin });
  };

  ipcMain.handle('eta:signer-status', (event) => {
    validateIpcSender(event);
    const cfg = readConfig();
    return { ok: true, pkcs11Available: pkcs11Available(), libPath: cfg.libPath || '', slotIndex: cfg.slotIndex || 0, pinSet: Boolean(pin) };
  });

  ipcMain.handle('eta:signer-configure', (event, input) => {
    validateIpcSender(event);
    const libPath = String(input?.libPath || '').trim();
    if (!path.isAbsolute(libPath) || !fs.existsSync(libPath)) return { ok: false, error: 'مسار مكتبة PKCS#11 غير موجود.' };
    const slotIndex = Math.max(0, Math.floor(Number(input?.slotIndex) || 0));
    fs.writeFileSync(configPath, JSON.stringify({ libPath, slotIndex }), { mode: 0o600 });
    return { ok: true };
  });

  ipcMain.handle('eta:signer-set-pin', async (event, input) => {
    validateIpcSender(event);
    const candidate = String(input?.pin || '');
    if (!candidate) { setPin(null); return { ok: true, pinSet: false }; }
    const previous = pin;
    try {
      setPin(candidate);
      await makeSigner().getCertificate(); // proves PIN + token + certificate before caching
      return { ok: true, pinSet: true };
    } catch (error) {
      setPin(previous);
      return { ok: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('eta:sign', async (event, document) => {
    validateIpcSender(event);
    try {
      return { ok: true, document: await signEtaDocument(document, makeSigner()) };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });
}

module.exports = { canonicalize, buildCadesSignature, signEtaDocument, createPkcs11Signer, registerEtaSignerHandlers };

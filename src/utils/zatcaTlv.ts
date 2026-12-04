/**
 * ZATCA (Saudi e-invoicing) TLV QR payload for simplified tax invoices.
 *
 * Encoding per the ZATCA simplified-invoice specification: a sequence of
 * tag-length-value fields, Base64-encoded for the QR code.
 *   Tag 1 — seller name (UTF-8)
 *   Tag 2 — VAT registration number
 *   Tag 3 — invoice timestamp (ISO 8601)
 *   Tag 4 — invoice total (with VAT)
 *   Tag 5 — VAT total
 */

const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);
const ascii = (value: string): Uint8Array => new TextEncoder().encode(value.replace(/[^\x20-\x7E]/g, ''));

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface ZatcaTlvInput {
  sellerName: string;
  vatNumber: string;
  /** Invoice issue time; defaults to now. */
  timestamp?: Date | string;
  /** Invoice total including VAT, major units. */
  total: number;
  /** VAT amount included in the total, major units. */
  vatAmount: number;
}

/** Returns the Base64 TLV string to embed in the invoice QR code. */
export function buildZatcaTlv(input: ZatcaTlvInput): string {
  const ts = input.timestamp instanceof Date
    ? input.timestamp
    : input.timestamp
      ? new Date(input.timestamp)
      : new Date();
  const timestampIso = Number.isFinite(ts.getTime()) ? ts.toISOString() : new Date().toISOString();

  const fields: Array<[number, Uint8Array]> = [
    [1, utf8(input.sellerName)],
    [2, ascii(input.vatNumber)],
    [3, ascii(timestampIso)],
    [4, ascii(Number(input.total).toFixed(2))],
    [5, ascii(Number(input.vatAmount).toFixed(2))],
  ];

  let totalLen = 0;
  for (const [, value] of fields) totalLen += 2 + value.length;
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const [tag, value] of fields) {
    out[offset++] = tag;
    out[offset++] = value.length;
    out.set(value, offset);
    offset += value.length;
  }
  return bytesToBase64(out);
}

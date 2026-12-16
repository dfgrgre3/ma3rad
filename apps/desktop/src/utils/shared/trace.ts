// Trace id helpers for correlating desktop requests with central/server logs.
// The format matches the central API's X-Request-Id contract:
// /^[a-zA-Z0-9._:-]{8,120}$/ (see apps/central-api/middleware/request.js).

export const TRACE_ID_PATTERN = /^[a-zA-Z0-9._:-]{8,120}$/;

export function isValidTraceId(value: unknown): value is string {
  return typeof value === 'string' && TRACE_ID_PATTERN.test(value);
}

function randomHex(byteLength = 8): string {
  const bytes = new Uint8Array(byteLength);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Create a trace id such as `trc_0123456789abcdef` (20 chars). */
export function createTraceId(prefix = 'trc'): string {
  return `${prefix}_${randomHex(8)}`;
}

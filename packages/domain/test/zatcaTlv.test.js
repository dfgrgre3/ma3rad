import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildZatcaTlv } from '../src/zatcaTlv.js';

function decodeTlv(b64) {
  const bytes = Buffer.from(b64, 'base64');
  const fields = new Map();
  let off = 0;
  while (off < bytes.length) {
    const tag = bytes[off++];
    const len = bytes[off++];
    fields.set(tag, bytes.subarray(off, off + len).toString('utf8'));
    off += len;
  }
  return fields;
}

test('builds the 5 ZATCA TLV fields with fixed 2-decimal amounts', () => {
  const fields = decodeTlv(buildZatcaTlv({
    sellerName: 'متجر النور',
    vatNumber: '300123456700003',
    timestamp: new Date('2026-01-15T10:30:00.000Z'),
    total: 115.5,
    vatAmount: 15,
  }));
  assert.equal(fields.get(1), 'متجر النور');
  assert.equal(fields.get(2), '300123456700003');
  assert.equal(fields.get(3), '2026-01-15T10:30:00.000Z');
  assert.equal(fields.get(4), '115.50');
  assert.equal(fields.get(5), '15.00');
});

test('invalid timestamp falls back to a parseable ISO time', () => {
  const fields = decodeTlv(buildZatcaTlv({
    sellerName: 'S', vatNumber: '1', timestamp: 'not-a-date', total: 1, vatAmount: 0,
  }));
  assert.ok(!Number.isNaN(Date.parse(fields.get(3))));
});

test('omitted timestamp defaults to now', () => {
  const before = Date.now() - 1000;
  const fields = decodeTlv(buildZatcaTlv({ sellerName: 'S', vatNumber: '1', total: 1, vatAmount: 0 }));
  const ts = Date.parse(fields.get(3));
  assert.ok(ts >= before && ts <= Date.now());
});

test('output is valid base64', () => {
  const out = buildZatcaTlv({ sellerName: 'S', vatNumber: '1', total: 1, vatAmount: 0 });
  assert.match(out, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(Buffer.from(out, 'base64').toString('base64'), out);
});

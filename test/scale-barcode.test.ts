import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ean13CheckDigit, parseScaleBarcode } from '../src/utils/scaleBarcode.ts';

const make = (plu: string, v: string) => { const b = `2${plu}${v}`; return b + ean13CheckDigit(b); };

test('parses weight- and price-embedded scale barcodes and rejects bad ones', () => {
  const code = make('000123', '01250');
  assert.deepEqual(parseScaleBarcode(code, 'weight'), { plu: '123', value: 1.25, valueType: 'weight' });
  assert.deepEqual(parseScaleBarcode(code, 'price'), { plu: '123', value: 12.5, valueType: 'price' });
  assert.equal(parseScaleBarcode(code.slice(0, 12) + ((Number(code[12]) + 1) % 10), 'weight'), null, 'bad check digit');
  assert.equal(parseScaleBarcode('6221234567890', 'weight'), null, 'not a scale prefix');
  assert.equal(parseScaleBarcode('123', 'weight'), null);
});

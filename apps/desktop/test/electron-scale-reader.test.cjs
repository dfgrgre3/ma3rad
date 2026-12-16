'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { parseScaleLine, collectStableWeight, readStableWeight } = require('../electron/scaleReader.js');

test('parses common scale frames and normalises to kg', () => {
  assert.deepEqual(parseScaleLine('ST,GS,  1.250kg'), { weightKg: 1.25, stable: true, unit: 'kg' });
  assert.equal(parseScaleLine('US,GS,+0.020 kg').stable, false);
  assert.equal(parseScaleLine('\x02  500 g\x03').weightKg, 0.5);
  assert.equal(parseScaleLine('  2,5 kg').weightKg, 2.5);
  assert.equal(parseScaleLine('2 lb').weightKg, 0.907185);
  assert.equal(parseScaleLine('garbage'), null);
});

test('returns on the first device-flagged stable reading and ignores unstable ones', async () => {
  const s = new PassThrough();
  const p = collectStableWeight(s, { timeoutMs: 1000 });
  s.write('US,GS,  0.900kg\r\nUS,GS,  1.100kg\r\nST,GS,  1.250kg\r\n');
  assert.equal((await p).weightKg, 1.25);
});

test('without a stability flag it needs N identical consecutive readings', async () => {
  const s = new PassThrough();
  const p = collectStableWeight(s, { timeoutMs: 1000, requiredRepeats: 3 });
  s.write('1.20 kg\n1.30 kg\n1.30 kg\n1.30 kg\n');
  assert.equal((await p).weightKg, 1.3);
});

test('times out with a clear error when the weight never settles or nothing arrives', async () => {
  const a = new PassThrough();
  const pa = collectStableWeight(a, { timeoutMs: 200 });
  a.write('1.0 kg\n2.0 kg\n3.0 kg\n');
  await assert.rejects(pa, /غير مستقر/);
  const b = new PassThrough();
  await assert.rejects(collectStableWeight(b, { timeoutMs: 100 }), /لم تصل قراءة/);
});

test('handles frames split across chunks and sends the poll command once', async () => {
  const s = new PassThrough();
  const written = [];
  s.on('pipe', () => {});
  const origWrite = s.write.bind(s);
  const dev = { on: (...a) => s.on(...a), once: (...a) => s.once(...a), removeListener: (...a) => s.removeListener(...a), write: (d) => written.push(d), destroy() {} };
  const p = readStableWeight({ pollCommand: 'W\\r\\n', timeoutMs: 1000 }, { openStream: async () => dev });
  setTimeout(() => { origWrite('ST,GS,  0.7'); origWrite('50kg\r\n'); }, 100);
  assert.equal((await p).weightKg, 0.75);
  assert.deepEqual(written, ['W\r\n']);
});

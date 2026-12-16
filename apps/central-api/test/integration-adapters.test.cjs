'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDefaultAdapterRegistry } = require('../lib/integrationAdapters');

test('createDefaultAdapterRegistry registers biometric, bank, and machine adapters', () => {
  const registry = createDefaultAdapterRegistry();
  const list = registry.list();
  assert.deepEqual(
    list.map((item) => item.type),
    ['biometric', 'bank', 'machine']
  );
});

test('biometric adapter validates config and normalizes attendance logs', async () => {
  const registry = createDefaultAdapterRegistry();
  const biometric = registry.get('biometric');

  assert.equal(biometric.validateConfig({}).valid, false);
  assert.equal(biometric.validateConfig({ host: '192.168.1.50' }).valid, true);

  const result = await registry.ingest(
    'biometric',
    {
      deviceId: 'zk-01',
      logs: [{ employeeCode: 'EMP-101', direction: 'in' }],
    },
    { tenantId: 't_1', plantId: 'p_cairo' }
  );

  assert.equal(result.adapterType, 'biometric');
  assert.equal(result.tenantId, 't_1');
  assert.equal(result.plantId, 'p_cairo');
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].employeeCode, 'EMP-101');
  assert.equal(result.records[0].deviceId, 'zk-01');
});

test('bank and machine adapters normalize payloads with tenant/plant scope', async () => {
  const registry = createDefaultAdapterRegistry();

  const bankRes = await registry.ingest(
    'bank',
    { transactions: [{ reference: 'TX-1', amount: 2500 }] },
    { tenantId: 't_1' }
  );
  assert.equal(bankRes.records[0].currency, 'EGP');
  assert.equal(bankRes.records[0].amount, 2500);

  const machineRes = await registry.ingest(
    'machine',
    { machineId: 'KILN-2', readings: [{ producedQty: 120, rejectedQty: 3 }] },
    { tenantId: 't_1', plantId: 'p_alex' }
  );
  assert.equal(machineRes.records[0].machineId, 'KILN-2');
  assert.equal(machineRes.records[0].producedQty, 120);
  assert.equal(machineRes.records[0].rejectedQty, 3);
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GLOBAL_SETTINGS_OPS, hostArgs } from '../src/services/domains/config/globalSettingsLanOps.ts';
import { DEVICE_LOCAL_SETTING_KEYS } from '../src/services/domains/config/deviceSettings.ts';

test('global settings ops: unique names and every method exists on its target', () => {
  const names = GLOBAL_SETTINGS_OPS.map((o) => o.op);
  assert.equal(new Set(names).size, names.length);
  for (const entry of GLOBAL_SETTINGS_OPS) {
    const target = entry.make() as Record<string, unknown>;
    assert.equal(typeof target[entry.method], 'function', `${entry.op} -> ${entry.method}`);
  }
});

test('global settings ops: the Host never trusts a client-supplied actor', () => {
  const entry = GLOBAL_SETTINGS_OPS.find((o) => o.op === 'modules.activate')!;
  const args = hostArgs(entry, ['inventory', { id: 'attacker', role: 'ADMIN' }, 'why']);
  assert.notDeepEqual(args[1], { id: 'attacker', role: 'ADMIN' });
  assert.equal(args[0], 'inventory');
  assert.equal(args[2], 'why');
  const noActor = GLOBAL_SETTINGS_OPS.find((o) => o.op === 'units.createUnit')!;
  assert.deepEqual(hostArgs(noActor, [1]), [1]);
});

test('themeMode is a device-local setting', () => {
  assert.ok(DEVICE_LOCAL_SETTING_KEYS.has('themeMode'));
});

test('secret-handling ops use the serialised async path', () => {
  const asyncOps = GLOBAL_SETTINGS_OPS.filter((o) => o.async).map((o) => o.op).sort();
  assert.deepEqual(asyncOps, ['eta.saveEtaSettings', 'restaurantSettings.saveIntegrations', 'users.createUser', 'users.regenerateAllLoginPinsForAdmin', 'users.requestOwnLoginPinChange', 'users.updateUser']);
});

test('runAsActorAsync rejects an empty identity', async () => {
  const { runAsActorAsync } = await import('../src/services/domains/lan/lanActor.ts');
  await assert.rejects(() => runAsActorAsync('', async () => 1), /هوية المستخدم/);
});

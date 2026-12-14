import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_LOCAL_SETTING_KEYS, deviceSettingKey, readDeviceSetting, writeDeviceSetting } from '../src/services/domains/config/deviceSettings.ts';
import { REPLICA_LOCAL_SETTING_PREFIXES } from '../src/database/repositories/databaseManager/binaryIO.ts';

async function db() {
  const SQL = await (globalThis as any).initSqlJs();
  const raw = new SQL.Database();
  raw.run('CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  return {
    raw,
    query: (sql: string, params: unknown[] = []) => {
      const st = raw.prepare(sql); st.bind(params);
      const out: any[] = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out;
    },
    run: (sql: string, params: unknown[] = []) => raw.run(sql, params),
  };
}

test('device settings use a prefix that a replica snapshot import preserves', () => {
  assert.ok(REPLICA_LOCAL_SETTING_PREFIXES.some((p) => deviceSettingKey('thermalHost').startsWith(p)));
  assert.equal(deviceSettingKey('device.x'), 'device.x');
  assert.ok(DEVICE_LOCAL_SETTING_KEYS.has('thermalPrinterName'));
  assert.ok(DEVICE_LOCAL_SETTING_KEYS.has('thermalArabicMode'), 'each till picks its own Arabic print mode');
});

test('device settings fall back to the legacy global key and prefer the device key once written', async () => {
  const d = await db();
  assert.equal(readDeviceSetting(d, 'backupMaxCount'), null);
  d.run("INSERT INTO system_settings VALUES ('backupMaxCount', '50')");
  assert.equal(readDeviceSetting(d, 'backupMaxCount'), '50', 'legacy value still readable');
  writeDeviceSetting(d, 'backupMaxCount', '7');
  assert.equal(readDeviceSetting(d, 'backupMaxCount'), '7', 'device value wins');
  assert.equal(d.query("SELECT value FROM system_settings WHERE key = 'backupMaxCount'")[0].value, '50', 'legacy row untouched');
});

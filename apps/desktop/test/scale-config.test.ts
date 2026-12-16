import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { IntegrationHubService, DEFAULT_SCALE_CONFIG } from '../src/services/shared/IntegrationHubService.ts';

test('scale config is validated, clamped and read back; reads fail clearly without bridge or setup', async () => {
  const store = new Map<string, string>();
  (globalThis as any).window = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  };
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);

  const hub = new IntegrationHubService();
  assert.deepEqual(hub.getScaleConfig(), DEFAULT_SCALE_CONFIG);

  const saved = hub.saveScaleConfig({ enabled: true, transport: 'serial', path: 'COM3', baudRate: 999999, requiredRepeats: 1 });
  assert.equal(saved.baudRate, 115200);
  assert.equal(saved.requiredRepeats, 2);
  assert.equal(hub.getScaleConfig().path, 'COM3');

  assert.throws(() => hub.saveScaleConfig({ transport: 'tcp', host: 'bad host!', port: 4001 }), /عنوان/);
  assert.throws(() => hub.saveScaleConfig({ transport: 'tcp', host: '10.0.0.5', port: 70000 }), /منفذ/);

  const noBridge = await hub.readScaleWeight();
  assert.equal(noBridge.ok, false);
  assert.match((noBridge as any).error, /سطح المكتب/);

  (globalThis as any).window.ceramisys = { scale: { read: async () => ({ ok: true, weightKg: 1.5, stable: true }) } };
  hub.saveScaleConfig({ transport: 'serial', path: '' });
  assert.match((await hub.readScaleWeight() as any).error, /لم يُضبط/);
  hub.saveScaleConfig({ path: 'COM3' });
  assert.deepEqual(await hub.readScaleWeight(), { ok: true, weightKg: 1.5 });
});

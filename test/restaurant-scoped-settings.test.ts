import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantScopedSettingsService } from '../src/services/domains/restaurant/RestaurantScopedSettingsService.ts';
import { RestaurantSettingsService } from '../src/services/domains/restaurant/RestaurantSettingsService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);

test('scoped settings: branch/device precedence without affecting other branches, audit, backup/restore, dry-run test, masked integrations, doc templates, global audit', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'scoped settings test');
  const svc = new RestaurantScopedSettingsService();
  const branches = q<any>(`SELECT id FROM branches ORDER BY id LIMIT 2`);
  const [b1, b2] = [branches[0]?.id, branches[1]?.id ?? 'br_other'];
  assert.ok(b1);

  // Global vs branch vs device precedence, with provenance.
  svc.setScopedSetting('GLOBAL', '', 'serviceChargePct', 10);
  svc.setScopedSetting('BRANCH', b1, 'serviceChargePct', 15);
  svc.setScopedSetting('DEVICE', 'POS-TEST-1', 'serviceChargePct', 20);
  const forB1Device = svc.resolveSettings(b1, 'POS-TEST-1');
  assert.equal(forB1Device.values.serviceChargePct, 20);
  assert.equal((forB1Device.provenance.serviceChargePct as any).scopeType, 'DEVICE');
  const forB1 = svc.resolveSettings(b1);
  assert.equal(forB1.values.serviceChargePct, 15);
  assert.equal((forB1.provenance.serviceChargePct as any).scopeType, 'BRANCH');
  const forB2 = svc.resolveSettings(b2);
  assert.equal(forB2.values.serviceChargePct, 10, 'changing branch A must not affect branch B');
  assert.equal((forB2.provenance.serviceChargePct as any).scopeType, 'GLOBAL');

  // Brand/locale/preorder keys exist only in scoped store.
  svc.setScopedSetting('BRANCH', b1, 'businessName', 'مطعم الاختبار');
  svc.setScopedSetting('BRANCH', b1, 'preorderEnabled', true);
  svc.setScopedSetting('DEVICE', 'POS-TEST-1', 'receiptHeader', 'فرع الاختبار');
  assert.equal(svc.resolveSettings(b1, 'POS-TEST-1').values.businessName, 'مطعم الاختبار');
  assert.equal(svc.resolveSettings(b2).values.businessName, undefined);

  // Validation + scope restrictions.
  assert.throws(() => svc.setScopedSetting('DEVICE', 'POS-TEST-1', 'defaultDeliveryFee', 10), /غير متاح لنطاق DEVICE/);
  assert.throws(() => svc.setScopedSetting('BRANCH', b1, 'serviceChargePct', 150), /≤ 100/);
  assert.throws(() => svc.setScopedSetting('BRANCH', b1, 'openTime', '25:99'), /HH:MM/);
  assert.throws(() => svc.setScopedSetting('BRANCH', b1, 'timezone', 'Mars/Olympus'), /منطقة زمنية/);

  // Dry-run test does not persist.
  const bad = svc.testSettings('BRANCH', b1, { serviceChargePct: 999 });
  assert.equal(bad.ok, false);
  assert.equal(svc.getScopedSettings('BRANCH', b1).serviceChargePct, 15);
  const good = svc.testSettings('BRANCH', b1, { serviceChargePct: 12 });
  assert.equal(good.ok, true);
  assert.equal(svc.getScopedSettings('BRANCH', b1).serviceChargePct, 15, 'test must not persist');

  // Audit log captures old→new.
  const audit = svc.getSettingsAudit(50);
  assert.ok(audit.some((a) => a.key === 'serviceChargePct' && a.scopeId === b1 && a.newValue === 15));

  // Backup + restore.
  const backup = svc.backupSettings('BRANCH', b1, 'نسخة اختبار');
  assert.ok(backup.keys >= 2);
  svc.setScopedSetting('BRANCH', b1, 'serviceChargePct', 33);
  assert.equal(svc.getScopedSettings('BRANCH', b1).serviceChargePct, 33);
  const restored = svc.restoreBackup(backup.id);
  assert.ok(restored.restored >= 2);
  assert.equal(svc.getScopedSettings('BRANCH', b1).serviceChargePct, 15);

  // Deleting a scoped override falls back to the parent scope.
  svc.deleteScopedSetting('BRANCH', b1, 'serviceChargePct');
  assert.equal(svc.resolveSettings(b1).values.serviceChargePct, 10);

  // Integrations: secrets masked on read, preserved on masked re-save, config test.
  const gw = await svc.saveIntegration({ branchId: b1, kind: 'WEBHOOK', name: 'Webhook اختبار', config: { url: 'https://example.com/hooks/restaurant', secret: 'sk_live_123456' } });
  assert.ok(String(gw.config.secret).startsWith('•••'));
  assert.ok(!String(JSON.stringify(gw.config)).includes('sk_live_123456'));
  await assert.rejects(() => svc.saveIntegration({ branchId: b1, kind: 'PAYMENT_GATEWAY', name: 'بوابة ممنوعة', config: {} }), /غير مدعومة/);
  const gwTest = svc.testIntegration(gw.id);
  assert.equal(gwTest.ok, true);
  const wh = await svc.saveIntegration({ branchId: b1, kind: 'WEBHOOK', name: 'خطاف ناقص', config: { url: 'http://insecure.example.com/hook' } });
  const whTest = svc.testIntegration(wh.id);
  assert.equal(whTest.ok, false, 'http webhook + missing secret must fail the pre-publish test');

  // Document templates with a single default per kind.
  const t1 = svc.saveDocumentTemplate({ branchId: b1, kind: 'RECEIPT', name: 'إيصال افتراضي', bodyTemplate: '{branch} {total}', isDefault: true });
  const t2 = svc.saveDocumentTemplate({ branchId: b1, kind: 'RECEIPT', name: 'إيصال بديل', bodyTemplate: 'بديل', isDefault: true });
  const templates = svc.getDocumentTemplates().filter((t) => t.branchId === b1 && t.kind === 'RECEIPT');
  assert.equal(templates.find((t) => t.id === t2.id)?.isDefault, true);
  assert.equal(templates.find((t) => t.id === t1.id)?.isDefault, false);

  // Global settings save is audited with changed keys.
  const before = q<any>(`SELECT COUNT(*) AS n FROM audit_logs WHERE action='تعديل إعدادات مطعم عامة'`)[0].n;
  const base = new RestaurantSettingsService();
  const vals = base.getSettings();
  base.saveSettings({ ...vals, taxPct: vals.taxPct === 14 ? 15 : 14 });
  const after = q<any>(`SELECT COUNT(*) AS n FROM audit_logs WHERE action='تعديل إعدادات مطعم عامة'`)[0].n;
  assert.ok(Number(after) > Number(before), 'global settings change must be audited');
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantHaccpService, evaluateHaccpReading } from '../src/services/domains/restaurant/RestaurantHaccpService.ts';

test('evaluateHaccpReading enforces min/max and checklist', () => {
  const t = { checkType: 'TEMPERATURE' as const, minValue: 0, maxValue: 5 };
  assert.equal(evaluateHaccpReading(t, 4), true);
  assert.equal(evaluateHaccpReading(t, 7), false);
  assert.equal(evaluateHaccpReading(t, -1), false);
  assert.throws(() => evaluateHaccpReading(t, null));
  assert.equal(evaluateHaccpReading({ checkType: 'CHECKLIST', minValue: null, maxValue: null }, undefined, true), true);
});

test('haccp: failed check needs corrective action; overdue and last result are reported', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'haccp test');
  const svc = new RestaurantHaccpService();
  const id = svc.saveCheckpoint({ name: `ثلاجة ${Date.now()}`, checkType: 'TEMPERATURE', minValue: 0, maxValue: 5, frequencyHours: 4 });
  assert.equal(svc.getCheckpoints().find((c) => c.id === id)?.overdue, true);
  assert.throws(() => svc.recordCheck({ checkpointId: id, value: 9 }), /الإجراء التصحيحي/);
  const ok = svc.recordCheck({ checkpointId: id, value: 3 });
  assert.equal(ok.passed, true);
  assert.equal(svc.getCheckpoints().find((c) => c.id === id)?.overdue, false);
  const bad = svc.recordCheck({
    checkpointId: id,
    value: 9,
    correctiveAction: 'نقل المنتجات',
    correctiveOwner: user.fullName,
  });
  assert.equal(bad.passed, false);
  assert.equal(svc.getCheckpoints().find((c) => c.id === id)?.lastPassed, false);
  assert.equal(svc.getLogs({ checkpointId: id, onlyFailed: true }).length, 1);
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantAlertsService } from '../src/services/domains/restaurant/RestaurantAlertsService.ts';

test('alert lifecycle: first seen, acknowledge, assign, close needs note, log kept, reopens next day', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'alert lifecycle test');
  const svc = new RestaurantAlertsService();
  const key = `test-alert-${Date.now()}`;
  assert.equal(svc.syncStates([key])[key].status, 'OPEN');
  assert.throws(() => svc.close('missing-key', 'x'), /غير مسجل/);
  svc.acknowledge(key);
  assert.equal(svc.getStates()[key].status, 'ACKNOWLEDGED');
  const users = svc.getAssignableUsers();
  svc.assign(key, users[0].id);
  assert.equal(svc.getStates()[key].assigneeId, users[0].id);
  assert.throws(() => svc.close(key, '  '), /ما تم/);
  svc.close(key, 'تم استبدال الطابعة');
  assert.equal(svc.getStates()[key].status, 'CLOSED');
  assert.throws(() => svc.acknowledge(key), /مغلق/);
  // Still firing on the same day: stays closed.
  assert.equal(svc.syncStates([key])[key].status, 'CLOSED');
  // Pretend it was closed yesterday: the next sighting reopens it.
  db.run(`UPDATE restaurant_alert_states SET closed_at = datetime('now', '-2 day') WHERE alert_key = ?`, [key]);
  assert.equal(svc.syncStates([key])[key].status, 'OPEN');
  const actions = svc.getLog(key).map((e) => e.action).reverse();
  assert.deepEqual(actions, ['FIRST_SEEN', 'ACKNOWLEDGE', 'ASSIGN', 'CLOSE', 'REOPEN']);
});

test('scan raises a sync alert when outbox events failed for the branch', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const { BranchAccessService } = await import('../src/services/domains/auth/BranchAccessService.ts');
  const branch = new BranchAccessService().getCurrentBranchId();
  db.run(`INSERT INTO sync_outbox (event_id, branch_id, entity_type, entity_id, operation_type, payload, delivery_status, last_error) VALUES (?, ?, 'x', 'e1', 'UPDATE', '{}', 'DEAD_LETTER', 'timeout')`, [`ev_${Date.now()}`, branch]);
  const scan = new RestaurantAlertsService().scan();
  const alert = scan.alerts.find((a) => a.id === 'sync-failures');
  assert.ok(alert, 'sync alert missing');
  assert.equal(alert!.severity, 'CRITICAL');
});

test('print failures are recorded once per station, raise an alert and clear when resolved', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const { RestaurantPrintFailureService } = await import('../src/services/domains/restaurant/RestaurantPrintFailureService.ts');
  const pf = new RestaurantPrintFailureService();
  const station = `مطبخ ساخن ${Date.now()}`;
  const id1 = pf.record(station, 'timeout');
  assert.equal(pf.record(station, 'again'), id1, 'same station must not duplicate while open');
  assert.ok(pf.getOpen().some((f) => f.stationName === station));
  const alert = new RestaurantAlertsService().scan().alerts.find((a) => a.id === 'print-failures');
  assert.ok(alert && alert.severity === 'CRITICAL');
  pf.resolveStation(station);
  assert.ok(!pf.getOpen().some((f) => f.stationName === station));
});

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

test('alert rules: 5 severities, SLA, escalation, notification cooldown, dedupe occurrences, documented close outcome, stats', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const svc = new RestaurantAlertsService();
  const key = `rule-alert-${Date.now()}`;
  const alert = { id: key, severity: 'WARNING' as const, title: 'اختبار', detail: 'x', owner: 'مدير الفرع', actionLabel: 'فتح', actionPath: '/restaurant' };

  // Custom rule overrides severity and sets a tight SLA/escalation.
  const rule = svc.saveRule({ alertKey: key, severity: 'CRITICAL', slaMinutes: 1, escalateAfterMinutes: 1, channels: ['IN_APP', 'EMAIL'], cooldownMinutes: 60 });
  assert.equal(rule.severity, 'CRITICAL');
  const applied = svc.applyRules([alert]);
  assert.equal(applied[0].severity, 'CRITICAL');

  // First sighting creates ONE state; repeat sightings only bump occurrence_count (dedupe).
  const st1 = svc.syncStates([key], applied);
  assert.equal(st1[key].status, 'OPEN');
  assert.ok(st1[key].slaDueAt, 'SLA due must be stamped from the rule');
  const before = (svc.getStates()[key].occurrenceCount ?? 1);
  svc.syncStates([key], applied);
  const after = svc.getStates()[key];
  assert.equal(after.occurrenceCount ?? 0, before + 1, 'repeat sighting must count as occurrence, not a duplicate row');
  assert.equal(Object.keys(svc.getStates()).filter((k) => k === key).length, 1);

  // Acknowledge stamps who/when; notification respects cooldown.
  svc.acknowledge(key);
  assert.ok(svc.getStates()[key].acknowledgedAt);
  const n1 = svc.notifyAlert(key);
  assert.equal(n1.skipped, false);
  const n2 = svc.notifyAlert(key);
  assert.equal(n2.skipped, true, 'second notification within cooldown must be skipped');
  const notifs = db.query<any>(`SELECT channel, status FROM restaurant_alert_notifications WHERE alert_key=?`, [key]);
  assert.ok(notifs.some((n: any) => n.channel === 'IN_APP' && n.status === 'SENT'));
  assert.ok(notifs.some((n: any) => n.channel === 'EMAIL' && n.status === 'PENDING'), 'external channels must be queued, not faked as sent');

  // Past SLA -> auto-escalation assigns a responsible user and bumps the level.
  db.run(`UPDATE restaurant_alert_states SET first_seen_at = datetime('now','-3 hour'), acknowledged_at = datetime('now','-3 hour'), sla_due_at = datetime('now','-2 hour') WHERE alert_key=?`, [key]);
  const escalated = svc.autoEscalateOverdue();
  assert.ok(escalated.includes(key), 'overdue alert must auto-escalate');
  const esc = svc.getStates()[key];
  assert.ok((esc.escalationLevel ?? 0) >= 1 && esc.assigneeId, 'escalation must assign a responsible user');

  // Close requires cause note AND documented outcome; stats then measure resolution time.
  svc.close(key, 'تلف حساس الحرارة', 'استُبدل الحساس وعادت القراءات طبيعية');
  const closed = svc.getStates()[key];
  assert.equal(closed.status, 'CLOSED');
  assert.equal(closed.closeOutcome, 'استُبدل الحساس وعادت القراءات طبيعية');
  const stats = svc.getAlertStats();
  assert.ok(stats.avgResolutionMinutes !== null && stats.avgResolutionMinutes >= 0);
  assert.ok(stats.avgAckMinutes !== null);
  assert.ok(stats.recurring.some((r) => r.alertKey === key));

  // Disabled rule suppresses the alert entirely.
  svc.saveRule({ alertKey: key, enabled: false });
  assert.equal(svc.applyRules([alert]).length, 0);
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

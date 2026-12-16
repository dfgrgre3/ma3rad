import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantEngagementService } from '../src/services/domains/restaurant/RestaurantEngagementService.ts';

async function prepare() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'feedback completion test');
  db.run(`INSERT OR IGNORE INTO customers (id, code, name, phone) VALUES ('cus_fb_1', 'C-FB-1', 'عميل الشكاوى', '01000000001')`);
  return { db, svc: new RestaurantEngagementService() };
}

test('complaints: low rating derives CRITICAL severity + SLA due; analytics group by category (success)', async () => {
  const { svc } = await prepare();
  const fb = svc.saveFeedback({ rating: 1, comment: 'طعام بارد', isComplaint: true, category: 'FOOD_QUALITY', customerId: 'cus_fb_1', customerName: 'عميل الشكاوى' });
  assert.equal(fb.severity, 'CRITICAL');
  assert.equal(fb.priority, 'CRITICAL');
  assert.ok(fb.slaDueAt);
  const dueMs = Date.parse(fb.slaDueAt);
  assert.ok(dueMs > Date.now() && dueMs <= Date.now() + 5 * 3600000, String(fb.slaDueAt));
  assert.equal(fb.slaBreached, false);

  const analytics = svc.getFeedbackAnalytics();
  assert.ok(analytics.byCategory.some((c) => c.key === 'FOOD_QUALITY' && c.count >= 1));
  assert.ok('slaBreached' in analytics);
});

test('complaints: closing requires documented root cause, final close requires measured satisfaction (failure paths)', async () => {
  const { svc } = await prepare();
  const fb = svc.saveFeedback({ rating: 2, comment: 'خدمة بطيئة', isComplaint: true, category: 'SERVICE', customerId: 'cus_fb_1' });
  assert.throws(() => svc.updateComplaint(fb.id, { status: 'RESOLVED' }), /سبب الجذر/);
  svc.updateComplaint(fb.id, { status: 'RESOLVED', rootCause: 'ازدحام وردية واحدة — عُدّلت الجدولة' });
  assert.equal(svc.getFeedback().find((f) => f.id === fb.id)?.status, 'RESOLVED');
  assert.throws(() => svc.updateComplaint(fb.id, { status: 'CLOSED' }), /رضا العميل/);
  svc.recordFollowUp(fb.id, 5);
  svc.updateComplaint(fb.id, { status: 'CLOSED' });
  const closed = svc.getFeedback().find((f) => f.id === fb.id)!;
  assert.equal(closed.status, 'CLOSED');
  assert.equal(closed.followUpRating, 5);
  assert.ok(closed.rootCause?.includes('ازدحام'));
});

test('complaints: SLA breach escalates priority once; compensation granted exactly once', async () => {
  const { db, svc } = await prepare();
  const fb = svc.saveFeedback({ rating: 3, comment: 'تأخير', isComplaint: true, category: 'DELAY', customerId: 'cus_fb_1' });
  assert.equal(fb.severity, 'MEDIUM');
  db.run(`UPDATE restaurant_feedback SET sla_due_at = datetime('now','-2 hours') WHERE id = ?`, [fb.id]);

  const before = svc.getFeedback().find((f) => f.id === fb.id)!;
  assert.equal(before.slaBreached, true);
  const escalated = svc.escalateBreaching();
  assert.ok(escalated >= 1);
  const after = svc.getFeedback().find((f) => f.id === fb.id)!;
  assert.ok(after.escalatedAt);
  assert.equal(after.priority, 'HIGH');
  // Second escalation is a no-op for this complaint
  const again = svc.escalateBreaching();
  assert.equal(svc.getFeedback().find((f) => f.id === fb.id)!.priority, after.priority);
  void again;

  const balanceBefore = svc.getLoyaltyBalance('cus_fb_1');
  await svc.grantCompensation(fb.id, { type: 'POINTS', value: 25, note: 'اعتذار عن التأخير' });
  assert.equal(svc.getLoyaltyBalance('cus_fb_1'), balanceBefore + 25);
  await assert.rejects(svc.grantCompensation(fb.id, { type: 'POINTS', value: 10 }), /مسبقاً/);
});

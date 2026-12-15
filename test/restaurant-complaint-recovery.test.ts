import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantEngagementService } from '../src/services/domains/restaurant/RestaurantEngagementService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);

test('complaint recovery: lifecycle, one compensation, points, coupon, follow-up and stats', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'complaint test');
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_cmp', 'CMP-1', 'عميل شكوى', '010')`);

  const svc = new RestaurantEngagementService();
  const a = svc.saveFeedback({ rating: 1, comment: 'الأكل بارد', isComplaint: true, category: 'FOOD_QUALITY', customerId: 'cus_cmp' });
  assert.equal(a.status, 'OPEN');
  assert.equal(a.customerId, 'cus_cmp');
  assert.equal(a.category, 'FOOD_QUALITY');

  const guest = svc.saveFeedback({ rating: 2, isComplaint: true, customerId: 'cust_cash' });
  assert.equal(guest.customerId, null, 'shared cash customer must never be rewarded');
  await assert.rejects(svc.grantCompensation(guest.id, { type: 'POINTS', value: 50 }), /عميل محدد/);

  await svc.grantCompensation(a.id, { type: 'POINTS', value: 100, note: 'اعتذار' });
  assert.equal(svc.getLoyaltyBalance('cus_cmp'), 100);
  await assert.rejects(svc.grantCompensation(a.id, { type: 'POINTS', value: 10 }), /مسبقاً/);
  assert.equal(svc.getFeedback().find((f) => f.id === a.id)!.status, 'IN_PROGRESS');

  const b = svc.saveFeedback({ rating: 2, isComplaint: true, category: 'DELAY', customerId: 'cus_cmp' });
  const note = await svc.grantCompensation(b.id, { type: 'COUPON', value: 20 });
  assert.match(note ?? '', /SORRY-/);
  assert.ok(svc.getCoupons().some((c) => note!.includes(c.code)));

  svc.updateComplaint(a.id, { status: 'RESOLVED', rootCause: 'خطأ تحضير — عُدّلت وصفة التسخين' });
  svc.recordFollowUp(a.id, 5);
  assert.throws(() => svc.recordFollowUp(a.id, 9), /بين 1 و 5/);
  const plain = svc.saveFeedback({ rating: 5, comment: 'ممتاز' });
  assert.throws(() => svc.updateComplaint(plain.id, { status: 'RESOLVED' }), /غير مسجل كشكوى/);

  const stats = svc.getRecoveryStats();
  assert.equal(stats.resolved, 1);
  assert.equal(stats.followUps, 1);
  assert.equal(stats.recoveredPct, 100);
  assert.ok(stats.byCategory.some((c) => c.category === 'FOOD_QUALITY'));
  assert.ok(q(`SELECT id FROM audit_logs WHERE action = 'صرف تعويض لشكوى عميل'`).length >= 2);
});

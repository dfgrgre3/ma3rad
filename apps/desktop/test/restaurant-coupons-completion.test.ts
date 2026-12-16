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
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'coupons completion test');
  return { db, user, svc: new RestaurantEngagementService() };
}

const uniq = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

test('coupons: campaign budget blocks over-budget validation and auto-stops at exhaustion', async () => {
  const { svc } = await prepare();
  const code = `BUD${uniq()}`.slice(0, 14);
  const coupon = await svc.saveCoupon({ code, type: 'FIXED', value: 10, budget: 20 });
  assert.equal((await svc.validateCoupon(code, 100, coupon.branchId ?? undefined)).discount, 10);

  await svc.redeemCoupon(coupon.id, 'ord_cp_1', 1000, {});
  await svc.redeemCoupon(coupon.id, 'ord_cp_2', 1000, {});
  // Budget (20) reached → auto-deactivated
  const after = svc.getCoupons().find((c) => c.id === coupon.id)!;
  assert.equal(after.isActive, false);
  assert.equal(after.discountCost, 20);
  await assert.rejects(svc.validateCoupon(code, 100, coupon.branchId ?? undefined), /غير صالح/);
});

test('coupons: maxUses auto-stop and expiry/min-order rejections (failure paths)', async () => {
  const { svc } = await prepare();
  const code1 = `ONE${uniq()}`.slice(0, 14);
  const single = await svc.saveCoupon({ code: code1, type: 'PERCENT', percentValue: 10, maxUses: 1 });
  assert.equal((await svc.validateCoupon(code1, 200, single.branchId ?? undefined)).discount, 20);
  await svc.redeemCoupon(single.id, 'ord_cp_3', 2000, {});
  assert.equal(svc.getCoupons().find((c) => c.id === single.id)!.isActive, false);
  await assert.rejects(svc.validateCoupon(code1, 200, single.branchId ?? undefined), /غير صالح/);

  const code2 = `MIN${uniq()}`.slice(0, 14);
  const minCoupon = await svc.saveCoupon({ code: code2, type: 'FIXED', value: 15, minOrder: 500 });
  await assert.rejects(svc.validateCoupon(code2, 100, minCoupon.branchId ?? undefined), /الحد الأدنى/);
  assert.equal((await svc.validateCoupon(code2, 600, minCoupon.branchId ?? undefined)).discount, 15);

  const code3 = `EXP${uniq()}`.slice(0, 14);
  const expired = await svc.saveCoupon({ code: code3, type: 'FIXED', value: 5, endsAt: '2000-01-01' });
  await assert.rejects(svc.validateCoupon(code3, 100, expired.branchId ?? undefined), /منتهي/);
});

test('coupons: stacking priority — non-stackable wins alone, stackables combine in order', async () => {
  const { svc } = await prepare();
  const branchId = svc.getCoupons()[0]?.branchId ?? undefined;
  const mk = async (suffix: string, value: number, priority: number, stackable: boolean) => {
    const code = `${suffix}${uniq()}`.slice(0, 14);
    const c = await svc.saveCoupon({ code, type: 'FIXED', value, priority, stackable });
    return { code, branchId: c.branchId ?? branchId };
  };
  const a = await mk('STA', 10, 1, true);
  const b = await mk('STB', 20, 5, true);
  const c = await mk('STC', 30, 10, false);

  const stacked = await svc.validateCouponStack([a.code, b.code], 100, a.branchId);
  assert.equal(stacked.totalDiscount, 30);
  assert.equal(stacked.applied.length, 2);

  const exclusive = await svc.validateCouponStack([a.code, c.code], 100, a.branchId);
  assert.equal(exclusive.totalDiscount, 30);
  assert.equal(exclusive.applied.length, 1);
  assert.equal(exclusive.applied[0].code, c.code);
});

test('coupons: abuse velocity signal + impact accounting', async () => {
  const { svc } = await prepare();
  const code = `ABS${uniq()}`.slice(0, 14);
  const coupon = await svc.saveCoupon({ code, type: 'FIXED', value: 5 });
  const customerId = 'cus_cp_abuse';
  for (let i = 0; i < 5; i++) await svc.redeemCoupon(coupon.id, `ord_cp_ab_${i}`, 500, { customerId });
  const abuse = svc.getAbuseReport();
  assert.ok(abuse.some((x) => x.subject.includes(customerId)), JSON.stringify(abuse));
  const impact = svc.getCouponImpact(coupon.id);
  assert.equal(impact.redemptions, 5);
  assert.equal(impact.discountCost, 25);
});

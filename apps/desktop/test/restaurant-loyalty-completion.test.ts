import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantEngagementService } from '../src/services/domains/restaurant/RestaurantEngagementService.ts';
import { RestaurantCrmService } from '../src/services/domains/restaurant/RestaurantCrmService.ts';

async function prepare() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'loyalty completion test');
  return { db, user, svc: new RestaurantEngagementService(), crm: new RestaurantCrmService() };
}

const ensureCustomer = (db: DatabaseManager, id: string) => {
  db.run(`INSERT OR IGNORE INTO customers (id, code, name, phone) VALUES (?, ?, ?, ?)`, [id, `C-${id}`, `عميل ${id}`, '01000000000']);
};

test('loyalty: earn on eligible items only, tier multiplier applies, ledger stays consistent', async () => {
  const { db, svc, crm } = await prepare();
  ensureCustomer(db, 'cus_loyal_a');
  // Tier: members with >=100 pts earn ×2
  crm.saveTier({ name: `VIP${Date.now()}`, minPoints: 100, earnMultiplier: 2 });
  await svc.adjustPoints('cus_loyal_a', 100, 'EARN', 'رصيد افتتاحي اختبار');

  // Order: items total 50 (eligible), but caller total incl. tax/fees is 999 — earn must use 50.
  db.run(`INSERT OR IGNORE INTO restaurant_orders (id, branch_id, customer_id, status, created_at) VALUES ('ord_loyal_1', 'br_main', 'cus_loyal_a', 'BILLED', CURRENT_TIMESTAMP)`);
  db.run(`INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status) VALUES ('oi_loyal_1', 'ord_loyal_1', 'prod_loyal', 2, 2500, 'SERVED')`);
  await svc.earnForOrder('cus_loyal_a', 'ord_loyal_1', 999, 1);
  // eligible 50 pts × tier ×2 = 100 → balance 100 + 100 = 200 (NOT 999-based)
  assert.equal(svc.getLoyaltyBalance('cus_loyal_a'), 200);

  const integ = svc.getIntegrityReport();
  assert.equal(integ.mismatches.filter((m) => m.customerId === 'cus_loyal_a').length, 0);
  const econ = svc.getProgramEconomics(0.1);
  assert.ok(econ.liability >= 20); // >= this customer's 200 pts × 0.1
});

test('loyalty: insufficient balance and frozen account are rejected; large manual adjust needs a reason', async () => {
  const { db, svc } = await prepare();
  ensureCustomer(db, 'cus_loyal_b');
  await svc.adjustPoints('cus_loyal_b', 50, 'EARN', 'شحن اختبار');
  await assert.rejects(svc.redeemPointsForOrder('cus_loyal_b', 51, 'ord_loyal_x', 0.1), /لا يكفي/);
  assert.equal(svc.getLoyaltyBalance('cus_loyal_b'), 50);

  await svc.setLoyaltyFrozen('cus_loyal_b', true);
  await assert.rejects(svc.redeemPointsForOrder('cus_loyal_b', 10, 'ord_loyal_y', 0.1), /مجمد/);
  await svc.setLoyaltyFrozen('cus_loyal_b', false);

  const value = await svc.redeemPointsForOrder('cus_loyal_b', 20, 'ord_loyal_z', 0.1);
  assert.equal(value, 2);
  assert.equal(svc.getLoyaltyBalance('cus_loyal_b'), 30);

  // Large manual adjustment without a documented reason is rejected
  await assert.rejects(svc.adjustPoints('cus_loyal_b', 6000, 'ADJUST'), /سبب/);
  await svc.adjustPoints('cus_loyal_b', 6000, 'ADJUST', 'تصحيح موثق اختبار');
  assert.equal(svc.getLoyaltyBalance('cus_loyal_b'), 6030);
});

test('loyalty: expiring-soon warning lists inactive accounts, then expiry zeroes them with a ledger entry', async () => {
  const { db, svc } = await prepare();
  ensureCustomer(db, 'cus_loyal_c');
  await svc.adjustPoints('cus_loyal_c', 40, 'EARN', 'رصيد للانتهاء');
  const accountId = svc.getLoyaltyAccounts().find((a) => a.customerId === 'cus_loyal_c')!.id;
  // Backdate last activity to 25 days ago; expiry window is 30 days → warns within 7 days
  db.run(`UPDATE restaurant_loyalty_transactions SET created_at = datetime('now','-25 days') WHERE account_id = ?`, [accountId]);
  db.run(`UPDATE restaurant_loyalty_accounts SET updated_at = datetime('now','-25 days') WHERE id = ?`, [accountId]);

  const soon = svc.getExpiringSoon(30, 7);
  assert.ok(soon.some((s) => s.customerId === 'cus_loyal_c' && s.points === 40), JSON.stringify(soon));

  const result = await svc.expireInactivePoints(20);
  assert.ok(result.accounts >= 1 && result.points >= 40);
  assert.equal(svc.getLoyaltyBalance('cus_loyal_c'), 0);
  const txns = svc.getLoyaltyTransactions(accountId);
  assert.ok(txns.some((t) => t.type === 'ADJUST' && t.balanceAfter === 0));
  // Integrity still clean after expiry
  const integ = svc.getIntegrityReport();
  assert.equal(integ.mismatches.filter((m) => m.customerId === 'cus_loyal_c').length, 0);
});

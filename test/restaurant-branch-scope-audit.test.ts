import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantCrmService } from '../src/services/domains/restaurant/RestaurantCrmService.ts';
import { RestaurantDeliveryService } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import { RestaurantItem360Service } from '../src/services/domains/restaurant/RestaurantItem360Service.ts';
import type { User } from '../src/types/auth/identity.ts';

const limited: User = {
  id: 'usr_scope_a', username: 'scope-a', fullName: 'Branch A User',
  role: 'SALES', isActive: true, createdAt: '', updatedAt: '',
};

test('restaurant branch scope: branch-A user cannot see branch-B CRM/delivery/item360 data; chain admin can', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false; admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], admin, 'branch scope audit test');

  db.run(`INSERT OR REPLACE INTO branches (id, code, name, is_main, is_active, company_id) VALUES ('br_scope_a','SC-A','Scope A',0,1,'cmp_main'),('br_scope_b','SC-B','Scope B',0,1,'cmp_main')`);
  db.run(`INSERT OR REPLACE INTO warehouses (id, name, code, branch_id, company_id, is_active) VALUES ('wh_scope_a','Scope A WH','SC-WA','br_scope_a','cmp_main',1),('wh_scope_b','Scope B WH','SC-WB','br_scope_b','cmp_main',1)`);
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active, branch_scope) VALUES (?,?,'test',?,'SALES',1,'ASSIGNED')`, [limited.id, limited.username, limited.fullName]);
  db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) VALUES (?, 'br_scope_a')`, [limited.id]);
  for (const p of ['restaurant.view', 'restaurant.reports.view'])
    db.run(`INSERT OR REPLACE INTO user_permissions (user_id, permission_code, effect) VALUES (?, ?, 'GRANT')`, [limited.id, p]);

  db.run(`INSERT OR REPLACE INTO products (id, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_stock_level, is_active, company_id) VALUES ('prod_scope','SC-P','SC-BAR','Scope Item','cat_floor','br_cleo','GRADE_1','60x60','PCS','PCS',1,1,100,1000,0,1,'cmp_main')`);
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone, customer_type, company_id, is_active) VALUES ('cus_scope','SC-C','Scope Customer','0111','RETAIL','cmp_main',1),('cus_scope_bonly','SC-CB','B Only Customer','0222','RETAIL','cmp_main',1)`);

  const order = (id: string, branch: string, wh: string, customer: string, created: string, fee: number) =>
    db.run(`INSERT OR REPLACE INTO restaurant_orders (id, order_number, branch_id, warehouse_id, customer_id, status, delivery_fee_minor, created_at) VALUES (?,?,?, ?, ?, 'BILLED', ?, ?)`, [id, id.toUpperCase(), branch, wh, customer, fee, created]);
  const item = (id: string, oid: string, qty: number, readyAt: string | null = null) =>
    db.run(`INSERT OR REPLACE INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, ready_at) VALUES (?,?, 'prod_scope', ?, 1000, 'SERVED', ?)`, [id, oid, qty, readyAt]);

  order('ord_scope_a', 'br_scope_a', 'wh_scope_a', 'cus_scope', '2026-01-05 10:00:00', 300);
  item('oi_scope_a', 'ord_scope_a', 2, '2026-01-05 10:30:00');
  order('ord_scope_b', 'br_scope_b', 'wh_scope_b', 'cus_scope', '2026-01-05 10:00:00', 700);
  item('oi_scope_b', 'ord_scope_b', 5, '2026-01-05 15:00:00');
  order('ord_scope_aprev', 'br_scope_a', 'wh_scope_a', 'cus_scope', '2025-12-05 10:00:00', 0);
  item('oi_scope_aprev', 'ord_scope_aprev', 3);
  order('ord_scope_bprev', 'br_scope_b', 'wh_scope_b', 'cus_scope', '2025-12-05 10:00:00', 0);
  item('oi_scope_bprev', 'ord_scope_bprev', 7);
  order('ord_scope_bonly', 'br_scope_b', 'wh_scope_b', 'cus_scope_bonly', '2026-01-05 10:00:00', 0);
  item('oi_scope_bonly', 'ord_scope_bonly', 1);

  db.run(`INSERT OR REPLACE INTO restaurant_delivery_orders (id, order_id, status) VALUES ('del_scope_a','ord_scope_a','DELIVERED'),('del_scope_b','ord_scope_b','DELIVERED')`);
  db.run(`INSERT OR REPLACE INTO restaurant_loyalty_accounts (id, customer_id, branch_id, points_balance) VALUES ('rla_scope_b','cus_scope','br_scope_b',77)`);
  db.run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('ws_scope_a','wh_scope_a','prod_scope',4,0),('ws_scope_b','wh_scope_b','prod_scope',9,0)`);
  db.run(`INSERT OR REPLACE INTO restaurant_waste_records (id, waste_number, date, warehouse_id, branch_id, product_id, quantity, total_value, reason_id, reason_name, status) VALUES ('wr_scope_a','WR-A','2026-01-06','wh_scope_a','br_scope_a','prod_scope',1,100,'r1','test','APPROVED'),('wr_scope_b','WR-B','2026-01-06','wh_scope_b','br_scope_b','prod_scope',9,900,'r1','test','APPROVED')`);
  db.run(`INSERT OR REPLACE INTO restaurant_feedback (id, branch_id, customer_id, order_id, rating, is_complaint, status, created_at) VALUES ('fb_scope_a','br_scope_a','cus_scope','ord_scope_a',5,0,'OPEN','2026-01-06 10:00:00'),('fb_scope_b','br_scope_b','cus_scope','ord_scope_b',1,1,'OPEN','2026-01-06 10:00:00')`);

  // ── Branch-A limited user ──
  AuthService.setCurrentUser(limited);
  PermissionService.invalidate(limited);
  new BranchAccessService().setCurrentBranchId('br_scope_a', limited);

  const crm = new RestaurantCrmService();
  const list = crm.getCustomers('Scope Customer');
  const row = list.find((c) => c.id === 'cus_scope');
  assert.ok(row, 'branch-A customer listed');
  assert.equal(row!.ordersCount, 2, 'only branch-A billed orders counted (current + previous period)');
  assert.equal(row!.totalSpent, 53, 'only branch-A spend: (2+3) x 10.00 + 3.00 delivery fee');
  assert.equal(list.find((c) => c.id === 'cus_scope_bonly'), undefined, 'B-only customer hidden from list');

  const detail = crm.getCustomerDetail('cus_scope');
  assert.deepEqual(detail.orders.map((o) => o.id).sort(), ['ord_scope_a', 'ord_scope_aprev']);
  assert.equal(detail.loyaltyPoints, 0, 'branch-B loyalty points hidden');
  assert.deepEqual(detail.feedback.map((f) => f.id), ['fb_scope_a'], 'only branch-A feedback');
  assert.throws(() => crm.getCustomerDetail('cus_scope_bonly'), /الفرع الحالي/, 'B-only customer detail blocked');

  const delivery = new RestaurantDeliveryService().getDeliveryProfitability();
  assert.equal(delivery.orders, 1);
  assert.equal(delivery.feesCollected, 3);

  const report = new RestaurantItem360Service().getReport('prod_scope', '2026-01-01', '2026-01-31');
  assert.equal(report.sales.quantity, 2);
  assert.equal(report.stock.onHand, 4);
  assert.equal(report.waste.quantity, 1);
  assert.equal(report.feedback.count, 1);
  assert.equal(report.feedback.avgRating, 5);
  assert.equal(report.prep.actualAvgMinutes, 30, 'prep time scoped to branch A (B would be 300)');
  assert.equal(report.prep.stationPerformance[0]?.avgMinutes, 30);
  assert.equal(report.previousPeriod?.quantity, 3, 'previous period scoped to branch A');
  assert.deepEqual(report.byBranch.map((b) => b.branchName), ['Scope A']);

  // ── Chain-wide admin ──
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  const adminDetail = new RestaurantCrmService().getCustomerDetail('cus_scope_bonly');
  assert.deepEqual(adminDetail.orders.map((o) => o.id), ['ord_scope_bonly']);
  const adminDelivery = new RestaurantDeliveryService().getDeliveryProfitability();
  assert.ok(adminDelivery.orders >= 2 && adminDelivery.feesCollected >= 10);
  const adminReport = new RestaurantItem360Service().getReport('prod_scope', '2026-01-01', '2026-01-31');
  assert.ok(adminReport.sales.quantity >= 7, 'admin sees all branches');
  AuthService.logout();
});

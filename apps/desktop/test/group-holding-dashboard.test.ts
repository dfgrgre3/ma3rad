import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { GroupHoldingService } from '../src/services/domains/dashboard/GroupHoldingService.ts';

test('group holding overview returns real metrics', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  AuthService.setCurrentUser(admin);

  const branch = db.query<any>('SELECT id, company_id AS companyId FROM branches LIMIT 1')[0];
  const warehouse = db.query<any>('SELECT id FROM warehouses LIMIT 1')[0];
  const customer = db.query<any>('SELECT id FROM customers LIMIT 1')[0];
  const userId = admin.id;
  const today = new Date().toISOString().slice(0, 10);

  // Seed: sales invoice (amounts in cents)
  db.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, discount_amount, tax_amount, shipping_cost, extra_fees, total_amount, paid_amount, remaining_amount, payment_type, payment_status, invoice_status, total_cost, gross_profit, created_by)
     VALUES ('t_inv1', 'T-INV-1', ?, ?, ?, 10000, 0, 0, 0, 0, 10000, 0, 10000, 'CASH', 'UNPAID', 'COMPLETED', 4000, 6000, ?)`,
    [today, customer?.id ?? 'c1', warehouse?.id ?? 'w1', userId]
  );
  // Seed: expense via branch
  const register = db.query<any>('SELECT id FROM cash_registers LIMIT 1')[0];
  if (register) {
    db.run(
      `INSERT INTO expenses (id, category, amount, register_id, date, description, performed_by, branch_id)
       VALUES ('t_exp1', 'TEST', 2000, ?, ?, 'test expense', ?, ?)`,
      [register.id, today, userId, branch.id]
    );
  }
  // Seed: active project on the branch
  db.run(
    `INSERT INTO projects (id, code, name, customer_id, branch_id, status, created_by)
     VALUES ('t_prj1', 'T-PRJ-1', 'Test Project', ?, ?, 'ACTIVE', ?)`,
    [customer?.id ?? 'c1', branch.id, userId]
  );
  // Seed: production order (needs product + bom)
  let product = db.query<any>('SELECT id FROM products LIMIT 1')[0];
  if (!product) {
    const cat = db.query<any>('SELECT id FROM categories LIMIT 1')[0];
    const brand = db.query<any>('SELECT id FROM brands LIMIT 1')[0];
    db.run(
      `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, size)
       VALUES ('t_prod1', 'CERAMIC', 'T-SKU-1', 'T-BC-1', 'Test Product', ?, ?, '60x60')`,
      [cat?.id ?? 'cat1', brand?.id ?? 'brd1']
    );
    product = { id: 't_prod1' };
  }
  const bom = db.query<any>('SELECT id FROM bills_of_materials LIMIT 1')[0] ?? (() => {
    db.run(
      `INSERT INTO bills_of_materials (id, product_id, name, status, created_by)
       VALUES ('t_bom1', ?, 'Test BOM', 'ACTIVE', ?)`,
      [product.id, userId]
    );
    return { id: 't_bom1' };
  })();
  {
    db.run(
      `INSERT INTO production_orders (id, order_number, product_id, bom_id, quantity, status, branch_id, company_id, created_by)
       VALUES ('t_po1', 'T-PO-1', ?, ?, 5, 'IN_PROGRESS', ?, ?, ?)`,
      [product.id, bom.id, branch.id, branch.companyId, userId]
    );
  }
  // Seed: stock value
  if (warehouse) {
    db.run('UPDATE products SET cost_price = 500 WHERE id = ?', [product.id]);
    db.run(
      `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2) VALUES ('t_stk1', ?, ?, 10)`,
      [warehouse.id, product.id]
    );
  }
  // Seed: registered factory (PLANT site) on the company
  db.run(
    `INSERT INTO sites (id, company_id, branch_id, code, name, site_type, is_active)
     VALUES ('t_site1', ?, ?, 'F1', 'Test Factory', 'PLANT', 1)`,
    [branch.companyId, branch.id]
  );
  // Seed: pending approval on the branch
  db.run(
    `INSERT INTO approval_requests (id, request_number, request_type, branch_id, title, requested_by, status)
     VALUES ('t_apr1', 'T-APR-1', 'OTHER', ?, 'Test approval', ?, 'PENDING')`,
    [branch.id, userId]
  );

  const overview = new GroupHoldingService().getOverview('month');
  const c = overview.companies[0];
  console.log(JSON.stringify({ totals: overview.totals, company: c, alerts: overview.alerts }, null, 2));

  assert.ok(c.revenue > 0, 'revenue should be > 0');
  assert.ok(c.expenses > 0, 'expenses should be > 0');
  assert.ok(c.activeProjects >= 1, 'activeProjects should count seeded project');
  assert.ok(c.openOrders >= 1, 'openOrders should count seeded production order');
  assert.ok(overview.totals.pendingApprovals >= 1, 'pending approvals should count');
  assert.ok(c.factoryCount >= 1, 'factoryCount should count PLANT sites');
  assert.equal(overview.totals.baseCurrency, 'EGP');
  assert.ok(overview.totals.revenueBase > 0, 'base-currency revenue should aggregate');
});

test('group totals convert foreign-currency companies and report intercompany volume', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  AuthService.setCurrentUser(admin);

  const today = new Date().toISOString().slice(0, 10);
  const branch = db.query<any>('SELECT id, company_id AS companyId FROM branches LIMIT 1')[0];
  const warehouse = db.query<any>('SELECT id FROM warehouses LIMIT 1')[0];
  const customer = db.query<any>('SELECT id FROM customers LIMIT 1')[0];

  // شركة ثانية بعملة USD — سعر الصرف المسجل 0.033 وحدة أساس لكل دولار.
  db.run(
    `INSERT OR REPLACE INTO companies (id, code, name, currency, is_active, created_at, updated_at)
     VALUES ('cmp_usd_test', 'USD1', 'USD Test Co', 'USD', 1, datetime('now'), datetime('now'))`
  );
  db.run(
    `INSERT OR REPLACE INTO branches (id, code, name, company_id, is_active)
     VALUES ('br_usd_test', 'BR-USDT', 'USD Branch', 'cmp_usd_test', 1)`
  );
  db.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, company_id, branch_id, subtotal, discount_amount, tax_amount, shipping_cost, extra_fees, total_amount, paid_amount, remaining_amount, payment_type, payment_status, invoice_status, total_cost, gross_profit, created_by)
     VALUES ('t_inv_usd', 'T-INV-USD', ?, ?, ?, 'cmp_usd_test', 'br_usd_test', 10000, 0, 0, 0, 0, 10000, 0, 10000, 'CASH', 'UNPAID', 'COMPLETED', 4000, 6000, ?)`,
    [today, customer?.id ?? 'c1', warehouse?.id ?? 'w1', admin.id]
  );
  // طلب توريد داخلي مكتمل بين الشركتين — 2000 وحدة بعملة الطلب.
  db.run(
    `INSERT INTO intercompany_requests (id, request_number, from_company_id, to_company_id, from_warehouse_id, to_warehouse_id, status, currency, total_value)
     VALUES ('t_icr1', 'T-ICR-1', 'cmp_usd_test', ?, ?, ?, 'COMPLETED', 'USD', 200000)`,
    [branch.companyId, warehouse?.id ?? 'w1', warehouse?.id ?? 'w1']
  );
  db.run(`UPDATE intercompany_requests SET updated_at = ? WHERE id = 't_icr1'`, [today]);

  const overview = new GroupHoldingService().getOverview('month');
  const usd = overview.companies.find((c) => c.id === 'cmp_usd_test');
  assert.ok(usd, 'USD company should appear in overview');
  assert.equal(usd.revenue, 100);
  assert.ok(Math.abs(usd.revenueBase - 100 * 0.033) < 0.001, `USD revenue converted to base (got ${usd.revenueBase})`);
  assert.ok(overview.totals.intercompanyVolumeBase > 0, 'completed intercompany requests count toward volume');
});

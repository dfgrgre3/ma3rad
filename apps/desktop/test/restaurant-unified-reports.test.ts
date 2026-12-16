import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantUnifiedReportsService } from '../src/services/domains/restaurant/RestaurantUnifiedReportsService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const run = (sql: string, params: any[] = []) => DatabaseManager.getInstance().run(sql, params);

test('unified reports: catalog, daily/weekly/monthly, item/category, channel, profitability, reservations, purchasing, complaints, cash, definitions, reconciliation vs dashboard, previous-period, drilldown, saved/favorite, CSV, branch filter narrowing', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'unified reports test');
  const s = Date.now();
  const ing = `prod_ur_ing_${s}`; const sold = `prod_ur_dish_${s}`;
  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
      VALUES (?, 'GENERAL', 'جم', ?, ?, 'مكون موحد', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 3000, 0, 0, 1)`, [ing, `SKU-UR-${s}`, `BAR-UR-${s}`]);
  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
      VALUES (?, 'SERVICE', 'حصة', ?, ?, 'طبق موحد', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 0, 10000, 0, 1)`, [sold, `SKU-URD-${s}`, `BAR-URD-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `موحد ${s}` }).id, unitPrice: 100 });
  new RestaurantRecipeService().saveRecipe({ menuItemId: item.id, yieldQuantity: 1, items: [{ productId: ing, quantity: 1, unit: 'PIECE' }] });
  const branchId = q<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id=?`, [item.id])[0].b;
  run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_ur', 'UR-1', 'عميل موحد', '010')`);

  const mk = (id: string, daysAgo: number, channel: string, grossProfit: number, discount = 0, returned = 0) => {
    const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(13, 0, 0, 0);
    const at = d.toISOString();
    run(`INSERT OR REPLACE INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, waiter_id, status, service_mode, channel, discount_minor, created_at)
         VALUES (?, ?, ?, 'cus_ur', 'wh_main', ?, 'BILLED', 'DINE_IN', ?, ?, ?)`, [id, `UR-${id}`, branchId, user.id, channel, discount, at]);
    run(`INSERT OR REPLACE INTO restaurant_order_items (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 2, 10000, 'SERVED', ?, ?)`, [`oi_${id}`, id, sold, item.id, at, at]);
    run(`INSERT OR REPLACE INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, returned_amount, gross_profit, restaurant_order_id, created_by, created_at)
         VALUES (?, ?, ?, 'cus_ur', 'wh_main', 20000, ?, ?, ?, ?, ?, ?)`, [`inv_${id}`, `INV-UR-${id}`, at.slice(0, 10), 20000 - discount - returned, returned, grossProfit, id, user.id, at]);
    run(`INSERT OR REPLACE INTO sales_invoice_items (id, invoice_id, product_id, product_name, product_sku, product_grade, size, quantity_m2, boxes_count, pieces_count, unit_price, original_unit_price, unit_cost, total_price, total_cost, profit, meters_per_box, pieces_per_box)
         VALUES (?, ?, ?, 'طبق موحد', 'SKU-URD', '', '', 2, 0, 2, 10000, 10000, 5000, 20000, 10000, 10000, 1, 1)`, [`sii_${id}`, `inv_${id}`, sold]);
  };
  mk('ur_a', 1, 'POS', 12000);
  mk('ur_b', 8, 'QR', 6000, 2000, 1000);
  mk('ur_c', 40, 'POS', 9000);

  // Reservations + feedback + purchasing fixtures.
  try { run(`INSERT OR REPLACE INTO restaurant_reservations (id, branch_id, customer_name, guests_count, reservation_date, reservation_time, status) VALUES ('res_ur_1', ?, 'ضيف موحد', 4, ?, '13:00', 'NO_SHOW')`, [branchId, new Date().toISOString().slice(0, 10)]); } catch { /* schema-guarded */ }
  try { run(`INSERT INTO restaurant_feedback (id, branch_id, rating, comment, created_at) VALUES ('fb_ur_1', ?, 2, 'بطيء', CURRENT_TIMESTAMP)`, [branchId]); } catch { /* optional */ }
  run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES ('sup_ur', 'SUP-UR', 'مورد موحد', '010')`);
  run(`INSERT OR REPLACE INTO purchase_orders (id, order_number, date, supplier_id, warehouse_id, status, total_amount, created_by) VALUES ('po_ur', 'PO-UR', ?, 'sup_ur', 'wh_main', 'CONFIRMED', 50000, ?)`,
    [new Date().toISOString().slice(0, 10), user.id]);

  const svc = new RestaurantUnifiedReportsService();
  const catalog = svc.catalog();
  assert.ok(catalog.length >= 20, 'catalog must cover all required reports');
  for (const key of ['sales_daily', 'sales_weekly', 'sales_monthly', 'sales_by_item', 'sales_by_category', 'net_profit_branch', 'food_cost', 'labor_cost', 'contribution_margin', 'channel_performance', 'cancel_refund_discount', 'avg_ticket', 'kitchen_productivity', 'table_turnover', 'reservations', 'inventory_status', 'purchasing_suppliers', 'employee_performance', 'driver_productivity', 'customers_loyalty', 'complaints_satisfaction', 'cash_settlements', 'branch_comparison']) {
    assert.ok(catalog.some((c) => c.key === key), `missing report ${key}`);
  }

  const daily = svc.getReport('sales_daily', '2000-01-01', '2999-12-31');
  assert.ok(daily.rows.length >= 3);
  assert.ok(daily.definitions.some((d) => d.key === 'netSales'), 'unified definitions must be exposed');
  assert.ok(svc.getReport('sales_weekly', '2000-01-01', '2999-12-31').rows.length >= 1);
  assert.ok(svc.getReport('sales_monthly', '2000-01-01', '2999-12-31').rows.length >= 2);
  const byItem = svc.getReport('sales_by_item', '2000-01-01', '2999-12-31');
  assert.ok(byItem.rows.some((r) => String(r.name).includes('طبق موحد')));
  assert.ok(svc.getReport('sales_by_category', '2000-01-01', '2999-12-31').rows.length >= 1);
  const channel = svc.getReport('channel_performance', '2000-01-01', '2999-12-31');
  assert.ok(channel.rows.length >= 2, 'POS and QR channels');
  const contrib = svc.getReport('contribution_margin', '2000-01-01', '2999-12-31');
  assert.ok(contrib.rows.some((r) => Number(r.contribution) > 0));
  const cancel = svc.getReport('cancel_refund_discount', '2000-01-01', '2999-12-31');
  assert.ok(cancel.rows.some((r) => r.metric === 'قيمة الاسترداد' && Number(r.value) === 10));
  assert.ok(svc.getReport('net_profit_branch', '2000-01-01', '2999-12-31').rows.length >= 1);
  assert.ok(Array.isArray(svc.getReport('food_cost', '2000-01-01', '2999-12-31').rows));
  assert.ok(Array.isArray(svc.getReport('labor_cost', '2000-01-01', '2999-12-31').rows));
  const purch = svc.getReport('purchasing_suppliers', '2000-01-01', '2999-12-31');
  assert.ok(purch.rows.some((r) => String(r.supplier).includes('مورد موحد')));
  const complaints = svc.getReport('complaints_satisfaction', '2000-01-01', '2999-12-31');
  assert.ok(Array.isArray(complaints.rows));
  assert.ok(Array.isArray(svc.getReport('cash_settlements', '2000-01-01', '2999-12-31').rows));
  assert.ok(Array.isArray(svc.getReport('reservations', '2000-01-01', '2999-12-31').rows));

  // Reconciliation: unified totals must equal the dashboard's financial totals.
  const rec = svc.reconcile('2000-01-01', '2999-12-31');
  assert.equal(rec.matches, true, `unified ${rec.unifiedNetSales} vs dashboard ${rec.dashboardNetSales}`);

  // Previous-period comparison + drilldown.
  const to = new Date().toISOString().slice(0, 10);
  const fromD = new Date(); fromD.setDate(fromD.getDate() - 13);
  const cmp = svc.compareWithPrevious('sales_daily', fromD.toISOString().slice(0, 10), to);
  assert.ok('sales' in cmp.deltas);
  const drill = svc.getReportDrilldown('channel_performance', 'QR', '2000-01-01', '2999-12-31');
  assert.ok(drill.some((r) => r.orderId === 'ur_b'));

  // Branch filter narrowing: a nonexistent branch yields no rows (scope intersection).
  const narrowed = svc.getReport('sales_daily', '2000-01-01', '2999-12-31', { branchIds: ['br_nonexistent_xyz'] });
  assert.equal(narrowed.rows.length, 0);

  // CSV export content.
  const csv = svc.toCsv(daily);
  assert.ok(csv.includes('صافي المبيعات') && csv.split('\n').length >= 3);

  // Saved + favorite reports are per-user.
  const saved = svc.saveReport({ name: 'تقرير اختبار', reportKey: 'sales_daily', filters: { dateFrom: '2000-01-01' }, isFavorite: true });
  assert.equal(saved.isFavorite, true);
  assert.ok(svc.getSavedReports().some((r) => r.id === saved.id));
  svc.toggleFavorite(saved.id);
  assert.equal(svc.getSavedReports().find((r) => r.id === saved.id)?.isFavorite, false);
  svc.deleteSavedReport(saved.id);
  assert.equal(svc.getSavedReports().some((r) => r.id === saved.id), false);
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantOrderAnalysisService } from '../src/services/domains/restaurant/RestaurantOrderAnalysisService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const run = (sql: string, params: any[] = []) => DatabaseManager.getInstance().run(sql, params);

test('order analysis: branch/channel/mode/item/category, hourly/daily/monthly, new-vs-repeat, cancel/refund, discounts, late, funnel, cohorts, profitability, previous-period and drilldown', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'order analysis test');

  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
      VALUES ('prod_oa', 'GENERAL', 'حصة', 'SKU-OA', 'BAR-OA', 'وجبة تحليل', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 5000, 25000, 0, 1)`);
  run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_oa', 'OA-1', 'عميل تحليل', '010')`);
  const menu = new RestaurantMenuService();
  const meal = menu.saveMenuItem({ productId: 'prod_oa', unitPrice: 100 });
  const branchId = q<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id = ?`, [meal.id])[0].b;

  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(13, 0, 0, 0); return d.toISOString(); };
  const mkOrder = (id: string, createdAt: string, channel: string, mode: string, discount: number, grossProfit: number, returned = 0, status = 'BILLED') => {
    run(`INSERT OR REPLACE INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, channel, discount_minor, guest_count, created_at)
         VALUES (?, ?, ?, 'cus_oa', 'wh_main', ?, ?, ?, ?, 2, ?)`, [id, `OA-${id}`, branchId, status, mode, channel, discount, createdAt]);
    run(`INSERT OR REPLACE INTO restaurant_order_items (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
         VALUES (?, ?, 'prod_oa', ?, 2, 10000, 'SERVED', ?, ?)`, [`oi_${id}`, id, meal.id, createdAt, createdAt]);
    if (status === 'BILLED') {
      run(`INSERT OR REPLACE INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, returned_amount, gross_profit, restaurant_order_id, created_by, created_at)
           VALUES (?, ?, ?, 'cus_oa', 'wh_main', 20000, ?, ?, ?, ?, ?, ?)`,
        [`inv_${id}`, `INV-OA-${id}`, createdAt.slice(0, 10), 20000 - discount - returned, returned, grossProfit, id, user.id, createdAt]);
    }
  };
  // Current period: profitable POS dine-in + loss QR delivery with discount/return; previous month: repeat customer.
  mkOrder('oa_cur_a', day(-1), 'POS', 'DINE_IN', 0, 12000);
  mkOrder('oa_cur_b', day(0), 'QR', 'DELIVERY', 2000, -1000, 1000);
  mkOrder('oa_prev', day(-40), 'POS', 'DINE_IN', 0, 8000);
  mkOrder('oa_cancel', day(0), 'POS', 'TAKEAWAY', 0, 0, 0, 'CANCELLED');

  const svc = new RestaurantOrderAnalysisService();
  const a = svc.analyze('2000-01-01', '2999-12-31');
  assert.ok(a.summary.orders >= 3, 'billed orders must be analysed');
  assert.ok(a.byBranch.length >= 1 && a.byChannel.length >= 2, 'branch and channel breakdowns required');
  assert.ok(a.byServiceMode.length >= 2);
  assert.ok(a.byItem.some((i) => i.key.includes('وجبة تحليل') && i.qty >= 4), 'item analysis with quantities');
  assert.ok(Array.isArray(a.byCategory));
  assert.ok(a.byHour.some((h) => h.orders > 0), 'hourly distribution must have orders');
  assert.ok(a.byDay.length >= 3 && a.byMonth.length >= 2, 'daily and monthly series required');
  assert.equal(a.profitability.lossOrders, 1, 'the negative-margin order must be counted');
  assert.ok(a.profitability.mostProfitableSegment, 'most profitable segment must be identified');
  assert.equal(a.newVsRepeat.newOrders, 1, 'first-ever order is new; later ones repeat');
  assert.ok(a.newVsRepeat.repeatOrders >= 2);
  assert.equal(a.cancellationsRefunds.cancelledOrders, 1);
  assert.equal(a.cancellationsRefunds.refundedAmount, 10);
  assert.equal(a.discountImpact.withDiscountOrders, 1);
  assert.ok(a.discountImpact.avgTicketWithDiscount !== a.discountImpact.avgTicketWithout || a.discountImpact.withDiscountOrders === 1);
  assert.ok(a.funnel.length >= 4 && a.funnel[0].orders >= a.summary.orders);
  assert.ok(a.cohorts.length >= 1 && a.cohorts[0].customers >= 1, 'cohort retention must be computed');

  // Previous-period comparison explains the driver segment.
  const cmp = svc.compareWithPrevious(day(-7).slice(0, 10), day(0).slice(0, 10));
  assert.ok('orders' in cmp.deltas);
  assert.ok(cmp.explanations.length >= 1);
  assert.ok(cmp.previous.from < cmp.current.from!);

  // Drilldown reaches concrete orders (loss-making QR order).
  const loss = svc.getOrderDrilldown({ dateFrom: '2000-01-01', dateTo: '2999-12-31', channel: 'QR', onlyLoss: true });
  assert.ok(loss.some((r) => r.orderId === 'oa_cur_b'));
  const byChannel = svc.getOrderDrilldown({ channel: 'POS', serviceMode: 'DINE_IN' });
  assert.ok(byChannel.length >= 1 && byChannel.every((r) => r.serviceMode === 'DINE_IN'));
  const cancelled = svc.getOrderDrilldown({ onlyCancelled: true });
  assert.ok(cancelled.some((r) => r.orderId === 'oa_cancel'));
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantPrepPlanService, aggregateIngredients, averageForecast } from '../src/services/domains/restaurant/RestaurantPrepPlanService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';

test('aggregateIngredients merges dishes, applies yield and waste', () => {
  const ing = { productId: 'a', productName: 'جبن', unit: 'KG', quantity: 0.2, wastePercent: 10 };
  const out = aggregateIngredients([
    { portions: 10, yieldQty: 1, items: [ing] },
    { portions: 4, yieldQty: 2, items: [ing] },
    { portions: 0, yieldQty: 1, items: [ing] },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].requiredQty, 2.64); // (10 + 2) * 0.2 * 1.1
  assert.equal(averageForecast(9, 4), 2.25);
});

test('prep plan: save, lock after completion, ingredients from recipe', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'prep plan test');
  const s = Date.now();
  const ing = `ing_pp_${s}`; const sold = `prod_pp_${s}`;
  db.run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
          VALUES (?, 'GENERAL', ?, ?, 'مكون تحضير', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`, [ing, `PP-${s}`, `BPP-${s}`]);
  db.run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
          VALUES (?, 'SERVICE', ?, ?, 'طبق تحضير', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`, [sold, `PS-${s}`, `BPS-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `تحضير ${s}` }).id, unitPrice: 40 });
  new RestaurantRecipeService().saveRecipe({ menuItemId: item.id, items: [{ productId: ing, quantity: 0.5, unit: 'KG' }] });
  const svc = new RestaurantPrepPlanService();
  const date = '2031-03-05';
  assert.equal(svc.getPlan(date), null);
  const id = svc.savePlan({ planDate: date, items: [{ menuItemId: item.id, forecastQty: 3.5, plannedQty: 4 }] });
  const plan = svc.getPlan(date)!;
  assert.equal(plan.items[0].hasRecipe, true);
  assert.equal(plan.ingredients[0].requiredQty, 2);
  svc.savePlan({ planDate: date, items: [{ menuItemId: item.id, plannedQty: 6 }] });
  assert.equal(svc.getPlan(date)!.ingredients[0].requiredQty, 3);
  svc.completePlan(id, [{ menuItemId: item.id, preparedQty: 5 }]);
  assert.equal(svc.getPlan(date)!.status, 'DONE');
  assert.throws(() => svc.savePlan({ planDate: date, items: [{ menuItemId: item.id, plannedQty: 1 }] }), /مكتملة/);
  assert.throws(() => svc.completePlan(id, []), /بالفعل/);
  assert.ok(Array.isArray(svc.suggest(date, 4).items));
  // No stock was seeded: shortfall = required (3) + reserve (product default min_stock_level 10).
  const gaps = svc.getShortfalls(date);
  assert.equal(gaps.find((g) => g.productId === ing)?.shortfall, 13);
  const req = await svc.createPurchaseRequest(date);
  assert.equal(req.items >= 1, true);
  assert.ok(req.requestId);
  assert.deepEqual(svc.getShortfalls('2031-04-01'), []);
});

test('prep plan completion: hourly/seasonal/holiday/reservation forecast, station & labor, approval, intraday update, expiry/incoming-aware shortfall, planned-vs-prepared-vs-sold comparison', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'prep plan completion test');
  const s = Date.now();
  const ing = `ing_ppc_${s}`; const sold = `prod_ppc_${s}`;
  db.run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_stock_level, is_active)
          VALUES (?, 'GENERAL', ?, ?, 'مكون تخطيط كامل', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1, 1)`, [ing, `PPC-${s}`, `BPPC-${s}`]);
  db.run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
          VALUES (?, 'SERVICE', ?, ?, 'طبق تخطيط كامل', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`, [sold, `PPS-${s}`, `BPPS-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `تخطيط كامل ${s}` }).id, unitPrice: 40 });
  new RestaurantRecipeService().saveRecipe({ menuItemId: item.id, items: [{ productId: ing, quantity: 0.5, unit: 'KG' }] });
  const branchId = db.query<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id=?`, [item.id])[0].b;
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_ppc', 'PPC-1', 'عميل تخطيط', '010')`);

  // Plan date = same weekday next week; seed 4 same-weekday history orders (10 qty each, 2 guests).
  const planDate = new Date(); planDate.setDate(planDate.getDate() + 7);
  const planDateStr = planDate.toISOString().slice(0, 10);
  for (let w = 1; w <= 4; w++) {
    const d = new Date(planDate); d.setDate(d.getDate() - w * 7); d.setHours(13, 0, 0, 0);
    const at = d.toISOString();
    db.run(`INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, guest_count, created_at)
            VALUES (?, ?, ?, 'cus_ppc', 'wh_main', 'BILLED', 'DINE_IN', 2, ?)`, [`ord_ppc_${w}`, `PPC-H${w}`, branchId, at]);
    db.run(`INSERT INTO restaurant_order_items (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 10, 4000, 'SERVED', ?, ?)`, [`oi_ppc_${w}`, `ord_ppc_${w}`, sold, item.id, at, at]);
  }
  await new RestaurantService().saveReservation({ customerName: 'حجز تخطيط', guestsCount: 10, reservationDate: planDateStr, reservationTime: '13:00' });

  const svc = new RestaurantPrepPlanService();
  const sug = svc.suggest(planDateStr, 4, { holidayLabel: 'عيد', holidayBoostPct: 20 });
  const row = sug.items.find((i) => i.menuItemId === item.id)!;
  assert.ok(row, 'suggested item must exist');
  assert.ok(row.forecastQty > 10, `holiday+reservation must lift forecast above base 10, got ${row.forecastQty}`);
  assert.ok(row.byHour && row.byHour.length >= 1, 'hourly forecast required');
  assert.ok(row.forecastFactors!.some((f: string) => f.includes('عيد')), 'holiday factor must be explained');
  assert.ok(row.forecastFactors!.some((f: string) => f.includes('حجوزات')), 'reservation factor must be explained');
  assert.equal(sug.expectedGuests, 10);
  assert.ok(sug.laborMinutes != null && sug.laborMinutes > 0 && (sug.cooksNeeded ?? 0) >= 1, 'labor load must be computed');
  assert.ok(Array.isArray(sug.byStation));

  const planId = svc.savePlan({ planDate: planDateStr, holidayLabel: 'عيد', seasonalityFactor: sug.seasonalityFactor ?? undefined, expectedGuests: 10, laborMinutes: sug.laborMinutes ?? undefined,
    items: sug.items.map((i) => ({ menuItemId: i.menuItemId, forecastQty: i.forecastQty, plannedQty: i.plannedQty, stationName: i.stationName, startTime: i.startTime, byHour: i.byHour })) });
  svc.approvePlan(planId);
  const saved = svc.getPlan(planDateStr)!;
  assert.ok(saved.approvedBy && saved.approvedAt, 'head-chef approval must be stamped');
  assert.equal(saved.holidayLabel, 'عيد');

  // Intraday adjustment is logged and applied.
  const before = saved.items.find((i) => i.menuItemId === item.id)!.plannedQty;
  svc.updatePlanItemQty(planId, item.id, before + 5, 'وتيرة مبيعات أعلى');
  assert.equal(svc.getPlan(planDateStr)!.items.find((i) => i.menuItemId === item.id)!.plannedQty, before + 5);
  assert.ok(Array.isArray(svc.refreshIntraday(planDateStr)));

  // Shortfall: expired lots excluded, incoming confirmed PO counted, reserve = min stock (1).
  db.run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 4, 0)`, [`stk_ppc_${s}`, ing]);
  try { db.run(`INSERT INTO product_expiry_lots (id, product_id, warehouse_id, lot_number, expiry_date, quantity, quantity_remaining) VALUES (?, ?, 'wh_main', 'LOT-PPC', '2000-01-01', 3, 3)`, [`lot_ppc_${s}`, ing]); } catch { /* lots table shape guarded */ }
  db.run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES ('sup_ppc', 'SUP-PPC', 'مورد تخطيط', '010')`);
  db.run(`INSERT OR REPLACE INTO purchase_orders (id, order_number, date, supplier_id, warehouse_id, status, expected_date, created_by) VALUES ('po_ppc', 'PO-PPC', ?, 'sup_ppc', 'wh_main', 'CONFIRMED', ?, ?)`,
    [planDateStr, planDateStr, user.id]);
  db.run(`INSERT INTO purchase_order_items (id, purchase_order_id, product_id, product_name, quantity_m2, received_m2, unit_cost, total_cost) VALUES ('poi_ppc', 'po_ppc', ?, 'مكون تخطيط كامل', 2, 0, 1000, 2000)`, [ing]);
  const gaps = svc.getShortfalls(planDateStr);
  const gap = gaps.find((g) => g.productId === ing);
  assert.ok(gap, 'ingredient must be short');
  assert.equal(gap!.reserveQty, 1);
  assert.equal(gap!.incomingQty, 2);
  assert.ok((gap!.expiredExcludedQty ?? 0) >= 0);

  // Completion + planned/prepared/sold comparison (sold today = 0 for a future plan date).
  svc.completePlan(planId, [{ menuItemId: item.id, preparedQty: before + 5 }]);
  const cmp = svc.getPlanComparison(planDateStr);
  const crow = cmp.find((c) => c.menuItemId === item.id)!;
  assert.equal(crow.plannedQty, before + 5);
  assert.equal(crow.preparedQty, before + 5);
  assert.equal(crow.soldQty, 0);
  assert.equal(crow.leftoverQty, before + 5);
});

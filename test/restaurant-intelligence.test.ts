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
import { RestaurantIntelligenceService } from '../src/services/domains/restaurant/RestaurantIntelligenceService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);

async function boot() {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'intelligence test');
  return user;
}

function seedProduct(id: string, stock = 100) {
  q(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
     VALUES (?, 'GENERAL', 'حصة', ?, ?, ?, 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 5000, 25000, 0, 1)`,
    [id, `SKU-${id}`, `BAR-${id}`, `صنف ${id}`]);
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES (?, 'wh_main', ?, ?, 0)`, [`stk_${id}`, id, stock]);
}

test('intelligence: profitability, discount share, actual consumption, price suggestions, branch filter', async () => {
  const user = await boot();
  seedProduct('prod_int_meal'); seedProduct('prod_int_ing');
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_int', 'INT-1', 'ضيف', '010')`);
  const menu = new RestaurantMenuService();
  const meal = menu.saveMenuItem({ productId: 'prod_int_meal', unitPrice: 120 });
  new RestaurantRecipeService().saveRecipe({ menuItemId: meal.id, yieldQuantity: 1, items: [{ productId: 'prod_int_ing', quantity: 0.2, unit: 'PIECE' }] });
  const branchId = q<any>('SELECT branch_id AS b FROM restaurant_menu_items WHERE id = ?', [meal.id])[0].b;
  q(`INSERT OR REPLACE INTO restaurant_tables (id, branch_id, table_number, label, capacity) VALUES ('tbl_int', ?, 91, 'طاولة 91', 4)`, [branchId]);

  const now = new Date().toISOString();
  const mk = (id: string, channel: string, tableId: string | null, discount: number) => {
    q(`INSERT INTO restaurant_orders (id, order_number, branch_id, table_id, customer_id, warehouse_id, waiter_id, status, service_mode, channel, discount_minor, created_at)
       VALUES (?, ?, ?, ?, 'cus_int', 'wh_main', ?, 'BILLED', 'DINE_IN', ?, ?, ?)`, [id, `N-${id}`, branchId, tableId, user.id, channel, discount, now]);
    q(`INSERT INTO restaurant_order_items (id, order_id, product_id, menu_item_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
       VALUES (?, ?, 'prod_int_meal', ?, 2, 12000, 'SERVED', ?, ?)`, [`it_${id}`, id, meal.id, now, now]);
  };
  mk('ord_int_a', 'POS', 'tbl_int', 2400);   // recipe cost: 2 × 0.2 × 50 = 20
  mk('ord_int_b', 'QR', null, 0);            // actual consumption: 0.5 × 50 = 25
  q(`INSERT INTO restaurant_recipe_consumptions (id, order_id, order_item_id, warehouse_id, lines_json, status)
     VALUES ('rc_int', 'ord_int_b', 'it_ord_int_b', 'wh_main', ?, 'DONE')`, [JSON.stringify([{ productId: 'prod_int_ing', quantity: 0.5 }])]);

  const svc = new RestaurantIntelligenceService();
  const profit = svc.profitability('2020-01-01', '2099-12-31', branchId);
  const table = profit.byTable.find((r) => r.key === 'tbl_int')!;
  assert.equal(table.revenue, 216, 'invoice discount must reduce revenue');
  assert.equal(table.cost, 20);
  assert.equal(table.profit, 196);
  const qr = profit.byChannel.find((r) => r.key.startsWith('QR:'))!;
  assert.equal(qr.cost, 25, 'recorded consumption must override base recipe cost');
  assert.equal(qr.revenue, 240);

  assert.equal(svc.profitability('2020-01-01', '2099-12-31', 'br_nonexistent').byTable.length, 0, 'branch filter narrows');

  const sug = svc.priceSuggestions(95, branchId).find((s) => s.menuItemId === meal.id)!;
  assert.equal(sug.status, 'BELOW_TARGET');
  assert.equal(sug.suggestedPrice, 200);
  svc.applySuggestedPrice(meal.id, sug.suggestedPrice);
  assert.equal(q<any>('SELECT unit_price_minor AS p FROM restaurant_menu_items WHERE id = ?', [meal.id])[0].p, 20000);
  assert.equal(svc.priceSuggestions(95, branchId).find((s) => s.menuItemId === meal.id)!.status, 'OK');

  const stock = svc.stockForecast(14, branchId).find((s) => s.productId === 'prod_int_ing');
  assert.ok(stock, 'ingredient must appear in the run-out forecast');
  assert.equal(stock!.dailyUsage, 0.06);

  const staff = svc.staffPerformance('2020-01-01', '2099-12-31', branchId);
  assert.equal(staff.waiters.length, 1);
  assert.equal(staff.waiters[0].orders, 2);
  assert.ok(svc.demandForecast(new Date().getDay(), 8, 6, branchId).hours.length >= 1);
  assert.equal(svc.waitTimes(undefined, undefined, 20, branchId).waitlist.total, 0);
});

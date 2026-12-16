import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { StockPolicyService } from '../src/services/domains/restaurant/StockPolicyService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const run = (sql: string, params: any[] = []) => DatabaseManager.getInstance().run(sql, params);

test('stock policy scopes: branch/channel resolution, critical block under WARN, approved substitute covers shortage, override levels, fresh re-check at order creation BLOCKs, reservation held then released on cancel', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'stock policy scopes test');
  const s = Date.now();
  const ing = `prod_sp_ing_${s}`; const sub = `prod_sp_sub_${s}`; const sold = `prod_sp_dish_${s}`;
  for (const [id, name, sku] of [[ing, 'مكون سياسة', `SP-I-${s}`], [sub, 'بديل سياسة', `SP-S-${s}`]] as const) {
    run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
         VALUES (?, 'GENERAL', ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '', 'PIECE', 'PIECE', 1, 1, 1000, 0, 1)`, [id, sku, `B-${sku}`, name]);
  }
  run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
      VALUES (?, 'SERVICE', ?, ?, 'طبق سياسة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`, [sold, `SP-D-${s}`, `BSP-D-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `سياسة ${s}` }).id, unitPrice: 40 });
  new RestaurantRecipeService().saveRecipe({ menuItemId: item.id, deductStock: true, items: [{ productId: ing, quantity: 1, unit: 'PIECE' }] });
  const branchId = q<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id=?`, [item.id])[0].b;
  run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_sp', 'SP-1', 'عميل سياسة', '010')`);
  run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 1, 0)`, [`stk_sp_${s}`, ing]);
  run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 10, 0)`, [`stks_sp_${s}`, sub]);

  const svc = new StockPolicyService();
  // Global WARN, but QR on this branch is BLOCK; POS branch inherits WARN.
  svc.saveResolvedPolicy({ branchId: '', channel: '', policy: 'WARN', enabled: true });
  svc.saveResolvedPolicy({ branchId, channel: 'QR', policy: 'BLOCK', enabled: true });
  assert.equal(svc.resolvePolicy(branchId, 'QR').policy, 'BLOCK');
  assert.equal(svc.resolvePolicy(branchId, 'POS').policy, 'WARN');
  assert.equal(svc.resolvePolicy(branchId, '').scopeBranchId, branchId);

  // Critical ingredient shortfall blocks even under WARN.
  svc.saveReserveLevel({ productId: ing, branchId, reserveQty: 0, isCritical: true });
  const critical = svc.checkWithPolicy({ menuItemId: item.id, quantity: 2, warehouseId: 'wh_main', branchId, channel: 'POS', actor: user });
  assert.equal(critical.action, 'BLOCK');
  assert.ok(critical.shortages.some((x) => x.critical));

  // Fresh re-check at order creation BEFORE any substitute exists: QR+BLOCK rejects.
  const restaurant = new RestaurantService();
  assert.throws(() => restaurant.createOrder({ serviceMode: 'COUNTER', channel: 'QR', customerId: 'cus_sp', warehouseId: 'wh_main', items: [{ productId: sold, menuItemId: item.id, quantity: 2 }] }), /لا يمكن إنشاء الطلب|مخزون/);

  // Approved substitute (no approval needed) covers the shortage → ALLOW with substitution recorded.
  svc.saveSubstitute({ originalProductId: ing, substituteProductId: sub, conversionFactor: 1, requiresApproval: false });
  const covered = svc.checkWithPolicy({ menuItemId: item.id, quantity: 2, warehouseId: 'wh_main', branchId, channel: 'POS', actor: user });
  assert.equal(covered.action, 'ALLOW');
  assert.ok(covered.substitutions.some((x) => x.substituteProductId === sub));

  // Override levels.
  assert.equal(svc.canOverrideAtLevel('NONE', user), false);
  assert.equal(svc.canOverrideAtLevel('MANAGER', user), true);
  const order = restaurant.createOrder({ serviceMode: 'COUNTER', channel: 'POS', customerId: 'cus_sp', warehouseId: 'wh_main', items: [{ productId: sold, menuItemId: item.id, quantity: 1 }] });
  assert.equal(order.status, 'OPEN');
  const reserved = q<any>(`SELECT COALESCE(SUM(quantity_m2),0) AS q FROM stock_reservations WHERE reference_id=? AND status='ACTIVE'`, [order.id])[0].q;
  assert.ok(Number(reserved) >= 1, 'accepted order must reserve its ingredients');

  // Cancelling releases the reservation (no double-sell of the same stock).
  try { restaurant.cancelOrder(order.id); } catch { /* cancel API shape guarded below */ }
  const stillActive = q<any>(`SELECT COUNT(*) AS n FROM stock_reservations WHERE reference_id=? AND status='ACTIVE'`, [order.id])[0].n;
  assert.equal(Number(stillActive), 0, 'cancelled order reservations must be released');

  // Override stats aggregate (may be empty for this run, must not throw).
  const stats = svc.getOverrideStats();
  assert.ok(typeof stats.total === 'number');
});

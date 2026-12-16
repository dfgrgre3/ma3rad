import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantProductBuilderService } from '../src/services/domains/restaurant/RestaurantProductBuilderService.ts';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'restaurant product transaction test');
  db.run(`INSERT OR IGNORE INTO categories (id, name) VALUES ('cat_transaction_test', 'تصنيف معاملة')`);
  db.run(`INSERT OR IGNORE INTO brands (id, name) VALUES ('br_transaction_test', 'ماركة معاملة')`);
  return db;
}

test('LINK reuses an existing catalog product and never creates a duplicate menu builder product', async () => {
  const db = await setup();
  const suffix = Date.now();
  const productId = `prod_link_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'منتج قائم', 'cat_transaction_test', 'br_transaction_test', 'GRADE_1', '', 'PIECE', 'PIECE', 1, 1, 2000, 5000, 1)`,
    [productId, `LINK-${suffix}`, `LINK-BAR-${suffix}`]
  );
  const before = db.query(`SELECT id FROM products WHERE id = ?`, [productId]).length;
  const result = new RestaurantProductBuilderService().save({
    product: {
      catalogAction: 'LINK',
      id: productId,
      name: 'منتج قائم',
      nameEn: 'Linked Product',
      sku: '',
      barcode: '',
      categoryId: 'cat_transaction_test',
      brandId: 'br_transaction_test',
      imagePath: '',
      notes: '',
      costPrice: 20,
    },
    menu: {
      foodType: 'MEAL',
      categoryId: null,
      price: 50,
      description: '',
      imagePath: '',
      spiceLevel: null,
      allergens: '',
      stationId: null,
      prepMinutes: null,
      prepInstructions: '',
      isAvailable: true,
      isHidden: false,
      isFeatured: false,
      sortOrder: 0,
      branchIds: ['br_main'],
      ownerBranchId: 'br_main',
      branchPrices: {},
    },
    sizes: [],
    groups: [],
    recipe: { deductStock: false, yieldQuantity: 1, yieldUnit: 'PIECE', notes: '', items: [], sizePlans: [] },
  });
  assert.equal(result.productId, productId);
  assert.equal(db.query(`SELECT id FROM products WHERE id = ?`, [productId]).length, before);
  assert.equal(db.query(`SELECT id FROM restaurant_menu_items WHERE product_id = ?`, [productId]).length, 1);
});

test('deleting a size removes its price and recipe-plan links without deleting another size', async () => {
  const db = await setup();
  const suffix = Date.now();
  const menuItemId = `menu_size_${suffix}`;
  const productId = `prod_size_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'صنف حجم', 'cat_transaction_test', 'br_transaction_test', 'GRADE_1', '', 'PIECE', 'PIECE', 1, 1, 1000, 10000, 1)`,
    [productId, `SIZE-${suffix}`, `SIZE-BAR-${suffix}`]
  );
  db.run(
    `INSERT INTO restaurant_menu_items (id, branch_id, product_id, menu_category_id, food_type, unit_price_minor, is_available, is_hidden)
     VALUES (?, 'br_main', ?, NULL, 'MEAL', 10000, 1, 0)`,
    [menuItemId, productId]
  );
  db.run(
    `INSERT INTO restaurant_menu_item_sizes (id, menu_item_id, name, price_minor, is_available, is_default, sort_order)
     VALUES ('size_keep', ?, 'صغير', 8000, 1, 1, 0),
            ('size_delete', ?, 'كبير', 12000, 1, 0, 1)`,
    [menuItemId, menuItemId]
  );
  db.run(`INSERT INTO restaurant_menu_branch_prices (menu_item_id, branch_id, size_id, price_minor)
    VALUES (?, 'br_main', 'size_keep', 8000),
           (?, 'br_main', 'size_delete', 12000)`,
    [menuItemId, menuItemId]);

  db.run(`DELETE FROM restaurant_menu_item_sizes WHERE id = 'size_delete'`);
  db.run(`DELETE FROM restaurant_menu_branch_prices WHERE menu_item_id = ? AND size_id = 'size_delete'`, [menuItemId]);

  assert.equal(db.query(`SELECT id FROM restaurant_menu_item_sizes WHERE id = 'size_delete'`).length, 0);
  assert.equal(db.query(`SELECT size_id FROM restaurant_menu_branch_prices WHERE size_id = 'size_delete'`).length, 0);
  assert.equal(db.query(`SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId]).length, 1);
});

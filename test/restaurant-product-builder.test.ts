import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { isWithinMenuItemAvailabilityWindow, RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantProductBuilderService } from '../src/services/domains/restaurant/RestaurantProductBuilderService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { UnitConsistencyService } from '../src/services/domains/products/UnitConsistencyService.ts';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', user);
  if (!db.query(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    await new CashierService().openShift('cr_main', user.id, 0);
  }
  db.run(`INSERT OR IGNORE INTO categories (id, name) VALUES ('cat_builder_test', 'تصنيف اختبار منشئ المطعم')`);
  db.run(`INSERT OR IGNORE INTO brands (id, name) VALUES ('br_builder_test', 'ماركة اختبار منشئ المطعم')`);
  return db;
}

test('restaurant product builder rolls back the product, menu, and modifiers when recipe save fails', async () => {
  const db = await setup();
  const menu = new RestaurantMenuService();
  const menuCategory = menu.saveCategory({ name: `فئة منشئ ${Date.now()}` });
  const priceList = menu.createPriceList({ branchId: 'br_main', name: `قائمة اختبار ${Date.now()}` });
  const sku = `BUILDER-${Date.now()}`;
  const barcode = `BUILDER-BAR-${Date.now()}`;
  const groupName = `إضافات منشئ ${Date.now()}`;
  const ingredientId = `prod_builder_rollback_ingredient_${Date.now()}`;
  db.run(
    `INSERT INTO products
       (id, product_type, sku, barcode, name, category_id, brand_id, grade, size,
        base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون اختبار', 'cat_builder_test', 'br_builder_test',
        'GRADE_1', '', 'KG', 'KG', 1, 1, 1500, 0, 1)`,
    [ingredientId, `ING-${Date.now()}`, `ING-BAR-${Date.now()}`]
  );
  const originalSaveRecipe = RestaurantRecipeService.prototype.saveRecipe;
  RestaurantRecipeService.prototype.saveRecipe = () => { throw new Error('forced recipe save failure'); };
  try {
    assert.throws(
      () => new RestaurantProductBuilderService().save({
        product: {
          name: 'بيتزا اختبار',
          nameEn: 'Builder Test Pizza',
          sku,
          barcode,
          categoryId: 'cat_builder_test',
          brandId: 'br_builder_test',
          imagePath: '',
          notes: '',
          costPrice: 0,
        },
        menu: {
          foodType: 'PIZZA',
          categoryId: menuCategory.id,
          price: 120,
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
        groups: [{
          name: groupName,
          isRequired: false,
          minSelect: 0,
          maxSelect: 1,
          freeSelectCount: 0,
          sortOrder: 0,
          isActive: true,
          modifiers: [{ name: 'جبنة', price: 0, sortOrder: 0, recipeItems: [] }],
        }],
        priceListPrices: [{ listId: priceList.id, price: 125 }],
        recipe: {
          deductStock: true,
          yieldQuantity: 1,
          yieldUnit: 'PIECE',
          notes: '',
          items: [{ productId: ingredientId, quantity: 1, unit: 'KG' }],
          sizePlans: [],
        },
      }),
      /forced recipe save failure/
    );
  } finally {
    RestaurantRecipeService.prototype.saveRecipe = originalSaveRecipe;
  }

  assert.equal(db.query(`SELECT id FROM products WHERE sku = ?`, [sku]).length, 0);
  assert.equal(db.query(`SELECT id FROM restaurant_menu_items WHERE product_id IN (SELECT id FROM products WHERE sku = ?)`, [sku]).length, 0);
  assert.equal(db.query(`SELECT id FROM restaurant_modifier_groups WHERE name = ?`, [groupName]).length, 0);
  assert.equal(db.query(`SELECT product_id FROM restaurant_price_list_items WHERE list_id = ?`, [priceList.id]).length, 0);
});

test('restaurant product builder saves product, sized recipe and modifier recipe as one unit', async () => {
  const db = await setup();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'product builder test');
  const ingredientId = `prod_builder_ingredient_${Date.now()}`;
  db.run(
    `INSERT INTO products
       (id, product_type, sku, barcode, name, category_id, brand_id, grade, size,
        base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'موتزاريلا اختبار', 'cat_builder_test', 'br_builder_test',
        'GRADE_1', '', 'KG', 'KG', 1, 1, 1500, 0, 1)`,
    [ingredientId, `ING-${Date.now()}`, `ING-BAR-${Date.now()}`]
  );
  db.run(
    `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES (?, 'wh_main', ?, 1000, 0)`,
    [`stk_${ingredientId}`, ingredientId]
  );

  const menu = new RestaurantMenuService();
  const menuCategory = menu.saveCategory({ name: `اختبار بيتزا ${Date.now()}` });
  const priceList = menu.createPriceList({
    branchId: 'br_main',
    name: `قائمة توصيل اختبار ${Date.now()}`,
    channel: 'DELIVERY',
  });
  const sku = `PIZZA-${Date.now()}`;
  const result = new RestaurantProductBuilderService().save({
    product: {
      name: 'بيتزا اختبار',
      nameEn: 'Test Pizza',
      sku,
      barcode: `PIZZA-BAR-${Date.now()}`,
      categoryId: 'cat_builder_test',
      brandId: 'br_builder_test',
      imagePath: '',
      notes: '',
      costPrice: 0,
    },
    menu: {
      foodType: 'PIZZA',
      categoryId: menuCategory.id,
      price: 120,
      description: 'بيتزا تجريبية',
      imagePath: '',
      spiceLevel: null,
      allergens: '',
      stationId: null,
      prepMinutes: 12,
      prepInstructions: 'تخبز حتى النضج',
      isAvailable: true,
      isHidden: false,
      isFeatured: false,
      sortOrder: 0,
      branchIds: ['br_main'],
      ownerBranchId: 'br_main',
      branchPrices: {},
    },
    sizes: [
      { name: 'صغير', price: 80, sku: 'PZ-S', volumeMl: null, isAvailable: true, isDefault: true, prepInstructions: 'عجينة رقيقة' },
      { name: 'كبير', price: 120, sku: 'PZ-L', volumeMl: null, isAvailable: true, isDefault: false, prepInstructions: 'عجينة عادية' },
    ],
    groups: [{
      name: 'إضافات بيتزا اختبار',
      isRequired: false,
      minSelect: 0,
      maxSelect: 1,
      freeSelectCount: 0,
      sortOrder: 0,
      isActive: true,
      modifiers: [{
        name: 'جبنة إضافية',
        price: 15,
        sortOrder: 0,
        recipeItems: [{ productId: ingredientId, quantity: 0.05, unit: 'KG', wastePercent: 10 }],
      }],
    }],
    priceListPrices: [{ listId: priceList.id, price: 135 }],
    recipe: {
      deductStock: true,
      yieldQuantity: 1,
      yieldUnit: 'PIECE',
      notes: '',
      items: [{ productId: ingredientId, quantity: 0.25, unit: 'KG', wastePercent: 10 }],
      sizePlans: [
        { sizeIndex: 0, multiplier: 0.6, overrides: [] },
        { sizeIndex: 1, multiplier: 1, overrides: [] },
      ],
    },
  });

  const product = db.query<{ costPrice: number; baseUnit: string }>(
    `SELECT cost_price AS costPrice, base_unit AS baseUnit FROM products WHERE id = ?`,
    [result.productId]
  )[0];
  assert.equal(product.baseUnit, 'SERVICE');
  assert.equal(product.costPrice, 413);
  assert.equal(db.query(`SELECT id FROM restaurant_menu_items WHERE id = ? AND product_id = ?`, [result.menuItemId, result.productId]).length, 1);
  assert.equal(menu.listPriceListItems(priceList.id).find((entry) => entry.productId === result.productId)?.price, 135);
  assert.equal(db.query(`SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [result.menuItemId]).length, 2);
  assert.equal(db.query(`SELECT id FROM restaurant_recipe_items WHERE product_id = ?`, [ingredientId]).length, 1);
  assert.equal(db.query(`SELECT recipe_id FROM restaurant_recipe_size_factors WHERE recipe_id = (SELECT id FROM restaurant_recipes WHERE menu_item_id = ?)`, [result.menuItemId]).length, 2);
  assert.equal(db.query(`SELECT id FROM restaurant_modifier_recipe_items WHERE product_id = ?`, [ingredientId]).length, 1);
  assert.equal(db.query<{ wastePercent: number }>(
    `SELECT waste_percent AS wastePercent FROM restaurant_modifier_recipe_items WHERE product_id = ?`,
    [ingredientId]
  )[0].wastePercent, 10);
  // The builder creates a SERVICE dish: it carries no stock of its own, so its
  // ingredients are consumed from the recipe at billing — mirroring it into a
  // manufacturing BOM would both block the kitchen (no production for services) and
  // double-deduct the ingredients.
  assert.equal(
    db.query(`SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE'`, [result.productId]).length,
    0
  );
  assert.equal(db.query<{ wastePercent: number }>(
    `SELECT waste_percent AS wastePercent FROM restaurant_recipe_items WHERE product_id = ?`,
    [ingredientId]
  )[0].wastePercent, 10);

  const modifierId = db.query<{ id: string }>(
    `SELECT m.id FROM restaurant_modifiers m
     JOIN restaurant_item_modifier_map mm ON mm.group_id = m.group_id
     WHERE mm.menu_item_id = ?`,
    [result.menuItemId]
  )[0].id;
  const customerId = `cus_builder_${Date.now()}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل منشئ المطعم', '01000000999')`,
    [customerId, `CUS-${Date.now()}`]);
  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'TAKEAWAY',
    customerId,
    warehouseId: 'wh_main',
    items: [{
      productId: result.productId,
      menuItemId: result.menuItemId,
      quantity: 1,
      modifiers: [{ modifierId, name: 'جبنة إضافية', priceMinor: 1500 }],
    }],
  });
  const orderItemId = order.items[0].id;
  db.run(`UPDATE restaurant_order_items SET kitchen_status = 'SERVED' WHERE id = ?`, [orderItemId]);
  const stockBeforeBilling = db.query<{ quantity: number }>(
    `SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [ingredientId]
  )[0].quantity;
  await restaurant.billOrder(order.id, 'CASH');
  const stockAfter = db.query<{ quantity: number }>(
    `SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [ingredientId]
  )[0].quantity;
  // Recipe (0.25 KG + 10% waste = 0.275) and the chosen modifier (0.05 KG + 10% = 0.055)
  // are both deducted at billing. Previously the mirrored BOM blocked the recipe half,
  // so a paid dish only ever consumed its modifier ingredients.
  assert.equal(Number((stockBeforeBilling - stockAfter).toFixed(3)), 0.33);
});

test('restaurant product builder links catalog products and keeps drafts out of the POS menu', async () => {
  const db = await setup();
  const productId = `prod_linked_builder_${Date.now()}`;
  const sku = `LINK-${Date.now()}`;
  db.run(
    `INSERT INTO products
       (id, product_type, sku, barcode, name, category_id, brand_id, grade, size,
        base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مياه معبأة', 'cat_builder_test', 'br_builder_test',
        'GRADE_1', '', 'PIECE', 'PIECE', 1, 1, 500, 0, 1)`,
    [productId, sku, `LINK-BAR-${Date.now()}`]
  );
  const menu = new RestaurantMenuService();
  const menuCategory = menu.saveCategory({ name: `مشروبات ${Date.now()}` });
  const input = {
    product: {
      catalogAction: 'LINK' as const,
      id: productId,
      name: 'اسم لا يجب أن يستبدل المنتج المرتبط',
      nameEn: '',
      sku,
      barcode: `LINK-BAR-${Date.now()}`,
      categoryId: 'cat_builder_test',
      brandId: 'br_builder_test',
      imagePath: '',
      notes: '',
      costPrice: 0,
    },
    menu: {
      foodType: 'DRINK' as const,
      publicationStatus: 'DRAFT' as const,
      categoryId: menuCategory.id,
      availableFrom: '10:00',
      availableUntil: '22:00',
      serviceModes: ['TAKEAWAY' as const],
      price: 20,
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
  };
  const builder = new RestaurantProductBuilderService();
  const result = builder.save(input);
  assert.equal(result.productId, productId);
  assert.equal(db.query<{ name: string }>(`SELECT name FROM products WHERE id = ?`, [productId])[0].name, 'مياه معبأة');
  assert.equal(menu.getMenuItems().some((item) => item.id === result.menuItemId), false);
  const draft = menu.getMenuItems({ includeHidden: true }).find((item) => item.id === result.menuItemId)!;
  assert.equal(draft.publicationStatus, 'DRAFT');
  assert.deepEqual(draft.serviceModes, ['TAKEAWAY']);
  assert.equal(draft.availableFrom, '10:00');

  builder.save({
    ...input,
    menu: { ...input.menu, id: result.menuItemId, publicationStatus: 'PUBLISHED' },
  });
  assert.equal(menu.getMenuItems().some((item) => item.id === result.menuItemId), true);
});

test('menu availability windows include overnight schedules and close outside the configured time', () => {
  assert.equal(isWithinMenuItemAvailabilityWindow('09:00', '17:00', new Date(2026, 0, 1, 12, 0)), true);
  assert.equal(isWithinMenuItemAvailabilityWindow('09:00', '17:00', new Date(2026, 0, 1, 8, 59)), false);
  assert.equal(isWithinMenuItemAvailabilityWindow('22:00', '02:00', new Date(2026, 0, 1, 1, 0)), true);
  assert.equal(isWithinMenuItemAvailabilityWindow('22:00', '02:00', new Date(2026, 0, 1, 12, 0)), false);
});

test('restaurant recipe units normalize into ingredient base units and reject incompatible dimensions', async () => {
  const db = await setup();
  const productId = `prod_unit_builder_${Date.now()}`;
  db.run(
    `INSERT INTO products
       (id, product_type, sku, barcode, name, category_id, brand_id, grade, size,
        base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'دقيق اختبار', 'cat_builder_test', 'br_builder_test',
        'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [productId, `UNIT-${Date.now()}`, `UNIT-BAR-${Date.now()}`]
  );
  const previous = db.query<{ value: string }>(`SELECT value FROM system_settings WHERE key = 'units_master_v1'`)[0];
  const units = [
    { id: 'unit-kg', code: 'KG', nameAr: 'كيلوجرام', nameEn: 'Kilogram', dimension: 'WEIGHT', isBase: true, factorToBase: 1, isActive: true, notes: null },
    { id: 'unit-g', code: 'G', nameAr: 'جرام', nameEn: 'Gram', dimension: 'WEIGHT', isBase: false, factorToBase: 0.001, isActive: true, notes: null },
    { id: 'unit-l', code: 'L', nameAr: 'لتر', nameEn: 'Liter', dimension: 'VOLUME', isBase: true, factorToBase: 1, isActive: true, notes: null },
  ];
  db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('units_master_v1', ?)`, [JSON.stringify(units)]);
  try {
    const consistency = new UnitConsistencyService();
    assert.deepEqual(consistency.normalizeRecipeQuantity(productId, 250, 'G', 'دقيق اختبار'), { quantity: 0.25, unit: 'KG' });
    assert.throws(() => consistency.normalizeRecipeQuantity(productId, 1, 'L', 'دقيق اختبار'), /اختلاف الوحدات/);
  } finally {
    if (previous) db.run(`UPDATE system_settings SET value = ? WHERE key = 'units_master_v1'`, [previous.value]);
    else db.run(`DELETE FROM system_settings WHERE key = 'units_master_v1'`);
  }
});

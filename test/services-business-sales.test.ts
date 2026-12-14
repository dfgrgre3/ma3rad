import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { SalesService } from '../src/services/domains/sales/SalesService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { getDefaultBusinessConfiguration } from '../src/config/businessProfiles.ts';
import { getProductUnitLabel, getStockQuantityLabel } from '../src/utils/products/productUnits.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';

const serviceProductId = 'prod_service_business_test';

// Retired presets whose stored configuration declared a services-only business.
// Legacy installs keep that stored config even after the preset leaves the
// catalog, so the test writes it explicitly instead of resolving it through
// the current profile catalog.
const SERVICES_BUSINESS_TYPES = new Set([
  'services', 'logistics', 'professional_services', 'education', 'healthcare_admin',
]);

function applyServicesProfile(db: DatabaseManager, businessType = 'services'): void {
  db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['businessType', businessType]);
  const config = SERVICES_BUSINESS_TYPES.has(businessType)
    ? {
        businessType,
        businessModel: 'services',
        trackInventory: false,
        units: ['SERVICE'],
        customUnits: [],
        productAttributes: ['فئة الخدمة', 'وصف الخدمة'],
        additionalActivityIds: [],
        schemaVersion: 1,
      }
    : getDefaultBusinessConfiguration(businessType);
  db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
    'businessProfileConfig',
    JSON.stringify(config),
  ]);
}

function applyCeramicsProfile(db: DatabaseManager): void {
  db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['businessType', 'ceramics']);
  db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
    'businessProfileConfig',
    JSON.stringify(getDefaultBusinessConfiguration('ceramics')),
  ]);
}

function inventoryTransactionCount(db: DatabaseManager): number {
  return Number(db.query<{ count: number }>('SELECT COUNT(*) AS count FROM inventory_transactions')[0]?.count || 0);
}

function stockRows(db: DatabaseManager): number {
  return Number(db.query<{ count: number }>(
    'SELECT COUNT(*) AS count FROM warehouse_stock WHERE product_id = ?',
    [serviceProductId]
  )[0]?.count || 0);
}

function ledgerCodes(db: DatabaseManager, referenceType: string, referenceId: string): string[] {
  return db.query<{ code: string }>(
    `SELECT a.code AS code
     FROM journal_entry_lines l
     JOIN journal_entries e ON e.id = l.entry_id
     JOIN chart_of_accounts a ON a.id = l.account_id
     WHERE e.reference_type = ? AND e.reference_id = ?`,
    [referenceType, referenceId]
  ).map((row) => row.code);
}

function ledgerAmount(
  db: DatabaseManager,
  referenceType: string,
  referenceId: string,
  code: string
): { debit: number; credit: number } {
  const row = db.query<{ debit: number; credit: number }>(
    `SELECT COALESCE(SUM(l.debit), 0) / 100.0 AS debit, COALESCE(SUM(l.credit), 0) / 100.0 AS credit
     FROM journal_entry_lines l
     JOIN journal_entries e ON e.id = l.entry_id
     JOIN chart_of_accounts a ON a.id = l.account_id
     WHERE e.reference_type = ? AND e.reference_id = ? AND a.code = ?`,
    [referenceType, referenceId, code]
  )[0];
  return { debit: Number(row?.debit || 0), credit: Number(row?.credit || 0) };
}

async function boot(businessType = 'services'): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) {
    __u.mustChangePassword = false;
    const __open = DatabaseManager.getInstance().query<{ id: string }>(
      `SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [__u.id]
    )[0];
    if (!__open) await new CashierService().openShift('cr_main', __u.id, 0);
  } }

  db.run(
    `INSERT INTO products (
       id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price,
       selling_price_m2, min_selling_price_m2, is_active
     ) VALUES (?, 'SERVICE', '', ?, ?, ?, ?, ?, '', 'SERVICE', 'SERVICE', 1, 1, 10000, 15000, 0, 1)
     ON CONFLICT(id) DO NOTHING`,
    [serviceProductId, 'SKU-SERVICE-1', 'BAR-SERVICE-1', 'خدمة تركيب اختبارية', 'cat_floor', 'br_cleo']
  );
  applyServicesProfile(db, businessType);
  return db;
}

async function sellService(): Promise<{ invoiceId: string; customerId: string }> {
  // اسم/هاتف فريد لكل استدعاء: قاعدة البيانات تبقى مشتركة بين اختبارات الملف،
  // وخدمة العملاء ترفض تكرار الاسم نفسه.
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-9);
  const customer = await new CustomerService().createCustomer({
    name: `عميل خدمات اختباري ${unique}`,
    phone: `010${unique.padStart(8, '0')}`,
    customerType: 'RETAIL',
    creditLimit: 0,
  });
  const invoice = await new SalesService().createSale({
    customerId: customer.id,
    warehouseId: 'wh_main',
    items: [{
      productId: serviceProductId,
      soldBy: 'PIECE',
      quantityM2: 2,
      boxesCount: 0,
      piecesCount: 2,
      unitPrice: 150,
    }],
    paidAmount: 300,
    paymentType: 'CASH',
  });
  return { invoiceId: invoice.id, customerId: customer.id };
}

test('a services business can sell without any stock and without inventory accounting', async () => {
  const db = await boot();
  assert.equal(ModuleRegistryService.isInventoryTracked(), false);
  const txBefore = inventoryTransactionCount(db);

  const { invoiceId } = await sellService();
  const invoice = new SalesService().getInvoiceById(invoiceId)!;

  assert.equal(invoice.totalAmount, 300);
  // No inventory asset means no cost relief at invoice level.
  assert.equal(invoice.totalCost, 0);
  assert.equal(invoice.grossProfit, 300);
  // Line cost is still recorded for costing insight.
  assert.equal(Number(invoice.items[0].unitCost), 100);

  assert.equal(stockRows(db), 0);
  assert.equal(inventoryTransactionCount(db), txBefore);
  const codes = ledgerCodes(db, 'SALES_INVOICE', invoiceId);
  assert.equal(codes.includes('5101'), false);
  assert.equal(codes.includes('1104'), false);
  assert.equal(codes.includes('5102'), false, 'a services business has no service cost to accrue');
  assert.equal(codes.includes('4101'), true);

  // Returning a service must not restore stock or reverse inventory value.
  const sales = new SalesService();
  const returned = await sales.returnSale(invoiceId, [{
    productId: serviceProductId,
    invoiceItemId: db.query<{ id: string }>(
      'SELECT id FROM sales_invoice_items WHERE invoice_id = ? AND product_id = ? LIMIT 1',
      [invoiceId, serviceProductId],
    )[0].id,
    quantityM2: 1,
    boxesCount: 0,
    unitPrice: 150,
    unitCost: 100,
    reason: 'خدمة غير مكتملة',
  }], true);

  assert.equal(returned.totalAmount, 150);
  assert.equal(stockRows(db), 0);
  assert.equal(inventoryTransactionCount(db), txBefore);
  const returnCodes = ledgerCodes(db, 'SALES_RETURN', returned.id);
  assert.equal(returnCodes.includes('1104'), false);
  assert.equal(returnCodes.includes('5101'), false);
  assert.equal(returnCodes.includes('4101'), true);
});

test('voiding a services invoice reverses money only, and goods still need stock once tracking is on', async () => {
  const db = await boot();
  const txBefore = inventoryTransactionCount(db);
  const { invoiceId } = await sellService();

  const voided = await new SalesService().voidInvoice(invoiceId, 'اختبار إلغاء خدمة');
  assert.equal(voided.invoiceStatus, 'VOID');
  assert.equal(stockRows(db), 0);
  assert.equal(inventoryTransactionCount(db), txBefore);
  const codes = ledgerCodes(db, 'SALES_VOID', invoiceId);
  assert.equal(codes.includes('1104'), false);
  assert.equal(codes.includes('5101'), false);
  assert.equal(codes.includes('4101'), true);

  // Turning stock tracking back on restores the stock requirement for real
  // goods, while service products keep selling without stock in the same
  // business.
  applyCeramicsProfile(db);
  assert.equal(ModuleRegistryService.isInventoryTracked(), true);
  assert.equal(stockRows(db), 0);
  const serviceSale = await sellService();
  assert.ok(serviceSale.invoiceId);
  assert.equal(stockRows(db), 0);

  db.run(
    `INSERT INTO products (
       id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price,
       selling_price_m2, min_selling_price_m2, is_active
     ) VALUES ('prod_void_ceramic', 'CERAMIC', '', 'SKU-VOID-CERAMIC', 'BAR-VOID-CERAMIC',
       'بلاط اختبار الإلغاء', 'cat_floor', 'br_cleo', '60x60', 'M2', 'M2', 4, 1.44, 5000, 8000, 0, 1)`
  );
  const customer = await new CustomerService().createCustomer({
    name: 'عميل بلاط اختباري',
    phone: '01000000997',
    customerType: 'RETAIL',
    creditLimit: 0,
  });
  await assert.rejects(new SalesService().createSale({
    customerId: customer.id,
    warehouseId: 'wh_main',
    items: [{
      productId: 'prod_void_ceramic',
      soldBy: 'M2',
      quantityM2: 1,
      boxesCount: 0,
      piecesCount: 0,
      unitPrice: 80,
    }],
    paidAmount: 80,
    paymentType: 'CASH',
  }), /غير كافٍ/);
});

test('void reverses service accrual cost for a mixed goods and service invoice when inventory tracking is enabled', async () => {
  const db = await boot();
  const txBefore = inventoryTransactionCount(db);
  applyCeramicsProfile(db);
  db.run(`INSERT INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active) VALUES ('prod_void_service_mix', 'CERAMIC', '', 'SKU-VOID-MIX', 'BAR-VOID-MIX', 'بلاط مختلط', 'cat_floor', 'br_cleo', '60x60', 'M2', 'M2', 4, 1.44, 50, 80, 0, 1)`);
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_void_service_mix', 'wh_main', 'prod_void_service_mix', 10, 0)`);
  const customer = await new CustomerService().createCustomer({ name: `عميل خليط خدمة وبضاعة ${Date.now()}`, phone: `016${String(Date.now()).slice(-8)}`, customerType: 'RETAIL', creditLimit: 0 });
  const invoice = await new SalesService().createSale({
    customerId: customer.id, warehouseId: 'wh_main', paidAmount: 230, paymentType: 'CASH',
    items: [
      { productId: 'prod_void_service_mix', soldBy: 'M2', quantityM2: 1, boxesCount: 0, piecesCount: 0, unitPrice: 80 },
      { productId: serviceProductId, soldBy: 'PIECE', quantityM2: 1, boxesCount: 0, piecesCount: 1, unitPrice: 150, unitCost: 40 },
    ],
  });
  assert.equal(ledgerAmount(db, 'SALES_INVOICE', invoice.id, '5102').debit, 100);
  assert.equal(ledgerAmount(db, 'SALES_INVOICE', invoice.id, '2105').credit, 100);
  await new SalesService().voidInvoice(invoice.id, 'اختبار عكس تكلفة الخدمة المختلطة');
  assert.equal(ledgerAmount(db, 'SALES_VOID', invoice.id, '5102').credit, 100);
  assert.equal(ledgerAmount(db, 'SALES_VOID', invoice.id, '2105').debit, 100);
  assert.equal(Number(db.query<{ quantityM2: number }>("SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE product_id = 'prod_void_service_mix' AND warehouse_id = 'wh_main'")[0].quantityM2), 10);
});

test('service products default to the profile unit instead of ceramic defaults', async () => {
  await boot();
  const product = new ProductService().createProduct({
    sku: 'SKU-SERVICE-DEFAULTS',
    barcode: 'BAR-SERVICE-DEFAULTS',
    name: 'خدمة صيانة',
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
  } as any);

  assert.equal(product.productType, 'GENERAL');
  assert.equal(product.baseUnit, 'SERVICE');
  assert.equal(product.sellUnit, 'SERVICE');
  assert.equal(product.surfaceLocation, '');
  assert.equal(getProductUnitLabel({ productType: product.productType, baseUnit: product.baseUnit }), 'خدمة');
  assert.equal(getStockQuantityLabel({ productType: 'SERVICE', baseUnit: 'SERVICE' }), 'خدمة');
});

test('explicit zero values from a blank product form are not replaced with sample defaults', async () => {
  await boot();
  const product = new ProductService().createProduct({
    productType: 'GENERAL',
    sku: 'SKU-BLANK-FIELDS',
    barcode: 'BAR-BLANK-FIELDS',
    name: 'منتج بدون قيم افتراضية',
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
    baseUnit: 'PIECE',
    sellUnit: 'PIECE',
    grade: 'GRADE_1',
    size: '',
    piecesPerBox: 0,
    metersPerBox: 0,
    weightPerBox: 0,
    costPrice: 0,
    sellingPriceM2: 0,
    sellingPriceBox: 0,
    wholesalePriceM2: 0,
    minSellingPriceM2: 0,
    minStockLevel: 0,
    maxStockLevel: 0,
    isActive: true,
  });

  assert.equal(product.piecesPerBox, 0);
  assert.equal(product.metersPerBox, 0);
  assert.equal(product.minStockLevel, 0);
  assert.equal(product.maxStockLevel, 0);
});

test('generated product barcode starts at 1 and both identifiers skip used values', async () => {
  await boot();
  const service = new ProductService();
  assert.equal(service.generateNextBarcode(), '1');
  const generatedSku = service.generateNextSku();
  assert.match(generatedSku, /^SKU-[A-F0-9]{8}$/);

  service.createProduct({
    productType: 'GENERAL',
    sku: generatedSku,
    barcode: '1',
    name: 'منتج لاختبار توليد الأكواد',
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
    baseUnit: 'PIECE',
    sellUnit: 'PIECE',
    grade: 'GRADE_1',
    size: '',
    piecesPerBox: 0,
    metersPerBox: 0,
    weightPerBox: 0,
    costPrice: 0,
    sellingPriceM2: 0,
    sellingPriceBox: 0,
    wholesalePriceM2: 0,
    minSellingPriceM2: 0,
    minStockLevel: 0,
    maxStockLevel: 0,
    isActive: true,
  });

  assert.equal(service.generateNextBarcode(), '2');
  const nextSku = service.generateNextSku();
  assert.match(nextSku, /^SKU-[A-F0-9]{8}$/);
  assert.notEqual(nextSku, generatedSku);
  assert.equal(service.generateNextBarcode('2'), '3');
  assert.notEqual(service.generateNextSku(nextSku), nextSku);
});

// Every preset profile that declares "services" must be able to sell without
// stock. This guards the "any business type" promise across profiles, not just
// the `services` preset.
for (const businessType of ['logistics', 'professional_services', 'education', 'healthcare_admin']) {
  test(`${businessType} profile sells service products without stock`, async () => {
    const db = await boot(businessType);
    assert.equal(ModuleRegistryService.isInventoryTracked(), false);
    assert.equal(ModuleRegistryService.isModuleEnabled('sales'), true);

    const txBefore = inventoryTransactionCount(db);
    const { invoiceId } = await sellService();
    const invoice = new SalesService().getInvoiceById(invoiceId)!;
    assert.equal(invoice.totalAmount, 300);
    assert.equal(invoice.totalCost, 0);
    assert.equal(stockRows(db), 0);
    assert.equal(inventoryTransactionCount(db), txBefore);
  });
}

test('a mixed business sells service lines without stock while product lines still require stock', async () => {
  const db = await boot('hospitality');
  assert.equal(ModuleRegistryService.isInventoryTracked(), true);

  // Service line: no stock row exists, yet the sale must succeed.
  const txBefore = inventoryTransactionCount(db);
  const { invoiceId } = await sellService();
  assert.equal(stockRows(db), 0);
  assert.equal(inventoryTransactionCount(db), txBefore);
  const saleCodes = ledgerCodes(db, 'SALES_INVOICE', invoiceId);
  assert.equal(saleCodes.includes('1104'), false, 'service cost must not be relieved from inventory');
  assert.equal(saleCodes.includes('5101'), false);
  // Service cost is still real: it posts to the service cost account against
  // an accrued-service liability so the invoice's cost is fully accounted for.
  assert.equal(ledgerAmount(db, 'SALES_INVOICE', invoiceId, '5102').debit, 200);
  assert.equal(ledgerAmount(db, 'SALES_INVOICE', invoiceId, '2105').credit, 200);
  assert.equal(Number(new SalesService().getInvoiceById(invoiceId)!.totalCost), 200);

  const returned = await new SalesService().returnSale(invoiceId, [{
    productId: serviceProductId,
    invoiceItemId: db.query<{ id: string }>(
      'SELECT id FROM sales_invoice_items WHERE invoice_id = ? AND product_id = ? LIMIT 1',
      [invoiceId, serviceProductId],
    )[0].id,
    quantityM2: 1,
    boxesCount: 0,
    unitPrice: 150,
    unitCost: 100,
    reason: 'خدمة غير مكتملة',
  }], true);
  assert.equal(stockRows(db), 0);
  assert.equal(inventoryTransactionCount(db), txBefore);
  const returnCodes = ledgerCodes(db, 'SALES_RETURN', returned.id);
  assert.equal(returnCodes.includes('1104'), false);
  assert.equal(ledgerAmount(db, 'SALES_RETURN', returned.id, '5102').credit, 100);
  assert.equal(ledgerAmount(db, 'SALES_RETURN', returned.id, '2105').debit, 100);

  // A genuine product line in the same business still needs stock.
  db.run(
    `INSERT INTO products (
       id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price,
       selling_price_m2, min_selling_price_m2, is_active
     ) VALUES ('prod_mixed_goods', 'GENERAL', '', 'SKU-MIXED-GOODS', 'BAR-MIXED-GOODS', 'منتج مخزني',
       'cat_floor', 'br_cleo', '', 'PIECE', 'PIECE', 1, 1, 10, 20, 0, 1)`
  );
  const customer = await new CustomerService().createCustomer({
    name: 'عميل مختلط اختباري',
    phone: '01000000996',
    customerType: 'RETAIL',
    creditLimit: 0,
  });
  await assert.rejects(new SalesService().createSale({
    customerId: customer.id,
    warehouseId: 'wh_main',
    items: [{
      productId: 'prod_mixed_goods',
      soldBy: 'PIECE',
      quantityM2: 1,
      boxesCount: 0,
      piecesCount: 1,
      unitPrice: 20,
    }],
    paidAmount: 20,
    paymentType: 'CASH',
  }), /غير كافٍ/);
});

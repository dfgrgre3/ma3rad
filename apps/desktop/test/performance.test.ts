import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { SupplierService } from '../src/services/domains/suppliers/SupplierService.ts';
import { SalesService } from '../src/services/domains/sales/SalesService.ts';
import { FinancialStatementsService } from '../src/services/domains/reports/FinancialStatementsService.ts';
import type { User } from '../src/types/auth/identity.ts';
import standards from '../src/config/performanceStandards.json' with { type: 'json' };

const BUDGETS = standards.budgetsMs;
const SCALE = standards.scale;

const admin: User = {
  id: 'usr_perf_admin',
  username: 'perf-admin',
  fullName: 'Perf Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

test('bulk product insert and lookup stays within a reasonable time', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_perf_admin', 'perf-admin', 'test', 'Perf Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);

  const service = new ProductService();
  const start = Date.now();
  for (let i = 0; i < SCALE.insertBatch; i++) {
    service.createProduct({
      sku: `PERF-SKU-${i}`,
      barcode: `PERF-BAR-${i}`,
      name: `Performance Product ${i}`,
      categoryId: 'cat_floor',
      brandId: 'br_cleo',
    } as any);
  }
  const elapsed = Date.now() - start;
  assert.ok(elapsed < BUDGETS.bulkInsert, `500 inserts took ${elapsed}ms, expected < ${BUDGETS.bulkInsert}ms`);

  const lookupStart = Date.now();
  const products = service.getAllProducts();
  const lookupElapsed = Date.now() - lookupStart;
  assert.ok(products.length >= SCALE.insertBatch);
  assert.ok(lookupElapsed < BUDGETS.bulkLookup, `lookup took ${lookupElapsed}ms, expected < ${BUDGETS.bulkLookup}ms`);
  console.info(`[benchmark] 500 product inserts ${elapsed}ms; lookup ${lookupElapsed}ms (${products.length} rows)`);
  console.info(`[benchmark-data] ${JSON.stringify({
    scenario: 'bulk-product-insert',
    scale: { products: SCALE.insertBatch },
    metricsMs: { bulkInsert: elapsed, bulkLookup: lookupElapsed },
  })}`);
});

test('realistic catalogue and invoice volume stays responsive', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_perf_admin', 'perf-admin', 'test', 'Perf Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);

  const PRODUCTS = SCALE.catalogueProducts;
  const CUSTOMERS = SCALE.catalogueCustomers;
  const SUPPLIERS = SCALE.catalogueSuppliers;
  const INVOICES = SCALE.catalogueInvoices;

  const seedStart = Date.now();
  db.executeTransaction((tx) => {
    for (let i = 0; i < PRODUCTS; i++) {
      tx.run(
        `INSERT INTO products (id, sku, barcode, name, category_id, brand_id, grade, size,
           base_unit, sell_unit, cost_price, selling_price_m2, is_active)
         VALUES (?, ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '60x60', 'M2', 'M2', 100, 150, 1)`,
        [`perf_p_${i}`, `PERF-P-${i}`, `PERF-PB-${i}`, `Bulk Product ${i}`]
      );
      tx.run(
        `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
         VALUES (?, 'wh_main', ?, 10)`,
        [`perf_ws_${i}`, `perf_p_${i}`]
      );
    }
    for (let i = 0; i < CUSTOMERS; i++) {
      tx.run(
        `INSERT INTO customers (id, code, name, phone, current_balance)
         VALUES (?, ?, ?, ?, 0)`,
        [`perf_c_${i}`, `PERF-C-${i}`, `Bulk Customer ${i}`, `0100${String(i).padStart(7, '0')}`]
      );
    }
    for (let i = 0; i < SUPPLIERS; i++) {
      tx.run(
        `INSERT INTO suppliers (id, code, name, phone, current_balance, total_purchases, is_active)
         VALUES (?, ?, ?, ?, 0, 0, ?)`,
        [`perf_s_${i}`, `PERF-S-${i}`, `Bulk Supplier ${i}`, `0101${String(i).padStart(7, '0')}`, i % 2]
      );
    }
    for (let i = 0; i < INVOICES; i++) {
      tx.run(
        `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, branch_id,
           subtotal, total_amount, paid_amount, remaining_amount, created_by)
         VALUES (?, ?, ?, ?, 'wh_main', 'br_main', 100, 100, 0, 100, 'usr_perf_admin')`,
        [
          `perf_i_${i}`,
          `PERF-I-${i}`,
          `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
          `perf_c_${i % CUSTOMERS}`,
        ]
      );
    }
  });
  const seedElapsed = Date.now() - seedStart;
  assert.ok(seedElapsed < BUDGETS.seedCatalogue, `seeding ${PRODUCTS} products / ${INVOICES} invoices took ${seedElapsed}ms`);

  const listStart = Date.now();
  const productService = new ProductService();
  const products = productService.getAllProducts();
  const listElapsed = Date.now() - listStart;
  assert.ok(products.length >= PRODUCTS);
  assert.ok(listElapsed < BUDGETS.productList, `product list of ${products.length} rows took ${listElapsed}ms`);

  const optionsStart = Date.now();
  const productOptions = productService.getProductOptions();
  const optionsElapsed = Date.now() - optionsStart;
  assert.ok(productOptions.length >= PRODUCTS);
  assert.deepEqual(Object.keys(productOptions[0]).sort(), ['id', 'name', 'sku']);
  assert.ok(optionsElapsed < BUDGETS.productOptions, `10,000-product option lookup took ${optionsElapsed}ms`);

  const customerOptionsStart = Date.now();
  const customerOptions = new CustomerService().getCustomerOptions();
  const customerOptionsElapsed = Date.now() - customerOptionsStart;
  assert.ok(customerOptions.length >= CUSTOMERS);
  assert.deepEqual(Object.keys(customerOptions[0]).sort(), ['id', 'name', 'phone']);
  assert.ok(customerOptionsElapsed < BUDGETS.customerOptions, `1,200-customer option lookup took ${customerOptionsElapsed}ms`);

  const supplierOptionsStart = Date.now();
  const supplierOptions = new SupplierService().getSupplierOptions(true);
  const supplierOptionsElapsed = Date.now() - supplierOptionsStart;
  assert.ok(supplierOptions.length >= SUPPLIERS);
  assert.deepEqual(Object.keys(supplierOptions[0]).sort(), ['id', 'name']);
  assert.ok(supplierOptionsElapsed < BUDGETS.supplierOptions, `1,200-supplier option lookup took ${supplierOptionsElapsed}ms`);

  const searchStart = Date.now();
  const productPage = productService.getProductsPage('Bulk Product 99', undefined, undefined, 1, 25);
  const searchElapsed = Date.now() - searchStart;
  assert.equal(productPage.items.length, 25);
  assert.ok(productPage.totalItems > 0);
  assert.ok(searchElapsed < BUDGETS.productSearch, `10,000-product search page took ${searchElapsed}ms`);
  const reportStart = Date.now();
  const totals = db.query<{ total: number; count: number }>(
    `SELECT COALESCE(SUM(total_amount), 0) AS total, COUNT(*) AS count
     FROM sales_invoices
     WHERE date BETWEEN '2026-01-01' AND '2026-12-31'`
  )[0];
  const reportElapsed = Date.now() - reportStart;
  assert.equal(Number(totals.count), INVOICES);
  assert.equal(Number(totals.total), INVOICES * 100);
  assert.ok(reportElapsed < BUDGETS.annualReport, `annual sales aggregate took ${reportElapsed}ms`);

  // Receivables aging joins every invoice against its allocations and returns,
  // so it is the heaviest realistic read the dashboard performs.
  const agingStart = Date.now();
  const aging = await new FinancialStatementsService().getCustomerAging('2026-12-31');
  const agingElapsed = Date.now() - agingStart;
  assert.ok(aging.rows.length > 0, 'aging must return the outstanding customers');
  assert.ok(agingElapsed < BUDGETS.customerAging, `customer aging over ${INVOICES} invoices took ${agingElapsed}ms`);

  const invoiceListStart = Date.now();
  const invoices = new SalesService().getAllInvoices();
  const invoiceListElapsed = Date.now() - invoiceListStart;
  assert.ok(invoices.length >= INVOICES);
  assert.ok(invoiceListElapsed < BUDGETS.invoiceList, `invoice list of ${invoices.length} rows took ${invoiceListElapsed}ms`);
  console.info(
    `[benchmark] ${PRODUCTS} products/${INVOICES} invoices: seed ${seedElapsed}ms; list ${listElapsed}ms; ` +
    `product options ${optionsElapsed}ms; customer options ${customerOptionsElapsed}ms; ` +
    `supplier options ${supplierOptionsElapsed}ms; ` +
    `search ${searchElapsed}ms (${productPage.totalItems} matches); annual report ${reportElapsed}ms; ` +
    `aging ${agingElapsed}ms; invoice list ${invoiceListElapsed}ms`
  );
  console.info(`[benchmark-data] ${JSON.stringify({
    scenario: 'catalogue-and-invoice-volume',
    scale: { products: PRODUCTS, invoices: INVOICES, customers: CUSTOMERS, suppliers: SUPPLIERS },
    metricsMs: {
      seedCatalogue: seedElapsed,
      productList: listElapsed,
      productOptions: optionsElapsed,
      customerOptions: customerOptionsElapsed,
      supplierOptions: supplierOptionsElapsed,
      productSearch: searchElapsed,
      annualReport: reportElapsed,
      customerAging: agingElapsed,
      invoiceList: invoiceListElapsed,
    },
  })}`);
});
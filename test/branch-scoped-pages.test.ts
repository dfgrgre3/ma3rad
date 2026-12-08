import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { SupplierService } from '../src/services/domains/suppliers/SupplierService.ts';
import { AnalyticsService } from '../src/services/domains/reports/AnalyticsService.ts';
import { ProcurementService } from '../src/services/domains/procurement/ProcurementService.ts';
import { dashboardMetricsService } from '../src/services/domains/dashboard/DashboardMetricsService.ts';
import { queryFinanceOverviewMetrics } from '../src/services/domains/dashboard/DashboardQueryScopeService.ts';
import { DebtService } from '../src/services/domains/finance/DebtService.ts';
import { InventoryValuationService } from '../src/services/domains/inventory/InventoryValuationService.ts';
import { InstallmentService } from '../src/services/domains/finance/InstallmentService.ts';
import { loadReport } from '../src/pages/reports/sales-reports/SalesReportsPage.tsx';
import { loadPurchaseKpi, loadInventoryKpi } from '../src/services/domains/reports/InventoryReportService.ts';
import { loadBranchAdjustments } from '../src/pages/inventory/inventory-adjustments/InventoryAdjustmentsPage.tsx';
import { loadBranchCountSessions } from '../src/pages/inventory/inventory-count/InventoryCountPage.tsx';
import { localDateString } from '../src/utils/shared/date.ts';
import type { User } from '../src/types/auth/identity.ts';

const assignedUser: User = {
  id: 'usr_page_scope',
  username: 'page-scope',
  fullName: 'Page Scope',
  role: 'SALES',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

test('inventory, report and party pages only expose data from accessible branches', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();

  db.run(
    `INSERT OR IGNORE INTO branches (id, code, name, is_main, is_active, company_id)
     VALUES ('br_page_a', 'PAGE-A', 'Page Branch A', 0, 1, 'cmp_main'),
            ('br_page_b', 'PAGE-B', 'Page Branch B', 0, 1, 'cmp_main')`
  );
  db.run(
    `INSERT OR IGNORE INTO warehouses (id, name, code, branch_id, is_active)
     VALUES ('wh_page_a', 'Page Warehouse A', 'PAGE-WA', 'br_page_a', 1),
            ('wh_page_b', 'Page Warehouse B', 'PAGE-WB', 'br_page_b', 1)`
  );
  db.run(
    `INSERT OR IGNORE INTO cash_registers (id, name, current_balance, is_default, is_active, branch_id)
     VALUES ('cr_page_a', 'Page Register A', 10000, 1, 1, 'br_page_a'),
            ('cr_page_b', 'Page Register B', 90000, 1, 1, 'br_page_b')`
  );
  db.run(
    `INSERT OR IGNORE INTO users (id, username, password_hash, full_name, role, is_active, branch_scope)
     VALUES ('usr_page_scope', 'page-scope', 'test', 'Page Scope', 'SALES', 1, 'ASSIGNED')`
  );
  db.run(
    `INSERT OR IGNORE INTO users_branches (user_id, branch_id) VALUES ('usr_page_scope', 'br_page_a')`
  );
  db.run(
    `INSERT OR IGNORE INTO user_permissions (user_id, permission_code, effect)
     VALUES ('usr_page_scope', 'suppliers.view', 'GRANT'),
           ('usr_page_scope', 'finance.debts.view', 'GRANT'),
           ('usr_page_scope', 'purchases.view', 'GRANT'),
           ('usr_page_scope', 'sales.view', 'GRANT'),
           ('usr_page_scope', 'inventory.view', 'GRANT'),
           ('usr_page_scope', 'finance.view', 'GRANT'),
           ('usr_page_scope', 'finance.installments.view', 'GRANT')`
  );
  db.run(
    `INSERT OR IGNORE INTO customers (id, code, name, phone) VALUES
      ('cust_page_a', 'PAGE-CUST-A', 'Page Customer A', '0100000001'),
      ('cust_page_b', 'PAGE-CUST-B', 'Page Customer B', '0100000002')`
  );
  db.run(
    `INSERT OR IGNORE INTO suppliers (id, code, name, phone, company_id) VALUES
      ('sup_page', 'PAGE-SUP', 'Page Supplier', '0100000003', 'cmp_main')`
  );

  const today = localDateString();
  db.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, branch_id,
       subtotal, discount_amount, total_amount, created_by, remaining_amount)
     VALUES ('si_page_a', 'PAGE-SI-A', ?, 'cust_page_a', 'wh_page_a', 'br_page_a', 50000, 0, 50000, 'usr_page_scope', 5000),
            ('si_page_b', 'PAGE-SI-B', ?, 'cust_page_b', 'wh_page_b', 'br_page_b', 90000, 0, 90000, 'usr_page_scope', 9000)`,
    [today, today]
  );
  db.run(
    `INSERT INTO stock_adjustments (id, adjustment_number, warehouse_id, date, adjustment_type, reason, created_by)
     VALUES ('adj_page_a', 'PAGE-ADJ-A', 'wh_page_a', ?, 'ADD', 'Page A addition', 'usr_page_scope'),
            ('adj_page_b', 'PAGE-ADJ-B', 'wh_page_b', ?, 'ADD', 'Page B addition', 'usr_page_scope')`,
    [today, today]
  );
  db.run(
    `INSERT INTO stock_counts (id, count_number, warehouse_id, date, created_by)
     VALUES ('cnt_page_a', 'PAGE-CNT-A', 'wh_page_a', ?, 'usr_page_scope'),
            ('cnt_page_b', 'PAGE-CNT-B', 'wh_page_b', ?, 'usr_page_scope')`,
    [today, today]
  );
  db.run(
    `INSERT OR IGNORE INTO products (id, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
       wholesale_price_m2, min_selling_price_m2, min_stock_level, is_active)
     VALUES ('prod_page', 'PAGE-PROD', 'PAGE-PROD', 'Page Product', 'cat_floor', 'br_cleo', 'GRADE_1',
       '60x60', 'M2', 'M2', 4, 1.44, 10000, 30000, 25000, 0, 0, 1)`
  );
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES ('ws_page_a', 'wh_page_a', 'prod_page', 10, 0),
            ('ws_page_b', 'wh_page_b', 'prod_page', 5, 0)`
  );
  db.run(
    `INSERT INTO products (id, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
       wholesale_price_m2, min_selling_price_m2, min_stock_level, is_active)
     SELECT 'prod_page_inactive', 'PAGE-PROD-INACTIVE', 'PAGE-PROD-INACTIVE', 'Inactive Page Product',
       category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box,
       0, selling_price_m2, wholesale_price_m2, min_selling_price_m2, min_stock_level, 0
     FROM products WHERE id = 'prod_page'`
  );
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES ('ws_page_inactive', 'wh_page_a', 'prod_page_inactive', 2, 0)`
  );
  db.run(
    `INSERT OR REPLACE INTO inventory_cost_layers
       (id, product_id, warehouse_id, source_type, received_at, quantity_received, quantity_remaining, unit_cost)
     VALUES ('icl_page_a_1', 'prod_page', 'wh_page_a', 'PURCHASE', ?, 4, 4, 10000),
            ('icl_page_a_2', 'prod_page', 'wh_page_a', 'PURCHASE', ?, 6, 6, 15000),
            ('icl_page_b', 'prod_page', 'wh_page_b', 'PURCHASE', ?, 5, 5, 10000),
            ('icl_page_inactive', 'prod_page_inactive', 'wh_page_a', 'PURCHASE', ?, 2, 2, 1000000)`,
    [today, today, today, today]
  );
  db.run(
    `INSERT INTO purchase_invoices (id, invoice_number, date, supplier_id, warehouse_id, branch_id,
       subtotal, total_amount, created_by, remaining_amount)
     VALUES ('pi_page_a', 'PAGE-PI-A', ?, 'sup_page', 'wh_page_a', 'br_page_a', 20000, 20000, 'usr_page_scope', 2000),
            ('pi_page_b', 'PAGE-PI-B', ?, 'sup_page', 'wh_page_b', 'br_page_b', 30000, 30000, 'usr_page_scope', 3000)`,
    [today, today]
  );
  db.run(
    `INSERT INTO purchase_invoice_items (id, purchase_id, product_id, product_name, grade,
       quantity_m2, boxes_count, unit_cost, total_cost, meters_per_box, pieces_per_box)
     VALUES ('pii_page_a', 'pi_page_a', 'prod_page', 'Page Product', 'GRADE_1', 2, 1, 10000, 20000, 1.44, 4),
            ('pii_page_b', 'pi_page_b', 'prod_page', 'Page Product', 'GRADE_1', 3, 1, 10000, 30000, 1.44, 4)`
  );
  db.run(
    `INSERT INTO purchase_orders (id, order_number, date, supplier_id, warehouse_id, total_amount, status, created_by)
     VALUES ('po_page_a', 'PAGE-PO-A', ?, 'sup_page', 'wh_page_a', 20000, 'RECEIVED', 'usr_page_scope'),
            ('po_page_b', 'PAGE-PO-B', ?, 'sup_page', 'wh_page_b', 30000, 'RECEIVED', 'usr_page_scope')`,
    [today, today]
  );
  db.run(
    `INSERT INTO supplier_payments (id, receipt_number, supplier_id, amount, payment_type, date,
       register_id, branch_id, performed_by)
     VALUES ('sp_page_a', 'PAGE-SP-A', 'sup_page', 5000, 'CASH', ?, 'cr_page_a', 'br_page_a', 'usr_page_scope')`,
    [today]
  );
  db.run(
    `INSERT INTO expenses (id, category, amount, register_id, date, description, performed_by, branch_id)
     VALUES ('exp_page_a', 'Page A', 4000, 'cr_page_a', ?, 'Page A expense', 'usr_page_scope', 'br_page_a'),
            ('exp_page_b', 'Page B', 9000, 'cr_page_b', ?, 'Page B expense', 'usr_page_scope', 'br_page_b')`,
    [today, today]
  );
  db.run(
    `INSERT INTO installment_plans (id, plan_number, customer_id, invoice_id, total_amount, financed_amount,
       installments_count, installment_amount, start_date, remaining_amount, created_by, branch_id)
     VALUES ('plan_page_a', 'PAGE-PLAN-A', 'cust_page_a', 'si_page_a', 5000, 5000, 1, 5000, ?, 5000, 'usr_page_scope', 'br_page_a'),
            ('plan_page_b', 'PAGE-PLAN-B', 'cust_page_b', 'si_page_b', 9000, 9000, 1, 9000, ?, 9000, 'usr_page_scope', 'br_page_b')`,
    [today, today]
  );
  db.run(
    `INSERT INTO installments (id, plan_id, sequence_number, due_date, amount, remaining_amount)
     VALUES ('inst_page_a', 'plan_page_a', 1, ?, 5000, 5000), ('inst_page_b', 'plan_page_b', 1, ?, 9000, 9000)`,
    [today, today]
  );

  AuthService.setCurrentUser(assignedUser);

  const executive = (await dashboardMetricsService.getExecutiveDashboardData(today, today))!;
  assert.equal(executive.total, 500, 'executive sales KPI excludes branch B');
  assert.equal(executive.totalPurchases, 200, 'executive purchasing KPI excludes branch B');
  assert.equal(executive.totalDebt, 50, 'executive receivables exclude branch B');
  assert.equal(executive.branchDataList.length, 1, 'branch comparison does not reveal another branch');
  assert.ok(executive.recentInvoicesData.every(invoice => invoice.id === 'si_page_a'));
  assert.ok(executive.lowStockData.every(item => item.warehouse === 'Page Warehouse A'));
  const finance = queryFinanceOverviewMetrics(db.getDatabase()!, today, today, assignedUser);
  assert.equal(finance.totalRevenue, 500, 'finance dashboard revenue excludes branch B');
  assert.equal(finance.cashBalance, 100, 'finance dashboard cash excludes branch B');
  assert.equal(finance.totalExpenses, 40, 'finance dashboard expenses exclude branch B');
  assert.equal(finance.totalReceivables, 50, 'finance dashboard receivables exclude branch B');
  assert.equal(finance.totalPayables, 20, 'finance dashboard payables exclude branch B');
  assert.deepEqual(new DebtService().getTotals(), { receivable: 50, payable: 20, net: 30 });
  assert.ok(new DebtService().getDebts().every((debt) => debt.amount === 50 || debt.amount === 20));
  const valuation = new InventoryValuationService();
  const warehouseValuations = await valuation.getByWarehouse();
  assert.deepEqual(warehouseValuations.map((warehouse) => warehouse.name), ['Page Warehouse A']);
  assert.equal(warehouseValuations[0].costValue, 21300, 'warehouse valuation includes remaining FIFO costs for inactive stock');
  assert.equal(warehouseValuations[0].itemsCount, 2, 'warehouse valuation includes inactive products with stock');
  assert.equal(warehouseValuations[0].quantitiesByUnit.reduce((sum, row) => sum + row.quantity, 0), 12);
  const valuationKpi = await valuation.getKpi();
  assert.equal(valuationKpi.totalValue, 21300);
  assert.equal(valuationKpi.totalSkus, 2);
  assert.deepEqual(valuationKpi.topValueItems.map((item) => item.name), ['Inactive Page Product', 'Page Product']);
  assert.equal(valuationKpi.topValueItems[0].value, 20000);
  assert.equal(valuationKpi.categoryBreakdown[0].items, 2);
  assert.equal(valuationKpi.categoryBreakdown[0].value, 21300);
  const installments = new InstallmentService().getPageData();
  assert.deepEqual(installments.invoiceRows.map((row) => row[0]), ['si_page_a']);
  assert.deepEqual(installments.planRows.map((row) => row[0]), ['plan_page_a']);
  assert.deepEqual(installments.installmentRows.map((row) => row[0]), ['inst_page_a']);
  assert.equal(finance.inventoryValue, 1000, 'finance dashboard inventory excludes branch B');

  const salesRows = loadReport('by_customer', today, today) as Array<{ label: string; revenue: number }>;
  assert.deepEqual(salesRows.map(row => row.label), ['Page Customer A']);
  assert.equal(salesRows[0].revenue, 500);

  const analytics = await new AnalyticsService().getSalesAnalytics(today, today);
  assert.equal(analytics.totalSales, 500);
  assert.deepEqual(analytics.topCustomers.map(row => row.customerName), ['Page Customer A']);

  const purchaseKpi = await loadPurchaseKpi(today, today);
  assert.equal(purchaseKpi.totalInvoices, 1);
  assert.equal(purchaseKpi.totalPurchases, 200);

  const inventoryKpi = await loadInventoryKpi();
  assert.equal(inventoryKpi.totalSkus, 2);
  assert.equal(inventoryKpi.totalValue, 21300);

  assert.deepEqual(loadBranchAdjustments().map(row => row.id), ['adj_page_a']);
  assert.deepEqual(loadBranchCountSessions().map(row => row.id), ['cnt_page_a']);

  const statement = new SupplierService().getSupplierStatement('sup_page');
  assert.deepEqual(
    statement.transactions.map(row => row.id).sort((a, b) => a.localeCompare(b)),
    ['pi_page_a', 'sp_page_a']
  );
  assert.equal(
    statement.transactions.reduce((sum, row) => sum + Number(row.credit || 0), 0),
    200
  );

  const supplierService = new SupplierService();
  assert.deepEqual(
    supplierService.getInvoicesWithAllocations('sup_page').map(row => row.id),
    ['pi_page_a']
  );
  assert.deepEqual(
    supplierService.getPaymentsWithAllocations('sup_page').map(row => row.id),
    ['sp_page_a']
  );

  const scorecard = new ProcurementService().getSupplierScorecard('sup_page');
  assert.equal(scorecard.totalOrders, 1);

  const priceHistory = new ProcurementService().getProductPriceHistory('prod_page');
  assert.deepEqual(priceHistory.map(row => row.invoiceNumber), ['PAGE-PI-A']);

  // Central users explicitly switch branches; operational reports stay branch-scoped.
  const admin = db.query<User & { branchScope: string }>(
    "SELECT id, username, full_name AS fullName, role, is_active AS isActive FROM users WHERE role = 'ADMIN' LIMIT 1"
  )[0];
  AuthService.setCurrentUser(admin);
  const branchAccess = new BranchAccessService();
  branchAccess.setCurrentBranchId('br_page_a', admin);
  assert.equal((await loadInventoryKpi()).totalValue, 21300);
  assert.equal((await new AnalyticsService().getSalesAnalytics(today, today)).totalSales, 500);
  assert.deepEqual(loadBranchAdjustments().map(row => row.id), ['adj_page_a']);
  assert.equal((await loadPurchaseKpi(today, today)).totalPurchases, 200);
  assert.deepEqual(loadBranchCountSessions().map(row => row.id), ['cnt_page_a']);
  assert.deepEqual(new SupplierService().getInvoicesWithAllocations('sup_page').map(row => row.id), ['pi_page_a']);
  assert.equal(new ProcurementService().getSupplierScorecard('sup_page').totalOrders, 1);

  branchAccess.setCurrentBranchId('br_page_b', admin);
  assert.equal((await loadInventoryKpi()).totalValue, 500);
  assert.equal((await new AnalyticsService().getSalesAnalytics(today, today)).totalSales, 900);
  assert.deepEqual(loadBranchAdjustments().map(row => row.id), ['adj_page_b']);
  assert.equal((await loadPurchaseKpi(today, today)).totalPurchases, 300);
  assert.deepEqual(loadBranchCountSessions().map(row => row.id), ['cnt_page_b']);
  assert.deepEqual(new SupplierService().getInvoicesWithAllocations('sup_page').map(row => row.id), ['pi_page_b']);
  assert.equal(new ProcurementService().getSupplierScorecard('sup_page').totalOrders, 1);

  db.run("DELETE FROM purchase_invoices WHERE id IN ('pi_page_a', 'pi_page_b')");
  db.run("DELETE FROM purchase_orders WHERE id IN ('po_page_a', 'po_page_b')");
  db.run("DELETE FROM supplier_payments WHERE id = 'sp_page_a'");
  db.run("DELETE FROM expenses WHERE id IN ('exp_page_a', 'exp_page_b')");
  db.run("DELETE FROM installments WHERE id IN ('inst_page_a', 'inst_page_b')");
  db.run("DELETE FROM installment_plans WHERE id IN ('plan_page_a', 'plan_page_b')");
  db.run("DELETE FROM sales_invoices WHERE id IN ('si_page_a', 'si_page_b')");
  db.run("DELETE FROM stock_adjustments WHERE id IN ('adj_page_a', 'adj_page_b')");
  db.run("DELETE FROM stock_counts WHERE id IN ('cnt_page_a', 'cnt_page_b')");
  db.run("DELETE FROM inventory_cost_layers WHERE id IN ('icl_page_a_1', 'icl_page_a_2', 'icl_page_b', 'icl_page_inactive')");
  db.run("DELETE FROM warehouse_stock WHERE id IN ('ws_page_a', 'ws_page_b', 'ws_page_inactive')");
  db.run("DELETE FROM products WHERE id = 'prod_page_inactive'");
  AuthService.logout();
});

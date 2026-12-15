import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { ExportService } from '../src/services/shared/ExportService.ts';
import { RestaurantSettingsService } from '../src/services/domains/restaurant/RestaurantSettingsService.ts';
import { StockPolicyService } from '../src/services/domains/restaurant/StockPolicyService.ts';
import { RestaurantReportsService } from '../src/services/domains/restaurant/RestaurantReportsService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { QrMenuService } from '../src/services/domains/restaurant/QrMenuService.ts';
import { RestaurantScopedSettingsService } from '../src/services/domains/restaurant/RestaurantScopedSettingsService.ts';
import type { User } from '../src/types/index.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const run = (sql: string, params: any[] = []) => DatabaseManager.getInstance().run(sql, params);
const auditCount = (action: string) => Number(q<any>(`SELECT COUNT(*) AS n FROM audit_logs WHERE action=?`, [action])[0]?.n ?? 0);

test('cross-cutting: export permission enforced at export time, settings/stock-policy audits, payment-request idempotency, branch isolation in reports, secret masking', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'cross-cutting test');
  const s = Date.now();

  // 1) Export permission: a user object without the export grant is denied at export time (not just hidden buttons).
  const nobody = { id: `u_nobody_${s}`, roleId: 'role_none_xyz', permissions: [] } as unknown as User;
  assert.equal(ExportService.canExport('restaurant.reports.export', nobody), false);
  assert.throws(() => ExportService.assertAllowed('restaurant.reports.export', nobody));
  assert.equal(ExportService.canExport('restaurant.reports.export', user), true);

  // 2) Audit: global settings doc + stock policy writes are recorded with actor.
  const beforeDoc = auditCount('تعديل وثيقة إعدادات مطعم');
  const settings = new RestaurantSettingsService();
  settings.savePrintTaxConfig({ paperWidth: '80mm', autoCut: true, openDrawer: true, logoUrl: '', taxCountry: 'EG', vatNumber: '123', zatcaQr: false });
  assert.ok(auditCount('تعديل وثيقة إعدادات مطعم') > beforeDoc, 'settings doc writes must be audited');

  const beforeStock = auditCount('تعديل سياسة مخزون مطعم');
  const stock = new StockPolicyService();
  stock.saveSettings({ policy: 'WARN', enabled: true, warningThreshold: 5 });
  assert.ok(auditCount('تعديل سياسة مخزون مطعم') > beforeStock, 'stock policy writes must be audited');
  const beforeReserve = auditCount('تعديل احتياطي/حرجية مكوّن');
  stock.saveReserveLevel({ productId: `prod_cc_${s}`, reserveQty: 2, isCritical: true });
  assert.ok(auditCount('تعديل احتياطي/حرجية مكوّن') > beforeReserve);

  // 3) Branch isolation: reports filter intersected with actor scope — nonexistent branch yields nothing, never other branches.
  const reports = new RestaurantReportsService();
  const none = reports.salesByBranch('2000-01-01', '2999-12-31', { branchIds: ['br_does_not_exist_xyz'] });
  assert.equal(none.length, 0);

  // 4) Secret masking in integrations (scoped settings service).
  const scoped = new RestaurantScopedSettingsService();
  const gw = scoped.saveIntegration({ kind: 'PAYMENT_GATEWAY', name: `بوابة امتثال ${s}`, config: { merchantId: 'M-X', secret: 'sk_secret_9876', publishableKey: 'pk_x' } });
  assert.ok(String(gw.config.secret).startsWith('•••'));
  assert.ok(!JSON.stringify(gw.config).includes('sk_secret_9876'));

  // 5) Payment idempotency: repeated payment requests for the same order/amount/provider reuse one transaction.
  const sold = `prod_cc_dish_${s}`;
  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
      VALUES (?, 'SERVICE', 'حصة', ?, ?, 'طبق امتثال', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 0, 10000, 0, 1)`, [sold, `SKU-CC-${s}`, `BAR-CC-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `امتثال ${s}` }).id, unitPrice: 50 });
  const branchId = q<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id=?`, [item.id])[0].b;
  run(`INSERT OR REPLACE INTO restaurant_tables (id, branch_id, table_number, label, qr_token, is_active) VALUES ('tbl_cc', ?, 3, 'طاولة امتثال', 'abcdef0123456788', 1)`, [branchId]);
  const qr = new QrMenuService();
  const created = qr.createQrOrder('abcdef0123456788', { items: [{ menuItemId: item.id, quantity: 1 }], clientRequestId: `cc-${s}` });
  const p1 = qr.requestTablePayment('abcdef0123456788', created.orderNumber, 'CARD');
  const p2 = qr.requestTablePayment('abcdef0123456788', created.orderNumber, 'CARD');
  assert.equal(p2.transactionId, p1.transactionId, 'duplicate payment requests must reuse the pending transaction');
  const txCount = Number(q<any>(`SELECT COUNT(*) AS n FROM restaurant_payment_transactions WHERE order_number=? AND status='PENDING'`, [created.orderNumber])[0]?.n ?? 0);
  assert.equal(txCount, 1);
});

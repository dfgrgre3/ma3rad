import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { OvertimeService } from '../src/services/domains/hr/OvertimeService.ts';
import { HrHseService } from '../src/services/domains/hr/HrHseService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_hr_uat_admin',
  username: 'hr-uat-admin',
  fullName: 'HR UAT Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

const limited: User = {
  id: 'usr_hr_uat_limited',
  username: 'hr-uat-limited',
  fullName: 'HR UAT Limited',
  role: 'VIEWER',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  AuthService.setCurrentUser(admin);
  return db;
}

test('HR UAT #5: Overtime request approval and execution capping to approved hours', async () => {
  await boot();

  const req = OvertimeService.createRequest({
    employeeId: 'emp_uat_ot_1',
    employeeName: 'أحمد علي',
    department: 'الإنتاج',
    requestDate: '2026-11-28',
    requestedHours: 4,
    reason: 'إتمام أمر إنتاج عاجل',
  });
  assert.equal(req.status, 'PENDING');
  assert.equal(req.approvedForPayrollHours, 0);

  // لا يمكن تسجيل التنفيذ قبل الاعتماد
  assert.throws(() => OvertimeService.recordExecution(req.id, 3), /قبل اعتماد الطلب/);

  const approved = OvertimeService.approveRequest(req.id);
  assert.equal(approved.status, 'APPROVED');

  // تسجيل تنفيذ 6 ساعات لطلب معتمد بـ 4 ساعات -> يعتمد للرواتب 4 ساعات فقط
  const executed = OvertimeService.recordExecution(req.id, 6);
  assert.equal(executed.executedHours, 6);
  assert.equal(executed.approvedForPayrollHours, 4);
  assert.equal(executed.executionStatus, 'APPROVED');
});

test('HR UAT #8: PPE issuance updates employee record and deducts inventory stock', async () => {
  const db = await boot();

  const productId = 'prod_ppe_helmet_1';
  db.run(`INSERT OR IGNORE INTO categories (id, name) VALUES ('cat_ppe', 'مهمات وقاية')`);
  db.run(`INSERT OR IGNORE INTO brands (id, name) VALUES ('brand_ppe', 'عام')`);
  db.run(`INSERT OR REPLACE INTO products (
    id, sku, barcode, name, category_id, brand_id, product_type, base_unit, custom_unit,
    grade, size, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
    wholesale_price_m2, min_selling_price_m2, min_stock_level, is_active
  ) VALUES (?, ?, ?, ?, 'cat_ppe', 'brand_ppe', 'GENERAL', 'BOX', '', 'GENERAL', '', 'BOX', 1, 1, 5, 10, 8, 7, 0, 1)`,
    [productId, 'SKU-PPE-HELMET-1', 'BC-PPE-HELMET-1', 'خوذة سلامة']
  );
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES ('ws_ppe_1', 'wh_main', ?, 10, 0)`,
    [productId]
  );

  const ppe = HrHseService.createPpe({
    employeeId: 'emp_uat_ppe_1',
    ppeType: 'خوذة سلامة',
    quantity: 3,
    deliveryDate: '2026-11-28',
    inventoryItemId: productId,
  });
  assert.equal(ppe.inventoryItemId, productId);
  assert.equal(ppe.quantity, 3);

  const row = db.query<{ quantity_m2: number }>(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id = ?`, [productId])[0];
  assert.equal(row?.quantity_m2, 7);

  assert.throws(
    () =>
      HrHseService.createPpe({
        employeeId: 'emp_uat_ppe_1',
        ppeType: 'خوذة سلامة',
        quantity: 20,
        deliveryDate: '2026-11-28',
        inventoryItemId: productId,
      }),
    /الرصيد المخزني غير كافٍ/
  );
});

test('HR UAT #10: All HR routes resolve page permissions and block unauthorized users', async () => {
  await boot();

  const hrRoutes = [
    '/hr/permissions-missions',
    '/hr/overtime',
    '/hr/incentives',
    '/hr/hse',
    '/hr/complaints',
    '/hr/movements',
    '/hr/reports',
    '/hr/advances-loans',
    '/hr/shifts',
    '/hr/onboarding',
    '/hr/notifications',
  ];

  for (const route of hrRoutes) {
    const perm = PermissionService.getPagePermission(route);
    assert.ok(perm, `Expected page permission for ${route}`);
    assert.equal(PermissionService.canAccessPage(limited, route), false, `Limited user must not access ${route}`);
  }
});

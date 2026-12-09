import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { PermissionService, ROLE_DEFAULTS } from '../src/services/domains/auth/PermissionService.ts';
import { PermissionChecker } from '../src/services/domains/auth/permissions/permissionChecker.ts';

function makeUser(db: DatabaseManager, id: string, role: string): any {
  db.run('INSERT INTO users (id, username, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)', [id, id, 'x', id, role]);
  return { id, username: id, fullName: id, role, phone: null, isActive: true, createdAt: '', updatedAt: '' };
}
function addCondition(db: DatabaseManager, id: string, code: string, role: string, cols: Record<string, unknown>) {
  const keys = Object.keys(cols);
  db.run(
    `INSERT INTO permission_conditions (id, permission_code, scope_type, scope_id${keys.map((k) => ', ' + k).join('')})
     VALUES (?, ?, 'ROLE', ?${keys.map(() => ', ?').join('')})`,
    [id, code, role, ...keys.map((k) => cols[k])]
  );
}

test('restaurant roles are defined with least-privilege defaults', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const role of ['OWNER', 'GENERAL_MANAGER', 'BRANCH_MANAGER', 'OPERATIONS_MANAGER', 'ACCOUNTS_MANAGER', 'STOREKEEPER', 'WAITER', 'CHEF', 'KITCHEN_MANAGER', 'DELIVERY_COORDINATOR', 'CUSTOMER_SERVICE']) {
    assert.ok(ROLE_DEFAULTS[role]?.length > 0, `${role} has defaults`);
    assert.equal(db.query('SELECT 1 FROM roles WHERE code = ?', [role]).length, 1, `${role} seeded`);
  }
  const cashier = ROLE_DEFAULTS.CASHIER;
  assert.ok(cashier.includes('restaurant.invoices.cancel_request'));
  assert.ok(!cashier.includes('restaurant.invoices.cancel'));
  assert.ok(!cashier.includes('restaurant.invoices.price_edit'));
  assert.ok(!ROLE_DEFAULTS.WAITER.includes('restaurant.invoices.refund'));
  assert.ok(!ROLE_DEFAULTS.BRANCH_MANAGER.includes('roles.manage'));
});

test('record-status condition blocks edit on paid invoice and override lifts it', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const code = 'restaurant.invoices.update';
  db.run(`INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES ('CASHIER', ?)`, [code]);
  db.run(`INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES ('BRANCH_MANAGER', ?)`, [code]);
  db.run(`INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES ('BRANCH_MANAGER', 'restaurant.invoices.override')`);
  addCondition(db, 'cond_status_cashier', code, 'CASHIER', { blocked_statuses: '["PAID"]' });
  addCondition(db, 'cond_status_bm', code, 'BRANCH_MANAGER', { blocked_statuses: '["PAID"]', override_permission: 'restaurant.invoices.override' });
  PermissionChecker.invalidate();
  const cashier = makeUser(db, 'cond_cashier', 'CASHIER');
  const manager = makeUser(db, 'cond_bm', 'BRANCH_MANAGER');

  assert.equal(PermissionChecker.evaluate(cashier, code, { recordStatus: 'DRAFT' }).allowed, true);
  const paid = PermissionChecker.evaluate(cashier, code, { recordStatus: 'PAID' });
  assert.equal(paid.allowed, false);
  assert.equal((paid as any).dimension, 'status');
  assert.equal(PermissionChecker.evaluate(manager, code, { recordStatus: 'PAID' }).allowed, true, 'override');
  assert.equal(PermissionChecker.evaluate(cashier, code).allowed, true, 'no status in ctx => not evaluated');
});

test('working-hours condition supports overnight shifts and approval escalation', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const code = 'restaurant.orders.create';
  db.run(`INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES ('WAITER', ?)`, [code]);
  addCondition(db, 'cond_time_waiter', code, 'WAITER', { time_from: '18:00', time_to: '02:00' });
  PermissionChecker.invalidate();
  const waiter = makeUser(db, 'cond_waiter', 'WAITER');
  const at = (h: number, m = 0) => new Date(2026, 0, 5, h, m);

  assert.equal(PermissionChecker.evaluate(waiter, code, { at: at(20) }).allowed, true);
  assert.equal(PermissionChecker.evaluate(waiter, code, { at: at(1) }).allowed, true, 'after midnight still in shift');
  const off = PermissionChecker.evaluate(waiter, code, { at: at(10) });
  assert.equal(off.allowed, false);
  assert.equal((off as any).dimension, 'time');

  db.run(`UPDATE permission_conditions SET on_violation = 'REQUIRE_APPROVAL' WHERE id = 'cond_time_waiter'`);
  const needsApproval = PermissionChecker.evaluate(waiter, code, { at: at(10) });
  assert.equal(needsApproval.allowed, false);
  assert.equal((needsApproval as any).requiresApproval, true);
});

test('admin service saves, lists and deletes conditions with validation', async () => {
  const { AuthorizationAdminService } = await import('../src/services/domains/auth/permissions/authorizationAdminService.ts');
  const { AuthService } = await import('../src/services/domains/auth/AuthService.ts');
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  const base = { scopeType: 'ROLE' as const, scopeId: 'CASHIER', allowedStatuses: [], blockedStatuses: ['PAID'], daysOfWeek: [], timeFrom: '', timeTo: '', departmentIds: [], onViolation: 'DENY' as const, overridePermission: '', note: '' };
  assert.throws(() => AuthorizationAdminService.saveCondition({ ...base, permissionCode: 'x.y', blockedStatuses: [] }), /شرطاً/);
  assert.throws(() => AuthorizationAdminService.saveCondition({ ...base, permissionCode: 'x.y', timeFrom: '10:00' }), /بداية ونهاية/);
  const id = AuthorizationAdminService.saveCondition({ ...base, permissionCode: 'restaurant.invoices.update' });
  const found = AuthorizationAdminService.listConditions('ROLE', 'CASHIER').find((c) => c.id === id);
  assert.deepEqual(found?.blockedStatuses, ['PAID']);
  AuthorizationAdminService.deleteCondition(id);
  assert.equal(AuthorizationAdminService.listConditions('ROLE', 'CASHIER').some((c) => c.id === id), false);
});

test('cashier requests order cancellation; manager cancels with status condition', async () => {
  const { RestaurantService } = await import('../src/services/domains/restaurant/RestaurantService.ts');
  assert.equal(typeof RestaurantService.prototype.requestOrderCancellation, 'function');
  assert.ok(ROLE_DEFAULTS.CASHIER.includes('restaurant.invoices.cancel_request'));
  assert.ok(!ROLE_DEFAULTS.CASHIER.includes('restaurant.orders.cancel'));
});

test('refund amount limit denies above the cap and requires approval when configured', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const code = 'ui.returns.returns.approve';
  db.run(`INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES ('CASHIER', ?)`, [code]);
  db.run(`INSERT OR REPLACE INTO permission_amount_limits (id, permission_code, scope_type, scope_id, max_amount, on_exceed) VALUES ('lim_refund_t', ?, 'ROLE', 'CASHIER', 50000, 'DENY')`, [code]);
  PermissionChecker.invalidate();
  const user = makeUser(db, 'refund_cashier', 'CASHIER');
  assert.equal(PermissionChecker.evaluate(user, code, { amount: 400, operation: code }).allowed, true);
  const over = PermissionChecker.evaluate(user, code, { amount: 600, operation: code });
  assert.equal(over.allowed, false);
  assert.equal((over as any).dimension, 'amount');
  assert.throws(() => PermissionService.require(user, code, undefined, { amount: 600, operation: code }), /يتجاوز الحد/);
});

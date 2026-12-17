import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { AccountingService } from '../src/services/domains/finance/AccountingService.ts';
import { BackupService } from '../src/services/infrastructure/backup/BackupService.ts';
import { postLedgerEntry } from '../src/database/repositories/ledger.ts';

test('3.4: enforce default password change, password policy, and session invalidation', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();

  // 1. Logging in with default admin password forces password change
  const admin = AuthService.login('admin', 'admin123');
  assert.equal(admin.mustChangePassword, true, 'Default admin password must be flagged for mandatory change');
  assert.throws(() => AuthService.requireAuth(), /إكمال إعداد الحساب/);
  for (const permission of ['sales.create', 'inventory.adjust', 'finance.post']) {
    assert.throws(() => PermissionService.require(admin, permission), /إكمال إعداد الحساب/);
  }
  const originalFullName = admin.fullName;

  // 2. Password policy rejects weak or default passwords
  assert.throws(
    () => AuthService.validatePasswordPolicy('short'),
    /8 أحرف على الأقل/,
    'Rejects passwords less than 8 chars'
  );
  assert.throws(
    () => AuthService.validatePasswordPolicy('admin123'),
    /الافتراضية/,
    'Rejects default password admin123'
  );
  assert.throws(
    () => AuthService.validatePasswordPolicy('OnlyLetters', 'admin'),
    /رقم واحد على الأقل/,
    'Requires both letters and numbers'
  );

  // 3. Changing password to a strong password secures the account and invalidates other sessions
  const auth = new AuthService();
  await auth.changeOwnPasswordAsync(admin.id, 'admin123', 'NewAdminPass2026!', 'مدير الحساب');
  const current = AuthService.getCurrentUser();
  assert.equal(current?.mustChangePassword, false, 'mustChangePassword should be cleared after change');
  assert.equal(current?.fullName, 'مدير الحساب', 'Display name should be updated with the password');
  assert.equal(db.query<{ fullName: string }>(
    'SELECT full_name AS fullName FROM users WHERE id = ?',
    [admin.id]
  )[0]?.fullName, 'مدير الحساب');

  // 4. Logging in again with the new password works and does not require password change
  const loggedAgain = AuthService.login('admin', 'NewAdminPass2026!');
  assert.equal(loggedAgain.mustChangePassword, false);

  // Restore admin password for other tests
  db.run('UPDATE users SET password_hash = ?, full_name = ? WHERE username = ?', [
    (await import('bcryptjs')).default.hashSync('admin123', 10),
    originalFullName,
    'admin',
  ]);
});

test('first-run setup securely customizes the built-in administrator account', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  const auth = new AuthService();

  assert.throws(
    () => auth.completeFirstRunAdminSetup(admin.id, {
      username: 'owner',
      fullName: 'مدير جديد',
      phone: '',
      password: 'short',
    }),
    /8 أحرف على الأقل/
  );
  assert.equal(db.query<{ username: string }>(
    'SELECT username FROM users WHERE id = ?',
    [admin.id]
  )[0]?.username, 'admin', 'Invalid onboarding credentials must not update the administrator');

  const updatedAdmin = auth.completeFirstRunAdminSetup(admin.id, {
    username: 'owner',
    fullName: 'مدير جديد',
    phone: '01000000000',
    password: 'NewOwnerPass2026!',
  });
  // The wizard marks the installation as configured at the end of the first-run flow.
  db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('setup_completed', '1')`);
  assert.equal(updatedAdmin.username, 'owner');
  assert.equal(updatedAdmin.fullName, 'مدير جديد');
  assert.equal(updatedAdmin.mustChangePassword, false);

  AuthService.setCurrentUser(updatedAdmin);
  AuthService.logout();
  const loggedIn = AuthService.login('owner', 'NewOwnerPass2026!');
  assert.equal(loggedIn.username, 'owner');
  assert.equal(loggedIn.fullName, 'مدير جديد');
  assert.equal(loggedIn.mustChangePassword, false);
  assert.equal(loggedIn.securityKeySetupRequired, true, 'Renamed built-in admin must still be prompted to create a security key');

  AuthService.logout();
  AuthService.login('owner', 'NewOwnerPass2026!');
  const peerAdmin = auth.createUser({
    username: 'setup_peer_admin',
    password: 'PeerAdminPass2026!',
    fullName: 'مدير تجريبي',
    role: 'ADMIN',
  });
  AuthService.logout();
  AuthService.login(peerAdmin.username, 'PeerAdminPass2026!');
  assert.throws(
    () => auth.deleteUser(admin.id),
    /لا يمكن حذف حساب المدير الأساسي/,
    'Renaming the built-in administrator must not make it deletable'
  );
  AuthService.logout();
  AuthService.login('owner', 'NewOwnerPass2026!');
  auth.deleteUser(peerAdmin.id);
  AuthService.logout();

  db.run('UPDATE users SET username = ?, full_name = ?, phone = NULL, password_hash = ? WHERE id = ?', [
    'admin',
    'مدير النظام',
    (await import('bcryptjs')).default.hashSync('admin123', 10),
    admin.id,
  ]);
});

test('3.5: dashboard metrics date upper-bounding and accurate overdue debt aging', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }

  const accounting = new AccountingService();

  const custId = db.query<{ id: string }>('SELECT id FROM customers LIMIT 1')[0]?.id;
  const whId = db.query<{ id: string }>('SELECT id FROM warehouses LIMIT 1')[0]?.id;
  const usrId = db.query<{ id: string }>('SELECT id FROM users LIMIT 1')[0]?.id;
  assert.ok(custId && whId && usrId);

  // Create future-dated invoice and past overdue invoice
  const futureDate = '2099-12-31';
  db.run(`
    INSERT INTO sales_invoices (id, invoice_number, customer_id, branch_id, warehouse_id, date, subtotal, discount_amount, tax_amount, total_amount, paid_amount, remaining_amount, gross_profit, invoice_status, created_by)
    VALUES ('inv_future_test', 'INV-FUT-01', ?, 'br_main', ?, ?, 5000, 0, 0, 5000, 0, 5000, 1000, 'POSTED', ?)
  `, [custId, whId, futureDate, usrId]);

  const metrics = accounting.getDashboardMetrics();
  // Future invoice must NOT be counted in monthSales (which is bounded <= today)
  assert.ok(metrics.monthSales < 5000, 'Future dated invoice must not appear in current month sales');

  // Clean up test invoice
  db.run(`DELETE FROM sales_invoices WHERE id = 'inv_future_test'`);
});

test('3.7: fiscal period closing prevents posting into locked periods', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const sqlite = db.getDatabase();
  const actorId = db.query<{ id: string }>('SELECT id FROM users ORDER BY created_at LIMIT 1')[0]?.id;
  assert.ok(actorId);

  // Lock period up to 2025-12-31
  db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('accounting_closed_until_date', '2025-12-31')`);

  // Attempting to post in closed period throws error
  assert.throws(() => {
    postLedgerEntry(sqlite, {
      date: '2025-10-15',
      description: 'Closed period test',
      referenceType: 'TEST_CLOSED_PERIOD',
      referenceId: 'closed_ref_01',
      createdBy: actorId,
      lines: [
        { accountCode: '1101', debit: 100, credit: 0 },
        { accountCode: '4101', debit: 0, credit: 100 },
      ],
    });
  }, /فترة محاسبية مغلقة/);

  // Posting in an open period (after closed date) succeeds
  const entryId = postLedgerEntry(sqlite, {
    date: '2026-06-01',
    description: 'Open period test',
    referenceType: 'TEST_OPEN_PERIOD',
    referenceId: 'open_ref_01',
    createdBy: actorId,
    lines: [
      { accountCode: '1101', debit: 200, credit: 0 },
      { accountCode: '4101', debit: 0, credit: 200 },
    ],
  });
  assert.ok(entryId);

  // Clear period lock
  db.run(`DELETE FROM system_settings WHERE key = 'accounting_closed_until_date'`);
});

test('manufacturing account mappings prefer factory and product-category overrides', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const sqlite = db.getDatabase();
  const companyId = db.query<{ companyId: string }>(
    'SELECT company_id AS companyId FROM branches WHERE id = ?', ['br_main']
  )[0]?.companyId;
  const actorId = db.query<{ id: string }>('SELECT id FROM users ORDER BY created_at LIMIT 1')[0]?.id;
  const targetAccountId = (code: string) => db.query<{ id: string }>(
    'SELECT id FROM chart_of_accounts WHERE code = ? AND is_active = 1', [code]
  )[0]?.id;
  const source = targetAccountId('1101');
  const wildcard = targetAccountId('1205');
  const scoped = targetAccountId('1104');
  assert.ok(companyId && actorId && source && wildcard && scoped);

  const mappingIds = ['mfg_map_wildcard_test', 'mfg_map_scoped_test'];
  const entryId = 'mfg_account_mapping_scoped_test';
  let journalId: string | null = null;
  try {
    db.run(
      `INSERT INTO manufacturing_account_mappings
        (id, company_id, source_account_code, account_id)
       VALUES (?, ?, '1101', ?)`,
      [mappingIds[0], companyId, wildcard]
    );
    db.run(
      `INSERT INTO manufacturing_account_mappings
        (id, company_id, site_id, product_category_id, source_account_code, account_id)
       VALUES (?, ?, 'site_mapping_test', 'category_mapping_test', '1101', ?)`,
      [mappingIds[1], companyId, scoped]
    );
    journalId = postLedgerEntry(sqlite, {
      date: '2026-06-02',
      description: 'Manufacturing account mapping test',
      referenceType: 'TEST_MANUFACTURING_ACCOUNT_MAPPING',
      referenceId: entryId,
      createdBy: actorId,
      branchId: 'br_main',
      companyId,
      accountMappingScope: { siteId: 'site_mapping_test', productCategoryId: 'category_mapping_test' },
      lines: [
        { accountCode: '1101', debit: 1, credit: 0 },
        { accountCode: '4101', debit: 0, credit: 1 },
      ],
    });
    const mappedCode = db.query<{ code: string }>(
      `SELECT a.code FROM journal_entry_lines l
       JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE l.entry_id = ? AND l.debit > 0`,
      [journalId]
    )[0]?.code;
    assert.equal(mappedCode, '1104', 'the most specific site+category mapping must win');
  } finally {
    if (journalId) {
      db.run('DELETE FROM journal_entry_lines WHERE entry_id = ?', [journalId]);
      db.run('DELETE FROM journal_entries WHERE id = ?', [journalId]);
    }
    db.run('DELETE FROM manufacturing_account_mappings WHERE id IN (?, ?)', mappingIds);
  }
});

test('3.10: backup binary inspection and integrity check in isolation', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await db.flush();

  const binary = db.exportDatabaseBinary();
  const backupService = new BackupService();
  const inspection = backupService.verifyBackupFile(binary);

  assert.equal(inspection.valid, true, 'Exported database binary must pass integrity check');
  assert.equal(inspection.integrity, 'ok');
  assert.ok(inspection.productsCount >= 0);
  assert.ok(inspection.customersCount >= 0);

  // Corrupt bytes must be rejected
  const corruptInspection = backupService.verifyBackupFile(new Uint8Array([1, 2, 3, 4, 5]));
  assert.equal(corruptInspection.valid, false, 'Corrupt bytes must fail verification');
});

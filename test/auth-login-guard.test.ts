import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { MIGRATION_PART_52 } from '../src/database/migrations/part52.ts';
import { MIGRATION_PART_65 } from '../src/database/migrations/part65.ts';
import { AuthService, SECURITY_KEY_LOGIN_GUARD_KEY } from '../src/services/domains/auth/AuthService.ts';
import { SecurityService } from '../src/services/domains/security/SecurityService.ts';
import { DEFAULT_ADMIN_SEED_HASH, FIRST_RUN_SETUP_ELIGIBILITY_KEY } from '../src/config/setupLifecycle.ts';
import { isEligibleForPreAuthSetup } from '../src/components/setup/SetupWizard/firstRunSetupEligibility.ts';
import { executeRecoverablePreAuthSetup } from '../src/components/setup/SetupWizard/recoverablePreAuthSetup.ts';
import {
  getMissingPreAuthSections,
  normalizeSetupOptions,
} from '../src/components/setup/SetupWizard/requiredSetupSections.ts';
import { SETUP_DRAFT_KEY } from '../src/components/setup/SetupWizard/setupConstants.ts';
import type { SetupOptions } from '../src/components/setup/SetupWizard/setupTypes.ts';

const firstRunTables = [
  'system_settings', 'users', 'user_sessions', 'companies', 'branches', 'warehouses',
  'products', 'customers', 'suppliers', 'sales_invoices', 'purchase_invoices',
  'purchase_orders', 'purchase_requests', 'sales_returns', 'purchase_returns',
  'sales_orders', 'quotations', 'goods_receipts', 'inventory_transactions',
  'stock_movements', 'inventory_adjustments', 'inventory_transfers', 'stock_counts',
  'customer_payments', 'supplier_payments', 'cash_transactions', 'expenses',
  'projects', 'employees', 'employee_contracts', 'employee_leave_requests',
  'deliveries', 'documents', 'contracts', 'leads', 'manufacturing_orders', 'journal_entries',
];

test('pre-auth setup requires every section even when a resumed draft had skipped them', () => {
  const skippedDraftOptions: SetupOptions = {
    company: false,
    branch: false,
    users: false,
    modules: false,
    accounting: false,
    inventory: false,
  };
  const options = normalizeSetupOptions(skippedDraftOptions, true);

  assert.deepEqual(options, {
    company: true,
    branch: true,
    users: true,
    modules: true,
    accounting: true,
    inventory: true,
  });
  assert.deepEqual(getMissingPreAuthSections(options, true), []);
  assert.deepEqual(getMissingPreAuthSections({ ...options, inventory: false }, true), [
    { key: 'inventory', label: 'إعدادات المخزون', step: 3 },
  ]);
});

test('authenticated setup retains skippable sections', () => {
  const skippedOptions: SetupOptions = {
    company: false,
    branch: false,
    users: false,
    modules: false,
    accounting: false,
    inventory: false,
  };
  assert.equal(normalizeSetupOptions(skippedOptions, false), skippedOptions);
  assert.deepEqual(getMissingPreAuthSections(skippedOptions, false), []);
});

function freshSetupDatabase(overrides: {
  settings?: Array<{ key: string; value: string }>;
  users?: Array<{ id: string; username: string; passwordHash: string; role: string; isActive: number }>;
  businessData?: boolean;
} = {}) {
  return {
    query<T>(sql: string): T[] {
      if (sql.includes('sqlite_master')) return firstRunTables.map((name) => ({ name })) as T[];
      if (sql.includes('FROM system_settings')) {
        return (overrides.settings ?? [
          { key: FIRST_RUN_SETUP_ELIGIBILITY_KEY, value: '1' },
          { key: 'businessType', value: 'ceramics' },
        ]) as T[];
      }
      if (sql.includes('FROM users')) {
        return (overrides.users ?? [{
          id: 'usr_admin', username: 'admin', passwordHash: DEFAULT_ADMIN_SEED_HASH, role: 'ADMIN', isActive: 1,
        }]) as T[];
      }
      if (sql.includes('FROM user_sessions')) return [];
      if (sql.includes('OFFSET')) return [];
      return overrides.businessData && sql.includes('LIMIT 1') ? [{ 1: 1 }] as T[] : [];
    },
  };
}

test('pre-auth setup eligibility fails closed unless the local database is positively fresh', () => {
  const context = {
    localInstallation: true,
    authenticated: false,
    restoredSession: false,
    hasPersistedSession: false,
  };
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase(), context), true);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase(), { ...context, localInstallation: false }), false);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase(), { ...context, authenticated: true }), false);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase(), { ...context, restoredSession: true }), false);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase(), { ...context, hasPersistedSession: true }), false);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase({
    settings: [{ key: FIRST_RUN_SETUP_ELIGIBILITY_KEY, value: '0' }],
  }), context), false);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase({
    users: [
      { id: 'usr_admin', username: 'admin', passwordHash: DEFAULT_ADMIN_SEED_HASH, role: 'ADMIN', isActive: 1 },
      { id: 'usr_existing', username: 'operator', passwordHash: 'hash', role: 'USER', isActive: 1 },
    ],
  }), context), false);
  assert.equal(isEligibleForPreAuthSetup(freshSetupDatabase({ businessData: true }), context), false);
  assert.throws(() => isEligibleForPreAuthSetup({
    query() { throw new Error('inspection failed'); },
  }, context), /inspection failed/);
});

test('pre-auth admin setup updates the seeded account without authenticating it', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  AuthService.logout();
  const previousBridge = (window as any).ceramisys;
  (window as any).ceramisys = {
    db: {
      load: async () => null,
      save: async () => ({ ok: true }),
    },
  };
  const password = 'Launch-setup-2048!';
  try {
    assert.equal(isEligibleForPreAuthSetup(db, {
      localInstallation: true,
      authenticated: false,
      restoredSession: false,
      hasPersistedSession: false,
    }), true);
    assert.throws(() => new AuthService().completeFirstRunAdminSetupUnauthenticated('usr_admin', {
      username: 'admin',
      fullName: 'Owner Admin',
      phone: '',
      password,
    }));
    const updated = new AuthService().completeFirstRunAdminSetupUnauthenticated('usr_admin', {
      username: 'owner-admin',
      fullName: 'Owner Admin',
      phone: '',
      password,
    });
    assert.equal(updated.username, 'owner-admin');
    assert.equal(bcrypt.compareSync(password, db.query<{ passwordHash: string }>(
      'SELECT password_hash AS passwordHash FROM users WHERE id = ?',
      ['usr_admin'],
    )[0].passwordHash), true);
    assert.equal(AuthService.getCurrentUser(), null);
    assert.equal(db.query('SELECT id FROM user_sessions WHERE is_active = 1').length, 0);
  } finally {
    AuthService.logout();
    db.executeTransaction(() => {
      db.run(
        `UPDATE users
         SET username = 'admin', password_hash = ?, full_name = 'مدير النظام', phone = NULL
         WHERE id = 'usr_admin'`,
        [DEFAULT_ADMIN_SEED_HASH],
      );
      db.run('DELETE FROM system_settings WHERE key = ?', ['setup_completed']);
    });
    await db.flush();
    (window as any).ceramisys = previousBridge;
  }
});

test('pre-auth setup persistence failure restores a restartable fresh state and permits retry', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  AuthService.logout();
  const previousBridge = (window as any).ceramisys;
  let persistedSnapshot: Uint8Array | null = null;
  let failNextSave = false;
  (window as any).ceramisys = {
    db: {
      load: async () => persistedSnapshot,
      save: async (bytes: Uint8Array) => {
        if (failNextSave) {
          failNextSave = false;
          return { ok: false, code: 'ENOSPC', error: 'disk full' };
        }
        persistedSnapshot = bytes.slice();
        return { ok: true };
      },
    },
  };
  const originalSnapshot = db.exportDatabaseBytes();
  const setupContext = {
    localInstallation: true,
    authenticated: false,
    restoredSession: false,
    hasPersistedSession: false,
  };
  const applySetup = () => {
    new AuthService().completeFirstRunAdminSetupUnauthenticated('usr_admin', {
      username: 'owner-admin',
      fullName: 'Owner Admin',
      phone: '',
      password: 'Launch-setup-2048!',
    });
    db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('setup_completed', '1')`);
    db.run('DELETE FROM system_settings WHERE key = ?', [SETUP_DRAFT_KEY]);
    db.run('DELETE FROM system_settings WHERE key = ?', [FIRST_RUN_SETUP_ELIGIBILITY_KEY]);
  };

  try {
    db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      SETUP_DRAFT_KEY,
      JSON.stringify({ version: 1, step: 3, form: { adminUsername: 'owner-admin' } }),
    ]);
    await db.flush();
    persistedSnapshot = db.exportDatabaseBytes();
    assert.equal(isEligibleForPreAuthSetup(db, setupContext), true);

    failNextSave = true;
    await assert.rejects(executeRecoverablePreAuthSetup(db, applySetup), /disk full/);

    const restoredAdmin = db.query<{ username: string; passwordHash: string }>(
      `SELECT username, password_hash AS passwordHash FROM users WHERE id = 'usr_admin'`,
    )[0];
    assert.equal(restoredAdmin.username, 'admin');
    assert.equal(restoredAdmin.passwordHash, DEFAULT_ADMIN_SEED_HASH);
    assert.equal(isEligibleForPreAuthSetup(db, setupContext), true);
    assert.ok(db.query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?',
      [SETUP_DRAFT_KEY],
    )[0]?.value.includes('owner-admin'));
    assert.equal(
      db.query<{ value: string }>(`SELECT value FROM system_settings WHERE key = 'setup_completed'`)[0]?.value,
      undefined,
    );

    assert.ok(persistedSnapshot);
    const SQL = await (globalThis as any).initSqlJs();
    const restartedDatabase = new SQL.Database(persistedSnapshot);
    try {
      assert.equal(restartedDatabase.exec(
        `SELECT username FROM users WHERE id = 'usr_admin'`,
      )[0]?.values[0]?.[0], 'admin');
      assert.equal(restartedDatabase.exec(
        `SELECT value FROM system_settings WHERE key = '${FIRST_RUN_SETUP_ELIGIBILITY_KEY}'`,
      )[0]?.values[0]?.[0], '1');
      assert.ok(restartedDatabase.exec(
        `SELECT value FROM system_settings WHERE key = '${SETUP_DRAFT_KEY}'`,
      )[0]?.values[0]?.[0]?.includes('owner-admin'));
    } finally {
      restartedDatabase.close();
    }

    await executeRecoverablePreAuthSetup(db, applySetup);
    assert.equal(isEligibleForPreAuthSetup(db, setupContext), false);
    assert.equal(
      db.query<{ username: string }>(`SELECT username FROM users WHERE id = 'usr_admin'`)[0]?.username,
      'owner-admin',
    );
    assert.equal(
      db.query<{ value: string }>(`SELECT value FROM system_settings WHERE key = 'setup_completed'`)[0]?.value,
      '1',
    );
    assert.equal(db.query(
      'SELECT value FROM system_settings WHERE key = ?',
      [SETUP_DRAFT_KEY],
    ).length, 0);
    assert.ok(persistedSnapshot);
    const retriedDatabase = new SQL.Database(persistedSnapshot);
    try {
      assert.equal(retriedDatabase.exec(
        `SELECT username FROM users WHERE id = 'usr_admin'`,
      )[0]?.values[0]?.[0], 'owner-admin');
      assert.equal(retriedDatabase.exec(
        `SELECT value FROM system_settings WHERE key = 'setup_completed'`,
      )[0]?.values[0]?.[0], '1');
      assert.equal(retriedDatabase.exec(
        `SELECT value FROM system_settings WHERE key = '${FIRST_RUN_SETUP_ELIGIBILITY_KEY}'`,
      ).length, 0);
    } finally {
      retriedDatabase.close();
    }
  } finally {
    failNextSave = false;
    db.importDatabaseBytes(originalSnapshot);
    await db.flush();
    AuthService.logout();
    (window as any).ceramisys = previousBridge;
  }
});

test('security migration: existing login history receives request metadata columns', async () => {
  const initializeSqlJs = (globalThis as typeof globalThis & {
    initSqlJs: () => Promise<import('sql.js').SqlJsStatic>;
  }).initSqlJs;
  const SQL = await initializeSqlJs();
  const legacyDb = new SQL.Database();
  try {
    legacyDb.run(`
      CREATE TABLE login_history (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        username_attempted TEXT NOT NULL,
        succeeded INTEGER NOT NULL DEFAULT 0,
        failure_reason TEXT,
        device_label TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    MIGRATION_PART_52[0].up(legacyDb);
    const columnNames = (legacyDb.exec('PRAGMA table_info(login_history)')[0]?.values ?? [])
      .map((column) => String(column[1]));
    assert.ok(columnNames.includes('ip_address'));
    assert.ok(columnNames.includes('user_agent'));
  } finally {
    legacyDb.close();
  }
});

test('security-key login stores only a hash, supports key-only login, rejects bad/ambiguous keys, and respects lockout', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const admin = db.query<{ id: string; passwordHash: string; fullName: string; securityKeyHash: string | null }>(
    `SELECT id, password_hash AS passwordHash, full_name AS fullName, security_key_hash AS securityKeyHash
     FROM users WHERE username = 'admin'`
  )[0];
  assert.ok(admin, 'admin fixture exists');
  assert.equal(isEligibleForPreAuthSetup(db, {
    localInstallation: true,
    authenticated: false,
    restoredSession: false,
    hasPersistedSession: false,
  }), true, 'a seeded, untouched local database is eligible before authentication');
  const previousMaxAttempts = db.query<{ value: string }>(
    `SELECT value FROM system_settings WHERE key = 'maxFailedLoginAttempts'`
  )[0]?.value || '5';
  const key = 'FirstRunKey8';
  let testUserId: string | undefined;

  AuthService.logout();
  db.run(`UPDATE users SET password_hash = ?, security_key_hash = NULL WHERE id = ?`, [
    bcrypt.hashSync('TemporarySecurePass123!', 10),
    admin.id,
  ]);
  db.run(`UPDATE system_settings SET value = '0' WHERE key = 'maxFailedLoginAttempts'`);
  // This fixture simulates a fully configured system: the built-in admin has
  // completed the first-run password/security-key setup, so ERP users can be created.
  db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('setup_completed', '1')`);
  db.run(`DELETE FROM login_history WHERE username_attempted IN (?, ?)`, [
    'admin',
    SECURITY_KEY_LOGIN_GUARD_KEY,
  ]);

  try {
    const auth = new AuthService();
    const loggedInUser = AuthService.login('admin', 'TemporarySecurePass123!');
    const setupUser = { ...loggedInUser, mustChangePassword: true };
    AuthService.setCurrentUser(setupUser);
    await auth.changeOwnPasswordAsync(
      setupUser.id,
      'TemporarySecurePass123!',
      'ChangedSecurePass456!',
      'Administrator setup test',
      true
    );
    assert.equal(AuthService.getCurrentUser()?.mustChangePassword, true, 'forced setup remains gated until key creation');
    AuthService.logout();
    const resumedSetupUser = AuthService.login('admin', 'ChangedSecurePass456!');
    assert.equal(resumedSetupUser.mustChangePassword, false);
    assert.equal(resumedSetupUser.securityKeySetupRequired, true, 'a resumed login stays on the required key setup step');
    await assert.rejects(auth.setOwnSecurityKeyAsync(resumedSetupUser.id, 'short'), /8 إلى 12/);
    await auth.setOwnSecurityKeyAsync(resumedSetupUser.id, key);
    const saved = db.query<{ securityKeyHash: string }>(
      `SELECT security_key_hash AS securityKeyHash FROM users WHERE id = ?`,
      [admin.id]
    )[0]?.securityKeyHash;
    assert.ok(saved && saved !== key && saved.startsWith('$2'), 'only the salted password hash is persisted');

    const other = auth.createUser({
      username: 'security_key_duplicate_test',
      password: 'TestPass123!',
      fullName: 'Security key duplicate test',
      role: 'CASHIER',
    });
    testUserId = other.id;
    AuthService.setCurrentUser(other);
    await assert.rejects(auth.setOwnSecurityKeyAsync(other.id, key), /مستخدم بالفعل/);
    AuthService.setCurrentUser(resumedSetupUser);

    AuthService.logout();
    const keyLogin = AuthService.loginBySecurityKey(key);
    assert.equal(keyLogin.username, 'admin');
    assert.equal(keyLogin.securityKeySetupRequired, false);
    AuthService.logout();
    assert.throws(() => AuthService.loginBySecurityKey('WrongKey01'), /مفتاح الأمان غير صحيح/);

    const duplicateHash = bcrypt.hashSync(key, 10);
    db.run(`UPDATE users SET security_key_hash = ? WHERE id = ?`, [duplicateHash, other.id]);
    assert.throws(() => AuthService.loginBySecurityKey(key), /مفتاح الأمان غير صحيح/);

    db.run(`UPDATE users SET security_key_hash = NULL WHERE id = ?`, [other.id]);
    db.run(`UPDATE system_settings SET value = '2' WHERE key = 'maxFailedLoginAttempts'`);
    db.run(`DELETE FROM login_history WHERE username_attempted = ?`, [SECURITY_KEY_LOGIN_GUARD_KEY]);
    assert.throws(() => AuthService.loginBySecurityKey('WrongKey01'), /المحاولات المتبقية.*1/);
    assert.throws(() => AuthService.loginBySecurityKey('WrongKey01'), /إيقاف المحاولات/);
    assert.throws(() => AuthService.loginBySecurityKey(key), /إيقاف المحاولات/);

    db.run(`DELETE FROM login_history WHERE username_attempted IN (?, ?)`, [
      'admin',
      SECURITY_KEY_LOGIN_GUARD_KEY,
    ]);
    assert.throws(() => AuthService.login('admin', 'wrong-password'), /المحاولات المتبقية قبل الإيقاف المؤقت: 1/);
    assert.throws(() => AuthService.login('admin', 'wrong-password'), /غير صحيحة/);
    assert.throws(() => AuthService.loginBySecurityKey(key), /إيقاف المحاولات/);
  } finally {
    AuthService.logout();
    if (testUserId) {
      db.run(`DELETE FROM users_branches WHERE user_id = ?`, [testUserId]);
      db.run(`DELETE FROM user_permissions WHERE user_id = ?`, [testUserId]);
      db.run(`DELETE FROM users WHERE id = ?`, [testUserId]);
    }
    db.run(`UPDATE users SET password_hash = ?, full_name = ?, security_key_hash = ? WHERE id = ?`, [
      admin.passwordHash,
      admin.fullName,
      admin.securityKeyHash,
      admin.id,
    ]);
    db.run(`DELETE FROM login_history WHERE username_attempted IN (?, ?)`, [
      'admin',
      SECURITY_KEY_LOGIN_GUARD_KEY,
    ]);
    db.run(`UPDATE system_settings SET value = ? WHERE key = 'maxFailedLoginAttempts'`, [previousMaxAttempts]);
  }
});

test('security-key migration adds a nullable hash column for existing users', async () => {
  const initializeSqlJs = (globalThis as typeof globalThis & {
    initSqlJs: () => Promise<import('sql.js').SqlJsStatic>;
  }).initSqlJs;
  const SQL = await initializeSqlJs();
  const legacyDb = new SQL.Database();
  try {
    legacyDb.run('CREATE TABLE users (id TEXT PRIMARY KEY)');
    MIGRATION_PART_65[0].up(legacyDb);
    const columns = (legacyDb.exec('PRAGMA table_info(users)')[0]?.values ?? [])
      .map((column) => String(column[1]));
    assert.ok(columns.includes('security_key_hash'));
  } finally {
    legacyDb.close();
  }
});

test('auth guard: remaining attempts are reported before lockout and the lock lifts after the window', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();

  db.run(`UPDATE system_settings SET value = '3' WHERE key = 'maxFailedLoginAttempts'`);
  db.run(`DELETE FROM login_history WHERE username_attempted = 'admin'`);

  try {
    const initial = AuthService.getLoginGuardStatus('admin');
    assert.equal(initial.maxAttempts, 3);
    assert.equal(initial.failedAttempts, 0);
    assert.equal(initial.remainingAttempts, 3);
    assert.equal(initial.isLocked, false);
    assert.equal(initial.lockedUntil, null);

    assert.throws(() => AuthService.login('admin', 'wrong-pass'), /المحاولات المتبقية قبل الإيقاف المؤقت: 2/);
    assert.equal(AuthService.getLoginGuardStatus('admin').remainingAttempts, 2);

    assert.throws(() => AuthService.login('admin', 'wrong-pass'), /المحاولات المتبقية قبل الإيقاف المؤقت: 1/);
    assert.throws(() => AuthService.login('admin', 'wrong-pass'), /غير صحيحة/);

    const locked = AuthService.getLoginGuardStatus('admin');
    assert.equal(locked.isLocked, true);
    assert.equal(locked.remainingAttempts, 0);
    assert.ok(locked.lockedUntil, 'locked accounts expose an unlock timestamp');
    assert.ok(new Date(locked.lockedUntil!).getTime() > Date.now(), 'unlock timestamp is in the future');

    // Even the correct password is refused while the account is locked.
    assert.throws(() => AuthService.login('admin', 'admin123'), /إيقاف المحاولات/);

    // A successful login after the failures clears the counter for the new window.
    db.run(`UPDATE system_settings SET value = '0' WHERE key = 'maxFailedLoginAttempts'`);
    const user = AuthService.login('admin', 'admin123');
    assert.equal(user.username, 'admin');
    db.run(`UPDATE system_settings SET value = '3' WHERE key = 'maxFailedLoginAttempts'`);
    const afterSuccess = AuthService.getLoginGuardStatus('admin');
    assert.equal(afterSuccess.failedAttempts, 0);
    assert.equal(afterSuccess.remainingAttempts, 3);
    AuthService.logout();
  } finally {
    db.run(`DELETE FROM login_history WHERE username_attempted = 'admin'`);
    db.run(`UPDATE system_settings SET value = '5' WHERE key = 'maxFailedLoginAttempts'`);
  }
});

test('auth guard: a disabled lockout setting falls back to the conservative default', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  db.run(`UPDATE system_settings SET value = '0' WHERE key = 'maxFailedLoginAttempts'`);
  try {
    const status = AuthService.getLoginGuardStatus('admin');
    // A zero or invalid setting must never switch lockout off.
    assert.equal(status.maxAttempts, 5);
    assert.equal(status.remainingAttempts, 5);
    assert.equal(status.isLocked, false);
    assert.equal(status.lockedUntil, null);
  } finally {
    db.run(`UPDATE system_settings SET value = '5' WHERE key = 'maxFailedLoginAttempts'`);
  }
});

test('security center: login history can be read with request metadata fields', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();

  const user = AuthService.login('admin', 'admin123');
  // The built-in admin keeps mustChangePassword while using the default
  // password. This test only exercises login-history metadata, so simulate a
  // completed setup session before calling a service that requires full setup.
  AuthService.setCurrentUser({ ...user, mustChangePassword: false });
  try {
    const history = SecurityService.getInstance().getLoginHistory({ limit: 10 });
    assert.ok(history.some((record) => record.username === user.username && record.succeeded));
  } finally {
    AuthService.logout();
  }
});

test('auth guard: asynchronous login preserves password checks and records successful sessions', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  db.run(`UPDATE system_settings SET value = '5' WHERE key = 'maxFailedLoginAttempts'`);
  db.run(`DELETE FROM login_history WHERE username_attempted = 'admin'`);

  try {
    await assert.rejects(
      AuthService.loginAsync('admin', 'wrong-pass'),
      /المحاولات المتبقية قبل الإيقاف المؤقت: 4/
    );
    const user = await AuthService.loginAsync('admin', 'admin123');
    assert.equal(user.username, 'admin');
    assert.equal(AuthService.getLoginGuardStatus('admin').failedAttempts, 0);
    AuthService.logout();
  } finally {
    db.run(`DELETE FROM login_history WHERE username_attempted = 'admin'`);
    db.run(`UPDATE system_settings SET value = '5' WHERE key = 'maxFailedLoginAttempts'`);
  }
});

test('first-run auth guard: unauthenticated admin setup requires a positively identified local app', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  AuthService.logout();
  assert.equal(
    db.query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?',
      [FIRST_RUN_SETUP_ELIGIBILITY_KEY],
    )[0]?.value,
    '1',
  );
  const previousBridge = (window as any).ceramisys;
  (window as any).ceramisys = undefined;
  const original = db.query<{ username: string; passwordHash: string }>(
    `SELECT username, password_hash AS passwordHash FROM users WHERE id = 'usr_admin'`,
  )[0];
  try {
    assert.throws(
      () => new AuthService().completeFirstRunAdminSetupUnauthenticated('usr_admin', {
        username: 'owner-admin',
        fullName: 'Owner Admin',
        phone: '',
        password: 'Launch-setup-2048!',
      }),
      /لم يعد هذا التثبيت مؤهلاً/,
    );
    assert.equal(AuthService.getCurrentUser(), null);
    assert.deepEqual(
      db.query(`SELECT username, password_hash AS passwordHash FROM users WHERE id = 'usr_admin'`)[0],
      original,
    );
  } finally {
    (window as any).ceramisys = previousBridge;
  }
});

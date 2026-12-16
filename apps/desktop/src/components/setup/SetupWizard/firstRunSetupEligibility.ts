import { DEFAULT_ADMIN_SEED_HASH, FIRST_RUN_SETUP_ELIGIBILITY_KEY } from '../../../config/setupLifecycle';

type SetupEligibilityDatabase = {
  query<T>(sql: string, params?: unknown[]): T[];
};

const BUSINESS_TABLES = [
  'products', 'customers', 'suppliers', 'sales_invoices', 'purchase_invoices',
  'purchase_orders', 'purchase_requests', 'sales_returns', 'purchase_returns',
  'sales_orders', 'quotations', 'goods_receipts', 'inventory_transactions',
  'stock_movements', 'inventory_adjustments', 'inventory_transfers', 'stock_counts',
  'customer_payments', 'supplier_payments', 'cash_transactions', 'expenses',
  'projects', 'employees', 'employee_contracts', 'employee_leave_requests',
  'deliveries', 'documents', 'contracts', 'leads', 'manufacturing_orders',
  'journal_entries',
] as const;

export interface FirstRunSetupContext {
  localInstallation: boolean;
  authenticated: boolean;
  restoredSession: boolean;
  hasPersistedSession?: boolean;
}

export function hasPersistedSession(): boolean {
  try {
    return Boolean(
      localStorage.getItem('ceramisys_session_user_id')
      || sessionStorage.getItem('ceramisys_session_user_id')
    );
  } catch {
    return true;
  }
}

/** Query errors throw so callers can keep the flow closed instead of guessing at setup state. */
export function isEligibleForPreAuthSetup(
  db: SetupEligibilityDatabase,
  context: FirstRunSetupContext,
): boolean {
  if (!context.localInstallation || context.authenticated || context.restoredSession
    || (context.hasPersistedSession ?? hasPersistedSession())) {
    return false;
  }

  const requiredTables = ['system_settings', 'users', 'user_sessions', 'companies', 'branches', 'warehouses'];
  const existingTables = new Set(db.query<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table'`,
  ).map(({ name }) => name));
  if ([...requiredTables].some((table) => !existingTables.has(table))) return false;

  const settings = new Map(db.query<{ key: string; value: string }>(
    `SELECT key, value FROM system_settings
     WHERE key IN (?, 'setup_completed', 'showroomName', 'businessType',
       'businessProfileConfig', 'enabledModules')`,
    [FIRST_RUN_SETUP_ELIGIBILITY_KEY],
  ).map(({ key, value }) => [key, value]));
  if (settings.get(FIRST_RUN_SETUP_ELIGIBILITY_KEY) !== '1' || settings.get('setup_completed') === '1') {
    return false;
  }

  const users = db.query<{
    id: string;
    username: string;
    passwordHash: string;
    role: string;
    isActive: number;
  }>(
    `SELECT id, username, password_hash AS passwordHash, role, is_active AS isActive FROM users`,
  );
  if (users.length !== 1) return false;
  const [admin] = users;
  if (admin.id !== 'usr_admin' || admin.username !== 'admin' || admin.role !== 'ADMIN'
    || !admin.isActive || admin.passwordHash !== DEFAULT_ADMIN_SEED_HASH) {
    return false;
  }

  if (db.query(`SELECT 1 FROM user_sessions WHERE is_active = 1 LIMIT 1`).length > 0) return false;

  const hasBusinessData = BUSINESS_TABLES.filter((table) => existingTables.has(table)).some((table) =>
    db.query(
      `SELECT 1 FROM "${table}"${table === 'customers' ? " WHERE id <> 'cust_cash'" : ''} LIMIT 1`,
    ).length > 0,
  ) || ['companies', 'branches', 'warehouses'].some((table) =>
    db.query(`SELECT 1 FROM "${table}" LIMIT 1 OFFSET ${table === 'warehouses' ? 2 : 1}`).length > 0,
  );
  if (hasBusinessData) return false;

  const legacyConfiguration = ['showroomName', 'businessType', 'businessProfileConfig', 'enabledModules']
    .some((key) => {
      const value = settings.get(key)?.trim() ?? '';
      return value.length > 0 && value !== '{}' && !(key === 'businessType' && value === 'ceramics');
    });
  return !legacyConfiguration;
}

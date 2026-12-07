import type { DatabaseManager } from '../databaseManager';

export const DB_STORAGE_KEY = 'ceramics_erp_sqlite_db';
export const LEGACY_X86_BUILD = typeof __CERAMISYS_LEGACY_BUILD__ !== 'undefined'
  && __CERAMISYS_LEGACY_BUILD__;
export type DatabaseFileApi = NonNullable<NonNullable<Window['ceramisys']>['db']>;
export type IdleCallbackHost = typeof globalThis & {
  requestIdleCallback?: (
    callback: (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void,
    options?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};
export type DatabaseManagerState = {
  instance: DatabaseManager | null;
  numberFormatter: ((prefix: string, seq: number, date: Date) => string) | null;
  /** Short per-device code woven into document numbers (empty on the host). */
  deviceCode: string;
  /** True on LAN client replicas: blocks local writes to authoritative business tables. */
  replicaGuard: boolean;
};
export const DATABASE_MANAGER_STATE_KEY = '__ceramisysDatabaseManagerState__';

export function getDatabaseManagerState(): DatabaseManagerState {
  const runtime = globalThis as typeof globalThis & {
    __ceramisysDatabaseManagerState__?: DatabaseManagerState;
  };
  if (!runtime[DATABASE_MANAGER_STATE_KEY]) {
    runtime[DATABASE_MANAGER_STATE_KEY] = { instance: null, numberFormatter: null, deviceCode: '', replicaGuard: false };
  }
  return runtime[DATABASE_MANAGER_STATE_KEY]!;
}

/**
 * Tables owned by the Host. A client replica must never write them locally:
 * the write would be wiped by the next snapshot and could issue duplicate
 * numbers or sell stock the Host no longer has.
 */
const REPLICA_PROTECTED_TABLES = [
  'sales_invoices', 'sales_invoice_items', 'sales_invoice_payments', 'sales_returns', 'sales_return_items',
  'warehouse_stock', 'inventory_movements', 'inventory_cost_layers', 'journal_entries', 'journal_entry_lines',
  'cash_transactions', 'cash_shifts', 'sequence_counters', 'customers', 'products',
  // Restaurant order cycle: orders live on the Host; a local write would be wiped
  // by the next snapshot and billing would then target an order the Host never saw.
  'restaurant_orders', 'restaurant_order_items', 'restaurant_order_item_modifiers',
  'restaurant_order_item_components', 'restaurant_kitchen_events', 'restaurant_tables',
];
const REPLICA_WRITE_RE = new RegExp(
  String.raw`^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["\[]?(${REPLICA_PROTECTED_TABLES.join('|')})["\]]?(?=[\s(]|$)`,
  'i',
);

export function assertReplicaWriteAllowed(sql: string): void {
  if (!getDatabaseManagerState().replicaGuard) return;
  const match = REPLICA_WRITE_RE.exec(sql);
  if (match) {
    throw new Error(
      `هذه العملية غير متاحة على الجهاز الفرعي (${match[1]}) — نفّذها من الجهاز الرئيسي أو عبر شاشة تدعم الاتصال به.`,
    );
  }
}

export const DEVICE_CODE_STORAGE_KEY = 'ceramisys_device_code';

export function normalizeDeviceCode(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

/** Current device code: in-memory override, else the persisted per-device setting. */
export function getDeviceCode(): string {
  const state = getDatabaseManagerState();
  if (state.deviceCode) return state.deviceCode;
  try {
    return normalizeDeviceCode(globalThis.localStorage?.getItem(DEVICE_CODE_STORAGE_KEY));
  } catch {
    return '';
  }
}

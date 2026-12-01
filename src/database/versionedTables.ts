/**
 * Tables whose rows carry `row_version` (optimistic concurrency / ETag).
 * The version is bumped by a database trigger on every UPDATE, so it is
 * correct no matter which service or script performs the write.
 * Used both by the migration and by the runtime guard (identifier whitelist).
 */
export const VERSIONED_TABLES = [
  'orders',
  'quotations',
  'purchase_orders',
  'production_orders',
  'bills_of_materials',
  'customers',
  'suppliers',
  'products',
  'cmms_work_orders',
] as const;

export type VersionedTable = typeof VERSIONED_TABLES[number];

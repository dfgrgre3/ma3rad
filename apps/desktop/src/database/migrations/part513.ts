import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 513: idempotency key for production-order creation.
 *
 * A retried submit (double click, lost response, LAN retry) carries the same
 * key, so the service returns the already-created order instead of a duplicate.
 * The partial unique index enforces it at the database level.
 */
export const MIGRATION_513_PRODUCTION_ORDER_IDEMPOTENCY: Migration = {
  id: '513_production_order_idempotency',
  description: 'Add production_orders.idempotency_key with a partial unique index',
  up: (db) => {
    if (!tableExists(db, 'production_orders')) return;
    addColumn(db, 'production_orders', 'idempotency_key', 'TEXT');
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_production_orders_idempotency
             ON production_orders(idempotency_key) WHERE idempotency_key IS NOT NULL;`);
  },
};

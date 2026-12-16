import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 465: immutable delivery status events —
 * one append-only row per transition (who/when/from/to/reason), written in the
 * same transaction as the CAS status update. UPDATE/DELETE are blocked by
 * triggers so the journey can never be rewritten.
 */
export const MIGRATION_465_RESTAURANT_DELIVERY_EVENTS: Migration = {
  id: '465_restaurant_delivery_events',
  description: 'Add immutable restaurant_delivery_status_events ledger and real per-status timestamps',
  up: (db) => {
    if (tableExists(db, 'restaurant_delivery_orders')) {
      addColumn(db, 'restaurant_delivery_orders', 'preparing_at', 'TEXT');
      addColumn(db, 'restaurant_delivery_orders', 'ready_at', 'TEXT');
      addColumn(db, 'restaurant_delivery_orders', 'failed_at', 'TEXT');
      addColumn(db, 'restaurant_delivery_orders', 'cancelled_at', 'TEXT');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_delivery_status_events (
        id TEXT PRIMARY KEY,
        delivery_id TEXT NOT NULL,
        from_status TEXT,
        to_status TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT,
        reason TEXT,
        proof_type TEXT,
        proof_ref TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_delivery_events_delivery ON restaurant_delivery_status_events(delivery_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_rest_delivery_events_actor ON restaurant_delivery_status_events(actor_id, created_at);
      CREATE TRIGGER IF NOT EXISTS trg_rest_delivery_events_no_update
        BEFORE UPDATE ON restaurant_delivery_status_events
        BEGIN SELECT RAISE(ABORT, 'restaurant_delivery_status_events is append-only'); END;
      CREATE TRIGGER IF NOT EXISTS trg_rest_delivery_events_no_delete
        BEFORE DELETE ON restaurant_delivery_status_events
        BEGIN SELECT RAISE(ABORT, 'restaurant_delivery_status_events is append-only'); END;
    `);
    // Backfill: creation event + current-status event from real columns (never updated_at guesses for intermediate states).
    if (tableExists(db, 'restaurant_delivery_orders')) {
      db.exec(`
        INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, created_at)
        SELECT 'rde_bf_' || d.id || '_new', d.id, NULL, 'NEW', COALESCE(d.created_at, CURRENT_TIMESTAMP)
        FROM restaurant_delivery_orders d
        WHERE NOT EXISTS (SELECT 1 FROM restaurant_delivery_status_events e WHERE e.delivery_id = d.id);
        INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, created_at)
        SELECT 'rde_bf_' || d.id || '_acc', d.id, 'NEW', 'ACCEPTED', d.accepted_at
        FROM restaurant_delivery_orders d WHERE d.accepted_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM restaurant_delivery_status_events e WHERE e.id = 'rde_bf_' || d.id || '_acc');
        INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, created_at)
        SELECT 'rde_bf_' || d.id || '_out', d.id, 'READY', 'OUT_FOR_DELIVERY', d.out_at
        FROM restaurant_delivery_orders d WHERE d.out_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM restaurant_delivery_status_events e WHERE e.id = 'rde_bf_' || d.id || '_out');
        INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, created_at)
        SELECT 'rde_bf_' || d.id || '_del', d.id, 'OUT_FOR_DELIVERY', 'DELIVERED', d.delivered_at
        FROM restaurant_delivery_status_events e JOIN restaurant_delivery_orders d ON d.id = e.delivery_id
        WHERE d.delivered_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM restaurant_delivery_status_events x WHERE x.id = 'rde_bf_' || d.id || '_del');
        INSERT INTO restaurant_delivery_status_events (id, delivery_id, from_status, to_status, created_at)
        SELECT 'rde_bf_' || d.id || '_cur', d.id, NULL, d.status, COALESCE(d.updated_at, d.created_at, CURRENT_TIMESTAMP)
        FROM restaurant_delivery_orders d
        WHERE d.status != 'NEW'
          AND NOT EXISTS (SELECT 1 FROM restaurant_delivery_status_events e WHERE e.id = 'rde_bf_' || d.id || '_cur')
          AND NOT EXISTS (SELECT 1 FROM restaurant_delivery_status_events e WHERE e.delivery_id = d.id AND e.to_status = d.status);
      `);
    }
  },
};

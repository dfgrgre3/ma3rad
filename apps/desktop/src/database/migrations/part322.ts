import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 322: restaurant QR self-ordering.
 *
 * - restaurant_tables.qr_token: unguessable per-table token embedded in the
 *   printed QR code; resolves to the public menu page served by the local
 *   QR menu HTTP server.
 * - restaurant_orders.channel / guest_name / guest_phone: marks orders that
 *   arrived through the customer-facing QR menu (channel = 'QR') and stores
 *   the guest's self-declared name/phone.
 */
export const MIGRATION_322_RESTAURANT_QR_ORDERING: Migration = {
  id: '322_restaurant_qr_ordering',
  description: 'Add QR ordering token to restaurant tables and channel/guest fields to orders',
  up: (db) => {
    if (tableExists(db, 'restaurant_tables')) {
      addColumn(db, 'restaurant_tables', 'qr_token', 'TEXT');
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_rest_tables_qr_token
        ON restaurant_tables(qr_token) WHERE qr_token IS NOT NULL`);
      db.exec(`UPDATE restaurant_tables
        SET qr_token = lower(hex(randomblob(16)))
        WHERE qr_token IS NULL`);
    }
    if (tableExists(db, 'restaurant_orders')) {
      addColumn(db, 'restaurant_orders', 'channel', "TEXT NOT NULL DEFAULT 'POS'");
      addColumn(db, 'restaurant_orders', 'guest_name', 'TEXT');
      addColumn(db, 'restaurant_orders', 'guest_phone', 'TEXT');
      db.exec(`CREATE INDEX IF NOT EXISTS idx_rest_orders_channel
        ON restaurant_orders(channel, status)`);
    }
  },
};

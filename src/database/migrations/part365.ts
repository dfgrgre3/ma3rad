import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 365: extended restaurant order types.
 *
 * Adds PICKUP, DRIVE_THRU, CURBSIDE, ROOM_SERVICE, CATERING and QR to the
 * service_mode CHECK of restaurant_orders and restaurant_menu_item_service_modes
 * (rewritten through PRAGMA writable_schema, as SQLite cannot alter a CHECK),
 * and adds the per-type detail columns on restaurant_orders.
 */
const MODES = "'DINE_IN','TAKEAWAY','DELIVERY','COUNTER','PICKUP','DRIVE_THRU','CURBSIDE','ROOM_SERVICE','CATERING','QR'";
const NEW_CHECK = `CHECK(service_mode IN (${MODES}))`;

function widenServiceModeCheck(db: any, table: string): void {
  if (!tableExists(db, table)) return;
  const sql = db.exec(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${table}'`)[0]?.values?.[0]?.[0];
  if (typeof sql !== 'string' || sql.includes("'CATERING'")) return;
  const next = sql.replace(/CHECK\s*\(\s*service_mode\s+IN\s*\([^)]*\)\s*\)/i, NEW_CHECK);
  if (next === sql) throw new Error(`Could not locate the ${table}.service_mode CHECK constraint to extend.`);
  const schemaVersion = Number(db.exec('PRAGMA schema_version')[0]?.values?.[0]?.[0] || 0);
  db.run('PRAGMA writable_schema = ON');
  try {
    db.run(`UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = ?`, [next, table]);
  } finally {
    db.run('PRAGMA writable_schema = OFF');
  }
  db.run(`PRAGMA schema_version = ${schemaVersion + 1}`);
}

export const MIGRATION_365_RESTAURANT_ORDER_TYPES: Migration = {
  id: '365_restaurant_order_types',
  description: 'Extend restaurant order service modes (pickup, drive-thru, curbside, room service, catering, QR) with per-type detail columns',
  up: (db) => {
    widenServiceModeCheck(db, 'restaurant_orders');
    widenServiceModeCheck(db, 'restaurant_menu_item_service_modes');
    if (!tableExists(db, 'restaurant_orders')) return;
    addColumn(db, 'restaurant_orders', 'scheduled_at', 'TEXT');
    addColumn(db, 'restaurant_orders', 'vehicle_info', 'TEXT');
    addColumn(db, 'restaurant_orders', 'room_number', 'TEXT');
    addColumn(db, 'restaurant_orders', 'event_guests', 'INTEGER');
    addColumn(db, 'restaurant_orders', 'deposit_minor', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_orders', 'packaging_notes', 'TEXT');
    addColumn(db, 'restaurant_orders', 'delivery_instructions', 'TEXT');
    addColumn(db, 'restaurant_orders', 'ready_status', "TEXT NOT NULL DEFAULT 'PREPARING'");
  },
};

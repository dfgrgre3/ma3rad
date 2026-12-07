import type { Migration } from './support';
import { columnExists, tableExists } from './support';

const RESTAURANT_TABLES = [
  'restaurant_order_item_modifiers',
  'restaurant_order_item_components',
  'restaurant_order_items',
  'restaurant_orders',
  'restaurant_reservations',
  'restaurant_waitlist',
  'restaurant_tables',
  'restaurant_menu_items',
  'restaurant_menu_item_groups',
  'restaurant_modifier_groups',
  'restaurant_modifiers',
  'restaurant_combo_items',
  'restaurant_price_list_items',
  'restaurant_price_lists',
  'restaurant_coupons',
  'restaurant_coupon_redemptions',
  'restaurant_loyalty_accounts',
  'restaurant_loyalty_transactions',
  'restaurant_feedback',
  'restaurant_driver_settlements',
];

function assertNoRestaurantData(db: Parameters<Migration['up']>[0]): void {
  const tables = db.exec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 11) = 'restaurant_'"
  )[0]?.values ?? [];

  for (const [rawName] of tables) {
    const table = String(rawName).replace(/"/g, '""');
    const count = Number(db.exec(`SELECT COUNT(*) FROM "${table}"`)[0]?.values?.[0]?.[0] ?? 0);
    if (count > 0) {
      throw new Error(
        'Restaurant removal migration stopped: legacy restaurant records exist. Back up this database and run a data-preserving restaurant migration before upgrading.'
      );
    }
  }

  if (tableExists(db, 'sales_invoices') && columnExists(db, 'sales_invoices', 'restaurant_order_id')) {
    const linkedInvoices = Number(
      db.exec('SELECT COUNT(*) FROM sales_invoices WHERE restaurant_order_id IS NOT NULL')[0]
        ?.values?.[0]?.[0] ?? 0
    );
    if (linkedInvoices > 0) {
      throw new Error(
        'Restaurant removal migration stopped: restaurant invoice links exist. Back up this database and run a data-preserving restaurant migration before upgrading.'
      );
    }
  }
}

export const MIGRATION_275_RESTAURANT_REMOVAL: Migration = {
  id: '275_restaurant_removal',
  description: 'Remove only empty legacy restaurant tables; stop if restaurant data exists',
  up: (db) => {
    assertNoRestaurantData(db);

    for (const table of RESTAURANT_TABLES) {
      if (tableExists(db, table)) {
        db.exec(`DROP TABLE IF EXISTS "${table}"`);
      }
    }

    db.exec('DROP INDEX IF EXISTS idx_sales_invoices_restaurant_order');
    if (tableExists(db, 'sales_invoices') && columnExists(db, 'sales_invoices', 'restaurant_order_id')) {
      db.exec('ALTER TABLE sales_invoices DROP COLUMN restaurant_order_id');
    }
  },
};

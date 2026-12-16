import { tableExists } from './support';
import type { Migration } from './support';

const UNUSED_TABLES = ['restaurant_combo_items', 'restaurant_menu_item_groups', 'restaurant_order_item_components'] as const;

/** Migration 376: drop legacy restaurant tables nothing reads or writes — only when they hold no rows. */
export const MIGRATION_376_RESTAURANT_DROP_UNUSED_TABLES: Migration = {
  id: '376_restaurant_drop_unused_tables',
  description: 'Drop empty unused restaurant tables (combo items, item groups, order item components)',
  up: (db) => {
    for (const table of UNUSED_TABLES) {
      if (!tableExists(db, table)) continue;
      const rows = Number(db.exec(`SELECT COUNT(*) FROM ${table}`)[0]?.values?.[0]?.[0] ?? 0);
      if (rows === 0) db.exec(`DROP TABLE ${table}`);
    }
  },
};

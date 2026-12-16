import type { Migration } from './support';

export const MIGRATION_358_RESTAURANT_MENU_PRICE_LISTS: Migration = {
  id: '358_restaurant_menu_price_lists',
  description: 'Restore restaurant channel price lists after restaurant schema recreation',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_price_lists (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        channel TEXT NOT NULL DEFAULT 'ALL'
          CHECK(channel IN ('DINE_IN', 'TAKEAWAY', 'DELIVERY', 'ALL')),
        starts_at TEXT,
        ends_at TEXT,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
        FOREIGN KEY (created_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_restaurant_price_lists_branch
        ON restaurant_price_lists(branch_id, channel, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_price_list_items (
        list_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        price REAL NOT NULL CHECK(price >= 0),
        PRIMARY KEY (list_id, product_id),
        FOREIGN KEY (list_id) REFERENCES restaurant_price_lists(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      );
    `);
  },
};

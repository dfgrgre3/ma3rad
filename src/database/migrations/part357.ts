import type { Migration } from './support';

export const MIGRATION_357_RESTAURANT_MENU_SERVICE_MODES: Migration = {
  id: '357_restaurant_menu_service_modes',
  description: 'Store restaurant menu availability by order service mode',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_item_service_modes (
        menu_item_id TEXT NOT NULL,
        service_mode TEXT NOT NULL CHECK(service_mode IN ('DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER')),
        PRIMARY KEY (menu_item_id, service_mode),
        FOREIGN KEY (menu_item_id) REFERENCES restaurant_menu_items(id) ON DELETE CASCADE
      );
    `);
  },
};

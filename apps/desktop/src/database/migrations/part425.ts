import { addColumn, tableExists } from './support';
import type { Migration } from './support';

export const MIGRATION_425_RESTAURANT_LINE_RESERVATIONS: Migration = {
  id: '425_restaurant_line_reservations',
  description: 'Track recipe ingredient reservations per restaurant order line',
  up: (db) => {
    if (!tableExists(db, 'stock_reservations')) return;
    addColumn(db, 'stock_reservations', 'order_item_id', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_reservations_order_item ON stock_reservations(order_item_id)`);
  },
};

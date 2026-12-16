import { addColumn, tableExists } from './support';
import type { Migration } from './support';

export const MIGRATION_426_RESTAURANT_RESERVATION_LOTS: Migration = {
  id: '426_restaurant_reservation_lots',
  description: 'Link restaurant ingredient reservations to FEFO expiry lots',
  up: (db) => {
    if (!tableExists(db, 'stock_reservations')) return;
    addColumn(db, 'stock_reservations', 'lot_id', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_reservations_lot ON stock_reservations(lot_id, status)`);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 440: stock-count completion — blind count, movement freeze, second count on variance, counter attribution. */
export const MIGRATION_440_RESTAURANT_STOCK_COUNT_COMPLETION: Migration = {
  id: '440_restaurant_stock_count_completion',
  description: 'Add blind count, freeze window and second count to restaurant stock counts',
  up: (db) => {
    if (!tableExists(db, 'restaurant_stock_counts')) return;
    addColumn(db, 'restaurant_stock_counts', 'is_blind', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_stock_counts', 'freeze_movements', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_stock_counts', 'frozen_at', 'TEXT');
    addColumn(db, 'restaurant_stock_counts', 'unfrozen_at', 'TEXT');
    addColumn(db, 'restaurant_stock_counts', 'responsible_by', 'TEXT');
    if (!tableExists(db, 'restaurant_stock_count_lines')) return;
    addColumn(db, 'restaurant_stock_count_lines', 'counted_by', 'TEXT');
    addColumn(db, 'restaurant_stock_count_lines', 'second_counted_qty', 'REAL');
    addColumn(db, 'restaurant_stock_count_lines', 'second_counted_by', 'TEXT');
    addColumn(db, 'restaurant_stock_count_lines', 'second_counted_at', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_rest_count_freeze ON restaurant_stock_counts(warehouse_id, status, freeze_movements);`);
  },
};

import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 371: marks when cleaning of a restaurant table actually started («جارٍ التنظيف» vs «بانتظار التنظيف»). */
export const MIGRATION_371_RESTAURANT_TABLE_CLEANING: Migration = {
  id: '371_restaurant_table_cleaning',
  description: 'Add restaurant_tables.cleaning_started_at',
  up: (db) => {
    if (tableExists(db, 'restaurant_tables')) addColumn(db, 'restaurant_tables', 'cleaning_started_at', 'TEXT');
  },
};

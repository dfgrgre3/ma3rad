import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 324: modifier groups can offer the first N selections for free
 * (e.g. "choose any 2 toppings free, extras are charged").
 */
export const MIGRATION_324_RESTAURANT_MODIFIER_FREE_SELECT: Migration = {
  id: '324_restaurant_modifier_free_select',
  description: 'Add free_select_count to restaurant modifier groups',
  up: (db) => {
    if (!tableExists(db, 'restaurant_modifier_groups')) return;
    addColumn(db, 'restaurant_modifier_groups', 'free_select_count', 'INTEGER NOT NULL DEFAULT 0');
  },
};

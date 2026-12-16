import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 460: modifier completion —
 * per-modifier max quantity, per-group service-mode restriction (JSON array,
 * null = all modes), and nested child group link for combo-style options.
 */
export const MIGRATION_460_RESTAURANT_MODIFIER_COMPLETION: Migration = {
  id: '460_restaurant_modifier_completion',
  description: 'Add restaurant_modifiers max_quantity + child_group_id and restaurant_modifier_groups service_modes',
  up: (db) => {
    if (tableExists(db, 'restaurant_modifiers')) {
      addColumn(db, 'restaurant_modifiers', 'max_quantity', 'INTEGER');
      addColumn(db, 'restaurant_modifiers', 'child_group_id', 'TEXT');
    }
    if (tableExists(db, 'restaurant_modifier_groups')) {
      addColumn(db, 'restaurant_modifier_groups', 'service_modes', 'TEXT');
    }
  },
};

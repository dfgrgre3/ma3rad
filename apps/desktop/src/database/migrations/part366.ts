import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 366: richer menu search and modifier rules.
 *
 * - restaurant_menu_items: aliases (comma separated alternative names), shortcut (cashier code),
 *   temperature_options (comma separated: HOT, ICED, EXTRA_HOT, ROOM) and default_temperature.
 * - restaurant_modifiers: is_default (pre-selected in POS) and rules_json
 *   (conflicts / requirements / size restrictions, referenced by name so they survive re-saving the item).
 */
export const MIGRATION_366_RESTAURANT_MENU_RULES: Migration = {
  id: '366_restaurant_menu_rules',
  description: 'Add menu aliases, shortcuts, temperature options and modifier default/rule columns',
  up: (db) => {
    if (tableExists(db, 'restaurant_menu_items')) {
      addColumn(db, 'restaurant_menu_items', 'aliases', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'shortcut', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'temperature_options', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'default_temperature', 'TEXT');
    }
    if (tableExists(db, 'restaurant_modifiers')) {
      addColumn(db, 'restaurant_modifiers', 'is_default', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_modifiers', 'rules_json', 'TEXT');
    }
  },
};

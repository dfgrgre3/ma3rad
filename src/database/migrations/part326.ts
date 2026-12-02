import type { Migration } from './support';

/**
 * Migration 326: multi-branch visibility for restaurant menu items and categories.
 * The owning branch (restaurant_menu_items.branch_id / categories.branch_id) always sees the record;
 * these tables list the additional branches it is shown in.
 */
export const MIGRATION_326_RESTAURANT_MENU_BRANCH_VISIBILITY: Migration = {
  id: '326_restaurant_menu_branch_visibility',
  description: 'Create restaurant_menu_item_branches and restaurant_menu_category_branches',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_item_branches (
        menu_item_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        PRIMARY KEY (menu_item_id, branch_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_item_branches_branch ON restaurant_menu_item_branches(branch_id);

      CREATE TABLE IF NOT EXISTS restaurant_menu_category_branches (
        category_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        PRIMARY KEY (category_id, branch_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_cat_branches_branch ON restaurant_menu_category_branches(branch_id);
    `);
  },
};

import type { Migration } from './support';

/**
 * Register restaurant chain master-data entities with the sync policy table
 * so the outbox gate allows them and receiving branch devices accept them.
 * Policies start head-office managed (TENANT scope): only the configured
 * head-office device may publish; branches receive.
 */
export const MIGRATION_427_RESTAURANT_CHAIN_SYNC_POLICIES: Migration = {
  id: '427_restaurant_chain_sync_policies',
  description: 'Seed sync policies for restaurant chain master data (menu, modifiers, recipes, price lists)',
  up: (db) => {
    db.exec(`
      INSERT OR IGNORE INTO sync_entity_policies
        (entity_type, enabled, outbound_enabled, inbound_enabled, data_scope, managed_by_head_office, updated_at)
      VALUES
        ('restaurant_menu_category', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_item', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_item_branch', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_category_branch', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_modifier_group', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_modifier', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_item_modifier_map', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_modifier_recipe_item', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_kitchen_station', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_recipe', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_recipe_item', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_recipe_size_factor', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_recipe_size_item', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_item_size', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_item_service_mode', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_branch_price', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_menu_item_exclusion', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_price_list', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_price_list_item', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP);

      INSERT OR IGNORE INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
      SELECT '', 'sync_policy', entity_type, 1, '', CURRENT_TIMESTAMP
      FROM sync_entity_policies
      WHERE entity_type LIKE 'restaurant_%'
        AND NOT EXISTS (
          SELECT 1 FROM sync_entity_versions
          WHERE entity_type='sync_policy' AND entity_id=sync_entity_policies.entity_type
        );
    `);
  },
};

import type { Migration } from './support';

/**
 * Register customization entities with the sync policy table so the outbox
 * gate allows them and receiving devices accept them.
 */
export const MIGRATION_PART_189: Migration = {
  id: '288_customization_sync_policies',
  description: 'Seed sync policies for scoped overrides and custom pages',
  up: (db) => {
    db.exec(`
      INSERT OR IGNORE INTO sync_entity_policies
        (entity_type, enabled, outbound_enabled, inbound_enabled, data_scope, managed_by_head_office, updated_at)
      VALUES
        ('customization_override', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('custom_page', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP);

      INSERT OR IGNORE INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
      SELECT '', 'sync_policy', 'customization_override', 1, '', CURRENT_TIMESTAMP
      WHERE NOT EXISTS (
        SELECT 1 FROM sync_entity_versions WHERE entity_type='sync_policy' AND entity_id='customization_override'
      );
    `);
  },
};

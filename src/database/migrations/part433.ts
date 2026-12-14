import type { Migration } from './support';

/**
 * Products referenced by restaurant-chain data are published by head office
 * and must be receivable on branch devices.
 */
export const MIGRATION_433_RESTAURANT_PRODUCT_SYNC_POLICY: Migration = {
  id: '433_restaurant_product_sync_policy',
  description: 'Allow head-office product snapshots to resolve restaurant-chain references on branches.',
  up: (db) => {
    db.exec(`
      UPDATE sync_entity_policies
      SET managed_by_head_office=1, updated_at=CURRENT_TIMESTAMP
      WHERE entity_type='product';
    `);
  },
};

import type { Migration } from './support';

/**
 * Migration 467: unified loyalty wallet + gift cards across restaurant branches.
 * Seeds TENANT-scope sync policies for loyalty tiers, customer loyalty
 * balances/ledgers and restaurant gift cards/ledgers (see
 * RestaurantChainSyncService RESTAURANT_CHAIN_WALLET_ENTITY_TYPES) so every
 * branch can publish/receive wallet rows through the central event log.
 * Tiers are head-office managed; balances/cards originate at any branch.
 */
export const MIGRATION_467_RESTAURANT_CHAIN_WALLET_SYNC_POLICIES: Migration = {
  id: '467_restaurant_chain_wallet_sync_policies',
  description: 'Seed sync policies for unified loyalty wallet and gift cards across branches',
  up: (db) => {
    db.exec(`
      INSERT OR IGNORE INTO sync_entity_policies
        (entity_type, enabled, outbound_enabled, inbound_enabled, data_scope, managed_by_head_office, updated_at)
      VALUES
        ('loyalty_tier', 1, 1, 1, 'TENANT', 1, CURRENT_TIMESTAMP),
        ('restaurant_gift_card', 1, 1, 1, 'TENANT', 0, CURRENT_TIMESTAMP),
        ('restaurant_gift_card_txn', 1, 1, 1, 'TENANT', 0, CURRENT_TIMESTAMP),
        ('customer_loyalty', 1, 1, 1, 'TENANT', 0, CURRENT_TIMESTAMP),
        ('loyalty_transaction', 1, 1, 1, 'TENANT', 0, CURRENT_TIMESTAMP);

      INSERT OR IGNORE INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
      SELECT '', 'sync_policy', entity_type, 1, '', CURRENT_TIMESTAMP
      FROM sync_entity_policies
      WHERE entity_type IN ('loyalty_tier', 'restaurant_gift_card', 'restaurant_gift_card_txn', 'customer_loyalty', 'loyalty_transaction')
        AND NOT EXISTS (
          SELECT 1 FROM sync_entity_versions
          WHERE entity_type='sync_policy' AND entity_id=sync_entity_policies.entity_type
        );
    `);
  },
};

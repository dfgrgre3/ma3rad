import type { Migration } from './support';

/**
 * Migration 341: restaurant CRM tables.
 *
 * - restaurant_customer_contacts: interaction log per customer (call / WhatsApp / SMS / e-mail / visit).
 * - restaurant_loyalty_rewards: configurable rewards a customer can redeem points for.
 * - restaurant_loyalty_tiers: custom tiers with the earn multiplier applied on top of the base rule.
 *
 * These tables back RestaurantCrmService; they were referenced by the service and the
 * migration catalog before the migration itself existed.
 */
export const MIGRATION_341_RESTAURANT_CRM: Migration = {
  id: '341_restaurant_crm',
  description: 'Add restaurant CRM contacts, loyalty rewards and loyalty tiers',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_customer_contacts (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        subject TEXT,
        message TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_restaurant_customer_contacts_customer
        ON restaurant_customer_contacts(customer_id, created_at);

      CREATE TABLE IF NOT EXISTS restaurant_loyalty_rewards (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        points_cost INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS restaurant_loyalty_tiers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        min_points INTEGER NOT NULL DEFAULT 0,
        earn_multiplier REAL NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
  },
};

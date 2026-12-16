import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantChainSyncService, RESTAURANT_CHAIN_WALLET_ENTITY_TYPES } from '../src/sync/RestaurantChainSyncService.ts';
import { MasterDataSyncService } from '../src/sync/MasterDataSyncService.ts';
import { DEFAULT_BRANCH_ID } from '../src/database/migrations/settings.ts';

function q<T = any>(sql: string, params: any[] = []): T[] {
  return DatabaseManager.getInstance().query<T>(sql, params);
}

test('unified wallet entities are specd, policy-seeded and publishable', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) {
    ModuleRegistryService.activate('restaurant', user);
  }

  const tag = `w${Date.now()}`;
  const tierId = `tier_${tag}`;
  const cardId = `gc_${tag}`;
  const customerId = `cust_${tag}`;
  try {
    if (!q(`SELECT id FROM branches WHERE id=?`, [DEFAULT_BRANCH_ID]).length) {
      const cols = q<{ name: string }>(`PRAGMA table_info("branches")`).map((c) => c.name);
      const row: Record<string, unknown> = { id: DEFAULT_BRANCH_ID, name: 'الفرع الرئيسي', is_active: 1 };
      if (cols.includes('code')) row.code = 'MAIN';
      if (cols.includes('created_at')) row.created_at = new Date().toISOString();
      const keys = Object.keys(row).filter((k) => cols.includes(k));
      q(`INSERT INTO branches (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => row[k]));
    }
    q(`INSERT OR IGNORE INTO loyalty_tiers (id, name, min_points, discount_percentage, is_active) VALUES (?, 'ذهبية', 100, 5, 1)`, [tierId]);
    q(`INSERT INTO restaurant_gift_cards (id, code, branch_id, initial_minor, balance_minor, status) VALUES (?, ?, ?, 10000, 7500, 'ACTIVE')`, [cardId, `GC-${tag}`, DEFAULT_BRANCH_ID]);
    q(`INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor) VALUES (?, ?, 'REDEEM', 2500, 7500)`, [`gct_${tag}`, cardId]);
    q(`INSERT OR IGNORE INTO customers (id, code, name, phone, branch_id) VALUES (?, ?, 'عميل محفظة', '0100', ?)`, [customerId, `C-${tag}`, DEFAULT_BRANCH_ID]);
    q(`INSERT INTO customer_loyalty (id, customer_id, current_points, total_points_earned, tier_id) VALUES (?, ?, 320, 500, ?)`, [`cl_${tag}`, customerId, tierId]);
    q(`INSERT INTO loyalty_transactions (id, customer_id, type, points) VALUES (?, ?, 'EARN', 50)`, [`lt_${tag}`, customerId]);

    // Policies seeded by migration 467 for every wallet entity.
    for (const entityType of RESTAURANT_CHAIN_WALLET_ENTITY_TYPES) {
      const rows = q(`SELECT enabled, data_scope AS dataScope FROM sync_entity_policies WHERE entity_type=?`, [entityType]);
      assert.equal(rows.length, 1, `policy seeded for ${entityType}`);
      assert.equal(rows[0].enabled, 1);
      assert.equal(rows[0].dataScope, 'TENANT');
    }

    const identity = { tenantId: `wallet-tenant-${tag}`, branchId: DEFAULT_BRANCH_ID, deviceId: `dev-${tag}`, canManagePolicies: true };
    MasterDataSyncService.configure(identity as any);
    RestaurantChainSyncService.configure(identity as any);
    const svc = new RestaurantChainSyncService();
    const result = svc.publishUnifiedWallet();
    assert.ok((result.byEntityType['loyalty_tier'] ?? 0) >= 1);
    assert.ok((result.byEntityType['restaurant_gift_card'] ?? 0) >= 1);
    assert.ok((result.byEntityType['restaurant_gift_card_txn'] ?? 0) >= 1);
    assert.ok((result.byEntityType['customer_loyalty'] ?? 0) >= 1);
    assert.ok((result.byEntityType['loyalty_transaction'] ?? 0) >= 1);
    assert.ok(result.total >= 5);
  } finally {
    MasterDataSyncService.configure(null);
    RestaurantChainSyncService.configure(null);
    q(`DELETE FROM loyalty_transactions WHERE id=?`, [`lt_${tag}`]);
    q(`DELETE FROM customer_loyalty WHERE id=?`, [`cl_${tag}`]);
    q(`DELETE FROM customers WHERE id=?`, [customerId]);
    q(`DELETE FROM restaurant_gift_card_txns WHERE card_id=?`, [cardId]);
    q(`DELETE FROM restaurant_gift_cards WHERE id=?`, [cardId]);
    q(`DELETE FROM loyalty_tiers WHERE id=?`, [tierId]);
  }
});
